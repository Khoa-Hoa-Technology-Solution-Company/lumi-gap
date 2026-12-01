// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorAccessWorkspace, MentorFeedback } from "@trend/shared-types";
import { mentorWorkspaceEn } from "@/i18n/locales/mentor-workspace";

const api = vi.hoisted(() => ({
  feedback: vi.fn(),
  comment: vi.fn(),
  handle: vi.fn(),
  workspace: vi.fn(),
  progressMetrics: vi.fn(),
  acceptTaskProposal: vi.fn(),
  reportTaskResult: vi.fn(),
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
  useUnsavedWorkspace: vi.fn(),
  WorkspaceDate: ({ value }: { value: string }) => <time>{value}</time>,
  WorkspaceError: ({ error }: { error?: unknown }) => <p role="alert">{error ? "Error occurred" : ""}</p>,
  WorkspacePeoplePicker: ({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) => (
    <select aria-label="Assignee" value={value[0] ?? ""} onChange={e => onChange(e.target.value ? [e.target.value] : [])}>
      <option value="">Unassigned</option>
      <option value="member-1">Student Member</option>
    </select>
  ),
}));

import { MentorResearchGuidance } from "../components/mentor-research-guidance";
import { ResearchProgressUpdateDialog } from "../components/research-progress-update-dialog";

let root: Root;
let host: HTMLDivElement;
let client: QueryClient;

const entry = {
  policy: { id: "access-a", version: 1, effective: true, permissions: ["MENTOR_CHAT", "OVERVIEW_VIEW", "TASKS_SUGGEST"] },
  mentorId: "mentor-a",
  mentorName: "Dr. Research Mentor",
  shares: [{ id: "share-1", kind: "OVERVIEW", resourceId: "proj-1", title: "Shared protocol", revokedAt: null }],
} as MentorAccessWorkspace["policies"][number];

const setInputValue = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  await act(async () => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
  });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.clear();
  Object.values(api).forEach(fn => fn.mockReset());
  Object.values(workspaceApiMock).forEach(fn => fn.mockReset());
  api.comment.mockResolvedValue({ id: "new-item" });
  api.acceptTaskProposal.mockResolvedValue({ feedbackId: "prop-1", feedbackVersion: 2, status: "ACCEPTED", taskId: "task-1", taskVersion: 1, taskTitle: "Run ablation", mode: "CREATE" });
  api.reportTaskResult.mockResolvedValue({ id: "res-1" });
  api.workspace.mockResolvedValue({ policies: [entry], readOnly: false });
  api.progressMetrics.mockResolvedValue({
    period: { preset: "SINCE_LAST", from: "2026-11-20T00:00:00.000Z", to: "2026-12-01T00:00:00.000Z", previousCheckInAt: null },
    inPeriod: { tasksCompleted: 3, tasksInProgress: 2, tasksBlocked: 1, milestonesCompleted: 1, milestonesTotal: 2, papersScreened: 10, papersIncluded: 4, papersTotal: 12, evidenceCount: 5, gapsCount: 2, manuscriptUpdates: 1 },
    cumulative: { tasksCompleted: 8, tasksInProgress: 2, tasksBlocked: 1, milestonesCompleted: 2, milestonesTotal: 4, papersScreened: 25, papersIncluded: 9, papersTotal: 30, evidenceCount: 14, gapsCount: 4, manuscriptUpdates: 3 },
    computedAt: "2026-12-01T10:00:00.000Z",
    lastCheckInAt: null,
    shareableEvidence: [{ shareId: "share-1", kind: "OVERVIEW", resourceId: "proj-1", title: "Shared protocol" }],
    recentTasks: [],
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  host.remove();
  vi.unstubAllGlobals();
});

it("renders 60/40 mentor review split with immutable metrics snapshot and submits 3-field inline task proposal", async () => {
  const report: MentorFeedback = {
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
          inPeriod: { tasksCompleted: 3, tasksInProgress: 1, tasksBlocked: 1, milestonesCompleted: 1, milestonesTotal: 2, papersScreened: 10, papersIncluded: 4, papersTotal: 12, evidenceCount: 5, gapsCount: 2, manuscriptUpdates: 1 },
          cumulative: { tasksCompleted: 8, tasksInProgress: 1, tasksBlocked: 1, milestonesCompleted: 2, milestonesTotal: 4, papersScreened: 25, papersIncluded: 9, papersTotal: 30, evidenceCount: 14, gapsCount: 4, manuscriptUpdates: 3 },
          computedAt: "2026-12-01T08:00:00.000Z",
        },
      },
    },
    linkedProposals: [],
  };
  api.feedback.mockResolvedValue({ items: [report], total: 1, page: 1, pageSize: 20, hasNext: false });

  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/projects/proj-1?tab=chat&guidance=1&feedback=report-1"]}>
          <MentorResearchGuidance projectId="proj-1" entry={entry} actorId="mentor-a" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });

  await vi.waitFor(() => expect(document.querySelector(".research-guidance-split")).not.toBeNull());
  expect(document.body.textContent).toContain("Week 4 Progress Report");
  expect(document.body.textContent).toContain("10/4"); // Screened / Included in-period
  expect(document.querySelector(".research-guidance-inline-proposal")).not.toBeNull();

  const proposalForm = document.querySelector(".research-guidance-inline-proposal")!;
  await setInputValue(proposalForm.querySelector<HTMLInputElement>('input[type="text"]')!, "Validate control baseline");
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

it("lets students send structured progress updates with canonical metrics and toggle responseRequested", async () => {
  const onSent = vi.fn();
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ResearchProgressUpdateDialog projectId="proj-1" open onOpenChange={vi.fn()} onSent={onSent} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });

  await vi.waitFor(() => expect(document.body.textContent).toContain("Dr. Research Mentor"));
  expect(document.body.textContent).toContain("10/4");

  const titleInput = document.querySelector<HTMLInputElement>('input[type="text"]')!;
  await setInputValue(titleInput, "Sprint 2 Research Progress");
  const textareas = document.querySelectorAll<HTMLTextAreaElement>("textarea");
  await setInputValue(textareas[0]!, "Completed baseline comparison and extracted 5 evidence records");

  const sendBtn = [...document.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Send progress update"))!;
  await act(async () => { sendBtn.click(); });

  await vi.waitFor(() => expect(api.comment).toHaveBeenCalledTimes(1));
  expect(api.comment).toHaveBeenCalledWith(
    "proj-1",
    "access-a",
    expect.objectContaining({
      kind: "MESSAGE",
      guidance: expect.objectContaining({
        type: "CHECK_IN",
        title: "Sprint 2 Research Progress",
        responseRequested: true,
        checkIn: expect.objectContaining({
          completed: "Completed baseline comparison and extracted 5 evidence records",
          period: expect.objectContaining({ preset: "SINCE_LAST" }),
        }),
      }),
    }),
  );
});
