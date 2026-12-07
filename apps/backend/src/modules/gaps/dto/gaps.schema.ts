import { z } from "zod";
import { databaseIdSchema } from "../../../common/validation/database-id.js";
import { QuestionFacetsSchema } from "../../gap-closure/dto/closure.schema.js";

const ObjectIdSchema = databaseIdSchema;
const SelectedPaperIdsSchema = z
  .array(ObjectIdSchema)
  .max(10, "selectedPaperIds cannot exceed 10 papers")
  .transform((ids) => Array.from(new Set(ids)));
const ResearchQuestionSchema = z.string().trim().min(3).max(500).optional();

/** Body of POST /api/v1/gaps/analyze. */
export const AnalyzeGapSchema = z
  .object({
    topic: z.string().trim().min(3).max(200),
    researchQuestion: ResearchQuestionSchema,
    projectId: z.string().optional(),
    /** Research brief this analysis continues; must belong to the caller. */
    briefId: z.string().uuid().optional(),
    synthesisRevisionId: z.string().uuid().optional(),
    projectDiscovery: z.boolean().optional(),
    analysisSetId: z.string().uuid().optional(),
    yearFrom: z.coerce.number().int().min(1900).max(2100).optional(),
    yearTo: z.coerce.number().int().min(1900).max(2100).optional(),
    selectedPaperIds: SelectedPaperIdsSchema.optional(),
    // Same default as the evidence preview, so an unreviewed request retrieves the same way the preview did.
    evidenceMode: z.enum(["auto", "selected", "hybrid"]).default("hybrid"),
  })
  .superRefine((body, ctx) => {
    if (body.analysisSetId && !body.projectDiscovery) ctx.addIssue({ code: "custom", message: "Analysis sets require project discovery", path: ["analysisSetId"] });
    if (body.projectId && !body.projectDiscovery && !body.synthesisRevisionId) ctx.addIssue({ code: "custom", message: "Review the project synthesis before finding gaps", path: ["synthesisRevisionId"] });
    if (body.projectDiscovery && (!body.projectId || body.evidenceMode !== "selected" || body.synthesisRevisionId)) ctx.addIssue({ code: "custom", message: "Project discovery requires selected project papers", path: ["projectDiscovery"] });
    if (body.synthesisRevisionId && (!body.projectId || body.evidenceMode !== "selected")) ctx.addIssue({ code: "custom", message: "A project synthesis requires selected evidence mode", path: ["synthesisRevisionId"] });
    if (body.yearFrom !== undefined && body.yearTo !== undefined && body.yearFrom > body.yearTo) {
      ctx.addIssue({ code: "custom", message: "yearFrom must be <= yearTo", path: ["yearFrom"] });
    }
    if (body.evidenceMode === "selected" && (body.selectedPaperIds?.length ?? 0) < (body.projectDiscovery ? 2 : 3)) {
      ctx.addIssue({
        code: "custom",
        message: body.projectDiscovery ? "Select at least 2 relevant papers" : "Select at least 3 evidence papers",
        path: ["selectedPaperIds"],
      });
    }
  });

/** Body of POST /api/v1/gaps/evidence-preview. This endpoint does not charge credits. */
export const PreviewGapEvidenceSchema = z
  .object({
    topic: z.string().trim().min(3).max(200),
    researchQuestion: ResearchQuestionSchema,
    projectId: z.string().optional(),
    yearFrom: z.coerce.number().int().min(1900).max(2100).optional(),
    yearTo: z.coerce.number().int().min(1900).max(2100).optional(),
    selectedPaperIds: SelectedPaperIdsSchema.optional(),
    evidenceMode: z.enum(["auto", "selected", "hybrid"]).default("hybrid"),
  })
  .refine(
    (body) => body.yearFrom === undefined || body.yearTo === undefined || body.yearFrom <= body.yearTo,
    { message: "yearFrom must be <= yearTo", path: ["yearFrom"] },
  );

/** Body of POST /api/v1/gaps/enrich-corpus. */
export const EnrichGapCorpusSchema = z.object({ topic: z.string().trim().min(3).max(200) }).strict();
export type EnrichGapCorpusDto = z.infer<typeof EnrichGapCorpusSchema>;

/** Params of GET /api/v1/gaps/enrich-corpus/:jobId. */
export const EnrichGapCorpusJobParamsSchema = z.object({ jobId: z.string().regex(/^gap-enrich-[a-f0-9]{8,64}-\d+$/) });

/** Query params of GET /api/v1/gaps/analyze/active. Without projectId only personal runs are returned. */
export const ActiveGapAnalysisQuerySchema = z.object({
  projectId: databaseIdSchema.optional(),
});

/** Query params of GET /api/v1/gaps. */
export const ListGapsQuerySchema = z.object({
  imported: z.preprocess(value => value === "true" ? true : value === "false" ? false : value, z.boolean()).optional(),
  analysisId: databaseIdSchema.optional(),
  assessmentStatus: z.enum(["PROPOSED", "IN_REVIEW", "NEEDS_MORE_EVIDENCE", "TEAM_SUPPORTED", "REJECTED"]).optional(),
  topic: z.string().trim().max(200).optional(),
  search: z.string().trim().max(200).optional(),
  minConfidence: z.coerce.number().min(0).max(1).optional(),
  source: z.enum(["report", "standalone"]).optional(),
  status: z.enum(["active", "resolved", "dismissed"]).default("active"),
  sortBy: z
    .enum(["recommended", "evidence", "confidence", "papers", "newest", "ai_only_last"])
    .default("recommended"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  projectId: z.string().optional(),
  /** HUMAN: candidates written by people (manual or from a project limitation); AI_ASSISTED: discovery output. */
  origin: z.enum(["HUMAN", "AI_ASSISTED"]).optional(),
  corpusId: databaseIdSchema.optional(),
  /** One gap, for deep links (?gap=<id>). Still limited to what the caller may list. */
  gapId: databaseIdSchema.optional(),
});

/** Body of PATCH /api/v1/gaps/:id. */
export const PatchGapSchema = z.object({
  status: z.enum(["active", "resolved", "dismissed"]),
});

export type AnalyzeGapDto = z.infer<typeof AnalyzeGapSchema>;
export type PreviewGapEvidenceDto = z.infer<typeof PreviewGapEvidenceSchema>;
export type ListGapsQuery = z.infer<typeof ListGapsQuerySchema>;
export type ActiveGapAnalysisQuery = z.infer<typeof ActiveGapAnalysisQuerySchema>;
export type PatchGapDto = z.infer<typeof PatchGapSchema>;

/** Params of the directions routes: /api/v1/gaps/:id/directions. */
export const GapIdParamsSchema = z.object({
  id: databaseIdSchema,
});

/** Body of POST /api/v1/gaps/:id/directions. */
export const DirectionsBodySchema = z.object({
  force: z.boolean().optional(),
});
export type DirectionsBody = z.infer<typeof DirectionsBodySchema>;

export const GapCandidateSchema = z.object({
  topic: z.string().trim().min(3).max(300),
  projectId: ObjectIdSchema.optional(),
  corpusId: ObjectIdSchema.optional(),
  title: z.string().trim().min(3).max(200),
  gapType: z.enum(["COVERAGE_GAP", "EMPIRICAL_VALIDATION_GAP", "CONTRADICTORY_EVIDENCE_GAP", "CONTEXT_GAP", "METHODOLOGICAL_GAP", "OUTCOME_GAP", "TEMPORAL_GAP", "EMERGING_GAP", "MISSING_CONNECTION_GAP", "ASSUMPTION_GAP", "OTHER"]),
  scope: z.string().trim().max(5010).optional(),
  establishedKnowledge: z.string().trim().min(10).max(10000),
  observedLimitation: z.string().trim().min(10).max(10000),
  missingEvidence: z.string().trim().min(10).max(10000),
  significanceExplanation: z.string().trim().min(10).max(10000),
  suggestedResearchQuestion: z.string().trim().max(5000).optional(),
  /** PICOC facets of suggestedResearchQuestion (each <= 300 chars), used by the closure check. */
  questionFacets: QuestionFacetsSchema.optional(),
  gapConfidence: z.enum(["LOW", "MODERATE", "HIGH"]),
  researchPriority: z.enum(["LOW", "MODERATE", "HIGH"]),
}).strict();
export const GapEvidenceRecordSchema = z.object({
  paperId: ObjectIdSchema,
  evidenceKind: z.enum(["SUPPORTING", "COUNTER"]),
  evidenceType: z.string().trim().min(2).max(120),
  excerpt: z.string().trim().min(2).max(10000),
  explanation: z.string().trim().min(10).max(5000),
  expectedVersion: z.number().int().positive().optional(),
}).strict();
export const RevisePersonalGapSchema = GapCandidateSchema.pick({
  title: true,
  scope: true,
  establishedKnowledge: true,
  observedLimitation: true,
  missingEvidence: true,
  significanceExplanation: true,
  suggestedResearchQuestion: true,
  questionFacets: true,
}).extend({ expectedVersion: z.number().int().positive() }).partial().required({ expectedVersion: true });
export const RequestGapValidationSchema = z.object({ expectedVersion: z.number().int().positive().optional() }).strict().optional();
/** Query params of GET /api/v1/gaps/validation-queue. */
export const ValidationQueueQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
export type ValidationQueueQuery = z.infer<typeof ValidationQueueQuerySchema>;
export const GapValidationSchema = z.object({
  expectedVersion: z.number().int().positive(),
  action: z.enum(["VALIDATE", "CHALLENGE", "REQUEST_EVIDENCE", "SUGGEST_EVIDENCE", "REFINE_SCOPE", "REJECT"]),
  comment: z.string().trim().min(10).max(10000),
  suggestedChanges: z.string().trim().max(10000).optional(),
}).strict();
