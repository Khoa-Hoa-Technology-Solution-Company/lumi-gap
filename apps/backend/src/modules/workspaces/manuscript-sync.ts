import * as Y from "yjs";
import { z } from "zod";
import { zipSync } from "fflate";
import { AppError } from "../../common/exceptions/app-error.js";
import { withWorkspace, workspaceEvent, jsonSnapshot, workspacePeople, workspacePerson } from "../projects/workspace-access.js";
import { readSourceZip, prepareFigure } from "./manuscript-import.js";
import { sourceDocument, sourceState, sourceText, hashBytes, validateDocument } from "./manuscript-source.js";
import { manuscriptEvents } from "./manuscript-events.js";
import { assertCanExportProjectSource, researchLedgerService } from "../audit/research-ledger.service.js";
import { manuscriptPath } from "./manuscript-source.js";
import { applyIncomingWriting, captureWritingChange, initialGithubWritingBaseline } from "./manuscript-writing.calculator.js";
import { githubSha } from "../github/github.schema.js";
import { verifyGithubManuscriptSource } from "./manuscript-github-source.js";
import { assertExclusiveGithubManuscriptScope, githubManuscriptScopeConflict } from "../github/github-manuscript-scope.js";

export const remoteBindingSchema = z.object({ repository: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,99}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/), branch: z.string().min(1).max(200).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/).refine(value => !value.includes("..") && value.split("/").every(part => part && !part.endsWith(".lock") && !part.endsWith("."))), head: z.string().regex(/^[a-f0-9]{40}$/), baseline: z.array(z.object({ path: z.string().min(1).max(240), sha: z.string().regex(/^[a-f0-9]{40}$/) }).strict()).max(200), isPrivate: z.boolean().optional(), direction: z.enum(["LINK", "PULL", "PUSH"]).optional(), expectedRevision: z.number().int().nonnegative(), expectedVersion: z.number().int().positive() }).strict();
export const unbindRemoteSchema = z.object({ expectedRevision: z.number().int().positive() }).strict();
export const syncBundleSchema = z.object({ mainFile: z.string().min(1).max(240), expectedVersion: z.coerce.number().int().positive(), clientKey: z.string().uuid(), remoteHead: githubSha.optional(), bindingRevision: z.coerce.number().int().positive().optional() }).strict()
  .refine(input => Boolean(input.remoteHead) === (input.bindingRevision !== undefined), "Provide the reviewed remote head and binding revision together");
const bundleSchema = z.object({ files: z.array(z.object({ path: z.string().min(1).max(240), content: z.string().max(7_000_000).regex(/^[A-Za-z0-9+/]*={0,2}$/) }).strict()).min(1).max(200) }).strict();
export const manuscriptSync = {
  async binding(project: string, actor: string, id: string) {
    return withWorkspace(project, actor, {}, async context => {
      if (!await context.tx.draftWorkspace.findFirst({ where: { id, projectId: project, writingMode: "LATEX", deletedAt: null } })) throw AppError.notFound("Manuscript not found");
      const row = await context.tx.manuscriptRemoteBinding.findUnique({ where: { workspaceId: id } });
      if (!row) return null;
      let isPrivate: boolean | null = null;
      if (context.tx.researchEvidenceEvent?.findFirst) {
        const latestBound = await context.tx.researchEvidenceEvent.findFirst({
          where: { projectId: project, resourceId: id, eventType: "MANUSCRIPT_REMOTE_BOUND" },
          orderBy: { createdAt: "desc" },
          select: { metadata: true },
        });
        const meta = (latestBound?.metadata ?? {}) as Record<string, unknown>;
        if (meta.repository === row.repository && typeof meta.isPrivate === "boolean") {
          isPrivate = meta.isPrivate;
        }
      }
      const scopeConflict = context.role === "OWNER" ? await githubManuscriptScopeConflict(context.tx, id, row.repository, row.branch) : undefined;
      return { ...row, isPrivate, scopeConflict };
    });
  },
  async bind(project: string, actor: string, id: string, input: z.infer<typeof remoteBindingSchema>, verifyProvider = false) {
    const paths = new Set<string>();
    for (const file of input.baseline) {
      manuscriptPath(file.path, "FOLDER");
      if (paths.has(file.path.toLowerCase())) throw AppError.badRequest("Duplicate baseline path");
      paths.add(file.path.toLowerCase());
    }
    const verified = verifyProvider ? await withWorkspace(project, actor, { write: true }, async context => {
      if (context.role !== "OWNER") throw AppError.forbidden("Only the project owner can manage GitHub synchronization");
      assertCanExportProjectSource(context.project, actor);
    }).then(() => verifyGithubManuscriptSource(project, actor, input)) : undefined;
    if (verified && (input.direction === "PULL" || input.direction === "PUSH" || input.baseline.length)) {
      const eligible = new Set(verified.sourceFiles);
      if (input.baseline.length !== eligible.size ||
          input.baseline.some(file => !eligible.has(file.path) || verified.blobs.get(file.path) !== file.sha)) {
        throw AppError.conflict("The reviewed baseline must match all supported GitHub source files");
      }
    }
    return withWorkspace(project, actor, { write: true }, async context => {
      if (context.role !== "OWNER") throw AppError.forbidden("Only the project owner can manage GitHub synchronization");
      assertCanExportProjectSource(context.project, actor);
      const isPrivate = verified?.isPrivate ?? input.isPrivate;
      if (context.project.visibility === "PRIVATE" && isPrivate === false) throw AppError.forbidden("Cannot export private project manuscript to a public repository");

      const draft = await context.tx.draftWorkspace.findFirst({ where: { id, projectId: project, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
      if (!draft) throw AppError.notFound("Writable manuscript not found");
      if (draft.attributionLockSnapshotId) throw AppError.conflict("Manuscript locked for authorship confirmation.");
      if (draft.version !== input.expectedVersion) throw AppError.conflict("Source changed. Inspect synchronization again.");
      const prior = await context.tx.manuscriptRemoteBinding.findUnique({ where: { workspaceId: id } });
      if ((prior?.revision ?? 0) !== input.expectedRevision) throw AppError.conflict("Another member updated the remote connection");
      await assertExclusiveGithubManuscriptScope(context.tx, id, input.repository, input.branch);
      const { expectedRevision: _revision, expectedVersion: _version, isPrivate: _priv, direction: _dir, ...data } = input;
      const row = await context.tx.manuscriptRemoteBinding.upsert({ where: { workspaceId: id }, create: { ...data, baseline: jsonSnapshot(data.baseline), workspaceId: id, updatedById: actor }, update: { ...data, baseline: jsonSnapshot(data.baseline), updatedById: actor, revision: { increment: 1 } } });
      await workspaceEvent(context, "MANUSCRIPT_REMOTE_BASELINE", "MANUSCRIPT", id, { repository: input.repository, branch: input.branch, head: input.head });
      await researchLedgerService.record({ tx: context.tx, projectId: project, actorId: actor, eventType: "MANUSCRIPT_REMOTE_BOUND", resourceKind: "MANUSCRIPT", resourceId: id, currentVersionRef: input.head, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { repository: input.repository, branch: input.branch, isPrivate: isPrivate ?? null, ...(input.direction ? { direction: input.direction } : {}) } });
      return row;
    });
  },
  async unbind(project: string, actor: string, id: string, input: z.infer<typeof unbindRemoteSchema>) {
    const result = await withWorkspace(project, actor, { write: true }, async context => {
      if (context.role !== "OWNER") throw AppError.forbidden("Only the project owner can manage GitHub synchronization");
      const draft = await context.tx.draftWorkspace.findFirst({ where: { id, projectId: project, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
      if (!draft) throw AppError.notFound("Writable manuscript not found");
      if (draft.attributionLockSnapshotId) throw AppError.conflict("Manuscript locked for authorship confirmation.");
      const existing = await context.tx.manuscriptRemoteBinding.findUnique({ where: { workspaceId: id } });
      if (!existing) throw AppError.notFound("Remote connection not found");
      if (existing.revision !== input.expectedRevision) throw AppError.conflict("Another member updated the remote connection");
      await context.tx.manuscriptRemoteBinding.delete({ where: { workspaceId: id } });
      await workspaceEvent(context, "MANUSCRIPT_REMOTE_UNBOUND", "MANUSCRIPT", id, { repository: existing.repository, branch: existing.branch });
      await researchLedgerService.record({ tx: context.tx, projectId: project, actorId: actor, eventType: "MANUSCRIPT_REMOTE_UNBOUND", resourceKind: "MANUSCRIPT", resourceId: id, currentVersionRef: existing.head, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { repository: existing.repository, branch: existing.branch } });
      return { unlinked: true };
    });
    manuscriptEvents.emit("changed", { projectId: project, manuscriptId: id });
    return result;
  },
  async apply(project: string, actor: string, id: string, input: z.infer<typeof syncBundleSchema>, bytes: Uint8Array) {
    const receipt = hashBytes(bytes), key = `manuscript:sync:${id}:${actor}:${input.clientKey}`;
    const replayReceipt = (event: { metadata: unknown; artifactVersion: number | null }, currentVersion: number) => {
      const saved = event.metadata as { checksum?: string; mainFile?: string; remoteHead?: string; bindingRevision?: number } | null;
      if (!saved || saved.checksum !== receipt || saved.mainFile !== input.mainFile || saved.remoteHead !== input.remoteHead || saved.bindingRevision !== input.bindingRevision) {
        throw AppError.conflict("Sync key already used");
      }
      if (event.artifactVersion !== currentVersion) throw AppError.conflict("Source changed after synchronization. Inspect the latest version.");
      return currentVersion;
    };
    const preflight = await withWorkspace(project, actor, { write: true }, async context => {
      if (context.role !== "OWNER") throw AppError.forbidden("Only the project owner can manage GitHub synchronization");
      assertCanExportProjectSource(context.project, actor);
      if (!input.remoteHead) return null;
      const draft = await context.tx.draftWorkspace.findFirst({ where: { id, projectId: project, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
      if (!draft) throw AppError.notFound("Writable manuscript not found");
      if (draft.attributionLockSnapshotId) throw AppError.conflict("Manuscript locked for authorship confirmation.");
      const prior = await context.tx.projectActivity.findFirst({ where: { projectId: project, idempotencyKey: key } });
      if (prior) return { appliedVersion: replayReceipt(prior, draft.version) };
      if (draft.version !== input.expectedVersion) throw AppError.conflict("Source changed. Inspect synchronization again.");
      const binding = await context.tx.manuscriptRemoteBinding.findUnique({ where: { workspaceId: id } });
      if (!binding || binding.revision !== input.bindingRevision) throw AppError.conflict("GitHub binding changed. Inspect synchronization again.");
      return { remote: { repository: binding.repository, branch: binding.branch, head: input.remoteHead } };
    });
    if (preflight?.appliedVersion !== undefined) return { version: preflight.appliedVersion };
    let value: unknown; try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { throw AppError.badRequest("Invalid sync bundle"); }
    const parsed = bundleSchema.safeParse(value); if (!parsed.success) throw AppError.badRequest("Invalid sync bundle");
    const archive: Record<string, Uint8Array> = Object.create(null);
    for (const file of parsed.data.files) {
      if (Object.hasOwn(archive, file.path)) throw AppError.badRequest("Duplicate file path");
      const content = Buffer.from(file.content, "base64");
      if (content.toString("base64") !== file.content) throw AppError.badRequest("Invalid source encoding");
      archive[file.path] = content;
    }
    const sources = readSourceZip(zipSync(archive), input.mainFile);
    if (sources.ignored.length) throw AppError.badRequest("Unsupported sync files");
    const remote = preflight?.remote;
    const verifiedSource = remote ? await verifyGithubManuscriptSource(project, actor, remote) : undefined;
    for (const file of sources.files) if (file.kind === "ASSET") { const clean = await prepareFigure(file.path, file.bytes); file.bytes = clean.bytes; file.mimeType = clean.mimeType; }
    if (sources.files.reduce((sum, file) => sum + file.bytes.length, 0) > 20_000_000 || sources.files.some(file => sources.files.some(parent => file !== parent && file.path.toLowerCase().startsWith(parent.path.toLowerCase() + "/")))) throw AppError.badRequest("Source path or size limit exceeded");
    const updates: Array<{ fileId: string; update: string; sequence: number; fileVersion: number }> = [];
    const result = await withWorkspace(project, actor, { write: true }, async context => {
      if (context.role !== "OWNER") throw AppError.forbidden("Only the project owner can manage GitHub synchronization");
      assertCanExportProjectSource(context.project, actor);

      const draft = await context.tx.draftWorkspace.findFirst({ where: { id, projectId: project, writingMode: "LATEX", archivedAt: null, deletedAt: null } });
      if (!draft) throw AppError.notFound("Writable manuscript not found");
      if (draft.attributionLockSnapshotId) throw AppError.conflict("Manuscript locked for authorship confirmation.");
      const prior = await context.tx.projectActivity.findFirst({ where: { projectId: project, idempotencyKey: key } });
      if (prior) return { version: replayReceipt(prior, draft.version) };
      if (draft.version !== input.expectedVersion) throw AppError.conflict("Source changed. Inspect synchronization again.");
      if (remote) {
        if (context.project.visibility === "PRIVATE" && verifiedSource?.isPrivate === false) {
          throw AppError.forbidden("Cannot synchronize a private project manuscript with a public repository");
        }
        const binding = await context.tx.manuscriptRemoteBinding.findUnique({ where: { workspaceId: id } });
        if (!binding || binding.revision !== input.bindingRevision || binding.repository !== remote.repository || binding.branch !== remote.branch) {
          throw AppError.conflict("GitHub binding changed. Inspect synchronization again.");
        }
        await assertExclusiveGithubManuscriptScope(context.tx, id, remote.repository, remote.branch);
      }
      const files = await context.tx.manuscriptFile.findMany({ where: { workspaceId: id, deletedAt: null } });
      const folders = files.filter(file => file.kind === "FOLDER");
      if (sources.files.length + folders.length > 200) throw AppError.badRequest("Manuscript file limit exceeded");
      if (folders.some(folder => sources.files.some(source => folder.path.toLowerCase().startsWith(source.path.toLowerCase() + "/")))) {
        throw AppError.conflict("Incoming source conflicts with a local folder");
      }
      // Preserve a complete recovery point before any incoming source changes.
      const saved = await context.tx.manuscriptSnapshot.findFirst({ where: { workspaceId: id, sourceVersion: draft.version } });
      if (!saved) throw AppError.conflict("Create a source snapshot before pulling remote changes");
      const names = new Set(sources.files.map(file => file.path.toLowerCase()));
      const oldByPath = new Map(files.map(file => [file.path.toLowerCase(), file]));
      const removedByContent = new Map<string, (typeof files)[number] | null>();
      for (const file of files) {
        if (file.kind !== "TEXT" || names.has(file.path.toLowerCase()) || !file.crdtState) continue;
        const contentHash = hashBytes(sourceText(file.crdtState));
        removedByContent.set(contentHash, removedByContent.has(contentHash) ? null : file);
      }
      const addedByContent = new Map<string, number>();
      for (const source of sources.files) {
        if (source.kind !== "TEXT" || oldByPath.has(source.path.toLowerCase())) continue;
        const contentHash = hashBytes(source.text!);
        addedByContent.set(contentHash, (addedByContent.get(contentHash) ?? 0) + 1);
      }
      const retained = new Set<string>();
      let changed = false;
      let mainFileId = "";
      for (const source of sources.files) {
        const contentHash = source.kind === "TEXT" ? hashBytes(source.text!) : "";
        const existing = oldByPath.get(source.path.toLowerCase()) ?? (addedByContent.get(contentHash) === 1 ? removedByContent.get(contentHash) : null);
        if (existing && existing.kind !== source.kind) throw AppError.conflict("File type conflict");
        const githubSource = source.kind === "TEXT" ? verifiedSource?.match(source.path, archive[source.path] ?? source.bytes) : undefined;
        let fileId: string;
        if (!existing) {
          const state = source.kind === "TEXT" ? sourceState(source.text!) : null;
          const created = await context.tx.manuscriptFile.create({ data: { workspaceId: id, path: source.path, kind: source.kind, crdtState: state, assetData: source.kind === "ASSET" ? new Uint8Array(source.bytes) : null, sizeBytes: source.bytes.length, checksum: hashBytes(state ?? source.bytes), mimeType: source.mimeType, createdById: actor, ...(state && githubSource ? { writingBaseline: jsonSnapshot(initialGithubWritingBaseline(state, githubSource)) } : {}) } });
          fileId = created.id;
          changed = true;
        } else {
          fileId = existing.id;
          retained.add(fileId);
          if (source.kind === "TEXT") {
            const doc = sourceDocument(existing.crdtState);
            try {
              const text = doc.getText("source"), vector = Y.encodeStateVector(doc);
              if (text.toString() !== source.text) {
                const before = sourceDocument(existing.crdtState);
                const writing = (() => {
                  try {
                    applyIncomingWriting(doc, source.text!);
                    return captureWritingChange(before, doc, null, existing.writingBaseline, githubSource);
                  } finally { before.destroy(); }
                })();
                const state = validateDocument(doc), update = new Uint8Array(Y.encodeStateAsUpdate(doc, vector));
                const saved = await context.tx.manuscriptFile.update({ where: { id: fileId }, data: { crdtState: state, checksum: hashBytes(state), sizeBytes: source.bytes.length, writingBaseline: jsonSnapshot(writing.baseline), sequence: { increment: 1 }, version: { increment: 1 } } });
                await context.tx.manuscriptUpdate.create({ data: { fileId, actorId: actor, clientSessionId: input.clientKey, clientSequence: 1, serverSequence: saved.sequence, update, checksum: hashBytes(update), writingSpans: jsonSnapshot(writing.spans) } });
                updates.push({ fileId, update: Buffer.from(update).toString("base64"), sequence: saved.sequence, fileVersion: saved.version });
                changed = true;
              }
            } finally { doc.destroy(); }
          } else if (hashBytes(source.bytes) !== existing.checksum) {
            await context.tx.manuscriptFile.update({ where: { id: fileId }, data: { assetData: new Uint8Array(source.bytes), checksum: hashBytes(source.bytes), sizeBytes: source.bytes.length, mimeType: source.mimeType, version: { increment: 1 } } });
            changed = true;
          }
          if (existing.path !== source.path) {
            await context.tx.manuscriptFile.update({ where: { id: fileId }, data: { path: source.path, version: { increment: 1 } } });
            changed = true;
          }
        }
        if (source.path === sources.mainFile) mainFileId = fileId;
      }
      for (const file of files) if (file.kind !== "FOLDER" && !retained.has(file.id)) {
        await context.tx.manuscriptFile.update({ where: { id: file.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
        changed = true;
      }
      const existingComments = await context.tx.projectDiscussion.findMany({ where: { projectId: project, targetKind: "MANUSCRIPT", targetId: id } });
      for (const comment of existingComments) {
        const ctx = (comment.context ?? {}) as Record<string, unknown>;
        if (ctx.fileId && typeof ctx.fileId === "string") {
          const fileRecord = files.find(f => f.id === ctx.fileId);
          const wasDeleted = fileRecord?.kind !== "FOLDER" && fileRecord && !retained.has(fileRecord.id);
          if (wasDeleted && !ctx.historicalSnapshotId) {
            await context.tx.projectDiscussion.update({
              where: { id: comment.id },
              data: { context: jsonSnapshot({ ...ctx, historicalSnapshotId: saved.id, originalPath: fileRecord.path }) },
            });
          }
        }
      }
      if (!changed && mainFileId === draft.mainFileId) return { version: draft.version };
      const row = await context.tx.draftWorkspace.update({ where: { id }, data: { mainFileId, version: { increment: 1 } } });
      const syncDetails = remote ? { repository: remote.repository, branch: remote.branch, remoteHead: remote.head, bindingRevision: input.bindingRevision } : {};
      await workspaceEvent(context, "MANUSCRIPT_REMOTE_APPLIED", "MANUSCRIPT", id, { version: row.version, checksum: receipt, mainFile: input.mainFile, snapshotId: saved.id, ...syncDetails }, key);
      await researchLedgerService.record({ tx: context.tx, projectId: project, actorId: actor, eventType: "MANUSCRIPT_REMOTE_APPLIED", resourceKind: "MANUSCRIPT", resourceId: id, checksumSha256: receipt, currentVersionRef: remote?.head, visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { mainFile: input.mainFile, snapshotId: saved.id, ...syncDetails } });
      return { version: row.version };
    });
    for (const update of updates) manuscriptEvents.emit("source", { projectId: project, manuscriptId: id, ...update });
    manuscriptEvents.emit("changed", { projectId: project, manuscriptId: id });
    return result;
  },
  async history(project: string, actor: string, id: string) {
    return withWorkspace(project, actor, {}, async context => {
      const draft = await context.tx.draftWorkspace.findFirst({ where: { id, projectId: project, writingMode: "LATEX", deletedAt: null } });
      if (!draft) throw AppError.notFound("Manuscript not found");
      const events = await context.tx.researchEvidenceEvent.findMany({
        where: {
          projectId: project,
          resourceId: id,
          OR: [
            { eventType: { in: ["MANUSCRIPT_REMOTE_BOUND", "MANUSCRIPT_REMOTE_UNBOUND", "MANUSCRIPT_REMOTE_APPLIED", "MANUSCRIPT_REMOTE_PUSH_FAILED"] } },
            { eventType: "MANUSCRIPT_SOURCE_EXPORTED", metadata: { path: ["direction"], equals: "PUSH" } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      const people = await workspacePeople(context.tx, events.map(e => e.actorId).filter(Boolean) as string[]);
      return events.map(event => ({
        id: event.id,
        eventType: event.eventType,
        currentVersionRef: event.currentVersionRef,
        createdAt: event.createdAt.toISOString(),
        actor: event.actorId ? workspacePerson(people, event.actorId) : null,
        metadata: (event.metadata ?? {}) as Record<string, unknown>,
      }));
    });
  },
};
