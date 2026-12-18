import { z } from "zod";
import { paginationSchema } from "../../../common/validation/database-id.js";
import { catalogIdSchema } from "../../taxonomy/dto/taxonomy.schema.js";

const effectSchema = z.enum(["include", "exclude"]);

export const TagRuleInputSchema = z.discriminatedUnion("ruleKind", [
  z.object({ ruleKind: z.literal("topic"), researchTopicId: catalogIdSchema, effect: effectSchema.optional() }),
  z.object({ ruleKind: z.literal("keyword"), keywordId: catalogIdSchema, effect: effectSchema.optional() }),
]);

const rulesSchema = z.array(TagRuleInputSchema).max(200);
const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must look like #1a2b3c");
const slugSchema = z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Invalid slug");

export const ListTagsQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["active", "archived"]).default("active"),
});
export type ListTagsQuery = z.infer<typeof ListTagsQuerySchema>;

export const CreateTagSchema = z.object({
  name: z.string().trim().min(1).max(200),
  slug: slugSchema.optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  color: colorSchema.nullable().optional(),
  rules: rulesSchema.optional(),
});
export type CreateTagInput = z.infer<typeof CreateTagSchema>;

/** Most taxonomy nodes one "Create tags" click may turn into tags. */
export const MAX_TAGS_FROM_TAXONOMY = 50;

export const CreateTagsFromTaxonomySchema = z.object({
  nodeIds: z.array(catalogIdSchema).min(1).max(MAX_TAGS_FROM_TAXONOMY),
}).strict();
export type CreateTagsFromTaxonomyInput = z.infer<typeof CreateTagsFromTaxonomySchema>;

export const ListTagSuggestionsQuerySchema = z.object({
  status: z.enum(["pending", "accepted", "dismissed"]).default("pending"),
});
export type ListTagSuggestionsQuery = z.infer<typeof ListTagSuggestionsQuerySchema>;

export const AcceptTagSuggestionSchema = z.object({
  /** Overrides the suggested name. */
  name: z.string().trim().min(1).max(200).optional(),
}).strict().default({});
export type AcceptTagSuggestionInput = z.infer<typeof AcceptTagSuggestionSchema>;

export const MergeTagSuggestionSchema = z.object({ tagId: catalogIdSchema }).strict();
export type MergeTagSuggestionInput = z.infer<typeof MergeTagSuggestionSchema>;

/** Body of DELETE /admin/tags/:id/permanent: the tag name, typed by the admin. */
export const DeleteTagPermanentlySchema = z.object({ confirmName: z.string().min(1).max(200) }).strict();
export type DeleteTagPermanentlyInput = z.infer<typeof DeleteTagPermanentlySchema>;

export const UpdateTagSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  color: colorSchema.nullable().optional(),
  status: z.enum(["active", "archived"]).optional(),
}).refine((value) => Object.keys(value).length > 0, "Provide at least one field to update");
export type UpdateTagInput = z.infer<typeof UpdateTagSchema>;

export const ReplaceRulesSchema = z.object({ rules: rulesSchema });
export type ReplaceRulesInput = z.infer<typeof ReplaceRulesSchema>;

export const ListTagPapersQuerySchema = paginationSchema.extend({
  source: z.enum(["rule", "embedding", "manual", "blocked"]).optional(),
  q: z.string().trim().max(200).optional(),
});
export type ListTagPapersQuery = z.infer<typeof ListTagPapersQuerySchema>;

export const AddTagPapersSchema = z.object({
  paperIds: z.array(catalogIdSchema).min(1).max(100),
});
export type AddTagPapersInput = z.infer<typeof AddTagPapersSchema>;

export const TagPaperParamsSchema = z.object({ id: catalogIdSchema, paperId: catalogIdSchema });
