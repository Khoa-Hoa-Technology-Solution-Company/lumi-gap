import { beforeAll, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import * as Y from "yjs";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { manuscriptService as writing } from "../manuscript.service.js";
import { manuscriptAttributionService } from "../manuscript-attribution.service.js";
import { manuscriptWritingService as reports } from "../manuscript-writing.service.js";
import { manuscriptSuggestions } from "../manuscript-suggestions.js";
import { sourceDocument } from "../manuscript-source.js";
import { workContributionsService as work } from "../../projects/work-contributions.service.js";
import { contributionEvaluationService as evaluation } from "../../projects/contribution-evaluation.service.js";
import { allocationService } from "../../projects/allocation.service.js";
import { manuscriptSync } from "../manuscript-sync.js";
import { manuscriptRepository } from "../manuscript-repository.js";
import { projectService } from "../../projects/project.service.js";
import { sealGithubToken } from "../../github/github.crypto.js";
import { githubBrowserFixture } from "./github-browser-fixture.js";

const enabled = process.env.MANUSCRIPT_WRITING_INTEGRATION === "1" || process.env.STUDENT_AFFILIATION_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) throw new Error("Writing tests require an isolated _test database");
describe.skipIf(!enabled).sequential("retained writing in isolated PostgreSQL", () => {
  const db = getPrisma(); let owner: string, member: string, peer: string, outsider: string;
  beforeAll(async () => {
    const ids = [];
    for (const fullName of ["Writing Owner", "Writing Member", "Writing Peer", "Writing Outsider"]) {
      const row = await db.user.create({ data: { fullName, email: `retained-writing-${randomUUID()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: row.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" } }); ids.push(row.id);
    }
    [owner, member, peer, outsider] = ids as [string, string, string, string];
  });
  async function fixture() {
    const project = await createProjectFixture({ data: { title: "Retained writing test", ownerId: owner, status: "ACTIVE", createdAt: new Date(Date.now() - 86400000) } });
    await db.projectMember.createMany({ data: [member, peer].map(userId => ({ projectId: project.id, userId })) });
    const manuscript = await writing.create(project.id, owner, { title: "Writing attribution study", template: "BLANK", documentType: "RESEARCH_PAPER", description: "", clientKey: randomUUID() });
    const file = (await writing.detail(project.id, owner, manuscript.id)).mainFileId!;
    return { project: project.id, id: manuscript.id, file };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  it("retains the draft on failed review and clears it only when the reviewed snapshot is locked", async () => {
    const f = await fixture();
    const { id } = await writing.snapshot(f.project, owner, f.id, { label: "Preview", clientKey: randomUUID(), minimumSequences: {} });
    const draft = {
      proposedAuthors: [{ userId: owner, order: 1, displayName: "Writing Owner", corresponding: true,
        creditRoles: ["SOFTWARE" as const], email: "owner@example.org", affiliation: "Example University" }],
      acknowledgements: [], omittedContributors: [],
      publicationPolicy: { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
    };
    const { revision } = await writing.attributionDraft(f.project, owner, f.id, { draft, expectedRevision: 0 });
    const send = () => manuscriptAttributionService.saveAttributionCheck(f.project, owner, f.id, id,
      { ...draft, expectedVersion: 0, expectedDraftRevision: revision });
    await expect(send()).rejects.toMatchObject({ statusCode: 409 });
    expect((await writing.attributionDraft(f.project, owner, f.id)).draft).toMatchObject(draft);
    const pdfData = Buffer.from("%PDF-1.4\nSynthetic document\n%%EOF");
    await db.manuscriptCompilation.create({ data: { snapshotId: id, requestedById: owner, status: "SUCCESS",
      pdfData, checksum: createHash("sha256").update(pdfData).digest("hex"), toolchain: "Fixture", completedAt: new Date() } });
    const sent = await send();
    expect(sent.attributionLockSnapshotId).toBe(id);
    expect(sent.decisions).toContainEqual(expect.objectContaining({ userId: owner, decision: "CONFIRM" }));
    expect(await writing.attributionDraft(f.project, owner, f.id)).toEqual({ revision: 2, draft: null });
    await expect(writing.attributionDraft(f.project, owner, f.id, { draft, expectedRevision: 2 })).rejects.toMatchObject({ statusCode: 409 });
    await manuscriptAttributionService.reopenAttribution(f.project, owner, f.id, sent.checkId!);
    const reopened = await manuscriptAttributionService.getAttributionCheck(f.project, owner, f.id, id);
    expect(reopened.inheritedDraft?.proposedAuthors[0]?.userId).toBe(owner);
    expect(reopened.decisions).toEqual([]);
  });
  it("keeps incomplete authorship private, rejects stale edits and never changes the source version", async () => {
    const f = await fixture();
    const read = (actor = owner) => writing.attributionDraft(f.project, actor, f.id);
    const draft = {
      proposedAuthors: [{ userId: owner, order: 1, creditRoles: [], email: "unfinished", rationale: "" }],
      acknowledgements: [], omittedContributors: [{ userId: member, justification: "" }],
      publicationPolicy: { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
    };
    const save = (expectedRevision: number, actor = owner) =>
      writing.attributionDraft(f.project, actor, f.id, { draft, expectedRevision });
    const before = await writing.detail(f.project, owner, f.id);
    expect(await read()).toEqual({ revision: 0, draft: null });
    await expect(save(0, member)).rejects.toMatchObject({ statusCode: 403 });
    const results = await Promise.allSettled([save(0), save(0)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await read()).toEqual({ revision: 1, draft });
    await expect(read(member)).rejects.toMatchObject({ statusCode: 403 });
    await expect(save(0)).rejects.toMatchObject({ statusCode: 409 });
    await writing.attributionDraft(f.project, owner, f.id, { draft: null, expectedRevision: 1 });
    expect(await read()).toEqual({ revision: 2, draft: null });
    await expect(save(1)).rejects.toMatchObject({ statusCode: 409 });
    expect((await writing.detail(f.project, owner, f.id)).version).toBe(before.version);
  });
  it("updates linked author files atomically and rejects stale previews and non-owners", async () => {
    const f = await fixture();
    for (const path of ["authors.tex", "thanks.tex"]) {
      await writing.createFile(f.project, owner, f.id, { path, kind: "TEXT", content: "Original", clientKey: randomUUID() });
    }
    const load = () => writing.authorLayoutSources(f.project, owner, f.id);
    const before = await load();
    const patches = ["authors.tex", "thanks.tex"].map(path => ({ path, edits: [{ from: 0, to: 8, insert: "Updated" }] }));
    const apply = (actor: string, changes = patches) =>
      writing.applyAuthorLayout(f.project, actor, f.id, { version: before.version, patches: changes });
    await expect(writing.authorLayoutSources(f.project, member, f.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(apply(member)).rejects.toMatchObject({ statusCode: 403 });
    await expect(apply(owner, [patches[0]!, { path: "thanks.tex", edits: [{ from: 0, to: 90, insert: "" }] }]))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(await load()).toEqual(before);
    expect(await apply(owner)).toEqual({ updatedFiles: 2 });
    const after = await load();
    expect(after.files.filter(file => file.text === "Updated")).toHaveLength(2);
    await expect(apply(owner)).rejects.toMatchObject({ statusCode: 409 });
    expect(await load()).toEqual(after);
  });
  async function edit(f: Fixture, actor: string, update: (text: Y.Text) => void) {
    const saved = await writing.fileContent(f.project, actor, f.id, f.file), doc = sourceDocument(Buffer.from(saved.state!, "base64")), vector = Y.encodeStateVector(doc);
    update(doc.getText("source"));
    const input = { clientSessionId: randomUUID(), clientSequence: 1, update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64") }; doc.destroy();
    await writing.applyUpdate(f.project, actor, f.id, f.file, input); return input;
  }
  async function ownerText(f: Fixture) { await edit(f, owner, text => { text.delete(0, text.length); text.insert(0, "\\begin{document}\nalpha beta gamma\n\\end{document}"); }); }
  async function calculate(f: Fixture) {
    const snapshot = await writing.snapshot(f.project, owner, f.id, { label: "Writing checkpoint", clientKey: randomUUID(), minimumSequences: {}, reuseUnchanged: true });
    const run = await reports.request(f.project, owner, f.id, snapshot.id); await reports.process(run.id);
    return reports.get(f.project, owner, f.id, run.id);
  }
  it("persists authenticated provenance, calculates 60/40, replays idempotently and freezes completed reports", async () => {
    const f = await fixture(); await ownerText(f);
    const update = await edit(f, member, text => text.insert(text.toString().indexOf("\\end{document}"), "delta epsilon "));
    await writing.applyUpdate(f.project, member, f.id, f.file, update);
    const report = await calculate(f);
    expect(report.status).toBe("COMPLETED"); expect(report.result?.totalWords).toBe(5); expect(report.result?.unknownWordUnits).toBe(0);
    expect(report.result?.members.find(m => m.userId === owner)?.suggestedBasisPoints).toBe(6000);
    expect(report.result?.members.find(m => m.userId === member)?.suggestedBasisPoints).toBe(4000);
    expect(await reports.request(f.project, owner, f.id, report.snapshotId)).toEqual(report);
    await reports.process(report.id);
    await expect(db.manuscriptWritingReport.update({ where: { id: report.id }, data: { inputHash: "0".repeat(64) } })).rejects.toThrow();
    await edit(f, member, text => text.insert(text.toString().indexOf("\\end{document}"), "zeta "));
    const old = await reports.get(f.project, owner, f.id, report.id); expect(old.isStale).toBe(true); expect(old.result).toEqual(report.result);
    const next = await calculate(f); expect(next.id).not.toBe(report.id); expect(next.result?.members.find(m => m.userId === owner)?.suggestedBasisPoints).toBe(5000);
  });
  it("records an accepted suggestion for its proposer and preserves original text through snapshot restoration", async () => {
    const f = await fixture(); await ownerText(f);
    const source = await writing.fileContent(f.project, owner, f.id, f.file), doc = sourceDocument(Buffer.from(source.state!, "base64"));
    const from = doc.getText("source").toString().indexOf("beta"); doc.destroy();
    const suggestion = await manuscriptSuggestions.create(f.project, member, f.id, { fileId: f.file, sourceSequence: source.sequence, from, to: from + 4, original: "beta", replacement: "new beta", note: "Clarify the retained writing example", clientKey: randomUUID() });
    await manuscriptSuggestions.resolve(f.project, owner, f.id, suggestion.id, "ACCEPTED", 1);
    const report = await calculate(f);
    expect(report.result?.members.find(m => m.userId === owner)?.retainedWordUnits).toBe(3000);
    expect(report.result?.members.find(m => m.userId === member)?.retainedWordUnits).toBe(1000);
    const restored = await writing.restore(f.project, owner, f.id, report.snapshotId, { title: "Restored writing study", clientKey: randomUUID() });
    const clone = { project: f.project, id: restored.id, file: (await writing.detail(f.project, owner, restored.id)).mainFileId! };
    expect((await calculate(clone)).result?.members).toEqual(report.result?.members);
  });
  it("retains the original writer after another account deletes and restores the prose", async () => {
    const f = await fixture(); await ownerText(f);
    await edit(f, member, text => { const start = text.toString().indexOf("alpha"); text.delete(start, "alpha beta gamma".length); });
    await edit(f, member, text => text.insert(text.toString().indexOf("\\end{document}"), "alpha beta gamma"));
    const report = await calculate(f);
    expect(report.result?.members.map(m => [m.userId, m.retainedWordUnits])).toEqual([[owner, 3000]]);
  });
  it("can calculate writing even when a snapshot cannot retain more than 200 comments", async () => {
    const f = await fixture(); await ownerText(f);
    await db.projectDiscussion.createMany({ data: Array.from({ length: 201 }, (_, i) => ({ projectId: f.project, targetKind: "MANUSCRIPT", targetId: f.id, authorId: owner, title: `Comment ${i}`, body: "Team discussion retained independently from writing measurements", clientKey: randomUUID() })) });
    const report = await calculate(f);
    expect(report.result?.attributedWordUnits).toBe(3000);
    const snapshot = await db.manuscriptSnapshot.findUniqueOrThrow({ where: { id: report.snapshotId } });
    expect(snapshot.collaborationState).toBeNull(); expect(snapshot.writingState).toBeTruthy();
  });
  it("keeps template/imported text unknown and rejects former, outsider and cross-project report access", async () => {
    const f = await fixture(), other = await fixture();
    const imported = await writing.createFile(f.project, owner, f.id, { path: "imported.tex", kind: "TEXT", content: "Imported unknown words", clientKey: randomUUID() });
    await edit(f, owner, text => text.insert(text.toString().indexOf("\\end{document}"), "\\input{imported}\n"));
    const report = await calculate(f);
    expect(report.result?.totalWords).toBe(3); expect(report.result?.unknownWordUnits).toBe(3000); expect(report.result?.members).toEqual([]);
    expect(report.result?.files.some(file => file.id === imported.id)).toBe(true);
    await expect(reports.contributionDraft(f.project, owner, f.id, report.id)).rejects.toMatchObject({ statusCode: 409 });
    await expect(reports.get(f.project, outsider, f.id, report.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(reports.get(other.project, owner, other.id, report.id)).rejects.toMatchObject({ statusCode: 404 });
    await db.projectMember.update({ where: { projectId_userId: { projectId: f.project, userId: member } }, data: { status: "REMOVED" } });
    await expect(reports.get(f.project, member, f.id, report.id)).rejects.toMatchObject({ statusCode: 404 });
  });
  it("serves the saved file ranges only to members with the current source sequence", async () => {
    const f = await fixture(); await ownerText(f);
    const saved = await writing.fileContent(f.project, owner, f.id, f.file);
    const preview = await writing.githubSyncPreview(f.project, owner, f.id);
    expect(preview).toMatchObject({ mainFile: "main.tex" });
    expect(await db.manuscriptSnapshot.count({ where: { workspaceId: f.id } })).toBe(0);
    await expect(writing.githubSyncPreview(f.project, member, f.id)).rejects.toMatchObject({ statusCode: 403 });
    const inline = await reports.fileAttribution(f.project, member, f.id, f.file, saved.sequence);
    expect(inline.ranges).toEqual(expect.arrayContaining([expect.objectContaining({ origin: { kind: "MEMBER", userId: owner, name: "Writing Owner" } })]));
    await expect(reports.fileAttribution(f.project, outsider, f.id, f.file, saved.sequence)).rejects.toMatchObject({ statusCode: 404 });
    await edit(f, member, text => text.insert(text.toString().indexOf("gamma"), "delta "));
    await expect(reports.fileAttribution(f.project, owner, f.id, f.file, saved.sequence)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("blocks overlapping branch bindings and keeps a legacy overlap visible to its owner", async () => {
    const first = await fixture(), second = await fixture();
    const repository = `team/paper-${randomUUID()}`, head = "a".repeat(40);
    const options = (name: string, branch: string) => ({ repository: name, branch, head, baseline: [], expectedRevision: 0, expectedVersion: 1, isPrivate: true });
    await manuscriptSync.bind(first.project, owner, first.id, options(repository, "main"));
    await expect(manuscriptSync.bind(second.project, owner, second.id, options(repository.toUpperCase(), "main"))).rejects.toMatchObject({ statusCode: 409, details: { reason: "GITHUB_BINDING_OVERLAP" } });
    await manuscriptSync.bind(second.project, owner, second.id, options(repository, "review"));
    await db.manuscriptRemoteBinding.update({ where: { workspaceId: second.id }, data: { branch: "main" } });
    expect(await manuscriptSync.binding(first.project, owner, first.id)).toMatchObject({ scopeConflict: true, branch: "main" });
    expect((await manuscriptSync.binding(first.project, member, first.id))?.scopeConflict).toBeUndefined();
  });
  it("imports verified GitHub writing as external and retains the binding across ownership transfer", async () => {
    const f = await fixture(), repository = `test-org/import-${randomUUID()}`;
    const token = `synthetic-${randomUUID()}`, provider = githubBrowserFixture(repository, token);
    const content = "\\documentclass{article}\n\\begin{document}\nImported research text.\n\\end{document}";
    provider.externalChange("main.tex", content);
    await db.githubConnection.upsert({ where: { userId: owner }, create: { userId: owner, login: "audit-owner", encryptedAccessToken: sealGithubToken(token, owner) }, update: { encryptedAccessToken: sealGithubToken(token, owner), expiresAt: null } });
    const source = { repository, branch: "main", head: provider.head };
    vi.stubGlobal("fetch", provider.fetcher);
    try {
      const bytes = Buffer.from(JSON.stringify({ files: [{ path: "main.tex", content: Buffer.from(content).toString("base64") }] }));
      const imported = await manuscriptRepository.import(f.project, owner, { ...source, title: "Fixture GitHub import", mainFile: "main.tex", clientKey: randomUUID() }, bytes);
      const beforeLink = await calculate({ project: f.project, id: imported.id, file: imported.mainFileId! });
      expect(beforeLink.result).toMatchObject({ totalWords: 3, attributedWordUnits: 0, externalWordUnits: 3000, members: [] });
      expect(await manuscriptSync.binding(f.project, owner, imported.id)).toBeNull();
      const input = { ...source, baseline: [], expectedRevision: 0, expectedVersion: imported.version, direction: "LINK" as const };
      const binding = await manuscriptSync.bind(f.project, owner, imported.id, input, true);
      await projectService.transferOwnership(f.project, member, owner);
      expect(await manuscriptSync.binding(f.project, member, imported.id)).toMatchObject({ repository, head: provider.head, revision: binding.revision });
      expect((await writing.detail(f.project, member, imported.id)).mainFileId).toBe(imported.mainFileId);
      await expect(manuscriptSync.bind(f.project, owner, imported.id, { ...input, expectedRevision: binding.revision }, true)).rejects.toMatchObject({ statusCode: 403 });
      await expect(manuscriptSync.bind(f.project, member, imported.id, { ...input, expectedRevision: binding.revision }, true)).rejects.toMatchObject({ statusCode: 403, message: "Connect GitHub before synchronizing" });
    } finally { vi.unstubAllGlobals(); }
  });
  it("keeps the file ID and writing attribution for an unambiguous synchronized rename", async () => {
    const f = await fixture(); await ownerText(f);
    const before = await calculate(f);
    const { files } = await writing.detail(f.project, owner, f.id);
    const state = await writing.fileContent(f.project, owner, f.id, f.file);
    const doc = sourceDocument(Buffer.from(state.state!, "base64"));
    const content = Buffer.from(doc.getText("source").toString()).toString("base64");
    doc.destroy();
    const bundle = Buffer.from(JSON.stringify({ files: [{ path: "paper.tex", content }] }));
    await manuscriptSync.apply(f.project, owner, f.id, { mainFile: "paper.tex", expectedVersion: before.sourceVersion, clientKey: randomUUID() }, bundle);
    const after = await calculate(f);
    expect(files.find(file => file.id === f.file)?.path).toBe("main.tex");
    expect(after.result?.files[0]).toMatchObject({ id: f.file, path: "paper.tex", totalWords: 3, unknownWordUnits: 0 });
    expect(after.result?.members).toEqual(before.result?.members);
  });
  it("preserves a local empty folder when the GitHub file bundle has no entry for it", async () => {
    const f = await fixture(); await ownerText(f);
    const folder = await writing.createFile(f.project, owner, f.id, { path: "interviews", kind: "FOLDER", content: "", clientKey: randomUUID() });
    const checkpoint = await calculate(f);
    const content = Buffer.from("\\documentclass{article}\n\\begin{document}\nalpha beta gamma delta\n\\end{document}").toString("base64");
    const bytes = Buffer.from(JSON.stringify({ files: [{ path: "main.tex", content }] }));
    await manuscriptSync.apply(f.project, owner, f.id, { mainFile: "main.tex", expectedVersion: checkpoint.sourceVersion, clientKey: randomUUID() }, bytes);
    expect((await writing.detail(f.project, owner, f.id)).files).toEqual(expect.arrayContaining([expect.objectContaining({ id: folder.id, kind: "FOLDER" })]));
  });
  it("serializes two different sync requests against the same source revision", async () => {
    const f = await fixture(); await ownerText(f);
    const checkpoint = await calculate(f);
    const results = await Promise.allSettled(["one", "two"].map(word => {
      const bytes = Buffer.from(JSON.stringify({ files: [{ path: "main.tex", content: Buffer.from(`\\begin{document}\nalpha beta gamma ${word}\n\\end{document}`).toString("base64") }] }));
      return manuscriptSync.apply(f.project, owner, f.id, { mainFile: "main.tex", expectedVersion: checkpoint.sourceVersion, clientKey: randomUUID() }, bytes);
    }));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find(result => result.status === "rejected")?.reason).toMatchObject({ statusCode: 409 });
    expect((await writing.detail(f.project, owner, f.id)).version).toBe(checkpoint.sourceVersion + 1);
  });
  it("creates only a draft, attaches immutable writing evidence to a confirmed evaluation, and blocks duplicate manuscript scoring", async () => {
    const f = await fixture(); await ownerText(f);
    await edit(f, member, text => text.insert(text.toString().indexOf("\\end{document}"), "delta epsilon "));
    const report = await calculate(f);
    const contribution = await reports.contributionDraft(f.project, owner, f.id, report.id, { scope: { fileId: f.file } });
    expect(contribution.status).toBe("DRAFT"); expect(contribution.evidenceRefs).toEqual([{ kind: "MANUSCRIPT", id: f.id }, { kind: "MANUSCRIPT_SNAPSHOT", id: report.snapshotId }]);
    expect(contribution.writingEvidence).toMatchObject({ reportId: report.id, snapshotId: report.snapshotId, fileId: f.file, inputHash: report.inputHash });
    expect(contribution.participants.every(person => person.roles.length === 0)).toBe(true);
    await expect(work.detail(f.project, member, contribution.id)).rejects.toMatchObject({ statusCode: 404 });
    expect((await reports.contributionDraft(f.project, owner, f.id, report.id)).id).toBe(contribution.id);
    await expect(reports.contributionDraft(f.project, member, f.id, report.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(await db.contributionOutcomeEvaluation.count({ where: { projectId: f.project } })).toBe(0);
    await expect(work.submit(f.project, owner, contribution.id, contribution.version)).rejects.toMatchObject({ statusCode: 400 });
    const edited = await work.save(f.project, owner, {
      title: contribution.title, description: contribution.description, workDate: contribution.workDate,
      category: contribution.category, source: contribution.source, evidence: contribution.evidence, evidenceRefs: contribution.evidenceRefs,
      participants: contribution.participants.map(person => ({ userId: person.userId, roles: person.userId === owner ? ["WRITING_ORIGINAL_DRAFT"] : ["WRITING_REVIEW_EDITING"] })),
      expectedVersion: contribution.version, correctionReason: "Confirmed the roles for this writing evidence.",
    }, contribution.id);
    await work.submit(f.project, owner, contribution.id, edited.version);
    await work.review(f.project, member, contribution.id, { expectedVersion: edited.version, decision: "ACKNOWLEDGE", note: "Confirmed recorded writing in this version" });
    await work.review(f.project, peer, contribution.id, { expectedVersion: edited.version, decision: "ACCEPT", note: "Reviewed retained manuscript writing evidence" });
    const rule = await evaluation.createRule(f.project, owner, { title: "Writing scope weights", rationale: "Team confirms the scope and participation separately", defaultWeight: 1, maxWeight: 100, clientKey: randomUUID() });
    const input = { ruleId: rule.id, clientKey: randomUUID(), outcomeKey: "WRITING-01", expectedVersion: 0, contributionIds: [contribution.id], weight: 10, rationale: "Confirmed writing scope using retained prose as a starting suggestion", retrospectiveWeight: true, participation: report.result!.members.map(m => ({ userId: m.userId, basisPoints: m.suggestedBasisPoints! })), writingReportId: report.id };
    const proposed = await evaluation.propose(f.project, owner, input);
    expect(proposed.payload.writingReference?.inputHash).toBe(report.inputHash); expect(proposed.decisions).toHaveLength(0);
    const period = await allocationService.createPeriod(f.project, owner, { title: "After recorded writing", description: "A period that omits the earlier writing activity", scope: "Manuscript writing effort in the selected period", periodStart: new Date(new Date(report.result!.recordedThrough!).getTime() + 1).toISOString(), periodEnd: new Date().toISOString(), clientKey: randomUUID() });
    const board = await evaluation.board(f.project, owner, { periodId: period.id, page: 1, pageSize: 20 });
    expect(board.items[0]?.reasons).toContain("SOURCE_OUTSIDE_PERIOD");
    const second = await work.save(f.project, owner, { title: "Duplicate manuscript writing result", description: "Another record claiming the same complete writing outcome", source: "WORKSPACE", workDate: new Date().toISOString(), participants: contribution.participants.map(p => ({ userId: p.userId, roles: p.roles })), evidence: contribution.evidence, evidenceRefs: contribution.evidenceRefs, clientKey: randomUUID() });
    await work.submit(f.project, owner, second.id, 1);
    await expect(evaluation.propose(f.project, owner, { ...input, outcomeKey: "WRITING-02", clientKey: randomUUID(), contributionIds: [second.id] })).rejects.toMatchObject({ statusCode: 409 });
    const missingEvidence = await work.save(f.project, owner, { title: "No snapshot reference", description: "An otherwise valid work record without the writing snapshot", source: "MANUAL", workDate: new Date().toISOString(), participants: contribution.participants.map(p => ({ userId: p.userId, roles: p.roles })), evidence: "Meeting notes available for discussion", evidenceRefs: [], clientKey: randomUUID() });
    await work.submit(f.project, owner, missingEvidence.id, 1);
    await expect(evaluation.propose(f.project, owner, { ...input, outcomeKey: "WRITING-03", clientKey: randomUUID(), contributionIds: [missingEvidence.id] })).rejects.toMatchObject({ statusCode: 400 });
  });
});
