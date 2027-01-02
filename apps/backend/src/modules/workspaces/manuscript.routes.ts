import { Router } from "express";
import { mountManuscriptIntegrityRoutes } from "./manuscript-integrity.routes.js";
import multer from "multer";
import { z } from "zod";
import { requireAuth } from "../../common/middleware/auth.js";
import { requireResearchWorkflow } from "../authorization/authorization.middleware.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { tokenService } from "../auth/token.service.js";
import { manuscriptService } from "./manuscript.service.js";
import { sourceText, hashBytes } from "./manuscript-source.js";
import { assertCanExportProjectSource, researchLedgerService } from "../audit/research-ledger.service.js";
import {
  manuscriptAttributionService,
  linkAttributionWorkSchema,
  attributionDraftSchema,
  saveManuscriptAttributionSchema,
  manuscriptAttributionDecisionSchema,
  manuscriptAttributionRemindSchema,
  manuscriptAttributionClarificationReplySchema,
  manuscriptAttributionResolveBlockerSchema,
} from "./manuscript-attribution.service.js";
import { decodeSource } from "./manuscript-import.js";
import { manuscriptAiService } from "./manuscript-ai.service.js";
import { manuscriptSuggestions } from "./manuscript-suggestions.js";
import { manuscriptEvents } from "./manuscript.service.js";
import { compilerSettingsSchema, suggestionSchema } from "./dto/manuscript.schema.js";
import { importRepositorySchema, manuscriptRepository } from "./manuscript-repository.js";
import { manuscriptSync, remoteBindingSchema, syncBundleSchema, unbindRemoteSchema } from "./manuscript-sync.js";
import { manuscriptAiSchema } from "./dto/manuscript-ai.schema.js";
import { manuscriptPdfImport, pdfImportSchema } from "./manuscript-pdf-import.js";
import { manuscriptWritingService } from "./manuscript-writing.service.js";
import { manuscriptContributionsService } from "./manuscript-contributions.service.js";
import { manuscriptResearchSourcesService, researchSourcesQuerySchema, adoptEvidenceSchema } from "./manuscript-research-sources.service.js";
import { writingReportSchema, writingReportPageSchema, writingContributionDraftSchema, manuscriptContributionsQuerySchema } from "./dto/manuscript.schema.js";
import { withWorkspace } from "../projects/workspace-access.js";
import { verifyManuscriptPdfBySha256 } from "./manuscript-export-integrity.js";
import { manuscriptParams, createManuscriptSchema, createFileSchema, changeFileSchema, snapshotSchema, commentSchema, snapshotQuery, restoreSchema, compileSchema, importManuscriptSchema, manuscriptLifecycleActionSchema } from "./dto/manuscript.schema.js";

export const manuscriptVerifyRouter: Router = Router();
const verifyLimiter = createRateLimiter("manuscripts:verify-pdf", { windowMs: 60000, max: 30 });
manuscriptVerifyRouter.get("/verify-pdf", verifyLimiter, validate(z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/i, "Provide a valid 64-character SHA-256 hex digest") }), "query"), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ success: true, data: await verifyManuscriptPdfBySha256(String(req.query.sha256)) });
});

export const manuscriptRouter: Router = Router({ mergeParams: true });
manuscriptRouter.use(requireAuth, requireResearchWorkflow, validate(manuscriptParams, "params"));
manuscriptRouter.use((_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
const writes = createRateLimiter("manuscripts:writes", { windowMs: 60000, max: 90 });
const uploads = createRateLimiter("manuscripts:uploads", { windowMs: 60000, max: 10 });
const compiles = createRateLimiter("manuscripts:compiles", { windowMs: 60000, max: 10 });
const aiWrites = createRateLimiter("manuscripts:ai", { windowMs: 60000, max: 10 });
const writingReports = createRateLimiter("manuscripts:writing-reports", { windowMs: 60000, max: 10 });
const writingAttribution = createRateLimiter("manuscripts:writing-attribution", { windowMs: 60000, max: 30 });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5_000_000, files: 1, fields: 3, fieldSize: 300 } });
const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5_000_000, files: 1, fields: 4, fieldSize: 300 } });
const archiveUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10_000_000, files: 1, fields: 3, fieldSize: 300 } });
const bundleUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10_000_000, files: 1, fields: 6, fieldSize: 300 } });
const pdfConversions = createRateLimiter("manuscripts:pdf-conversions", { windowMs: 600000, max: 3 });
// Resolve public project and account IDs before persistence or collaboration tickets.
// Services still authorize the actor and scope every manuscript operation to this project.
const ids = async (req: { params: Record<string, unknown>; user?: { sub: string } }) => {
  const parsed = parseDatabaseId(String(req.params.projectId));
  if (!parsed) throw AppError.badRequest("Invalid identifier");
  const project = parsed.kind === "uuid" ? parsed.value : (await getPrisma().project.findFirst({ where: { legacyMongoId: parsed.value, deletedAt: null }, select: { id: true } }))?.id;
  if (!project) throw AppError.notFound("Project not found");
  if (parsed.kind === "uuid") {
    const active = await getPrisma().project.findFirst({ where: { id: project, deletedAt: null }, select: { id: true } });
    if (!active) throw AppError.notFound("Project not found");
  }
  const account = parseDatabaseId(req.user!.sub);
  if (!account) throw AppError.unauthorized("Invalid account identifier");
  const actor = account.kind === "uuid" ? account.value : (await getPrisma().user.findUnique({ where: { legacyMongoId: account.value }, select: { id: true } }))?.id;
  if (!actor) throw AppError.unauthorized("Account not found");
  return { project, actor, id: String(req.params.id) };
};
mountManuscriptIntegrityRoutes(manuscriptRouter, ids, writes);
manuscriptRouter.get("/", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.list(a.project, a.actor) }); });
manuscriptRouter.get("/trash", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.listDeleted(a.project, a.actor) }); });
manuscriptRouter.post("/", writes, validate(createManuscriptSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptService.create(a.project, a.actor, req.body) }); });
manuscriptRouter.post("/import", uploads, async (req, _res, next) => { const a = await ids(req); await manuscriptService.list(a.project, a.actor); next(); }, archiveUpload.single("archive"), validate(importManuscriptSchema), async (req, res) => {
  if (!req.file) throw AppError.badRequest("Choose a source ZIP"); const a = await ids(req);
  res.status(201).json({ success: true, data: await manuscriptService.importZip(a.project, a.actor, req.body, req.file.buffer) });
});
manuscriptRouter.post("/import-bundle", uploads, async (req, _res, next) => { const a = await ids(req); await manuscriptService.list(a.project, a.actor); next(); }, bundleUpload.single("bundle"), validate(importRepositorySchema), async (req, res) => {
  if (!req.file) throw AppError.badRequest("Choose a source bundle"); const a = await ids(req);
  res.status(201).json({ success: true, data: await manuscriptRepository.import(a.project, a.actor, req.body, req.file.buffer) });
});
manuscriptRouter.post("/pdf-imports", pdfConversions, async (req, _res, next) => {
  const a = await ids(req); await withWorkspace(a.project, a.actor, { write: true }, async () => { }); next();
}, pdfUpload.single("pdf"), validate(pdfImportSchema), async (req, res) => {
  const a = await ids(req); if (!req.file) throw AppError.badRequest("Choose a PDF no larger than 5 MB");
  res.status(202).json({ success: true, data: await manuscriptPdfImport.create(a.project, a.actor, req.body, req.file.buffer) });
});
const pdfImportParams = z.object({ conversionId: z.string().regex(/^[a-f0-9]{64}$/) }).passthrough();
manuscriptRouter.get("/pdf-imports/:conversionId", validate(pdfImportParams, "params"), async (req, res) => {
  const a = await ids(req); res.json({ success: true, data: await manuscriptPdfImport.get(a.project, a.actor, String(req.params.conversionId)) });
});
manuscriptRouter.get("/pdf-imports/:conversionId/pdf", validate(pdfImportParams, "params"), async (req, res) => {
  const a = await ids(req); const pdf = await manuscriptPdfImport.previewPdf(a.project, a.actor, String(req.params.conversionId));
  res.setHeader("Content-Disposition", 'attachment; filename="converted-preview.pdf"');
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type("application/pdf").send(pdf);
});
manuscriptRouter.post("/pdf-imports/:conversionId/accept", writes, validate(pdfImportParams, "params"), validate(z.object({}).strict()), async (req, res) => {
  const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptPdfImport.accept(a.project, a.actor, String(req.params.conversionId)) });
});
manuscriptRouter.use("/:id", validate(manuscriptParams, "params"));
manuscriptRouter.get("/:id", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.detail(a.project, a.actor, a.id) }); });
manuscriptRouter.delete("/:id", writes, validate(manuscriptLifecycleActionSchema), async (req, res) => { const a = await ids(req); const data = req.body.reason ? await manuscriptService.remove(a.project, a.actor, a.id, req.body.expectedVersion, req.body.reason) : await manuscriptService.remove(a.project, a.actor, a.id, req.body.expectedVersion); res.json({ success: true, data }); });
manuscriptRouter.post("/:id/archive", writes, validate(manuscriptParams, "params"), validate(manuscriptLifecycleActionSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.setArchived(a.project, a.actor, a.id, req.body.expectedVersion, true, req.body.reason) }); });
manuscriptRouter.post("/:id/unarchive", writes, validate(manuscriptParams, "params"), validate(manuscriptLifecycleActionSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.setArchived(a.project, a.actor, a.id, req.body.expectedVersion, false, req.body.reason) }); });
manuscriptRouter.post("/:id/restore-trash", writes, validate(manuscriptParams, "params"), validate(manuscriptLifecycleActionSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.restoreDeleted(a.project, a.actor, a.id, req.body.expectedVersion, req.body.reason) }); });
manuscriptRouter.delete("/:id/trash", writes, validate(manuscriptParams, "params"), validate(manuscriptLifecycleActionSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.purgeDeleted(a.project, a.actor, a.id, req.body.expectedVersion, req.body.reason) }); });
manuscriptRouter.get("/:id/remote", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptSync.binding(a.project, a.actor, a.id) }); });
manuscriptRouter.get("/:id/remote-history", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptSync.history(a.project, a.actor, a.id) }); });
manuscriptRouter.put("/:id/remote", writes, validate(remoteBindingSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptSync.bind(a.project, a.actor, a.id, req.body, true) }); });
manuscriptRouter.delete("/:id/remote", writes, validate(unbindRemoteSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptSync.unbind(a.project, a.actor, a.id, req.body) }); });
manuscriptRouter.post("/:id/sync-source", uploads, async (req, _res, next) => { const a = await ids(req); if (!(await manuscriptService.detail(a.project, a.actor, a.id)).canManageGithub) throw AppError.forbidden("Only the project owner can manage GitHub synchronization"); next(); }, bundleUpload.single("bundle"), validate(syncBundleSchema), async (req, res) => { const a = await ids(req); if (!req.file) throw AppError.badRequest("Choose a source bundle"); res.json({ success: true, data: await manuscriptSync.apply(a.project, a.actor, a.id, req.body, req.file.buffer) }); });
manuscriptRouter.patch("/:id/compiler-settings", writes, validate(compilerSettingsSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.compilerSettings(a.project, a.actor, a.id, req.body) }); });
manuscriptRouter.get("/:id/context", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.context(a.project, a.actor, a.id) }); });
manuscriptRouter.get("/:id/research-sources", validate(researchSourcesQuerySchema, "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptResearchSourcesService.list(a.project, a.actor, a.id, req.query) }); });
manuscriptRouter.post("/:id/research-sources/adopt", writes, validate(adoptEvidenceSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptResearchSourcesService.adopt(a.project, a.actor, a.id, req.body) }); });
manuscriptRouter.get("/:id/contributions", validate(manuscriptContributionsQuerySchema, "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptContributionsService.summary(a.project, a.actor, a.id, req.query as { memberId?: string; fileId?: string }) }); });
manuscriptRouter.get("/:id/files/:fileId/writing-attribution", writingAttribution,
  validate(z.object({ fileId: z.string().uuid() }).passthrough(), "params"),
  validate(z.object({ sequence: z.coerce.number().int().nonnegative().max(2147483647) }).strict(), "query"),
  async (req, res) => {
    const a = await ids(req);
    const data = await manuscriptWritingService.fileAttribution(a.project, a.actor, a.id, String(req.params.fileId), Number(req.query.sequence));
    res.json({ success: true, data });
  });
manuscriptRouter.post("/:id/writing-reports", writingReports, validate(writingReportSchema), async (req, res) => { const a = await ids(req); res.status(202).json({ success: true, data: await manuscriptWritingService.request(a.project, a.actor, a.id, req.body.snapshotId) }); });
manuscriptRouter.get("/:id/writing-reports", validate(writingReportPageSchema, "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptWritingService.list(a.project, a.actor, a.id, Number(req.query.page)) }); });
const reportParams = z.object({ reportId: z.string().uuid() }).passthrough();
manuscriptRouter.get("/:id/writing-reports/:reportId", validate(reportParams, "params"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptWritingService.get(a.project, a.actor, a.id, String(req.params.reportId)) }); });
manuscriptRouter.post("/:id/writing-reports/:reportId/contribution", writes, validate(reportParams, "params"), validate(writingContributionDraftSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptWritingService.contributionDraft(a.project, a.actor, a.id, String(req.params.reportId), req.body) }); });
manuscriptRouter.get("/:id/suggestions", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptSuggestions.list(a.project, a.actor, a.id) }); });
manuscriptRouter.post("/:id/suggestions", writes, validate(suggestionSchema), async (req, res) => { const a = await ids(req); const data = await manuscriptSuggestions.create(a.project, a.actor, a.id, req.body); res.status(201).json({ success: true, data }); });
manuscriptRouter.patch("/:id/suggestions/:suggestionId", writes, validate(z.object({ suggestionId: z.string().uuid() }).passthrough(), "params"), validate(z.object({ expectedRevision: z.number().int().positive().max(2147483646), replacement: z.string().max(100000) }).strict()), async (req, res) => {
  const a = await ids(req), data = await manuscriptSuggestions.update(a.project, a.actor, a.id, String(req.params.suggestionId), req.body);
  res.json({ success: true, data });
});
manuscriptRouter.post("/:id/suggestions/:suggestionId/resolve", writes, validate(z.object({ suggestionId: z.string().uuid() }).passthrough(), "params"), validate(z.object({ status: z.enum(["ACCEPTED", "REJECTED"]), expectedRevision: z.number().int().positive() }).strict()), async (req, res) => {
  const a = await ids(req), data = await manuscriptSuggestions.resolve(a.project, a.actor, a.id, String(req.params.suggestionId), req.body.status, req.body.expectedRevision);
  if (data.source) manuscriptEvents.emit("source", { projectId: a.project, manuscriptId: a.id, ...data.source });
  manuscriptEvents.emit("changed", { projectId: a.project, manuscriptId: a.id });
  res.json({ success: true, data: { id: data.id } });
});
manuscriptRouter.get("/:id/search", validate(z.object({ q: z.string().min(2).max(200), caseSensitive: z.enum(["true", "false"]).optional() }).strict(), "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.search(a.project, a.actor, a.id, String(req.query.q), req.query.caseSensitive === "true") }); });
manuscriptRouter.post("/:id/ai", aiWrites, validate(manuscriptAiSchema), async (req, res) => { const a = await ids(req); res.status(202).json({ success: true, data: await manuscriptAiService.create(a.project, a.actor, a.id, req.body) }); });
manuscriptRouter.get("/:id/ai/:runId", validate(z.object({ runId: z.string().uuid() }).passthrough(), "params"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptAiService.get(a.project, a.actor, a.id, String(req.params.runId)) }); });
manuscriptRouter.delete("/:id/ai/:runId", aiWrites, validate(z.object({ runId: z.string().uuid() }).passthrough(), "params"), async (req, res) => { const a = await ids(req); await manuscriptAiService.cancel(a.project, a.actor, a.id, String(req.params.runId)); res.json({ success: true, data: null }); });
manuscriptRouter.post(
  "/:id/citations",
  writes,
  validate(
    z.object({
      paperId: z.string().uuid(),
      requireIncluded: z.boolean().optional(),
      citationPurpose: z.enum(["APPROVED", "EXCLUDED_REFERENCE"]).optional(),
      exceptionReason: z.string().trim().max(1000).optional(),
    }).strict(),
  ),
  async (req, res) => {
    const a = await ids(req);
    res.json({
      success: true,
      data: await manuscriptService.insertCitation(a.project, a.actor, a.id, req.body.paperId, {
        requireIncluded: req.body.requireIncluded,
        citationPurpose: req.body.citationPurpose,
        exceptionReason: req.body.exceptionReason,
      }),
    });
  },
);
manuscriptRouter.get("/:id/mentors", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.mentors(a.project, a.actor, a.id) }); });
manuscriptRouter.post("/:id/files", writes, validate(createFileSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptService.createFile(a.project, a.actor, a.id, req.body) }); });
manuscriptRouter.post("/:id/files/upload", uploads, async (req, _res, next) => { const a = await ids(req); const draft = await manuscriptService.detail(a.project, a.actor, a.id); if (!draft.canWrite) throw AppError.forbidden("This manuscript is read-only"); next(); }, upload.single("source"), validate(z.object({ path: z.string().min(1).max(240), clientKey: z.string().uuid() }).strict()), async (req, res) => {
  if (!req.file) throw AppError.badRequest("Choose a source file"); const a = await ids(req);
  res.status(201).json({ success: true, data: await manuscriptService.createFile(a.project, a.actor, a.id, { ...req.body, kind: "TEXT", content: decodeSource(req.file.buffer) }) });
});
manuscriptRouter.patch("/:id/files/:fileId", writes, validate(manuscriptParams, "params"), validate(changeFileSchema), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.changeFile(a.project, a.actor, a.id, String(req.params.fileId), req.body) }); });
manuscriptRouter.post("/:id/assets", uploads, async (req, _res, next) => { const a = await ids(req); const draft = await manuscriptService.detail(a.project, a.actor, a.id); if (!draft.canWrite) throw AppError.forbidden("This manuscript is read-only"); next(); }, upload.single("asset"), validate(z.object({ path: z.string().max(240), replaceId: z.string().uuid().optional(), expectedVersion: z.coerce.number().int().positive().optional() }).strict()), async (req, res) => {
  if (!req.file) throw AppError.badRequest("Choose an image asset"); const a = await ids(req);
  res.status(201).json({ success: true, data: await manuscriptService.asset(a.project, a.actor, a.id, { ...req.body, data: req.file.buffer.toString("base64") }) });
});
manuscriptRouter.get("/:id/files/:fileId", validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); const { data: _bytes, ...data } = await manuscriptService.fileContent(a.project, a.actor, a.id, String(req.params.fileId)); res.setHeader("Cache-Control", "no-store"); res.json({ success: true, data }); });
manuscriptRouter.get("/:id/files/:fileId/download", validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); const file = await manuscriptService.fileContent(a.project, a.actor, a.id, String(req.params.fileId)); const proj = await getPrisma().project.findUniqueOrThrow({ where: { id: a.project }, select: { id: true, ownerId: true, exportPolicy: true } }); assertCanExportProjectSource(proj, a.actor); const bytes = file.kind === "TEXT" && file.state ? Buffer.from(sourceText(Buffer.from(file.state, "base64")), "utf8") : file.data ? Buffer.from(file.data) : null; if (!bytes) throw AppError.notFound("File not found"); await researchLedgerService.record({ projectId: a.project, actorId: a.actor, eventType: "MANUSCRIPT_FILE_DOWNLOADED", resourceKind: "MANUSCRIPT_FILE", resourceId: file.id, checksumSha256: hashBytes(bytes), visibility: "PROJECT_TEAM", retentionClass: "SECURITY_AUDIT", metadata: { manuscriptId: a.id, path: file.path, kind: file.kind, byteSize: bytes.length } }); res.set({ "Cache-Control": "private, no-store", "Content-Type": file.kind === "TEXT" ? "text/plain; charset=utf-8" : file.mimeType ?? "application/octet-stream", "Content-Disposition": `attachment; filename="${file.path.split("/").pop()}"`, "X-Content-Type-Options": "nosniff" }).send(bytes); });
manuscriptRouter.post("/:id/files/:fileId/ticket", writes, validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); const file = await manuscriptService.fileContent(a.project, a.actor, a.id, String(req.params.fileId)); if (file.kind !== "TEXT") throw AppError.badRequest("Choose a source file"); const ticket = tokenService.signPurposeToken({ actorId: a.actor, projectId: a.project, manuscriptId: a.id, fileId: file.id, sessionId: req.user!.sessionId }, "manuscript-room", "5m"); res.setHeader("Cache-Control", "no-store"); res.json({ success: true, data: { ticket } }); });
manuscriptRouter.get("/:id/snapshots", async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.snapshots(a.project, a.actor, a.id) }); });
manuscriptRouter.post("/:id/snapshots", writes, validate(snapshotSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptService.snapshot(a.project, a.actor, a.id, req.body) }); });
manuscriptRouter.get("/:id/snapshots/:snapshotId", validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); res.setHeader("Cache-Control", "no-store"); res.json({ success: true, data: await manuscriptService.viewSnapshot(a.project, a.actor, a.id, String(req.params.snapshotId)) }); });
manuscriptRouter.get("/:id/snapshots/:snapshotId/source-bundle", validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptRepository.source(a.project, a.actor, a.id, String(req.params.snapshotId)) }); });
manuscriptRouter.get("/:id/sync-preview", writes, async (req, res) => {
  const a = await ids(req);
  res.json({ success: true, data: await manuscriptRepository.preview(a.project, a.actor, a.id) });
});
manuscriptRouter.post("/:id/snapshots/:snapshotId/restore", writes, validate(manuscriptParams, "params"), validate(restoreSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptService.restore(a.project, a.actor, a.id, String(req.params.snapshotId), req.body) }); });
manuscriptRouter.get("/:id/attribution-draft", validate(manuscriptParams, "params"), async (req, res) => {
  const a = await ids(req);
  res.set("Cache-Control", "private, no-store").json({ success: true, data: await manuscriptService.attributionDraft(a.project, a.actor, a.id) });
});
manuscriptRouter.put("/:id/attribution-draft", writes, validate(manuscriptParams, "params"), validate(attributionDraftSchema), async (req, res) => {
  const a = await ids(req);
  res.json({ success: true, data: await manuscriptService.attributionDraft(a.project, a.actor, a.id, req.body) });
});
manuscriptRouter.get("/:id/snapshots/:snapshotId/attribution-check", validate(manuscriptParams, "params"), async (req, res) => {
  const a = await ids(req);
  const rawCheckId = typeof req.query.checkId === "string" ? req.query.checkId : undefined;
  const checkId = rawCheckId && z.string().uuid().safeParse(rawCheckId).success ? rawCheckId : undefined;
  res.json({ success: true, data: await manuscriptAttributionService.getAttributionCheck(a.project, a.actor, a.id, String(req.params.snapshotId), checkId) });
});
manuscriptRouter.get("/:id/snapshots/:snapshotId/credit-statement", validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptAttributionService.statement(a.project, a.actor, a.id, String(req.params.snapshotId)) }); });
manuscriptRouter.get("/:id/snapshots/:snapshotId/attribution-document", validate(manuscriptParams, "params"), async (req, res) => { const a = await ids(req); const bytes = await manuscriptAttributionService.reviewPdf(a.project, a.actor, a.id, String(req.params.snapshotId)); res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="attribution-review.pdf"', "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" }).send(Buffer.from(bytes)); });
manuscriptRouter.post("/:id/snapshots/:snapshotId/attribution-check", writes, validate(manuscriptParams, "params"), validate(saveManuscriptAttributionSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptAttributionService.saveAttributionCheck(a.project, a.actor, a.id, String(req.params.snapshotId), req.body) }); });
manuscriptRouter.put("/:id/snapshots/:snapshotId/attribution-work", writes, validate(manuscriptParams.extend({ snapshotId: z.string().uuid() }), "params"), validate(linkAttributionWorkSchema), async (req, res) => {
  const a = await ids(req);
  res.setHeader("Cache-Control", "no-store");
  res.json({ success: true, data: await manuscriptAttributionService.linkWorkContribution(a.project, a.actor, a.id, String(req.params.snapshotId), req.body) });
});
const authorLayoutSchema = z.object({
  version: z.number().int().positive(),
  patches: z.array(z.object({
    path: z.string().min(1).max(240),
    edits: z.array(z.object({
      from: z.number().int().nonnegative(), to: z.number().int().nonnegative(), insert: z.string().max(500_000),
    }).strict()).min(1).max(1000),
  }).strict()).min(1).max(3),
}).strict();
manuscriptRouter.get("/:id/author-layout", writes, validate(manuscriptParams, "params"), async (req, res) => {
  const a = await ids(req);
  res.setHeader("Cache-Control", "no-store");
  res.json({ success: true, data: await manuscriptService.authorLayoutSources(a.project, a.actor, a.id) });
});
manuscriptRouter.post("/:id/author-layout", writes, validate(manuscriptParams, "params"), validate(authorLayoutSchema), async (req, res) => {
  const a = await ids(req);
  res.json({ success: true, data: await manuscriptService.applyAuthorLayout(a.project, a.actor, a.id, req.body) });
});
const applyAttributionLatexSchema = z.object({
  authorNames: z.array(z.string().trim().min(1).max(200)).min(1).max(200),
  acknowledgements: z.array(z.object({ name: z.string().trim().min(1).max(200), contributionSummary: z.string().trim().max(1000).optional().default("") }).strict()).max(200).optional().default([]),
  declaration: saveManuscriptAttributionSchema.optional(),
}).strict();
manuscriptRouter.post("/:id/apply-attribution-latex", writes, validate(manuscriptParams, "params"), validate(applyAttributionLatexSchema), async (req, res) => {
  const a = await ids(req);
  res.status(201).json({ success: true, data: await manuscriptService.applyAttributionLatex(a.project, a.actor, a.id, req.body) });
});
const checkDecisionParams = manuscriptParams.extend({ checkId: z.string().uuid() });
manuscriptRouter.post("/:id/attribution-checks/:checkId/reopen", writes, validate(checkDecisionParams, "params"), async (req, res) => {
  const a = await ids(req);
  res.json({ success: true, data: await manuscriptAttributionService.reopenAttribution(a.project, a.actor, a.id, String(req.params.checkId)) });
});
manuscriptRouter.post("/:id/attribution-checks/:checkId/decisions", writes, validate(checkDecisionParams, "params"), validate(manuscriptAttributionDecisionSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptAttributionService.decideAttributionCheck(a.project, a.actor, a.id, String(req.params.checkId), req.body) }); });
manuscriptRouter.post("/:id/attribution-checks/:checkId/remind", writes, validate(checkDecisionParams, "params"), validate(manuscriptAttributionRemindSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptAttributionService.remindAttributionParticipant(a.project, a.actor, a.id, String(req.params.checkId), req.body) }); });
manuscriptRouter.post("/:id/attribution-checks/:checkId/clarification-reply", writes, validate(checkDecisionParams, "params"), validate(manuscriptAttributionClarificationReplySchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptAttributionService.replyToClarification(a.project, a.actor, a.id, String(req.params.checkId), req.body) }); });
manuscriptRouter.post("/:id/attribution-checks/:checkId/resolve-blocker", writes, validate(checkDecisionParams, "params"), validate(manuscriptAttributionResolveBlockerSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptAttributionService.resolveAttributionBlocker(a.project, a.actor, a.id, String(req.params.checkId), req.body) }); });
manuscriptRouter.post("/:id/snapshots/:snapshotId/publish", writes, validate(manuscriptParams, "params"), validate(z.object({ authorIds: z.array(z.string().uuid()).min(1).max(200) }).strict()), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.publish(a.project, a.actor, a.id, String(req.params.snapshotId), req.body.authorIds) }); });
manuscriptRouter.post("/:id/snapshots/:snapshotId/compile", compiles, validate(manuscriptParams, "params"), validate(compileSchema), async (req, res) => { const a = await ids(req); res.status(202).json({ success: true, data: await manuscriptService.compile(a.project, a.actor, a.id, String(req.params.snapshotId), req.body.engine, req.body.texLiveVersion) }); });
manuscriptRouter.get("/:id/compilations", validate(snapshotQuery, "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.compilations(a.project, a.actor, a.id, req.query.snapshotId as string | undefined, req.query.compilationId as string | undefined) }); });
manuscriptRouter.get("/:id/compilations/:compilationId/pdf", validate(manuscriptParams, "params"), async (req, res) => {
  const a = await ids(req);
  if (req.query.download === "1") {
    const result = await manuscriptService.compilationPdfDownload(a.project, a.actor, a.id, String(req.params.compilationId));
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${result.authorshipStatus === "UNVERIFIED_DRAFT" ? "manuscript-draft.pdf" : "manuscript.pdf"}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "X-LumiGap-Authorship-Status": result.authorshipStatus,
      "X-LumiGap-Pdf-Sha256": result.sha256,
      "Access-Control-Expose-Headers": "X-LumiGap-Authorship-Status, X-LumiGap-Pdf-Sha256",
    }).send(Buffer.from(result.bytes));
    return;
  }
  const bytes = await manuscriptService.compilationPdf(a.project, a.actor, a.id, String(req.params.compilationId));
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="manuscript.pdf"', "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox" }).send(Buffer.from(bytes));
});
manuscriptRouter.post("/:id/compilations/:compilationId/synctex", writes, validate(manuscriptParams, "params"), validate(z.discriminatedUnion("direction", [z.object({ direction: z.literal("forward"), path: z.string().min(1).max(240), line: z.number().int().min(1).max(500000) }).strict(), z.object({ direction: z.literal("inverse"), page: z.number().int().min(1).max(10000), x: z.number().min(0).max(20000), y: z.number().min(0).max(20000) }).strict()])), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.syncTex(a.project, a.actor, a.id, String(req.params.compilationId), req.body) }); });
manuscriptRouter.get("/:id/export", validate(snapshotQuery, "query"), async (req, res) => { const a = await ids(req); const zip = await manuscriptService.export(a.project, a.actor, a.id, req.query.snapshotId as string | undefined); res.set({ "Cache-Control": "private, no-store", "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="manuscript-source.zip"' }).send(Buffer.from(zip)); });
manuscriptRouter.get("/:id/comments", validate(snapshotQuery, "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.comments(a.project, a.actor, a.id, req.query.snapshotId as string | undefined) }); });
manuscriptRouter.get("/:id/comment-pages", validate(snapshotQuery.extend({ cursor: z.string().uuid().optional() }).strict(), "query"), async (req, res) => { const a = await ids(req); res.json({ success: true, data: await manuscriptService.commentPage(a.project, a.actor, a.id, req.query.snapshotId as string | undefined, req.query.cursor as string | undefined) }); });
manuscriptRouter.post("/:id/comments", writes, validate(commentSchema), async (req, res) => { const a = await ids(req); res.status(201).json({ success: true, data: await manuscriptService.comment(a.project, a.actor, a.id, req.body) }); });
