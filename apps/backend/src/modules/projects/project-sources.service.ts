import { initializePaperScreening } from "./screening-bootstrap.js";
import { createHash, randomUUID } from "node:crypto";
import type { z } from "zod";
import type { importPaperSchema } from "./dto/project-research.schema.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, workspaceEvent } from "./workspace-access.js";
import { researchPaper } from "./project-evidence.service.js";
import { projectPaperWithDoi } from "./project-paper-identity.js";
import { validatePrivateProjectPdf } from "./project-pdf-validation.js";
import { isAiAnalyzableAbstract } from "../papers/paper-workflow.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { scheduleProjectAutoExtraction } from "./project-auto-extraction.service.js";

export const projectSourcesService = {
  async import(projectId: string, actorId: string, input: z.infer<typeof importPaperSchema>) {
    const result = await projectSourcesService.importSource(projectId, actorId, input);
    // An included paper gets its AI extractions without anyone asking for them.
    await scheduleProjectAutoExtraction(projectId);
    return result;
  },
  async importSource(projectId: string, actorId: string, input: z.infer<typeof importPaperSchema>) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const { tx, project } = context;
      const retry = await tx.projectActivity.findFirst({ where: { projectId: project.id, actorId: context.actorId, type: "PAPER_IMPORTED", entityId: input.clientKey } });
      const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
      if (retry) { const data = retry.metadata as { hash: string; paperId: string }; if (data.hash !== hash) throw AppError.conflict("This import key was used for different metadata"); return { paperId: data.paperId, duplicate: true }; }
      const doi = input.doi?.toLowerCase();
      const existingId = doi ? await projectPaperWithDoi(tx, project.id, doi) : null;
      if (existingId) {
        await workspaceEvent(context, "PAPER_IMPORTED", "IMPORT", input.clientKey, { hash, paperId: existingId, duplicate: true });
        return { paperId: existingId, duplicate: true };
      }
      // Bibliographic metadata shares the existing canonical identity. Private files/notes never do.
      if (doi) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`paper-doi:${doi}`},0))::text`;
      // A title is not a reliable canonical identifier. Never merge distinct DOI-less references by title.
      let paper = doi ? await tx.paper.findUnique({ where: { doi } }) : null;
      if (paper && paper.dataStatus !== "active" && paper.requestedById !== context.actorId && !await tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId: project.id, paperId: paper.id } } })) throw AppError.conflict("This DOI cannot be linked automatically; review the reference details");
      const duplicate = Boolean(paper);
      if (!paper) {
          paper = await tx.paper.create({ data: { title: input.title, doi, publicationYear: input.publicationYear ?? 0, journalName: input.journalName, abstractText: input.abstractText, isAiAnalyzable: isAiAnalyzableAbstract(input.abstractText), paperLink: input.paperLink, primaryProvider: "user", dataStatus: "draft", paperStatus: "pending", requestedById: context.actorId } });
          for (const [position, name] of input.authors.entries()) {
            const author = await tx.author.create({ data: { displayName: name } });
            await tx.paperAuthor.create({ data: { paperId: paper.id, authorId: author.id, displayName: name, position: position + 1 } });
          }
      }
      const alreadyLinked = await tx.projectPaper.findUnique({ where: { projectId_paperId: { projectId: project.id, paperId: paper.id } } });
      await tx.projectPaper.upsert({ where: { projectId_paperId: { projectId: project.id, paperId: paper.id } }, create: { projectId: project.id, paperId: paper.id, addedById: context.actorId, importSource: doi ? "DOI_REFERENCE" : "MANUAL", sourceReference: input.reference || doi || null }, update: {} });
      if (!alreadyLinked) await initializePaperScreening(context, paper.id);
      await workspaceEvent(context, "PAPER_IMPORTED", "IMPORT", input.clientKey, { hash, paperId: paper.id, duplicate }); return { paperId: paper.id, duplicate };
    });
  },
  async organize(projectId: string, actorId: string, paperId: string, input: { tags: string[]; collectionName: string | null; expectedUpdatedAt: string }) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const link = await researchPaper(context, paperId);
      if (link.updatedAt.toISOString() !== input.expectedUpdatedAt) throw AppError.conflict("This source changed. Reload before saving");
      const next = await context.tx.projectPaper.update({ where: { id: link.id }, data: { tags: [...new Set(input.tags)], collectionName: input.collectionName || null, updatedAt: new Date(Math.max(Date.now(), link.updatedAt.getTime() + 1)) } });
      await workspaceEvent(context, "PAPER_ORGANIZED", "PAPER", paperId); return next;
    });
  },
  async upload(projectId: string, actorId: string, paperId: string, buffer: Buffer) {
    const result = await withWorkspace(projectId, actorId, { write: true }, async context => {
      if (context.project.status === "COMPLETED") {
        throw AppError.conflict("Completed projects are read-only");
      }
      await researchPaper(context, paperId);
      const paper = await context.tx.paper.findUnique({
        where: { id: paperId },
        select: { id: true, title: true, doi: true },
      });
      if (!paper) throw AppError.notFound("Project source not found");

      const validated = await validatePrivateProjectPdf(buffer, paper.doi);
      const sha256 = createHash("sha256").update(buffer).digest("hex");
      const prior = await context.tx.projectPaperFile.findUnique({
        where: { projectId_paperId_sha256: { projectId: context.project.id, paperId, sha256 } },
        select: { id: true, sha256: true, byteSize: true },
      });
      if (prior) {
        return {
          file: { ...prior, duplicate: true, identityStatus: validated.identityStatus, pageCount: validated.pageCount },
          notifyUserIds: [] as string[],
          paperTitle: paper.title,
          canonicalProjectId: context.project.id,
        };
      }

      const size = await context.tx.projectPaperFile.aggregate({ where: { projectId: context.project.id }, _sum: { byteSize: true } });
      if ((size._sum.byteSize ?? 0) + buffer.length > 100 * 1024 * 1024) {
        throw AppError.conflict("This project's private source storage has reached 100 MiB");
      }
      const row = await context.tx.projectPaperFile.create({
        data: {
          id: randomUUID(),
          projectId: context.project.id,
          paperId,
          uploadedById: context.actorId,
          content: new Uint8Array(buffer),
          sha256,
          byteSize: buffer.length,
        },
        select: { id: true, sha256: true, byteSize: true },
      });
      await workspaceEvent(context, "PRIVATE_SOURCE_UPLOADED", "PAPER", paperId);
      await researchLedgerService.record({
        tx: context.tx,
        projectId: context.project.id,
        actorId: context.actorId,
        eventType: "PRIVATE_SOURCE_UPLOADED",
        resourceKind: "PROJECT_PAPER_FILE",
        resourceId: row.id,
        checksumSha256: sha256,
        visibility: "PROJECT_TEAM",
        retentionClass: "SECURITY_AUDIT",
        metadata: {
          paperId,
          byteSize: buffer.length,
          pageCount: validated.pageCount,
          identityStatus: validated.identityStatus,
        },
      });

      // Collect active reviewers (blind-safe: never exposes uploader/reviewer names or decisions)
      const notifySet = new Set<string>();
      if (typeof context.tx.screeningRound?.findFirst === "function") {
        const activeRound = await context.tx.screeningRound.findFirst({
          where: { projectId: context.project.id, paperId, active: true },
          select: { id: true, status: true },
        });
        if (activeRound) {
          if (typeof context.tx.screeningAssignment?.findMany === "function") {
            const [assignments, activeMembers] = await Promise.all([
              context.tx.screeningAssignment.findMany({
                where: { roundId: activeRound.id, active: true },
                select: { reviewerId: true },
              }),
              typeof context.tx.projectMember?.findMany === "function"
                ? context.tx.projectMember.findMany({
                    where: { projectId: context.project.id, status: "ACTIVE" },
                    select: { userId: true },
                  })
                : Promise.resolve(null),
            ]);
            const liveTeamIds = activeMembers
              ? new Set([context.project.ownerId, ...activeMembers.map(m => m.userId)])
              : null;
            for (const assignment of assignments) {
              if (assignment.reviewerId !== context.actorId && (!liveTeamIds || liveTeamIds.has(assignment.reviewerId))) {
                notifySet.add(assignment.reviewerId);
              }
            }
          }
          if (activeRound.status === "WAITING_FULLTEXT" && context.project.ownerId && context.project.ownerId !== context.actorId) {
            notifySet.add(context.project.ownerId);
          }
        }
      }

      return {
        file: { ...row, duplicate: false, identityStatus: validated.identityStatus, pageCount: validated.pageCount },
        notifyUserIds: [...notifySet],
        paperTitle: paper.title,
        canonicalProjectId: context.project.id,
      };
    });

    // Blind-safe informational notification outside transaction so upload never fails on push error
    for (const recipientId of result.notifyUserIds) {
      try {
        await notificationService.create({
          userId: recipientId,
          type: "project_source_pdf_uploaded",
          ...notificationText("projects.paper_pdf_added", { paper: result.paperTitle.slice(0, 120) }),
          targetKind: "project",
          targetId: result.canonicalProjectId,
          paperId,
          eventKey: `project-pdf:${result.file.id}:${recipientId}`,
        });
      } catch {
        // Non-blocking informational notification
      }
    }

    return result.file;
  },
  async file(projectId: string, actorId: string, id: string) {
    return withWorkspace(projectId, actorId, {}, async context => { const row = await context.tx.projectPaperFile.findFirst({ where: { id, projectId: context.project.id } }); if (!row) throw AppError.notFound("Private source not found"); return row; });
  },
};
