// @vitest-environment jsdom
import { act, StrictMode, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ list: vi.fn(), detail: vi.fn(), snapshot: vi.fn(), compile: vi.fn(), compilations: vi.fn(), pdf: vi.fn(), activeMentors: vi.fn(), mentorFeedbackContext: vi.fn(), sendMentorFeedback: vi.fn(), previewMentorArtifact: vi.fn(), viewSnapshot: vi.fn(), syncTex: vi.fn() }));
const pdfMock = vi.hoisted(() => ({ pageCount: null as number | null, currentPage: 1 }));
vi.mock("@/features/manuscripts/manuscripts.api", () => ({ manuscriptsApi: api }));
vi.mock("../api/submissions.api", () => ({ submissionsApi: api }));
vi.mock("@/features/projects/hooks/use-projects", () => ({ useProject: () => ({ data: { title: "Research project" } }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (value: unknown) => unknown) => select({ user: { id: "author" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/features/academic-profile/components/private-evidence-pdf-preview", () => ({ default: function MockPdfPreview({ onValidation, onPageCount, onPageChange, pageNumbers }: { onValidation?: (valid: boolean) => void; onPageCount?: (count: number) => void; onPageChange?: (page: number) => void; pageNumbers?: number[] }) { useEffect(() => { if (pdfMock.pageCount) onPageCount?.(pdfMock.pageCount); onPageChange?.(pdfMock.currentPage); onValidation?.(true); }, [onValidation, onPageCount, onPageChange]); return <p data-focus-pages={pageNumbers?.join(",")}>Actual PDF renderer placeholder for component testing</p>; } }));
import { MentorManuscriptDialog } from "../components/mentor-manuscript-dialog";
let host: HTMLDivElement, root: Root, client: QueryClient;
const result = { submissionId: "submission", revisionId: "revision", revisionNumber: 1, requestId: "request", assignmentId: "assignment", reused: false };
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(element => element.textContent?.trim() === name)!;
const submitButton = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')!;
async function render(manuscriptId?: string, prepareSnapshot?: () => Promise<{ id: string; sourceVersion: number }>, onSent = vi.fn(), extra: { submissionId?: string } = {}) {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><MentorManuscriptDialog open projectId="project" manuscriptId={manuscriptId} onOpenChange={vi.fn()} onSent={onSent} prepareSnapshot={prepareSnapshot} {...extra} /></MemoryRouter></QueryClientProvider>));
  await act(async () => { await vi.dynamicImportSettled(); });
  return onSent;
}
async function ready() {
  await vi.waitFor(async () => { await act(async () => undefined); expect(submitButton().disabled).toBe(false); });
}
async function upload(file = new File(["%PDF-fixture"], "External study.pdf", { type: "application/pdf" })) {
  await act(async () => document.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1]!.click());
  await act(async () => { const input = document.querySelector<HTMLInputElement>('input[type="file"]')!; Object.defineProperty(input, "files", { configurable: true, value: [file] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => { await vi.dynamicImportSettled(); }); return file;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  pdfMock.pageCount = null;
  pdfMock.currentPage = 1;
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
  expect(document.querySelector('.mentor-send-confirm')).toBeNull();
  expect(document.body.textContent).not.toContain("The mentor receives this request in Mentor Workspace");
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
  await vi.waitFor(async () => {
    await act(async () => undefined);
    const status = document.querySelector('footer [role="status"]');
    expect(status?.textContent).toContain("Chưa thể gửi:");
    expect(status?.textContent).toContain("yêu cầu chỉnh sửa bắt buộc chưa có phản hồi.");
  });
  expect(document.body.textContent).toContain("Clarify the comparison group");
  expect(document.body.textContent).toContain("Các trường có dấu");
  expect(document.body.textContent).toContain("Không bắt buộc");
  expect(button("Send for mentor feedback").disabled).toBe(true);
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
  await vi.waitFor(() => expect(button("Choose sections")).toBeDefined());
  expect(document.querySelector(".mentor-send-section-list")).toBeNull();
  await act(async () => button("Choose sections").click());
  await vi.waitFor(() => expect(document.querySelectorAll('.mentor-send-section-list input')).toHaveLength(2));
  await act(async () => document.querySelector<HTMLInputElement>('.mentor-send-section-list input')!.click());
  await act(async () => {
    const purpose = document.querySelector<HTMLSelectElement>('select:has(option[value="FULL_ASSESSMENT"])')!;
    purpose.value = "FULL_ASSESSMENT";
    purpose.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await ready(); await act(async () => button("Send full PDF").click());
  expect(api.sendMentorFeedback.mock.calls[0]![0]).toMatchObject({ source: "SNAPSHOT", formalReviewRequired: true, reviewScope: { mode: "FOCUSED", sections: [{ filePath: "main.tex", title: "Methods", fromLine: 1, toLine: 2 }] } });
  expect(document.body.textContent).toContain("The lecturer receives the full PDF");
});
it("previews only selected pages and sends their exact artifact checksum without requiring a confirmation checkbox", async () => {
  await render("manuscript"); await ready(); await selectScope("EXCERPT");
  expect(document.querySelector('option[value="FULL_ASSESSMENT"]')).toBeNull();
  await setField('.mentor-send-review-scope input', '2, 4-5');
  expect(button("Send PDF excerpt").disabled).toBe(true);
  expect(document.body.textContent).toContain("Preview the exact PDF for this scope before sending.");
  expect(document.body.textContent).not.toContain("Bản LaTeX chưa được biên dịch thành công.");
  await act(async () => button("Preview selected pages").click()); await ready();
  expect(api.previewMentorArtifact).toHaveBeenLastCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", pages: [2,4,5] } }));
  await act(async () => button("Send PDF excerpt").click());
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

it("automatically previews the updated section in the existing revision request", async () => {
  api.mentorFeedbackContext.mockResolvedValue({
    submission: {
      id: "submission", sourceManuscriptId: "manuscript", currentRevisionNumber: 2,
      reviewScope: { mode: "EXCERPT", sections: [{ filePath: "main.tex", title: "Methods", fromLine: 1, toLine: 2 }] },
    },
    requests: [{
      id: "request", mentorId: "mentor", status: "REVISION_REQUESTED",
      items: [{ id: "item-req", description: "Clarify the comparison group", priority: "MAJOR" }],
    }],
  });
  api.viewSnapshot.mockResolvedValue({ manifest: { files: [{
    kind: "TEXT", path: "main.tex", text: "\\section{Introduction}\nOverview\n\\section{Methods}\nUpdated protocol",
  }] } });
  const blob = new Blob(["%PDF-updated-excerpt"], { type: "application/pdf" });
  api.previewMentorArtifact.mockResolvedValue({ blob, checksum: "a".repeat(64), previewProof: "signed-preview", sectionScopeKey: "c".repeat(64) });
  await render(undefined, undefined, vi.fn(), { submissionId: "submission" });
  const sections = [{ filePath: "main.tex", title: "Methods", fromLine: 3, toLine: 4 }];
  await vi.waitFor(async () => {
    await act(async () => undefined);
    expect(api.previewMentorArtifact).toHaveBeenCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", sections } }));
    expect(document.body.textContent).toContain("Selected sections only");
    expect(document.querySelector("#revision-response-item-req")).not.toBeNull();
  });
  expect(api.compile).not.toHaveBeenCalled();
  expect(submitButton().disabled).toBe(true);
  await act(async () => {
    const response = document.querySelector<HTMLTextAreaElement>("#revision-response-item-req")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(response, "The comparison group is now described.");
    response.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await ready();
  await act(async () => submitButton().click());
  const [payload, upload] = api.sendMentorFeedback.mock.calls[0]!;
  expect(payload).toMatchObject({
    submissionId: "submission", expectedRevisionNumber: 2, previewProof: "signed-preview",
    reviewScope: { mode: "EXCERPT", sections },
    responses: [{ revisionItemId: "item-req", responseText: "The comparison group is now described." }],
  });
  expect(upload).toMatchObject({ type: "application/pdf", size: blob.size });
});

it("previews the pages containing a selected section without changing the full PDF sent to the mentor", async () => {
  pdfMock.pageCount = 8;
  api.syncTex.mockResolvedValueOnce([{ page: 2 }]).mockResolvedValueOnce([{ page: 4 }]);
  await render("manuscript"); await ready(); await selectScope("FOCUSED");
  await vi.waitFor(() => expect(button("Choose sections")).toBeDefined());
  await act(async () => button("Choose sections").click());
  await setField('.mentor-focus-search input', 'Methods');
  expect(document.querySelectorAll('.mentor-send-section-list input')).toHaveLength(1);
  await act(async () => document.querySelector<HTMLInputElement>('.mentor-send-section-list input')!.click());
  await act(async () => button("Choose sections").click());
  expect(document.querySelector(".mentor-focus-chips")?.textContent).toContain("Methods");
  await act(async () => button("Preview selected sections in PDF").click());
  await vi.waitFor(() => expect(document.querySelector('[data-focus-pages="2,3,4"]')).not.toBeNull());
  expect(api.syncTex).toHaveBeenCalledWith("project", "manuscript", "compilation", { direction: "forward", path: "main.tex", line: 1 });
  expect(api.syncTex).toHaveBeenCalledWith("project", "manuscript", "compilation", { direction: "forward", path: "main.tex", line: 2 });
  expect(api.previewMentorArtifact).toHaveBeenCalledTimes(1);
  await act(async () => button("Show full PDF").click());
  expect(document.querySelector("[data-focus-pages]")).toBeNull();
  await act(async () => button("Show focus pages").click());
  expect(document.querySelector('[data-focus-pages="2,3,4"]')).not.toBeNull();
  await ready();
  await act(async () => button("Send full PDF").click());
  expect(api.sendMentorFeedback.mock.calls[0]![0]).toMatchObject({ reviewScope: { mode: "FOCUSED", sections: [{ title: "Methods" }] }, previewChecksum: "a".repeat(64) });
});

it("retains the manual locator and clears old focus pages when section selection changes", async () => {
  pdfMock.pageCount = 8;
  api.syncTex.mockResolvedValueOnce([{ page: 2 }]).mockResolvedValueOnce([{ page: 2 }]).mockResolvedValue([]);
  await render("manuscript"); await ready(); await selectScope("FOCUSED");
  await vi.waitFor(() => expect(button("Choose sections")).toBeDefined());
  await act(async () => button("Choose sections").click());
  await vi.waitFor(() => expect(document.querySelectorAll('.mentor-send-section-list input')).toHaveLength(2));
  await act(async () => document.querySelector<HTMLInputElement>('.mentor-send-section-list input')!.click());
  await act(async () => button("Preview selected sections in PDF").click());
  await vi.waitFor(() => expect(document.querySelector('[data-focus-pages="2"]')).not.toBeNull());
  await act(async () => document.querySelector<HTMLButtonElement>(".mentor-focus-chips button")!.click());
  expect(document.querySelector("[data-focus-pages]")).toBeNull();
  await act(async () => document.querySelectorAll<HTMLInputElement>('.mentor-send-section-list input')[1]!.click());
  await act(async () => button("Preview selected sections in PDF").click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("Reliable PDF locations are unavailable"));
  expect(document.querySelector("[data-focus-pages]")).toBeNull();
  expect(button("Build PDF excerpt from selected sections")).toBeDefined();
  expect(document.querySelector('input[placeholder="For example: Methods, pages 4–6"]')).not.toBeNull();
});

it("builds a section-only excerpt independently of the original page locations", async () => {
  pdfMock.pageCount = 8;
  api.syncTex.mockResolvedValueOnce([{ page: 2 }]).mockResolvedValueOnce([{ page: 4 }]);
  await render("manuscript");
  await ready();
  await selectScope("FOCUSED");
  await vi.waitFor(() => expect(button("Choose sections")).toBeDefined());
  await act(async () => button("Choose sections").click());
  await act(async () => document.querySelector<HTMLInputElement>('.mentor-send-section-list input')!.click());
  await act(async () => button("Preview selected sections in PDF").click());
  await vi.waitFor(() => expect(document.querySelector('[data-focus-pages="2,3,4"]')).not.toBeNull());

  const excerpt = { blob: new Blob(["%PDF-excerpt"], { type: "application/pdf" }), checksum: "b".repeat(64), previewProof: "signed-preview", sectionScopeKey: "c".repeat(64) };
  let finishPreview!: (value: typeof excerpt) => void;
  api.previewMentorArtifact.mockImplementationOnce(() => new Promise(resolve => { finishPreview = resolve; }));
  await act(async () => button("Build PDF excerpt from selected sections").click());
  expect(document.querySelector<HTMLSelectElement>('.mentor-send-review-scope select')?.value).toBe("EXCERPT");
  expect(button("Send PDF excerpt").disabled).toBe(true);
  expect(api.previewMentorArtifact).toHaveBeenLastCalledWith({
    projectId: "project", manuscriptSnapshotId: "snapshot", reviewScope: { mode: "EXCERPT", sections: [{ filePath: "main.tex", title: "Methods", fromLine: 1, toLine: 2 }] },
  });

  await act(async () => finishPreview(excerpt));
  await ready();
  expect(api.mentorFeedbackContext).toHaveBeenLastCalledWith(expect.objectContaining({ scope: "EXCERPT", sectionScopeKey: excerpt.sectionScopeKey }));
  expect(document.body.textContent).toContain("Selected sections only");
  expect(document.querySelector(".mentor-send-review-scope input[placeholder='1, 3-5']")).toBeNull();
  await act(async () => button("Send PDF excerpt").click());
  const [payload, upload] = api.sendMentorFeedback.mock.calls[0]!;
  expect(payload).toMatchObject({ reviewScope: { mode: "EXCERPT", sections: [{ title: "Methods" }] }, previewChecksum: excerpt.checksum, previewProof: excerpt.previewProof });
  expect(upload).toMatchObject({ type: "application/pdf", size: excerpt.blob.size });
  expect(api.sendMentorFeedback.mock.calls[0]![0].submissionId).toBeUndefined();
});

it("chooses sections before compiling and sends the PDF excerpt in its own request from a full submission", async () => {
  api.mentorFeedbackContext.mockImplementation(async ({ submissionId }) => ({
    submission: submissionId ? {
      id: "full-submission", sourceManuscriptId: "manuscript", currentRevisionNumber: 2, reviewScope: { mode: "FULL" },
    } : null,
    requests: [],
  }));
  api.previewMentorArtifact.mockResolvedValueOnce({ blob: new Blob(["%PDF-excerpt"]), checksum: "a".repeat(64), previewProof: "signed-preview", sectionScopeKey: "c".repeat(64) });
  await render(undefined, undefined, vi.fn(), { submissionId: "full-submission" });
  await selectScope("FOCUSED");
  await act(async () => button("Load manuscript sections").click());
  await vi.waitFor(() => expect(button("Choose sections")).toBeDefined());
  await act(async () => button("Choose sections").click());
  await act(async () => document.querySelector<HTMLInputElement>(".mentor-send-section-list input")!.click());
  expect(api.snapshot).toHaveBeenCalledTimes(1);
  expect(api.compile).not.toHaveBeenCalled();
  expect(api.previewMentorArtifact).not.toHaveBeenCalled();

  await act(async () => button("Build PDF excerpt from selected sections").click());
  await ready();
  expect(api.snapshot).toHaveBeenCalledTimes(1);
  expect(api.compile).not.toHaveBeenCalled();
  expect(api.syncTex).not.toHaveBeenCalled();
  expect(api.previewMentorArtifact).toHaveBeenCalledTimes(1);
  expect(api.previewMentorArtifact).toHaveBeenCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", sections: [{ filePath: "main.tex", title: "Methods", fromLine: 1, toLine: 2 }] } }));
  expect(document.body.textContent).toContain("This PDF excerpt will have its own feedback request.");
  await act(async () => button("Send PDF excerpt").click());
  const payload = api.sendMentorFeedback.mock.calls[0]![0];
  expect(payload).toMatchObject({ reviewScope: { mode: "EXCERPT", sections: [{ title: "Methods" }] }, previewChecksum: "a".repeat(64), previewProof: "signed-preview" });
  expect(payload.submissionId).toBeUndefined();
});

it("keeps sending disabled if the selected sections cannot compile independently", async () => {
  api.previewMentorArtifact.mockRejectedValueOnce(new Error("The selected sections could not compile on their own."));
  await render();
  await selectScope("EXCERPT");
  await act(async () => button("Load manuscript sections").click());
  await vi.waitFor(() => expect(button("Choose sections")).toBeDefined());
  await act(async () => button("Choose sections").click());
  await act(async () => document.querySelector<HTMLInputElement>(".mentor-send-section-list input")!.click());
  await act(async () => button("Build PDF excerpt from selected sections").click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("The selected sections could not compile on their own."));
  expect(api.previewMentorArtifact).toHaveBeenCalledTimes(1);
  expect(button("Send PDF excerpt").disabled).toBe(true);
  expect(button("Pick PDF pages instead").matches(":disabled")).toBe(false);
  expect(api.sendMentorFeedback).not.toHaveBeenCalled();
});

it("auto-compiles and previews selected pages when opened from submissions/new without prior compilation", async () => {
  await render();
  await vi.waitFor(() => expect(document.querySelector<HTMLSelectElement>('.mentor-send-snapshot select')?.value).toBe("manuscript"));
  await selectScope("EXCERPT");
  await setField('.mentor-send-review-scope input', '1, 3-4');
  expect(button("Preview selected pages").disabled).toBe(false);
  await act(async () => button("Preview selected pages").click());
  await ready();
  expect(api.snapshot).toHaveBeenCalledOnce();
  expect(api.compile).toHaveBeenCalledOnce();
  expect(api.previewMentorArtifact).toHaveBeenLastCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", pages: [1, 3, 4] } }));
});

it("shows the backend excerpt error and retries when clicking Preview selected pages again", async () => {
  await render("manuscript"); await ready(); await selectScope("EXCERPT");
  await setField('.mentor-send-review-scope input', '1, 9');
  api.previewMentorArtifact.mockRejectedValueOnce(new Error("Selected pages are outside the compiled PDF (1–3)."));
  await act(async () => button("Preview selected pages").click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("Selected pages are outside the compiled PDF (1–{{count}})."));
  await setField('.mentor-send-review-scope input', '1, 2');
  await act(async () => button("Preview selected pages").click());
  await ready();
  expect(api.previewMentorArtifact).toHaveBeenLastCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", pages: [1, 2] } }));
});

it("falls back to an available TeX Live release when the manuscript setting is not configured on the server", async () => {
  api.detail.mockResolvedValue({ compiler: { available: true, versions: ["2025"] }, compilerSettings: { engine: "xelatex", texLiveVersion: "2022" } });
  await render("manuscript");
  await ready();
  expect(api.compile).toHaveBeenCalledWith("project", "manuscript", "snapshot", "xelatex", "2025");
});

it("syncs page picker chips and reference PDF page toggle two-way without unlocking submit before excerpt preview", async () => {
  pdfMock.pageCount = 6;
  pdfMock.currentPage = 2;
  await render("manuscript"); await ready(); await selectScope("EXCERPT");
  const picker = document.querySelector('[data-testid="excerpt-page-picker"]')!;
  expect(picker).not.toBeNull();
  const chips = [...picker.querySelectorAll<HTMLButtonElement>('[role="group"] button')];
  expect(chips).toHaveLength(6);
  // Reference full PDF is visible for browsing, but submit remains disabled until excerpt is previewed
  expect(document.querySelector('[data-testid="excerpt-reference-preview"]')).not.toBeNull();
  expect(button("Send PDF excerpt").disabled).toBe(true);
  // Click page 1, click page 3, Shift+click page 5 -> "1, 3-5"
  await act(async () => chips[0]!.click());
  await act(async () => chips[2]!.click());
  await act(async () => chips[4]!.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })));
  const input = document.querySelector<HTMLInputElement>('.mentor-send-review-scope input')!;
  expect(input.value).toBe("1, 3-5");
  // Toggle current reference page (page 2) -> "1-5"
  const toggleCurrent = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="excerpt-reference-preview"] button')].find(el => el.textContent?.includes("Select page"))!;
  await act(async () => toggleCurrent.click());
  expect(input.value).toBe("1-5");
  // Still disabled until exact excerpt preview is loaded and confirmed
  expect(button("Send PDF excerpt").disabled).toBe(true);
  await act(async () => button("Preview selected pages").click());
  await ready();
  expect(api.previewMentorArtifact).toHaveBeenLastCalledWith(expect.objectContaining({ reviewScope: { mode: "EXCERPT", pages: [1, 2, 3, 4, 5] } }));
});

it("recovers cleanly under React.StrictMode and keeps Cancel and response inputs usable while preparing a snapshot", async () => {
  api.mentorFeedbackContext.mockResolvedValue({
    submission: { id: "submission", sourceManuscriptId: "manuscript", currentRevisionNumber: 1, reviewScope: { mode: "FULL" } },
    requests: [{
      id: "request",
      mentorId: "mentor",
      status: "REVISION_REQUESTED",
      items: [{ id: "item-req", description: "Confirm the timeline dates", priority: "MINOR" }],
    }],
  });

  // 1. Under StrictMode, auto-prepare must not get stuck at "Saving snapshot…"
  const onOpenChange = vi.fn();
  await act(async () => root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <MentorManuscriptDialog open projectId="project" manuscriptId="manuscript" submissionId="submission" onOpenChange={onOpenChange} onSent={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  ));
  await act(async () => { await vi.dynamicImportSettled(); });
  await vi.waitFor(() => {
    expect(document.body.textContent).not.toContain("Saving snapshot…");
    expect(document.body.textContent).toContain("Confirm the timeline dates");
  });
  await act(async () => {
    const response = document.getElementById("revision-response-item-req") as HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(response, "Updated dates on page 1.");
    response.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await ready();
  expect(submitButton().disabled).toBe(false);

  // 2. While snapshot preparation is pending, Cancel and text inputs remain enabled
  await act(async () => root.unmount());
  root = createRoot(host);
  client.clear();
  api.snapshot.mockImplementation(() => new Promise(() => undefined));
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MentorManuscriptDialog open projectId="project" manuscriptId="manuscript" submissionId="submission" onOpenChange={onOpenChange} onSent={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>,
  ));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Saving snapshot…"));
  const cancelBtn = button("Cancel");
  expect(cancelBtn.disabled).toBe(false);
  expect((document.getElementById("revision-response-item-req") as HTMLTextAreaElement).disabled).toBe(false);
  await act(async () => cancelBtn.click());
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("never flashes the amber waiting warning or 'Chưa thể gửi' banner after sending succeeds while closing/navigating", async () => {
  // Simulate parent keeping dialog mounted briefly during navigation while backend context now returns REQUESTED.
  let sent = false;
  api.mentorFeedbackContext.mockImplementation(async () => ({
    submission: sent ? { id: "submission", title: "Existing research", currentRevisionNumber: 1 } : null,
    requests: sent ? [{ id: "request", mentorId: "mentor", status: "REQUESTED", items: [] }] : [],
  }));
  api.sendMentorFeedback.mockImplementation(async () => {
    sent = true;
    return result;
  });

  const onSent = await render("manuscript");
  await ready();
  await act(async () => submitButton().click());
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });

  expect(onSent).toHaveBeenCalledTimes(1);
  expect(document.body.textContent).not.toContain("Giảng viên này đang đánh giá phiên bản");
  expect(document.body.textContent).not.toContain("Chưa thể gửi:");
  expect(document.body.textContent).toContain("Đã gửi bản thảo. Đang chuyển trang…");
});
