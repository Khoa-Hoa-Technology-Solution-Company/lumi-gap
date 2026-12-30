// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import {
  percentBasisPoints,
  computeClientContributionMatrix,
  AllocationRevisionDetail,
  AllocationEditor,
} from "../components/contribution-allocation";
import { heatmapDays, heatmapCalendar, ContributionActivityPanel } from "../components/contribution-activity";
import { WorkDetail } from "../components/work-contributions";
import { ProjectContributionsWorkspace } from "../components/project-contributions-workspace";
import { contributionDate } from "../utils/contribution-date";
import type { AllocationRevisionView, WorkContribution } from "@trend/shared-types";

const mocks = vi.hoisted(() => ({
  people: vi.fn(),
  activity: vi.fn(),
  research: vi.fn(),
  decide: vi.fn(),
  submitDraft: vi.fn(),
  challenge: vi.fn(),
  review: vi.fn(),
  work: vi.fn(),
  periods: vi.fn(),
  history: vi.fn(),
  draft: vi.fn(),
  edit: vi.fn(),
}));
vi.mock("../api/contributions.api", () => ({ contributionsApi: mocks }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (s: { user: { id: string } }) => unknown) => select({ user: { id: "me" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));

let container: HTMLDivElement, root: ReturnType<typeof createRoot>, client: QueryClient;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  mocks.activity.mockResolvedValue({ items: [], total: 0, hasNext: false, days: [], members: [], timeZone: "UTC" });
  mocks.research.mockResolvedValue({manuscripts:[],profiles:[],items:[],total:0,page:1,pageSize:20,hasNext:false,currentActorId:"me"});
  mocks.work.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50, hasNext: false, currentActorId: "me" });
  mocks.periods.mockResolvedValue([]);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.unstubAllGlobals();
});
async function render(element: React.ReactNode) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{element}</MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}

describe("contribution UI governance", () => {
  function revision(): AllocationRevisionView {
    const roster = [{ id: "me", name: "Researcher", reasons: ["MEMBERSHIP_DURING_PERIOD"], unavailable: false }];
    return {
      id: "r",
      revision: 1,
      draftVersion: 1,
      status: "DRAFT",
      period: {
        id: "period",
        title: "Writing phase",
        description: "Phase description",
        scope: "Research writing effort",
        periodStart: "2026-10-01T00:00:00Z",
        periodEnd: "2026-10-14T00:00:00Z",
        policyVersion: "CORE_TEAM_UNANIMOUS_V1",
        roster,
        historyIncomplete: false,
      },
      rationale: "Team proposal based on documented work",
      roster,
      shares: [{ userId: "me", basisPoints: 10000, rationale: "Phase work" }],
      approvals: [],
      evidenceSummary: [],
      submittedAt: null,
      finalizedAt: null,
      selfAcknowledged: true,
      canManage: true,
      canRespond: false,
      rosterChallenges: [],
      canChallengeRoster: false,
    };
  }

  it("disables proposal submission for incomplete totals, precision, roster and zero-share rationale", async () => {
    const item = revision();
    const invalids = [
      { ...item, shares: [{ ...item.shares[0]!, basisPoints: 9999 }] },
      { ...item, shares: [{ ...item.shares[0]!, basisPoints: 10001 }] },
      { ...item, shares: [{ ...item.shares[0]!, basisPoints: 9999.9 }] },
      { ...item, shares: [] },
      { ...item, rationale: "Too short" },
      { ...item, roster: [...item.roster, { ...item.roster[0]!, id: "peer" }], shares: [...item.shares, { userId: "peer", basisPoints: 0, rationale: "" }] },
    ];
    for (const value of invalids) {
      await render(<AllocationRevisionDetail projectId="p" item={value} />);
      const submit = [...container.querySelectorAll("button")].find(button => button.textContent === "Submit proposal")!;
      expect(submit.disabled).toBe(true);
      await act(async () => submit.click());
    }
    expect(mocks.submitDraft).not.toHaveBeenCalled();
    await render(<AllocationRevisionDetail projectId="p" item={item} />);
    expect([...container.querySelectorAll("button")].find(button => button.textContent === "Submit proposal")!.disabled).toBe(false);
  });

  it("keeps failed decisions unresolved and displays a recoverable error", async () => {
    const item = { ...revision(), status: "AWAITING_APPROVAL" as const, submittedAt: "2026-10-14T01:00:00Z", canRespond: true };
    mocks.decide.mockRejectedValue(new Error("Network response lost"));
    await render(<AllocationRevisionDetail projectId="p" item={item} />);
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Approve this exact revision")!.click());
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(container.textContent).toContain("This proposal has not been approved by every participant.");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Export agreed allocation");
  });

  it.each([false, true])("checks whether a draft without evidence can be self-recorded (%s)", async canSelfRecord => {
    mocks.people.mockResolvedValue({ items: [], canSelfRecord });
    const item: WorkContribution = {
      id: "draft", projectId: "p", category: "CONCEPTUALIZATION_METHODOLOGY", version: 1,
      title: "Protocol", description: "Designed the research protocol", source: "MANUAL", status: "DRAFT",
      createdBy: { id: "me", name: "Creator" }, participants: [{ userId: "me", name: "Creator", roles: ["METHODOLOGY"] }],
      evidence: "", evidenceRefs: [], evidenceRefDetails: [], reviews: [], history: [],
      workDate: "2026-10-14T00:00:00Z", createdAt: "2026-10-14T00:00:00Z", updatedAt: "2026-10-14T00:00:00Z",
      viewerId: "me", readOnly: false, canManage: true, reviewActions: [],
    };
    await render(<WorkDetail projectId="p" item={item} currentUserId="me" readOnly={false} />);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    const button = [...container.querySelectorAll("button")].find(b => b.textContent === "Submit for acknowledgement");
    expect(button?.disabled).toBe(!canSelfRecord);
    expect(container.textContent?.includes("Edit the draft to add evidence")).toBe(!canSelfRecord);
  });

  it("offers a historical collaborator the authorized challenge action without independent acceptance and handles unavailable source artifacts", async () => {
    const item: WorkContribution = {
      id: "c",
      projectId: "p",
      category: "CONCEPTUALIZATION_METHODOLOGY",
      version: 2,
      title: "Corrected methodology",
      description: "Corrected team methodology record",
      source: "MANUAL",
      workDate: "2026-10-14T00:00:00Z",
      status: "SELF_RECORDED",
      createdBy: { id: "owner", name: "Creator" },
      participants: [{ userId: "owner", name: "Creator", roles: [] }],
      evidence: "",
      evidenceRefs: [{ kind: "TASK", id: "deleted-task-id" }],
      evidenceRefDetails: [{ kind: "TASK", id: "deleted-task-id", available: false, label: "Artifact unavailable or removed from project" }],
      reviews: [],
      history: [],
      createdAt: "2026-10-14T00:00:00Z",
      updatedAt: "2026-10-14T00:00:00Z",
      viewerId: "me",
      readOnly: false,
      canManage: false,
      reviewActions: ["NEEDS_CHANGES", "DISPUTE"],
    };
    mocks.review.mockResolvedValue(item);
    await render(<WorkDetail projectId="p" item={item} currentUserId="me" readOnly={false} />);
    expect(container.textContent).toContain("Artifact unavailable or removed");
    expect(container.textContent).not.toContain("contributionFlow.ackIndependent");
    expect(container.textContent).not.toContain("contributionFlow.ackMine");
    const otherMenuBtn = [...container.querySelectorAll("button")].find(b => b.textContent?.includes("contributionFlow.otherFeedback"))!;
    await act(async () => otherMenuBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    const challengeOption = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(b => b.textContent === "contributionFlow.disagree")!;
    await act(async () => challengeOption.click());
    const feedback = container.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(feedback, "The correction wrongly removes my work");
      feedback.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const submitFeedback = [...container.querySelectorAll("button")].find(b => b.textContent === "contributionFlow.submitFeedback")!;
    await act(async () => submitFeedback.click());
    expect(mocks.review).toHaveBeenCalledWith("p", "c", { expectedVersion: 2, decision: "DISPUTE", note: "The correction wrongly removes my work" });
    await render(<WorkDetail projectId="p" item={{ ...item, status: "DRAFT", viewerId: "owner", reviewActions: [] }} currentUserId="owner" readOnly={false} />);
    expect(container.textContent).not.toContain("Submit for acknowledgement");
  });

  it("keeps calendar labels consistent across UTC and the research team's midnight", () => {
    expect(contributionDate("2026-10-13T17:30:00Z")).toBe("2026-10-14");
    expect(contributionDate("2026-10-13T17:30:00Z", "UTC")).toBe("2026-10-13");
  });

  it("converts two-decimal percentages exactly and rejects floating input beyond that precision", () => {
    expect(percentBasisPoints("33.33")).toBe(3333);
    expect(percentBasisPoints("100.00")).toBe(10000);
    for (const invalid of ["33.333", "100.01", "-1", "1e2", "NaN", ""]) expect(percentBasisPoints(invalid)).toBeNull();
  });

  it("uses a calendar range across a leap day", () => {
    expect(heatmapDays("2024-02-28", "2024-03-01")).toEqual(["2024-02-28", "2024-02-29", "2024-03-01"]);
  });

  it("aligns calendar columns to Monday and pads partial weeks without inventing dates", () => {
    expect(heatmapCalendar([])).toEqual([]);
    const days = heatmapDays("2026-09-30", "2026-10-05");
    const cells = heatmapCalendar(days);
    expect(cells).toHaveLength(14);
    expect(cells.slice(0, 3)).toEqual([null, null, "2026-09-30"]);
    expect(cells[6]).toBe("2026-10-04");
    expect(cells[7]).toBe("2026-10-05");
    expect(cells.filter(Boolean)).toEqual(days);
    expect(cells.slice(8)).toEqual(Array(6).fill(null));
  });

  it("shows persisted empty activity and requests selected-day details from the server", async () => {
    await render(<ContributionActivityPanel projectId="p" />);
    expect(container.textContent).toContain("Meaningful research actions will appear here as your team works.");
    expect(container.textContent).toContain("researchContribution.activityHint");
    const cell = container.querySelector<HTMLButtonElement>('[aria-label*="recorded activities"]');
    expect(cell).not.toBeNull();
    await act(async () => cell!.click());
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(mocks.activity).toHaveBeenLastCalledWith("p", expect.objectContaining({ eventDay: expect.any(String), page: 1 }));
  });

  it("does not display unresolved shares as a final agreement or offer owner finalization", async () => {
    const item: AllocationRevisionView = {
      id: "r",
      revision: 2,
      draftVersion: 1,
      status: "AWAITING_APPROVAL",
      period: {
        id: "period",
        title: "Writing phase",
        description: "Phase description",
        scope: "Research writing effort",
        periodStart: "2026-10-01T00:00:00Z",
        periodEnd: "2026-10-14T00:00:00Z",
        policyVersion: "CORE_TEAM_UNANIMOUS_V1",
        roster: [],
        historyIncomplete: false,
      },
      rationale: "Team proposal based on documented work",
      roster: [{ id: "me", name: "Researcher with a long name", reasons: ["MEMBERSHIP_DURING_PERIOD"], unavailable: false }],
      shares: [{ userId: "me", basisPoints: 10000, rationale: "Phase work" }],
      approvals: [],
      evidenceSummary: [],
      submittedAt: "2026-10-14T01:00:00Z",
      finalizedAt: null,
      selfAcknowledged: true,
      canManage: true,
      canRespond: true,
      rosterChallenges: [],
      canChallengeRoster: true,
    };
    mocks.decide.mockResolvedValue(item);
    await render(<AllocationRevisionDetail projectId="p" item={item} />);
    expect(container.textContent).toContain("This proposal has not been approved by every participant.");
    expect(container.textContent).toContain("Single-participant result: self-acknowledged");
    expect(container.textContent).not.toContain("Export agreed allocation");
    const approval = [...container.querySelectorAll("button")].find(b => b.textContent === "Approve this exact revision");
    await act(async () => approval!.click());
    expect(mocks.decide).toHaveBeenCalledWith("p", "r", "APPROVE", "");
    expect(mocks.submitDraft).not.toHaveBeenCalled();
    await render(<AllocationRevisionDetail projectId="p" item={{ ...item, canManage: false, canRespond: false, canChallengeRoster: false }} />);
    expect(container.textContent).not.toContain("Approve this exact revision");
    expect(container.textContent).not.toContain("Challenge participant roster");
  });

  it("calculates and renders the 4-category Contribution Matrix (A: 45.5%, B: 36%, C: 18.5%) and Member Detail inspection", async () => {
    const roster = [
      { id: "member-a", name: "Member A", reasons: ["MEMBERSHIP_DURING_PERIOD"], unavailable: false },
      { id: "member-b", name: "Member B", reasons: ["MEMBERSHIP_DURING_PERIOD"], unavailable: false },
      { id: "member-c", name: "Member C", reasons: ["MEMBERSHIP_DURING_PERIOD"], unavailable: false },
    ];
    const calc = computeClientContributionMatrix(
      ["member-a", "member-b", "member-c"],
      [
        {
          category: "CONCEPTUALIZATION_METHODOLOGY",
          weightBasisPoints: 2500,
          shares: [
            { userId: "member-a", basisPoints: 5000 },
            { userId: "member-b", basisPoints: 3000 },
            { userId: "member-c", basisPoints: 2000 },
          ],
        },
        {
          category: "LITERATURE_DATA",
          weightBasisPoints: 2000,
          shares: [
            { userId: "member-a", basisPoints: 4000 },
            { userId: "member-b", basisPoints: 4000 },
            { userId: "member-c", basisPoints: 2000 },
          ],
        },
        {
          category: "EXECUTION_VALIDATION",
          weightBasisPoints: 3500,
          shares: [
            { userId: "member-a", basisPoints: 6000 },
            { userId: "member-b", basisPoints: 3000 },
            { userId: "member-c", basisPoints: 1000 },
          ],
        },
        {
          category: "WRITING_REVISION",
          weightBasisPoints: 2000,
          shares: [
            { userId: "member-a", basisPoints: 2000 },
            { userId: "member-b", basisPoints: 5000 },
            { userId: "member-c", basisPoints: 3000 },
          ],
        },
      ],
    );

    expect(calc.isCompleteAndValid).toBe(true);
    expect(calc.memberTotals.map(m => m.percentage)).toEqual(["45.5%", "36%", "18.5%"]);

    const item: AllocationRevisionView = {
      ...revision(),
      status: "AWAITING_APPROVAL",
      submittedAt: "2026-10-20T00:00:00Z",
      roster,
      shares: calc.shares,
      matrix: {
        formulaVersion: "CONTRIBUTION_MATRIX_V1",
        categories: [
          {
            category: "CONCEPTUALIZATION_METHODOLOGY",
            weightBasisPoints: 2500,
            zeroWeightReason: "",
            evidenceIds: ["ev-1"],
            shares: [
              { userId: "member-a", basisPoints: 5000, weightedBasisPoints: 1250, rationale: "Protocol design" },
              { userId: "member-b", basisPoints: 3000, weightedBasisPoints: 750, rationale: "" },
              { userId: "member-c", basisPoints: 2000, weightedBasisPoints: 500, rationale: "" },
            ],
          },
          {
            category: "LITERATURE_DATA",
            weightBasisPoints: 2000,
            zeroWeightReason: "",
            evidenceIds: [],
            shares: [
              { userId: "member-a", basisPoints: 4000, weightedBasisPoints: 800, rationale: "" },
              { userId: "member-b", basisPoints: 4000, weightedBasisPoints: 800, rationale: "" },
              { userId: "member-c", basisPoints: 2000, weightedBasisPoints: 400, rationale: "" },
            ],
          },
          {
            category: "EXECUTION_VALIDATION",
            weightBasisPoints: 3500,
            zeroWeightReason: "",
            evidenceIds: [],
            shares: [
              { userId: "member-a", basisPoints: 6000, weightedBasisPoints: 2100, rationale: "" },
              { userId: "member-b", basisPoints: 3000, weightedBasisPoints: 1050, rationale: "" },
              { userId: "member-c", basisPoints: 1000, weightedBasisPoints: 350, rationale: "" },
            ],
          },
          {
            category: "WRITING_REVISION",
            weightBasisPoints: 2000,
            zeroWeightReason: "",
            evidenceIds: [],
            shares: [
              { userId: "member-a", basisPoints: 2000, weightedBasisPoints: 400, rationale: "" },
              { userId: "member-b", basisPoints: 5000, weightedBasisPoints: 1000, rationale: "" },
              { userId: "member-c", basisPoints: 3000, weightedBasisPoints: 600, rationale: "" },
            ],
          },
        ],
        memberTotals: calc.memberTotals,
      },
      evidenceSummary: [
        {
          id: "ev-1",
          title: "Research protocol & methodology",
          category: "CONCEPTUALIZATION_METHODOLOGY",
          status: "ACCEPTED",
          participants: ["member-a"],
        },
      ],
    };

    await render(<AllocationRevisionDetail projectId="p" item={item} />);
    expect(container.textContent).toContain("Contribution Matrix Breakdown");
    expect(container.textContent).toContain("45.5%");
    expect(container.textContent).toContain("36%");
    expect(container.textContent).toContain("18.5%");
    expect(container.textContent).toContain("Provisional allocation");

    const inspectBtn = [...container.querySelectorAll("button")].find(b => b.textContent === "Inspect member detail")!;
    await act(async () => inspectBtn.click());
    expect(container.textContent).toContain("Member contribution detail: Member A");
    expect(container.textContent).toContain("Breakdown by category");
    expect(container.textContent).toContain("Research protocol & methodology");
  });

  it("defaults the integrity workspace to research products while preserving historical allocation rendering", async () => {
    await render(<ProjectContributionsWorkspace projectId="p" currentUserId="me" isOwner={true} readOnly={false} />);
    const activeTab = container.querySelector('.contribution-tabs button[aria-current="page"]');
    expect(activeTab?.textContent).toBe("Contributions");
    expect(container.querySelector('.contribution-tabs')?.textContent).not.toContain("Contribution allocation");

    const period = revision().period;
    await render(
      <AllocationEditor
        projectId="p"
        period={period}
        readOnly={false}
        close={() => undefined}
        saved={() => undefined}
      />,
    );
    expect(container.textContent).toContain("Contribution Matrix (4 Categories)");
    expect(container.querySelector('[data-testid="matrix-total-me"]')?.textContent).toBe("100%");
  });

  it("blocks independent acceptance in WorkDetail when no evidence is attached and explains why, while rendering resolved evidence cleanly", async () => {
    const noEvidenceItem: WorkContribution = {
      id: "c-no-ev",
      projectId: "p",
      category: "EXECUTION_VALIDATION",
      version: 1,
      title: "Claim without evidence",
      description: "Submitted work missing supporting evidence",
      source: "MANUAL",
      workDate: "2026-10-14T00:00:00Z",
      status: "SUBMITTED",
      createdBy: { id: "owner", name: "Creator" },
      participants: [{ userId: "owner", name: "Creator", roles: ["INVESTIGATION"] }],
      evidence: "",
      evidenceRefs: [],
      evidenceRefDetails: [],
      externalEvidence: [],
      reviews: [],
      history: [],
      createdAt: "2026-10-14T00:00:00Z",
      updatedAt: "2026-10-14T00:00:00Z",
      viewerId: "me",
      readOnly: false,
      canManage: false,
      reviewActions: ["ACCEPT", "NEEDS_CHANGES", "DISPUTE", "INSUFFICIENT_INFORMATION"],
    };
    await render(<WorkDetail projectId="p" item={noEvidenceItem} currentUserId="me" readOnly={false} />);
    const acceptBtn = [...container.querySelectorAll("button")].find(b => b.textContent === "contributionFlow.ackIndependent") as HTMLButtonElement;
    expect(acceptBtn.disabled).toBe(true);
    expect(container.textContent).toContain("contributionFlow.evidenceRequiredBeforeAccept");
    const otherBtn = [...container.querySelectorAll("button")].find(b => b.textContent?.includes("contributionFlow.otherFeedback")) as HTMLButtonElement;
    await act(async () => otherBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    const requestChanges = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(b => b.textContent === "Request changes")!;
    await act(async () => requestChanges.click());
    expect(container.textContent).toContain("contributionFlow.noteRequiredHint");

    // Once evidence is attached, WorkDetail shows the resolved title without "No explanatory evidence provided" and enables ACCEPT
    const withEvidenceItem: WorkContribution = {
      ...noEvidenceItem,
      id: "c-with-ev",
      evidenceRefs: [{ kind: "TASK", id: "task-1" }],
      evidenceRefDetails: [{ kind: "TASK", id: "task-1", available: true, label: "Run benchmark experiments" }],
    };
    await render(<WorkDetail projectId="p" item={withEvidenceItem} currentUserId="me" readOnly={false} />);
    const acceptEnabled = [...container.querySelectorAll("button")].find(b => b.textContent === "contributionFlow.ackIndependent") as HTMLButtonElement;
    expect(acceptEnabled.disabled).toBe(false);
    expect(container.textContent).toContain("Run benchmark experiments");
    expect(container.textContent).not.toContain("No explanatory evidence provided");
  });

  it("lets the creator edit and resubmit a SUBMITTED record and hides version history on v1", async () => {
    const onEdit = vi.fn();
    const submittedOwn: WorkContribution = {
      id: "c-sub-own",
      projectId: "p",
      category: "CONCEPTUALIZATION_METHODOLOGY",
      version: 1,
      title: "Initial submitted record",
      description: "Submitted without evidence by creator",
      source: "MANUAL",
      workDate: "2026-12-23T00:00:00Z",
      status: "SUBMITTED",
      createdBy: { id: "me", name: "Creator" },
      participants: [{ userId: "me", name: "Creator", roles: ["CONCEPTUALIZATION"] }],
      evidence: "",
      evidenceRefs: [],
      evidenceRefDetails: [],
      externalEvidence: [],
      reviews: [],
      history: [
        { id: "h1", actorId: "me", action: "CREATED", version: 1, note: "", snapshot: {}, createdAt: "2026-12-23T00:00:00Z" },
        { id: "h2", actorId: "me", action: "SUBMITTED", version: 1, note: "", snapshot: {}, createdAt: "2026-12-23T00:00:00Z" },
      ],
      createdAt: "2026-12-23T00:00:00Z",
      updatedAt: "2026-12-23T00:00:00Z",
      viewerId: "me",
      readOnly: false,
      canManage: true,
      reviewActions: [],
    };
    await render(<WorkDetail projectId="p" item={submittedOwn} currentUserId="me" readOnly={false} edit={onEdit} />);
    expect(container.textContent).not.toContain("contributionFlow.revisionHistory");
    const editBtn = [...container.querySelectorAll("button")].find(b => b.textContent?.includes("Edit & resubmit")) as HTMLButtonElement;
    expect(editBtn).toBeDefined();
    await act(async () => editBtn.click());
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});
