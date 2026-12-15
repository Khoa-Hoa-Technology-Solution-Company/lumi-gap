import { z } from "zod";

export type WorkspaceMode = "feedback" | "rubric";

const reviewModeDraftSchema = z.object({
  overallComment: z.string().max(20000),
  requiredRevisions: z.array(z.object({
    priority: z.enum(["MAJOR", "MINOR", "SUGGESTION"]),
    description: z.string().max(5000),
    locator: z.string().max(500).optional(),
    criterionKey: z.string().max(80).optional(),
    quotation: z.string().max(5000).optional(),
    requiresAction: z.boolean().optional(),
    integrityCheckKey: z.string().max(80).optional(),
  })).max(30),
});

const reviewModeDraftsSchema = z.object({
  feedback: reviewModeDraftSchema,
  rubric: reviewModeDraftSchema,
});

export type ReviewModeDrafts = z.infer<typeof reviewModeDraftsSchema>;

export const emptyReviewModeDrafts: ReviewModeDrafts = {
  feedback: { overallComment: "", requiredRevisions: [] },
  rubric: { overallComment: "", requiredRevisions: [] },
};

export function readReviewModeDrafts(key: string): ReviewModeDrafts | undefined {
  try {
    const saved = sessionStorage.getItem(key);
    if (!saved) return;
    const result = reviewModeDraftsSchema.safeParse(JSON.parse(saved));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

export function writeReviewModeDrafts(key: string, drafts: ReviewModeDrafts | undefined) {
  try {
    if (drafts) sessionStorage.setItem(key, JSON.stringify(drafts));
    else sessionStorage.removeItem(key);
  } catch {
    // Keep the mounted drafts editable when browser storage is unavailable.
  }
}
