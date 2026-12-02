import { describe, expect, it } from "vitest";
import type { PersonalContributionRecord } from "@trend/shared-types";
import { contributionSupplement } from "../utils/contribution-supplement";
import { isConfirmedRecord, isWaitingConfirmationRecord } from "../components/personal-contribution-helpers";

const record = (data: Partial<PersonalContributionRecord>) => ({ id: "activity:activity-id", recordKind: "SYSTEM_ACTIVITY", sourceRecordId: "task-id", title: "Completed experiment", summary: "Performed the reported experiment and saved the results.", category: "EXECUTION_VALIDATION", workDate: "2026-11-30T08:00:00Z", evidenceSources: [], ...data }) as PersonalContributionRecord;
describe("canonical contribution supplement context", () => {
  it("does not label saved drafts or self-recorded work as awaiting another person's confirmation", () => {
    for (const rawStatus of ["DRAFT", "SELF_RECORDED"]) expect(isWaitingConfirmationRecord(record({ rawStatus, reconciliationState: "SELF_DECLARED", waitingOnOthers: false }))).toBe(false);
  });
  it("keeps mentoring and authorship agreements outside confirmed research contribution counts", () => {
    expect(isConfirmedRecord(record({ recordKind: "ADVISOR_AGREEMENT", confirmationScope: "AGREEMENT_CONSENT", reconciliationState: "ACKNOWLEDGED" }))).toBe(false);
    expect(isConfirmedRecord(record({ recordKind: "MANUSCRIPT_ATTRIBUTION", confirmationScope: "ATTRIBUTION_CONFIRMATION", reconciliationState: "ACKNOWLEDGED" }))).toBe(false);
  });
  it("preserves the exact activity independently of artifact identity and free text", () => {
    const work = contributionSupplement(record({ evidenceSources: [{ kind: "TASK", id: "task-id", label: "Task", accessible: true }] }));
    expect(work.sourceRecord).toEqual({ kind: "PROJECT_ACTIVITY", id: "activity-id" });
    expect(work.evidenceRefs).toEqual([{ kind: "PROJECT_ACTIVITY", id: "activity-id" }, { kind: "TASK", id: "task-id" }]);
    expect(work.workDate).toBe("2026-11-30T08:00:00Z");
  });
  it("retains a submitted review and its exact revision, excluding inaccessible evidence", () => {
    const work = contributionSupplement(record({ recordKind: "ACADEMIC_REVIEW", sourceRecordId: "review-id", evidenceSources: [
      { kind: "HUMAN_REVIEW", id: "review-id", label: "Review", accessible: true },
      { kind: "SUBMISSION_REVISION", id: "revision-1", label: "Version one", accessible: true },
      { kind: "MANUSCRIPT", id: "private-draft", label: "Private", accessible: false },
    ] }));
    expect(work.sourceRecord).toEqual({ kind: "HUMAN_REVIEW", id: "review-id" });
    expect(work.evidenceRefs).toHaveLength(2); expect(JSON.stringify(work)).not.toContain("private-draft");
    expect(work.participants).toBeUndefined();
  });
  it("does not fabricate roles, outcomes or artifact references from descriptive text", () => {
    const work = contributionSupplement(record({ summary: "Short feedback", recordKind: "ADVISOR_FEEDBACK", sourceRecordId: "feedback-id", title: "Supervision" }));
    expect(work.sourceRecord).toEqual({ kind: "MENTOR_FEEDBACK", id: "feedback-id" });
    expect(work.description).toBe(""); expect(work.participants).toBeUndefined(); expect(work.outcome).toBe("");
  });
});
