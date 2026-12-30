// @vitest-environment jsdom
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { IProject } from "@trend/shared-types";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProjectTeamSettings } from "../components/project-team-settings";

const mocks = vi.hoisted(() => ({ update: vi.fn(), setParticipation: vi.fn(), retry: vi.fn(), catalog: vi.fn() }));
vi.mock("@/services/api-client", () => ({ api: { get: (...args: unknown[]) => mocks.catalog(...args) } }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "en", t: (key: string) => key }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: "owner" } }) }));
vi.mock("@/features/auth/api/auth.api", () => ({ authApi: { academicOnboardingOptions: async () => ({ researchAreas: ["Education", "Computer Science", "Biology", "Medicine"] }) } }));
vi.mock("../hooks/use-projects", () => ({
  useProjectTeam: () => ({ isLoading: false, isError: true, refetch: mocks.retry }),
  useUpdateProject: () => ({ mutateAsync: mocks.update, isPending: false }),
  useSetPublicParticipation: () => ({ mutateAsync: mocks.setParticipation, isPending: false }),
  useArchiveProject: () => ({ isPending: false }), useRestoreProject: () => ({ isPending: false }),
  useDeleteProject: () => ({ isPending: false }), useLeaveProject: () => ({ isPending: false }),
}));
vi.mock("../components/project-mentor-summary", () => ({ ProjectMentorSummary: () => null }));
vi.mock("../components/project-members-tab", () => ({ ProjectMembersTab: () => <p>Current project members</p> }));
vi.mock("../components/project-member-invite", () => ({ ProjectMemberInvite: () => <button>Invite member</button> }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const project: IProject = { _id: "project", title: "Research idea", description: "Existing objective", visibility: "PRIVATE", status: "PLANNING", ownerId: "owner", accessRole: "OWNER", version: 3, memberCount: 1, paperCount: 0, members: [], papers: [], updatedAt: "2026-10-14T10:00:00Z", createdAt: "2026-10-14T10:00:00Z" };
let root: Root, container: HTMLDivElement, client: QueryClient;
async function render(value = project, path = "/projects/project?tab=members&team=settings") {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><ProjectTeamSettings project={value} /><ConfirmationDialog /></MemoryRouter></QueryClientProvider>));
}
async function openSection(label: string) {
  const navBtn = [...container.querySelectorAll<HTMLButtonElement>('nav[aria-label="Project settings sections"] button')].find(b => b.textContent?.includes(label))!;
  await act(async () => navBtn.click());
}
async function fill(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
const submit = async (selector = "form") => act(async () => container.querySelector(selector)!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.resetAllMocks();
  mocks.update.mockImplementation(async patch => ({ ...project, ...patch, version: 4 }));
  mocks.catalog.mockResolvedValue({ data: { data: [] } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});

it("keeps only explicit taxonomy selections when editing a classification with resolved parents", async () => {
  const topic = "00000000-0000-4000-8000-000000000001", parent = "00000000-0000-4000-8000-000000000002", extra = "00000000-0000-4000-8000-000000000003";
  mocks.catalog.mockResolvedValue({ data: { data: [{ id: extra, name: "Another field", context: "Domain", source: "OPENALEX" }] } });
  const classification = { nodeIds: [topic], keywordIds: [], skillIds: [], vocabularyVersion: "test", nodes: [{ id: topic, name: "Topic", level: "topic", parentId: parent }, { id: parent, name: "Parent", level: "field", parentId: null }], keywords: [] } as unknown as NonNullable<IProject["researchClassification"]>;
  await render({ ...project, researchClassification: classification });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const option = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Another field"))!;
  await act(async () => option.click()); await submit();
  expect(mocks.update).toHaveBeenCalledWith({ expectedVersion: 3, researchClassification: { nodeIds: [topic, extra], keywordIds: [], skillIds: [] } });
});

it("requires a primary area when removing the last selection without clearing saved data", async () => {
  await render({ ...project, researchAreas: ["Computer Science"] });
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Remove Computer Science"]')!.click());
  await submit(); expect(mocks.update).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Select one primary research area");
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); container.remove(); vi.unstubAllGlobals(); });

it("scopes saves across 5 settings sections, keeps classification collapsed, and removes unrelated mentor discovery links", async () => {
  await render();
  expect(container.querySelector("#project-public-summary")).toBeNull();
  expect(container.querySelector("[role=listbox]")).toBeNull();
  expect(container.querySelector<HTMLDetailsElement>("details")?.open).toBe(false);
  expect(container.textContent).not.toContain("Let verified lecturers discover this project");
  expect(container.querySelector('a[href="/projects/project?tab=support"]')).toBeNull();
  expect(container.querySelector('a[href="/projects/project?tab=plan"]')).not.toBeNull();
  expect([...container.querySelectorAll<HTMLButtonElement>('button[type=submit]')].every(button => button.disabled)).toBe(true);
  await fill("#project-settings-title", "Renamed project"); await submit();
  expect(mocks.update).toHaveBeenCalledWith({ title: "Renamed project", expectedVersion: 3 });
});
it("edits project keywords separately from research areas and supports Discard changes", async () => {
  await render({ ...project, researchAreas: ["Software Engineering"], keywords: ["LLM"] });
  const kwInput = container.querySelector<HTMLInputElement>("#project-settings-keywords")!;
  await fill("#project-settings-keywords", "Literature Review");
  await act(async () => kwInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  expect(container.textContent).toContain("Literature Review");
  const discard = [...container.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "Discard changes")!;
  expect(discard).toBeDefined();
  await act(async () => discard.click());
  expect(container.textContent).not.toContain("Literature Review");

  await fill("#project-settings-keywords", "Systematic Review");
  await act(async () => kwInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  await submit();
  expect(mocks.update).toHaveBeenCalledWith({ keywords: ["LLM", "Systematic Review"], expectedVersion: 3 });
});
it("retains dirty edits and their original version when refetched project data changes", async () => {
  await render(); await fill("#project-settings-title", "My draft");
  await render({ ...project, title: "Changed remotely", version: 4 });
  expect(container.querySelector<HTMLInputElement>("#project-settings-title")!.value).toBe("My draft");
  expect(container.textContent).toContain("A newer version is available");
  await submit(); expect(mocks.update).toHaveBeenCalledWith({ title: "My draft", expectedVersion: 3 });
});
it("preserves legacy privacy and objectives when only a title changes", async () => {
  await render({ ...project, visibility: "INVITE_ONLY", description: "Existing objective ".repeat(280), researchField: "Legacy area ".repeat(12) });
  await fill("#project-settings-title", "New title"); await submit();
  expect(mocks.update).toHaveBeenCalledWith({ title: "New title", expectedVersion: 3 });
});
it("requires an explicit confirmation and a scoped privacy update to publish", async () => {
  await render({ ...project, publicSummary: "Safe introduction" }, "/projects/project?tab=members&team=settings&section=privacy");
  await act(async () => container.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!.click());
  expect(container.querySelector<HTMLTextAreaElement>("#project-public-summary")?.value).toBe("Safe introduction");
  await submit('form[aria-labelledby="project-privacy-heading"]');
  expect(mocks.update).not.toHaveBeenCalled();
  expect(document.querySelector('[role=dialog]')?.textContent).toContain("Publish project introduction?");
  const confirm = [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === "Confirm publication")!;
  await act(async () => confirm.click());
  expect(mocks.update).toHaveBeenCalledWith({ visibility: "PUBLIC", expectedVersion: 3 });
  expect(mocks.setParticipation).toHaveBeenCalledWith({ id: "project", allowed: true });
});
it("keeps the saved summary when privacy switches back to private", async () => {
  await render({ ...project, visibility: "PUBLIC_SUMMARY", publicSummary: "Saved introduction" }, "/projects/project?tab=members&team=settings&section=privacy");
  await act(async () => container.querySelectorAll<HTMLInputElement>('input[type=radio]')[0]!.click());
  expect(container.querySelector("#project-public-summary")).toBeNull();
  await submit('form[aria-labelledby="project-privacy-heading"]');
  expect(mocks.update).toHaveBeenCalledWith({ visibility: "PRIVATE", expectedVersion: 3 });
});

it("keeps optional controls off the page and saves edits from their focused editors", async () => {
  mocks.catalog.mockImplementation(async (url: string) => ({ data: { data: url.endsWith("/research-outputs") ? [
    { id: "output", title: "Research dataset", accessLevel: "EXTERNAL_PUBLIC", currentVersion: { versionId: "version-1", versionLabel: "v1", externalUrl: "https://example.org/data" } },
    { id: "private", title: "Private notes", accessLevel: "PROJECT_PRIVATE", currentVersion: { versionId: "version-2", versionLabel: "v1", externalUrl: "https://example.org/data?session=abc" } },
    { id: "restricted", title: "Metadata only", accessLevel: "RESTRICTED_METADATA_ONLY", currentVersion: { versionId: "version-3", versionLabel: "v1", externalUrl: "https://example.org/limited" } },
  ] : [] } }));
  await render({ ...project, visibility: "PUBLIC", publicSummary: "Saved introduction" }, "/projects/project?tab=members&team=settings&section=privacy");
  const form = container.querySelector('form[aria-labelledby="project-privacy-heading"]')!;
  const click = async (root: ParentNode, label: string) => {
    const button = [...root.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.includes(label));
    if (!button) throw new Error("Missing button " + label);
    await act(async () => button.click());
  };

  expect(form.querySelectorAll("textarea")).toHaveLength(1);
  expect(form.querySelector("textarea")?.id).toBe("project-public-summary");
  expect(mocks.catalog).not.toHaveBeenCalled();

  await click(form, "Public research details");
  const research = document.querySelector('[role="dialog"]')!;
  const textareas = research.querySelectorAll("textarea");
  expect(textareas).toHaveLength(4);
  const keywords = textareas[3]!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(keywords, "Literature review");
    keywords.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click(research, "projectPublic.done");
  expect(mocks.update).not.toHaveBeenCalled();

  await click(form, "projectPublic.sharingTitle");
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const sharing = document.querySelector('[role="dialog"]')!;
  expect(sharing.textContent).toContain("Research dataset");
  expect(sharing.textContent).toContain("Private notes");
  expect(sharing.textContent).not.toContain("projectPublic.itemOptions");
  expect(mocks.catalog.mock.calls.some(([url]) => url.endsWith("/publication-attempts"))).toBe(false);
  await act(async () => sharing.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  expect(sharing.querySelector('input[type="date"]')).toBeNull();
  expect(sharing.querySelector("textarea")).toBeNull();
  const [primary, link, privateItem, restricted] = sharing.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  if (!primary || !link || !privateItem || !restricted) throw new Error("Expected three outputs and one optional public link");
  expect(primary.checked).toBe(true);
  expect(link.checked).toBe(false);
  await act(async () => link.click());
  expect(link.checked).toBe(true);
  await act(async () => link.click());
  for (const item of [privateItem, restricted]) {
    await act(async () => item.click());
    expect(item.closest("li")?.querySelectorAll("input[type=checkbox]")).toHaveLength(1);
    await act(async () => item.click());
  }
  await click(sharing, "projectPublic.done");
  await submit('form[aria-labelledby="project-privacy-heading"]');
  expect(mocks.update).toHaveBeenCalledWith({
    expectedVersion: 3,
    publicSettings: expect.objectContaining({
      keywords: ["Literature review"],
      outputs: [{ id: "output", versionId: "version-1", exposure: "METADATA", description: "" }],
    }),
  });
});

it("does not copy the short description automatically, omits Use short description, and omits the internal README", async () => {
  await render({ ...project, description: "LumiGap short overview", publicSummary: undefined, publicReadme: "# LumiGap\n\nFull README content" }, "/projects/project?tab=members&team=settings&section=privacy");
  await act(async () => container.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!.click());
  const summary = container.querySelector<HTMLTextAreaElement>("#project-public-summary")!;
  expect(summary.value).toBe("");
  expect(container.textContent).not.toContain("README.md");
  expect(container.textContent).not.toContain("Use short description");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(summary, "LumiGap public summary");
    summary.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await submit('form[aria-labelledby="project-privacy-heading"]');
  const confirm = [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === "Confirm publication")!;
  await act(async () => confirm.click());
  expect(mocks.update).toHaveBeenCalledWith({ visibility: "PUBLIC", publicSummary: "LumiGap public summary", expectedVersion: 3 });
});
it("supports keyboard selection, custom areas, the three-item limit and Escape", async () => {
  await render(); const combo = container.querySelector<HTMLInputElement>('[role=combobox]')!;
  await act(async () => combo.focus());
  await act(async () => combo.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await act(async () => combo.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(container.querySelector('button[aria-label="Remove Computer Science"]')).not.toBeNull();
  expect(container.textContent).toContain("Primary");
  await fill('[role=combobox]', "Custom area");
  await act(async () => combo.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await fill('[role=combobox]', "Biology");
  await act(async () => combo.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(container.textContent).toContain("3/3");
  expect([...container.querySelectorAll<HTMLButtonElement>('[role=option]')].every(option => option.disabled)).toBe(true);
  await act(async () => combo.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(combo.getAttribute("aria-expanded")).toBe("false");
  await submit(); expect(mocks.update).toHaveBeenCalledWith({ researchAreas: ["Computer Science", "Custom area", "Biology"], expectedVersion: 3 });
});
it("protects dirty drafts when switching tabs or settings sections", async () => {
  await render(); await fill("#project-settings-title", "Unsaved title");
  await openSection("Privacy");
  expect(container.querySelector<HTMLInputElement>("#project-settings-title")?.value).toBe("Unsaved title");
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Leave without saving?");
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Keep editing")!.click());
  expect(container.querySelector<HTMLInputElement>("#project-settings-title")?.value).toBe("Unsaved title");

  await act(async () => container.querySelector<HTMLButtonElement>("#project-people-tab")!.click());
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Leave without saving?");
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Keep editing")!.click());
  expect(container.querySelector<HTMLInputElement>("#project-settings-title")?.value).toBe("Unsaved title");
});

it.each(["Mô tả ngắn ý tưởng của bạn. Chưa cần xác định khoảng trống hoặc phương pháp nghiên cứu.", "Briefly describe your idea. You do not need to identify a research gap or methodology yet."])("rejects changed descriptions containing only form instructions: %s", async description => {
  await render();
  const input = container.querySelector<HTMLTextAreaElement>("#project-settings-description")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, description); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await submit(); expect(mocks.update).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Enter your initial research idea.");
});
