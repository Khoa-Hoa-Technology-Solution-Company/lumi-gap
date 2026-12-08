import { randomUUID } from "node:crypto";
import type { GapResearchView, PlanQuestion } from "@trend/shared-types";
import type { z } from "zod";
import type { assessGapSchema, reviseGapSchema, linkGapEvidenceSchema, deriveQuestionSchema } from "./dto/project-research.schema.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, workspaceEvent, expectWorkspaceVersion, jsonSnapshot, workspaceId, type WorkspaceContext } from "./workspace-access.js";
import { evidenceItem, researchPaper, reviewEvidenceInContext, discoveryEvidenceIsCurrent } from "./project-evidence.service.js";

import { recordGapPacket } from "./gap-revision.js";
import { feasibilitySummary, feasibilitySummaries } from "./feasibility-summary.js";
import { assertFeasibleForSupport, distinctPaperCount } from "./literature.rules.js";
import { notificationService } from "../notifications/notification.service.js";
import { notificationText } from "../notifications/notification-messages.js";
import { importedGapSource, importGapCandidateWithSources } from "./project-gap-import.js";
import { effectiveMentorAccess } from "./mentor-access.service.js";
import { assertGapNotClosed, clearGapClosure, gapScopeHash, WITNESS_EVIDENCE_TYPE } from "../gap-closure/closure-scope.js";
import { validationAfterLinkingEvidence } from "../gaps/gap-revision-request.js";

export async function projectGap(context: WorkspaceContext, id: string) {
  const row = await context.tx.researchGap.findFirst({ where: { ...workspaceId(id), projectId: context.project.id } });
  if (!row) throw AppError.notFound("Project gap candidate not found"); return row;
}
/** A packet contains exact extraction revision IDs, never a pointer to mutable evidence alone. */
export async function captureGapRevision(context: WorkspaceContext, gapId: string) {
  const gap = await projectGap(context, gapId); gapId = gap.id;
  return recordGapPacket(context.tx, gap.id, context.actorId);
}
async function eligibleEvidence(context: WorkspaceContext, gapId: string) {
  const links = await context.tx.gapEvidenceRecord.findMany({ where: { gapId } });
  const checked: typeof links = [];
  for (const link of links) {
    if (!link.evidenceItemId || !link.evidenceRevisionId) continue;
    const item = await evidenceItem(context, link.evidenceItemId), source = await researchPaper(context, item.paperId);
    const revision = await context.tx.projectWorkspaceRevision.findUnique({ where: { id: link.evidenceRevisionId } });
    if (item.reviewState === "ACCEPTED" && item.version === revision?.version && source.screeningStatus === "INCLUDED" && await discoveryEvidenceIsCurrent(context, item)) checked.push(link);
  }
  if (links.some(link => link.evidenceItemId && !checked.some(item => item.id === link.id))) throw AppError.conflict("A linked extraction changed. Review and relink all current evidence revisions");
  return checked;
}
/** Links one human-accepted extraction (exact revision) to a gap. The caller bumps the gap version and records packets. */
export async function linkEvidenceInContext(context: WorkspaceContext, gapId: string, item: Awaited<ReturnType<typeof evidenceItem>>, kind: "SUPPORTING" | "COUNTER", explanation: string) {
  const source = await researchPaper(context, item.paperId);
  if (item.reviewState !== "ACCEPTED" || source.screeningStatus !== "INCLUDED") throw AppError.badRequest("Link a human-reviewed extraction from an included project paper");
  const revision = await context.tx.projectWorkspaceRevision.findFirst({ where: { projectId: context.project.id, entityKind: "EXTRACTION", entityId: item.id, version: item.version } });
  if (!revision) throw AppError.conflict("The accepted evidence revision is unavailable");
  const evidenceType = `EXTRACTION:${item.id}`;
  const values = { evidenceItemId: item.id, evidenceRevisionId: revision.id, excerpt: item.quotation || item.claim, sourceLocation: item.locator || "Human interpretation, see source", projectPaperId: source.id, explanation, addedById: context.actorId };
  const link = await context.tx.gapEvidenceRecord.upsert({ where: { gapId_paperId_evidenceKind_evidenceType: { gapId, paperId: item.paperId, evidenceKind: kind, evidenceType } }, create: { ...values, gapId, paperId: item.paperId, evidenceKind: kind, evidenceType }, update: values });
  await context.tx.researchGapPaper.upsert({ where: { gapId_paperId_kind: { gapId, paperId: item.paperId, kind: kind === "SUPPORTING" ? "supporting" : "evidence" } }, create: { gapId, paperId: item.paperId, kind: kind === "SUPPORTING" ? "supporting" : "evidence", position: 0 }, update: {} });
  return { link, revision };
}
export const projectGapResearchService = {
  importCandidate: importGapCandidateWithSources,
  async guidance(projectId: string, actorId: string, gapId: string, input: { note: string; expectedVersion: number; clientKey: string }) {
    return withWorkspace(projectId, actorId, { write: true, mentor: true }, async context => {
      const gap = await projectGap(context, gapId);
      const prior = await context.tx.projectActivity.findFirst({ where: { projectId: context.project.id, actorId: context.actorId, type: "MENTOR_GUIDANCE", metadata: { path: ["clientKey"], equals: input.clientKey } } });
      if (prior) {
        const meta = prior.metadata as { note: string; gapVersion: number };
        if (prior.entityId !== gap.id || meta.note !== input.note || meta.gapVersion !== input.expectedVersion) throw AppError.conflict("This feedback key was used for another comment");
        return { id: prior.id };
      }
      expectWorkspaceVersion(gap.version, input.expectedVersion);
      await captureGapRevision(context, gap.id);
      const note = await workspaceEvent(context, "MENTOR_GUIDANCE", "GAP", gap.id, { note: input.note, gapVersion: gap.version, attribution: context.role ? "TEAM" : "MENTOR", clientKey: input.clientKey });
      // Legacy notes remain in history. Never broadcast private gap context to every mentor.
      const sharedAccess = context.role ? await context.tx.mentorResourceShare.findMany({ where: { projectId: context.project.id, kind: "GAP", resourceId: gap.id, revokedAt: null }, select: { accessId: true } }) : [];
      const grants = context.role ? await context.tx.mentorAccess.findMany({ where: { id: { in: sharedAccess.map(share => share.accessId) }, projectId: context.project.id, revokedAt: null, permissions: { has: "GAPS_VIEW" } } }) : [];
      const recipients = context.role ? (await Promise.all(grants.map(async grant => await effectiveMentorAccess(context.tx, grant) ? grant.mentorUserId : null))).filter((id): id is string => Boolean(id)) : [context.project.ownerId];
      for (const userId of new Set(recipients.filter(id => id !== context.actorId))) await notificationService.create({ userId, type: context.role ? "PROJECT_WORKSPACE_GAP_GUIDANCE" : "PROJECT_WORKSPACE_MENTOR_FEEDBACK", ...notificationText("workspace.gap_feedback"), targetKind: "project", targetId: context.project.id, eventKey: `WORKSPACE:GAP_GUIDANCE:${note.id}:${userId}`, emailStatus: "SKIPPED" }, context.tx);
      return { id: note.id };
    });
  },
  async detail(projectId: string, actorId: string, gapId: string): Promise<GapResearchView> {
    return withWorkspace(projectId, actorId, { mentor: true }, async context => {
      const gap = await projectGap(context, gapId); gapId = gap.id;
      const importedFrom = importedGapSource(gap.projectEvidence);
      const original = importedFrom ? await context.tx.researchGap.findUnique({ where: { id: importedFrom.gapId }, select: { version: true, updatedAt: true, userId: true, projectId: true } }) : null;
      const referencedPapers = importedFrom ? await context.tx.paper.findMany({ where: { id: { in: importedFrom.paperReferences.map(ref => ref.paperId) } }, select: { id: true, updatedAt: true, dataStatus: true } }) : [];
      const importSourceChanged = Boolean(importedFrom && (!original || original.version !== importedFrom.version || original.updatedAt.toISOString() !== importedFrom.sourceUpdatedAt || importedFrom.paperReferences.some(ref => { const paper = referencedPapers.find(row => row.id === ref.paperId); return !paper || paper.dataStatus !== "active" || paper.updatedAt.toISOString() !== ref.updatedAt; })));
      const [evidence, history, plan] = await Promise.all([
        context.tx.gapEvidenceRecord.findMany({ where: { gapId }, orderBy: { createdAt: "asc" } }),
        context.tx.projectWorkspaceRevision.findMany({ where: { projectId: context.project.id, entityKind: "GAP", entityId: gapId }, orderBy: { version: "desc" }, take: 100 }),
        context.tx.researchPlan.findUnique({ where: { projectId: context.project.id } }),
      ]);
      const items = await context.tx.projectEvidenceItem.findMany({ where: { projectId: context.project.id, id: { in: evidence.flatMap(row => row.evidenceItemId ? [row.evidenceItemId] : []) } } });
      const revisions = await context.tx.projectWorkspaceRevision.findMany({ where: { id: { in: evidence.flatMap(row => row.evidenceRevisionId ? [row.evidenceRevisionId] : []) }, projectId: context.project.id, entityKind: "EXTRACTION" } });
      const papers = await context.tx.paper.findMany({ where: { id: { in: evidence.map(row => row.paperId) } }, select: { id: true, title: true } });
      const sources = await context.tx.projectPaper.findMany({ where: { projectId: context.project.id, paperId: { in: evidence.map(row => row.paperId) } }, select: { paperId: true, screeningStatus: true } });
      const questions = (Array.isArray(plan?.questions) ? plan.questions as unknown as PlanQuestion[] : []).filter(question => question.sourceGapId === gapId);
      const discussions = context.role ? await context.tx.projectDiscussion.findMany({ where: { projectId: context.project.id, targetKind: "GAP", targetId: gap.id }, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, title: true, body: true, status: true } }) : [];
      const feedback = await context.tx.projectActivity.findMany({ where: { projectId: context.project.id, type: "MENTOR_GUIDANCE", entityKind: "GAP", entityId: gap.id }, orderBy: { createdAt: "desc" }, take: 50 });
      const authors = await context.tx.user.findMany({ where: { id: { in: feedback.flatMap(row => row.actorId ? [row.actorId] : []) } }, select: { id: true, fullName: true } });
      const relatedLinks = await context.tx.researchGapPaper.findMany({ where: { gapId: gap.id } });
      const relatedSources = await context.tx.projectPaper.findMany({ where: { projectId: context.project.id, paperId: { in: relatedLinks.map(row => row.paperId) } }, select: { paperId: true } });
      const relatedLiterature = await context.tx.paper.findMany({ where: { id: { in: relatedSources.map(row => row.paperId) } }, select: { id: true, title: true, publicationYear: true } });
      const currentItems = new Set<string>();
      for (const item of items) if (await discoveryEvidenceIsCurrent(context, item)) currentItems.add(item.id);
      const promoted = await context.tx.projectLimitation.findMany({ where: { projectId: context.project.id, gapId: gap.id }, select: { id: true, statement: true } });
      const promotedSources = await context.tx.projectLimitationSource.findMany({ where: { limitationId: { in: promoted.map(row => row.id) } }, select: { limitationId: true, evidenceItemId: true } });
      const promotedItems = await context.tx.projectEvidenceItem.findMany({ where: { id: { in: promotedSources.map(row => row.evidenceItemId) } }, select: { id: true, paperId: true } });
      const limitations = promoted.map(row => ({ id: row.id, statement: row.statement, paperCount: distinctPaperCount(promotedItems.filter(item => promotedSources.some(source => source.limitationId === row.id && source.evidenceItemId === item.id))) }));
      const feasibility = (await feasibilitySummaries(context.tx, context.project.id, "GAP", [gap.id])).get(gap.id);
      const shareImport = context.role ? importedFrom : importedFrom && {
        ...importedFrom, evidenceReferences: importedFrom.evidenceReferences.map(({ excerpt: _excerpt, explanation: _explanation, ...reference }) => reference),
      };
      const importedPaperIdsInProject = importedFrom && context.role
        ? (await context.tx.projectPaper.findMany({ where: { projectId: context.project.id, paperId: { in: importedFrom.paperReferences.map(ref => ref.paperId) } }, select: { paperId: true } })).map(item => item.paperId)
        : undefined;
      const { projectEvidence: _discovery, ...mentorGap } = gap;
      const historyView = context.role ? history : history.map(row => {
        const { projectEvidence: _source, ...snapshot } = row.snapshot as Record<string, unknown>;
        return { ...row, snapshot };
      });
      return { importedFrom: shareImport, importedPaperIdsInProject, importSourceChanged, canOpenImportSource: Boolean(original && !original.projectId && original.userId === context.actorId), feasibility, limitations, gap: jsonSnapshot(context.role ? gap : mentorGap), relatedLiterature: relatedLiterature.map(row => ({ paperId: row.id, title: row.title, publicationYear: row.publicationYear || null, suggestedSupport: relatedLinks.some(link => link.paperId === row.id && link.kind === "supporting") })), canContribute: context.project.status !== "ARCHIVED", canRequestExpertReview: context.role === "OWNER" && context.project.status !== "ARCHIVED", discussions, guidance: feedback.map(row => ({ id: row.id, author: authors.find(user => user.id === row.actorId)?.fullName ?? "Researcher", createdAt: row.createdAt.toISOString(), ...(row.metadata as { note: string; gapVersion: number; attribution: string }) })), questions, history: jsonSnapshot(historyView), evidence: evidence.map(row => {
        const item = items.find(candidate => candidate.id === row.evidenceItemId), revision = revisions.find(candidate => candidate.id === row.evidenceRevisionId);
        const snapshot = revision?.snapshot as { reviewState?: string } | undefined;
        return { ...row, sourceTitle: papers.find(paper => paper.id === row.paperId)?.title ?? "", reviewed: snapshot?.reviewState === "ACCEPTED", evidenceVersion: item?.version, reviewState: item?.reviewState, discovery: Boolean((item?.sourceSnapshot as { analysisId?: string } | undefined)?.analysisId), claim: item?.claim, methodology: item?.methodology, limitations: item?.limitations, sourceChanged: Boolean(item && (item.version !== revision?.version || !currentItems.has(item.id) || sources.find(source => source.paperId === row.paperId)?.screeningStatus !== "INCLUDED")) };
      }) } as unknown as GapResearchView;
    });
  },
  async revise(projectId: string, actorId: string, gapId: string, input: z.infer<typeof reviseGapSchema>) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const gap = await projectGap(context, gapId); gapId = gap.id; expectWorkspaceVersion(gap.version, input.expectedVersion); await captureGapRevision(context, gapId);
      const { expectedVersion: _version, questionFacets, suggestedResearchQuestion, ...content } = input;
      const revisedScope = gapScopeHash({ ...gap, ...content, suggestedResearchQuestion: suggestedResearchQuestion ?? gap.suggestedResearchQuestion, questionFacets: questionFacets ?? gap.questionFacets }) !== gapScopeHash(gap);
      if (!revisedScope && content.title === gap.title && content.rationale === gap.rationale) throw AppError.badRequest("Change the candidate before saving a new revision");
      if (revisedScope) await context.tx.gapEvidenceRecord.deleteMany({ where: { gapId, evidenceType: WITNESS_EVIDENCE_TYPE } });
      const next = await context.tx.researchGap.update({ where: { id: gapId }, data: {
        ...content, suggestedResearchQuestion, questionFacets: questionFacets && jsonSnapshot(questionFacets),
        observedLimitation: content.description, significanceExplanation: content.rationale,
        version: { increment: 1 }, assessmentStatus: "PROPOSED", assessmentRationale: "",
        validationStatus: !revisedScope && gap.validationStatus === "REFINED" ? "REFINED" : "CANDIDATE",
        ...(revisedScope ? clearGapClosure : {}),
      } });
      await captureGapRevision(context, gapId); await workspaceEvent(context, "GAP_REVISED", "GAP", gapId); return next;
    });
  },
  async link(projectId: string, actorId: string, gapId: string, input: z.infer<typeof linkGapEvidenceSchema>) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const gap = await projectGap(context, gapId); gapId = gap.id; const item = await evidenceItem(context, input.evidenceItemId);
      expectWorkspaceVersion(gap.version, input.expectedVersion); expectWorkspaceVersion(item.version, input.expectedEvidenceVersion);
      await captureGapRevision(context, gapId);
      const { link, revision } = await linkEvidenceInContext(context, gapId, item, input.kind, input.explanation);
      const validationStatus = await validationAfterLinkingEvidence(context.tx, gap);
      await context.tx.researchGap.update({ where: { id: gapId }, data: { version: { increment: 1 }, assessmentStatus: "PROPOSED", assessmentRationale: "", validationStatus } });
      await captureGapRevision(context, gapId); await workspaceEvent(context, "EVIDENCE_LINKED", "GAP", gapId, { kind: input.kind, revisionId: revision.id }); return link;
    });
  },
  async assess(projectId: string, actorId: string, gapId: string, input: z.infer<typeof assessGapSchema>) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const gap = await projectGap(context, gapId); gapId = gap.id; expectWorkspaceVersion(gap.version, input.expectedVersion);
      if (input.status === "TEAM_SUPPORTED") assertGapNotClosed(gap);
      if (input.reviewedEvidence?.length) {
        if (new Set(input.reviewedEvidence.map(item => item.id)).size !== input.reviewedEvidence.length) throw AppError.badRequest("Select each evidence revision once");
        if (input.status !== "TEAM_SUPPORTED") throw AppError.badRequest("Evidence confirmation is only used when recording team support");
        const links = await context.tx.gapEvidenceRecord.findMany({ where: { gapId } });
        for (const selection of input.reviewedEvidence) {
          const link = links.find(link => link.evidenceItemId === selection.id);
          const item = await evidenceItem(context, selection.id);
          if (!link || item.origin !== "AI_SUGGESTED" || !(item.sourceSnapshot as { analysisId?: string }).analysisId) throw AppError.badRequest("Review only this candidate's discovery evidence");
          const reviewed = await reviewEvidenceInContext(context, item.id, { state: "ACCEPTED", expectedVersion: selection.version, rationale: input.rationale });
          const revision = await context.tx.projectWorkspaceRevision.findFirstOrThrow({ where: { projectId: context.project.id, entityKind: "EXTRACTION", entityId: reviewed.id, version: reviewed.version } });
          await context.tx.gapEvidenceRecord.update({ where: { id: link.id }, data: { evidenceRevisionId: revision.id } });
        }
      }
      if (input.status === "TEAM_SUPPORTED" && !(await eligibleEvidence(context, gapId)).some(row => row.evidenceKind === "SUPPORTING")) throw AppError.badRequest("Review and link supporting evidence before recording team support");
      if (input.status === "TEAM_SUPPORTED") assertFeasibleForSupport(await feasibilitySummary(context.tx, context.project.id, "GAP", gapId));
      await captureGapRevision(context, gapId);
      const next = await context.tx.researchGap.update({ where: { id: gapId }, data: { assessmentStatus: input.status, assessmentRationale: input.rationale, version: { increment: 1 }, validationStatus: gap.validationStatus === "REFINED" ? "REFINED" : "CANDIDATE" } });
      await captureGapRevision(context, gapId); await workspaceEvent(context, "GAP_ASSESSED", "GAP", gapId, { status: input.status, rationale: input.rationale }); return next;
    });
  },
  async derive(projectId: string, actorId: string, gapId: string, input: z.infer<typeof deriveQuestionSchema>) {
    return withWorkspace(projectId, actorId, { write: true }, async context => {
      const gap = await projectGap(context, gapId); gapId = gap.id; const plan = await context.tx.researchPlan.findUniqueOrThrow({ where: { projectId: context.project.id } });
      const prior = await context.tx.projectActivity.findFirst({ where: { projectId: context.project.id, type: "QUESTION_DERIVED", entityId: input.clientKey } });
      if (prior) { const payload = prior.metadata as { gapId: string; text: string; questionId: string }; if (payload.gapId !== gapId || payload.text !== input.text) throw AppError.conflict("This request key belongs to another question"); return { questionId: payload.questionId }; }
      expectWorkspaceVersion(gap.version, input.expectedVersion); expectWorkspaceVersion(plan.version, input.expectedPlanVersion);
      assertGapNotClosed(gap);
      if (gap.assessmentStatus !== "TEAM_SUPPORTED") throw AppError.badRequest("Record team support before deriving a research question");
      const links = await eligibleEvidence(context, gapId);
      if (!links.some(row => row.evidenceKind === "SUPPORTING")) throw AppError.conflict("The supporting evidence changed. Review the candidate before deriving a question");
      const questions = (Array.isArray(plan.questions) ? plan.questions : []) as unknown as PlanQuestion[];
      if (questions.length >= 20) throw AppError.badRequest("This plan already contains 20 questions");
      await captureGapRevision(context, gapId);
      const question = { id: randomUUID(), text: input.text, sourceGapId: gapId, sourceGapVersion: gap.version, evidenceIds: links.map(row => row.id), sourceEvidenceRevisionIds: links.map(row => row.evidenceRevisionId!) };
      await context.tx.researchPlan.update({ where: { id: plan.id }, data: { questions: jsonSnapshot([...questions, question]), version: { increment: 1 }, updatedById: context.actorId } });
      await workspaceEvent(context, "QUESTION_DERIVED", "QUESTION", input.clientKey, { questionId: question.id, gapId, text: input.text }); return { questionId: question.id };
    });
  },
};
