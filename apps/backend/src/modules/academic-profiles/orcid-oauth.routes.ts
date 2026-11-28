import type { Router } from "express";
import { requireVerifiedAuth } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { orcidStartSchema, orcidCallbackSchema } from "./dto/orcid-oauth.schema.js";
import {
  OrcidDisconnectSchema,
  OrcidImportSchema,
  OrcidImportedRecordParamsSchema,
  OrcidImportedRecordVisibilitySchema,
} from "./dto/orcid-import.schema.js";
import { orcidOauthService, orcidOAuthService } from "./orcid-oauth.service.js";
import { orcidImportService } from "./orcid-import.service.js";
import { OrcidConnectStartSchema } from "./dto/academic-profile.schema.js";
import { resolveOAuthReturnOrigin } from "../auth/google-oidc.service.js";

export function mountOrcidOauthRoutes(router: Router) {
  const limiter = createRateLimiter("academic-profile:orcid-oauth", { windowMs: 60000, max: 10, keyGenerator: req => req.user!.sub });
  const importPreviewLimiter = createRateLimiter("academic-profile:orcid-import-preview", {
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyGenerator: (req) => req.user!.sub,
    message: { success: false, message: "Too many ORCID preview requests. Please wait a few minutes." },
  });
  const importCommitLimiter = createRateLimiter("academic-profile:orcid-import-commit", {
    windowMs: 15 * 60 * 1000,
    max: 20,
    keyGenerator: (req) => req.user!.sub,
    message: { success: false, message: "Too many ORCID import requests. Please wait a few minutes." },
  });
  const refreshLimiter = createRateLimiter("academic-profile:orcid-refresh", {
    windowMs: 15 * 60 * 1000,
    max: 6,
    keyGenerator: (req) => req.user!.sub,
    message: { success: false, message: "ORCID refresh is rate-limited. Please try again shortly." },
  });

  router.use("/me/orcid", requireVerifiedAuth, (_req, res, next) => { res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }); next(); });
  router.get("/me/orcid", async (req, res) => { res.json({ success: true, data: await orcidOAuthService.status(req.user!.sub) }); });
  router.get("/me/orcid/sync-status", async (req, res) => {
    res.json({ success: true, data: await orcidImportService.getSyncStatus(req.user!.sub) });
  });
  router.get("/me/orcid/import-preview", importPreviewLimiter, async (req, res) => {
    res.json({ success: true, data: await orcidImportService.previewImport(req.user!.sub) });
  });
  router.post("/me/orcid/import", importCommitLimiter, validate(OrcidImportSchema), async (req, res) => {
    res.json({ success: true, data: await orcidImportService.confirmImport(req.user!.sub, req.body) });
  });
  router.post("/me/orcid/refresh", refreshLimiter, async (req, res) => {
    res.json({ success: true, data: await orcidImportService.refreshImportedRecords(req.user!.sub) });
  });
  router.patch(
    "/me/orcid/records/:recordId",
    limiter,
    validate(OrcidImportedRecordParamsSchema, "params"),
    validate(OrcidImportedRecordVisibilitySchema),
    async (req, res) => {
      const record = await orcidImportService.updateImportedRecordVisibility(
        req.user!.sub,
        req.params.recordId as string,
        req.body.visibility,
      );
      res.json({ success: true, data: record });
    },
  );
  router.delete(
    "/me/orcid/records/:recordId",
    limiter,
    validate(OrcidImportedRecordParamsSchema, "params"),
    async (req, res) => {
      await orcidImportService.removeImportedRecord(req.user!.sub, req.params.recordId as string);
      res.json({ success: true, data: { removed: true } });
    },
  );
  router.post("/me/orcid/start", limiter, validate(orcidStartSchema), async (req, res) => { res.json({ success: true, data: await orcidOauthService.start(req.user!.sub, req.user!.sessionId) }); });
  router.post("/me/orcid/connect", limiter, validate(OrcidConnectStartSchema), async (req, res) => { res.json({ success: true, data: await orcidOAuthService.start(req.user!.sub, req.user!.sessionId, req.body) }); });
  router.get("/me/orcid/connect", limiter, validate(OrcidConnectStartSchema, "query"), async (req, res) => { res.json({ success: true, data: await orcidOAuthService.start(req.user!.sub, req.user!.sessionId, req.query) }); });
  router.post("/me/orcid/callback", limiter, validate(orcidCallbackSchema), async (req, res) => {
    const result = await orcidOauthService.callback(req.user!.sub, req.user!.sessionId, req.body);
    res.json({ success: true, data: { ...result, ...(result.cancelled ? {} : { link: result.identity, returnTo: "/profile" }) } });
  });
  router.delete("/me/orcid", limiter, async (req, res) => {
    const parsed = OrcidDisconnectSchema.safeParse(req.body ?? {});
    const removeImportedRecords = parsed.success
      ? parsed.data.removeImportedRecords
      : req.query.removeImportedRecords === "true";
    res.json({ success: true, data: await orcidOAuthService.disconnect(req.user!.sub, { removeImportedRecords }) });
  });
  // A provider redirect never links an account anonymously. The frontend resumes
  // the original session and completes the same single-use authenticated flow.
  router.get("/orcid/callback", validate(orcidCallbackSchema, "query"), (req, res) => {
    const target = new URL("/integrations/orcid/callback", resolveOAuthReturnOrigin());
    for (const key of ["state", "code", "error"] as const) if (typeof req.query[key] === "string") target.searchParams.set(key, req.query[key]);
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
    res.redirect(302, target.href);
  });
}
