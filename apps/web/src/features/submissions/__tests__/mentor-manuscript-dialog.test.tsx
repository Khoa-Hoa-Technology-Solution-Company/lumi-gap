// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), snapshot: vi.fn(), compile: vi.fn(), compilations: vi.fn(), pdf: vi.fn(), activeMentors: vi.fn(), mentorFeedbackContext: vi.fn(), sendMentorFeedback: vi.fn(), previewMentorArtifact: vi.fn(), viewSnapshot: vi.fn(), syncTex: vi.fn() }));
vi.mock("@/features/manuscripts/manuscripts.api", () => ({ manuscriptsApi: api }));
vi.mock("../api/submissions.api", () => ({ submissionsApi: api }));
vi.mock("@/features/projects/hooks/use-projects", () => ({ useProject: () => ({ data: { title: "Research project" } }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (value: unknown) => unknown) => select({ user: { id: "author" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/academic-profile/components/private-evidence-pdf-preview", () => ({ default: ({ onValidation }: { onValidation?: (valid: boolean) => void }) => { useEffect(() => onValidation?.(true), [onValidation]); return <p>Actual PDF renderer placeholder for component testing</p>; } }));
import { MentorManuscriptDialog } from "../components/mentor-manuscript-dialog";
let host: HTMLDivElement, root: Root, client: QueryClient;
const result = { submissionId: "submission", revisionId: "revision", revisionNumber: 1, requestId: "request", assignmentId: "assignment", reused: false };
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(element => element.textContent === name)!;
async function render(manuscriptId?: string, prepareSnapshot?: () => Promise<{ id: string; sourceVersion: number }>, onSent = vi.fn(), extra: { submissionId?: string } = {}) {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><MentorManuscriptDialog open projectId="project" manuscriptId={manuscriptId} onOpenChange={vi.fn()} onSent={onSent} prepareSnapshot={prepareSnapshot} {...extra} /></MemoryRouter></QueryClientProvider>));
  await act(async () => { await vi.dynamicImportSettled(); });
  return onSent;
}
async function ready() {
  await vi.waitFor(async () => { await act(async () => undefined); const confirm=document.querySelector<HTMLInputElement>('.mentor-send-confirm input')!; expect(confirm.disabled).toBe(false); if(!confirm.checked)await act(async()=>confirm.click()); });
  await vi.waitFor(async () => { await act(async () => undefined); expect(button("Send for mentor feedback").disabled).toBe(false); }); }
async function upload(file = new File(["%PDF-fixture"], "External study.pdf", { type: "application/pdf" })) {
  await act(async () => document.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]!.click());
  await act(async () => { const input = document.querySelector<HTMLInputElement>('input[type="file"]')!; Object.defineProperty(input, "files", { configurable: true, value: [file] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { await vi.dynamicImportSettled(); }); return file;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.list.mockResolvedValue([{ id: "manuscript", title: "Existing research", documentType: "RESEARCH_PAPER" }]);
  api.detail.mockResolvedValue({ compiler: { available: true, versions: ["2022"] }, compilerSettings: { engine: "xelatex", texLiveVersion: "2022" } });
  api.snapshot.mockResolvedValue({ id: "snapshot", sourceVersion: 3 }); api.compile.mockResolvedValue({ id: "compilation" });
  api.compilations.mockResolvedValue({ latest: { id: "compilation", status: "SUCCESS" }, successful: { id: "compilation", status: "SUCCESS" } });
  api.previewMentorArtifact.mockResolvedValue({ blob: new Blob(["%PDF-scoped"], { type: "application/pdf" }), checksum: "a".repeat(64) });
  api.viewSnapshot.mockResolvedValue({ manifest: { files: [{ kind: "TEXT", path: "main.tex", text: "\\section{Methods}\nProtocol\n\\section{Results}\nFindings" }] } });
  api.pdf.mockResolvedValue(new Blob(["%PDF-test"], { type: "application/pdf" })); api.activeMentors.mockResolvedValue([{ id: "mentor-public", canonicalId: "mentor", fullName: "Accepted lecturer" }]);
  api.mentorFeedbackContext.mockResolvedValue({ submission: null, requests: [] }); api.sendMentorFeedback.mockResolvedValue(result);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host); client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); client.clear(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

it("saves through the editor durability callback, previews and sends the exact snapshot and compilation without upload", async () => {
  const prepare = vi.fn(async () => ({ id: "snapshot", sourceVersion: 3 })); const sent = await render("manuscript", prepare);
  await ready();
  expect(prepare).toHaveBeenCalledOnce(); expect(api.snapshot).not.toHaveBeenCalled();
  expect(api.compile).toHaveBeenCalledWith("project", "manuscript", "snapshot", "xelatex", "2022");
  expect(api.previewMentorArtifact).toHaveBeenCalledWith({ projectId: "project", manuscriptSnapshotId: "snapshot", compilationId: "compilation", reviewScope: { mode: "FULL" } });
  expect(document.querySelector('input[type="text"]')).toBeNull();
  await act(async () => button("Send for mentor feedback").click());
  expect(api.sendMentorFeedback).toHaveBeenCalledWith(expect.objectContaining({ source: "SNAPSHOT", manuscriptSnapshotId: "snapshot", compilationId: "compilation", mentorId: "mentor" }), undefined, expect.anything());
  expect(sent).toHaveBeenCalledWith(result);
});
it("keeps external PDF upload separate and retains the file, message and idempotency key after a failed send", async () => {
  await render(); const file = await upload(); await ready();
  await act(async () => { const field = document.querySelector<HTMLTextAreaElement>('textarea')!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Please check the method."); field.dispatchEvent(new Event("input", { bubbles: true })); });
  api.sendMentorFeedback.mockRejectedValueOnce(new Error("network"));
  await act(async () => button("Send for mentor feedback").click());
  expect(document.body.textContent).toContain("retained"); expect(document.querySelector('textarea')?.value).toBe("Please check the method.");
  const payload = api.sendMentorFeedback.mock.calls[0]![0]; expect(payload).toMatchObject({ source: "PDF", title: "External study", message: "Please check the method." }); expect(payload.manuscriptSnapshotId).toBeUndefined();
  await act(async () => button("Send for mentor feedback").click()); expect(api.sendMentorFeedback).toHaveBeenLastCalledWith(payload, file, expect.anything());
});
it("does not send when mentors are missing or unavailable and explains why submit is disabled", async () => {
  api.activeMentors.mockResolvedValue([]); await render(); await upload();
  expect(button("Send for mentor feedback").disabled).toBe(true);
  expect(document.body.textContent).toContain("No accepted mentor");
  expect(document.body.textContent).toContain("Chưa thể gửi:");
  expect(document.body.textContent).toContain("Chưa chọn giảng viên nhận bản thảo.");
  expect(api.sendMentorFeedback).not.toHaveBeenCalled();
});
it("does not fall back to an older successful PDF when the requested compilation fails", async () => {
  api.compilations.mockResolvedValue({ latest: { id: "compilation", status: "FAILED", diagnostics: "main.tex:1: Invalid source" }, successful: { id: "older-compilation", status: "SUCCESS" } });
  await render("manuscript"); await vi.waitFor(() => expect(document.body.textContent).toContain("did not compile"));
  expect(api.pdf).not.toHaveBeenCalled(); expect(button("Send for mentor feedback").disabled).toBe(true);
});
it("rejects empty and oversized (>50 MB) uploads and warns calmly on >10 MB files without blocking", async () => {
  await render();
  await upload(new File([], "empty.pdf", { type: "application/pdf" }));
  expect(document.body.textContent).toContain("Tệp PDF không có dữ liệu.");
  const largeAllowed = new File([new Uint8Array(11 * 1024 * 1024)], "thesis-11mb.pdf", { type: "application/pdf" });
  await upload(largeAllowed);
  await ready();
  expect(document.body.textContent).toContain("Tài liệu có dung lượng lớn");
  expect(button("Send for mentor feedback").disabled).toBe(false);
  const oversized = new File(["%PDF"], "huge.pdf", { type: "application/pdf" });
  Object.defineProperty(oversized, "size", { value: 50 * 1024 * 1024 + 1 });
  await upload(oversized);
  expect(document.body.textContent).toContain("50 MB");
  expect(button("Send for mentor feedback").disabled).toBe(true);
  expect(api.sendMentorFeedback).not.toHaveBeenCalled();
});
it("collects explicit responses for mandatory items, keeps SUGGESTION optional, and marks required fields clearly", async () => {
  api.mentorFeedbackContext.mockResolvedValue({
    submission: { id: "submission", currentRevisionNumber: 1 },
    requests: [{
      id: "request",
      mentorId: "mentor",
      status: "REVISION_REQUESTED",
      items: [
        { id: "item-req", description: "Clarify the comparison group", priority: "MAJOR" },
        { id: "item-opt", description: "Consider adding an overview figure", priority: "SUGGESTION", optional: true },
      ],
    }],
  });
  await render("manuscript");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Clarify the comparison group"));
  expect(document.body.textContent).toContain("Các trường có dấu");
  expect(document.body.textContent).toContain("Không bắt buộc");
  expect(button("Send for mentor feedback").disabled).toBe(true);
  expect(document.body.textContent).toContain("Chưa thể gửi:");
  await act(async () => {
    const response = document.getElementById("revision-response-item-req") as HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(response, "The comparison group is now described.");
    response.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await ready();
  await act(async () => button("Send for mentor feedback").click());
  expect(api.sendMentorFeedback).toHaveBeenCalledWith(
    expect.objectContaining({
      submissionId: "submission",
      expectedRevisionNumber: 1,
      responses: [{ revisionItemId: "item-req", responseText: "The comparison group is now described." }],
    }),
    undefined,
    expect.anything(),
  );
});

async function selectScope(mode: string) {
  await act(async () => { const select = document.querySelector<HTMLSelectElement>('.mentor-send-review-scope select')!; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, mode); select.dispatchEvent(new Event("change", { bubbles: true })); });
}
async function setField(selector: string, value: string) {
  await act(async () => { const field=document.querySelector<HTMLInputElement>(selector)!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(field,value); field.dispatchEvent(new Event("input",{bubbles:true})); });
}
it("keeps full document visibility separate from selected immutable sections", async () => {
  await render("manuscript"); await ready(); await selectScope("FOCUSED");
  await vi.waitFor(() => expect(document.querySelectorAll('.mentor-send-section-list input')).toHaveLength(2));
  await act(async () => document.querySelector<HTMLInputElement>('.mentor-send-section-list input')!.click());
  await ready(); await act(async () => button("Send for mentor feedback").click());
  expect(api.sendMentorFeedback.mock.calls[0]![0]).toMatchObject({ source: "SNAPSHOT", reviewScope: { mode: "FOCUSED", sections: [{ filePath: "main.tex", title: "Methods", fromLine: 1, toLine: 2 }] } });
  expect(document.body.textContent).toContain("The lecturer receives the full PDF");
});
it("previews only selected pages, requires renewed confirmation and sends their exact artifact checksum", async () => {
  await render("manuscript"); await ready(); await selectScope("EXCERPT");
  await setField('.mentor-send-review-scope input', '2, 4-5');
  expect(button("Send for mentor feedback").disabled).toBe(true);
  expect(document.body.textContent).toContain("Preview the exact PDF for this scope before sending.");
  expect(document.body.textContent).not.toContain("Bản LaTeX chưa được biên dịch thành công.");
  await act(async () => button("Preview selected pages").click()); await ready();
  expect(api.previewMentorArtifact).toHaveBeenLastCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", pages: [2,4,5] } }));
  await act(async () => button("Send for mentor feedback").click());
  expect(api.sendMentorFeedback.mock.calls[0]![0]).toMatchObject({ source: "SNAPSHOT", previewChecksum: "a".repeat(64), reviewScope: { mode: "EXCERPT", pages: [2,4,5] } });
});
it("keeps the compiled source when the compiler is unavailable and rejects edits after preview", async () => {
  api.detail.mockResolvedValue({ compiler: { available: false }, compilerSettings: { engine: "xelatex", texLiveVersion: "2022" } });
  const prepare = vi.fn().mockResolvedValueOnce({ id: "snapshot", sourceVersion: 3 }).mockResolvedValueOnce({ id: "new-snapshot", sourceVersion: 4 });
  await render("manuscript", prepare); await ready();
  expect(api.compile).toHaveBeenCalledTimes(1);
  await act(async () => button("Send for mentor feedback").click());
  expect(api.sendMentorFeedback).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("manuscript changed after preview");
});
it("prefers the linked LumiGap source on resubmission even when the caller omitted its manuscript ID", async () => {
  api.mentorFeedbackContext.mockResolvedValue({ submission: { id: "submission", sourceManuscriptId: "manuscript", currentRevisionNumber: 2, reviewScope: { mode: "FULL" } }, requests: [] });
  await render(undefined, undefined, vi.fn(), { submissionId: "submission" });
  await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('input[type="radio"]')!.checked).toBe(true));
  expect(document.querySelector('input[type="file"]')).toBeNull();
});

it("uses reliable SyncTeX locations only as focus hints and keeps manual fallback", async () => {
  api.syncTex.mockResolvedValueOnce([{ page: 2 }]).mockResolvedValueOnce([]);
  await render("manuscript"); await ready(); await selectScope("FOCUSED");
  await vi.waitFor(() => expect(document.querySelectorAll('.mentor-send-section-list input')).toHaveLength(2));
  await act(async () => document.querySelector<HTMLInputElement>('.mentor-send-section-list input')!.click());
  await act(async () => button("Locate selected sections in PDF").click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("Methods: Original PDF pages 2"));
  expect(api.syncTex).toHaveBeenCalledWith("project", "manuscript", "compilation", { direction: "forward", path: "main.tex", line: 1 });
  expect(document.querySelector<HTMLSelectElement>('.mentor-send-review-scope select')!.value).toBe("FOCUSED");
  await act(async () => button("Locate selected sections in PDF").click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("Reliable PDF locations are unavailable"));
});
