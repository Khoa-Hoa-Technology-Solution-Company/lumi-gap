// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MentorAccessWorkspace } from "@trend/shared-types";
import { ProjectDetailPage } from "@/pages/projects/project-detail";
import { ProjectsWorkspacePage, ProjectWorkspaceStart } from "@/pages/projects/projects-workspace";

const mocks = vi.hoisted(() => ({ detail: vi.fn(), list: vi.fn(), workspace: vi.fn(), work: vi.fn(), tasks: vi.fn(), feedback: vi.fn(), comment: vi.fn(), mine: vi.fn(), actor: "mentor" }));
vi.mock("../api/projects.api", () => ({ projectsApi: { detail: mocks.detail, list: mocks.list, listTrash: async () => [], listMyInvitations: async () => [] } }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: { mine: mocks.mine } }));
vi.mock("../api/mentor-access.api", () => ({ mentorAccessApi: mocks }));
vi.mock("../api/mentor-workspace.api", () => ({ mentorWorkspaceApi: { read: mocks.work } }));
vi.mock("../api/screening.api", () => ({ screeningApi: { adjudicationTasks: async () => [], automaticTasks: async () => [] } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (s: (state: unknown) => unknown) => s({ user: { id: mocks.actor, systemRole: "USER", emailVerifiedAt: "2026-11-01" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "vi" }) }));
vi.mock("@/services/confirmation", () => ({ confirmUnsavedChanges: vi.fn().mockResolvedValue(true) }));

let root: Root, host: HTMLDivElement, client: QueryClient, data: MentorAccessWorkspace;
const denied = { isAxiosError: true, response: { status: 404 } };
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); }); }
async function mount(url = "/projects/project?tab=chat&channel=mentors") {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[url]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes><Route path="/projects" element={<ProjectsWorkspacePage />}><Route index element={<ProjectWorkspaceStart />} /><Route path=":id" element={<ProjectDetailPage />} /></Route></Routes></MemoryRouter></QueryClientProvider>));
  await tick(); await tick();
  if (url.includes("tab=chat")) await vi.waitFor(() => expect(Boolean(host.querySelector(".mentor-access-workspace") || host.textContent?.includes("Project not found or you do not have access."))).toBe(true));
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.actor = "mentor";
  mocks.mine.mockResolvedValue({ relationships: [
    { projectId: "project", mentorUser: { _id: "mentor" }, status: "ACTIVE", actions: { openProject: true }, project: { title: "Mentored study" } },
  ], relationshipMeta: { totalPages: 1 } });
  mocks.detail.mockRejectedValue(denied); mocks.list.mockResolvedValue([]);
  data = { viewerId: "mentor", projectId: "project", title: "Actual research project", canManage: false, readOnly: false, page: 1, pageSize: 20, total: 1, hasNext: false,
    basics: { summary: "Published research summary", researchField: "Education", status: "ACTIVE", team: [{ id: "owner", name: "Team owner", role: "OWNER" }, { id: "member", name: "Team member", role: "MEMBER" }] },
    policies: [{ mentorId: "mentor", mentorName: "Verified mentor", invitationState: "ACCEPTED", shares: [], policy: { id: "access", requestId: "request", relationshipId: "relationship", version: 1, preset: "ADVISOR", permissions: ["MENTOR_CHAT"], effective: true, revokedAt: null, expiresAt: null } }] };
  mocks.workspace.mockImplementation(async () => structuredClone(data));
  mocks.feedback.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });
  mocks.comment.mockResolvedValue({ id: "message" });
  mocks.tasks.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, hasNext: false });
  mocks.work.mockResolvedValue({ items: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 }, projectOptions: [] });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("opens the mentor conversation at the original project link despite member detail returning 404", async () => {
  await mount();
  expect(host.querySelector(".coord-discussions .mentor-message-chat")?.getAttribute("aria-label")).toBe("Tin nhắn với cố vấn");
  expect(host.textContent).toContain(data.title);
  expect(host.querySelector('aside [aria-current="page"]')?.textContent).toContain("mentorGuidance.projectGuidance");
  await vi.waitFor(() => expect(host.querySelector('.mentor-message-chat textarea')?.hasAttribute("disabled")).toBe(false));
  expect(host.querySelectorAll(".project-chat-surface")).toHaveLength(1);
  expect(host.querySelector(".mentor-conversation-workspace ul")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label*="3 người tham gia"]')!.click());
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Team owner");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Team member");
  await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] button')!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(host.querySelector(".mentor-collab-composer")).not.toBeNull();
  expect(host.textContent).not.toContain("Project not found");
  expect(host.textContent).not.toContain("Thỏa thuận ghi nhận và đóng góp");
  expect(host.querySelector("aside")?.textContent).not.toContain("Team chat & AI");
  expect(mocks.workspace).toHaveBeenCalledWith("project", 1);
  const input = host.querySelector("textarea")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "Please compare the study methods"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Gửi")!.click()); await tick();
  expect(mocks.comment).toHaveBeenCalledWith("project", "access", expect.objectContaining({ kind: "MESSAGE", shareId: null, body: "Please compare the study methods" }));
});
it("keeps mentor chat visible when an internal team or AI channel is requested", async () => {
  await mount("/projects/project?tab=chat&channel=team-ai");
  expect(host.querySelector('aside #project-tab-chat[aria-selected="true"]')?.textContent).toContain("mentorGuidance.projectGuidance");
  expect(host.querySelector('.mentor-collab-composer textarea')).not.toBeNull();
  expect(host.querySelectorAll(".project-chat-surface")).toHaveLength(1);
  expect(host.querySelector(".project-chat-channels")).toBeNull();
});
it("opens chat history when a deep link explicitly requests messages instead of guidance", async () => {
  await mount("/projects/project?tab=chat&channel=mentors&guidance=0&guidanceSection=messages&mentorAccess=access");
  expect(host.querySelector(".mentor-message-chat [role=log]")).not.toBeNull();
  expect(mocks.feedback).toHaveBeenCalledWith("project", "access", 1, undefined, { section: "messages" }, expect.anything());
});
it("opens a mentored project sent with the canonical ID even when the directory uses its legacy link", async () => {
  const canonicalId = "22222222-2222-4222-8222-222222222222";
  const legacyId = "6ab33f1537802fe30d38753b";
  data.projectId = canonicalId;
  mocks.mine.mockResolvedValue({
    relationships: [{ projectId: legacyId, workspaceProjectId: canonicalId, mentorUser: { _id: "mentor" },
      status: "ACTIVE", actions: { openProject: true }, project: { title: data.title } }],
    relationshipMeta: { totalPages: 1 },
  });
  await mount(`/projects/${canonicalId}?tab=chat&channel=mentors`);
  expect(mocks.workspace).toHaveBeenCalledWith(canonicalId, 1);
  expect(host.querySelector(".mentor-message-chat")).not.toBeNull();
});
it("opens the mentor's own tasks at tab=tasks using the shared project navigation", async () => {
  data.policies[0]!.policy.permissions.push("TASKS_VIEW");
  mocks.work.mockResolvedValue({ items: [
    { id: "TASK:own-task", sourceId: "own-task", kind: "TASK", title: "Read my assigned manuscript", description: "Review the study design", projectId: "project", projectTitle: "Actual research project", sender: "Owner", status: "IN_PROGRESS", priority: "HIGH", dueAt: null, updatedAt: "2026-11-01", version: 1, needsAction: true, overdue: false, blocked: false, href: "/submissions/submission", action: "VIEW" },
  ], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 }, projectOptions: [] });
  await mount("/projects/project?tab=tasks&taskAssignee=another-user&taskMine=0");
  for (let attempt = 0; attempt < 10 && !host.textContent?.includes("Read my assigned manuscript"); attempt++) await tick();
  expect(host.querySelector("aside .coord-workspace-nav")).not.toBeNull();
  expect(host.querySelector('aside [aria-current="page"]')?.textContent).toContain("Overview");
  expect(host.querySelectorAll('aside [role="tab"]')).toHaveLength(4);
  expect(host.textContent).toContain("mentorWorkspace.projectWork");
  expect(host.textContent).toContain("Read my assigned manuscript");
  expect(mocks.work).toHaveBeenCalledWith(expect.objectContaining({ projectId: "project", status: "ACTIONABLE" }));
  expect(host.querySelector('a[href="/submissions/submission"]')).not.toBeNull();
  expect(host.querySelector(".project-conversation")).toBeNull();
  expect(host.textContent).not.toContain("Create task");
});
it("loads only personal tasks even when the mentor cannot view shared project tasks", async () => {
  await mount("/projects/project?tab=tasks");
  for (let attempt = 0; attempt < 10 && !mocks.work.mock.calls.length; attempt++) await tick();
  expect(mocks.work).toHaveBeenCalledWith(expect.objectContaining({ projectId: "project", status: "ACTIONABLE" }));
  expect(host.textContent).not.toContain("Cần tôi phân xử");
});
it("lists accepted mentorship projects at /projects even without any team membership", async () => {
  mocks.mine.mockResolvedValue({ relationships: [
    { projectId: "project", mentorUser: { _id: "mentor" }, status: "ACTIVE", mentorRole: "PRIMARY", actions: { openProject: true }, project: { title: "Actual research project", stage: "ACTIVE" } },
    { projectId: "other-project", mentorUser: { _id: "mentor" }, status: "ACTIVE", mentorRole: "SECONDARY", actions: { openProject: true }, project: { title: "Second guidance project", stage: "PLANNING" } },
    { projectId: "revoked", mentorUser: { _id: "mentor" }, status: "ACTIVE", actions: { openProject: false }, project: { title: "Revoked access" } },
  ], relationshipMeta: { totalPages: 1 } });
  await mount("/projects");
  const panel = host.querySelector(".project-browser-panel")!;
  expect(panel.textContent).toContain("Actual research project");
  expect(panel.textContent).toContain("Second guidance project");
  expect(panel.textContent).not.toContain("No projects yet");
  expect(panel.textContent).not.toContain("Revoked access");
  expect(mocks.mine).toHaveBeenCalledWith({ view: "active", page: 1, pageSize: 30 });
  const link = panel.querySelector<HTMLAnchorElement>('a[href="/projects/project?tab=overview"]')!;
  expect(link).not.toBeNull();
  await act(async () => link.click()); await tick(); await tick();
  expect(host.querySelector("h1")?.textContent).toBe("Actual research project");
  expect(host.textContent).toContain("Thông tin dự án");
});
it("shows a retry instead of claiming there are no projects when mentorship loading fails", async () => {
  mocks.mine.mockRejectedValue(new Error("offline"));
  await mount("/projects");
  const panel = host.querySelector(".project-browser-panel")!;
  expect(panel.querySelector('[role="alert"]')?.textContent).toContain("Unable to load mentorship requests.");
  expect(panel.textContent).not.toContain("No projects yet");
});
it("shows only basic project information and the group roster by default", async () => {
  await mount("/projects/project");
  expect(host.textContent).toContain("Published research summary");
  expect(host.textContent).toContain("Team owner");
  expect(host.textContent).toContain("Team member");
  expect(host.querySelector('aside #project-tab-chat')?.textContent).toContain("mentorGuidance.projectGuidance");
  expect(host.textContent).not.toContain("Cấu hình quyền và chia sẻ");
});
it.each([403, 404])("handles private manuscript links for outsiders without probing mentor access (%s)", async status => {
  mocks.actor = "outsider";
  mocks.detail.mockRejectedValue({ response: { status } });
  client.setQueryData(["mentor-access", mocks.actor, "project", "workspace", 1], data);
  await mount("/projects/project?tab=manuscripts");
  expect(host.textContent).toContain("Project not found or you do not have access.");
  expect(host.querySelector('a[href="/projects?view=invitations"]')).not.toBeNull();
  expect(host.querySelector('a[href*="contributionProjectId=project"]')).not.toBeNull();
  expect(host.textContent).not.toContain(data.title);
  expect(host.querySelector("#project-tab-manuscripts")).toBeNull();
  expect(mocks.workspace).not.toHaveBeenCalled();
});
it("shows only public information and invitation guidance on a shared manuscript link", async () => {
  mocks.mine.mockResolvedValue({ relationships: [
    { projectId: "another", mentorUser: { _id: "mentor" }, status: "ACTIVE", actions: { openProject: true }, project: { title: "Other study" } },
  ], relationshipMeta: { totalPages: 1 } });
  mocks.detail.mockResolvedValue({ _id: "project", title: "Visible study", isPublicSummary: true, visibility: "PUBLIC",
    status: "ACTIVE", researchAreas: [], members: [], papers: [], createdAt: "2026-10-01", updatedAt: "2026-10-01" });
  await mount("/projects/project?tab=manuscripts");
  expect(host.textContent).toContain("Visible study");
  expect(host.textContent).toContain("You do not have access to the manuscripts.");
  expect(host.querySelector('a[href="/projects?view=invitations"]')).not.toBeNull();
  expect(host.querySelector("#project-tab-manuscripts")).toBeNull();
  expect(mocks.workspace).not.toHaveBeenCalled();
});
it("still checks the mentor policy when the directory is temporarily offline", async () => {
  mocks.mine.mockRejectedValue(new Error("offline"));
  await mount();
  expect(host.textContent).toContain(data.title);
});
it("stops polling a denied workspace even if the mentor directory is stale", async () => {
  mocks.workspace.mockRejectedValue(denied);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    await mount();
    expect(host.textContent).toContain("Project not found or you do not have access.");
    expect(host.textContent).not.toContain(data.title);
    expect(host.querySelector("textarea")).toBeNull();
    expect(mocks.workspace).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    await tick();
    expect(mocks.workspace).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
it("removes mentor content and the composer after access revocation", async () => {
  await mount();
  mocks.workspace.mockRejectedValue(denied);
  await act(async () => { await client.invalidateQueries({ queryKey: ["mentor-access"] }); }); await tick();
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.textContent).not.toContain(data.title);
});
it("does not allow a chat composer without the existing chat permission", async () => {
  data.policies[0]!.policy.permissions = [];
  await mount();
  await vi.waitFor(() => expect(host.querySelector('.mentor-message-chat [role="alert"]')?.textContent).toContain("Bạn không còn quyền xem cuộc trò chuyện này."));
  expect(host.querySelector("textarea")).toBeNull();
  expect(mocks.comment).not.toHaveBeenCalled();
});
