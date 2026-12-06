import { beforeEach, expect, it, vi } from "vitest";
import { withWorkspace, type WorkspaceContext } from "../../projects/workspace-access.js";
import { manuscriptSync } from "../manuscript-sync.js";
import * as Y from "yjs";
import { hashBytes, sourceDocument, sourceState } from "../manuscript-source.js";
import { calculateRetainedWriting, captureWritingChange, type WritingSpan } from "../manuscript-writing.calculator.js";
import { githubService } from "../../github/github.service.js";
import { createHash } from "node:crypto";

vi.mock("../../projects/workspace-access.js", async original => ({
  ...await original<typeof import("../../projects/workspace-access.js")>(), withWorkspace: vi.fn(), workspaceEvent: vi.fn(),
}));
vi.mock("../../audit/research-ledger.service.js", () => ({ assertCanExportProjectSource: vi.fn(), researchLedgerService: { record: vi.fn() } }));
vi.mock("../../github/github.service.js", () => ({ githubService: { request: vi.fn() } }));
const findDraft = vi.fn(), findBinding = vi.fn(), saveBinding = vi.fn(), deleteBinding = vi.fn(), findActivity = vi.fn();
let role: WorkspaceContext["role"] = "MEMBER";
beforeEach(() => {
  vi.clearAllMocks(); role = "MEMBER";
  findDraft.mockResolvedValue({ id: "draft", version: 4 }); findBinding.mockResolvedValue(null); saveBinding.mockResolvedValue({ revision: 1 });
  findActivity.mockResolvedValue(null);
  vi.mocked(withWorkspace).mockImplementation(async (_project, _actor, _options, run) => run({ role, project: { id: "project", visibility: "PUBLIC" }, actorId: "actor", tx: {
    $queryRaw: vi.fn().mockResolvedValue([{ conflict: false }]),
    draftWorkspace: { findFirst: findDraft }, manuscriptRemoteBinding: { findUnique: findBinding, upsert: saveBinding, delete: deleteBinding },
    projectActivity: { findFirst: findActivity },
  } } as unknown as WorkspaceContext));
});
const input = { repository: "team/paper", branch: "main", head: "a".repeat(40), baseline: [], expectedRevision: 0, expectedVersion: 4 };
it("denies a writing member's binding change before touching the manuscript or binding", async () => {
  await expect(manuscriptSync.bind("project", "actor", "draft", input)).rejects.toMatchObject({ statusCode: 403 });
  expect(findDraft).not.toHaveBeenCalled(); expect(saveBinding).not.toHaveBeenCalled();
});
it("allows the owner to bind with the existing revision and source-version checks", async () => {
  role = "OWNER";
  await expect(manuscriptSync.bind("project", "actor", "draft", input)).resolves.toEqual({ revision: 1 });
  expect(saveBinding).toHaveBeenCalledOnce();
});
it("rejects a sync baseline that omits an eligible file from the reviewed GitHub tree", async () => {
  role = "OWNER";
  const sha = "b".repeat(40);
  vi.mocked(githubService.request).mockResolvedValueOnce({ private: true })
    .mockResolvedValueOnce({ object: { sha: input.head } }).mockResolvedValueOnce({ tree: { sha } })
    .mockResolvedValueOnce({ truncated: false, tree: ["main.tex", "methods.tex", "README.md"].map(path => ({ path, sha, type: "blob", mode: "100644" })) });
  await expect(manuscriptSync.bind("project", "actor", "draft", { ...input, direction: "PULL", baseline: [{ path: "main.tex", sha }] }, true))
    .rejects.toMatchObject({ statusCode: 409 });
  expect(saveBinding).not.toHaveBeenCalled();
});
it("never returns a newer collaborator revision for an old sync receipt", async () => {
  role = "OWNER";
  const bundle = Buffer.from("{}");
  findDraft.mockResolvedValue({ id: "draft", version: 6 });
  findActivity.mockResolvedValue({ artifactVersion: 5, metadata: { checksum: hashBytes(bundle), mainFile: "main.tex", remoteHead: input.head, bindingRevision: 1 } });
  await expect(manuscriptSync.apply("project", "actor", "draft", { mainFile: "main.tex", expectedVersion: 4, clientKey: "key", remoteHead: input.head, bindingRevision: 1 }, bundle))
    .rejects.toMatchObject({ statusCode: 409 });
  expect(githubService.request).not.toHaveBeenCalled();
});
it("denies a member's source synchronization before processing a bundle", async () => {
  await expect(manuscriptSync.apply("project", "actor", "draft", { mainFile: "main.tex", expectedVersion: 4, clientKey: "key" }, new Uint8Array())).rejects.toMatchObject({ statusCode: 403 });
  expect(findDraft).not.toHaveBeenCalled();
});
it("rechecks ownership in the write transaction after processing incoming source", async () => {
  const original = vi.mocked(withWorkspace).getMockImplementation()!;
  let calls = 0;
  vi.mocked(withWorkspace).mockImplementation(async (...args) => {
    role = calls++ === 0 ? "OWNER" : "MEMBER";
    return original(...args);
  });
  const bytes = Buffer.from(JSON.stringify({ files: [{ path: "main.tex", content: Buffer.from("\\documentclass{article}\n\\begin{document}Research\\end{document}").toString("base64") }] }));
  await expect(manuscriptSync.apply("project", "actor", "draft", { mainFile: "main.tex", expectedVersion: 4, clientKey: "key" }, bytes)).rejects.toMatchObject({ statusCode: 403 });
  expect(calls).toBe(2); expect(findDraft).not.toHaveBeenCalled();
});
it("allows only the owner to unlink a manuscript binding with revision checking", async () => {
  findBinding.mockResolvedValue({ workspaceId: "draft", repository: "team/paper", branch: "main", head: "a".repeat(40), revision: 2 });
  await expect(manuscriptSync.unbind("project", "actor", "draft", { expectedRevision: 2 })).rejects.toMatchObject({ statusCode: 403 });
  expect(deleteBinding).not.toHaveBeenCalled();
  role = "OWNER";
  await expect(manuscriptSync.unbind("project", "actor", "draft", { expectedRevision: 1 })).rejects.toMatchObject({ statusCode: 409 });
  expect(deleteBinding).not.toHaveBeenCalled();
  await expect(manuscriptSync.unbind("project", "actor", "draft", { expectedRevision: 2 })).resolves.toEqual({ unlinked: true });
  expect(deleteBinding).toHaveBeenCalledWith({ where: { workspaceId: "draft" } });
});

it.each([[false, false, false], [true, false, false], [true, true, false], [true, true, true]])("preserves local writing during remote insertion (split: %s, verified: %s, recurring middle words: %s)", async (split, verified, repeated) => {
  const doc = sourceDocument(sourceState("\\documentclass{article}\n\\begin{document}\n"));
  const spans: WritingSpan[] = [];
  const words = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix}${index}`).join(" ");
  for (const [actor, count] of [["a", 500], ["b", 300], ["c", 200]] as const) {
    const before = sourceDocument(Y.encodeStateAsUpdate(doc));
    doc.getText("source").insert(doc.getText("source").length, (repeated && actor === "b" ? ["b0", ...Array.from({ length: count - 1 }, () => "method")].join(" ") : words(actor, count)) + "\n");
    spans.push(...captureWritingChange(before, doc, actor, null).spans);
    before.destroy();
  }
  doc.getText("source").insert(doc.getText("source").length, "\\end{document}");
  const original = doc.getText("source").toString();
  const incoming = split
    ? original.replace("b0 ", words("remote", 125) + " b0 ").replace("c0 ", words("imported", 125) + " c0 ")
    : original.replace("\\end{document}", words("remote", 250) + "\n\\end{document}");
  const oldState = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  const head = "a".repeat(40), tree = "b".repeat(40);
  if (verified) {
    const blob = createHash("sha1").update(`blob ${Buffer.byteLength(incoming)}\0`).update(incoming).digest("hex");
    vi.mocked(githubService.request).mockResolvedValueOnce({ private: true }).mockResolvedValueOnce({ object: { sha: head } })
      .mockResolvedValueOnce({ tree: { sha: tree } }).mockResolvedValueOnce({ truncated: false, tree: [{ path: "main.tex", sha: blob, type: "blob", mode: "100644" }] });
  }

  const updateFile = vi.fn(async ({ data }) => ({ ...data, sequence: 8, version: 8 }));
  const recordUpdate = vi.fn();
  vi.mocked(withWorkspace).mockImplementation(async (_project, _actor, _options, run) => run({
    role: "OWNER", project: { id: "project", visibility: "PRIVATE" }, actorId: "a", tx: {
      $queryRaw: async () => [{ conflict: false }],
      manuscriptRemoteBinding: { findUnique: async () => ({ repository: "team/paper", branch: "main", revision: 1 }) },
      draftWorkspace: { findFirst: async () => ({ id: "draft", version: 4, mainFileId: "file" }), update: async () => ({ version: 5 }) },
      projectActivity: { findFirst: async () => null },
      manuscriptFile: { findMany: async () => [{ id: "file", path: "main.tex", kind: "TEXT", crdtState: oldState, writingBaseline: null }], update: updateFile },
      manuscriptSnapshot: { findFirst: async () => ({ id: "snapshot" }) },
      projectDiscussion: { findMany: async () => [] }, manuscriptUpdate: { create: recordUpdate },
    },
  } as unknown as WorkspaceContext));
  const bundle = Buffer.from(JSON.stringify({ files: [{ path: "main.tex", content: Buffer.from(incoming).toString("base64") }] }));
  await manuscriptSync.apply("project", "a", "draft", { mainFile: "main.tex", expectedVersion: 4, clientKey: "key", ...(verified ? { remoteHead: head, bindingRevision: 1 } : {}) }, bundle);
  const state = updateFile.mock.calls[0]![0].data.crdtState as Uint8Array;
  const result = calculateRetainedWriting([{ id: "file", path: "main.tex", state, spans: [...spans, ...(recordUpdate.mock.calls[0]![0].data.writingSpans ?? [])] }], new Map());
  expect(result.members.map(member => [member.userId, member.retainedWordUnits])).toEqual([["a", 500000], ["b", 300000], ["c", 200000]]);
  expect(result).toMatchObject({ totalWords: 1250, unknownWordUnits: verified ? 0 : 250000, externalWordUnits: verified ? 250000 : 0, coverageBasisPoints: 8000, sourceCoverageBasisPoints: verified ? 10000 : 8000 });
  if (verified) {
    expect(githubService.request).toHaveBeenNthCalledWith(1, "a", expect.objectContaining({ projectId: "project", repository: "team/paper" }));
    expect(recordUpdate.mock.calls[0]![0].data.writingSpans).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: { kind: "GITHUB", repository: "team/paper", branch: "main", commitSha: head, path: "main.tex", syncActorId: "a" } }),
    ]));
  }
  expect(recordUpdate.mock.calls[0]![0].data.actorId).toBe("a");
});
