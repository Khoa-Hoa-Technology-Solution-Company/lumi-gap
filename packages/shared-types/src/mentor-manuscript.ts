/** Centralized effective PDF upload & validation limits for manuscript submissions. */
export const MANUSCRIPT_PDF_MAX_BYTES = 50 * 1024 * 1024; // 50 MiB (within nginx 61m limit)
export const MANUSCRIPT_PDF_MAX_MB = 50;
export const MANUSCRIPT_PDF_RECOMMENDED_BYTES = 10 * 1024 * 1024; // 10 MiB recommended for faster preview/upload
export const MANUSCRIPT_PDF_RECOMMENDED_MB = 10;
export const MANUSCRIPT_PDF_MAX_PAGES = 1000;

export type PdfValidationErrorCode =
  | "PDF_EMPTY"
  | "PDF_TOO_LARGE"
  | "PDF_INVALID_FORMAT"
  | "PDF_PASSWORD_PROTECTED"
  | "PDF_CORRUPTED"
  | "PDF_PAGE_LIMIT_EXCEEDED"
  | "PDF_VALIDATION_TIMEOUT"
  | "PDF_VALIDATION_RESOURCE_LIMIT"
  | "PDF_VALIDATION_UNAVAILABLE";

export interface MentorManuscriptSendInput {
  formalReviewRequired?: boolean;
  projectId: string; mentorId: string; clientKey: string; source: "SNAPSHOT" | "PDF";
  manuscriptSnapshotId?: string; compilationId?: string; submissionId?: string;
  reviewScope?: MentorReviewScope; previewChecksum?: string; previewProof?: string;
  expectedRevisionNumber?: number; title?: string; message?: string;
  responses?: Array<{ revisionItemId: string; responseText: string }>;
}
export interface MentorManuscriptSendResult {
  submissionId: string; revisionId: string; revisionNumber: number;
  requestId: string; assignmentId: string; reused: boolean;
}
export interface MentorManuscriptContext {
  submission: { id: string; title: string; currentRevisionNumber: number; sourceManuscriptId: string | null; reviewScope?: MentorReviewScopeView } | null;
  requests: Array<{
    id: string;
    mentorId: string;
    status: string;
    formalReviewRequired?: boolean;
    revisionId: string;
    items: Array<{
      id: string;
      description: string;
      priority: string;
      optional?: boolean;
      locator?: string | null;
      criterionKey?: string | null;
    }>;
  }>;
}

/** Document visibility and requested feedback focus are independent. */
export interface MentorReviewSection { filePath: string; title: string; fromLine: number; toLine: number }
export interface MentorReviewScope { mode: "FULL" | "FOCUSED" | "EXCERPT"; sections?: MentorReviewSection[]; locator?: string; pages?: number[] }
export interface MentorReviewScopeView extends MentorReviewScope { sourceVersion?: number; originalPageCount?: number; checksum?: string }
export interface MentorArtifactPreviewInput { projectId: string; manuscriptSnapshotId: string; compilationId?: string; reviewScope?: MentorReviewScope }

export function parseMentorReviewPages(value: string): number[] {
  if (!value.trim() || value.length > 500) throw new Error("Enter page numbers, for example 1, 3-5.");
  const pages = new Set<number>();
  for (const part of value.split(",")) {
    const match = part.trim().match(/^(\d{1,4})(?:\s*-\s*(\d{1,4}))?$/);
    if (!match) throw new Error("Enter page numbers, for example 1, 3-5.");
    const start = Number(match[1]), end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > MANUSCRIPT_PDF_MAX_PAGES || end - start >= 100) throw new Error("Choose up to 100 valid pages.");
    for (let page = start; page <= end; page++) pages.add(page);
    if (pages.size > 100) throw new Error("Choose up to 100 valid pages.");
  }
  return [...pages].sort((a,b) => a-b);
}
