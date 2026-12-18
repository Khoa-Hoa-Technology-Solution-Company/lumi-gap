import { z } from "zod";
import type {
  ManuscriptAdoptedEvidenceRecord,
  ManuscriptResearchSourceEvidence,
  ManuscriptResearchSourceNote,
  ManuscriptResearchSourcesResponse,
  PlanQuestion,
} from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, type WorkspaceContext } from "../projects/workspace-access.js";
import { evidenceEligibility } from "../projects/evidence-eligibility.js";
import { evidenceScope, evidenceSourceChanged, evidenceStatus, extractionQuestions } from "../projects/evidence-presentation.js";
import { publishedScreeningRounds } from "../projects/screening-effective.js";
import { researchLedgerService } from "../audit/research-ledger.service.js";
import { analyzePaperCitationInManuscript } from "./manuscript-citation-usage.js";
import { citationKey, sourceText } from "./manuscript-source.js";

type Tx = Prisma.TransactionClient;

export const researchSourcesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(["VERIFIED", "ALL"]).optional().default("VERIFIED"),
  questionId: z.string().trim().max(80).optional(),
  theme: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(200).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
}).strict();

export const adoptEvidenceSchema = z.object({
  evidenceId: z.string().uuid(),
  expectedVersion: z.number().int().min(1),
  fileId: z.string().uuid().optional(),
  sequence: z.number().int().min(0).optional(),
  citationKey: z.string().trim().max(120).optional(),
}).strict();

export interface AdoptedEvidenceLedgerEntry {
  evidenceId: string;
  version: number;
  paperId: string;
  citationKey: string | null;
  claim?: string;
  fileId?: string | null;
  sequence?: number | null;
  runId?: string | null;
  mode: "AI" | "MANUAL";
  adoptedAt: string;
  adoptedById: string;
}

/**
 * Extract immutable adopted-evidence provenance from existing ResearchEvidenceEvent ledger rows
 * (no new Prisma tables or migrations required).
 */
export async function loadManuscriptAdoptedEvidence(
  tx: Tx,
  projectId: string,
  manuscriptId: string,
): Promise<ManuscriptAdoptedEvidenceRecord[]> {
  if (typeof tx.researchEvidenceEvent?.findMany !== "function") return [];

  const [ledgerEvents, acceptances] = await Promise.all([
    tx.researchEvidenceEvent.findMany({
      where: {
        projectId,
        eventType: { in: ["MANUSCRIPT_AI_ACCEPTED", "MANUSCRIPT_EVIDENCE_ADOPTED"] },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: {
        id: true,
        actorId: true,
        eventType: true,
        resourceKind: true,
        resourceId: true,
        metadata: true,
        createdAt: true,
      },
    }),
    typeof tx.manuscriptAiAcceptance?.findMany === "function"
      ? tx.manuscriptAiAcceptance.findMany({
          where: { projectId, workspaceId: manuscriptId },
          select: { id: true, runId: true, fileId: true, sequence: true },
          take: 300,
        })
      : Promise.resolve([]),
  ]);

  const acceptanceById = new Map(acceptances.map(a => [a.id, a]));
  const rawEntries: AdoptedEvidenceLedgerEntry[] = [];

  for (const ev of ledgerEvents) {
    const meta = (ev.metadata ?? {}) as Record<string, unknown>;
    if (ev.eventType === "MANUSCRIPT_EVIDENCE_ADOPTED") {
      if (ev.resourceId !== manuscriptId) continue;
      if (typeof meta.evidenceId !== "string" || typeof meta.evidenceVersion !== "number" || typeof meta.paperId !== "string") continue;
      rawEntries.push({
        evidenceId: meta.evidenceId,
        version: meta.evidenceVersion,
        paperId: meta.paperId,
        citationKey: typeof meta.citationKey === "string" ? meta.citationKey : null,
        claim: typeof meta.claim === "string" ? meta.claim : undefined,
        fileId: typeof meta.fileId === "string" ? meta.fileId : null,
        sequence: typeof meta.sequence === "number" ? meta.sequence : null,
        mode: "MANUAL",
        adoptedAt: ev.createdAt.toISOString(),
        adoptedById: ev.actorId ?? "",
      });
    } else if (ev.eventType === "MANUSCRIPT_AI_ACCEPTED") {
      const acc = ev.resourceId ? acceptanceById.get(ev.resourceId) : undefined;
      const belongsToManuscript = Boolean(acc) || meta.manuscriptId === manuscriptId;
      if (!belongsToManuscript) continue;
      const adoptedList = Array.isArray(meta.adoptedEvidence) ? meta.adoptedEvidence : [];
      for (const item of adoptedList) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        if (typeof rec.evidenceId !== "string" || typeof rec.version !== "number" || typeof rec.paperId !== "string") continue;
        rawEntries.push({
          evidenceId: rec.evidenceId,
          version: rec.version,
          paperId: rec.paperId,
          citationKey: typeof rec.citationKey === "string" ? rec.citationKey : null,
          claim: typeof rec.claim === "string" ? rec.claim : undefined,
          fileId: typeof meta.fileId === "string" ? meta.fileId : acc?.fileId ?? null,
          sequence: typeof meta.sequence === "number" ? meta.sequence : acc?.sequence ?? null,
          runId: typeof meta.runId === "string" ? meta.runId : acc?.runId ?? null,
          mode: "AI",
          adoptedAt: ev.createdAt.toISOString(),
          adoptedById: ev.actorId ?? "",
        });
      }
    }
  }

  if (!rawEntries.length) return [];

  // Deduplicate by (evidenceId, version, mode) keeping the latest timestamp.
  const deduped = new Map<string, AdoptedEvidenceLedgerEntry>();
  for (const entry of rawEntries) {
    const key = `${entry.evidenceId}:${entry.version}:${entry.mode}`;
    if (!deduped.has(key)) deduped.set(key, entry);
  }
  const entries = [...deduped.values()];
  const evidenceIds = [...new Set(entries.map(e => e.evidenceId))];
  const paperIds = [...new Set(entries.map(e => e.paperId))];
  const actorIds = [...new Set(entries.map(e => e.adoptedById).filter(Boolean))];

  const [liveItems, papers, documents, eligibilityMap, actors] = await Promise.all([
    typeof tx.projectEvidenceItem?.findMany === "function"
      ? tx.projectEvidenceItem.findMany({
          where: { projectId, id: { in: evidenceIds } },
          select: { id: true, version: true, reviewState: true, claim: true, sourceSnapshot: true },
        })
      : Promise.resolve([]),
    typeof tx.paper?.findMany === "function"
      ? tx.paper.findMany({
          where: { id: { in: paperIds } },
          select: { id: true, title: true, abstractText: true, doi: true, pdfPath: true, paperLink: true, openAccessUrl: true, dataStatus: true },
        })
      : Promise.resolve([]),
    typeof tx.paperDocument?.findMany === "function"
      ? tx.paperDocument.findMany({
          where: { paperId: { in: paperIds } },
          select: { paperId: true, status: true, contentHash: true, sourceHash: true },
        })
      : Promise.resolve([]),
    evidenceEligibility(tx, projectId, paperIds),
    typeof tx.user?.findMany === "function"
      ? tx.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } })
      : Promise.resolve([]),
  ]);

  const liveById = new Map(liveItems.map(i => [i.id, i]));
  const paperById = new Map(papers.map(p => [p.id, p]));
  const docByPaper = new Map(documents.map(d => [d.paperId, d]));
  const actorById = new Map(actors.map(u => [u.id, u.fullName]));

  return entries.map(entry => {
    const live = liveById.get(entry.evidenceId);
    const paper = paperById.get(entry.paperId);
    const doc = docByPaper.get(entry.paperId);
    const elig = eligibilityMap.get(entry.paperId);
    const isEligible = Boolean(elig?.eligible && paper?.dataStatus !== "removed");
    const staleReasons: string[] = [];

    if (!live) {
      staleReasons.push("Bản trích xuất không còn tồn tại trong dự án.");
    } else {
      if (live.version !== entry.version) {
        staleReasons.push(`Minh chứng đã được chỉnh sửa từ v${entry.version} lên v${live.version}.`);
      }
      if (live.reviewState !== "ACCEPTED") {
        staleReasons.push(
          live.reviewState === "REJECTED"
            ? "Minh chứng đã bị từ chối kiểm chứng."
            : "Minh chứng đang chờ kiểm chứng lại.",
        );
      }
      if (evidenceSourceChanged((live.sourceSnapshot ?? {}) as Record<string, unknown>, paper, doc)) {
        staleReasons.push("Văn bản nguồn hoặc tài liệu lập chỉ mục đã thay đổi.");
      }
    }
    if (!isEligible) {
      staleReasons.push(elig?.eligibilityReason || "Tài liệu nguồn không còn đủ điều kiện sàng lọc chính thức.");
    }

    return {
      evidenceId: entry.evidenceId,
      adoptedVersion: entry.version,
      currentVersion: live?.version ?? null,
      paperId: entry.paperId,
      paperTitle: paper?.title ?? "",
      citationKey: entry.citationKey,
      claim: entry.claim ?? live?.claim ?? "",
      adoptedAt: entry.adoptedAt,
      adoptedByName: actorById.get(entry.adoptedById) ?? "Thành viên",
      mode: entry.mode,
      fileId: entry.fileId ?? null,
      sequence: entry.sequence ?? null,
      runId: entry.runId ?? null,
      stale: staleReasons.length > 0,
      staleReasons,
      currentReviewState: live?.reviewState ?? null,
      eligible: isEligible,
    };
  });
}

async function ensureManuscript(context: WorkspaceContext, manuscriptId: string, write = false) {
  const row = await context.tx.draftWorkspace.findFirst({
    where: { id: manuscriptId, projectId: context.project.id, writingMode: "LATEX", deletedAt: null },
  });
  if (!row) throw AppError.notFound("Manuscript not found");
  if (write && row.archivedAt) throw AppError.conflict("Archived manuscripts are read-only");
  return row;
}

export const manuscriptResearchSourcesService = {
  async list(
    projectId: string,
    actorId: string,
    manuscriptId: string,
    rawQuery: unknown,
  ): Promise<ManuscriptResearchSourcesResponse> {
    const query = researchSourcesQuerySchema.parse(rawQuery ?? {});
    return withWorkspace(projectId, actorId, {}, async context => {
      await ensureManuscript(context, manuscriptId);
      const pid = context.project.id;

      const [links, plan, criteriaRows, evidenceRows, manuscriptFiles, projectGaps, adoptedEvidence] = await Promise.all([
        context.tx.projectPaper.findMany({
          where: { projectId: pid },
          select: { paperId: true, screeningStatus: true, notes: true, tags: true, updatedAt: true },
          take: 250,
        }),
        context.tx.researchPlan.findUnique({ where: { projectId: pid }, select: { questions: true } }),
        typeof context.tx.projectMatrixCriterion?.findMany === "function"
          ? context.tx.projectMatrixCriterion.findMany({
              where: { projectId: pid, archivedAt: null },
              orderBy: { position: "asc" },
              select: { id: true, label: true },
            })
          : Promise.resolve([]),
        context.tx.projectEvidenceItem.findMany({
          where: { projectId: pid },
          orderBy: [{ updatedAt: "desc" }],
          take: 300,
        }),
        context.tx.manuscriptFile.findMany({
          where: { workspaceId: manuscriptId, deletedAt: null, kind: "TEXT" },
          select: { path: true, crdtState: true },
        }),
        typeof context.tx.researchGap?.findMany === "function"
          ? context.tx.researchGap.findMany({ where: { projectId: pid }, select: { id: true, title: true }, take: 200 })
          : Promise.resolve([]),
        loadManuscriptAdoptedEvidence(context.tx, pid, manuscriptId),
      ]);
      const gapTitleById = new Map(projectGaps.map(g => [g.id, g.title]));
      const gapLinks =
        projectGaps.length && typeof context.tx.gapEvidenceRecord?.findMany === "function"
          ? await context.tx.gapEvidenceRecord.findMany({
              where: { gapId: { in: projectGaps.map(g => g.id) }, evidenceItemId: { not: null } },
              select: { evidenceItemId: true, gapId: true, evidenceKind: true },
              take: 300,
            })
          : [];

      const paperIds = [...new Set([...links.map(l => l.paperId), ...evidenceRows.map(e => e.paperId)])];
      const userIds = [...new Set(evidenceRows.flatMap(e => [e.extractedById, ...(e.reviewedById ? [e.reviewedById] : [])]))];

      const [papers, authors, documents, publishedRounds, eligibilityMap, users, extractionRevs] = await Promise.all([
        paperIds.length
          ? context.tx.paper.findMany({
              where: { id: { in: paperIds } },
              select: { id: true, title: true, abstractText: true, doi: true, publicationYear: true, journalName: true, pdfPath: true, paperLink: true, openAccessUrl: true },
            })
          : Promise.resolve([]),
        paperIds.length
          ? context.tx.paperAuthor.findMany({ where: { paperId: { in: paperIds } }, orderBy: { position: "asc" }, select: { paperId: true, displayName: true } })
          : Promise.resolve([]),
        paperIds.length && typeof context.tx.paperDocument?.findMany === "function"
          ? context.tx.paperDocument.findMany({ where: { paperId: { in: paperIds } }, select: { paperId: true, status: true, contentHash: true, sourceHash: true } })
          : Promise.resolve([]),
        paperIds.length && typeof context.tx.screeningRound?.findMany === "function"
          ? publishedScreeningRounds(context.tx, pid, paperIds)
          : Promise.resolve(new Map()),
        paperIds.length ? evidenceEligibility(context.tx, pid, paperIds) : Promise.resolve(new Map()),
        userIds.length ? context.tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : Promise.resolve([]),
        evidenceRows.length && typeof context.tx.projectWorkspaceRevision?.findMany === "function"
          ? context.tx.projectWorkspaceRevision.findMany({
              where: { projectId: pid, entityKind: "EXTRACTION", entityId: { in: evidenceRows.map(e => e.id) } },
              select: { id: true, entityId: true },
            })
          : Promise.resolve([]),
      ]);

      const combinedBib = manuscriptFiles.filter(f => f.path.endsWith(".bib")).map(f => f.crdtState ? sourceText(f.crdtState) : "").join("\n");
      const combinedTex = manuscriptFiles.filter(f => f.path.endsWith(".tex")).map(f => f.crdtState ? sourceText(f.crdtState) : "").join("\n");

      const paperById = new Map(papers.map(p => [p.id, p]));
      const docByPaper = new Map(documents.map(d => [d.paperId, d]));
      const userById = new Map(users.map(u => [u.id, u.fullName]));
      const authorsByPaper = new Map<string, string[]>();
      for (const a of authors) {
        const list = authorsByPaper.get(a.paperId) ?? [];
        list.push(a.displayName);
        authorsByPaper.set(a.paperId, list);
      }

      const citationByPaper = new Map<string, { citationKey: string; inBib: boolean; citedInTex: boolean }>();
      for (const p of papers) {
        const names = authorsByPaper.get(p.id) ?? [];
        const presence = analyzePaperCitationInManuscript(combinedBib, combinedTex, p.id, citationKey(p, names));
        citationByPaper.set(p.id, { citationKey: presence.citationKey, inBib: presence.inBib, citedInTex: presence.citedInTex });
      }

      const planQuestions = Array.isArray(plan?.questions) ? (plan.questions as unknown as PlanQuestion[]) : [];
      const revsByEvidence = new Map<string, Set<string>>();
      for (const r of extractionRevs) {
        const set = revsByEvidence.get(r.entityId) ?? new Set<string>();
        set.add(r.id);
        revsByEvidence.set(r.entityId, set);
      }

      const gapsByEvidence = new Map<string, Array<{ id: string; title: string; role: string }>>();
      for (const g of gapLinks) {
        if (!g.evidenceItemId) continue;
        const list = gapsByEvidence.get(g.evidenceItemId) ?? [];
        if (!list.some(item => item.id === g.gapId)) {
          list.push({ id: g.gapId, title: gapTitleById.get(g.gapId) ?? "", role: g.evidenceKind });
        }
        gapsByEvidence.set(g.evidenceItemId, list);
      }

      const adoptedByEvidence = new Map<string, ManuscriptAdoptedEvidenceRecord>();
      for (const rec of adoptedEvidence) {
        if (!adoptedByEvidence.has(rec.evidenceId)) adoptedByEvidence.set(rec.evidenceId, rec);
      }

      const allThemes = new Set<string>();
      const allEvidenceItems: ManuscriptResearchSourceEvidence[] = evidenceRows.map(row => {
        const paper = paperById.get(row.paperId);
        const doc = docByPaper.get(row.paperId);
        const elig = eligibilityMap.get(row.paperId);
        const isEligible = Boolean(elig ? elig.eligible : false);
        const snapshot = (row.sourceSnapshot ?? {}) as Record<string, unknown>;
        const sourceNeedsReview = !isEligible || evidenceSourceChanged(snapshot, paper, doc);
        const verificationStatus = evidenceStatus(row, sourceNeedsReview);
        const sourceScope = evidenceScope(snapshot);
        const cite = citationByPaper.get(row.paperId) ?? { citationKey: "", inBib: false, citedInTex: false };
        const relatedQuestions = extractionQuestions(snapshot, planQuestions, revsByEvidence.get(row.id) ?? new Set());
        const adopted = adoptedByEvidence.get(row.id);
        for (const t of row.themes) if (t.trim()) allThemes.add(t.trim());

        const rawCriteria = (row.criteriaValues && typeof row.criteriaValues === "object" && !Array.isArray(row.criteriaValues))
          ? row.criteriaValues as Record<string, unknown>
          : {};
        const criteriaValues: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawCriteria)) {
          if (typeof v === "string" && v.trim()) criteriaValues[k] = v.trim();
        }

        return {
          id: row.id,
          version: row.version,
          paperId: row.paperId,
          paperTitle: paper?.title ?? "",
          publicationYear: paper?.publicationYear ?? null,
          journalName: paper?.journalName ?? null,
          authors: authorsByPaper.get(row.paperId) ?? [],
          citationKey: cite.citationKey,
          inBib: cite.inBib,
          citedInTex: cite.citedInTex,
          claim: row.claim,
          quotation: row.quotation,
          locator: row.locator,
          context: row.context,
          methodology: row.methodology,
          population: row.population,
          results: row.results,
          limitations: row.limitations,
          themes: row.themes,
          criteriaValues,
          origin: row.origin as "HUMAN" | "AI_SUGGESTED",
          reviewState: row.reviewState as "PENDING" | "ACCEPTED" | "REJECTED",
          verificationStatus,
          sourceScope,
          sourceNeedsReview,
          eligible: isEligible,
          eligibilityReason: elig?.eligibilityReason ?? undefined,
          extractedByName: userById.get(row.extractedById) ?? "Thành viên",
          reviewedByName: row.reviewedById ? (userById.get(row.reviewedById) ?? "Thành viên") : null,
          relatedQuestions,
          relatedGaps: gapsByEvidence.get(row.id) ?? [],
          adoptedInManuscript: adopted
            ? {
                version: adopted.adoptedVersion,
                stale: adopted.stale,
                staleReasons: adopted.staleReasons,
                adoptedAt: adopted.adoptedAt,
                mode: adopted.mode,
              }
            : null,
          updatedAt: row.updatedAt.toISOString(),
        };
      });

      const qLower = query.q?.toLowerCase() ?? "";
      const filteredEvidence = allEvidenceItems.filter(item => {
        if (query.status === "VERIFIED" && (item.verificationStatus !== "VERIFIED" || !item.eligible)) return false;
        if (query.questionId && !item.relatedQuestions.some(q => q.id === query.questionId)) return false;
        if (query.theme && !item.themes.some(t => t.toLowerCase() === query.theme!.toLowerCase())) return false;
        if (qLower) {
          const haystack = [
            item.paperTitle,
            item.claim,
            item.methodology,
            item.population,
            item.results,
            item.limitations,
            item.context,
            item.quotation,
            item.locator,
            item.citationKey,
            ...item.themes,
            ...item.authors,
          ].join(" ").toLowerCase();
          if (!haystack.includes(qLower)) return false;
        }
        return true;
      });

      // Rank verified & eligible items first, then recently updated.
      filteredEvidence.sort((a, b) => {
        const rank = (x: ManuscriptResearchSourceEvidence) =>
          x.verificationStatus === "VERIFIED" && x.eligible ? 0 : x.verificationStatus === "NEEDS_VERIFICATION" ? 1 : x.verificationStatus === "DRAFT" ? 2 : 3;
        return rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt);
      });

      const offset = (query.page - 1) * query.pageSize;
      const pagedEvidence = filteredEvidence.slice(offset, offset + query.pageSize);

      // Project paper-level free-form research notes (always clearly distinct from verified evidence).
      const notes: ManuscriptResearchSourceNote[] = links
        .filter(l => Boolean(l.notes?.trim()))
        .map(l => {
          const paper = paperById.get(l.paperId);
          const round = publishedRounds.get(l.paperId);
          const elig = eligibilityMap.get(l.paperId);
          const cite = citationByPaper.get(l.paperId) ?? { citationKey: "", inBib: false, citedInTex: false };
          return {
            paperId: l.paperId,
            paperTitle: paper?.title ?? "",
            publicationYear: paper?.publicationYear ?? null,
            authors: authorsByPaper.get(l.paperId) ?? [],
            citationKey: cite.citationKey,
            notes: l.notes!.trim(),
            tags: l.tags,
            screeningStatus: round?.status ?? l.screeningStatus,
            eligible: Boolean(elig?.eligible),
            inBib: cite.inBib,
            citedInTex: cite.citedInTex,
            updatedAt: l.updatedAt.toISOString(),
          };
        })
        .filter(n => {
          if (!qLower) return true;
          return `${n.paperTitle} ${n.notes} ${n.tags.join(" ")} ${n.authors.join(" ")}`.toLowerCase().includes(qLower);
        })
        .sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.updatedAt.localeCompare(a.updatedAt));

      return {
        evidence: {
          items: pagedEvidence,
          total: filteredEvidence.length,
          page: query.page,
          pageSize: query.pageSize,
          hasNext: offset + query.pageSize < filteredEvidence.length,
        },
        notes,
        themes: [...allThemes].sort((a, b) => a.localeCompare(b)),
        questions: planQuestions.map(q => ({ id: q.id, text: q.text })),
        criteria: criteriaRows,
        adoptedEvidence,
      };
    });
  },

  async adopt(projectId: string, actorId: string, manuscriptId: string, raw: unknown) {
    const input = adoptEvidenceSchema.parse(raw);
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const draft = await ensureManuscript(context, manuscriptId, true);
      const item = await context.tx.projectEvidenceItem.findFirst({
        where: { id: input.evidenceId, projectId: context.project.id },
      });
      if (!item) throw AppError.notFound("Evidence item not found");
      if (item.version !== input.expectedVersion) {
        throw AppError.conflict("Minh chứng vừa được cập nhật lên phiên bản mới hơn. Hãy tải lại trước khi sử dụng.");
      }
      if (item.reviewState !== "ACCEPTED") {
        throw AppError.conflict("Chỉ minh chứng đã được kiểm chứng mới có thể ghi nhận làm căn cứ chính thức trong bản thảo.");
      }
      const elig = (await evidenceEligibility(context.tx, context.project.id, [item.paperId])).get(item.paperId);
      if (!elig?.eligible) {
        throw AppError.conflict(elig?.eligibilityReason || "Tài liệu nguồn hiện không còn đủ điều kiện sàng lọc.");
      }

      await researchLedgerService.record({
        tx: context.tx,
        projectId: context.project.id,
        actorId: context.actorId,
        eventType: "MANUSCRIPT_EVIDENCE_ADOPTED",
        resourceKind: "MANUSCRIPT",
        resourceId: manuscriptId,
        artifactVersion: draft.version,
        metadata: {
          manuscriptId,
          evidenceId: item.id,
          evidenceVersion: item.version,
          paperId: item.paperId,
          citationKey: input.citationKey ?? null,
          claim: item.claim.slice(0, 400),
          fileId: input.fileId ?? null,
          sequence: input.sequence ?? null,
        },
      });
      return { recorded: true, evidenceId: item.id, version: item.version };
    });
  },
};
