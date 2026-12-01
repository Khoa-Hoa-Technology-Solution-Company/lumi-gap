import type { ContributionArtifactLink, ContributionInput, PersonalContributionRecord } from "@trend/shared-types";

/** Preserve exact action identity; labels and client retry keys are never source identities. */
export function contributionSupplement(record: PersonalContributionRecord): Partial<ContributionInput> {
  const sourceRecord = record.sourceRecord ?? (record.recordKind === "ADVISOR_FEEDBACK" ? { kind: "MENTOR_FEEDBACK" as const, id: record.sourceRecordId }
    : record.recordKind === "ACADEMIC_REVIEW" ? { kind: "HUMAN_REVIEW" as const, id: record.sourceRecordId }
    : record.recordKind === "SYSTEM_ACTIVITY" && record.id.startsWith("activity:") ? { kind: "PROJECT_ACTIVITY" as const, id: record.id.slice(9) } : undefined);
  const allowed = ["TASK", "PAPER", "GAP", "EVIDENCE", "MANUSCRIPT", "MANUSCRIPT_SNAPSHOT", "PLAN", "PLAN_REVISION", "SUBMISSION", "SUBMISSION_REVISION", "HUMAN_REVIEW", "SYNTHESIS", "RESEARCH_DECISION", "MENTOR_FEEDBACK"];
  const refs: ContributionArtifactLink[] = sourceRecord ? [sourceRecord] : [];
  for (const evidence of record.evidenceSources.filter(item => item.accessible)) {
    const kind = evidence.kind === "EXTRACTION" ? "EVIDENCE" : evidence.kind === "DECISION" ? "RESEARCH_DECISION" : evidence.kind;
    if (allowed.includes(kind) && !refs.some(ref => ref.kind === kind && ref.id === evidence.id)) refs.push({ kind, id: evidence.id } as ContributionArtifactLink);
  }
  return { sourceRecord, title: record.title, description: record.summary.length >= 20 ? record.summary : "", category: record.category,
    workDate: record.workDate, source: "WORKSPACE", outcome: record.outcome ?? "", evidence: "", evidenceRefs: refs.slice(0, 20) };
}
