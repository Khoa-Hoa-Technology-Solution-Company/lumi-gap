import type { Request, Response } from "express";
import type {
  AcceptTagSuggestionInput, AddTagPapersInput, DeleteTagPermanentlyInput, CreateTagInput, CreateTagsFromTaxonomyInput, ListTagPapersQuery,
  ListTagSuggestionsQuery, ListTagsQuery, MergeTagSuggestionInput, ReplaceRulesInput, UpdateTagInput,
} from "./dto/tag.schema.js";
import { tagDeleteService } from "./tag-delete.service.js";
import { tagSuggestionService } from "./tag-suggestion.service.js";
import { tagAssignmentService } from "./tag-assignment.service.js";
import { tagService } from "./tag.service.js";

export const tagController = {
  async list(req: Request, res: Response) {
    const result = await tagService.list(req.query as unknown as ListTagsQuery);
    res.json({ success: true, data: result.data, meta: result.meta });
  },

  async create(req: Request<unknown, unknown, CreateTagInput>, res: Response) {
    const data = await tagService.create(req.user?.sub, req.body);
    res.status(201).json({ success: true, data });
  },

  async createFromTaxonomy(req: Request<unknown, unknown, CreateTagsFromTaxonomyInput>, res: Response) {
    const data = await tagService.createFromTaxonomy(req.user?.sub, req.body.nodeIds);
    res.status(data.created.length ? 201 : 200).json({ success: true, data });
  },

  async listSuggestions(req: Request, res: Response) {
    res.json({ success: true, data: await tagSuggestionService.list(req.query as unknown as ListTagSuggestionsQuery) });
  },

  async refreshSuggestions(_req: Request, res: Response) {
    res.status(202).json({ success: true, data: await tagSuggestionService.enqueueGenerate() });
  },

  async acceptSuggestion(req: Request<{ id: string }, unknown, AcceptTagSuggestionInput>, res: Response) {
    res.status(201).json({ success: true, data: await tagSuggestionService.accept(req.user?.sub, req.params.id, req.body) });
  },

  async mergeSuggestion(req: Request<{ id: string }, unknown, MergeTagSuggestionInput>, res: Response) {
    res.json({ success: true, data: await tagSuggestionService.merge(req.user?.sub, req.params.id, req.body) });
  },

  async dismissSuggestion(req: Request<{ id: string }>, res: Response) {
    res.json({ success: true, data: await tagSuggestionService.dismiss(req.user?.sub, req.params.id) });
  },

  async restoreSuggestion(req: Request<{ id: string }>, res: Response) {
    res.json({ success: true, data: await tagSuggestionService.restore(req.params.id) });
  },

  async get(req: Request<{ id: string }>, res: Response) {
    res.json({ success: true, data: await tagService.get(req.params.id) });
  },

  async update(req: Request<{ id: string }, unknown, UpdateTagInput>, res: Response) {
    res.json({ success: true, data: await tagService.update(req.params.id, req.body) });
  },

  async replaceRules(req: Request<{ id: string }, unknown, ReplaceRulesInput>, res: Response) {
    res.json({ success: true, data: await tagService.replaceRules(req.params.id, req.body) });
  },

  async archive(req: Request<{ id: string }>, res: Response) {
    res.json({ success: true, data: await tagService.archive(req.params.id) });
  },

  async deleteImpact(req: Request<{ id: string }>, res: Response) {
    res.json({ success: true, data: await tagDeleteService.impact(req.params.id) });
  },

  async deletePermanently(req: Request<{ id: string }, unknown, DeleteTagPermanentlyInput>, res: Response) {
    res.json({ success: true, data: await tagDeleteService.deletePermanently(req.user?.sub, req.params.id, req.body.confirmName) });
  },

  async preview(req: Request<{ id: string }>, res: Response) {
    res.json({ success: true, data: await tagService.preview(req.params.id) });
  },

  async apply(req: Request<{ id: string }>, res: Response) {
    // 404 for an unknown tag before queueing, so the admin is not handed a job that can only fail.
    await tagService.get(req.params.id);
    res.status(202).json({ success: true, data: await tagAssignmentService.enqueueApplyTag(req.params.id) });
  },

  async applyAll(_req: Request, res: Response) {
    res.status(202).json({ success: true, data: await tagAssignmentService.enqueueApplyAll() });
  },

  async listPapers(req: Request<{ id: string }>, res: Response) {
    const result = await tagAssignmentService.listPapers(req.params.id, req.query as unknown as ListTagPapersQuery);
    res.json({ success: true, data: result.data, meta: result.meta });
  },

  async addPapers(req: Request<{ id: string }, unknown, AddTagPapersInput>, res: Response) {
    res.json({ success: true, data: await tagAssignmentService.addPapers(req.params.id, req.body.paperIds) });
  },

  async removePaper(req: Request<{ id: string; paperId: string }>, res: Response) {
    res.json({ success: true, data: await tagAssignmentService.removePaper(req.params.id, req.params.paperId) });
  },

  async unblockPaper(req: Request<{ id: string; paperId: string }>, res: Response) {
    res.status(202).json({ success: true, data: await tagAssignmentService.unblockPaper(req.params.id, req.params.paperId) });
  },
};
