// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WorkspaceTask, WorkspaceTaskStatus } from "@trend/shared-types";
import { WorkspaceTasksPanel } from "../components/workspace-tasks";

const mocks = vi.hoisted(() => ({
  workspaceSummary: vi.fn(),
  automaticTasksPage: vi.fn(),
  assignedReviews: vi.fn(),
  taskBoard: vi.fn(),
  tasks: vi.fn(),
  milestones: vi.fn(),
  people: vi.fn(),
  moveTask: vi.fn(),
  saveTask: vi.fn(),
}));

vi.mock("../api/screening.api", () => ({ screeningApi: mocks }));
vi.mock("../api/workspace.api", () => ({ workspaceApi: mocks }));
vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "reviewer" } }),
}));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "vi",
    t: (key: string, values?: Record<string, unknown>) =>
      key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values?.[name] ?? "")),
  }),
}));
vi.mock("@dnd-kit/react", () => ({
  KeyboardSensor: class {},
  PointerSensor: { configure: () => ({}), defaults: {} },
  DragDropProvider: ({ children }: { children: ReactNode }) => children,
  useDroppable: () => ({ ref: () => undefined, isDropTarget: false }),
}));
vi.mock("@dnd-kit/react/sortable", () => ({
  useSortable: () => ({ ref: () => undefined, handleRef: () => undefined, isDragSource: false }),
  isSortable: () => false,
}));
vi.mock("../components/screening-adjudication", () => ({
  ScreeningAdjudicationDialog: ({ roundId, focusSection }: { roundId: string; focusSection: string }) => (
    <div role="dialog">{roundId}/{focusSection}</div>
  ),
}));

const empty = { items: [], total: 0, page: 1, pageSize: 20, hasNext: false };
const manual: WorkspaceTask = {
  id: "manual",
  title: "Write literature review",
  description: "",
  status: "TODO",
  blockedReason: "",
  priority: "MEDIUM",
  assignee: null,
  creator: { id: "owner", name: "Owner" },
  milestoneId: null,
  dueAt: null,
  completedAt: null,
  completedBy: null,
  deletedAt: null,
  version: 1,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
  parentTaskId: null,
  checklist: [],
  sortOrder: 1,
  subtaskCount: 0,
  completedSubtaskCount: 0,
  link: null,
};

let root: Root, container: HTMLDivElement, client: QueryClient;

async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 40));
  });
}

async function render(url = "/projects/project?tab=tasks&view=board", readOnly = false) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}>
          <WorkspaceTasksPanel projectId="project" readOnly={readOnly} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  for (let attempt = 0; attempt < 30; attempt++) {
    await settle();
    if (container.querySelector(".task-board, .task-list")) break;
  }
  await settle();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  mocks.milestones.mockResolvedValue(empty);
  mocks.people.mockResolvedValue(empty);
  mocks.moveTask.mockResolvedValue({});
  mocks.assignedReviews.mockResolvedValue(empty);
  mocks.taskBoard.mockImplementation(async (_id, query) => ({
    boardVersion: 4,
    columns: Object.fromEntries(
      (["TODO", "IN_PROGRESS", "BLOCKED", "DONE"] as WorkspaceTaskStatus[]).map(status => [
        status,
        {
          ...empty,
          items: status === "TODO" && !query.mentorProposed && (!query.q || manual.title.includes(query.q)) ? [manual] : [],
          total: status === "TODO" && !query.mentorProposed && (!query.q || manual.title.includes(query.q)) ? 1 : 0,
        },
      ]),
    ),
  }));
  mocks.tasks.mockResolvedValue({ ...empty, items: [manual], total: 1 });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.unstubAllGlobals();
});

it("keeps the shared Kanban free of personal screening obligations and empty assignment panels", async () => {
  await render();
  const todo = container.querySelector('.task-column[data-status="TODO"]')!;
  expect(todo.querySelector(".task-column-count")?.textContent).toBe("1");
  expect(todo.querySelectorAll(".task-card")).toHaveLength(1);
  expect(container.querySelectorAll(".task-screening-card")).toHaveLength(0);
  expect(container.querySelector("[data-screening-shortcut]")).toBeNull();
  expect(container.querySelector('[aria-label="Assigned paper reviews"]')).toBeNull();
  expect(todo.textContent).toContain(manual.title);
  expect(todo.textContent).toContain("Unassigned");
  expect(container.querySelector(".task-result-count")?.textContent).toBe("1 tasks");
  expect(mocks.workspaceSummary).not.toHaveBeenCalled();
  expect(mocks.automaticTasksPage).not.toHaveBeenCalled();
  expect(mocks.saveTask).not.toHaveBeenCalled();
  expect(mocks.moveTask).not.toHaveBeenCalled();
});

it("keeps list mode focused on team tasks without loading personal screening obligations", async () => {
  await render("/projects/project?tab=tasks&view=list");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelectorAll("tbody tr[data-screening-round]")).toHaveLength(0);
  expect(container.querySelector("[data-screening-shortcut]")).toBeNull();
  expect(container.textContent).toContain(manual.title);
  expect(mocks.workspaceSummary).not.toHaveBeenCalled();
  expect(mocks.automaticTasksPage).not.toHaveBeenCalled();
});

it.each(["board", "list"])("shows the leader's assigned screening reviews above the %s without counting them as task cards", async view => {
  mocks.assignedReviews.mockResolvedValue({
    ...empty, total: 1,
    items: [{ id: "assigned", title: "Assigned paper", assigneeName: "Named reviewer", roundId: "round", paperId: "paper", dueAt: null }],
  });
  await render(`/projects/project?tab=tasks&view=${view}`);
  const panel = container.querySelector('[aria-label="Assigned paper reviews"]')!;
  expect(panel.textContent).toContain("Assigned paper");
  expect(panel.textContent).toContain("Named reviewer");
  expect(panel.querySelector("a")?.getAttribute("href")).toContain("tab=papers&view=my-work&round=round&paper=paper&section=review");
  expect(container.querySelector(".task-result-count")?.textContent).toBe("1 tasks");
  expect(mocks.workspaceSummary).not.toHaveBeenCalled();
  expect(mocks.automaticTasksPage).not.toHaveBeenCalled();
});

it("keeps manual task movement working and normalizes legacy taskSource=SCREENING to ALL", async () => {
  await render("/projects/project?tab=tasks&taskSource=SCREENING");
  expect(container.querySelector('[data-task-id="manual"]')).not.toBeNull();
  const sourceSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Task source"]')!;
  expect(sourceSelect.value).toBe("ALL");
  expect([...sourceSelect.options].map(o => o.value)).toEqual(["ALL", "MENTOR"]);

  const select = container.querySelector<HTMLSelectElement>('[data-task-id="manual"] select')!;
  await act(async () => {
    select.value = "DONE";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
  expect(mocks.moveTask).toHaveBeenCalledWith("project", "manual", expect.objectContaining({ status: "DONE", expectedBoardVersion: 4 }));
});

it("still opens ScreeningAdjudicationDialog when navigated directly with screeningRound param", async () => {
  await render("/projects/project?tab=tasks&screeningRound=dispute-round&screeningSection=statement");
  expect(container.querySelector('[role="dialog"]')?.textContent).toBe("dispute-round/statement");
});
