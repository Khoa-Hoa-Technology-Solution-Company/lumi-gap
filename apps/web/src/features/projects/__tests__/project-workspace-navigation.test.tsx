// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { IProject } from "@trend/shared-types";
import { ProjectsWorkspacePage, ProjectWorkspaceStart } from "@/pages/projects/projects-workspace";
import {
  consumePostLogoutProjectPath,
  projectWorkspaceHref,
  readLastVisitedProject,
  storePostLogoutProjectPath,
} from "../utils/project-workspace-navigation";

vi.mock("../hooks/use-mentored-projects", () => ({ useMentoredProjects: () => ({ data: [], isLoading: false, isError: false }) }));

const mocks = vi.hoisted(() => ({ projects: vi.fn(), project: vi.fn(), mentorEntry: vi.fn(), invitations: vi.fn(), invitationStatus: vi.fn(), respond: vi.fn(), user: { id: "me", systemRole: "USER", emailVerifiedAt: "2026-01-01" } as { id: string; systemRole: string; emailVerifiedAt: string; academicRole?: string } | null }));
vi.mock("../hooks/use-mentor-project-entry", () => ({ useProjectMentorFallback: mocks.mentorEntry }));
const attention = vi.hoisted(() => ({ count: 0, markSeen: vi.fn() }));
vi.mock("../hooks/use-project-team-chat-unread", () => ({ useProjectChatUnread: () => ({ teamUnreadCount: 0, mentorUnreadCount: 0, supportAttentionCount: attention.count, markSupportAttentionSeen: attention.markSeen, totalUnreadCount: 0, hasTeamUnread: false, hasMentorUnread: false, hasUnread: false, isLoading: false }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string, values?: Record<string, string | number>) => key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values?.[name] ?? "")) }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (selector: (state: { user: typeof mocks.user }) => unknown) => selector({ user: mocks.user }) }));
vi.mock("../hooks/use-projects", () => ({
  useProjects: mocks.projects,
  useTrashedProjects: () => ({ data: [], isLoading: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useRestoreProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePermanentDeleteProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProject: mocks.project,
  useCreateProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useMyProjectInvitations: mocks.invitations,
  useMyProjectInvitationStatus: mocks.invitationStatus,
  useRespondToProjectInvitation: () => ({ mutateAsync: mocks.respond }),
}));

const owned: IProject = { _id: "owned", title: "Evidence study", status: "ACTIVE", visibility: "PRIVATE", ownerId: "me", accessRole: "OWNER", papers: [], members: [], paperCount: 0, memberCount: 1, createdAt: "2026-10-01", updatedAt: "2026-10-08" };
const shared: IProject = { ...owned, _id: "shared", title: "Team study", accessRole: "MEMBER", ownerId: "other", updatedAt: "2026-10-12" };
const archived: IProject = { ...owned, _id: "archived", title: "Archived study", status: "ARCHIVED", updatedAt: "2026-10-13" };
let root: Root, container: HTMLDivElement;
function Location() { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; }
function ProjectContent() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [draft, setDraft] = useState("");
  return <><h1>Project {id}</h1><input aria-label="Project draft" value={draft} onChange={event => setDraft(event.target.value)} /><button onClick={() => navigate(-1)}>Back</button></>;
}
async function render(path = "/projects") {
  await act(async () => root.render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Routes>
    <Route path="/projects" element={<ProjectsWorkspacePage />}><Route index element={<ProjectWorkspaceStart />} /><Route path=":id" element={<ProjectContent />} /></Route>
  </Routes><Location /></MemoryRouter>));
}
async function clickProject(id: string) { await act(async () => container.querySelector<HTMLAnchorElement>(`.project-switcher-list a[href^="/projects/${id}"]`)!.click()); }
async function fillSearch(value: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  attention.count = 0;
  window.localStorage.clear();
  mocks.user = { id: "me", systemRole: "USER", emailVerifiedAt: "2026-01-01" };
  mocks.projects.mockReturnValue({ data: [owned, shared, archived], isLoading: false, isFetching: false, isError: false });
  mocks.project.mockReturnValue({ data: undefined, isLoading: false });
  mocks.mentorEntry.mockReturnValue({ data: undefined, isLoading: false });
  mocks.invitations.mockReturnValue({ data: [], isLoading: false, refetch: vi.fn() });
  mocks.invitationStatus.mockReturnValue({ data: undefined, isLoading: false });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); window.localStorage.clear(); vi.unstubAllGlobals(); });

it("opens the most recently updated non-archived project without a directory click, then switches in place", async () => {
  await render("/projects?scope=OWNED&status=ARCHIVED&sort=NAME");
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared");
  expect(container.querySelector('[aria-current="page"]')?.textContent).toContain(shared.title);
  const sidebar = container.querySelector("aside");
  await clickProject("owned");
  expect(container.querySelector("h1")?.textContent).toBe("Project owned");
  expect(container.querySelector("aside")).toBe(sidebar);
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Back")!.click());
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared");
});

it("keeps an explicit directory visit on the list even with a saved workspace and filters", async () => {
  localStorage.setItem("lumigap.lastProject:me", JSON.stringify({ projectId: "owned", tab: "tasks" }));
  const path = "/projects?view=directory&scope=OWNED&status=ACTIVE";
  await render(path);
  expect(container.querySelector("output")?.textContent).toBe(path);
  expect([...container.querySelectorAll(".project-browser-panel .project-directory-title")].map(link => link.textContent)).toEqual([owned.title]);
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
  expect(readLastVisitedProject("me")).toEqual({ projectId: "owned", tab: "tasks" });
});

it("shows pending mentor work in the project navigation and opens the proposals section", async () => {
  attention.count = 2;
  await render("/projects/owned?tab=tasks");
  const badge = container.querySelector('[data-testid="project-nav-support-attention"]');
  expect(badge?.textContent).toBe("2");
  expect(attention.markSeen).not.toHaveBeenCalled();
  await act(async () => badge!.closest("button")!.click());
  const path = new URL(container.querySelector("output")!.textContent!, "http://localhost");
  expect(path.searchParams.get("tab")).toBe("support");
  expect(path.searchParams.get("view")).toBe("mentors");
  expect(path.searchParams.get("guidanceSection")).toBe("proposals");
  expect(attention.markSeen).toHaveBeenCalled();
});

it("opens empty trash from the switcher after automatically selecting a project", async () => {
  await render();
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared");
  const picker = container.querySelector<HTMLDetailsElement>(".coord-project-picker")!;
  await act(async () => picker.querySelector("summary")!.click());
  const trash = picker.querySelector<HTMLAnchorElement>('a[href="/projects?view=trash"]');
  expect(trash?.textContent).toBe("Trash");
  await act(async () => trash!.click());
  expect(container.querySelector("output")?.textContent).toBe("/projects?view=trash");
  expect(container.querySelector(".project-browser-panel")?.textContent).toContain("No deleted projects");
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
});

it("shows a lecturer's personal directory and preserves filters without auto-opening a project or picker", async () => {
  mocks.user!.academicRole = "LECTURER";
  await render("/projects?scope=OWNED&status=ACTIVE&sort=NAME");
  expect(container.querySelector("output")?.textContent).toBe("/projects?scope=OWNED&status=ACTIVE&sort=NAME");
  expect([...container.querySelectorAll('.project-browser-panel .project-directory-title')].map(link => link.textContent)).toEqual([owned.title]);
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
  expect(container.querySelector('.mentor-workspace-shell')).toBeNull();
});

it("keeps filters and the selected section when switching, removes project-specific IDs, and resets project drafts", async () => {
  await render("/projects/shared?tab=submissions&submission=old-submission&screening=INCLUDED&sort=NAME");
  const input = container.querySelector<HTMLInputElement>('[aria-label="Project draft"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Old draft"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await fillSearch("study");
  await clickProject("owned");
  expect(container.querySelector("output")?.textContent).toBe("/projects/owned?q=study&tab=submissions");
  expect(container.querySelector<HTMLInputElement>('[aria-label="Project draft"]')?.value).toBe("");
  expect(container.querySelector<HTMLInputElement>('input[type="search"]')?.value).toBe("study");
});

it("keeps the open project when a filter hides it and mobile still offers the full library", async () => {
  await render("/projects/shared");
  await fillSearch("Evidence");
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared?q=Evidence");
  expect(container.querySelectorAll(".project-switcher-list a")).toHaveLength(1);
  const selector = container.querySelector<HTMLSelectElement>("#project-switcher-select")!;
  expect(selector.value).toBe("shared");
  expect([...selector.options].filter(option => option.value).map(option => option.value)).toEqual(["owned", "shared", "archived"]);
  await act(async () => { selector.value = "owned"; selector.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(container.querySelector("h1")?.textContent).toBe("Project owned");
});

it("preserves direct links even when the project is not in the user's own library", async () => {
  await render("/projects/public-summary?tab=members");
  expect(container.querySelector("h1")?.textContent).toBe("Project public-summary");
  expect(container.querySelector('[aria-current="page"]')).toBeNull();
});

it("does not request the personal library for a guest viewing a public detail link", async () => {
  mocks.user = null;
  await render("/projects/public-summary");
  expect(container.querySelector("h1")?.textContent).toBe("Project public-summary");
  expect(container.querySelector("aside")).toBeNull();
  expect(mocks.projects).not.toHaveBeenCalled();
});

it("uses only search and clears obsolete ownership, status and sort parameters without changing the project or section", async () => {
  await render("/projects/shared?tab=papers&q=study&scope=OWNED&status=PLANNING&sort=NAME");
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared?tab=papers&q=study");
  expect(container.querySelector("h1")?.textContent).toBe("Project shared");
  expect([...container.querySelectorAll(".project-switcher-copy strong")].map(item => item.textContent)).toEqual([archived.title, shared.title, owned.title]);
  expect(container.querySelector('input[type="search"]')).not.toBeNull();
  expect(container.querySelector('[aria-label="Filter and sort projects"]')).toBeNull();
  expect(container.querySelector(".project-switcher [role='dialog']")).toBeNull();
});

it("clears an unmatched search and restores the project list while retaining the open project and section", async () => {
  await render("/projects/shared?q=missing&scope=OWNED&status=ACTIVE&sort=NAME&tab=papers");
  expect(container.querySelectorAll(".project-switcher-list a")).toHaveLength(0);
  const clearSearch = container.querySelector<HTMLButtonElement>(".project-switcher-no-matches button")!;
  expect(clearSearch.textContent).toBe("Clear search");
  await act(async () => clearSearch.click());
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared?tab=papers");
  expect([...container.querySelectorAll(".project-switcher-copy strong")].map(item => item.textContent)).toEqual([archived.title, shared.title, owned.title]);
  expect(container.querySelector("h1")?.textContent).toBe("Project shared");
});

it("waits for invalidated project data before auto-opening, including after leaving or deleting a project", async () => {
  mocks.projects.mockReturnValue({ data: [owned, shared], isLoading: false, isFetching: true, isError: false });
  await render();
  expect(container.querySelector("output")?.textContent).toBe("/projects");
  mocks.projects.mockReturnValue({ data: [owned], isLoading: false, isFetching: false, isError: false });
  await render();
  expect(container.querySelector("output")?.textContent).toBe("/projects/owned");
});

it("keeps the project picker closed during the first directory load and automatic project selection", async () => {
  mocks.projects.mockReturnValue({ data: undefined, isLoading: true, isFetching: true, isError: false });
  await render();
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
  mocks.projects.mockReturnValue({ data: [owned, shared], isLoading: false, isFetching: true, isError: false });
  await render();
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
  mocks.projects.mockReturnValue({ data: [owned, shared], isLoading: false, isFetching: false, isError: false });
  await render();
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared");
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
});

it("opens the project picker after loading only when the directory needs an explicit choice", async () => {
  await render("/projects?q=missing");
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(true);
  expect(container.querySelector("output")?.textContent).toBe("/projects?q=missing");
});

it("shows an empty workspace without inventing a selected project", async () => {
  mocks.projects.mockReturnValue({ data: [], isLoading: false, isFetching: false, isError: false });
  await render();
  expect(container.querySelector("h1")?.textContent).toBe("Your research workspace");
  expect(container.querySelector("output")?.textContent).toBe("/projects");
  expect(container.textContent).toContain("Create your first project");
});

it("escapes project IDs and strips creation and record-specific parameters from switch links", () => {
  expect(projectWorkspaceHref("a/b?c", new URLSearchParams("create=1&tab=papers&submission=other&screening=EXCLUDED&q=hello&scope=SHARED&status=ARCHIVED&sort=NAME"))).toBe("/projects/a%2Fb%3Fc?q=hello&tab=papers");
});

it("uses fresh project detail for the selected sidebar title and counts while the directory refreshes", async () => {
  mocks.project.mockReturnValue({ data: { ...shared, title: "Updated team study", paperCount: 4, memberCount: 3 }, isLoading: false });
  await render("/projects/shared?tab=papers");
  expect(container.querySelector(".coord-project-picker summary")?.textContent).toContain("Updated team study");
  expect(container.querySelector("#project-tab-papers small")?.textContent).toBe("4");
  expect(container.querySelector("#project-tab-members small")?.textContent).toBe("3");
});

it("keeps project navigation functional when collapsed and restores the project switcher on expansion", async () => {
  await render("/projects/shared?tab=submissions");
  await act(async () => container.querySelector<HTMLButtonElement>(".sidebar-collapse-button")!.click());
  expect(container.querySelector('.app-single-sidebar')?.getAttribute('data-collapsed')).toBe('true');
  expect(container.querySelectorAll('.coord-nav-tabs [role="tab"]')).toHaveLength(12);
  expect(container.querySelector("#project-tab-outcomes")?.getAttribute("aria-label")).toBe("Outputs & publications");
  const papers = container.querySelector<HTMLButtonElement>('#project-tab-papers')!;
  expect(papers.getAttribute('aria-label')).toBe('Literature');
  expect(papers.querySelector('svg')).not.toBeNull();
  await act(async () => papers.click());
  expect(container.querySelector('output')?.textContent).toBe('/projects/shared?tab=papers');
  await act(async () => papers.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true})));
  expect(document.activeElement?.id).toBe('project-tab-gaps');
  expect(container.querySelector('output')?.textContent).toBe('/projects/shared?tab=gaps');
  expect(container.querySelector('.coord-project-picker summary')?.getAttribute('aria-label')).toBe('Switch project');
  await act(async () => container.querySelector<HTMLButtonElement>('.sidebar-collapse-button')!.click());
  expect(container.querySelector('.app-single-sidebar')?.getAttribute('data-collapsed')).toBe('false');
  expect(container.querySelector('.coord-project-picker')).not.toBeNull();
});

it("does not offer private sections when a fresh detail is a public summary despite an old library row", async () => {
  mocks.project.mockReturnValue({ data: { ...shared, accessRole: undefined, isPublicSummary: true }, isLoading: false });
  await render("/projects/shared");
  expect(container.querySelector(".coord-workspace-nav")).toBeNull();
});

it.each([403, 404])("hides cached private navigation after the detail reports unavailable (%s)", async status => {
  mocks.project.mockReturnValue({ data: shared, isLoading: false, error: { response: { status } } });
  await render("/projects/shared");
  expect(container.querySelector(".coord-workspace-nav")).toBeNull();
  expect(container.querySelector(".coord-project-picker summary")?.textContent).not.toContain(shared.title);
});

it("opens invitation notifications without redirecting into a different existing project or accepting automatically", async () => {
  mocks.invitations.mockReturnValue({ data: [{ id: "invitation", projectId: "new-team", projectTitle: "Invited team", invitedEmail: "member@example.test", status: "PENDING", role: "MEMBER", expiresAt: "2099-01-01", createdAt: "2026-10-31" }], isLoading: false });
  await render("/projects?view=invitations");
  expect(container.querySelector("output")?.textContent).toBe("/projects?view=invitations");
  expect(container.querySelector(".project-browser-panel")?.textContent).toContain("member@example.test");
  expect(container.querySelectorAll(".project-directory-invitations")).toHaveLength(1);
  expect(container.querySelector<HTMLDetailsElement>(".coord-project-picker")?.open).toBe(false);
  expect(mocks.respond).not.toHaveBeenCalled();
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Accept and open")!.click());
  expect(mocks.respond).toHaveBeenCalledWith({ projectId: "new-team", invitationId: "invitation", decision: "accept" });
  expect(container.querySelector("output")?.textContent).toBe("/projects/new-team");
});

it("keeps the invitation inbox open when no pending invitations remain", async () => {
  await render("/projects?view=invitations");
  expect(container.querySelector(".project-browser-panel")?.textContent).toContain("No pending project invitations for this account.");
  expect(container.querySelector("output")?.textContent).toBe("/projects?view=invitations");
});

it("redirects straight into the project when an invitation notification was already accepted by an active member", async () => {
  mocks.invitationStatus.mockReturnValue({
    data: { projectId: "shared", projectTitle: "Team study", status: "ACCEPTED", isActiveMember: true },
    isLoading: false,
  });
  await render("/projects?view=invitations&projectId=shared");
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared");
});

it("shows the exact status when an invitation notification was declined instead of an empty inbox message", async () => {
  mocks.invitationStatus.mockReturnValue({
    data: { projectId: "declined-project", projectTitle: "Declined study", status: "DECLINED", isActiveMember: false },
    isLoading: false,
  });
  await render("/projects?view=invitations&projectId=declined-project");
  expect(container.querySelector("output")?.textContent).toBe("/projects?view=invitations&projectId=declined-project");
  expect(container.querySelector(".project-browser-panel")?.textContent).toContain("You declined this invitation");
  expect(container.querySelector(".project-browser-panel")?.textContent).not.toContain("No pending project invitations for this account.");
});

it("shows invitation loading and failure independently of cached projects", async () => {
  mocks.invitations.mockReturnValue({ data: undefined, isLoading: true });
  await render("/projects?view=invitations");
  expect(container.querySelector(".project-browser-panel [role=status]")?.textContent).toBe("Loading...");
  const retry = vi.fn();
  mocks.invitations.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch: retry });
  await render("/projects?view=invitations");
  expect(container.querySelector(".project-browser-panel [role=alert]")?.textContent).toContain("Could not load project invitations.");
  await act(async () => container.querySelector<HTMLButtonElement>(".project-browser-panel button")!.click());
  expect(retry).toHaveBeenCalledOnce();
});

it("remembers the last visited project and section tab when exiting and returning to /projects", async () => {
  await render("/projects/owned?tab=manuscripts");
  expect(readLastVisitedProject("me")).toEqual({ projectId: "owned", tab: "manuscripts" });

  await act(async () => root.unmount());
  root = createRoot(container);
  await render("/projects");
  expect(container.querySelector("output")?.textContent).toBe("/projects/owned?tab=manuscripts");
});

it("does not save a public summary or unavailable project as the returning workspace, and falls back when the saved project disappears", async () => {
  mocks.project.mockReturnValue({ data: { ...shared, accessRole: undefined, isPublicSummary: true }, isLoading: false });
  await render("/projects/shared?tab=manuscripts");
  expect(readLastVisitedProject("me")).toBeNull();

  await act(async () => root.unmount());
  root = createRoot(container);
  mocks.project.mockReturnValue({ data: undefined, isLoading: false });
  await render("/projects/owned");
  expect(readLastVisitedProject("me")).toEqual({ projectId: "owned" });

  await act(async () => root.unmount());
  root = createRoot(container);
  mocks.projects.mockReturnValue({ data: [shared], isLoading: false, isFetching: false, isError: false });
  await render("/projects");
  expect(container.querySelector("output")?.textContent).toBe("/projects/shared");
});

it("stores and consumes post-logout project paths per authenticated user only", () => {
  storePostLogoutProjectPath("me", "/projects/6ab33f1537802fe30d38753b?tab=manuscripts");
  storePostLogoutProjectPath("me-ignored", "/home");

  expect(consumePostLogoutProjectPath("other-user")).toBeUndefined();
  expect(consumePostLogoutProjectPath("me-ignored")).toBeUndefined();
  expect(consumePostLogoutProjectPath("me")).toBe("/projects/6ab33f1537802fe30d38753b?tab=manuscripts");
  expect(consumePostLogoutProjectPath("me")).toBeUndefined();
});

it("redirects lecturers with effective mentor access straight to Mentor Workspace without rendering the student project shell", async () => {
  mocks.user = { id: "mentor-1", systemRole: "USER", emailVerifiedAt: "2026-01-01", academicRole: "LECTURER" };
  mocks.project.mockReturnValue({ data: undefined, isLoading: false, error: { response: { status: 403 } } });
  mocks.mentorEntry.mockReturnValue({
    data: {
      projectId: "mentored",
      title: "Mentored Study",
      viewerId: "mentor-1",
      policies: [{ mentorId: "mentor-1", policy: { id: "pol-1", effective: true, permissions: ["MENTOR_CHAT"] } }],
    },
    isLoading: false,
    error: null,
  });

  await render("/projects/mentored?tab=submissions");
  expect(container.querySelector(".project-browser")).toBeNull();
  expect(container.textContent).not.toContain("Cố vấn dự án");
  expect(container.querySelector("output")?.textContent).toBe("/mentor-workspace?tab=submissions&view=project&projectId=mentored");
  expect(readLastVisitedProject("mentor-1")).toBeNull();
});
