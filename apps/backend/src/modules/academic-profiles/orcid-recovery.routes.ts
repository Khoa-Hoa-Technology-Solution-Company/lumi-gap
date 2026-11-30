import type { Router } from "express";
import { z } from "zod";
import { requireVerifiedAuth } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { orcidRecoveryService } from "./orcid-recovery.service.js";
import { createOrcidRecoverySchema, orcidRecoveryActionSchema, orcidRecoveryParamsSchema, reviewOrcidRecoverySchema, completeOrcidRecoverySchema } from "./dto/orcid-recovery.schema.js";

export function mountOrcidRecoveryRoutes(router: Router, admin: Router) {
  const limiter = createRateLimiter("orcid-recovery:mutations", { windowMs: 15 * 60000, max: 10, keyGenerator: req => req.user!.sub });
  const prefix = "/me/orcid/recovery";
  router.use(prefix, requireVerifiedAuth, (_req, res, next) => { res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }); next(); });
  router.get(prefix, async (req, res) => res.json({ success: true, data: await orcidRecoveryService.list(req.user!.sub) }));
  router.post(prefix, limiter, validate(createOrcidRecoverySchema), async (req, res) => res.status(201).json({ success: true, data: await orcidRecoveryService.create(req.user!.sub, req.user!.sessionId, req.body) }));
  router.get(`${prefix}/:requestId`, validate(orcidRecoveryParamsSchema, "params"), async (req, res) => res.json({ success: true, data: await orcidRecoveryService.detail(req.user!.sub, req.params.requestId as string) }));
  router.post(`${prefix}/:requestId/respond`, limiter, validate(orcidRecoveryParamsSchema, "params"), validate(orcidRecoveryActionSchema), async (req, res) => res.json({ success: true, data: await orcidRecoveryService.respond(req.user!.sub, req.user!.sessionId, req.params.requestId as string, req.body) }));
  router.post(`${prefix}/:requestId/complete`, limiter, validate(orcidRecoveryParamsSchema, "params"), validate(completeOrcidRecoverySchema), async (req, res) => res.json({ success: true, data: await orcidRecoveryService.complete(req.user!.sub, req.user!.sessionId, req.params.requestId as string, req.body) }));
  const adminLimiter = createRateLimiter("orcid-recovery:admin", { windowMs: 60000, max: 20, keyGenerator: req => req.user!.sub });
  admin.use("/orcid-recovery", (_req, res, next) => { res.set({ "Cache-Control": "private, no-store" }); next(); });
  admin.get("/orcid-recovery", validate(z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) }).strict(), "query"), async (req, res) => res.json({ success: true, data: await orcidRecoveryService.adminList(req.user!.sub, Number(req.query.page ?? 1)) }));
  admin.post("/orcid-recovery/:requestId/review", adminLimiter, validate(orcidRecoveryParamsSchema, "params"), validate(reviewOrcidRecoverySchema), async (req, res) => res.json({ success: true, data: await orcidRecoveryService.review(req.user!.sub, req.user!.sessionId, req.params.requestId as string, req.body) }));
}
