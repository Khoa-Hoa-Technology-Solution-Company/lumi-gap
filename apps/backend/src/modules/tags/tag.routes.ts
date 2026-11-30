import { Router } from "express";
import { requireAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { validate } from "../../common/middleware/validate.js";
import { CatalogIdParamsSchema } from "../taxonomy/dto/taxonomy.schema.js";
import {
  AcceptTagSuggestionSchema, AddTagPapersSchema, DeleteTagPermanentlySchema, CreateTagSchema, CreateTagsFromTaxonomySchema, ListTagPapersQuerySchema,
  ListTagSuggestionsQuerySchema, ListTagsQuerySchema, MergeTagSuggestionSchema, ReplaceRulesSchema, TagPaperParamsSchema,
  UpdateTagSchema,
} from "./dto/tag.schema.js";
import { tagController } from "./tag.controller.js";

/** Admin management of curated tags and their rules. Mounted at /admin/tags. */
export const tagRouter: Router = Router();

tagRouter.use(requireAuth, requireSystemRole("ADMIN"));

tagRouter.get("/", validate(ListTagsQuerySchema, "query"), tagController.list);
tagRouter.post("/", validate(CreateTagSchema), tagController.create);
// Declared before the /:id routes so "apply-all" is never captured as an id.
tagRouter.post("/apply-all", tagController.applyAll);
tagRouter.post("/from-taxonomy", validate(CreateTagsFromTaxonomySchema), tagController.createFromTaxonomy);
// Suggested tags: candidates from the tagging worker. Nothing changes until one is accepted or merged.
tagRouter.get("/suggestions", validate(ListTagSuggestionsQuerySchema, "query"), tagController.listSuggestions);
tagRouter.post("/suggestions/refresh", tagController.refreshSuggestions);
tagRouter.post(
  "/suggestions/:id/accept",
  validate(CatalogIdParamsSchema, "params"),
  validate(AcceptTagSuggestionSchema),
  tagController.acceptSuggestion,
);
tagRouter.post(
  "/suggestions/:id/merge",
  validate(CatalogIdParamsSchema, "params"),
  validate(MergeTagSuggestionSchema),
  tagController.mergeSuggestion,
);
tagRouter.post("/suggestions/:id/dismiss", validate(CatalogIdParamsSchema, "params"), tagController.dismissSuggestion);
tagRouter.post("/suggestions/:id/restore", validate(CatalogIdParamsSchema, "params"), tagController.restoreSuggestion);
tagRouter.get("/:id", validate(CatalogIdParamsSchema, "params"), tagController.get);
tagRouter.patch("/:id", validate(CatalogIdParamsSchema, "params"), validate(UpdateTagSchema), tagController.update);
tagRouter.put(
  "/:id/rules",
  validate(CatalogIdParamsSchema, "params"),
  validate(ReplaceRulesSchema),
  tagController.replaceRules,
);
// DELETE /:id archives (reversible). Permanent deletion is a separate, guarded route for archived tags only.
tagRouter.delete("/:id", validate(CatalogIdParamsSchema, "params"), tagController.archive);
tagRouter.get("/:id/delete-impact", validate(CatalogIdParamsSchema, "params"), tagController.deleteImpact);
tagRouter.delete(
  "/:id/permanent",
  validate(CatalogIdParamsSchema, "params"),
  validate(DeleteTagPermanentlySchema),
  tagController.deletePermanently,
);
tagRouter.get("/:id/preview", validate(CatalogIdParamsSchema, "params"), tagController.preview);
tagRouter.post("/:id/apply", validate(CatalogIdParamsSchema, "params"), tagController.apply);
tagRouter.get(
  "/:id/papers",
  validate(CatalogIdParamsSchema, "params"),
  validate(ListTagPapersQuerySchema, "query"),
  tagController.listPapers,
);
tagRouter.post(
  "/:id/papers",
  validate(CatalogIdParamsSchema, "params"),
  validate(AddTagPapersSchema),
  tagController.addPapers,
);
tagRouter.delete("/:id/papers/:paperId", validate(TagPaperParamsSchema, "params"), tagController.removePaper);
tagRouter.post("/:id/papers/:paperId/unblock", validate(TagPaperParamsSchema, "params"), tagController.unblockPaper);
