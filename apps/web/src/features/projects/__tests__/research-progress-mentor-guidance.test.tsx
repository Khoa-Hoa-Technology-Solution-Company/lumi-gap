// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorAccessWorkspace as WorkspaceData, MentorFeedback } from "@trend/shared-types";
import { mentorWorkspaceEn } from "@/i18n/locales/mentor-workspace";
import { useAuthStore } from "@/stores/auth-store";

const api = vi.hoisted(() => ({
  feedback: vi.fn(),
  comment: vi.fn(),
  handle: vi.fn(),
  workspace: vi.fn(),
  progressMetrics: vi.fn(),
  acceptTaskProposal: vi.fn(),
  reportTaskResult: vi.fn(),
  reviewTaskResult: vi.fn(),
  assignTask: vi.fn(),
  withdrawTask: vi.fn(),
}));
const workspaceApiMock = vi.hoisted(() => ({
  tasks: vi.fn(),
  people: vi.fn(),
}));

vi.mock("../api/mentor-access.api", () => ({ mentorAccessApi: api }));
vi.mock("../api/workspace.api", () => ({ workspaceApi: workspaceApiMock }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string) => (mentorWorkspaceEn as Record<string, string>)[key] ?? key,
  }),
}));
vi.mock("../components/workspace-common", () => ({
  canLeaveWorkspace: vi.fn().mockResolvedValue(true),
  useUnsavedWorkspace: vi.fn(),
  WorkspaceDate: ({ value }: { value: string }) => <time>{value}</time>,
  WorkspaceError: ({ error }: { error?: unknown }) => <p role="alert">{error ? "Error occurred" : ""}</p>,
  WorkspaceLoading: () => <p>Loading…</p>,
  WorkspacePeoplePicker: ({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) => (
    <select aria-label="Assignee" value={value[0] ?? ""} onChange={e => onChange(e.target.value ? [e.target.value] : [])}>
      <option value="">Unassigned</option>
      <option value="member-1">Student Member</option>
    </select>
  ),
}));

import { MentorAccessWorkspace } from "../components/mentor-access-workspace";
import { MentorResearchGuidance } from "../components/mentor-research-guidance";
import { ResearchProgressUpdateDialog } from "../components/research-progress-update-dialog";
import { ProjectSectionNav } from "../components/project-section-nav";
import { useProjectMentorChatUnread } from "../hooks/use-project-team-chat-unread";

let root: Root;
let host: HTMLDivElement;
let client: QueryClient;

const entryA = {
  policy: {
    id: "access-a",
    requestId: "req-a",
    relationshipId: "rel-a",
    version: 1,
    preset: "ADVISOR",
    effective: true,
    expiresAt: null,
    revokedAt: null,
    permissions: ["MENTOR_CHAT", "OVERVIEW_VIEW", "TASKS_SUGGEST"],
  },
  mentorId: "mentor-a",
  mentorName: "Dr. Research Mentor",
  mentorInstitution: "FPT University",
  invitationState: "ACCEPTED",
  shares: [
    { id: "share-1", kind: "OVERVIEW", resourceId: "proj-1", sectionKey: "", title: "Shared protocol", createdAt: "2026-11-20T00:00:00.000Z", revokedAt: null },
    { id: "share-forbidden", kind: "MANUSCRIPT", resourceId: "ms-1", sectionKey: "methods", title: "Unpermitted Manuscript Draft", createdAt: "2026-11-20T00:00:00.000Z", revokedAt: null },
  ],
} as WorkspaceData["policies"][number];

const entryB = {
  policy: {
    id: "access-b",
    requestId: "req-b",
    relationshipId: "rel-b",
    version: 1,
    preset: "ADVISOR",
    effective: true,
    expiresAt: null,
    revokedAt: null,
    permissions: ["MENTOR_CHAT", "OVERVIEW_VIEW"],
  },
  mentorId: "mentor-b",
  mentorName: "Prof. Second Mentor",
  mentorInstitution: "Tech Institute",
  invitationState: "ACCEPTED",
  shares: [
    { id: "share-b1", kind: "OVERVIEW", resourceId: "proj-1", sectionKey: "", title: "Mentor B Overview", createdAt: "2026-11-20T00:00:00.000Z", revokedAt: null },
  ],
} as WorkspaceData["policies"][number];

const sampleMetricsA = {
  period: { preset: "SINCE_LAST" as const, from: "2026-11-20T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z", previousCheckInAt: null },
  inPeriod: { tasksCompleted: 3, tasksInProgress: 2, tasksBlocked: 1, milestonesCompleted: 1, milestonesTotal: 2, papersScreened: 10, papersIncluded: 4, papersTotal: 12, evidenceCount: 5, gapsCount: 2, manuscriptUpdates: 1 },
  cumulative: { tasksCompleted: 8, tasksInProgress: 2, tasksBlocked: 1, milestonesCompleted: 2, milestonesTotal: 4, papersScreened: 25, papersIncluded: 9, papersTotal: 30, evidenceCount: 14, gapsCount: 4, manuscriptUpdates: 3 },
  computedAt: "2026-12-01T10:00:00.000Z",
  lastCheckInAt: null,
  shareableEvidence: [{ shareId: "share-1", kind: "OVERVIEW" as const, resourceId: "proj-1", title: "Shared protocol" }],
  recentTasks: [],
};

const sampleMetricsB = {
  ...sampleMetricsA,
  period: { preset: "SINCE_LAST" as const, from: "2026-11-28T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z", previousCheckInAt: "2026-11-28T00:00:00.000Z" },
  lastCheckInAt: "2026-11-28T00:00:00.000Z",
};

const setInputValue = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    const proto =
      el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : el.tagName === "SELECT"
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};

const setActor = (id: string) => {
  useAuthStore.setState({
    user: {
      id,
      email: `${id}@lumigap.test`,
      fullName: `Actor ${id}`,
      role: "user",
      systemRole: "USER",
      accountStatus: "ACTIVE",
      onboarding: { completed: true },
      emailVerifiedAt: "2026-11-01T00:00:00.000Z",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
    },
  });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.clear();
  setActor("student-1");
  Object.values(api).forEach(fn => fn.mockReset());
  Object.values(workspaceApiMock).forEach(fn => fn.mockReset());
  api.comment.mockResolvedValue({ id: "new-item" });
  api.acceptTaskProposal.mockResolvedValue({
    feedbackId: "prop-1",
    feedbackVersion: 2,
    status: "ACCEPTED",
    taskId: "task-1",
    taskVersion: 1,
    taskTitle: "Run ablation",
    mode: "CREATE",
  });
  api.reportTaskResult.mockResolvedValue({ id: "res-1" });
  api.workspace.mockResolvedValue({
    viewerId: "student-1",
    projectId: "proj-1",
    title: "LumiGap Study",
    canManage: true,
    readOnly: false,
    page: 1,
    pageSize: 20,
    total: 1,
    hasNext: false,
    policies: [entryA],
  });
  api.progressMetrics.mockImplementation(async (_projId: string, query?: { accessId?: string }) =>
    query?.accessId === "access-b" ? sampleMetricsB : sampleMetricsA,
  );
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  useAuthStore.getState().clear();
  vi.unstubAllGlobals();
});

describe("Research Progress Report Composer & Mentor Feedback", () => {
  it("opens with simplified defaults (3 fields, auto title, metrics off, response off) and blocks empty submit", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} defaultAccessId="access-a" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Progress update Nov 20 – Dec 1, 2026"));
    expect(document.body.textContent).toContain("Dr. Research Mentor");
    expect(document.body.textContent).toContain("Send progress update");

    // 3 core content textareas only (completed, challenges & feedback, next steps)
    expect(document.querySelectorAll("textarea")).toHaveLength(3);
    // Metrics and evidence are hidden by default (progressive disclosure)
    expect(document.body.textContent).not.toContain("10/4");
    expect(document.body.textContent).not.toContain("Shared protocol");

    // Response requested checkbox defaults to UNCHECKED
    const responseCheckbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(responseCheckbox.checked).toBe(false);

    // Send button disabled when all 3 fields are empty
    const sendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Send update"))!;
    expect(sendBtn.disabled).toBe(true);
  });

  it("allows submitting challenges-only without outcomes, maps cleanly without duplicating questions, and shows gentle response tip", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} defaultAccessId="access-a" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Dr. Research Mentor"));
    const textareas = document.querySelectorAll<HTMLTextAreaElement>("textarea");
    await setInputValue(textareas[1]!, "Blocked on baseline dataset normalization — should we use z-score?");

    // Gentle non-blocking reminder shown when challenges filled while responseRequested is unchecked
    expect(document.body.textContent).toContain("Tip: You included challenges or questions");

    const sendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Send update"))!;
    expect(sendBtn.disabled).toBe(false);
    await act(async () => { sendBtn.click(); });

    await vi.waitFor(() => expect(api.comment).toHaveBeenCalledTimes(1));
    expect(api.comment).toHaveBeenCalledWith(
      "proj-1",
      "access-a",
      expect.objectContaining({
        kind: "MESSAGE",
        guidance: expect.objectContaining({
          type: "CHECK_IN",
          title: "Progress update Nov 20 – Dec 1, 2026",
          responseRequested: false,
          checkIn: expect.objectContaining({
            completed: "",
            difficulties: "Blocked on baseline dataset normalization — should we use z-score?",
            questions: "",
            nextSteps: "",
            includedSections: expect.objectContaining({ metrics: false }),
          }),
        }),
      }),
    );
  });

  it("allows submitting next-steps-only with custom title, custom date range, optional metrics summary, and permission-filtered evidence", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} defaultAccessId="access-a" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Dr. Research Mentor"));

    // Switch period dropdown to CUSTOM -> date inputs appear
    const periodSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Reporting period"]')!;
    await setInputValue(periodSelect, "CUSTOM");
    const dateInputs = document.querySelectorAll<HTMLInputElement>('input[type="date"]');
    expect(dateInputs).toHaveLength(2);
    await setInputValue(dateInputs[0]!, "2026-11-25");
    await setInputValue(dateInputs[1]!, "2026-12-01");

    // Edit title via secondary button
    const editTitleBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Edit title"))!;
    await act(async () => { editTitleBtn.click(); });
    const titleInput = document.querySelector<HTMLInputElement>('input[aria-label="Report title"]')!;
    await setInputValue(titleInput, "Sprint 2 Milestone Plan");

    // Fill ONLY Next steps
    const textareas = document.querySelectorAll<HTMLTextAreaElement>("textarea");
    await setInputValue(textareas[2]!, "Complete ablation matrix and share draft table");

    // Open Evidence picker -> shows readable "Shared protocol" and EXCLUDES unpermitted "Unpermitted Manuscript Draft"
    const attachBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Attach evidence"))!;
    await act(async () => { attachBtn.click(); });
    expect(document.body.textContent).toContain("Shared protocol");
    expect(document.body.textContent).not.toContain("Unpermitted Manuscript Draft");
    const shareCheckbox = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
      el => el.parentElement?.textContent?.includes("Shared protocol"),
    )!;
    await act(async () => { shareCheckbox.click(); });

    // Toggle "Add project metrics" -> shows compact summary, NOT full cumulative table until expanded
    const metricsBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Add project metrics"))!;
    await act(async () => { metricsBtn.click(); });
    expect(document.body.textContent).toContain("10/4");
    expect(document.body.textContent).not.toContain("Cumulative");
    const expandBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("View detailed metrics"))!;
    await act(async () => { expandBtn.click(); });
    expect(document.body.textContent).toContain("Cumulative");

    // Toggle Request mentor response ON
    const responseCheckbox = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
      el => el.parentElement?.textContent?.includes("Request mentor response"),
    )!;
    await act(async () => { responseCheckbox.click(); });

    // Check optional Preview hides empty sections and shows attached evidence + metrics
    const previewBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Preview"))!;
    await act(async () => { previewBtn.click(); });
    expect(document.body.textContent).toContain("Sprint 2 Milestone Plan");
    expect(document.body.textContent).toContain("Shared protocol");
    expect(document.body.textContent).not.toContain("Outcomes achieved");

    // Send directly from preview/form
    const sendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Send update"))!;
    await act(async () => { sendBtn.click(); });

    await vi.waitFor(() => expect(api.comment).toHaveBeenCalledTimes(1));
    expect(api.comment).toHaveBeenCalledWith(
      "proj-1",
      "access-a",
      expect.objectContaining({
        guidance: expect.objectContaining({
          type: "CHECK_IN",
          title: "Sprint 2 Milestone Plan",
          responseRequested: true,
          checkIn: expect.objectContaining({
            completed: "",
            difficulties: "",
            questions: "",
            nextSteps: "Complete ablation matrix and share draft table",
            period: expect.objectContaining({ preset: "CUSTOM" }),
            includedSections: expect.objectContaining({ metrics: true }),
            evidenceRefs: [expect.objectContaining({ shareId: "share-1", label: "Shared protocol" })],
          }),
        }),
      }),
    );
  });

  it("supports multi-mentor selection with partial failure recovery and idempotent retry without duplicating succeeded recipients", async () => {
    api.workspace.mockResolvedValue({
      viewerId: "student-1",
      projectId: "proj-1",
      title: "LumiGap Study",
      canManage: true,
      readOnly: false,
      page: 1,
      pageSize: 20,
      total: 2,
      hasNext: false,
      policies: [entryA, entryB],
    });
    api.comment
      .mockResolvedValueOnce({ id: "fb-a" })
      .mockRejectedValueOnce(new Error("Temporary network error for Mentor B"))
      .mockResolvedValueOnce({ id: "fb-b" });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Prof. Second Mentor"));

    // Must NOT auto-select all mentors: only Mentor A selected initially
    const mentorBCheckbox = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find(
      el => el.parentElement?.textContent?.includes("Prof. Second Mentor"),
    )!;
    expect(mentorBCheckbox.checked).toBe(false);
    await act(async () => { mentorBCheckbox.click(); });

    // Distinct per-mentor periods detected for SINCE_LAST
    await vi.waitFor(() => expect(document.body.textContent).toContain("Calculated per mentor's last report"));

    const textareas = document.querySelectorAll<HTMLTextAreaElement>("textarea");
    await setInputValue(textareas[0]!, "Completed phase 1 benchmarks");

    const sendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Send update"))!;
    await act(async () => { sendBtn.click(); });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Some recipients could not receive the update"));
    expect(api.comment).toHaveBeenCalledTimes(2);
    const firstKeyForB = api.comment.mock.calls[1]![2].clientKey;

    // Retry ONLY failed recipient (Mentor B) using the exact same idempotent clientKey
    const retryBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Retry failed"))!;
    await act(async () => { retryBtn.click(); });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Progress update sent"));
    expect(api.comment).toHaveBeenCalledTimes(3);
    expect(api.comment.mock.calls[2]![1]).toBe("access-b");
    expect(api.comment.mock.calls[2]![2].clientKey).toBe(firstKeyForB);
  });

  it("scopes browser drafts by actor and mentor context so old drafts never leak or override the active mentor", async () => {
    // Seed a draft for student-1 / access-a
    sessionStorage.setItem(
      "lumigap:research-progress-draft:v2:student-1:proj-1:mentor:access-a",
      JSON.stringify({ completed: "Private draft for Mentor A", selectedAccessIds: ["access-a"] }),
    );
    api.workspace.mockResolvedValue({
      viewerId: "student-1",
      projectId: "proj-1",
      title: "LumiGap Study",
      canManage: true,
      readOnly: false,
      page: 1,
      pageSize: 20,
      total: 2,
      hasNext: false,
      policies: [entryA, entryB],
    });

    // Opening Mentor B as student-1 must NOT load Mentor A's draft or override recipient
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} defaultAccessId="access-b" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("Prof. Second Mentor"));
    expect(document.querySelectorAll<HTMLTextAreaElement>("textarea")[0]!.value).toBe("");

    // Switching actor to student-2 opening Mentor A must NOT see student-1's draft
    setActor("student-2");
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} defaultAccessId="access-a" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("Dr. Research Mentor"));
    expect(document.querySelectorAll<HTMLTextAreaElement>("textarea")[0]!.value).toBe("");
  });

  it("renders mentor report detail with research content first (preserving legacy difficulties & questions), compact expandable metrics below, and source-linked task assignment", async () => {
    const legacyReport: MentorFeedback = {
      id: "report-1",
      authorId: "student-1",
      authorName: "Student Lead",
      mentor: false,
      shareId: null,
      replyToId: null,
      kind: "MESSAGE",
      body: "Week 4 update",
      creditRoles: [],
      status: "PENDING",
      version: 1,
      handledById: null,
      handledAt: null,
      response: "",
      createdAt: "2026-12-01T08:00:00.000Z",
      guidance: {
        type: "CHECK_IN",
        title: "Week 4 Progress Report",
        responseRequested: true,
        checkIn: {
          completed: "Screened 10 papers",
          difficulties: "Control baseline unclear",
          questions: "Should we include dataset B?",
          nextSteps: "Run pilot experiment",
          period: { preset: "7D", from: "2026-11-24T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" },
          metrics: {
            period: { preset: "7D", from: "2026-11-24T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z" },
            inPeriod: sampleMetricsA.inPeriod,
            cumulative: sampleMetricsA.cumulative,
            computedAt: "2026-12-01T08:00:00.000Z",
          },
        },
      },
      linkedProposals: [],
    };
    api.feedback.mockResolvedValue({ items: [legacyReport], total: 1, page: 1, pageSize: 20, hasNext: false });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/projects/proj-1?tab=chat&guidance=1&feedback=report-1"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorResearchGuidance projectId="proj-1" entry={entryA} actorId="mentor-a" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(document.querySelector(".research-guidance-split")).not.toBeNull());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Week 4 Progress Report");
    expect(text).toContain("Screened 10 papers");
    // Legacy report preserves BOTH difficulties AND questions
    expect(text).toContain("Control baseline unclear");
    expect(text).toContain("Should we include dataset B?");
    expect(text).toContain("Run pilot experiment");
    // Research content appears BEFORE metrics summary
    expect(text.indexOf("Screened 10 papers")).toBeLessThan(text.indexOf("Project metrics snapshot"));
    expect(text).toContain("10/4");
    expect(text).not.toContain("Cumulative");

    // Expand full metrics detail table on demand
    const expandMetrics = [...host.querySelectorAll("button")].find(b => b.textContent?.includes("View detailed metrics"))!;
    await act(async () => { expandMetrics.click(); });
    expect(document.body.textContent).toContain("Cumulative");

    // Mentor can open unified Assign work form with sourceFeedbackId auto-linked
    const assignBtn = [...host.querySelectorAll("button")].find(b => b.textContent === mentorWorkspaceEn["mentorGuidance.assignTask"])!;
    await act(async () => { assignBtn.click(); });

    const proposalForm = document.querySelector('[role="dialog"] form')!;
    await setInputValue(proposalForm.querySelector<HTMLInputElement>('input:not([type])')!, "Validate control baseline");
    await setInputValue(proposalForm.querySelector<HTMLTextAreaElement>("textarea")!, "Run 3 baseline runs and record F1 variance");
    await setInputValue(proposalForm.querySelector<HTMLInputElement>('input[type="date"]')!, "2026-12-20");

    const submitBtn = proposalForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => { submitBtn.click(); });

    expect(api.comment).toHaveBeenCalledWith(
      "proj-1",
      "access-a",
      expect.objectContaining({
        kind: "MESSAGE",
        guidance: expect.objectContaining({
          type: "SUGGESTION",
          title: "Validate control baseline",
          taskProposal: expect.objectContaining({
            title: "Validate control baseline",
            expectedOutcome: "Run 3 baseline runs and record F1 variance",
            suggestedDueAt: "2026-12-20T00:00:00.000Z",
            sourceFeedbackId: "report-1",
          }),
        }),
      }),
    );
  });

  it("renders clean empty state without stray list or pagination and shows only Progress and Tasks tabs in guidance mode", async () => {
    api.feedback.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/projects/proj-1?tab=support&view=mentors&guidance=0&guidanceSection=messages&mentorAccess=access-a"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorAccessWorkspace projectId="proj-1" mode="guidance" embedded hideMentorHeader />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(host.textContent).toContain("No progress reports yet."));
    expect(host.querySelector("ol.research-guidance-topics")).toBeNull();
    expect(host.textContent).not.toContain("Previous");
    expect(host.textContent).not.toContain("Next");
    expect(host.textContent).not.toContain("Tìm cố vấn và quản lý lời mời");
    const sectionLabels = [...host.querySelectorAll('[role="group"] button')].map(button => button.textContent);
    expect(sectionLabels).toEqual(["Progress", "Tasks"]);
    expect(host.textContent).not.toContain("Messages");
    expect(host.textContent).not.toContain("Research discussion");
  });

  it("shows attention badge on tabs and highlight banner when a progress report awaits mentor response", async () => {
    const pendingCheckIn: MentorFeedback = {
      id: "rep-pending-1",
      authorId: "student-1",
      authorName: "Nguyễn Đình Thanh",
      mentor: false,
      kind: "MESSAGE",
      body: "Completed literature screening.",
      shareId: null,
      replyToId: null,
      status: "PENDING",
      creditRoles: [],
      version: 1,
      handledById: null,
      handledAt: null,
      response: "",
      createdAt: new Date().toISOString(),
      awaitingResponse: true,
      replyCount: 0,
      guidance: {
        type: "CHECK_IN",
        title: "Progress update 01/12 – 08/12/2026",
        responseRequested: true,
        checkIn: {
          completed: "Completed literature screening.",
          difficulties: "",
          questions: "",
          nextSteps: "",
        },
      },
    };
    setActor("mentor-a");
    api.workspace.mockResolvedValue({
      viewerId: "mentor-a",
      projectId: "proj-1",
      title: "LumiGap Study",
      canManage: false,
      readOnly: false,
      page: 1,
      pageSize: 20,
      total: 1,
      hasNext: false,
      policies: [entryA],
    });
    api.feedback.mockImplementation(async (_projectId: string, _accessId: string, _page: number, _shareId?: string, opts?: { section?: string }) => {
      if (opts?.section === "progress") {
        return { items: [pendingCheckIn], total: 1, page: 1, pageSize: 20, hasNext: false };
      }
      return { items: [], total: 0, page: 1, pageSize: 20, hasNext: false };
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/mentor-workspace?view=project&projectId=proj-1&tab=chat&guidance=1&guidanceSection=progress"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorAccessWorkspace projectId="proj-1" mentorView mode="guidance" embedded hideMentorHeader />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(host.querySelector(".research-guidance-attention-banner")).not.toBeNull());
    expect(host.querySelector('.mentor-guidance-tab-badge[data-tone="action"]')?.textContent).toBe("1");
    expect(host.querySelector('ol.research-guidance-topics > li[data-attention="action"]')).not.toBeNull();
    expect(host.querySelector('.research-guidance-dot[data-tone="action"]')).not.toBeNull();
  });

  it("hides Progress and Tasks tabs in team mentor conversation channel (?tab=chat&channel=mentors)", async () => {
    api.feedback.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/projects/proj-1?tab=chat&channel=mentors&guidanceSection=messages&guidance=0&mentorAccess=access-a"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorAccessWorkspace projectId="proj-1" mode="conversation" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(host.textContent).toContain("Dr. Research Mentor"));
    expect(host.querySelector(".mentor-guidance-subnav")).toBeNull();
    const buttonLabels = [...host.querySelectorAll("button")].map(button => button.textContent ?? "");
    expect(buttonLabels.some(label => label.includes("Progress") || label.includes("Tiến độ"))).toBe(false);
    expect(buttonLabels.some(label => label.includes("Tasks") || label.includes("Công việc"))).toBe(false);
  });

  it("preserves dedicated composer and filtered list for proposals", async () => {
    api.feedback.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <MentorResearchGuidance projectId="proj-1" entry={entryA} actorId="mentor-a" section="proposals" />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    expect(api.feedback).toHaveBeenCalledWith("proj-1", "access-a", 1, undefined, { section: "proposals" });
    expect(host.querySelector("form")).toBeNull();
    const label = mentorWorkspaceEn["mentorGuidance.assignTask"];
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === label)!.click());
    const form = document.querySelector('[role="dialog"] form')!;
    expect(Boolean(form.querySelector('input[type="date"]'))).toBe(true);
    expect(form.querySelector('input[type="checkbox"]')).toBeNull();
    await setInputValue(form.querySelector<HTMLInputElement>("input")!, "Compare evaluation methods");
    await setInputValue(form.querySelector<HTMLTextAreaElement>("textarea")!, "Add two baselines to the pilot");
    await act(async () => form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    await vi.waitFor(() => expect(api.comment).toHaveBeenCalledTimes(1));
    const guidance = api.comment.mock.calls[0]![2].guidance;
    expect(guidance.type).toBe("SUGGESTION");
    expect(guidance.taskProposal?.sourceFeedbackId).toBe(null);
  });

  it("requires an eligible member for direct assignment and retries with the same request key", async () => {
    api.feedback.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });
    api.assignTask.mockRejectedValueOnce(Error("Try again")).mockResolvedValueOnce({ feedbackId: "assigned", taskId: "task-1" });
    await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>
      <MentorResearchGuidance projectId="proj-1" entry={entryA} actorId="mentor-a" section="proposals" assignableMembers={[{ id: "member-1", name: "Student Member", role: "MEMBER" }]} />
    </MemoryRouter></QueryClientProvider>));
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Assign work")!.click());
    const form = document.querySelector('[role="dialog"] form')!;
    await setInputValue(form.querySelector<HTMLSelectElement>('[aria-label="Assign to"]')!, "MEMBER");
    await setInputValue(form.querySelector<HTMLInputElement>("input")!, "Research task title");
    await setInputValue(form.querySelector<HTMLTextAreaElement>("textarea")!, "Measure the three baseline models.");
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit.disabled).toBe(true);
    await setInputValue(form.querySelector<HTMLSelectElement>('[aria-label="Assignee"]')!, "member-1");
    await act(async () => submit.click());
    await vi.waitFor(() => expect(form.querySelector('[role="alert"]')?.textContent).toBe("Error occurred"));
    await act(async () => submit.click());
    await vi.waitFor(() => expect(api.assignTask).toHaveBeenCalledTimes(2));
    expect(api.assignTask.mock.calls[0]).toEqual(api.assignTask.mock.calls[1]);
    expect(api.assignTask.mock.calls[0]?.[2]).toMatchObject({ assigneeId: "member-1", title: "Research task title" });
    expect(api.comment).not.toHaveBeenCalled();
  });

  it("preserves mentor supplement request and team resubmission workflow", async () => {
    const createdAt = "2026-12-01T08:00:00.000Z";
    const proposal: MentorFeedback = {
      id: "prop-1",
      authorId: "mentor-a",
      authorName: "Dr. Research Mentor",
      mentor: true,
      kind: "MESSAGE",
      body: "Compare results",
      shareId: null,
      replyToId: null,
      status: "ACCEPTED",
      creditRoles: [],
      version: 2,
      handledById: "student-1",
      handledAt: createdAt,
      response: "Accepted",
      createdAt,
      guidance: {
        type: "SUGGESTION",
        title: "Compare results",
        responseRequested: true,
        taskProposal: { title: "Compare results", expectedOutcome: "Compare across folds" },
      },
      relatedTasks: [{ id: "task-1", title: "Compare results", status: "DONE" }],
      resultReports: [{
        id: "res-1",
        authorId: "student-1",
        authorName: "Student Lead",
        createdAt,
        report: { taskId: "task-1", taskTitle: "Compare results", taskStatus: "DONE", summary: "Reported baseline", reportedAt: createdAt },
      }],
    };
    const page = () => ({ items: [proposal], total: 1, page: 1, pageSize: 20, hasNext: false });
    api.feedback.mockImplementation(async () => page());
    api.reviewTaskResult.mockImplementation(async () => {
      proposal.resultReports![0] = {
        ...proposal.resultReports![0]!,
        review: { outcome: "NEEDS_SUPPLEMENT", note: "Include confidence intervals.", authorName: "Dr. Research Mentor", createdAt },
      };
      return { id: "res-1" };
    });
    const render = async (actor: string) =>
      act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <MemoryRouter
              key={actor}
              initialEntries={["/projects/proj-1?tab=chat&guidanceSection=proposals&feedback=prop-1"]}
              future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
            >
              <MentorResearchGuidance key={actor} projectId="proj-1" entry={entryA} actorId={actor} section="proposals" />
            </MemoryRouter>
          </QueryClientProvider>,
        ),
      );
    await render("mentor-a");
    const button = await vi.waitFor(() => {
      const btn = [...document.querySelectorAll('[role="dialog"] button')].find(item => item.textContent === "Request supplement");
      expect(btn).toBeTruthy();
      return btn as HTMLButtonElement;
    });
    await act(async () => button.click());
    const form = document.querySelector('[role="dialog"] form')!;
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await setInputValue(form.querySelector("textarea")!, "Include confidence intervals.");
    await act(async () => form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    expect(api.reviewTaskResult).toHaveBeenCalledWith("proj-1", "access-a", "prop-1", expect.objectContaining({
      resultId: "res-1",
      outcome: "NEEDS_SUPPLEMENT",
      note: "Include confidence intervals.",
    }));
    await render("student-1");
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Submit an updated result"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Include confidence intervals.");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Confirm result");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Related Replies");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Trao đổi liên quan");
  });

  it("opens task detail as a popup dialog while keeping the proposals list visible behind it and closes cleanly", async () => {
    const createdAt = "2026-12-01T08:00:00.000Z";
    const pendingProposal: MentorFeedback = {
      id: "prop-popup",
      authorId: "mentor-a",
      authorName: "Dr. Research Mentor",
      mentor: true,
      kind: "MESSAGE",
      body: "Tìm kiếm 100 bài báo liên quan đến GPT",
      shareId: null,
      replyToId: null,
      status: "PENDING",
      creditRoles: [],
      version: 1,
      handledById: null,
      handledAt: null,
      response: "",
      createdAt,
      guidance: {
        type: "SUGGESTION",
        title: "Tìm kiếm 100 bài báo",
        responseRequested: true,
        taskProposal: {
          title: "Tìm kiếm 100 bài báo",
          expectedOutcome: "Liên quan đến chủ đề GPT",
        },
      },
      relatedTasks: [],
      resultReports: [],
    };
    api.feedback.mockResolvedValue({ items: [pendingProposal], total: 1, page: 1, pageSize: 20, hasNext: false });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/mentor-workspace?view=project&projectId=proj-1&tab=chat&channel=mentors&guidance=1&guidanceSection=proposals"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorResearchGuidance projectId="proj-1" entry={entryA} actorId="mentor-a" section="proposals" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    const rowBtn = await vi.waitFor(() => {
      const btn = host.querySelector<HTMLButtonElement>("ol.research-guidance-topics > li > button");
      expect(btn).not.toBeNull();
      return btn!;
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => rowBtn.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Tìm kiếm 100 bài báo"));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Liên quan đến chủ đề GPT");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Withdraw proposal");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Thu hồi đề xuất");
    // The proposals list stays rendered behind the popup dialog
    expect(host.querySelector("ol.research-guidance-topics")).not.toBeNull();

    const closeBtn = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b => b.textContent === "Close")!;
    await act(async () => closeBtn.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(host.querySelector("ol.research-guidance-topics")).not.toBeNull();
  });

  it("keeps mentor-proposed task title/description read-only in AcceptMentorProposalDialog and removes Related Replies on proposals", async () => {
    const createdAt = "2026-12-01T08:00:00.000Z";
    const pendingProposal: MentorFeedback = {
      id: "prop-pending",
      authorId: "mentor-a",
      authorName: "Dr. Research Mentor",
      mentor: true,
      kind: "MESSAGE",
      body: "Tìm được 20 bài báo liên quan đến research và lưu lại",
      shareId: null,
      replyToId: null,
      status: "PENDING",
      creditRoles: [],
      version: 1,
      handledById: null,
      handledAt: null,
      response: "",
      createdAt,
      guidance: {
        type: "SUGGESTION",
        title: "Tìm 20 bài báo",
        responseRequested: true,
        taskProposal: {
          title: "Tìm 20 bài báo",
          expectedOutcome: "Tìm được 20 bài báo liên quan đến research và lưu lại",
        },
      },
      relatedTasks: [],
      resultReports: [],
    };
    api.feedback.mockResolvedValue({ items: [pendingProposal], total: 1, page: 1, pageSize: 20, hasNext: false });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/projects/proj-1?tab=chat&guidanceSection=proposals&feedback=prop-pending"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorResearchGuidance projectId="proj-1" entry={entryA} actorId="student-1" section="proposals" canManage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Tìm 20 bài báo"));
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Related Replies");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Trao đổi liên quan");
    expect(host.querySelector(".research-guidance-action-col")).toBeNull();
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Decline proposal");
    expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Không tiếp nhận");

    const acceptBtn = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b => b.textContent === mentorWorkspaceEn["mentorGuidance.acceptTeamWork"])!;
    expect(acceptBtn).toBeTruthy();
    await act(async () => acceptBtn.click());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Tìm 20 bài báo");
    expect(dialog.textContent).toContain("Tìm được 20 bài báo liên quan đến research và lưu lại");
    // Must NOT allow editing mentor task title, description, or priority (only Assignee picker, date input, and reply textarea)
    expect(dialog.querySelector('input[maxlength="240"]')).toBeNull();
    expect(dialog.querySelector('textarea[maxlength="10000"]')).toBeNull();
    expect(dialog.textContent).not.toContain("Priority");
    expect([...dialog.querySelectorAll("select")].every(el => el.getAttribute("aria-label") === "Assignee")).toBe(true);

    const confirmBtn = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes(mentorWorkspaceEn["mentorGuidance.acceptConfirm"]))!;
    await act(async () => confirmBtn.click());
    await vi.waitFor(() => expect(api.acceptTaskProposal).toHaveBeenCalledTimes(1));
    expect(api.acceptTaskProposal).toHaveBeenCalledWith(
      "proj-1",
      "access-a",
      "prop-pending",
      expect.objectContaining({
        mode: "CREATE",
        title: "Tìm 20 bài báo",
        description: "Tìm được 20 bài báo liên quan đến research và lưu lại",
        priority: "MEDIUM",
      }),
    );
  });

  it("shows tasks from all active mentors by default in guidance mode and opens the owning mentor's task popup", async () => {
    const taskA: MentorFeedback = {
      id: "prop-mentor-a",
      authorId: "mentor-a",
      authorName: "Dr. Research Mentor",
      mentor: true,
      kind: "MESSAGE",
      body: "Task from Mentor A",
      shareId: null,
      replyToId: null,
      status: "PENDING",
      creditRoles: [],
      version: 1,
      handledById: null,
      handledAt: null,
      response: "",
      createdAt: "2026-12-01T08:00:00.000Z",
      guidance: {
        type: "SUGGESTION",
        title: "Literature matrix from Mentor A",
        responseRequested: true,
        taskProposal: { title: "Literature matrix from Mentor A", expectedOutcome: "Summarize 10 baselines" },
      },
      relatedTasks: [],
      resultReports: [],
    };
    const taskB: MentorFeedback = {
      ...taskA,
      id: "prop-mentor-b",
      authorId: "mentor-b",
      authorName: "Prof. Second Mentor",
      body: "Task from Mentor B",
      createdAt: "2026-12-02T09:00:00.000Z",
      guidance: {
        type: "SUGGESTION",
        title: "Ablation check from Mentor B",
        responseRequested: true,
        taskProposal: { title: "Ablation check from Mentor B", expectedOutcome: "Run 3 seeds" },
      },
    };
    api.workspace.mockResolvedValue({
      viewerId: "student-1",
      projectId: "proj-1",
      title: "LumiGap Study",
      canManage: true,
      readOnly: false,
      page: 1,
      pageSize: 20,
      total: 2,
      hasNext: false,
      policies: [entryA, entryB],
    });
    api.feedback.mockImplementation(async (_projectId: string, accessId: string, _page: number, _shareId?: string, opts?: { section?: string; threadId?: string }) => {
      if (opts?.threadId === "prop-mentor-b") {
        return { items: [taskB], total: 1, page: 1, pageSize: 20, hasNext: false };
      }
      if (opts?.section === "proposals") {
        const items = accessId === "access-a" ? [taskA] : accessId === "access-b" ? [taskB] : [];
        return { items, total: items.length, page: 1, pageSize: 20, hasNext: false };
      }
      return { items: [], total: 0, page: 1, pageSize: 20, hasNext: false };
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter
            initialEntries={["/projects/proj-1?tab=support&view=mentors&guidanceSection=proposals&guidance=1"]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
          >
            <MentorAccessWorkspace projectId="proj-1" mode="guidance" embedded hideMentorHeader />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(host.textContent).toContain("Literature matrix from Mentor A");
      expect(host.textContent).toContain("Ablation check from Mentor B");
    });
    // Combined attention badge on Tasks tab shows 2 (1 from each mentor)
    expect(host.querySelector('.mentor-guidance-tab-badge[data-tone="action"]')?.textContent).toBe("2");
    // Mentor filter defaults to All mentors (2)
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Chọn cố vấn để quản lý quyền"]')!;
    expect(select.value).toBe("");
    expect(select.options[0]?.textContent).toContain("All mentors (2)");

    // Clicking Mentor B's task opens its popup using access-b while keeping both mentors' tasks rendered behind
    const mentorBButton = [...host.querySelectorAll<HTMLButtonElement>("ol.research-guidance-topics > li > button")].find(
      b => b.textContent?.includes("Ablation check from Mentor B"),
    )!;
    await act(async () => mentorBButton.click());
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Run 3 seeds"));
    expect(api.feedback).toHaveBeenCalledWith("proj-1", "access-b", 1, undefined, { threadId: "prop-mentor-b" });
    expect(host.textContent).toContain("Literature matrix from Mentor A");
  });

  it("renders sidebar support count in subtle <small> style and clears it after viewing until a new mentor task arrives", async () => {
    window.localStorage.clear();
    let currentSig = "prop-1:PENDING:1:";
    let currentCount = 1;
    api.workspace.mockImplementation(async () => ({
      viewerId: "student-1",
      projectId: "proj-1",
      title: "LumiGap Study",
      canManage: true,
      readOnly: false,
      page: 1,
      pageSize: 20,
      total: 1,
      hasNext: false,
      policies: [{ ...entryA, pendingWorkCount: currentCount, pendingWorkSignature: currentSig }],
    }));

    let markSeenFn: (() => void) | undefined;
    function SidebarProbe() {
      const mentor = useProjectMentorChatUnread("proj-1", true);
      markSeenFn = mentor.markPendingWorkSeen;
      return (
        <ProjectSectionNav
          activeTab="overview"
          onChange={vi.fn()}
          paperCount={5}
          memberCount={2}
          chatUnreadCount={0}
          supportAttentionCount={mentor.pendingWorkCount}
        />
      );
    }

    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <SidebarProbe />
        </QueryClientProvider>,
      );
    });

    const badge = await vi.waitFor(() => {
      const el = host.querySelector('[data-testid="project-nav-support-attention"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(badge.tagName).toBe("SMALL");
    expect(badge.textContent).toBe("1");

    // Once viewed, the badge clears immediately
    await act(async () => { markSeenFn?.(); });
    expect(host.querySelector('[data-testid="project-nav-support-attention"]')).toBeNull();

    // When a new mentor task arrives (signature changes), the badge reappears
    currentCount = 2;
    currentSig = "prop-1:PENDING:1:,prop-2:PENDING:1:";
    await act(async () => { await client.invalidateQueries({ queryKey: ["mentor-access"] }); });
    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="project-nav-support-attention"]')?.textContent).toBe("2");
    });
  });
});
