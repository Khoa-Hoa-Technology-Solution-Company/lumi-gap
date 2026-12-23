import crypto from "node:crypto";
import type { MentorManuscriptContext, MentorManuscriptSendInput, MentorManuscriptSendResult, UserRole } from "@trend/shared-types";
import type { Prisma, Project, User, Submission } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { pdfStorageService } from "../../infrastructure/pdf-storage.service.js";
import { logger } from "../../infrastructure/logger.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { lockProjectAccounts, assertActiveProjectAccount } from "../projects/project-transaction.js";
import { acceptedMentorReviewPolicy } from "../reviews/mentor-review-access.js";
import { createAssignedMentorReview } from "../reviews/mentor-review-request.js";
import { dispatchReviewNotifications } from "../reviews/review-notifications.js";
import { reviewRequestService } from "../reviews/review-request.service.js";
import { decodeFeedbackItem, revisionItemRequiresAction } from "../reviews/academic-review.rules.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { mentorManuscriptSendSchema } from "./dto/mentor-manuscript.schema.js";
import { prepareMentorArtifact, mentorReviewScopeView, signSectionPreview, verifySectionPreview } from "./mentor-review-artifact.js";
import { parseMentorReviewPages, type MentorArtifactPreviewInput } from "@trend/shared-types";
import type { z } from "zod";
import type { mentorManuscriptContextSchema } from "./dto/mentor-manuscript.schema.js";
import { validateMentorPdf } from "./mentor-pdf-validation.js";

type Db = Prisma.TransactionClient;
type Pdf = { buffer: Buffer; size: number; originalname: string };
export interface MentorSubmissionAccess {
  user: (id: string) => Promise<User>;
  project: (id: string, actor: string, role: UserRole, db?: Db) => Promise<Project>;
  manage: (submission: Submission, actor: string, role: UserRole, db?: Db) => Promise<boolean>;
}
const hash = (value: string | Uint8Array) => crypto.createHash("sha256").update(value).digest("hex");
const whereId = (id: string) => { const parsed = parseDatabaseId(id); if (!parsed) throw AppError.badRequest("Invalid submission ID"); return parsed.kind === "uuid" ? { id: parsed.value } : { legacyMongoId: parsed.value }; };

async function thread(db: Db, projectId: string, manuscriptId?: string, submissionId?: string, scopeKey?: string) {
  if (submissionId) return db.submission.findFirst({ where: { ...whereId(submissionId), projectId } });
  if (scopeKey) return db.submission.findFirst({ where: { reviewScopeKey: scopeKey, projectId } });
  if (!manuscriptId) return null;
  const canonical = await db.submission.findUnique({ where: { sourceManuscriptId: manuscriptId } });
  if (canonical) return canonical.projectId === projectId ? canonical : null;
  // Retain the previous internal-review thread when it predates the source column.
  const old = await db.$queryRaw<Array<{ id: string }>>`SELECT DISTINCT s.id,s.created_at FROM submissions s
    JOIN submission_revisions r ON r.submission_id=s.id JOIN manuscript_snapshots m ON m.id=r.manuscript_snapshot_id
    WHERE s.project_id=${projectId}::uuid AND m.workspace_id=${manuscriptId}::uuid
      AND EXISTS(SELECT 1 FROM review_requests q WHERE q.submission_id=s.id AND q.origin='MENTOR_GUIDANCE')
    ORDER BY s.created_at ASC LIMIT 1`;
  return old[0] ? db.submission.findUnique({ where: { id: old[0].id } }) : null;
}

async function contextFor(db: Db, submission: Submission | null): Promise<MentorManuscriptContext> {
  if (!submission) return { submission: null, requests: [] };
  const requests = await db.reviewRequest.findMany({ where: { submissionId: submission.id, origin: "MENTOR_GUIDANCE" }, orderBy: { createdAt: "desc" } });
  const assignments = await db.reviewerAssignment.findMany({ where: { reviewRequestId: { in: requests.map(item => item.id) } } });
  const reviews = await db.humanReview.findMany({ where: { assignmentId: { in: assignments.map(item => item.id) }, status: "SUBMITTED" }, select: { id: true, assignmentId: true } });
  const items = await db.reviewRevisionItem.findMany({ where: { reviewId: { in: reviews.map(item => item.id) }, status: { in: ["OPEN", "REOPENED"] } } });
  const latest = submission.currentRevisionId ? await db.submissionRevision.findUnique({ where: { id: submission.currentRevisionId } }) : null;
  return { submission: { id: submission.id, title: submission.title, currentRevisionNumber: submission.currentRevisionNumber, sourceManuscriptId: submission.sourceManuscriptId ?? submission.reviewSourceManuscriptId, reviewScope: mentorReviewScopeView(latest?.reviewScope) }, requests: requests.flatMap(request => {
    const assignment = assignments.find(item => item.reviewRequestId === request.id); if (!assignment) return [];
    const ids = new Set(reviews.filter(item => item.assignmentId === assignment.id).map(item => item.id));
    return [{ id: request.id, mentorId: assignment.reviewerId, status: request.status === "REQUESTED" && request.expiresAt && request.expiresAt <= new Date() ? "EXPIRED" : request.status, revisionId: request.artifactRevisionId, formalReviewRequired: request.formalReviewRequired,
      items: items.filter(item => ids.has(item.reviewId)).map(item => {
        const decoded = decodeFeedbackItem(item);
        return {
          id: item.id,
          description: item.description,
          priority: decoded.priority,
          optional: !revisionItemRequiresAction(item),
          locator: item.locator ?? null,
          criterionKey: decoded.criterionKey ?? null,
        };
      }) }];
  }) };
}

export const mentorManuscriptService = {
  async context(input: z.infer<typeof mentorManuscriptContextSchema>, actorInput: string, role: UserRole, access: MentorSubmissionAccess) {
    const actor = await access.user(actorInput), project = await access.project(input.projectId, actor.id, role);
    const db = getPrisma();
    if (input.manuscriptId && !await db.draftWorkspace.findFirst({ where: { id: input.manuscriptId, projectId: project.id, writingMode: "LATEX", deletedAt: null } })) throw AppError.notFound("Manuscript not found");
    const artifact = input.scope === "EXCERPT" && input.snapshotId && input.compilationId && input.pages
      ? await prepareMentorArtifact(db, project.id, { projectId: project.id, manuscriptSnapshotId: input.snapshotId, compilationId: input.compilationId, reviewScope: { mode: "EXCERPT", pages: parseMentorReviewPages(input.pages) } }, { render: false }) : undefined;
    const scopeKey = input.scope === "EXCERPT" ? input.sectionScopeKey ?? artifact?.scopeKey : undefined;
    const submission = input.scope === "EXCERPT" && !input.submissionId && !scopeKey ? null : await thread(db, project.id, input.manuscriptId, input.submissionId, scopeKey);
    if (input.submissionId && !submission) throw AppError.notFound("Submission not found");
    return contextFor(db, submission);
  },

  async preview(input: MentorArtifactPreviewInput, actorInput: string, role: UserRole, access: MentorSubmissionAccess) {
    const actor = await access.user(actorInput), project = await access.project(input.projectId, actor.id, role);
    if (project.ownerId !== actor.id) {
      throw AppError.forbidden("Only the project owner can send manuscripts for mentor feedback");
    }
    const artifact = await prepareMentorArtifact(getPrisma(), project.id, input);
    await access.user(actor.id);
    const liveProject = await access.project(project.id, actor.id, role);
    if (liveProject.ownerId !== actor.id) {
      throw AppError.forbidden("Only the project owner can send manuscripts for mentor feedback");
    }
    return {
      ...artifact,
      previewProof: artifact.sectionExcerpt && artifact.scopeKey ? signSectionPreview(actor.id, artifact.scopeKey, artifact.checksum) : undefined,
    };
  },

  async send(raw: MentorManuscriptSendInput, file: Pdf | undefined, actorInput: string, role: UserRole, access: MentorSubmissionAccess): Promise<MentorManuscriptSendResult> {
    const startedAt = performance.now();
    const input = mentorManuscriptSendSchema.parse(raw);
    const actor = await access.user(actorInput), project = await access.project(input.projectId, actor.id, role), mentor = await access.user(input.mentorId);
    if (project.ownerId !== actor.id) {
      throw AppError.forbidden("Only the project owner can send manuscripts for mentor feedback");
    }
    if (project.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
    await getPrisma().$transaction(tx => acceptedMentorReviewPolicy(tx, project.id, mentor.id));
    const db = getPrisma();
    let manuscriptId: string | undefined, title = input.title, sourceText: string | undefined, snapshotDigest: string | undefined;
    let pdf: Pdf;
    let preparedArtifact: Awaited<ReturnType<typeof prepareMentorArtifact>> | undefined;
    const scope = input.reviewScope ?? { mode: "FULL" as const };
    const excerpt = scope.mode === "EXCERPT";
    const sectionExcerpt = excerpt && Boolean(scope.sections?.length);
    const validateStart = performance.now();
    if (input.source === "SNAPSHOT") {
      if (sectionExcerpt && (!file || file.size !== file.buffer.length)) throw AppError.badRequest("Attach the exact preview PDF of the selected sections.");
      if (!sectionExcerpt && file) throw AppError.badRequest("Choose one manuscript source only");
      preparedArtifact = await prepareMentorArtifact(db, project.id, { ...input, manuscriptSnapshotId: input.manuscriptSnapshotId! }, { sectionPdf: file?.buffer });
      const { snapshot, manuscript, manifest, bytes } = preparedArtifact;
      if (sectionExcerpt) verifySectionPreview(input.previewProof, actor.id, preparedArtifact.scopeKey!, preparedArtifact.checksum);
      title = manifest.title; manuscriptId = manuscript.id; snapshotDigest = snapshot.checksum;
      if (!excerpt) sourceText = manifest.files.filter(item => typeof item.text === "string").map(item => `% File: ${item.path}\n${item.text}`).join("\n\n");
      pdf = { buffer: bytes, size: bytes.length, originalname: `${title.slice(0, 220)}${excerpt ? "-excerpt" : ""}.pdf` };
    } else {
      if (!file) throw AppError.badRequest("Attach a PDF manuscript");
      await validateMentorPdf(file.buffer);
      if (file.size !== file.buffer.length) throw AppError.badRequest("Invalid PDF size");
      pdf = { ...file, originalname: file.originalname.replaceAll("\\", "/").split("/").pop()!.slice(0, 255) };
      title ??= pdf.originalname.replace(/\.pdf$/i, "").trim().length >= 2 ? pdf.originalname.replace(/\.pdf$/i, "").slice(0, 300) : pdf.originalname;
      if (title.trim().length < 2) throw AppError.badRequest("Enter a manuscript title");
    }
    const validateMs = Math.round(performance.now() - validateStart);
    const checksum = hash(pdf.buffer);
    if (input.previewChecksum && input.previewChecksum !== checksum) throw AppError.conflict("The preview no longer matches this review artifact. Preview it again before sending.");
    const fingerprint = hash(JSON.stringify({ input, checksum }));
    const receiptKey = `mentor-send:${actor.id}:${input.clientKey}`;
    // Fast-path idempotency check BEFORE writing to PDF storage so network retries never upload duplicate blobs.
    const existingReceipt = await db.projectActivity.findUnique({ where: { projectId_idempotencyKey: { projectId: project.id, idempotencyKey: receiptKey } } });
    if (existingReceipt) {
      const saved = existingReceipt.metadata as unknown as { fingerprint: string; result: MentorManuscriptSendResult; resume?: string };
      if (saved.fingerprint !== fingerprint) throw AppError.conflict("This send request was already used for different content");
      if (saved.resume) {
        const request = await db.reviewRequest.findUniqueOrThrow({ where: { id: saved.resume } });
        if (!(request.artifactRevisionId === saved.result.revisionId && ["RESUBMITTED", "IN_REVIEW", "COMPLETED"].includes(request.status))) {
          const nonEmptyResponses = (input.responses ?? []).filter(item => item.responseText.trim().length > 0);
          await reviewRequestService.resubmit(saved.resume, actor.id, { revisionId: saved.result.revisionId, responses: nonEmptyResponses });
        }
      }
      return { ...saved.result, reused: true };
    }
    const storageStart = performance.now();
    const stored = await pdfStorageService.savePdf(pdf.buffer, pdf.originalname);
    const storageMs = Math.round(performance.now() - storageStart);
    let retained = false;
    try {
      const staged = await db.$transaction(async tx => {
        await lockProjectAccounts(tx, [actor.id, mentor.id], project.id);
        await assertActiveProjectAccount(tx, actor.id);
        await assertActiveProjectAccount(tx, mentor.id);
        const liveProject = await access.project(project.id, actor.id, role, tx);
        if (liveProject.ownerId !== actor.id) {
          throw AppError.forbidden("Only the project owner can send manuscripts for mentor feedback");
        }
        if (liveProject.status === "ARCHIVED") throw AppError.conflict("Archived projects are read-only");
        if (manuscriptId && !await tx.draftWorkspace.findFirst({ where: { id: manuscriptId, projectId: project.id, archivedAt: null, deletedAt: null, writingMode: "LATEX" } })) throw AppError.notFound("Manuscript not found");
        await acceptedMentorReviewPolicy(tx, project.id, mentor.id);
        const previous = await tx.projectActivity.findUnique({ where: { projectId_idempotencyKey: { projectId: project.id, idempotencyKey: receiptKey } } });
        if (previous) {
          const saved = previous.metadata as unknown as { fingerprint: string; result: MentorManuscriptSendResult; resume?: string };
          if (saved.fingerprint !== fingerprint) throw AppError.conflict("This send request was already used for different content");
          return { result: { ...saved.result, reused: true }, resume: saved.resume, notification: null, retained: false };
        }
        let submission = await thread(tx, project.id, manuscriptId, input.submissionId, preparedArtifact?.scopeKey);
        if (!submission && input.source === "PDF" && !input.submissionId) {
          const duplicate = await tx.$queryRaw<Array<{ id: string }>>`SELECT s.id FROM submissions s
            JOIN submission_revisions r ON r.submission_id=s.id
            JOIN review_requests q ON q.artifact_revision_id=r.id AND q.submission_id=s.id AND q.origin='MENTOR_GUIDANCE'
            JOIN reviewer_assignments a ON a.review_request_id=q.id AND a.reviewer_id=${mentor.id}::uuid
            WHERE s.project_id=${project.id}::uuid AND r.manuscript_snapshot_id IS NULL AND r.checksum_sha256=${checksum}
              AND q.status IN ('REQUESTED','ACCEPTED','IN_REVIEW','RESUBMITTED','REVISION_REQUESTED','COMPLETED')
            ORDER BY q.created_at DESC LIMIT 1`;
          if (duplicate[0]) submission = await tx.submission.findUnique({ where: { id: duplicate[0].id } });
        }
        if (input.submissionId && !submission) throw AppError.notFound("Submission not found in this project");
        if (submission && !await access.manage(submission, actor.id, role, tx)) throw AppError.forbidden("Only a manuscript author or project owner can send its next version");
        if (submission && ["accepted", "rejected", "withdrawn"].includes(submission.status)) throw AppError.conflict("This submission no longer accepts versions");
        if (submission && Boolean(submission.reviewScopeKey) !== excerpt) throw AppError.badRequest("Full manuscripts and excerpts must keep separate review histories.");
        if (submission?.reviewSourceManuscriptId && submission.reviewSourceManuscriptId !== manuscriptId) throw AppError.badRequest("Select a version of the original manuscript.");
        if (preparedArtifact?.sourceChecksum && !await tx.manuscriptCompilation.findFirst({ where: { id: input.compilationId, snapshotId: input.manuscriptSnapshotId, status: "SUCCESS", checksum: preparedArtifact.sourceChecksum, toolchain: preparedArtifact.metadata.compilerConfiguration as string | null }, select: { id: true } })) throw AppError.conflict("The source compilation changed. Preview again.");
        if (preparedArtifact?.sectionExcerpt && !await tx.manuscriptSnapshot.findFirst({ where: { id: input.manuscriptSnapshotId, workspaceId: manuscriptId, projectId: project.id, checksum: preparedArtifact.snapshot.checksum }, select: { id: true } })) throw AppError.conflict("The saved manuscript changed. Preview the selected sections again.");
        if (submission?.sourceReportId || submission?.sourceManuscriptId && manuscriptId && submission.sourceManuscriptId !== manuscriptId) throw AppError.badRequest("Select a version of the original manuscript");
        const canonical = manuscriptId && !excerpt ? await tx.submission.findUnique({ where: { sourceManuscriptId: manuscriptId } }) : null;
        if (canonical && submission && canonical.id !== submission.id) throw AppError.conflict("This manuscript already has a different review history");
        const context = await contextFor(tx, submission);
        const request = context.requests.find(item => item.mentorId === mentor.id);
        const active = request && ["REQUESTED", "ACCEPTED", "IN_REVIEW", "RESUBMITTED"].includes(request.status);
        if (request && (active || request.status === "REVISION_REQUESTED") && input.formalReviewRequired !== undefined && input.formalReviewRequired !== request.formalReviewRequired) {
          throw AppError.conflict("The purpose of an active review cannot be changed");
        }
        const current = submission?.currentRevisionId ? await tx.submissionRevision.findUnique({ where: { id: submission.currentRevisionId } }) : null;
        const currentSnapshot = current?.manuscriptSnapshotId ? await tx.manuscriptSnapshot.findUnique({ where: { id: current.manuscriptSnapshotId }, select: { checksum: true } }) : null;
        const priorScope = mentorReviewScopeView(current?.reviewScope);
        const onlyScope = (value: typeof priorScope) => JSON.stringify({ mode: value.mode, sections: value.sections ?? [], locator: value.locator ?? "", pages: value.pages ?? [] });
        const priorMetadata = current?.reviewScope as Record<string, unknown> | undefined;
        const same = current && current.checksumSha256 === checksum && onlyScope(priorScope) === onlyScope(preparedArtifact?.scope ?? scope)
          && (!preparedArtifact || !priorMetadata?.compilerConfiguration || priorMetadata.compilerConfiguration === preparedArtifact.metadata.compilerConfiguration)
          && (!input.manuscriptSnapshotId || excerpt || current.manuscriptSnapshotId === input.manuscriptSnapshotId || currentSnapshot?.checksum === snapshotDigest);
        let revision = same ? current : null;
        let resume: string | undefined;
        if (active && !same) throw AppError.conflict("This mentor is still reviewing the previous version. Open that request before sending another version.");
        if (request?.status === "REVISION_REQUESTED") {
          const responses = new Map((input.responses ?? []).map(item => [item.revisionItemId, item.responseText.trim()]));
          if (same && current?.id === request.revisionId) throw AppError.badRequest("The revised manuscript must differ from the reviewed version");
          if (request.items.some(item => !item.optional && !responses.get(item.id)) || [...responses.keys()].some(id => !request.items.some(item => item.id === id))) throw AppError.badRequest("Respond to each requested change before sending the next version");
          resume = request.id;
        }
        if (!revision) {
          if (submission && input.expectedRevisionNumber !== submission.currentRevisionNumber) throw AppError.conflict("The manuscript history changed. Reload it before sending.");
          if (!submission) {
            submission = await tx.submission.create({ data: { projectId: project.id, sourceManuscriptId: excerpt ? undefined : manuscriptId, reviewSourceManuscriptId: excerpt ? manuscriptId : undefined, reviewScopeKey: preparedArtifact?.scopeKey, createdById: actor.id, title: title!.slice(0, 300), submissionType: manuscriptId ? (await tx.draftWorkspace.findUniqueOrThrow({ where: { id: manuscriptId } })).documentType : "RESEARCH_PAPER", currentRevisionNumber: 1 } });
            await tx.submissionAuthor.create({ data: { submissionId: submission.id, userId: actor.id, position: 0 } });
          }
          const number = current ? submission.currentRevisionNumber + 1 : 1;
          revision = await tx.submissionRevision.create({ data: { submissionId: submission.id, revisionNumber: number, sourceRevisionId: current?.id, uploadedById: actor.id, storageUri: stored.uri, checksumSha256: checksum, sizeBytes: pdf.size, originalFileName: pdf.originalname, manuscriptSnapshotId: excerpt ? null : input.manuscriptSnapshotId, reviewScope: preparedArtifact?.metadata ?? JSON.parse(JSON.stringify(scope)), contentType: input.source === "SNAPSHOT" && !excerpt ? "LATEX" : "PDF", contentSnapshot: sourceText, responseToReview: input.message } });
          submission = await tx.submission.update({ where: { id: submission.id }, data: { sourceManuscriptId: excerpt ? null : manuscriptId ?? submission.sourceManuscriptId, currentRevisionId: revision.id, currentRevisionNumber: number } });
        }
        if (!submission) throw AppError.conflict("Manuscript history is unavailable");
        let requestId = request?.id, assignmentId: string | undefined;
        let notification: Awaited<ReturnType<typeof createAssignedMentorReview>>["notification"] | null = null;
        if (request && same && (active || (request.status === "COMPLETED" && (!input.formalReviewRequired || request.formalReviewRequired)))) {
          assignmentId = (await tx.reviewerAssignment.findFirstOrThrow({ where: { reviewRequestId: request.id, reviewerId: mentor.id } })).id;
        } else if (resume) assignmentId = (await tx.reviewerAssignment.findFirstOrThrow({ where: { reviewRequestId: resume, reviewerId: mentor.id } })).id;
        else { const created = await createAssignedMentorReview(tx, { submissionId: submission.id, revisionId: revision.id, reviewerId: mentor.id, senderId: actor.id, message: input.message, formalReviewRequired: input.formalReviewRequired }); requestId = created.request.id; assignmentId = created.assignment.id; notification = created.notification; }
        const result: MentorManuscriptSendResult = { submissionId: submission.id, revisionId: revision.id, revisionNumber: revision.revisionNumber, requestId: requestId!, assignmentId: assignmentId!, reused: Boolean(same && request && !notification && !resume) };
        await tx.projectActivity.create({ data: { projectId: project.id, actorId: actor.id, type: "MENTOR_MANUSCRIPT_PREPARED", entityKind: "SUBMISSION", entityId: submission.id, sourceModule: "submissions", artifactVersion: revision.revisionNumber, idempotencyKey: receiptKey, metadata: JSON.parse(JSON.stringify({ fingerprint, result, resume })) } });
        await researchLedgerService.record({ tx, projectId: project.id, actorId: actor.id, eventType: "MENTOR_MANUSCRIPT_PREPARED", resourceKind: "SUBMISSION_REVISION", resourceId: revision.id, checksumSha256: checksum, visibility: "PROJECT_TEAM", retentionClass: "RESEARCH_EVIDENCE", metadata: { source: input.source, snapshotId: input.manuscriptSnapshotId, compilationId: input.compilationId } });
        return { result, resume, notification, retained: !same };
      });
      retained = staged.retained;
      if (staged.resume) {
        const request = await db.reviewRequest.findUniqueOrThrow({ where: { id: staged.resume } });
        if (!(request.artifactRevisionId === staged.result.revisionId && ["RESUBMITTED", "IN_REVIEW", "COMPLETED"].includes(request.status))) {
          const nonEmptyResponses = (input.responses ?? []).filter(item => item.responseText.trim().length > 0);
          await reviewRequestService.resubmit(staged.resume, actor.id, { revisionId: staged.result.revisionId, responses: nonEmptyResponses });
        }
      }
      if (staged.notification) {
        // Notification row is already durably persisted inside the transaction; dispatch asynchronously so slow transport never stalls HTTP response.
        void dispatchReviewNotifications([staged.notification]).catch((err) => {
          logger.warn({ err, submissionId: staged.result.submissionId }, "Deferred mentor notification dispatch failed; recoverable via background sweep");
        });
      }
      logger.info(
        {
          submissionId: staged.result.submissionId,
          revisionNumber: staged.result.revisionNumber,
          source: input.source,
          pdfBytes: pdf.size,
          validateMs,
          storageMs,
          totalMs: Math.round(performance.now() - startedAt),
          reused: staged.result.reused,
        },
        "mentor manuscript sent",
      );
      return staged.result;
    } finally {
      if (!retained) {
        // A lost commit acknowledgement must never delete an already-linked PDF.
        // During a DB outage, retain the private file rather than guessing rollback.
        try { if (!await db.submissionRevision.findFirst({ where: { storageUri: stored.uri }, select: { id: true } })) await pdfStorageService.deletePdf(stored.uri); }
        catch { logger.warn("Deferred unused mentor PDF cleanup; no retained revision was deleted"); }
      }
    }
  },
};
