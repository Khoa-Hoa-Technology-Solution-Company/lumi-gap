// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResearchNeedsAnalysisResult, ResearchSupportNeed } from "@trend/shared-types";
const mocks = vi.hoisted(() => ({ get: vi.fn(), analyze: vi.fn(), save: vi.fn(), saved: vi.fn(), actor: "owner" }));
vi.mock("../api/academic-support.api", () => ({ academicSupportApi: { researchNeeds: mocks.get, analyzeResearchNeeds: mocks.analyze, saveResearchNeeds: mocks.save } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: mocks.actor } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ language: "vi", t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
import { ResearchNeedsPanel } from "../components/research-needs-panel";

function need(id: string, status: ResearchSupportNeed["status"] = "SUGGESTED"): ResearchSupportNeed {
  return { id, title: id === "method" ? "Chọn cách trả lời câu hỏi về nước biển" : "Chọn đối chứng để kiểm tra kết quả", description: id === "method" ? "Lập quy trình lấy bằng chứng và ghi lý do chọn cho đề tài nước biển." : "Chuẩn bị bảng đối chứng và cách đo kết quả trước khi đánh giá.", category: id === "method" ? "RESEARCH_METHOD" : "EVALUATION", priority: "IMPORTANT", taxonomyNodeIds: [], relatedTerms: [id === "method" ? "Study Design" : "Experimental Design"], supportType: id === "method" ? "RESEARCH_METHODOLOGY" : "EXPERIMENT_DESIGN", rationale: "Dự án quan tâm chất lượng nước biển.", source: "AI_SUGGESTED", status };
}
function result(needs: ResearchSupportNeed[] = [need("method"), need("evaluation")]): ResearchNeedsAnalysisResult {
  return { projectId: "project", projectVersion: 7, analysisVersion: "mentor-needs-v1.1", mode: "AI_ASSISTED", aiPolicyAllowed: true, analyzedAt: "2026-11-29T00:00:00Z", selectedChallenges: ["METHODOLOGY_CHOICE"], needs, contextSummary: { hasTitle: true, hasDescription: true, hasClassification: true, hasKeywords: false, hasResearchPlan: true, hasMethodology: false, hasDeclaredMentoringNeeds: false, stage: "DISCOVERY", completeness: "SUFFICIENT" }, missingContextHints: [] };
}
let root: Root, host: HTMLDivElement, client: QueryClient;
const buttons = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].filter(button => button.textContent?.trim() === text);
const row = (id: string) => document.querySelector<HTMLElement>(`[data-research-need="${id}"]`)!;
async function tick() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); }); }
async function mount(canManage = true, projectId = "project") { await act(async () => root.render(<QueryClientProvider client={client}><ResearchNeedsPanel projectId={projectId} canManage={canManage} isSeeking={false} discoveryMode="CLOSED" onNeedsSaved={mocks.saved} /></QueryClientProvider>)); await tick(); }
async function open() { await act(async () => buttons("Xác nhận nhu cầu")[0]!.click()); await tick(); }
async function click(button: HTMLButtonElement) { await act(async () => button.click()); await tick(); }
async function fill(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => { Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
beforeEach(() => {
  vi.resetAllMocks(); mocks.actor = "owner"; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.get.mockResolvedValue(result()); mocks.analyze.mockResolvedValue(result());
  mocks.save.mockImplementation(async (_project, input) => { const value = { projectId: "project", version: 8, needs: input.needs, selectedChallenges: input.selectedChallenges, updatedAt: "2026-11-29T00:01:00Z" }; mocks.get.mockResolvedValue({ ...result(input.needs), projectVersion: 8, selectedChallenges: input.selectedChallenges }); return value; });
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); client.clear(); host.remove(); vi.unstubAllGlobals(); });

it("shows shared AI status once, prominent support tasks and no automatic AI requests", async () => {
  await mount();
  expect((host.textContent?.match(/Gợi ý từ AI \(chưa xác nhận\)/g) ?? [])).toHaveLength(1);
  expect(host.textContent).toContain("Lập quy trình lấy bằng chứng");
  expect(mocks.analyze).not.toHaveBeenCalled();
  await open();
  const dialog = document.querySelector('[role="dialog"]')!;
  expect((dialog.textContent?.match(/Gợi ý từ AI \(chưa xác nhận\)/g) ?? [])).toHaveLength(1);
  expect(dialog.querySelector('details')).toBeNull();
  expect(dialog.textContent).toContain("Đã dùng tên đề tài, mô tả vấn đề, lĩnh vực, kế hoạch nghiên cứu");
});
it("groups difficulties into eight stages and includes unsure students", async () => {
  await mount(); await open();
  expect(document.querySelectorAll('.research-needs-stage-grid legend')).toHaveLength(8);
  expect(document.querySelector('.research-needs-unsure')?.textContent).toContain("Nhóm chưa biết mình cần hỗ trợ gì");
  expect(document.querySelectorAll('.research-needs-stage-grid input[type="checkbox"]')).toHaveLength(11);
});
it("combines approval and sharing, preserving private decisions and clearing sharing after edits", async () => {
  mocks.get.mockResolvedValue(result([{ ...need("method"), status: "CONFIRMED", sharedWithMentors: false }, need("evaluation")]));
  await mount(); await click(buttons("Chỉnh sửa nhu cầu")[0]!);
  const action = (id: string, label: string) => click([...row(id).querySelectorAll("button")].find(button => button.textContent === label)!);
  expect(row("method").textContent).toContain("Chỉ nhóm xem");
  expect(row("method").querySelector('input[type="checkbox"]')).toBeNull();
  await action("evaluation", "Xác nhận và chia sẻ");
  expect(row("evaluation").textContent).toContain("Có trong hồ sơ tìm cố vấn");
  await action("evaluation", "Giữ riêng");
  expect(row("evaluation").textContent).toContain("Chỉ nhóm xem");
  await action("evaluation", "Chia sẻ với giảng viên");
  await action("method", "Chia sẻ với giảng viên");
  await action("method", "Sửa");
  await fill(row("method").querySelector("textarea")!, "Nhóm mới cập nhật mô tả và cần xem lại.");
  expect(row("method").textContent).toContain("Xác nhận và chia sẻ");
  await click(buttons("Lưu nhu cầu & cập nhật đề xuất")[0]!);
  expect(mocks.save).toHaveBeenCalledWith("project", expect.objectContaining({ needs: [
    expect.objectContaining({ id: "method", status: "SUGGESTED", sharedWithMentors: false }),
    expect.objectContaining({ id: "evaluation", status: "CONFIRMED", sharedWithMentors: true }),
  ] }));
});
it("changes priority, edits, confirms and saves a need with its project version", async () => {
  await mount(); await open();
  const priority = row("method").querySelector('select')!;
  await act(async () => { priority.value = "ESSENTIAL"; priority.dispatchEvent(new Event("change", { bubbles: true })); });
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Sửa")!);
  const title = row("method").querySelector<HTMLInputElement>('input')!;
  await fill(title, "Chọn quy trình lấy bằng chứng cho nước biển");
  const description = row("method").querySelector('textarea')!;
  await fill(description, "Xin góp ý sơ đồ lấy mẫu và quyền tiếp cận nguồn, chưa chọn cách phân tích.");
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Xác nhận nội bộ")!);
  expect(document.querySelector('.research-needs-progress')?.textContent).toContain("1 đã xác nhận");
  await click(buttons("Lưu nhu cầu & cập nhật đề xuất")[0]!);
  expect(mocks.save).toHaveBeenCalledWith("project", expect.objectContaining({ expectedVersion: 7, needs: expect.arrayContaining([expect.objectContaining({ title: "Chọn quy trình lấy bằng chứng cho nước biển", priority: "ESSENTIAL", status: "CONFIRMED", sharedWithMentors: false, source: "GROUP_DECLARED" })]) }));
  expect(mocks.saved).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
it("supports ignore and restore without deleting the decision from the saved draft", async () => {
  await mount(); await open();
  await click([...row("evaluation").querySelectorAll('button')].find(button => button.textContent === "Bỏ qua")!);
  expect(document.querySelector('[data-research-need="evaluation"]')).toBeNull();
  expect(document.querySelector('.research-needs-ignored')?.textContent).toContain("Chọn đối chứng");
  await click(buttons("Khôi phục")[0]!);
  expect(row("evaluation")).not.toBeNull();
  await click([...row("evaluation").querySelectorAll('button')].find(button => button.textContent === "Bỏ qua")!);
  await click(buttons("Lưu nhu cầu & cập nhật đề xuất")[0]!);
  expect(mocks.save.mock.calls[0]?.[1].needs.find((item: ResearchSupportNeed) => item.id === "evaluation").status).toBe("DISMISSED");
});
it("preserves unsaved edits, confirmations, priorities and dismissals on reanalysis", async () => {
  await mount(); await open();
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Sửa")!);
  await fill(row("method").querySelector<HTMLInputElement>('input')!, "Nhiệm vụ nhóm đã sửa");
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Xác nhận nội bộ")!);
  await click([...row("evaluation").querySelectorAll('button')].find(button => button.textContent === "Bỏ qua")!);
  mocks.analyze.mockResolvedValue({ ...result([need("method"), need("evaluation"), { ...need("new"), title: "Một nhiệm vụ bổ sung", relatedTerms: ["New Expertise"] }]), selectedChallenges: ["RESULT_EVALUATION"] });
  await click(buttons("Gợi ý từ dữ liệu dự án")[0]!);
  expect(row("method").textContent).toContain("Nhiệm vụ nhóm đã sửa");
  expect(row("method").textContent).toContain("Hủy xác nhận");
  expect(document.querySelector('[data-research-need="evaluation"]')).toBeNull();
  expect(row("new").textContent).toContain("Một nhiệm vụ bổ sung");
  expect(mocks.save).not.toHaveBeenCalled();
});
it("uses explicitly selected difficulties and calls AI only through its request button", async () => {
  await mount(); await open();
  const selected = document.querySelector('.research-needs-stage-grid input:checked') as HTMLInputElement;
  await act(async () => selected.click());
  await act(async () => document.querySelector<HTMLInputElement>('.research-needs-unsure input')!.click());
  await click(buttons("Nhờ AI phân tích")[0]!);
  expect(mocks.analyze).toHaveBeenCalledWith("project", expect.objectContaining({ challenges: ["UNSURE_SUPPORT"], preferAi: true, locale: "vi" }));
});
it("disables analysis and editing while a request is pending", async () => {
  await mount(); await open();
  let finish!: (value: ResearchNeedsAnalysisResult) => void;
  mocks.analyze.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await click(buttons("Nhờ AI phân tích")[0]!);
  expect(buttons("Lưu nhu cầu & cập nhật đề xuất")[0]!.disabled).toBe(true);
  expect(row("method").querySelector('select')?.disabled).toBe(true);
  expect(document.querySelector('.research-needs-difficulty-groups')?.getAttribute('disabled')).not.toBeNull();
  await act(async () => finish(result())); await tick();
});
it("preserves the draft after analysis failure and after a version-conflict save", async () => {
  await mount(); await open();
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Xác nhận nội bộ")!);
  mocks.analyze.mockRejectedValue(new Error("temporary failure"));
  await click(buttons("Gợi ý từ dữ liệu dự án")[0]!);
  expect(row("method").textContent).toContain("Hủy xác nhận");
  mocks.save.mockRejectedValue({ response: { status: 409 } });
  await click(buttons("Lưu nhu cầu & cập nhật đề xuất")[0]!);
  expect(document.body.textContent).toContain("Bản nháp vẫn giữ nguyên");
  expect(row("method").textContent).toContain("Hủy xác nhận");
  expect(mocks.saved).not.toHaveBeenCalled();
});
it("keeps read-only members from analyzing, editing, confirming or saving", async () => {
  await mount(false);
  await click(buttons("Xem nhu cầu")[0]!);
  expect(buttons("Nhờ AI phân tích")).toHaveLength(0);
  expect(buttons("Lưu nhu cầu & cập nhật đề xuất")).toHaveLength(0);
  expect(row("method").querySelector('select')?.disabled).toBe(true);
  expect(row("method").querySelector('button')).toBeNull();
});
it("requires an explicit discard action to close unsaved changes", async () => {
  await mount(); await open();
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Xác nhận nội bộ")!);
  await click(buttons("Close")[0]!);
  expect(document.body.textContent).toContain("Bạn có thay đổi chưa lưu");
  await click(buttons("Tiếp tục chỉnh sửa")[0]!);
  expect(row("method").textContent).toContain("Hủy xác nhận");
  await click(buttons("Close")[0]!); await click(buttons("Bỏ thay đổi")[0]!);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
it("clears drafts when project/account scope changes", async () => {
  await mount(); await open();
  await click([...row("method").querySelectorAll('button')].find(button => button.textContent === "Xác nhận nội bộ")!);
  mocks.actor = "another-owner";
  await mount(true, "another-project");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
});
it("uses responsive stage/edit groups and a keyboard-accessible single scroll region", async () => {
  await mount(); await open();
  expect(document.querySelector('.research-needs-dialog')).not.toBeNull();
  expect(document.querySelector('[role="region"][tabindex="0"]')?.className).toBe("research-needs-dialog-body");
  expect(document.querySelector('.research-needs-stage-grid')).not.toBeNull();
  expect(document.querySelector('.research-needs-dialog-footer')).not.toBeNull();
});
