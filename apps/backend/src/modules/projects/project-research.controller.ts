import type { Request, Response } from "express";
import { AppError } from "../../common/exceptions/app-error.js";
import { researchPageSchema, evidencePageSchema, evidenceWorkspaceSchema } from "./dto/project-research.schema.js";
import { projectEvidenceWorkspaceService } from "./project-evidence-workspace.service.js";
import { projectEvidenceService as evidence } from "./project-evidence.service.js";
import { projectScreeningService as screening } from "./project-screening.service.js";
import { projectSourcesService as sources } from "./project-sources.service.js";
import { projectGapResearchService as gaps } from "./project-gap-research.service.js";
import { projectSynthesisService as synthesis } from "./project-synthesis.service.js";
import { projectPaperAnalysisService as paperAnalysis } from "./project-paper-analysis.service.js";
import { projectPaperNotesService as paperNotes } from "./project-paper-notes.service.js";
import { gapsService } from "../gaps/gaps.service.js";
const id = (req: Request) => String(req.params.id), item = (req: Request) => String(req.params.itemId), note = (req: Request) => String(req.params.noteId), actor = (req: Request) => req.user!.sub;
const send = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
export const projectResearchController = {
  discovery: async (req: Request, res: Response) => send(res, await gapsService.projectDiscoveryOverview(id(req), actor(req))),
  paperAnalysis: async (req: Request, res: Response) => send(res, await paperAnalysis.get(id(req), actor(req), item(req))),
  requestPaperAnalysis: async (req: Request, res: Response) => send(res, await paperAnalysis.request(id(req), actor(req), item(req)), 202),
  synthesis: async (req: Request, res: Response) => send(res, await synthesis.get(id(req), actor(req))),
  synthesisHistory: async (req: Request, res: Response) => send(res, await synthesis.history(id(req), actor(req))),
  saveSynthesis: async (req: Request, res: Response) => send(res, await synthesis.save(id(req), actor(req), req.body)),
  generateSynthesis: async (req: Request, res: Response) => send(res, await synthesis.generate(id(req), actor(req), req.body), 202),
  acceptSynthesis: async (req: Request, res: Response) => send(res, await synthesis.accept(id(req), actor(req), req.body)),
  researchQuestions: async (req: Request, res: Response) => send(res, await synthesis.questions(id(req), actor(req))),
  suggestions: async (req: Request, res: Response) => send(res, await evidence.suggestions(id(req), actor(req), item(req))),
  library: async (req: Request, res: Response) => send(res, await screening.library(id(req), actor(req), researchPageSchema.parse(req.query))),
  policy: async (req: Request, res: Response) => send(res, await screening.policy(id(req), actor(req), req.body)),
  assign: async (req: Request, res: Response) => send(res, await screening.assign(id(req), actor(req), item(req), req.body)),
  vote: async (req: Request, res: Response) => send(res, await screening.vote(id(req), actor(req), item(req), req.body)),
  resolve: async (req: Request, res: Response) => send(res, await screening.resolve(id(req), actor(req), item(req), req.body)),
  screeningHistory: async (req: Request, res: Response) => send(res, await screening.history(id(req), actor(req), item(req))),
  import: async (req: Request, res: Response) => send(res, await sources.import(id(req), actor(req), req.body), 201),
  organize: async (req: Request, res: Response) => send(res, await sources.organize(id(req), actor(req), item(req), req.body)),
  upload: async (req: Request, res: Response) => { const file = (req as Request & { file?: { buffer: Buffer } }).file; if (!file) throw AppError.badRequest("Choose a legally held PDF"); return send(res, await sources.upload(id(req), actor(req), item(req), file.buffer), 201); },
  file: async (req: Request, res: Response) => { const file = await sources.file(id(req), actor(req), item(req)); res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="research-source.pdf"', "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }); return res.send(Buffer.from(file.content)); },
  evidenceWorkspace: async (req: Request, res: Response) => { res.set("Cache-Control", "private, no-store"); return send(res, await projectEvidenceWorkspaceService.get(id(req), actor(req), evidenceWorkspaceSchema.parse(req.query))); },
  evidence: async (req: Request, res: Response) => send(res, await evidence.list(id(req), actor(req), evidencePageSchema.parse(req.query))),
  createEvidence: async (req: Request, res: Response) => send(res, await evidence.create(id(req), actor(req), req.body), 201),
  editEvidence: async (req: Request, res: Response) => send(res, await evidence.update(id(req), actor(req), item(req), req.body)),
  reviewEvidence: async (req: Request, res: Response) => send(res, await evidence.review(id(req), actor(req), item(req), req.body)),
  evidenceHistory: async (req: Request, res: Response) => send(res, await evidence.history(id(req), actor(req), item(req))),
  gap: async (req: Request, res: Response) => send(res, await gaps.detail(id(req), actor(req), item(req))),
  importGap: async (req: Request, res: Response) => send(res, await gaps.importCandidate(id(req), actor(req), req.body)),
  guidance: async (req: Request, res: Response) => send(res, await gaps.guidance(id(req), actor(req), item(req), req.body)),
  reviseGap: async (req: Request, res: Response) => send(res, await gaps.revise(id(req), actor(req), item(req), req.body)),
  assessGap: async (req: Request, res: Response) => send(res, await gaps.assess(id(req), actor(req), item(req), req.body)),
  linkGap: async (req: Request, res: Response) => send(res, await gaps.link(id(req), actor(req), item(req), req.body)),
  deriveQuestion: async (req: Request, res: Response) => send(res, await gaps.derive(id(req), actor(req), item(req), req.body)),
  listPaperNotes: async (req: Request, res: Response) => send(res, await paperNotes.list(id(req), actor(req), item(req))),
  createPaperNote: async (req: Request, res: Response) => send(res, await paperNotes.create(id(req), actor(req), item(req), req.body), 201),
  updatePaperNote: async (req: Request, res: Response) => send(res, await paperNotes.update(id(req), actor(req), item(req), note(req), req.body)),
  deletePaperNote: async (req: Request, res: Response) => send(res, await paperNotes.remove(id(req), actor(req), item(req), note(req))),
};
