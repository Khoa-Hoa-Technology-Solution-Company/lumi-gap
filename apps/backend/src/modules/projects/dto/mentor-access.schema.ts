import { z } from "zod";
import { databaseIdSchema } from "../../../common/validation/database-id.js";
import { mentorPermissions, mentorResourceKinds, mentorResourceCategories, mentorResourceSorts, creditRoles, guidanceTaskStates, mentorGuidanceSections } from "@trend/shared-types";
const uniqueCreditRoles = z.array(z.enum(creditRoles)).max(creditRoles.length).refine(roles => new Set(roles).size === roles.length, "Vai trò đóng góp không được trùng lặp");
export const mentorShareSchema = z.object({ kind: z.enum(mentorResourceKinds), resourceId: z.string().uuid(), sectionKey: z.string().trim().max(64).default(""), title: z.string().trim().min(1).max(240), content: z.string().trim().min(1).max(50000) }).strict().refine(v => v.kind !== "MANUSCRIPT" || Boolean(v.sectionKey), "Chọn phần bản thảo cần chia sẻ");
export const mentorPolicySchema = z.object({ preset: z.enum(["OBSERVER", "ADVISOR", "REVIEWER"]), permissions: z.array(z.enum(mentorPermissions)).max(mentorPermissions.length).refine(v => new Set(v).size === v.length), expiresAt: z.string().datetime().nullable(), shares: z.array(mentorShareSchema).max(30).optional() }).strict();
export const configureMentorAccessSchema = mentorPolicySchema.extend({ expectedVersion: z.number().int().positive(), reason: z.string().trim().min(3).max(1000) }).strict();
export const mentorAccessActionSchema = z.object({ expectedVersion: z.number().int().positive(), reason: z.string().trim().min(3).max(1000).default("Ngừng chia sẻ theo yêu cầu của nhóm"), confirmed: z.literal(true) }).strict();
export const mentorAccessPageSchema = z.object({ resourceId: z.string().uuid().optional(), accessId: z.string().uuid().optional(), activeOnly: z.enum(["true", "false"]).optional(), page: z.coerce.number().int().min(1).max(10000).default(1), q: z.string().trim().max(160).default(""), kind: z.enum(mentorResourceKinds).optional() }).strict();
export const mentorFeedbackPageSchema = mentorAccessPageSchema.extend({ shareId: z.string().uuid().optional(), threadId: z.string().uuid().optional(), guidanceOnly: z.enum(["true", "false"]).optional(), section: z.enum(mentorGuidanceSections).optional(), taskState: z.enum(guidanceTaskStates).optional(), assigneeId: z.string().uuid().optional(), resourcesOnly: z.enum(["true", "false"]).optional() });
export const mentorChatInboxSchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  q: z.string().trim().max(160).optional(),
  unread: z.literal("true").optional(),
  projectId: databaseIdSchema.optional(),
  accessId: z.string().uuid().optional(),
}).strict().refine(query => !query.accessId || Boolean(query.projectId), "Specify projectId when accessId is provided");
export const mentorChatReadSchema = z.object({ messageId: z.string().uuid() }).strict();
export const mentorResourceInboxSchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(160).default(""),
  projectId: z.string().uuid().optional(),
  paperId: z.string().uuid().optional(),
  resourceId: z.string().uuid().optional(),
  category: z.enum(mentorResourceCategories).default("ALL"),
  sort: z.enum(mentorResourceSorts).default("newest"),
}).strict();
export const progressPeriodPresetSchema = z.enum(["SINCE_LAST", "7D", "14D", "30D", "CUSTOM"]);
export const progressIncludedSectionsSchema = z.object({
  metrics: z.boolean().default(true),
  tasks: z.boolean().default(true),
  milestones: z.boolean().default(true),
  screening: z.boolean().default(true),
  evidence: z.boolean().default(true),
  gaps: z.boolean().default(true),
  manuscripts: z.boolean().default(true),
}).strict();
export const progressEvidenceRefSchema = z.object({
  kind: z.enum(["SHARE", "TASK", "MILESTONE", "GAP", "MANUSCRIPT", "PAPER"]),
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(240),
  shareId: z.string().uuid().optional(),
}).strict();
export const progressPeriodInputSchema = z.object({
  preset: progressPeriodPresetSchema,
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
}).strict();
export const progressMetricsQuerySchema = z.object({
  preset: progressPeriodPresetSchema.default("SINCE_LAST"),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  accessId: z.string().uuid().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.preset === "CUSTOM" && (!v.from || !v.to)) ctx.addIssue({ code: "custom", message: "Custom period requires from and to timestamps." });
  if (v.from && v.to && Date.parse(v.from) > Date.parse(v.to)) ctx.addIssue({ code: "custom", message: "Start timestamp must not be after end timestamp." });
});
export const mentorTaskProposalSchema = z.object({
  title: z.string().trim().min(3).max(240),
  expectedOutcome: z.string().trim().min(3).max(4000),
  suggestedDueAt: z.string().datetime({ offset: true }).nullable().optional(),
  sourceFeedbackId: z.string().uuid().nullable().optional(),
  evidenceSummary: z.string().trim().max(1000).optional(),
}).strict();
export const mentorGuidanceIntentSchema = z.object({
  type: z.enum(["QUESTION", "SUGGESTION", "CHECK_IN"]),
  title: z.string().trim().min(3).max(160),
  responseRequested: z.boolean(),
  recommendedPaperId: z.string().regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24})$/i).optional(),
  checkIn: z.object({
    completed: z.string().trim().max(1000),
    difficulties: z.string().trim().max(1000),
    questions: z.string().trim().max(1000),
    nextSteps: z.string().trim().max(1000),
    agreedFrequency: z.string().trim().max(100).optional(),
    period: progressPeriodInputSchema.optional(),
    includedSections: progressIncludedSectionsSchema.optional(),
    evidenceRefs: z.array(progressEvidenceRefSchema).max(20).optional(),
  }).strict().optional(),
  taskProposal: mentorTaskProposalSchema.optional(),
}).strict().superRefine((v, ctx) => {
  if (v.type === "CHECK_IN" && (!v.checkIn || ![v.checkIn.completed, v.checkIn.difficulties, v.checkIn.questions, v.checkIn.nextSteps].some(Boolean))) ctx.addIssue({ code: "custom", message: "Describe the progress update." });
  if (v.type !== "CHECK_IN" && v.checkIn) ctx.addIssue({ code: "custom", message: "Progress fields require a check-in." });
  if (v.type === "QUESTION" && !v.responseRequested) ctx.addIssue({ code: "custom", message: "A question must request a response." });
  if (v.recommendedPaperId && v.type !== "SUGGESTION") ctx.addIssue({ code: "custom", message: "Recommend a paper as a suggestion." });
  if (v.taskProposal && v.type !== "SUGGESTION") ctx.addIssue({ code: "custom", message: "Task proposals apply only to suggestions." });
});
export const assignMentorTaskSchema = z.object({
  title: z.string().trim().min(3).max(160),
  expectedOutcome: z.string().trim().min(3).max(4000),
  assigneeId: z.string().uuid(),
  dueAt: z.string().datetime().nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  shareId: z.string().uuid().nullable().optional(),
  sourceFeedbackId: z.string().uuid().nullable().optional(),
  clientKey: z.string().uuid(),
}).strict();

export const withdrawMentorTaskSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(3).max(2000),
}).strict();

export const acceptTaskProposalSchema = z.object({
  expectedVersion: z.number().int().positive(),
  clientKey: z.string().uuid(),
  mode: z.enum(["CREATE", "LINK"]).default("CREATE"),
  title: z.string().trim().min(1).max(240).optional(),
  description: z.string().trim().max(10000).default(""),
  assigneeId: z.string().uuid().nullable().optional(),
  dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  milestoneId: z.string().uuid().nullable().optional(),
  existingTaskId: z.string().uuid().optional(),
  response: z.string().trim().max(2000).default(""),
}).strict().superRefine((v, ctx) => {
  if (v.mode === "CREATE" && (!v.title || !v.title.trim())) ctx.addIssue({ code: "custom", message: "Task title is required." });
  if (v.mode === "LINK" && !v.existingTaskId) ctx.addIssue({ code: "custom", message: "Existing task ID is required." });
});
export const reportTaskResultSchema = z.object({
  taskId: z.string().uuid(),
  summary: z.string().trim().min(3).max(4000),
  evidenceShareId: z.string().uuid().nullable().optional(),
  limitations: z.string().trim().max(1000).optional(),
  clientKey: z.string().uuid(),
}).strict();
export const reviewMentorTaskResultSchema = z.object({
  resultId: z.string().uuid(),
  outcome: z.enum(["NEEDS_SUPPLEMENT", "CONFIRMED"]),
  note: z.string().trim().max(2000),
  clientKey: z.string().uuid(),
}).strict().refine(input => input.outcome !== "NEEDS_SUPPLEMENT" || input.note.length >= 3, "Describe what the team should add.");
export const mentorChatReferenceKinds = ["PAPER", "TASK", "MANUSCRIPT_SNAPSHOT", "SUBMISSION_REVISION"] as const;
export const mentorChatReferenceSchema = z.object({
  kind: z.enum(mentorChatReferenceKinds),
  id: z.string().uuid(),
}).strict();
export const mentorChatReferenceListSchema = z.object({
  kind: z.enum(mentorChatReferenceKinds),
  q: z.string().trim().max(200).default(""),
  page: z.coerce.number().int().min(1).max(1000).default(1),
}).strict();
export const mentorFeedbackSchema = z.object({
  shareId: z.string().uuid().nullable().default(null),
  replyToId: z.string().uuid().nullable().default(null),
  kind: z.enum(["MESSAGE", "COMMENT", "SUGGESTION", "REVIEW"]),
  body: z.string().trim().max(5000).default(""),
  creditRoles: uniqueCreditRoles.default([]),
  clientKey: z.string().uuid(),
  guidance: mentorGuidanceIntentSchema.optional(),
  reference: mentorChatReferenceSchema.optional(),
}).strict().superRefine((v, ctx) => {
  if (v.guidance && (v.replyToId || v.kind !== "MESSAGE" || v.creditRoles.length)) {
    ctx.addIssue({ code: "custom", message: "Start guidance as an unattributed message thread." });
  }
  if (v.reference && (v.kind !== "MESSAGE" || v.shareId || v.guidance)) {
    ctx.addIssue({ code: "custom", message: "Research references can only be attached to mentoring chat messages." });
  }
  if (!v.body && !v.reference) {
    ctx.addIssue({ code: "custom", path: ["body"], message: "Message body is required." });
  }
});
export const mentorFeedbackStatusSchema = z.object({ expectedVersion: z.number().int().positive(), status: z.enum(["ACCEPTED", "REJECTED", "RESOLVED", "WITHDRAWN"]), response: z.string().trim().max(2000), resultingRevisionRef: z.string().trim().max(120).nullable().optional() }).strict();
export const mentorAgreementSchema = z.object({ creditRoles: uniqueCreditRoles.refine(roles => roles.length > 0, "Chọn ít nhất một vai trò đóng góp"), acknowledgement: z.string().trim().min(3).max(3000), note: z.string().trim().max(2000).default(""), clientKey: z.string().uuid() }).strict();
export const mentorAgreementResponseSchema = z.object({ status: z.enum(["ACCEPTED", "REJECTED", "WITHDRAWN"]), confirmed: z.literal(true) }).strict();

export const mentorPaperShareSchema = z.object({ kind: z.literal("PAPER"), resourceId: z.string().uuid(), accessMode: z.enum(["VIEW", "COMMENT"]), expectedVersion: z.number().int().positive(), message: z.string().trim().max(2000).optional() }).strict();
export const mentorResourceWriteSchema = z.union([mentorPaperShareSchema, mentorShareSchema.innerType().extend({ expectedVersion: z.number().int().positive() }).refine(v => v.kind !== "MANUSCRIPT" || Boolean(v.sectionKey), "Chọn phần bản thảo")]);
