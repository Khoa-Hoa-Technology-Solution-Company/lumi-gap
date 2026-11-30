import { z } from "zod";
import { databaseIdSchema } from "../../../common/validation/database-id.js";
export const mentorReviewScopeSchema = z.object({
  mode: z.enum(["FULL", "FOCUSED", "EXCERPT"]),
  sections: z.array(z.object({ filePath: z.string().min(1).max(240), title: z.string().trim().min(1).max(300), fromLine: z.number().int().min(1), toLine: z.number().int().min(1) }).strict()).max(20).optional(),
  locator: z.string().trim().max(500).optional(), pages: z.array(z.number().int().min(1).max(1000)).min(1).max(100).optional(),
}).strict().superRefine((scope, ctx) => {
  if (scope.mode === "EXCERPT" && (!scope.pages?.length || scope.sections?.length || scope.locator)) ctx.addIssue({ code: "custom", message: "Select only the PDF pages to share." });
  if (scope.mode !== "EXCERPT" && scope.pages?.length) ctx.addIssue({ code: "custom", message: "Page restriction requires EXCERPT scope." });
  if (scope.mode === "FULL" && (scope.sections?.length || scope.locator)) ctx.addIssue({ code: "custom", message: "Use FOCUSED scope for feedback locators." });
  if (scope.mode === "FOCUSED" && !scope.sections?.length && !scope.locator) ctx.addIssue({ code: "custom", message: "Choose a section or describe the feedback focus." });
  if (scope.pages && new Set(scope.pages).size !== scope.pages.length) ctx.addIssue({ code: "custom", message: "Duplicate PDF pages are not allowed." });
});
export const mentorArtifactPreviewSchema = z.object({ projectId: databaseIdSchema, manuscriptSnapshotId: z.string().uuid(), compilationId: z.string().uuid(), reviewScope: mentorReviewScopeSchema.optional() }).strict();
export const mentorManuscriptContextSchema = z.object({ projectId: databaseIdSchema, manuscriptId: z.string().uuid().optional(), submissionId: databaseIdSchema.optional(), snapshotId: z.string().uuid().optional(), compilationId: z.string().uuid().optional(), pages: z.string().max(500).optional(), scope: z.enum(["FULL", "FOCUSED", "EXCERPT"]).optional() }).strict();
export const mentorManuscriptSendSchema = z.object({
  projectId: databaseIdSchema, mentorId: databaseIdSchema, clientKey: z.string().uuid(),
  source: z.enum(["SNAPSHOT", "PDF"]), manuscriptSnapshotId: z.string().uuid().optional(), compilationId: z.string().uuid().optional(),
  submissionId: databaseIdSchema.optional(), expectedRevisionNumber: z.coerce.number().int().min(1).optional(),
  title: z.string().trim().min(2).max(300).optional(), message: z.string().trim().max(5000).optional(),
  reviewScope: mentorReviewScopeSchema.optional(), previewChecksum: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  responses: z.array(z.object({ revisionItemId: z.string().uuid(), responseText: z.string().trim().min(1).max(10000) }).strict()).max(100).optional(),
}).strict().superRefine((input, context) => {
  if (input.source === "SNAPSHOT" && (!input.manuscriptSnapshotId || !input.compilationId)) context.addIssue({ code: "custom", message: "Select the compiled PDF of a saved manuscript snapshot." });
  if (input.source === "PDF" && (input.manuscriptSnapshotId || input.compilationId)) context.addIssue({ code: "custom", message: "An uploaded PDF cannot claim a LaTeX snapshot." });
  if (input.source === "PDF" && input.reviewScope?.mode === "EXCERPT") context.addIssue({ code: "custom", message: "Page extraction requires a compiled LumiGap manuscript." });
  if (input.source === "PDF" && input.reviewScope?.sections?.length) context.addIssue({ code: "custom", message: "Use a manual feedback locator for an external PDF." });
  if (input.reviewScope?.mode === "EXCERPT" && !input.previewChecksum) context.addIssue({ code: "custom", message: "Preview the extracted PDF before sending." });
  if (new Set(input.responses?.map(item => item.revisionItemId)).size !== (input.responses?.length ?? 0)) context.addIssue({ code: "custom", message: "Duplicate revision responses are not allowed." });
});
