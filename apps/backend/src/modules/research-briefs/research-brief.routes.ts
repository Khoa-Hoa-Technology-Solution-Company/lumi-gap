import { Router } from "express";
import { requireAuth } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { requireResearchWorkflow } from "../authorization/authorization.middleware.js";
import { researchBriefController } from "./research-brief.controller.js";
import {
  AddResearchBriefPaperSchema,
  BriefIdParamsSchema,
  CreateProjectFromBriefSchema,
  CreateResearchBriefSchema,
  ListResearchBriefsQuerySchema,
  UpdateResearchBriefSchema,
} from "./dto/research-brief.schema.js";

export const researchBriefRouter: Router = Router();

researchBriefRouter.use(requireAuth, requireResearchWorkflow);

const writeLimiter = createRateLimiter("research-briefs:write", {
  windowMs: 60 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => req.user?.sub ?? (req.ip || "anonymous"),
  handler: (_req, res) =>
    res.status(429).json({ success: false, error: { code: "TOO_MANY_REQUESTS", message: "Research brief rate limit exceeded — try again later." } }),
});

const questionsLimiter = createRateLimiter("research-briefs:questions", {
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.user?.sub ?? (req.ip || "anonymous"),
  handler: (_req, res) =>
    res.status(429).json({ success: false, error: { code: "TOO_MANY_REQUESTS", message: "Question generation rate limit exceeded — try again later." } }),
});

const seedsLimiter = createRateLimiter("research-briefs:seeds", {
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.user?.sub ?? (req.ip || "anonymous"),
  handler: (_req, res) =>
    res.status(429).json({ success: false, error: { code: "TOO_MANY_REQUESTS", message: "Starting paper rate limit exceeded — try again later." } }),
});

researchBriefRouter.post("/", writeLimiter, validate(CreateResearchBriefSchema), researchBriefController.create);
researchBriefRouter.get("/", validate(ListResearchBriefsQuerySchema, "query"), researchBriefController.list);
researchBriefRouter.get("/:id", validate(BriefIdParamsSchema, "params"), researchBriefController.get);
researchBriefRouter.patch("/:id", writeLimiter, validate(BriefIdParamsSchema, "params"), validate(UpdateResearchBriefSchema), researchBriefController.update);
researchBriefRouter.post("/:id/project", writeLimiter, validate(BriefIdParamsSchema, "params"), validate(CreateProjectFromBriefSchema), researchBriefController.createProject);
researchBriefRouter.post("/:id/coverage", writeLimiter, validate(BriefIdParamsSchema, "params"), researchBriefController.computeCoverage);
researchBriefRouter.post("/:id/seeds", seedsLimiter, validate(BriefIdParamsSchema, "params"), researchBriefController.requestSeeds);
researchBriefRouter.post("/:id/papers", writeLimiter, validate(BriefIdParamsSchema, "params"), validate(AddResearchBriefPaperSchema), researchBriefController.addPaper);
researchBriefRouter.post("/:id/questions", questionsLimiter, validate(BriefIdParamsSchema, "params"), researchBriefController.requestQuestions);
