import { clarificationPageSchema } from "./mentorship-two-way.js";
import type { Request, Response } from "express";
import { z } from "zod";
import { databaseIdSchema } from "../../common/validation/database-id.js";
import { projectMentorshipService } from "./project-mentorship.service.js";
import { mentorPolicySchema } from "./dto/mentor-access.schema.js";
import { invitationDossierInputSchema, officialInvitationDossierSchema } from "./mentorship-dossier.js";
import { hasMeaningfulResearchText } from "@trend/shared-types";

export const mentorshipParamsSchema = z.object({
  id: databaseIdSchema,
  relationshipId: z.string().uuid(),
});

const requestBody = z.object({
  mentorUserId: databaseIdSchema,
  applicationId: z.string().uuid().optional(), expectedApplicationVersion: z.number().int().positive().optional(),
  message: z.string().trim().max(1000).default(""),
  mentorRole: z.enum(["UNASSIGNED", "PRIMARY", "SECONDARY"]).default("UNASSIGNED"),
  attachmentIds: z.array(z.string().uuid()).max(5).refine(ids => new Set(ids).size === ids.length).default([]),
  idempotencyKey: z.string().uuid().optional(),
  access: mentorPolicySchema.optional(),
  expectedPreviewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  candidateId: z.string().uuid().optional(),
  expectedPlanVersion: z.number().int().positive().optional(),
  dossier: invitationDossierInputSchema.optional(),
}).strict();
const hasContent = (input: { message: string; attachmentIds: string[] }) => Boolean(input.message || input.attachmentIds.length);
export const requestMentorshipSchema = requestBody.extend({ message: z.string().trim().max(1000).refine(hasMeaningfulResearchText, "Describe your invitation and the guidance you need"), dossier: officialInvitationDossierSchema }).strict();
export const previewDossierSchema = z.object({
  mentorUserId: databaseIdSchema,
  message: z.string().trim().max(1000).default(""),
  mentorRole: z.enum(["UNASSIGNED", "PRIMARY", "SECONDARY"]).default("UNASSIGNED"),
  access: mentorPolicySchema.optional(),
  dossier: invitationDossierInputSchema.optional(),
}).strict();
export const suggestMentorSchema = z.object({ mentorUserId: databaseIdSchema, message: z.string().trim().min(1).max(1000) }).strict();
export const mentorSuggestionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(10),
  scope: z.enum(["pending", "all", "mine", "history"]).default("pending"),
}).strict();
export const dismissMentorSuggestionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
}).strict();

export const academicSearchSchema = z.object({
  q: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(10),
  institution: z.string().trim().max(200).optional(),
  area: z.string().trim().max(120).optional(), interest: z.string().trim().max(120).optional(),
  specialization: z.string().trim().max(120).optional(), technology: z.string().trim().max(120).optional(),
  position: z.string().trim().max(160).optional(),
  availability: z.enum(["all", "accepting"]).optional(),
  view: z.enum(["all", "incoming", "outgoing", "active", "history"]).optional(),
  historyCategory: z.enum(["all", "requests", "relationships"]).optional(),
  historyOutcome: z.enum(["ACCEPTED", "DECLINED", "CANCELLED", "CANCELED_BY_PROJECT", "EXPIRED", "CLOSED_CAPACITY_REACHED", "SUPERSEDED"]).optional(),
  historyDirection: z.enum(["PROJECT_TO_LECTURER", "LECTURER_TO_PROJECT"]).optional(),
}).strict();
export const mentorshipOfferSchema = requestBody.omit({ mentorUserId: true, access: true, candidateId: true, expectedPlanVersion: true, dossier: true, applicationId: true, expectedApplicationVersion: true }).refine(hasContent, "Add a message or an attachment to your invitation");

export const needScopeConfirmationSchema = z.object({
  // A shared custom title can have 80 characters, plus the support- prefix and Unicode lowercase expansion.
  needId: z.string().trim().min(1).max(200),
  needTitle: z.string().trim().min(1).max(160),
  response: z.enum(["CAN_SUPPORT", "NEEDS_DISCUSSION", "OUTSIDE_SCOPE"]),
  note: z.string().trim().max(300).optional(),
}).strict();

export const respondMentorshipSchema = z.object({
  note: z.string().trim().max(1000).optional(),
  expectedAccessVersion: z.number().int().positive().optional(),
  expectedPreviewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  expectedProposalVersion: z.number().int().positive().optional(),
  needConfirmations: z.array(needScopeConfirmationSchema).max(16).optional(),
}).strict();

export const explainMentorSchema = z.object({
  locale: z.enum(["vi", "en"]).optional(),
  requestKey: z.string().uuid().optional(),
  regenerate: z.boolean().optional(),
  contextHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();

export const requestMentorshipInfoSchema = z.object({
  note: z.string().trim().min(5).max(1000),
}).strict();

export const projectMentorshipController = {
  async suggestTopics(req: Request, res: Response) { res.setHeader("Cache-Control", "private, no-store"); res.status(202).json({ success: true, data: await projectMentorshipService.topicSuggestions(String(req.params.id), req.user!.sub, req.body) }); },
  async topicSuggestionStatus(req: Request, res: Response) { res.setHeader("Cache-Control", "private, no-store"); res.json({ success: true, data: await projectMentorshipService.topicSuggestions(String(req.params.id), req.user!.sub, { jobId: String(req.params.jobId) }) }); },
  async mentorEvidence(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const locale = req.query.locale === "en" ? "en" : "vi";
    res.json({ success: true, data: await projectMentorshipService.mentorEvidence(String(req.params.id), req.user!.sub, String(req.params.mentorId), locale) });
  },
  async getResearchNeeds(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const locale = req.query.locale === "en" ? "en" : "vi";
    res.json({ success: true, data: await projectMentorshipService.getResearchNeeds(String(req.params.id), req.user!.sub, locale) });
  },
  async analyzeResearchNeeds(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data: await projectMentorshipService.analyzeResearchNeeds(String(req.params.id), req.user!.sub, req.body) });
  },
  async saveResearchNeeds(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data: await projectMentorshipService.saveResearchNeeds(String(req.params.id), req.user!.sub, req.body) });
  },
  async explainMentor(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const locale = req.body?.locale === "en" ? "en" : "vi";
    const receipt = await projectMentorshipService.analyzeMentorAssessment(String(req.params.id), req.user!.sub, String(req.params.mentorId), { ...req.body, locale, requestKey: req.body.requestKey ?? crypto.randomUUID() });
    // Preserve the original explanation fields for existing consumers; new clients use the receipt.
    res.json({ success: true, data: { ...receipt.analysis, ...receipt } });
  },
  async savedMentorAssessment(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const locale = req.query.locale === "en" ? "en" : "vi";
    res.json({ success: true, data: await projectMentorshipService.savedMentorAssessment(String(req.params.id), req.user!.sub, String(req.params.mentorId), locale) });
  },
  async detail(req: Request, res: Response) {
    const data = await projectMentorshipService.requestDetail(req.params.id as string, req.params.relationshipId as string, req.user!.sub);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data });
  },
  async previewDossier(req: Request, res: Response) {
    const data = await projectMentorshipService.previewDossier(req.params.id as string, req.user!.sub, req.body);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data });
  },
  async list(req: Request, res: Response) {
    const data = await projectMentorshipService.list(req.params.id as string, req.user!.sub, req.query as unknown as z.infer<typeof academicSearchSchema>);
    res.json({ success: true, data });
  },

  async request(req: Request, res: Response) {
    const data = await projectMentorshipService.request(req.params.id as string, req.user!.sub, req.body);
    res.status(201).json({ success: true, data });
  },

  async accept(req: Request, res: Response) {
    const data = await projectMentorshipService.accept(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      req.body.note,
      req.body.expectedAccessVersion,
      req.body.expectedPreviewToken,
      req.body.expectedProposalVersion,
      req.body.needConfirmations,
    );
    res.json({ success: true, data });
  },

  async propose(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.propose(req.params.id as string, req.user!.sub, req.body);
    res.status(201).json({ success: true, data });
  },

  async counterPropose(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.counterPropose(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      req.body,
    );
    res.status(201).json({ success: true, data });
  },

  async listMessages(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const page = await projectMentorshipService.messagePage(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      clarificationPageSchema.parse(req.query),
    );
    res.json({ success: true, data: page.items, meta: { nextCursor: page.nextCursor, total: page.total, latestRequestId: page.latestRequestId } });
  },

  async sendMessage(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.sendMessage(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      req.body,
    );
    res.status(201).json({ success: true, data });
  },

  async opportunityDossier(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.opportunityDossier(req.params.id as string, req.user!.sub);
    res.json({ success: true, data });
  },

  async previewTeamDossier(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.previewTeamDossier(req.params.id as string, req.user!.sub);
    res.json({ success: true, data });
  },

  async getMyProfileConsent(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.myProfileConsent(req.params.id as string, req.user!.sub);
    res.json({ success: true, data });
  },

  async updateMyProfileConsent(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    const data = await projectMentorshipService.updateMyProfileConsent(req.params.id as string, req.user!.sub, req.body);
    res.json({ success: true, data });
  },

  async decline(req: Request, res: Response) {
    const data = await projectMentorshipService.decline(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      req.body.note,
    );
    res.json({ success: true, data });
  },

  async requestInfo(req: Request, res: Response) {
    const data = await projectMentorshipService.requestInfo(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      req.body.note,
    );
    res.json({ success: true, data });
  },

  async end(req: Request, res: Response) {
    const data = await projectMentorshipService.end(
      req.params.id as string,
      req.params.relationshipId as string,
      req.user!.sub,
      req.body.note,
    );
    res.json({ success: true, data });
  },
};
