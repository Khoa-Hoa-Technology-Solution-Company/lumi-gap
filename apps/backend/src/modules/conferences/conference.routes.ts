import { Router } from "express";
import { optionalAuth, requireAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import {
  AdminListConferencesQuerySchema,
  ConferenceFilterSchema,
  ConferenceParamsSchema,
  ConferenceRecommendationSchema,
  CreateConferenceSchema,
  ListConferencesQuerySchema,
  UpdateConferenceSchema,
} from "./dto/conference.schema.js";
import { conferenceController } from "./conference.controller.js";

/** Conference calls for papers: browse, statistics, AI submission advice, admin curation. Mounted at /conferences. */
export const conferenceRouter: Router = Router();

const recommendationLimiter = createRateLimiter("conference-recommendation", {
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: true,
  legacyHeaders: false,
});

conferenceRouter.get("/", optionalAuth, validate(ListConferencesQuerySchema, "query"), conferenceController.list);
// Declared before /:id so "stats" and "recommendations" are never captured as ids.
conferenceRouter.get("/stats", optionalAuth, validate(ConferenceFilterSchema, "query"), conferenceController.stats);
conferenceRouter.post(
  "/recommendations",
  requireAuth,
  recommendationLimiter,
  validate(ConferenceRecommendationSchema),
  conferenceController.recommend,
);
// Admin curation. Declared before /:id.
conferenceRouter.get("/admin/all", requireAuth, requireSystemRole("ADMIN"), validate(AdminListConferencesQuerySchema, "query"), conferenceController.adminList);
conferenceRouter.post("/admin/import-starter", requireAuth, requireSystemRole("ADMIN"), conferenceController.importStarter);
conferenceRouter.get("/admin/discovery", requireAuth, requireSystemRole("ADMIN"), conferenceController.discoveryStatus);
conferenceRouter.post("/admin/discovery/run", requireAuth, requireSystemRole("ADMIN"), conferenceController.runDiscovery);
conferenceRouter.get("/:id", optionalAuth, validate(ConferenceParamsSchema, "params"), conferenceController.get);

conferenceRouter.post("/", requireAuth, requireSystemRole("ADMIN"), validate(CreateConferenceSchema), conferenceController.create);
conferenceRouter.patch(
  "/:id",
  requireAuth,
  requireSystemRole("ADMIN"),
  validate(ConferenceParamsSchema, "params"),
  validate(UpdateConferenceSchema),
  conferenceController.update,
);
conferenceRouter.delete(
  "/:id",
  requireAuth,
  requireSystemRole("ADMIN"),
  validate(ConferenceParamsSchema, "params"),
  conferenceController.archive,
);
