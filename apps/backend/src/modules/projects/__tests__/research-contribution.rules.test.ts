import { describe, expect, it } from "vitest";
import { creditRoles } from "@trend/shared-types";
import { activityCategory, contributionAcknowledgement, isMeaningfulResearchActivity, meaningfulActivity, suggestedCreditRoles } from "../research-contribution.rules.js";
import { researchContributionsQuerySchema, activitySchema, contributionFieldsSchema } from "../dto/project-contributions.schema.js";

describe("evidence-based contribution rules", () => {
  it("excludes AI gap-generation receipts and duplicate imports while retaining human gap review", () => {
    expect(isMeaningfulResearchActivity({ type: "GAP_CREATED", metadata: { origin: "AI_ASSISTED", status: "CANDIDATE" } })).toBe(false);
    expect(isMeaningfulResearchActivity({ type: "PAPER_IMPORTED", metadata: { duplicate: true } })).toBe(false);
    expect(isMeaningfulResearchActivity({ type: "GAP_ASSESSED", metadata: { origin: "AI_ASSISTED", status: "CANDIDATE" } })).toBe(true);
    expect(isMeaningfulResearchActivity({ type: "GAP_CREATED", metadata: { origin: "HUMAN", status: "CANDIDATE" } })).toBe(true);
  });
  it("keeps participant agreement separate from independent confirmation", () => {
    const result = contributionAcknowledgement("creator", 1, [{ userId: "creator" }, { userId: "peer" }], [{ userId: "peer", version: 1, decision: "ACKNOWLEDGE" }], []);
    expect(result.acknowledged).toBe(true); expect(result.independent).toBeUndefined();
  });
  it("requires removed contributors and prior challengers to review corrections", () => {
    const history = [{ version: 1, action: "SUBMITTED", snapshot: { participants: [{ userId: "removed" }] } }];
    const reviews = [{ userId: "challenger", version: 1, decision: "DISPUTE" }];
    expect(contributionAcknowledgement("creator", 2, [{ userId: "creator" }], reviews, history).acknowledged).toBe(false);
    const agreed = contributionAcknowledgement("creator", 2, [{ userId: "creator" }], [...reviews, { userId: "removed", version: 2, decision: "ACKNOWLEDGE" }, { userId: "challenger", version: 2, decision: "ACKNOWLEDGE" }], history);
    expect(agreed.acknowledged).toBe(true); expect(agreed.independent).toBeUndefined();
  });
  it("supports the fourteen CRediT roles without equating them with authorship", () => expect(new Set(creditRoles).size).toBe(14));
  it.each(["MEMBER_JOINED", "MENTORSHIP_ACCEPTED", "PAGE_VIEW", "LOGIN", "MANUSCRIPT_AUTOSAVED", "REVIEW_REQUESTED"])("excludes non-contribution %s", type => expect(Object.values(meaningfulActivity).flat()).not.toContain(type));
  it.each(["TASK_CREATED", "TASK_COMPLETED", "MANUSCRIPT_SNAPSHOT_CREATED", "MENTORSHIP_ACCEPTED", "MANUSCRIPT_WRITING_SESSION"])("does not assign a role from %s alone", type => expect(suggestedCreditRoles(type)).toEqual([]));
  it("offers only conservative, unconfirmed suggestions for traceable reviews/extraction", () => {
    expect(suggestedCreditRoles("MENTOR_REVIEW_SUBMITTED")).toEqual(["WRITING_REVIEW_EDITING"]);
    expect(suggestedCreditRoles("EVIDENCE_EXTRACTED")).toEqual(["DATA_CURATION"]);
    expect(activityCategory("SCREENING_PARTICIPATION")).toBe("SCREENING");
  });
  it("rejects percentage inputs, forged provenance, malformed scopes and actor substitution", () => {
    for (const input of [{ pageSize: 1000 }, { scopeKey: "DRAFT:../../private" }, { actorId: crypto.randomUUID() }, { provenance: "SYSTEM_RECORDED" }, { percentage: 99 }]) expect(researchContributionsQuerySchema.safeParse(input).success).toBe(false);
    expect(contributionFieldsSchema.safeParse({ source: "SYSTEM_RECORDED" }).success).toBe(false);
    expect(activitySchema.safeParse({ from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z", scopeKey: "SUBMISSION:bad" }).success).toBe(false);
  });
});
