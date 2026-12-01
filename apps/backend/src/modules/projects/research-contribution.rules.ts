import type { ActivityCategory, ContributionSourceRecord, CreditRole } from "@trend/shared-types";

type Review = { userId: string; version: number; decision: string };
type History = { version: number; action: string; snapshot: unknown };

export function declarationSource(history: Pick<History, "action" | "snapshot">[]): ContributionSourceRecord | undefined {
  const snapshot = history.find(item => item.action === "CREATED")?.snapshot as { creationInput?: { sourceRecord?: ContributionSourceRecord } } | undefined;
  const source = snapshot?.creationInput?.sourceRecord;
  return source && ["PROJECT_ACTIVITY", "HUMAN_REVIEW", "MENTOR_FEEDBACK", "SYNTHESIS"].includes(source.kind) && /^[0-9a-f-]{36}$/i.test(source.id) ? source : undefined;
}

export function contributionAcknowledgement(creatorId: string, version: number, participants: { userId: string }[], reviews: Review[], history: History[]) {
  const named = new Set(participants.map(person => person.userId));
  const affected = new Set(reviews.filter(review => review.version < version && ["DISPUTE", "NEEDS_CHANGES"].includes(review.decision)).map(review => review.userId));
  for (const entry of history.filter(item => item.version < version)) {
    const previous = entry.snapshot as { participants?: { userId: string }[] } | null;
    for (const person of previous?.participants ?? []) if (!named.has(person.userId)) affected.add(person.userId);
  }
  affected.delete(creatorId);
  const current = reviews.filter(review => review.version === version);
  const responded = (userId: string) => userId === creatorId || current.some(review => review.userId === userId && ["ACKNOWLEDGE", "ACCEPT"].includes(review.decision));
  const acknowledged = participants.length > 0 && [...named, ...affected].every(responded);
  const independent = current.find(review => review.decision === "ACCEPT" && review.userId !== creatorId && !named.has(review.userId) && !affected.has(review.userId));
  return { acknowledged, independent, affected };
}

// Administrative actions, invitation acceptance, views and autosaves are deliberately absent.
export const meaningfulActivity: Record<ActivityCategory, string[]> = {
  PLAN: ["PLAN_UPDATED", "PLAN_SNAPSHOT_CREATED"],
  LITERATURE: ["PAPER_ADDED", "PAPER_IMPORTED", "PRIVATE_SOURCE_UPLOADED", "SYNTHESIS_WRITTEN", "SYNTHESIS_REVIEWED"],
  SCREENING: ["SCREENING_PARTICIPATION", "PAPER_SCREENED", "SCREENING_DECIDED", "SCREENING_RESOLVED", "SCREENING_VOTE_RECORDED", "SCREENING_CONFLICT_RESOLVED"],
  EVIDENCE: ["EVIDENCE_EXTRACTED", "EVIDENCE_REVISED", "EVIDENCE_REVIEWED"],
  GAP: ["GAP_CREATED", "GAP_REVISED", "GAP_EVIDENCE_CHANGED", "EVIDENCE_ADDED", "EVIDENCE_LINKED", "GAP_ASSESSED", "QUESTION_DERIVED"],
  TASK: ["TASK_CREATED", "TASK_COMPLETED", "TASK_ARTIFACT_LINKED"],
  DECISION: ["DECISION_RECORDED", "DECISION_REVISED"],
  MANUSCRIPT: ["MANUSCRIPT_REVISION_SAVED", "MANUSCRIPT_CREATED", "MANUSCRIPT_WRITING_SESSION", "MANUSCRIPT_SNAPSHOT_CREATED", "MANUSCRIPT_FEEDBACK_PROVIDED", "MANUSCRIPT_VERSION_SUBMITTED", "MENTOR_REVIEW_SUBMITTED", "MENTOR_FEEDBACK_RECORDED"],
};
export const activityCategory = (type: string): ActivityCategory => (Object.keys(meaningfulActivity) as ActivityCategory[]).find(key => meaningfulActivity[key].includes(type)) ?? "DECISION";

export function isMeaningfulResearchActivity(activity: { type: string; metadata: unknown }) {
  if (!Object.values(meaningfulActivity).flat().includes(activity.type)) return false;
  const metadata = activity.metadata && typeof activity.metadata === "object" ? activity.metadata as Record<string, unknown> : {};
  if (activity.type === "PAPER_IMPORTED" && [true, "true"].includes(metadata.duplicate as boolean | string)) return false;
  // The gap engine records generation receipts too; an unreviewed candidate is not human research work.
  if (activity.type === "GAP_CREATED" && ["AI", "AI_ASSISTED"].includes(String(metadata.origin)) && ["CANDIDATE", "DRAFT", "QUEUED"].includes(String(metadata.status ?? "CANDIDATE"))) return false;
  return true;
}

/** Suggestions are evidence pointers, never assigned/confirmed roles or quality assessments. */
export function suggestedCreditRoles(type: string): CreditRole[] {
  if (type === "MENTOR_REVIEW_SUBMITTED" || type === "MANUSCRIPT_FEEDBACK_PROVIDED") return ["WRITING_REVIEW_EDITING"];
  if (type === "EVIDENCE_EXTRACTED" || type === "EVIDENCE_REVISED") return ["DATA_CURATION"];
  // Saving a snapshot, being assigned a task or accepting mentorship proves no CRediT role.
  return [];
}
