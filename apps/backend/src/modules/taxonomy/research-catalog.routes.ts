import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../common/middleware/auth.js";
import { validate } from "../../common/middleware/validate.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { researchCatalogService } from "./research-catalog.service.js";

export const researchCatalogQuerySchema = z.object({ q: z.string().trim().max(120).default(""), level: z.enum(["domain", "field", "subfield", "topic", "keyword", "skill"]).default("topic"), parentId: z.string().uuid().optional(), ids: z.string().max(1200).refine(value => value.split(",").length <= 30 && value.split(",").every(id => z.string().uuid().safeParse(id).success), "Use valid catalogue IDs").optional() }).strict();
export const researchCatalogRouter: Router = Router();
researchCatalogRouter.use(requireAuth, createRateLimiter("research-catalog:read", { windowMs: 60_000, limit: 120, keyGenerator: req => req.user!.sub, standardHeaders: true, legacyHeaders: false }));
researchCatalogRouter.get("/", validate(researchCatalogQuerySchema, "query"), async (req, res) => {
  res.json({ success: true, data: await researchCatalogService.search(researchCatalogQuerySchema.parse(req.query)) });
});
