// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { IProject, ResearchGapItem } from "@trend/shared-types";
import { DialogTitle, DialogDescription } from "@/components/ui/dialog";
const mocks = vi.hoisted(() => ({ importGap: vi.fn(), navigate: vi.fn(), actor: "owner", projects: [] as unknown[], created: vi.fn() }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi" }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: mocks.actor } }) }));
vi.mock("@/features/projects/hooks/use-projects", () => ({ useProjects: () => ({ data: mocks.projects, isLoading: false, isError: false }) }));
vi.mock("@/features/projects/api/project-research.api", () => ({ researchApi: { importGap: mocks.importGap } }));
vi.mock("@/features/projects/components/create-project-form", () => ({ CreateProjectForm: ({ initialIdea, onCreated }: { initialIdea: { title: string }; onCreated: (project: IProject) => void }) => <div><DialogTitle>Tạo dự án</DialogTitle><DialogDescription>{initialIdea.title}</DialogDescription><button onClick={() => { mocks.created(); onCreated({ _id: "created", title: "New project", ownerId: mocks.actor, status: "PLANNING", accessRole: "OWNER" } as IProject); }}>Tạo dự án</button></div> }));
import { GapProjectDialog } from "../components/gap-project-dialog";

const gap = { id: "global-gap", title: "A scoped opportunity", description: "Uncertain direction", rationale: "One study is insufficient", version: 4 } as ResearchGapItem;
let host: HTMLDivElement, root: Root, client: QueryClient;
beforeEach(() => {
  vi.resetAllMocks(); mocks.actor = "owner"; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.projects = [{ _id: "project", title: "My project", ownerId: "owner", status: "PLANNING" }];
  mocks.importGap.mockResolvedValue({ projectId: "project", gapId: "candidate", alreadyImported: false });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });
const button = (label: string) => [...document.querySelectorAll('button')].find(item => item.textContent === label)!;
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); }); }
async function mount(mode: "select" | "create" = "select") { await act(async () => root.render(<QueryClientProvider client={client}><GapProjectDialog gap={gap} initialMode={mode} onClose={() => {}} /></QueryClientProvider>)); await settle(); }
async function click(label: string) { await act(async () => button(label).click()); await settle(); }

it("requires an explicit project choice and imports only identity and source version", async () => {
  await mount(); expect(mocks.importGap).not.toHaveBeenCalled(); expect(button("Thêm ứng viên").disabled).toBe(true);
  const select = document.querySelector('select')!;
  await act(async () => { select.value = "project"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Thêm ứng viên");
  expect(mocks.importGap).toHaveBeenCalledWith("project", { sourceGapId: "global-gap", expectedSourceVersion: 4 });
  expect(mocks.navigate).toHaveBeenCalledWith("/projects/project?tab=gaps&gap=candidate");
  expect(document.body.textContent).toContain("dưới dạng ứng viên");
  expect(document.body.textContent).toContain("sàng lọc bài");
});
it("supports discovery without a project and hides archived or unauthorized destinations", async () => {
  mocks.projects = [{ _id: "archived", title: "Archived", ownerId: "owner", status: "ARCHIVED" }, { _id: "public", title: "Public", ownerId: "other", status: "PLANNING", isPublicSummary: true }];
  await mount(); expect(document.querySelector('select')).toBeNull(); expect(document.body.textContent).toContain("Bạn chưa có dự án");
  await click("Tạo dự án từ ý tưởng"); expect(document.body.textContent).toContain(gap.title); expect(mocks.importGap).not.toHaveBeenCalled();
});
it("retains a created project when import fails, so retry never creates a second project", async () => {
  mocks.importGap.mockRejectedValueOnce({ response: { status: 409 } });
  await mount("create"); await click("Tạo dự án");
  expect(mocks.created).toHaveBeenCalledTimes(1); expect(mocks.importGap).toHaveBeenCalledWith("created", expect.any(Object));
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(document.querySelector('select')?.value).toBe("created");
  await click("Thêm ứng viên");
  expect(mocks.created).toHaveBeenCalledTimes(1); expect(mocks.importGap).toHaveBeenCalledTimes(2);
});
it("navigates duplicate imports to the same existing candidate", async () => {
  mocks.importGap.mockResolvedValue({ projectId: "created", gapId: "existing", alreadyImported: true, status: "dismissed" });
  await mount("create"); await click("Tạo dự án");
  expect(mocks.navigate).toHaveBeenCalledWith("/projects/created?tab=gaps&gap=existing&gapStatus=dismissed");
});
it("clears the selected destination when the account changes", async () => {
  await mount(); const select = document.querySelector('select')!;
  await act(async () => { select.value = "project"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  mocks.actor = "another-owner"; await mount();
  expect(button("Thêm ứng viên").disabled).toBe(true); expect(mocks.importGap).not.toHaveBeenCalled();
});
