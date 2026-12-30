import { z } from "zod";
import { databaseIdSchema } from "../../../common/validation/database-id.js";

const objectId = databaseIdSchema;

export const ProjectChatParamsSchema = z.object({
  id: objectId,
});

export const ProjectChatMessageParamsSchema = ProjectChatParamsSchema.extend({
  messageId: objectId,
});

export const ProjectChatScopeSchema = z.enum(["private", "team"]).default("private");

export const SendProjectChatMessageSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  scope: ProjectChatScopeSchema,
  clientKey: z.string().uuid().optional(),
  paperId: databaseIdSchema.optional(),
  selectedPassage: z.object({
    quote: z.string().trim().min(1).max(2000),
    locator: z.string().trim().max(200).optional(),
    sourceScope: z.enum(["ABSTRACT", "FULL_TEXT", "UNSPECIFIED"]).optional(),
  }).strict().optional(),
});

export const ListProjectChatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  scope: ProjectChatScopeSchema,
  beforeId: objectId.optional(),
  paperId: databaseIdSchema.optional(),
});

export type ListProjectChatQuery = z.infer<typeof ListProjectChatQuerySchema>;

export const ClearProjectPaperChatQuerySchema = z.object({
  paperId: databaseIdSchema,
});

export type ClearProjectPaperChatQuery = z.infer<typeof ClearProjectPaperChatQuerySchema>;

export const StreamProjectChatQuerySchema = z.object({
  scope: ProjectChatScopeSchema.default("team"),
});

export const PinProjectChatMessageSchema = z.object({
  pinned: z.boolean(),
});
