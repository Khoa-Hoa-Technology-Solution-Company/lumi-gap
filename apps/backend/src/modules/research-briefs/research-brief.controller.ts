import type { Request, Response } from "express";
import type { CreateProjectFromBriefBody, ListResearchBriefsQuery } from "./dto/research-brief.schema.js";
import { researchBriefService } from "./research-brief.service.js";

const actor = (req: Request) => req.user!.sub;
const id = (req: Request) => String(req.params.id);

export const researchBriefController = {
  async create(req: Request, res: Response) {
    const { brief, created } = await researchBriefService.create(actor(req), req.body);
    res.status(created ? 201 : 200).json({ success: true, data: brief });
  },
  async list(req: Request, res: Response) {
    const { items, meta } = await researchBriefService.list(actor(req), req.query as unknown as ListResearchBriefsQuery);
    res.json({ success: true, data: items, meta });
  },
  async get(req: Request, res: Response) {
    res.json({ success: true, data: await researchBriefService.get(actor(req), id(req)) });
  },
  async update(req: Request, res: Response) {
    res.json({ success: true, data: await researchBriefService.update(actor(req), id(req), req.body) });
  },
  async computeCoverage(req: Request, res: Response) {
    res.json({ success: true, data: await researchBriefService.computeCoverage(actor(req), id(req)) });
  },
  async requestSeeds(req: Request, res: Response) {
    res.status(202).json({ success: true, data: await researchBriefService.requestSeeds(actor(req), id(req)) });
  },
  async addPaper(req: Request, res: Response) {
    res.json({ success: true, data: await researchBriefService.addPaper(actor(req), id(req), String(req.body.openalexId)) });
  },
  async requestQuestions(req: Request, res: Response) {
    const data = await researchBriefService.requestQuestions(actor(req), id(req));
    res.status(data.queued ? 202 : 200).json({ success: true, data });
  },
  async createProject(req: Request, res: Response) {
    res.status(201).json({ success: true, data: await researchBriefService.createProject(actor(req), id(req), req.body as CreateProjectFromBriefBody) });
  },
};
