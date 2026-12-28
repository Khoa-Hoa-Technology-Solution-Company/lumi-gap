// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { EditorView } from "@codemirror/view";
import { toast } from "sonner";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { ManuscriptFile, ManuscriptComment, ManuscriptCompilationState, ManuscriptReference, ManuscriptSnapshot } from "@trend/shared-types";
import { ManuscriptPanes } from "../manuscript-panes";
import { ManuscriptFileTree } from "../manuscript-file-tree";
import { saveDownload } from "../manuscripts.api";
import { ManuscriptEditorPage } from "../manuscript-editor";
import { latexErrors } from "../manuscript-pdf";
import { ManuscriptSourceToolbar } from "../manuscript-source-toolbar";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (state: unknown) => unknown) => select({ user: { id: data.userId } }) }));
vi.mock("../collaboration-provider", async () => {
  const Y = await import("yjs"), { Awareness } = await import("y-protocols/awareness");
  class Provider {
    readonly doc = new Y.Doc();
    readonly text = this.doc.getText("source");
    readonly awareness = new Awareness(this.doc);
    readonly undoManager = new Y.UndoManager(this.text, { trackedOrigins: new Set() });
    readonly listeners = new Set<() => void>();
    private state = { status: "SAVED", canWrite: true, ready: true, pending: 0, sequence: 1, fileVersion: 1, error: null };
    constructor(_project: string, _draft: string, readonly fileId: string) {
      this.text.insert(0, fileId === "main" ? "Main source quotation" : "Other file source");
      data.lastProvider = this;
    }
    getSnapshot = () => this.state;
    subscribe = (fn: () => void) => {
      this.listeners.add(fn);
      return () => { this.listeners.delete(fn); };
    };
    notify = () => {
      this.state = { ...this.state };
      for (const listener of this.listeners) listener();
    };
    waitForSaved = async () => {};
    destroy() { this.undoManager.destroy(); this.awareness.destroy(); this.doc.destroy(); }
  }
  return { ManuscriptProvider: Provider };
});
vi.mock("@/features/projects/api/workspace.api", () => ({ workspaceApi: { discussion: data.discussion } }));
vi.mock("@/features/academic-profile/components/private-evidence-pdf-preview", () => ({ default: () => <div>Rendered private PDF</div> }));
const data = vi.hoisted(() => ({ lastProvider: null as any, userId: "", canWrite: true, canExportSource: true, canSendMentorFeedback: true, canRequestIndependentReview: false, available: false, compilerReason: "COMPILER_NOT_CONFIGURED" as string, detailFailed: false, removedFiles: [] as string[], changeFile: vi.fn(), olderComments: [] as ManuscriptComment[], discussion: vi.fn(), versions: [] as ManuscriptSnapshot[], viewSnapshot: vi.fn(), extraFiles: [] as ManuscriptFile[], references: [] as ManuscriptReference[], insertCitation: vi.fn(), state: { latest: null, successful: null } as ManuscriptCompilationState, compile: vi.fn(), snapshot: vi.fn(), assist: vi.fn(), aiRun: vi.fn(), comments: [] as ManuscriptComment[], comment: vi.fn(), reply: vi.fn() }));
const file = (id: string, path: string, kind: ManuscriptFile["kind"] = "TEXT"): ManuscriptFile => ({ id, path, kind, version: 1, sequence: 0, sizeBytes: 0, mimeType: null, checksum: null, updatedAt: "2026-10-19" });
vi.mock("../github-connection.api", () => ({ githubConnectionApi: { status: async () => ({ configured: false, connected: false }) } }));
const locked = vi.hoisted(() => ({ snapshot: null as string | null, download: vi.fn() }));
const savedAuthorship = { current: { revision: 0, draft: null as unknown } };
vi.mock("../manuscripts.api", () => ({ manuscriptsApi: {
  downloadPdf: locked.download,
  attributionDraft: async () => savedAuthorship.current,
  saveAttributionDraft: async (_project: string, _id: string, revision: number, draft: unknown) => {
    if (revision !== savedAuthorship.current.revision) throw { response: { status: 409 } };
    return (savedAuthorship.current = { revision: revision + 1, draft });
  },
  attributionCheck: async () => ({ sourceVersion: 2, snapshotId: "initial", viewerCanManage: true, viewerIsProjectOwner: true,
    detectedContributors: [], eligibleProjectParticipants: [], proposedAuthors: [], acknowledgements: [], omittedContributors: [] }),
  remote: async () => null, remoteHistory: async () => [],
  detail: async () => { if (data.detailFailed) throw new Error("Network interrupted"); return { id: "draft", attributionLockSnapshotId: locked.snapshot, title: "Team research paper", files: [{ id: "main", path: "main.tex", kind: "TEXT", version: 1 }, { id: "intro", path: "sections/introduction.tex", kind: "TEXT", version: 1 }, ...data.extraFiles].filter(file => !data.removedFiles.includes(file.id)), collaborators: [], compiler: { available: data.available, reason: data.available ? "READY" : data.compilerReason }, version: 2, mainFileId: "main", canWrite: data.canWrite, canManageAttribution: data.canWrite, canManageGithub: data.canWrite, canExportSource: data.canExportSource, canSendMentorFeedback: data.canSendMentorFeedback, canRequestIndependentReview: data.canRequestIndependentReview }; },
  changeFile: data.changeFile,
  compilations: async () => data.state, compile: data.compile, snapshot: data.snapshot,
  assist: data.assist, aiRun: data.aiRun,
  pdf: async () => new Blob(["%PDF-fixture"], { type: "application/pdf" }),
  context: async () => ({ references: data.references, gaps: [], evidence: [] }), insertCitation: data.insertCitation,
  comments: async () => data.comments, commentPage: async (_project: string, _id: string, _snapshot?: string, cursor?: string) => ({ items: cursor ? data.olderComments : data.comments, nextCursor: !cursor && data.olderComments.length ? "older" : null }), comment: data.comment, reply: data.reply, snapshots: async () => data.versions, viewSnapshot: data.viewSnapshot, mentors: async () => [],
}, saveDownload: vi.fn() }));

let cleanup: (() => Promise<void>) | undefined;
let workspaceClient: QueryClient;
// jsdom has no layout; selected-text tests exercise anchors rather than geometry.
beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(async () => { locked.snapshot = null; savedAuthorship.current = { revision: 0, draft: null }; await cleanup?.(); vi.unstubAllGlobals(); data.userId = ""; data.canWrite = true; data.canExportSource = true; data.available = false; data.compilerReason = "COMPILER_NOT_CONFIGURED"; data.detailFailed = false; data.removedFiles = []; data.olderComments = []; data.versions = []; data.state = { latest: null, successful: null }; data.comments = []; data.extraFiles = []; data.references = []; vi.clearAllMocks(); });
async function render(node: React.ReactNode, githubConnected = false, search = "") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  workspaceClient = client;
  await act(async () => { root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[{ pathname: "/projects/project/manuscripts/draft", search, state: githubConnected ? { githubConnected: true } : null }]}>{node}</MemoryRouter></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  cleanup = async () => { await act(async () => root.unmount()); client.clear(); host.remove(); };
  return host;
}
const button = (host: HTMLElement, label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const workspace = () => <Routes><Route path="/projects/:projectId/manuscripts/:id" element={<ManuscriptEditorPage />} /></Routes>;

it("tracks the locked version through feedback, confirmation and submission and never saves a stale draft as clean", async () => {
  data.canWrite = false;
  locked.snapshot = "locked";
  const job = { id: "compiled", snapshotId: "locked", sourceVersion: 2, status: "SUCCESS" as const,
    engine: "pdflatex" as const, diagnostics: "", toolchain: null, checksum: null, createdAt: "", completedAt: null };
  const integrity = { snapshotId: "locked", sourceVersion: 2, teamSize: 3, requiresAuthorshipVerification: true,
    authorshipVerified: false, checkId: "check", pdfSha256: null, blockingReason: null };
  const review = { submitted: false, needsAttention: false };
  data.state = { latest: job, successful: job, exportIntegrity: { ...integrity, lockedReview: { ...review, progress: { confirmed: 2, total: 3 } } } };
  const host = await render(workspace());
  const update = async (next: ManuscriptCompilationState["exportIntegrity"]) => {
    data.state = { ...data.state, exportIntegrity: next };
    await act(async () => { await workspaceClient.invalidateQueries({ queryKey: ["manuscript", "", "project", "draft", "compilations"] }); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
  };
  const clean = () => [...host.querySelectorAll("button")].find(b => b.textContent === "Download clean PDF");
  await vi.waitFor(() => expect(host.textContent).toContain("Awaiting authorship confirmation (2/3)"));
  expect(host.textContent).not.toContain("Working draft");
  expect(clean()).toBeUndefined();
  await update({ ...integrity, lockedReview: { ...review, needsAttention: true } });
  expect(host.textContent).toContain("View feedback");
  await update({ ...integrity, authorshipVerified: true, snapshotId: "other" });
  expect(clean()).toBeUndefined();
  await update({ ...integrity, authorshipVerified: true, lockedReview: review });
  expect(host.textContent).toContain("Authorship confirmed");
  expect(host.querySelector('a[href$="integrity?snapshot=locked"]')?.textContent).toBe("View details");
  const blob = new Blob(["PDF"]);
  locked.download.mockResolvedValueOnce({ status: "UNVERIFIED_DRAFT", blob }).mockResolvedValueOnce({ status: "VERIFIED_CLEAN", blob });
  await act(async () => clean()!.click());
  expect(saveDownload).not.toHaveBeenCalled();
  await act(async () => clean()!.click());
  expect(locked.download).toHaveBeenCalledWith("project", "draft", "compiled");
  expect(saveDownload).toHaveBeenCalledWith(blob, "manuscript-v2.pdf");
  await update({ ...integrity, authorshipVerified: true, lockedReview: { ...review, submitted: true, submissionId: "paper" } });
  expect(host.querySelector('a[href="/submissions/paper"]')?.textContent).toBe("View submission");
  await update({ ...integrity, authorshipVerified: true, lockedReview: { ...review, submitted: true } });
  expect(host.textContent).toContain("Manuscript submitted");
  expect(host.querySelector('a[href="/submissions/paper"]')).toBeNull();
});

it("opens the author tool on the main source and never offers it on a read-only draft", async () => {
  data.userId = "writer";
  data.snapshot.mockResolvedValue({ id: "initial", sourceVersion: 2 });
  const host = await render(workspace());
  await act(async () => button(host, "Authors & contributions").click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(data.snapshot).toHaveBeenCalledWith("project", "draft", expect.objectContaining({ reuseUnchanged: true }));
  expect(document.body.textContent).toContain("Save authorship draft");
  expect(Array.from(document.querySelectorAll('[role="dialog"] summary'), node => node.textContent?.trim())).toContain("Syntax guide");
  expect(data.assist).not.toHaveBeenCalled();
  data.canWrite = false;
  await act(async () => { await workspaceClient.invalidateQueries({ queryKey: ["manuscript"] }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(button(host, "Authors & contributions")).toBeNull();
  expect(document.body.querySelector('[role="dialog"]')).toBeNull();
});

it.each([true, false])("applies authors with a toast and only compiles when available (%s)", async available => {
  const success = vi.spyOn(toast, "success").mockReturnValue("updated");
  try {
    data.userId = "writer";
    data.available = available;
    if (available) data.compile.mockResolvedValueOnce({ id: "author-job", status: "QUEUED" });
    data.snapshot.mockResolvedValue({ id: "initial", sourceVersion: 2 });
    savedAuthorship.current = { revision: 1, draft: {
      proposedAuthors: [{ userId: "writer", order: 1, displayName: "New Author", corresponding: true, creditRoles: ["SOFTWARE"] }],
      acknowledgements: [], omittedContributors: [],
      publicationPolicy: { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
    } };
    const host = await render(workspace());
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>(".cm-editor")!)!;
    const source = "\\documentclass{article}\n\\author{Old Author}\n\\begin{document}\nBody\n\\end{document}";
    await act(async () => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: source } }));
    const open = async () => {
      await act(async () => button(host, "Authors & contributions").click());
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    };
    const click = async (label: string) => act(async () => {
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
        .find(node => node.textContent === label)!.click();
    });
    await open();
    await click("Save authorship draft");
    expect(success).not.toHaveBeenCalled();
    await open();
    await click("Preview changes");
    expect(data.compile).not.toHaveBeenCalled();
    expect(editor.state.doc.toString()).toBe(source);
    await click(available ? "Apply and compile PDF" : "Apply to LaTeX");
    if (available) {
      expect(data.compile).toHaveBeenCalledOnce();
      expect(data.compile).toHaveBeenCalledWith("project", "draft", "initial", "pdflatex", "2022");
    } else expect(data.compile).not.toHaveBeenCalled();
    expect(editor.state.doc.toString()).toContain("New Author");
    expect(editor.state.doc.toString()).toContain("\\title{Team research paper}");
    expect(editor.state.doc.toString()).toContain("\\maketitle");
    expect(success).toHaveBeenCalledOnce();
    expect(success).toHaveBeenCalledWith("LaTeX updated", { id: "author-layout-draft" });
    expect(host.querySelector(".writing-workspace > .writing-notice[role=status]")).toBeNull();
  } finally {
    success.mockRestore();
  }
});

it("loads a private draft via the authors link and keeps the saved version when another tab changes it", async () => {
  data.userId = "writer";
  data.snapshot.mockResolvedValue({ id: "initial", sourceVersion: 2 });
  savedAuthorship.current = { revision: 5, draft: {
    proposedAuthors: [{ userId: "writer", order: 1, displayName: "Saved Author", email: "saved@example.org",
      corresponding: true, creditRoles: ["SOFTWARE"], affiliation: "University" }],
    acknowledgements: [], omittedContributors: [],
    publicationPolicy: { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
  } };
  const host = await render(workspace(), false, "?authors=1");
  const settle = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 55)); });
  await settle(); await settle();
  const save = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
    .find(node => node.textContent === "Save authorship draft")!;
  expect(document.body.querySelector('input[value="Saved Author"]')).toBeTruthy();
  await act(async () => save().click());
  await settle();
  expect(savedAuthorship.current.revision).toBe(6);
  expect(host.textContent).toContain("Review PDF and send");
  expect(data.compile).not.toHaveBeenCalled();
  await act(async () => button(host, "Authors & contributions").click());
  await settle();
  savedAuthorship.current = { revision: 7, draft: null };
  await act(async () => save().click());
  await settle();
  expect(document.body.textContent).toContain("The draft changed elsewhere");
  expect(savedAuthorship.current).toEqual({ revision: 7, draft: null });
});

it("retries an initial manuscript request after a network failure", async () => {
  data.detailFailed = true;
  const host = await render(workspace());
  expect(host.textContent).toContain("Manuscript unavailable");
  data.detailFailed = false;
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Try again")!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(host.querySelector("h1")?.textContent).toBe("Team research paper");
});

it.each(["RENAME", "DELETE"])("keeps the %s form bound to the file that opened it after selection changes", async operation => {
  const host = await render(workspace());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".writing-files footer button")].find(node => node.textContent === (operation === "RENAME" ? "Rename / move" : "Delete"))!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('.writing-file[title="sections/introduction.tex"]')!.click());
  expect(host.querySelector(".writing-file-form")?.textContent).toContain("main.tex");
  if (operation === "RENAME") {
    const input = host.querySelector<HTMLInputElement>('[aria-label="File path"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "renamed-main.tex"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  }
  await act(async () => host.querySelector<HTMLFormElement>(".writing-file-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(data.changeFile).toHaveBeenCalledWith("project", "draft", "main", { expectedVersion: 1, ...(operation === "RENAME" ? { path: "renamed-main.tex" } : { delete: true }) });
});

it("retains and disables a local visual draft when a teammate removes its source file", async () => {
  data.userId = "writer";
  const host = await render(workspace());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Visual writing")!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".writing-visual button")].find(node => node.textContent === "Edit block")!.click());
  const draft = host.querySelector<HTMLElement>(".writing-visual-draft")!;
  expect(draft).not.toBeNull();
  data.removedFiles = ["main"];
  await act(async () => { await workspaceClient.invalidateQueries({ queryKey: ["manuscript", "writer", "project", "draft"], exact: true }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(host.querySelector(".writing-visual-draft")).toBe(draft);
  expect(draft.textContent).toContain("Main source quotation");
  expect(draft.querySelector('[contenteditable="false"]')).not.toBeNull();
  expect([...draft.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Save block")!.disabled).toBe(true);
  expect(host.textContent).toContain("A file was removed while this tab had unsaved edits.");
  expect(EditorView.findFromDOM(host.querySelector<HTMLElement>(".writing-source-code-host .cm-editor")!)!.state.readOnly).toBe(true);
  await act(async () => [...draft.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Cancel")!.click());
  expect(host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')?.textContent).toBe("introduction.tex");
});

function renderSnapshot() {
  data.viewSnapshot.mockResolvedValue({
    id: "saved", label: "Saved version", sourceVersion: 1, createdAt: new Date().toISOString(),
    createdBy: { id: "writer", name: "Writer" }, checksum: "snapshot", canComment: true, canResolve: true,
    manifest: { title: "Team research paper", documentType: "RESEARCH_PAPER", mainFileId: "main",
      files: [{ ...file("main", "main.tex"), text: "Saved text" }, { ...file("intro", "intro.tex"), text: "Introduction" }] },
  });
  return render(workspace(), false, "?snapshot=saved");
}

it("loads older comment pages and opens the complete paginated conversation", async () => {
  const author = { id: "writer", name: "Writer" };
  data.comments = [{ id: "new-thread", title: "Latest", body: "Latest comment", status: "OPEN", version: 1, author, context: {}, mentorRelationshipId: null, hasMoreMessages: true, messages: [{ id: "recent-reply", body: "Recent reply", author, createdAt: new Date().toISOString() }] }];
  data.olderComments = [{ ...data.comments[0]!, id: "old-thread", body: "Older comment", hasMoreMessages: false, messages: [] }];
  data.discussion.mockImplementation(async (_project, _thread, page) => ({ messages: { items: [{ id: `reply-${page}`, body: `Full conversation page ${page}`, author }], hasNext: page === 1 } }));
  const host = await renderSnapshot();
  await act(async () => button(host, "Comments").click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Load older comments")!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(host.textContent).toContain("Older comment"); expect(host.textContent).toContain("Latest comment");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "View all replies")!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(host.textContent).toContain("Full conversation page 1");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Next page")!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(data.discussion).toHaveBeenLastCalledWith("project", "new-thread", 2);
  expect(host.textContent).toContain("Full conversation page 2");
});

it("retains an unsent reply when changing panels or filtering comments", async () => {
  data.comments = [{ id: "thread", title: "Review", body: "Clarify this argument", status: "OPEN", version: 1, author: { id: "writer", name: "Writer" }, context: {}, mentorRelationshipId: null, messages: [] }];
  const host = await renderSnapshot();
  await act(async () => button(host, "Comments").click());
  const input = host.querySelector<HTMLInputElement>(".writing-comment form input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Unsent reasoning"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  const selector = host.querySelector<HTMLSelectElement>("#writing-context-panel")!;
  await act(async () => { selector.value = "preview"; selector.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => button(host, "Comments").click());
  expect(host.querySelector<HTMLInputElement>(".writing-comment form input")?.value).toBe("Unsent reasoning");
  const filter = host.querySelector<HTMLSelectElement>(".writing-context select")!;
  await act(async () => { filter.value = "RESOLVED"; filter.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.querySelector<HTMLElement>(".writing-comment")?.hidden).toBe(true);
  await act(async () => { filter.value = "ALL"; filter.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.querySelector<HTMLInputElement>(".writing-comment form input")?.value).toBe("Unsent reasoning");
});

it("pauses hidden comment conversations when switching mobile panes and follows desktop visibility after resizing", async () => {
  let compact = true;
  const media = new EventTarget();
  Object.defineProperty(media, "matches", { get: () => compact });
  vi.stubGlobal("matchMedia", vi.fn(() => media));
  data.comments = [{ id: "thread", title: "Review", body: "Keep this discussion", status: "OPEN", version: 1, author: { id: "writer", name: "Writer" }, context: {}, mentorRelationshipId: null, messages: [] }];
  const host = await renderSnapshot();
  await act(async () => button(host, "Comments").click());
  const thread = host.querySelector<HTMLElement>(".writing-comment")!;
  expect(thread.hidden).toBe(false);
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".writing-mobile-tabs button")].find(node => node.textContent === "Editor")!.click());
  expect(thread.hidden).toBe(true);
  await act(async () => { compact = false; media.dispatchEvent(new Event("change")); });
  expect(thread.hidden).toBe(false);
  await act(async () => button(host, "Hide information panel").click());
  expect(thread.hidden).toBe(true);
  await act(async () => { compact = true; media.dispatchEvent(new Event("change")); });
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".writing-mobile-tabs button")].find(node => node.textContent === "Preview")!.click());
  expect(thread.hidden).toBe(false);
});

it("keeps direct source edits mounted when a background metadata refresh fails", async () => {
  data.userId = "writer";
  const host = await render(workspace());
  const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>(".writing-source-code-host .cm-editor")!)!;
  await act(async () => editor.dispatch({ changes: { from: 0, insert: "Direct edit " } }));
  data.detailFailed = true;
  await act(async () => { await workspaceClient.invalidateQueries({ queryKey: ["manuscript", "writer", "project", "draft"], exact: true }); });
  expect(EditorView.findFromDOM(host.querySelector<HTMLElement>(".writing-source-code-host .cm-editor")!)).toBe(editor);
  expect(editor.state.doc.toString()).toContain("Direct edit");
  expect(host.textContent).not.toContain("Manuscript unavailable");
});

it("uses only the immutable source for the outline after opening a saved version", async () => {
  data.userId = "writer";
  const version = { id: "saved", label: "Saved version", sourceVersion: 1, createdAt: new Date().toISOString(), createdBy: { id: "writer", name: "Writer" }, checksum: "snapshot" };
  data.versions = [version];
  data.viewSnapshot.mockResolvedValue({ ...version, manifest: { title: "Team research paper", documentType: "RESEARCH_PAPER", mainFileId: "main", files: [{ ...file("main", "main.tex"), text: "\\section{Archived introduction}" }] } });
  const host = await render(workspace());
  await act(async () => button(host, "Version history").click());
  expect([...host.querySelectorAll<HTMLAnchorElement>("a")].find(node => node.textContent === "Share with team")?.getAttribute("href")).toBe("/projects/project?tab=chat&channel=team-chat&shareKind=MANUSCRIPT_SNAPSHOT&shareId=saved");
  await act(async () => [...host.querySelectorAll<HTMLAnchorElement>("a")].find(node => node.textContent?.includes("View version"))!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(host.querySelector(".writing-outline")?.textContent).toContain("Archived introduction");
});

it("offers direct editing and collaboration without a proposal workflow", async () => {
  data.userId = "writer";
  const host = await render(workspace());
  expect([...host.querySelectorAll(".writing-editor-modes button")].map(node => node.textContent)).toEqual(["Source", "Visual writing"]);
  expect(button(host, "Suggested edits")).toBeNull();
  const panels = [...host.querySelectorAll<HTMLOptionElement>("#writing-context-panel option")].map(option => option.value);
  expect(panels).toEqual(expect.arrayContaining(["versions", "writing"]));
  expect(panels).not.toContain("suggestions");
  expect(workspaceClient.getQueryCache().getAll().some(query => query.queryKey.includes("suggestions"))).toBe(false);
});

it("keeps file navigation available for feedback on a saved version", async () => {
  data.comments = [{ id: "thread", title: "Review", body: "Clarify", status: "OPEN", version: 1, author: { id: "member", name: "Member" }, context: { fileId: "intro" }, mentorRelationshipId: null, messages: [] }];
  const host = await renderSnapshot();
  await act(async () => button(host, "Comments").click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Open commented file")!.click());
  expect(host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')?.textContent).toBe("intro.tex");
});

async function citationWorkspace() {
  data.userId = "writer";
  data.references = [{ id: "paper", title: "Project source", authors: ["Demo"], year: 2026, doi: null, citationKey: "demo", bibtex: "", screeningStatus: "INCLUDED", eligible: true, citationPolicy: "APPROVED" }];
  const host = await render(workspace());
  await act(async () => button(host, "Research context").click());
  const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>(".cm-editor")!)!;
  return { host, editor, insert: () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Insert citation")! };
}
it("inserts a citation at the captured selection even if the cursor moves during the request", async () => {
  const { editor, insert } = await citationWorkspace();
  let finish!: (value: { key: string }) => void;
  data.insertCitation.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => editor.dispatch({ selection: { anchor: 5, head: 11 } }));
  await act(async () => insert().click());
  expect(data.insertCitation).toHaveBeenCalledOnce();
  await act(async () => editor.dispatch({ selection: { anchor: editor.state.doc.length } }));
  await act(async () => finish({ key: "demo" }));
  expect(editor.state.doc.toString()).toBe("Main \\cite{demo} quotation");
});
it("does not overwrite source edited during a pending manual citation request", async () => {
  const { host, editor, insert } = await citationWorkspace();
  let finish!: (value: { key: string }) => void;
  data.insertCitation.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => editor.dispatch({ selection: { anchor: 5, head: 11 } }));
  await act(async () => insert().click());
  await act(async () => editor.dispatch({ changes: { from: 5, to: 11, insert: "updated" } }));
  await act(async () => finish({ key: "demo" }));
  expect(editor.state.doc.toString()).toBe("Main updated quotation");
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});
it.each(["references.bib", "notes.txt", "teamstyle.sty"])("does not insert prose citation commands into %s", async path => {
  data.extraFiles = [file("support", path)];
  const { host, insert } = await citationWorkspace();
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".writing-files button")].find(node => node.textContent === path)!.click());
  expect(insert().disabled).toBe(true);
  expect(data.insertCitation).not.toHaveBeenCalled();
});

it("supports keyboard resizing while reserving room for the editor", async () => {
  const host = await render(<ManuscriptPanes files={<aside>Files</aside>} editor={<section>Editor</section>} aside={<aside>PDF</aside>} filesOpen asideOpen activePane="editor" />);
  const handles = host.querySelectorAll<HTMLElement>('[role="separator"]');
  expect(handles[0]!.getAttribute("aria-valuenow")).toBe("18");
  await act(async () => handles[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(handles[0]!.getAttribute("aria-valuenow")).toBe("30");
  await act(async () => handles[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(handles[1]!.getAttribute("aria-valuenow")).toBe("36");
  await act(async () => handles[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })));
  expect(handles[0]!.getAttribute("aria-valuenow")).toBe("12");
});
it("removes collapsed resize handles from keyboard navigation", async () => {
  const host = await render(<ManuscriptPanes files={<aside>Files</aside>} editor={<section>Editor</section>} aside={<aside>PDF</aside>} filesOpen={false} asideOpen={false} activePane="editor" />);
  expect([...host.querySelectorAll<HTMLElement>('[role="separator"]')].every(node => node.tabIndex === -1 && node.getAttribute("aria-hidden") === "true")).toBe(true);
});
it("preserves editor space when a resized side panel is reopened", async () => {
  function TogglePanes() {
    const [open, setOpen] = useState(true);
    return <><button onClick={() => setOpen(value => !value)}>Toggle files</button><ManuscriptPanes files={<aside>Files</aside>} editor={<section>Editor</section>} aside={<aside>PDF</aside>} filesOpen={open} asideOpen activePane="editor" /></>;
  }
  const host = await render(<TogglePanes />);
  const handles = host.querySelectorAll<HTMLElement>('[role="separator"]');
  await act(async () => handles[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  await act(async () => handles[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
  expect(handles[1]!.getAttribute("aria-valuenow")).toBe("46");
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  const pane = host.querySelector<HTMLElement>(".writing-panes")!;
  expect(parseFloat(pane.style.getPropertyValue("--writing-files-width")) + parseFloat(pane.style.getPropertyValue("--writing-aside-width"))).toBeLessThanOrEqual(66);
  expect(handles[1]!.getAttribute("aria-valuenow")).toBe("36");
});
it.each([['references.bib', 'BibTeX'], ['notes.txt', 'Plain text']])("does not insert LaTeX formatting into writable %s files", async (filename, mode) => {
  const host = await render(<ManuscriptSourceToolbar filename={filename} getView={() => null} canEdit canSearch />);
  expect(host.querySelector('.writing-source-mode')?.textContent).toBe(mode);
  expect(button(host, "Bold text").disabled).toBe(true);
  expect(button(host, "Insert section").disabled).toBe(true);
  expect(button(host, "Undo local edit").disabled).toBe(false);
  expect(button(host, "Find in file").disabled).toBe(false);
  expect(button(host, "Comment on selection")).toBeNull();
});
it("builds nested folders, collapses their contents, and selects stable file IDs", async () => {
  const select = vi.fn(), host = await render(<ManuscriptFileTree files={[file("main", "main.tex"), file("intro", "sections/introduction.tex"), file("method", "sections/methodology.tex")]} selectedId="main" mainFileId="main" onSelect={select} />);
  const folder = host.querySelector<HTMLButtonElement>('[aria-expanded="true"]')!;
  await act(async () => folder.click());
  expect(host.textContent).not.toContain("introduction.tex");
  await act(async () => folder.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "introduction.tex")!.click());
  expect(select).toHaveBeenCalledWith("intro");
});
it("shows truthful unavailable PDF status separately from source sync", async () => {
  const host = await render(workspace());
  expect(button(host, "Compile PDF").disabled).toBe(true);
  expect(host.textContent).toContain("Saving source does not compile a PDF.");
  expect(host.querySelector(".writing-statusbar")?.textContent).toContain("PDF: Not compiled");
  expect(host.querySelector(".writing-statusbar")?.textContent).toContain("Source sync");
  expect(host.querySelector(".writing-toolbar")?.textContent).not.toContain("Create task");
  expect(host.querySelector(".writing-toolbar-actions")?.textContent).not.toContain("Export source");
});
it("restores a collapsed information panel when history is requested", async () => {
  const host = await render(workspace());
  await act(async () => button(host, "Hide information panel").click());
  expect(host.querySelector(".writing-panes")?.getAttribute("data-aside-open")).toBe("false");
  await act(async () => button(host, "Version history").click());
  expect(host.querySelector(".writing-panes")?.getAttribute("data-aside-open")).toBe("true");
  expect(host.querySelector(".writing-aside")?.textContent).toContain("Immutable source versions");
});
it("hides and restores files without replacing the source editor", async () => {
  const host = await render(workspace()), editor = host.querySelector(".writing-source");
  await act(async () => button(host, "Toggle files panel").click());
  expect(host.querySelector(".writing-panes")?.getAttribute("data-files-open")).toBe("false");
  await act(async () => button(host, "Toggle files panel").click());
  expect(host.querySelector(".writing-source")).toBe(editor);
  expect(button(host, "Toggle files panel").getAttribute("aria-expanded")).toBe("true");
});
it("keeps readonly manuscript permissions after the layout change", async () => {
  data.canWrite = false;
  const host = await render(workspace());
  expect(host.textContent).toContain("This manuscript is read-only.");
  expect(button(host, "Create source file")).toBeNull();
  await act(async () => button(host, "Version history").click());
  expect(host.querySelector(".writing-aside form")).toBeNull();
});
const compiled = { id: "compiled", snapshotId: "sealed", sourceVersion: 1, engine: "pdflatex" as const, status: "SUCCESS" as const, diagnostics: "", toolchain: "TeX Live", checksum: "checksum", createdAt: "2026-10-19", completedAt: "2026-10-19" };
it("keeps the authorship draft and explains an unavailable compiler when only an older PDF exists", async () => {
  data.userId = "writer";
  data.compilerReason = "WORKER_UNAVAILABLE";
  data.state = { latest: compiled, successful: compiled };
  data.snapshot.mockResolvedValue({ id: "latest-saved", sourceVersion: 2 });
  savedAuthorship.current = { revision: 5, draft: {
    proposedAuthors: [{ userId: "writer", order: 1, displayName: "Saved Author", email: "saved@example.org",
      corresponding: true, creditRoles: ["SOFTWARE"], affiliation: "University" }],
    acknowledgements: [], omittedContributors: [],
    publicationPolicy: { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
  } };
  const host = await render(workspace());
  const action = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent?.trim() === label);
  const settle = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  for (let attempt = 0; attempt < 10 && !action("Check compiler availability"); attempt++) await settle();
  expect(button(host, "Compile PDF").disabled).toBe(true);
  expect(host.querySelector(".writing-pdf-stale")?.textContent).toContain("The PDF compilation queue worker is temporarily offline.");
  await act(async () => action("Review PDF and send")!.click());
  await settle();
  expect(data.compile).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(savedAuthorship.current.revision).toBe(5);

  data.available = true;
  await act(async () => action("Check compiler availability")!.click());
  await settle();
  expect(button(host, "Compile PDF").disabled).toBe(false);
});
it("seals saved source and starts a real compile API job, then shows queued state", async () => {
  data.available = true;
  data.snapshot.mockResolvedValue({ id: "sealed", sourceVersion: 2 });
  data.compile.mockImplementation(async () => { data.state = { latest: { ...compiled, status: "QUEUED" }, successful: null }; return data.state.latest; });
  const host = await render(workspace());
  expect(button(host, "Compile PDF").disabled).toBe(false);
  await act(async () => button(host, "Compile PDF").click());
  expect(data.snapshot).toHaveBeenCalledWith("project", "draft", expect.objectContaining({ minimumSequences: {}, reuseUnchanged: true }));
  expect(data.compile).toHaveBeenCalledWith("project", "draft", "sealed", "pdflatex", "2022");
  expect(host.textContent).toContain("Waiting for compiler…");
  expect(button(host, "Compile PDF").disabled).toBe(true);
});
it("keeps successful PDF visible with a source warning when a later compilation fails", async () => {
  data.available = true; data.state = { successful: compiled, latest: { ...compiled, id: "failed", status: "FAILED", sourceVersion: 2, diagnostics: "./main.tex:3: Undefined control sequence." } };
  const host = await render(workspace());
  for (let attempt = 0; attempt < 50 && !host.textContent?.includes("Rendered private PDF"); attempt++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(host.textContent).toContain("PDF compilation failed");
  expect(host.textContent).toContain("Rendered private PDF");
  expect(host.textContent).toContain("Showing the last successful PDF");
  expect(host.textContent).toContain("main.tex:3");
});
it("extracts source file and line without turning compiler text into HTML", () => {
  expect(latexErrors("./sections/intro.tex:12: Undefined control sequence.\n<svg onload=evil()>\nmain.tex:8: Missing $ inserted.")).toEqual([{ path: "sections/intro.tex", line: 12, message: "Undefined control sequence." }, { path: "main.tex", line: 8, message: "Missing $ inserted." }]);
});
it("locates errors in project-local class and package files", () => {
  expect(latexErrors("teamarticle.cls:8: Undefined control sequence.\nteamstyle.sty:4: Missing } inserted.")).toEqual([
    { path: "teamarticle.cls", line: 8, message: "Undefined control sequence." },
    { path: "teamstyle.sty", line: 4, message: "Missing } inserted." },
  ]);
});
it("shows the actionable abstract error without repeating the fatal summary", async () => {
  data.available = true; data.state = { successful: compiled, latest: { ...compiled, id: "failed", status: "FAILED", sourceVersion: 2, diagnostics: "main.tex:10: LaTeX Error: Environment abstract abc undefined.\nmain.tex:10: ==> Fatal error occurred, no output PDF file produced!" } };
  const host = await render(workspace());
  for (let attempt = 0; attempt < 50 && !host.querySelector(".writing-error-hint"); attempt++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(host.querySelectorAll(".writing-compile-errors button:not(.writing-ai-repair-button)")).toHaveLength(1);
  expect(host.querySelector(".writing-error-hint")?.textContent).toContain("\\begin{abstract}");
});
it("opens the errored file and requests a whole-file AI repair without editing source automatically", async () => {
  data.userId = "writer"; data.available = true;
  data.state = { successful: null, latest: { ...compiled, id: "failed", status: "FAILED", diagnostics: "sections/introduction.tex:2: LaTeX Error: Missing \\begin{document}." } };
  data.assist.mockImplementation(async (_project, _id, input) => ({ id: "repair", status: "queued", input, result: null }));
  data.aiRun.mockImplementation(async () => ({ id: "repair", status: "completed", input: data.assist.mock.calls.at(-1)![2], result: { text: "Fixed source", explanation: "Fixed environment ordering", citations: [], warnings: [] } }));
  const host = await render(workspace());
  for (let i = 0; i < 30 && !button(host, "Ask AI to fix errors"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await act(async () => button(host, "Ask AI to fix errors").click());
  expect(host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')?.textContent).toBe("introduction.tex");
  expect(host.querySelector<HTMLSelectElement>(".writing-ai form select")?.value).toBe("repair");
  expect(host.querySelector(".writing-error-hint")).toBeNull();
  const analyze = [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Analyze LaTeX errors")!;
  await act(async () => analyze.click());
  expect(data.assist.mock.calls[0]![2]).toMatchObject({ action: "repair", fileId: "intro", from: 0, to: 17, original: "Other file source" });
  expect(host.querySelector(".cm-content")?.textContent).toContain("Other file source");
  for (let i = 0; i < 30 && !host.textContent?.includes("Apply proposed fix"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Apply proposed fix")!.click());
  expect(host.querySelector(".cm-content")?.textContent).toBe("Fixed source");
  expect(data.compile).not.toHaveBeenCalled();
});
it("keeps a proposal bound to its file and allows another repair after switching files", async () => {
  data.userId = "writer";
  data.assist.mockImplementation(async (_project, _id, input) => ({ id: input.fileId, status: "queued", input, result: null }));
  data.aiRun.mockImplementation(async (_project, _id, id) => ({ id, status: "completed", input: data.assist.mock.calls.at(-1)![2], result: { text: "Repaired", explanation: "Fixed", citations: [], warnings: [] } }));
  const host = await render(workspace());
  await act(async () => button(host, "AI Assistant").click());
  const action = host.querySelector<HTMLSelectElement>(".writing-ai form select")!;
  const control = (label: string) => [...host.querySelectorAll<HTMLButtonElement>(".writing-ai button")].find(b => b.textContent === label)!;
  await act(async () => { action.value = "repair"; action.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => control("Analyze LaTeX errors").click());
  for (let i = 0; i < 30 && !control("Apply proposed fix"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await act(async () => host.querySelector<HTMLButtonElement>('.writing-file[title="sections/introduction.tex"]')!.click());
  expect(control("Apply proposed fix").disabled).toBe(true);
  expect(control("Regenerate suggestion").disabled).toBe(true);
  expect(control("Analyze LaTeX errors").disabled).toBe(false);
  await act(async () => control("Analyze LaTeX errors").click());
  expect(data.assist.mock.calls.map(call => call[2].fileId)).toEqual(["main", "intro"]);
  expect(host.querySelector(".cm-content")?.textContent).toBe("Other file source");
});
it("explains how to leave Visual mode and offers explanation only for bibliography files", async () => {
  data.userId = "writer";
  data.extraFiles = [file("bib", "references.bib")];
  const host = await render(workspace());
  await act(async () => host.querySelector<HTMLButtonElement>(".writing-editor-modes button:last-child")!.click());
  await act(async () => button(host, "AI Assistant").click());
  const control = (label: string) => [...host.querySelectorAll<HTMLButtonElement>(".writing-ai button")].find(b => b.textContent === label)!;
  expect(control("Ask AI").disabled).toBe(true);
  await act(async () => control("Open source").click());
  expect(host.querySelector(".writing-editor-modes button")?.getAttribute("aria-pressed")).toBe("true");
  await act(async () => host.querySelector<HTMLButtonElement>('.writing-file[title="references.bib"]')!.click());
  expect(control("Ask AI").disabled).toBe(true);
  await act(async () => control("Explain LaTeX").click());
  expect(control("Ask AI").disabled).toBe(false);
  expect(data.assist).not.toHaveBeenCalled();
});
it("does not offer AI repairs in a read-only manuscript", async () => {
  data.canWrite = false;
  data.state = { successful: null, latest: { ...compiled, status: "FAILED", diagnostics: "main.tex:9: LaTeX Error: Missing \\begin{document}." } };
  const host = await render(workspace());
  for (let i = 0; i < 30 && !host.querySelector(".writing-error-hint"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(button(host, "Ask AI to fix errors")).toBeNull();
  expect(host.querySelector(".writing-error-hint")?.textContent).toContain("after \\begin{document}");
});
it("opens and closes file tabs without deleting project files", async () => {
  const host = await render(workspace());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".writing-file")].find(node => node.title === "sections/introduction.tex")!.click());
  expect(host.querySelectorAll('.writing-file-tabs [role="tab"]')).toHaveLength(2);
  expect(host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')?.textContent).toBe("introduction.tex");
  await act(async () => host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
  expect(host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')?.textContent).toBe("main.tex");
  await act(async () => button(host, "Close file {{name}}").click());
  expect(host.querySelectorAll('.writing-file-tabs [role="tab"]')).toHaveLength(1);
  expect(host.querySelector('.writing-file-tabs [role="tab"][aria-selected="true"]')?.textContent).toBe("main.tex");
  expect(host.querySelector('.writing-file[title="sections/introduction.tex"]')).not.toBeNull();
});
it("disables formatting while the collaborative editor is not writable", async () => {
  data.canWrite = false;
  const host = await render(workspace());
  expect(button(host, "Bold text").disabled).toBe(true);
  expect(button(host, "Insert equation").disabled).toBe(true);
  expect(button(host, "Comment on selection")).toBeNull();
});
it("explains compiler timeouts while keeping the saved source intact", async () => {
  data.available = true; data.state = { successful: null, latest: { ...compiled, status: "TIMED_OUT", diagnostics: "Wall time exceeded" } };
  const host = await render(workspace());
  for (let attempt = 0; attempt < 50 && !host.textContent?.includes("PDF compilation timed out"); attempt++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(host.textContent).toContain("PDF compilation timed out");
  expect(host.querySelector(".writing-source")).not.toBeNull();
  expect(button(host, "Compile PDF").disabled).toBe(false);
});

it("retains a failed reply and retries its idempotency key, clearing only after success", async () => {
  data.comments = [{ id: "thread", title: "Review", body: "Please clarify", status: "OPEN", version: 1, author: { id: "member", name: "Member" }, context: {}, mentorRelationshipId: null, messages: [] }];
  data.reply.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({});
  const host = await renderSnapshot();
  await act(async () => button(host, "Comments").click());
  const input = host.querySelector<HTMLInputElement>(".writing-comment form input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Keep this explanation");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const form = input.closest("form")!;
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(input.value).toBe("Keep this explanation");
  expect(host.textContent).toContain("The operation failed. Your changes are retained; refresh and try again.");
  const firstKey = data.reply.mock.calls[0]![3];
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(data.reply).toHaveBeenLastCalledWith("project", "thread", "Keep this explanation", firstKey);
  expect(input.value).toBe("");
});

it("omits draft comments and does not fetch them even when source text is selected", async () => {
  data.userId = "owner";
  const host = await render(workspace());
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>(".cm-editor")!)!;
  await act(async () => view.dispatch({ selection: { anchor: 0, head: 4 } }));
  expect(button(host, "Comment on selection")).toBeNull();
  expect(button(host, "Comments")).toBeNull();
  expect(host.querySelector('#writing-context-panel option[value="comments"]')).toBeNull();
  expect(host.textContent).not.toContain("Manuscript comments");
  expect(workspaceClient.getQueryState(["manuscript", "owner", "project", "draft", "comment-pages", undefined])?.dataUpdatedAt ?? 0).toBe(0);
});

it("posts feedback only to the saved version", async () => {
  data.comment.mockResolvedValue({ id: "thread" });
  const host = await renderSnapshot();
  await act(async () => button(host, "Comments").click());
  const input = host.querySelector<HTMLTextAreaElement>(".writing-context form textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "Check this version");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(data.comment).toHaveBeenCalledWith("project", "draft", { fileId: "main", snapshotId: "saved", body: "Check this version", clientKey: expect.any(String) });
});

it("opens the GitHub dialog after OAuth without replacing PDF preview with a permanent GitHub panel", async () => {
  data.userId = "writer";
  const host = await render(workspace(), true);
  expect(host.querySelector("#writing-github-tab")).toBeNull();
  expect(host.querySelector("#writing-github-tabpanel")).toBeNull();
  expect(host.querySelector("#writing-preview-tabpanel")).not.toBeNull();
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog).not.toBeNull();
  expect(dialog?.textContent).toContain("Connect manuscript to GitHub");
  expect(host.querySelector('button[aria-label="GitHub"]')).not.toBeNull();
  expect(host.querySelector('button[aria-label="Integrations"]')).toBeNull();
});

it("opens GitHub directly from the toolbar without a Reference libraries integrations dropdown", async () => {
  const host = await render(workspace());
  expect(host.querySelector('button[aria-label="Integrations"]')).toBeNull();
  expect(host.querySelector('button[aria-label="Request independent review"]')).toBeNull();
  await act(async () => {
    button(host, "GitHub").click();
  });
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain("Connect manuscript to GitHub");
  expect(dialog?.textContent).not.toContain("Reference libraries");
});

it("omits Request independent review from both the toolbar and Manuscript actions menu while keeping Research Integrity Center", async () => {
  data.canRequestIndependentReview = true;
  const host = await render(workspace());
  expect(host.querySelector('button[aria-label="Request independent review"]')).toBeNull();
  await act(async () => {
    host.querySelector<HTMLButtonElement>('button[aria-label="Manuscript actions"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  });
  const menuItems = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).map(el => el.textContent?.trim());
  expect(menuItems).not.toContain("Request independent review");
  expect(menuItems).toContain("Research Integrity Center");
});

it("hides Send for mentor feedback when the active member is not the project owner", async () => {
  data.canWrite = true;
  data.canSendMentorFeedback = false;
  try {
    const host = await render(workspace());
    expect(button(host, "Send for mentor feedback")).toBeNull();
  } finally {
    data.canSendMentorFeedback = true;
  }
});

it("formats auto PDF snapshots cleanly and keeps comparison collapsed until requested in Version history", async () => {
  data.versions = [
    {
      id: "manual-1",
      label: "Methods finalized",
      sourceVersion: 3,
      createdAt: "2026-12-23T06:00:00.000Z",
      createdBy: { id: "writer", name: "Nguyễn Đình Thanh" },
      checksum: "def",
    },
    {
      id: "auto-compare-1",
      label: "History comparison",
      sourceVersion: 2,
      createdAt: "2026-12-23T05:30:00.000Z",
      createdBy: { id: "writer", name: "Nguyễn Đình Thanh" },
      checksum: "ghi",
    },
    {
      id: "auto-pdf-1",
      label: "PDF · 2026-12-23T05:19:00.824Z",
      sourceVersion: 1,
      createdAt: "2026-12-23T05:19:00.824Z",
      createdBy: { id: "writer", name: "Nguyễn Đình Thanh" },
      checksum: "abc",
    },
  ];
  const host = await render(workspace());
  await act(async () => button(host, "Version history").click());
  const aside = host.querySelector(".writing-aside")!;
  expect(aside.textContent).toContain("Compiled PDF snapshot");
  expect(aside.textContent).toContain("Comparison snapshot");
  expect(aside.textContent).not.toContain("T05:19:00.824Z");
  expect(aside.textContent).not.toContain("Find Advisor");
  expect(aside.querySelector(".writing-project-diff")).toBeNull();

  // Filter toggle shows only manual saved milestones when clicked
  const savedFilter = [...aside.querySelectorAll<HTMLButtonElement>("button")].find(el => el.textContent?.includes("Saved (1)"))!;
  await act(async () => savedFilter.click());
  expect(aside.textContent).toContain("Methods finalized");
  expect(aside.textContent).not.toContain("Compiled PDF snapshot");

  const compareBtn = [...aside.querySelectorAll<HTMLButtonElement>("button")].find(el => el.textContent?.includes("Compare"))!;
  await act(async () => compareBtn.click());
  expect(aside.querySelector(".writing-project-diff")).not.toBeNull();
  expect(aside.textContent).toContain("Comparison snapshot · v2");
  expect(aside.textContent).toContain("Compiled PDF snapshot · v1");
});

it("deduplicates multiple presence sessions for the same user into a single avatar in the toolbar", async () => {
  data.userId = "writer";
  const host = await render(workspace());
  const provider = data.lastProvider;
  expect(provider).toBeDefined();

  await act(async () => {
    provider.awareness.setLocalStateField("user", { id: "user-1", name: "Nguyen Dinh", color: "#3b82f6" });
    const { applyAwarenessUpdate } = await import("y-protocols/awareness");
    const encoding = await import("lib0/encoding");
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 1);
    encoding.writeVarUint(encoder, 9999);
    encoding.writeVarUint(encoder, 1);
    encoding.writeVarString(encoder, JSON.stringify({ user: { id: "user-1", name: "Nguyen Dinh", color: "#3b82f6" } }));
    applyAwarenessUpdate(provider.awareness, encoding.toUint8Array(encoder), provider);
    provider.notify();
  });

  const onlineSection = host.querySelector(".writing-online");
  expect(onlineSection).not.toBeNull();
  const avatars = onlineSection!.querySelectorAll("span");
  expect(avatars).toHaveLength(1);
  expect(avatars[0]!.getAttribute("title")).toBe("Nguyen Dinh");
  expect(avatars[0]!.textContent).toBe("ND");
});

it.each([
  ["COMPILER_UNAVAILABLE", "The PDF compiler service is temporarily unavailable."],
  ["WORKER_UNAVAILABLE", "The PDF compilation queue worker is temporarily offline."],
  ["COMPILER_NOT_CONFIGURED", "PDF compilation is not available on this server."],
] as const)("renders truthful state-specific PDF copy and export recovery for %s", async (reason, detail) => {
  data.available = false;
  data.compilerReason = reason;
  const host = await render(workspace());
  expect(host.textContent).toContain("Cannot compile PDF yet.");
  expect(host.textContent).toContain(detail);
  expect(host.querySelector(".writing-preview")?.textContent).toContain("Export source");
  expect(host.querySelector(".writing-mentor-trigger")?.textContent).toContain("Send for mentor feedback");
});

it("renders compile prompt when compiler is ready and uses localized Cite literature toolbar label", async () => {
  data.available = true;
  const host = await render(workspace());
  expect(host.querySelector(".writing-preview")?.textContent).toContain("Compile manuscript to preview PDF.");
  expect(button(host, "Cite literature")).not.toBeNull();
});

it("disables source export and file downloads with an owner-only explanation when exportPolicy restricts members", async () => {
  data.canExportSource = false;
  data.available = false;
  data.extraFiles = [file("fig-1", "figures/plot.png", "ASSET")];
  const host = await render(workspace());

  // Fallback Export source button in PDF panel is hidden when member cannot export source
  expect(host.querySelector(".writing-preview")?.textContent).not.toContain("Export source");

  // More menu disables Export source with Owner only label and does not expose single-file source download
  await act(async () => {
    button(host, "Manuscript actions").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  const items = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  const exportItem = items.find(item => item.textContent?.includes("Export source"))!;
  const downloadFileItem = items.find(item => item.textContent?.includes("Download file"));
  expect(exportItem.getAttribute("aria-disabled")).toBe("true");
  expect(exportItem.textContent).toContain("Owner only");
  expect(downloadFileItem).toBeUndefined();

  // Image asset view disables Download image and explains the security setting
  await act(async () => host.querySelector<HTMLButtonElement>('.writing-file[title="figures/plot.png"]')!.click());
  const downloadImgBtn = [...host.querySelectorAll<HTMLButtonElement>("button")].find(node => node.textContent === "Download image")!;
  expect(downloadImgBtn.disabled).toBe(true);
  expect(host.textContent).toContain("Only the project owner can export source files");
});

it("keeps the preview toolbar compact and opens a just-in-time draft dialog on download or source export for unverified teams", async () => {
  const compiled = {
    id: "comp-1",
    snapshotId: "snap-1",
    sourceVersion: 2,
    engine: "pdflatex" as const,
    texLiveVersion: "2022" as const,
    toolchain: null,
    status: "SUCCESS" as const,
    diagnostics: "",
    checksum: "a".repeat(64),
    createdAt: "2026-12-23T10:00:00.000Z",
    completedAt: "2026-12-23T10:00:05.000Z",
  };
  data.state = {
    latest: compiled,
    successful: compiled,
    exportIntegrity: {
      teamSize: 3,
      requiresAuthorshipVerification: true,
      authorshipVerified: false,
      checkId: null,
      snapshotId: "snap-1",
      sourceVersion: 2,
      pdfSha256: "a".repeat(64),
      blockingReason: "Co-author check pending.",
    },
  };
  const host = await render(workspace());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  // No permanent clutter banner above the PDF canvas
  expect(host.querySelector(".writing-pdf-integrity-banner")).toBeNull();
  const downloadBtn = [...host.querySelectorAll<HTMLButtonElement>(".writing-pdf-meta button")].find(node => node.textContent?.includes("Download PDF"))!;
  expect(downloadBtn.textContent).toContain("Draft");
  expect(downloadBtn.disabled).toBe(false);

  // Clicking Download PDF opens the just-in-time draft dialog with integrity CTA
  await act(async () => downloadBtn.click());
  expect(document.body.textContent).toContain("Download draft PDF");
  expect(document.body.textContent).toContain("Download watermarked draft");
  const verifyLink = document.body.querySelector<HTMLAnchorElement>('a[href="/projects/project/manuscripts/draft/integrity?snapshot=snap-1&panel=authors"]');
  expect(verifyLink).not.toBeNull();

  // Close draft dialog and trigger Export source -> opens source export warning dialog
  const cancelBtn = [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(node => node.textContent === "Cancel")!;
  await act(async () => cancelBtn.click());
  await act(async () => {
    button(host, "Manuscript actions").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  const exportItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(item => item.textContent?.includes("Export source"))!;
  await act(async () => exportItem.click());
  expect(document.body.textContent).toContain("Authorship is not verified yet");
  expect(document.body.textContent).toContain("Export source anyway (.zip)");
});

it("warns before downloading a verified anonymous PDF without calling it a draft", async () => {
  const sha = "b".repeat(64);
  const compiled = {
    id: "comp-2",
    snapshotId: "snap-2",
    sourceVersion: 3,
    engine: "pdflatex" as const,
    texLiveVersion: "2022" as const,
    toolchain: null,
    status: "SUCCESS" as const,
    diagnostics: "",
    checksum: sha,
    createdAt: "2026-12-23T10:00:00.000Z",
    completedAt: "2026-12-23T10:00:05.000Z",
  };
  data.state = {
    latest: compiled,
    successful: compiled,
    exportIntegrity: {
      teamSize: 3,
      requiresAuthorshipVerification: true,
      authorshipVerified: true,
      doubleBlind: true,
      checkId: "chk-1",
      snapshotId: "snap-2",
      sourceVersion: 3,
      pdfSha256: sha,
      blockingReason: null,
    },
  };
  const host = await render(workspace());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  const download = [...host.querySelectorAll<HTMLButtonElement>(".writing-pdf-meta button")].find(node => node.textContent?.includes("Download PDF"))!;
  for (let attempt = 0; download.disabled && attempt < 20; attempt++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  }
  expect(download.disabled).toBe(false);
  await act(async () => download.click());
  expect(document.body.textContent).toContain("LumiGap does not redact this information.");
  expect(document.body.textContent).not.toContain("Download watermarked draft");
});

it("shows compact verified pill in PDF bar opening SHA-256 verification dialog when team authorship is confirmed", async () => {
  const sha = "b".repeat(64);
  const compiled = {
    id: "comp-2",
    snapshotId: "snap-2",
    sourceVersion: 3,
    engine: "pdflatex" as const,
    texLiveVersion: "2022" as const,
    toolchain: null,
    status: "SUCCESS" as const,
    diagnostics: "",
    checksum: sha,
    createdAt: "2026-12-23T10:00:00.000Z",
    completedAt: "2026-12-23T10:00:05.000Z",
  };
  data.state = {
    latest: compiled,
    successful: compiled,
    exportIntegrity: {
      teamSize: 3,
      requiresAuthorshipVerification: true,
      authorshipVerified: true,
      checkId: "chk-1",
      snapshotId: "snap-2",
      sourceVersion: 3,
      pdfSha256: sha,
      blockingReason: null,
    },
  };
  const host = await render(workspace());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  const verifiedPill = host.querySelector<HTMLButtonElement>(".writing-pdf-status-pill.is-verified")!;
  expect(verifiedPill).not.toBeNull();
  await act(async () => verifiedPill.click());
  expect(document.body.textContent).toContain("Authorship verified · Clean PDF ready");
  expect(document.body.textContent).toContain(sha);
  const verifyLink = document.body.querySelector<HTMLAnchorElement>(`a[href="/verify-manuscript?sha256=${sha}"]`);
  expect(verifyLink).not.toBeNull();
});
