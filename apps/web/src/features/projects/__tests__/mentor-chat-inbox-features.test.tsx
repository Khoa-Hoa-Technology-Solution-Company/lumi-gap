// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MentorChatInbox } from "../components/mentor-chat-inbox";

const inboxApi = vi.hoisted(() => ({ messages: vi.fn() }));
const accessApi = vi.hoisted(() => ({
  workspace: vi.fn(),
  feedback: vi.fn(),
  comment: vi.fn(),
  markChatRead: vi.fn(),
  chatReferences: vi.fn(),
  chatReference: vi.fn(),
}));

vi.mock("../api/mentor-workspace.api", () => ({ mentorWorkspaceApi: inboxApi }));
vi.mock("../api/mentor-access.api", () => ({ mentorAccessApi: accessApi }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (s: unknown) => unknown) => select({ user: { id: "mentor-1" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "vi" }) }));

const projectId = "11111111-1111-4111-8111-111111111111";
const accessId = "22222222-2222-4222-8222-222222222222";
const paperId = "33333333-3333-4333-8333-333333333333";
const taskId = "44444444-4444-4444-8444-444444444444";

let host: HTMLDivElement, root: Root, client: QueryClient;

async function tick() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
}
async function mount(node: ReactNode, url = `/mentor-workspace?view=messages&projectId=${projectId}&mentorAccess=${accessId}`) {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {node}
      </MemoryRouter>
    </QueryClientProvider>,
  ));
  await tick();
  await tick();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  inboxApi.messages.mockResolvedValue({
    items: [{ projectId, projectTitle: "LumiGap Research", accessId, latestMessage: null, unreadCount: 0, canWrite: true }],
    totalUnread: 0,
    page: 1,
    hasNext: false,
  });
  accessApi.workspace.mockResolvedValue({
    viewerId: "mentor-1",
    projectId,
    title: "LumiGap Research",
    canManage: false,
    readOnly: false,
    page: 1,
    pageSize: 20,
    total: 1,
    hasNext: false,
    basics: {
      summary: null,
      researchField: "Computer Science",
      status: "ACTIVE",
      team: [
        { id: "owner-1", name: "Nguyễn Đình Thanh", role: "OWNER", academicRole: "STUDENT", institutionName: "FPT University", publicHandle: "thanh-nd", profileAccessible: true },
        { id: "member-2", name: "Trần Minh", role: "MEMBER", academicRole: "STUDENT", profileAccessible: false },
      ],
    },
    policies: [],
  });
  accessApi.feedback.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });
  accessApi.comment.mockResolvedValue({ id: "msg-1" });
  accessApi.markChatRead.mockResolvedValue({ messageId: "msg-1" });
  accessApi.chatReferences.mockResolvedValue([
    { kind: "PAPER", id: paperId, title: "Graph RAG in Healthcare", subtitle: "Smith · 2025", href: `/mentor-workspace?view=project&projectId=${projectId}&tab=papers&mentorShare=s1`, paperHref: `/papers/${paperId}` },
  ]);
  accessApi.chatReference.mockImplementation(async (_pid: string, _aid: string, ref: { kind: string; id: string }) => {
    if (ref.kind === "PAPER") {
      return { kind: "PAPER", id: paperId, title: "Graph RAG in Healthcare", subtitle: "Smith · 2025", href: `/mentor-workspace?view=project&projectId=${projectId}&tab=papers&mentorShare=s1`, paperHref: `/papers/${paperId}` };
    }
    return { kind: "TASK", id: taskId, title: "Clean dataset", status: "IN_PROGRESS", subtitle: "Nguyễn Đình Thanh", href: "" };
  });

  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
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

it("lets mentors open project member profiles from the messages inbox while respecting private profiles", async () => {
  await mount(<MentorChatInbox actorId="mentor-1" />);
  const membersBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find(btn => btn.textContent?.includes("Thành viên (2)"))!;
  expect(membersBtn).toBeTruthy();

  await act(async () => membersBtn.click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Thành viên nhóm (2)");
  expect(dialog.textContent).toContain("Nguyễn Đình Thanh");
  expect(dialog.textContent).toContain("Trần Minh");
  expect(dialog.textContent).toContain("Hồ sơ học thuật giới hạn");

  const links = [...dialog.querySelectorAll("a")];
  expect(links).toHaveLength(1);
  expect(links[0]!.getAttribute("href")).toBe("/u/thanh-nd");
  expect(links[0]!.target).toBe("_blank");
});

it("renders attached reference cards in mentor chat messages including read-only cards without broken links", async () => {
  accessApi.feedback.mockResolvedValue({
    items: [
      {
        id: "m-2",
        authorId: "owner-1",
        authorName: "Nguyễn Đình Thanh",
        mentor: false,
        shareId: null,
        replyToId: null,
        kind: "MESSAGE",
        body: "Clean dataset",
        bodyOmitted: true,
        chatReference: { kind: "TASK", id: taskId },
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: "",
        createdAt: "2026-12-04T10:02:00Z",
      },
      {
        id: "m-1",
        authorId: "mentor-1",
        authorName: "TS. Ngọc",
        mentor: true,
        shareId: null,
        replyToId: null,
        kind: "MESSAGE",
        body: "Nhóm xem bài này nhé",
        chatReference: { kind: "PAPER", id: paperId },
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: "",
        createdAt: "2026-12-04T10:00:00Z",
      },
    ],
    total: 2,
    page: 1,
    pageSize: 20,
    hasNext: false,
  });

  await mount(<MentorChatInbox actorId="mentor-1" />);
  await tick();

  const paperLink = host.querySelector<HTMLAnchorElement>(`a.research-chat-reference[href*="mentorShare=s1"]`);
  expect(paperLink).not.toBeNull();
  expect(paperLink!.textContent).toContain("Graph RAG in Healthcare");
  const paperDetailLink = host.querySelector<HTMLAnchorElement>(`a.research-chat-reference-paper-link[href="/papers/${paperId}"]`);
  expect(paperDetailLink).not.toBeNull();
  expect(paperDetailLink!.target).toBe("_blank");
  expect(paperDetailLink!.textContent).toContain("chat.openPaperPage");
  expect(host.textContent).toContain("Nhóm xem bài này nhé");

  // Task with empty href renders as a non-link summary card without duplicating the omitted fallback body
  const taskCard = [...host.querySelectorAll("span.research-chat-reference")].find(el => el.textContent?.includes("Clean dataset"));
  expect(taskCard).toBeTruthy();
  const taskBubbleParagraphs = host.querySelectorAll('[data-message-id="m-2"] .project-chat-bubble p');
  expect(taskBubbleParagraphs).toHaveLength(0);

  // Composer exposes the "+" share menu trigger
  expect(host.querySelector('button[aria-label="chat.share"]')).not.toBeNull();
});

it("keeps composer textarea focused across async message send so users can keep typing immediately", async () => {
  let resolveSend!: (value: unknown) => void;
  accessApi.comment.mockImplementation(() => new Promise(resolve => { resolveSend = resolve; }));

  await mount(<MentorChatInbox actorId="mentor-1" />);
  await tick();

  const textarea = host.querySelector<HTMLTextAreaElement>(".project-chat-compose textarea")!;
  expect(textarea).not.toBeNull();

  await act(async () => {
    textarea.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Tin nhắn thử nghiệm");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });

  // Trigger send via Enter while focused
  await act(async () => {
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });

  // While sending: textarea stays enabled (readOnly) so browser never drops focus
  expect(textarea.disabled).toBe(false);
  expect(textarea.readOnly).toBe(true);
  expect(document.activeElement).toBe(textarea);

  // Resolve the in-flight request
  await act(async () => {
    resolveSend({ id: "sent-1" });
    await Promise.resolve();
  });
  await tick();

  expect(textarea.readOnly).toBe(false);
  expect(textarea.value).toBe("");
  expect(document.activeElement).toBe(textarea);
});

it.each([
  ["2026-12-05T04:35:00Z", 1],
  ["2026-12-05T04:36:00Z", 0],
  ["2026-12-05T08:38:00Z", 0],
])("groups the same sender only within five minutes (%s)", async (laterTime, groupedCount) => {
  accessApi.feedback.mockResolvedValue({
    items: [
      {
        id: "m-2",
        authorId: "student-1",
        authorName: "Nguyễn Đình Thanh",
        mentor: false,
        shareId: null,
        replyToId: null,
        kind: "MESSAGE",
        body: "Tin nhắn tiếp theo",
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: "",
        createdAt: laterTime,
      },
      {
        id: "m-1",
        authorId: "student-1",
        authorName: "Nguyễn Đình Thanh",
        mentor: false,
        shareId: null,
        replyToId: null,
        kind: "MESSAGE",
        body: "Tin nhắn đầu tiên",
        creditRoles: [],
        status: "PENDING",
        version: 1,
        handledById: null,
        handledAt: null,
        response: "",
        createdAt: "2026-12-05T04:31:00Z",
      },
    ],
    total: 2,
    page: 1,
    pageSize: 20,
    hasNext: false,
  });

  await mount(<MentorChatInbox actorId="mentor-1" />);
  await tick();

  expect(host.querySelectorAll(".project-chat-message-meta")).toHaveLength(2 - groupedCount);
  expect(host.querySelectorAll(".project-chat-avatar")).toHaveLength(2 - groupedCount);
  expect(host.querySelectorAll('.project-chat-message[data-grouped="true"]')).toHaveLength(groupedCount);
  expect(host.querySelectorAll(".project-chat-message time")).toHaveLength(2);
});

it("resolves and opens a project's conversation when navigated with projectId alone from Mentored Projects", async () => {
  await mount(<MentorChatInbox actorId="mentor-1" />, `/mentor-workspace?view=messages&projectId=${projectId}`);
  await tick();

  expect(inboxApi.messages).toHaveBeenCalledWith({ projectId }, expect.anything());
  expect(host.querySelector(".mentor-inbox-detail-header")?.textContent).toContain("LumiGap Research");
  expect(host.querySelector('.mentor-inbox-row[aria-current="page"]')).not.toBeNull();
  expect(host.querySelector(".mentor-message-chat")).not.toBeNull();
});
