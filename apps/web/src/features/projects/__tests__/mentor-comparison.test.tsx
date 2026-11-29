// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvailableMentor, LecturerAvailabilityState, MentorNeedCoverageItem } from "@trend/shared-types";
import { buildMentorComparison, comparisonAvailability, comparisonCanInvite, comparisonSafeHref, comparisonVisibleRows } from "../components/mentor-comparison-model";
import { classifyComparisonExpertise } from "../components/mentor-comparison-relevance";
import { MentorComparisonDialog } from "../components/mentor-comparison-dialog";

const locale = vi.hoisted(() => ({ language: "vi" }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: locale.language, t: (key: string) => key }) }));

function need(id: string, priority: MentorNeedCoverageItem["priority"] = "ESSENTIAL"): MentorNeedCoverageItem {
  return { needId: id, needTitle: `Need ${id}`, priority, category: "RESEARCH_METHOD", relationship: "DECLARED_SUPPORT", evidenceIds: [], evidenceLabel: "Declared", explanation: "Experimental design declared on the public profile." };
}
function mentor(id: string): AvailableMentor {
  return {
    _id: id, fullName: `Dr ${id}`, acceptingMentorships: true, verifiedLecturer: true, sameInstitution: false,
    expertiseAreas: ["AI", "Education"], researchInterests: ["LLM evaluation"], matchedTerms: ["AI"],
    researchSpecializations: ["Scientific retrieval"], skills: ["Python"], researchMethods: ["Controlled experiment"],
    supportTypes: ["EXPERIMENT_DESIGN"], expectedFrequency: "BIWEEKLY", expectedDuration: "1_SEMESTER", communicationMode: "ONLINE",
    recommendation: {
      projectId: "project", lecturerId: id, recommendationVersion: "v2", rankingConfigVersion: "v1", retrievalMode: "HYBRID_TAXONOMY_LEXICAL",
      tier: "EXPLORE", abstained: false, eligibility: { canInvite: true, currentAvailability: "ACCEPTING", activeProjectCount: 1, maxActiveProjects: 4, remainingSlots: 3 },
      primaryHeadline: "Declared support", summary: "Declared support", needs: [need("optional", "OPTIONAL"), need("essential")],
      suggestedDiscussionTopics: ["Can we agree on a review schedule?"],
      uncertainties: [{ code: "PROJECT_NEEDS_UNCONFIRMED", message: "The team has not confirmed its needs." }],
      evidenceCoverage: { availableSignals: [], missingSignals: [], completenessLevel: "PARTIAL" }, generatedAt: "2026-11-29T00:00:00Z",
    },
  };
}

describe("deterministic mentor comparison", () => {
  it("groups equivalent profiles despite array ordering, prioritizes essential needs and abstains from ranking", () => {
    const a = mentor("a"), b = mentor("b");
    b.expertiseAreas.reverse();
    const result = buildMentorComparison([a, b], true);
    expect(result.differenceCount).toBe(0);
    expect(result.insufficient).toBe(true);
    expect(result.groups[0]!.rows.map(r => r.priority)).toEqual(["ESSENTIAL", "OPTIONAL"]);
    expect(result.sharedUncertainties).toEqual([{ text: "The team has not confirmed its needs.", mentorIds: ["a", "b"] }]);
    expect(result.sharedQuestions.some(q => q.text.includes("Need essential"))).toBe(true);
  });

  it("compares specific methods and technical expertise, without treating missing values as a competence judgment", () => {
    const a = mentor("a"), b = mentor("b");
    b.researchMethods = ["Interviews"];
    b.skills = ["R"];
    b.researchSpecializations = [];
    b.expectedDuration = undefined;
    const result = buildMentorComparison([a, b], true);
    const rows = result.groups.flatMap(g => g.rows);
    expect(rows.find(r => r.id === "methods")?.shared).toBe(false);
    expect(rows.find(r => r.id === "methods")?.cells[1]?.lines).toEqual(["Interviews"]);
    expect(rows.find(r => r.id === "specializations")?.cells[1]?.missing).toBe(true);
    expect(rows.find(r => r.id === "duration")?.cells[1]?.missing).toBe(true);
    expect(result.insufficient).toBe(true);
    expect(rows.find(r => r.id === "publications")?.shared).toBe(true);
  });

  it("deduplicates uncertainties shared by a subset of three without applying them to the third candidate", () => {
    const a = mentor("a"), b = mentor("b"), c = mentor("c");
    c.recommendation!.uncertainties = [{ code: "SPARSE_LECTURER_PROFILE", message: "Different context needs clarification." }];
    const result = buildMentorComparison([a, b, c], true);
    expect(result.sharedUncertainties[0]?.mentorIds).toEqual(["a", "b"]);
    const uncertainties = result.groups.flatMap(g => g.rows).find(r => r.id === "uncertainties")!;
    expect(uncertainties.cells[2]?.lines).toEqual(["Different context needs clarification."]);
    expect(uncertainties.cells[0]?.lines).not.toContain("The team has not confirmed its needs.");
  });

  it("distinguishes concrete need-linked evidence even when the matching labels and explanations are identical", () => {
    const a = mentor("a"), b = mentor("b");
    a.recommendationEvidence = [{ id: "a-method", source: "PROFILE_DECLARATION", label: "Declared research methodology", detail: "Controlled experiment", relatedNeedIds: ["essential"] }];
    b.recommendationEvidence = [{ id: "b-method", source: "PROFILE_DECLARATION", label: "Declared research methodology", detail: "Interviews", relatedNeedIds: ["essential"] }];
    const row = buildMentorComparison([a, b], true).groups[0]!.rows[0]!;
    expect(row.shared).toBe(false);
    expect(row.cells[0]?.evidence?.[0]?.label).toBe("Controlled experiment");
    expect(row.cells[1]?.evidence?.[0]?.label).toBe("Interviews");
    expect(row.cells[0]?.evidence?.[0]?.sourceLabel).toBe("Hồ sơ tự khai");
  });

  it("retains specific publication evidence and distinguishes provenance rather than scoring publication counts", () => {
    const a = mentor("a"), b = mentor("b");
    const pub = { title: "Reliable clinical RAG", year: 2025, venue: "ACL", source: "OPENALEX", evidenceScope: "ABSTRACT" as const, attributionStatus: "LINKED_IDENTITY" as const, relatedNeedIds: ["essential"] };
    a.representativePublications = [pub];
    b.representativePublications = [{ ...pub, evidenceScope: "TITLE", attributionStatus: "UNCERTAIN_ATTRIBUTION" }];
    const result = buildMentorComparison([a, b], true);
    const pubs = result.groups.flatMap(g => g.rows).find(r => r.id === "publications")!;
    expect(pubs.shared).toBe(false);
    expect(pubs.cells[0]?.publications?.[0]?.source).toBe("OPENALEX");
    expect(result.insufficient).toBe(true);
  });

  it.each<LecturerAvailabilityState>(["ACCEPTING", "CAPACITY_REACHED", "NOT_ACCEPTING", "PENDING_REQUEST", "ACTIVE_MENTOR", "COOLDOWN", "UNVERIFIED"])("preserves eligibility and invitation permissions for %s", state => {
    const candidate = mentor("a");
    candidate.recommendation!.eligibility.currentAvailability = state;
    candidate.recommendation!.eligibility.canInvite = state === "ACCEPTING";
    expect(comparisonAvailability(candidate)).toBe(state);
    expect(comparisonCanInvite(candidate, true)).toBe(state === "ACCEPTING");
    expect(comparisonCanInvite(candidate, false)).toBe(false);
  });

  it("blocks inconsistent capacity, unverified profiles, pending/active relationships and explicit eligibility denial", () => {
    const a = mentor("a");
    a.recommendation!.eligibility.remainingSlots = 0;
    expect(comparisonCanInvite(a, true)).toBe(false);
    a.recommendation!.eligibility.remainingSlots = 3;
    a.capacityReached = true;
    expect(comparisonCanInvite(a, true)).toBe(false);
    a.capacityReached = false;
    a.verifiedLecturer = false;
    expect(comparisonAvailability(a)).toBe("UNVERIFIED");
    a.verifiedLecturer = true;
    a.mentorshipStatus = "PENDING";
    expect(comparisonAvailability(a)).toBe("PENDING_REQUEST");
    a.mentorshipStatus = "ACTIVE";
    expect(comparisonAvailability(a)).toBe("ACTIVE_MENTOR");
    a.mentorshipStatus = undefined;
    a.recommendation!.eligibility.canInvite = false;
    expect(comparisonCanInvite(a, true)).toBe(false);
  });

  it("does not fabricate alignment or experience when the recommendation is missing", () => {
    const a = mentor("a"), b = mentor("b");
    a.recommendation = b.recommendation = undefined;
    expect(buildMentorComparison([a, b], false).insufficient).toBe(true);
    expect(buildMentorComparison([a, b], false).groups[2]!.rows.find(r => r.id === "experience")).toBeUndefined();
  });

  it("only allows safe public publication links", () => {
    expect(comparisonSafeHref("javascript:alert(1)")).toBeUndefined();
    expect(comparisonSafeHref("data:text/html,<script>" )).toBeUndefined();
    expect(comparisonSafeHref("https://user:password@example.test")).toBeUndefined();
    expect(comparisonSafeHref("https://doi.org/10.9999/example")).toBe("https://doi.org/10.9999/example");
  });

  it("moves known research methods out of tools while preserving the original declaration field", () => {
    const a = mentor("a");
    a.skills = ["Systematic Review", "Experimental Design", "Python"];
    a.recommendationEvidence = [{ id: "method", source: "PROFILE_DECLARATION", label: "Declared expertise", detail: "Systematic Review", relatedNeedIds: ["essential"] }];
    const profile = classifyComparisonExpertise(a);
    expect(profile.tools.map(t => t.text)).toEqual(["Python"]);
    expect(profile.methods.find(t => t.text === "Systematic Review")?.origins).toContain("skills");
    expect(profile.methods.find(t => t.text === "Systematic Review")?.relevance?.kind).toBe("declared");
    expect(profile.methods.find(t => t.text === "Experimental Design")?.relevance).toBeUndefined();
    expect(profile.tools[0]?.relevance).toBeUndefined();
  });

  it("does not turn irrelevant profile differences or publication-title word matches into relevant expertise", () => {
    const a = mentor("a"), b = mentor("b");
    b.skills = ["Python", "Skiing"];
    b.recommendationEvidence = [{ id: "paper", source: "PUBLICATION_TITLE", label: "Python", detail: "A paper mentioning Python", relatedNeedIds: ["essential"] }];
    expect(classifyComparisonExpertise(b).tools[0]?.relevance).toBeUndefined();
    expect(classifyComparisonExpertise(b).skills.find(t => t.text === "Skiing")?.relevance).toBeUndefined();
    // With no evidence relationship changes, ordinary hobbies do not enter the decision summary.
    b.recommendationEvidence = [];
    const result = buildMentorComparison([a, b], true);
    expect(result.differenceCount).toBeGreaterThan(0);
    expect(result.notableDifferences).toEqual([]);
    expect(result.insufficient).toBe(true);
    expect(JSON.stringify(result.groups.find(g => g.id === "decision"))).not.toContain("Skiing");
  });

  it("keeps declared terms separate from lecturer-confirmed support and unresolved declarations", () => {
    const a = mentor("a");
    a.recommendation!.needs[1]!.relationship = "LECTURER_CONFIRMED";
    a.recommendationEvidence = [
      { id: "confirmed", source: "LECTURER_CONFIRMED_SCOPE", label: "Controlled experiment", detail: "Controlled experiment", relatedNeedIds: ["essential"] },
      { id: "declared", source: "PROFILE_DECLARATION", label: "Python", detail: "Python", relatedNeedIds: ["essential"] },
    ];
    expect(classifyComparisonExpertise(a).methods[0]?.relevance?.kind).toBe("confirmed");
    expect(classifyComparisonExpertise(a).tools[0]?.relevance?.kind).toBe("declared");
    a.recommendation!.needs[1]!.relationship = "NEEDS_DISCUSSION";
    expect(classifyComparisonExpertise(a).tools[0]?.relevance?.kind).toBe("unresolved");
  });

  it("normalizes exact catalogue aliases, whitespace, case, ordering and equivalent condition labels before counting", () => {
    const a = mentor("a"), b = mentor("b");
    a.skills = ["R language", "Tensor flow"];
    b.skills = ["TensorFlow", "R"];
    a.researchMethods = ["systematic-review"];
    b.researchMethods = [" Systematic Literature Review "];
    a.expectedFrequency = " biweekly ";
    b.expectedFrequency = "Every two weeks";
    a.recommendationEvidence = [{ id: "a", source: "PROFILE_DECLARATION", label: "Declared expertise", detail: "R language, Tensor flow", relatedNeedIds: ["essential"] }];
    b.recommendationEvidence = [{ id: "b", source: "PROFILE_DECLARATION", label: "Declared expertise", detail: "TensorFlow, R", relatedNeedIds: ["essential"] }];
    const result = buildMentorComparison([a, b], true);
    expect(result.differenceCount).toBe(0);
    expect(result.notableDifferences).toEqual([]);
  });

  it("keeps essential shared needs and material missing conditions in difference-only mode", () => {
    const a = mentor("a"), b = mentor("b");
    a.expectedFrequency = b.expectedFrequency = undefined;
    a.expectedDuration = b.expectedDuration = undefined;
    a.communicationMode = b.communicationMode = undefined;
    const result = buildMentorComparison([a, b], true);
    expect(comparisonVisibleRows(result.groups[0]!, true).map(r => r.id)).toContain("need:essential");
    expect(comparisonVisibleRows(result.groups[0]!, true).map(r => r.id)).not.toContain("need:optional");
    const missing = result.groups.find(g => g.id === "conditions")!.rows.filter(r => r.cells.every(c => c.missing));
    expect(missing).toHaveLength(1);
    expect(missing[0]?.cells[0]?.lines[0]).toContain("Tần suất trao đổi");
    expect(missing[0]?.cells[0]?.lines[0]).toContain("Hình thức trao đổi");
    expect(missing[0]?.preserveWhenFiltered).toBe(true);
    expect(result.sharedUncertainties.some(n => n.text.includes("not confirmed"))).toBe(true);
  });

  it("summarizes need-linked methodological differences and mentoring conditions ahead of unrelated expertise", () => {
    const a = mentor("a"), b = mentor("b");
    b.researchMethods = ["Interviews"];
    b.skills = ["Python", "Skiing"];
    b.expectedFrequency = "WEEKLY";
    a.recommendationEvidence = [{ id: "a-method", source: "PROFILE_DECLARATION", label: "Declared research methodology", detail: "Controlled experiment", relatedNeedIds: ["essential"] }];
    b.recommendationEvidence = [{ id: "b-method", source: "PROFILE_DECLARATION", label: "Declared research methodology", detail: "Interviews", relatedNeedIds: ["essential"] }];
    const result = buildMentorComparison([a, b], true);
    expect(result.notableDifferences[0]?.id).toBe("essential");
    expect(result.notableDifferences[0]?.text).toContain("Controlled experiment");
    expect(result.notableDifferences.some(item => item.id === "frequency")).toBe(true);
    expect(JSON.stringify(result.notableDifferences)).not.toContain("Skiing");
    expect(result.unconfirmedNeeds).toBe(true);
    expect(result.insufficient).toBe(true);
  });
});

describe("mentor comparison interface", () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    locale.language = "vi";
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const actions = () => ({ onRemove: vi.fn(), onAssess: vi.fn(), onInvite: vi.fn(), onClose: vi.fn() });
  function render(mentors: AvailableMentor[], canInvite = true, callbacks = actions()) {
    act(() => root.render(<MemoryRouter><MentorComparisonDialog mentors={mentors} canInvite={canInvite} {...callbacks} /></MemoryRouter>));
    return callbacks;
  }
  const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it("shows five groups, a shared value once, insufficient-evidence guidance and a keyboard-accessible scroll region", () => {
    render([mentor("a"), mentor("b")]);
    expect(document.querySelectorAll("[data-comparison-group]")).toHaveLength(5);
    expect(document.body.textContent).toContain("Chưa đủ căn cứ để ưu tiên một ứng viên.");
    expect(document.body.textContent?.match(/The team has not confirmed its needs\./g)).toHaveLength(1);
    expect(document.body.textContent).toContain("Thiếu dữ liệu không phản ánh năng lực hướng dẫn");
    expect(document.querySelector('.mentor-comparison-scroll[tabindex="0"]')).not.toBeNull();
    expect(document.querySelectorAll("thead th[scope=col]")).toHaveLength(3);
    expect(document.querySelectorAll(".mentor-comparison-profile-link")).toHaveLength(2);
  });

  it("filters identical rows while preserving candidate actions and the five group labels", () => {
    const a = mentor("a"), b = mentor("b"); b.researchMethods = ["Interviews"];
    render([a, b]);
    expect(document.body.textContent).toContain("2 tuần/lần");
    act(() => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(document.body.textContent).not.toContain("2 tuần/lần");
    expect(document.querySelector('[data-comparison-row="need:essential"]')).not.toBeNull();
    expect(document.body.textContent).toContain("The team has not confirmed its needs.");
    expect(document.querySelector('[data-comparison-row="frequency"]')).toBeNull();
    expect(document.body.textContent).toContain("Controlled experiment");
    expect(document.body.textContent).toContain("Interviews");
    expect(document.querySelectorAll("[data-comparison-group]")).toHaveLength(5);
    expect(button("Đánh giá: Dr a").disabled).toBe(false);
  });

  it("renders publication year, provider, scope and attribution, without linking unsafe URLs", () => {
    const a = mentor("a"), b = mentor("b");
    a.representativePublications = [{ title: "Clinical evaluation", year: 2025, venue: "ACL", source: "OPENALEX", evidenceScope: "ABSTRACT", attributionStatus: "UNCERTAIN_ATTRIBUTION", relatedNeedIds: ["essential"], href: "javascript:alert(1)" }];
    render([a, b]);
    expect(document.body.textContent).toContain("2025 · ACL · Nguồn: OpenAlex");
    expect(document.body.textContent).toContain("Đối chiếu từ tóm tắt");
    expect(document.body.textContent).toContain("Chưa xác thực quyền tác giả");
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it("supports removing a third candidate and closes comparison when removal leaves one", () => {
    const callbacks = render([mentor("a"), mentor("b"), mentor("c")]);
    act(() => button("Bỏ Dr c khỏi so sánh").click());
    expect(callbacks.onRemove).toHaveBeenCalledWith("c"); expect(callbacks.onClose).not.toHaveBeenCalled();
    render([mentor("a"), mentor("b")], true, callbacks);
    act(() => button("Bỏ Dr a khỏi so sánh").click());
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it("preserves assessment/profile access and disables unavailable invitations without calling handlers", () => {
    const a = mentor("a"), b = mentor("b"); b.recommendation!.eligibility.currentAvailability = "COOLDOWN";
    const callbacks = render([a, b]);
    expect(button("Mời hướng dẫn: Dr b").disabled).toBe(true);
    act(() => button("Mời hướng dẫn: Dr b").click()); expect(callbacks.onInvite).not.toHaveBeenCalled();
    act(() => button("Mời hướng dẫn: Dr a").click()); expect(callbacks.onInvite).toHaveBeenCalledWith(a);
    act(() => button("Đánh giá: Dr b").click()); expect(callbacks.onAssess).toHaveBeenCalledWith(b);
    render([a, b], false);
    expect(document.querySelector('button[aria-label^="Mời hướng dẫn:"]')).toBeNull();
    expect(document.querySelector('a[href="/academics/b"]')?.getAttribute("target")).toBe("_blank");
  });

  it("provides English controls and missing-evidence guidance", () => {
    locale.language = "en";
    render([mentor("a"), mentor("b")]);
    expect(document.body.textContent).toContain("Differences only");
    expect(document.body.textContent).toContain("There is not enough evidence to prioritize one candidate.");
    expect(document.body.textContent).toContain("Every two weeks");
    expect(document.body.textContent).not.toContain("Chỉ xem khác biệt");
  });

  it("highlights only explicitly need-linked terms and retains their original source without coloring a column", () => {
    const a = mentor("a"), b = mentor("b");
    a.skills = ["Systematic Review", "Python"];
    a.recommendationEvidence = [{ id: "method", source: "PROFILE_DECLARATION", label: "Declared expertise", detail: "Systematic Review", relatedNeedIds: ["essential"] }];
    render([a, b]);
    const relevant = document.querySelector('[data-comparison-row="methods"] mark[data-relevance="declared"]');
    expect(relevant?.textContent).toContain("Systematic Review");
    expect(relevant?.getAttribute("title")).toContain("Kỹ năng trên hồ sơ");
    expect(document.querySelector('[data-comparison-row="tools"] mark')).toBeNull();
    expect(document.querySelector('td[data-relevance]')).toBeNull();
    expect(document.querySelector('[data-comparison-row="tools"]')?.textContent).not.toContain("Systematic Review");
    expect(document.body.textContent).toContain("Khác biệt đáng chú ý");
    expect(document.body.textContent).not.toContain("Góc trao đổi riêng");
  });

  it("retains unconfirmed shared requirements when filtered, removes repeated captions and does not duplicate Demo labels", () => {
    const a = mentor("a"), b = mentor("b");
    a.fullName += " (Demo)"; b.fullName += " (Demo)";
    render([a, b]);
    act(() => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    expect(document.querySelector('[data-comparison-row="need:essential"]')?.textContent).toContain("Need essential");
    expect(document.body.textContent).toContain("The team has not confirmed its needs.");
    expect(document.body.textContent).not.toContain("Thông tin chung");
    expect(document.body.textContent).not.toContain("Tự khai trên hồ sơ");
    expect(document.body.textContent).not.toContain("supervisor.demo");
  });
});
