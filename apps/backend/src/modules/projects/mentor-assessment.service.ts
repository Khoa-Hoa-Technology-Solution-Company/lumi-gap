import type { SavedMentorAssessment, ValidatedMentorAiExplanation } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { creditService } from "../credits/credit.service.js";
import { getAiActionCost } from "../credits/credit-policy.js";
import { MENTOR_AI_EXPLANATION_PROMPT_VERSION } from "./mentor-recommendation.config.js";

type Context = { projectId: string; actorId: string; mentorId: string; locale: "vi" | "en"; contextHash: string; allowed: boolean };
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const cost = () => getAiActionCost("mentor_assessment");
function stored(row: { id: string; metadata: unknown }, context: Context, charged = false): SavedMentorAssessment {
  const analysis = record(row.metadata).analysis as ValidatedMentorAiExplanation | undefined;
  if (!analysis || analysis.source !== "AI_VALIDATED" || analysis.contextHash !== context.contextHash || analysis.promptVersion !== MENTOR_AI_EXPLANATION_PROMPT_VERSION || !analysis.invitationDraft || !analysis.researchProfile) throw AppError.conflict("Saved analysis is outdated. Please analyze again.");
  return { status: "CURRENT", cost: cost(), contextHash: context.contextHash, analysis, transactionId: row.id, generatedAt: analysis.generatedAt, charged };
}
export const mentorAssessmentService = {
  async read(context: Context): Promise<SavedMentorAssessment> {
    const empty: SavedMentorAssessment = { status: "NONE", cost: cost(), contextHash: context.contextHash };
    if (!context.allowed) return empty;
    const where = { userId: context.actorId, targetUuid: context.projectId, action: "mentor_assessment",
      AND: [{ metadata: { path: ["mentorId"], equals: context.mentorId } }, { metadata: { path: ["locale"], equals: context.locale } }] };
    const row = await getPrisma().creditTransaction.findFirst({ where: { ...where, status: "applied", AND: [...where.AND, { metadata: { path: ["contextHash"], equals: context.contextHash } }] }, orderBy: { createdAt: "desc" } });
    if (row) { try { return stored(row, context); } catch { return { ...empty, status: "STALE" }; } }
    // Never disclose text from a different evidence/privacy scope, even for an old paid result.
    const pending = await getPrisma().creditTransaction.findFirst({ where: { ...where, status: "pending", AND: [...where.AND, { metadata: { path: ["contextHash"], equals: context.contextHash } }] }, orderBy: { createdAt: "desc" } });
    if (pending && Number(record(pending.metadata).leaseUntil) > Date.now()) return { ...empty, status: "PROCESSING" };
    const old = await getPrisma().creditTransaction.findFirst({ where: { ...where, status: "applied" }, select: { id: true } });
    return { ...empty, status: old ? "STALE" : "NONE" };
  },
  async analyze(context: Context, input: { requestKey: string; regenerate?: boolean }, generate: (generationKey: string) => Promise<ValidatedMentorAiExplanation>, recheck: () => Promise<Context>): Promise<SavedMentorAssessment> {
    if (!context.allowed) throw AppError.forbidden("Project policy disables AI assessment");
    const claim = await creditService.claimMentorAnalysis({ userId: context.actorId, projectId: context.projectId, mentorId: context.mentorId,
      locale: context.locale, contextHash: context.contextHash, requestKey: input.requestKey, regenerate: input.regenerate === true });
    if (claim.saved) {
      const latest = await recheck();
      if (!latest.allowed || latest.contextHash !== context.contextHash) throw AppError.conflict("Research context changed. Reload the assessment.");
      return stored(claim.saved, latest);
    }
    const reservation = claim.reservation!;
    try {
      const result = await generate(String(record(reservation.metadata).generationKey));
      if (result.source !== "AI_VALIDATED" || !result.validated || result.promptVersion !== MENTOR_AI_EXPLANATION_PROMPT_VERSION || result.contextHash !== context.contextHash || !result.invitationDraft || !result.researchProfile || !result.summary.trim() || !result.provisionalScope || result.discussionQuestions.length < 2 || result.needNotes.some(note => !note.supportRequest)) throw new AppError(503, "MENTOR_ASSESSMENT_INVALID", "AI did not produce a validated assessment. No credits were deducted.");
      const saved = await creditService.completeMentorAnalysis(reservation.id, claim.lease, result, async tx => {
        await tx.$queryRaw`SELECT id FROM projects WHERE id=${context.projectId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM users WHERE id=${context.mentorId}::uuid FOR SHARE`;
        const latest = await recheck();
        if (!latest.allowed || latest.contextHash !== context.contextHash) throw AppError.conflict("Research context or access changed. No credits were deducted.");
      });
      return stored(saved, context, true);
    } catch (error) {
      await creditService.failMentorAnalysis(reservation.id, claim.lease);
      throw error;
    }
  },
};
