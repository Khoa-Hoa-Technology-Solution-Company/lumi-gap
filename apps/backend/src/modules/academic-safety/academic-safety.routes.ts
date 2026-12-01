import { Router } from "express";
import { requireAuth, requireSystemRole, requireVerifiedAuth } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import * as schema from "./academic-safety.schema.js";
import { academicSafetyService as service, canonicalUserId } from "./academic-safety.service.js";

export const academicSafetyRouter: Router = Router();
academicSafetyRouter.use(requireVerifiedAuth, async (req, res, next) => { req.user!.sub = await canonicalUserId(req.user!.sub); res.setHeader("Cache-Control", "private, no-store"); next(); });
const rateMessage = { success: false, error: { code: "RATE_LIMITED", message: "Too many submissions. Please try again later." } };
const reportLimiter = createRateLimiter("academic-profile-reports", { windowMs: 3600000, limit: 5, keyGenerator: req => req.user!.sub, message: rateMessage });
const responseLimiter = createRateLimiter("academic-profile-case-responses", { windowMs: 3600000, limit: 15, keyGenerator: req => req.user!.sub, message: rateMessage });
academicSafetyRouter.post("/", reportLimiter, validate(schema.academicReportSchema), async (req, res) => { res.status(201).json({ success: true, data: await service.report(req.user!.sub, req.body) }); });
academicSafetyRouter.get("/", validate(schema.caseQuery, "query"), async (req, res) => { res.json({ success: true, ...await service.list(req.user!.sub, schema.caseQuery.parse(req.query)) }); });
academicSafetyRouter.get("/:id", validate(schema.caseParams, "params"), async (req, res) => { res.json({ success: true, data: await service.details(req.params.id as string, req.user!.sub) }); });
academicSafetyRouter.post("/:id/respond", responseLimiter, validate(schema.caseParams, "params"), validate(schema.responseSchema), async (req, res) => { res.json({ success: true, data: await service.respond(req.params.id as string, req.user!.sub, req.body) }); });
academicSafetyRouter.post("/:id/appeal", responseLimiter, validate(schema.caseParams, "params"), validate(schema.appealSchema), async (req, res) => { res.json({ success: true, data: await service.appeal(req.params.id as string, req.user!.sub, req.body) }); });

export const academicSafetyAdminRouter: Router = Router();
academicSafetyAdminRouter.use(requireAuth, requireSystemRole("ADMIN"), async (req, res, next) => { req.user!.sub = await canonicalUserId(req.user!.sub); res.setHeader("Cache-Control", "private, no-store"); next(); });
academicSafetyAdminRouter.get("/", validate(schema.caseQuery, "query"), async (req, res) => { res.json({ success: true, ...await service.list(req.user!.sub, schema.caseQuery.parse(req.query), true) }); });
academicSafetyAdminRouter.get("/:id", validate(schema.caseParams, "params"), async (req, res) => { res.json({ success: true, data: await service.details(req.params.id as string, req.user!.sub, true) }); });
academicSafetyAdminRouter.post("/:id/claim", validate(schema.caseParams, "params"), validate(schema.claimCaseSchema), async (req, res) => { res.json({ success: true, data: await service.claim(req.params.id as string, req.user!.sub, req.body) }); });
academicSafetyAdminRouter.post("/:id/decision", validate(schema.caseParams, "params"), validate(schema.decisionSchema), async (req, res) => { res.json({ success: true, data: await service.decide(req.params.id as string, req.user!.sub, req.body) }); });
academicSafetyAdminRouter.post("/appeals/:id/decision", validate(schema.caseParams, "params"), validate(schema.appealDecisionSchema), async (req, res) => { res.json({ success: true, data: await service.decideAppeal(req.params.id as string, req.user!.sub, req.body) }); });
