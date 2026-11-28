import type { Request, Response } from "express";
import { isAdminSystemRole } from "@trend/shared-types";
import type {
  ConferenceFilter,
  ConferenceRecommendationInput,
  CreateConferenceInput,
  ListConferencesQuery,
  UpdateConferenceInput,
} from "./dto/conference.schema.js";
import { conferenceRecommendationService } from "./conference-recommendation.service.js";
import { conferenceService } from "./conference.service.js";

export const conferenceController = {
  async list(req: Request, res: Response) {
    const result = await conferenceService.list(req.query as unknown as ListConferencesQuery);
    res.json({ success: true, data: result.data, meta: result.meta });
  },

  async stats(req: Request, res: Response) {
    res.json({ success: true, data: await conferenceService.stats(req.query as unknown as ConferenceFilter) });
  },

  async get(req: Request<{ id: string }>, res: Response) {
    const viewerIsAdmin = isAdminSystemRole(req.user?.systemRole);
    res.json({ success: true, data: await conferenceService.get(req.params.id, viewerIsAdmin) });
  },

  async recommend(req: Request<unknown, unknown, ConferenceRecommendationInput>, res: Response) {
    res.json({ success: true, data: await conferenceRecommendationService.recommend(req.user!.sub, req.body) });
  },

  async create(req: Request<unknown, unknown, CreateConferenceInput>, res: Response) {
    res.status(201).json({ success: true, data: await conferenceService.create(req.user?.sub, req.body) });
  },

  async update(req: Request<{ id: string }, unknown, UpdateConferenceInput>, res: Response) {
    res.json({ success: true, data: await conferenceService.update(req.user?.sub, req.params.id, req.body) });
  },

  async archive(req: Request<{ id: string }>, res: Response) {
    await conferenceService.archive(req.user?.sub, req.params.id);
    res.json({ success: true, data: { archived: true } });
  },
};
