import { z } from "zod";
import { databaseIdSchema } from "../../../common/validation/database-id.js";
import { createProjectSchema } from "../../projects/project.controller.js";

const kindSchema = z.enum(["field-validation", "reproducibility", "transfer"]);

export const BriefIdParamsSchema = z.object({ id: z.string().uuid() });

export const CreateResearchBriefSchema = z.object({
  forecastRunId: z.string().uuid(),
  topicId: z.string().trim().min(1).max(64),
  directionKind: kindSchema.optional(),
  language: z.enum(["vi", "en"]).default("vi"),
}).strict();

export const ListResearchBriefsQuerySchema = z.object({
  status: z.enum(["DRAFT", "CONVERTED", "ARCHIVED"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict();

const selectedQuestionSchema = z.object({
  question: z.string().trim().min(3).max(1000),
  scope: z.string().trim().max(2000),
  evidenceToSeek: z.string().trim().max(2000),
  whyNow: z.string().trim().max(1000),
  paperIds: z.array(z.string().trim().min(1).max(64)).max(10),
  kind: kindSchema.nullable(),
  edited: z.boolean(),
}).strict();

export const UpdateResearchBriefSchema = z.object({
  selectedQuestion: selectedQuestionSchema.nullable().optional(),
  seedPaperIds: z.array(databaseIdSchema).max(10).optional(),
  status: z.enum(["DRAFT", "ARCHIVED"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const AddResearchBriefPaperSchema = z.object({ openalexId: z.string().trim().regex(/^W\d{1,20}$/) }).strict();

const carryOverSchema = z.object({
  attachSeedPapers: z.boolean().default(true),
  attachGapPapers: z.boolean().default(true),
  followTopic: z.boolean().default(false),
}).strict();

/**
 * The project form fields (validated by the shared createProjectSchema, which is strict and cannot be extended)
 * plus what to carry over from the brief.
 */
export const CreateProjectFromBriefSchema = z.record(z.unknown()).transform((raw, ctx) => {
  const { attachSeedPapers, attachGapPapers, followTopic, ...rest } = raw;
  const carry = carryOverSchema.safeParse({ attachSeedPapers, attachGapPapers, followTopic });
  const project = createProjectSchema.safeParse(rest);
  for (const result of [carry, project]) {
    if (!result.success) for (const issue of result.error.issues) ctx.addIssue(issue);
  }
  if (!carry.success || !project.success) return z.NEVER;
  return { project: project.data, ...carry.data };
});

export type CreateResearchBriefBody = z.infer<typeof CreateResearchBriefSchema>;
export type ListResearchBriefsQuery = z.infer<typeof ListResearchBriefsQuerySchema>;
export type UpdateResearchBriefBody = z.infer<typeof UpdateResearchBriefSchema>;
export type CreateProjectFromBriefBody = z.infer<typeof CreateProjectFromBriefSchema>;
