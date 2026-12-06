import { AppError } from "../../common/exceptions/app-error.js";
import { validateMentorPdf } from "../submissions/mentor-pdf-validation.js";
import { normalizeProjectDoi } from "./project-paper-identity.js";

export const PRIVATE_PROJECT_PDF_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Dangerous active-content PDF operators that must never be accepted in user-uploaded
 * project-private scholarly PDFs (OWASP File Upload Cheat Sheet).
 */
const DANGEROUS_PDF_TOKEN_PATTERN =
  /\/(?:JavaScript|JS|Launch|RichMedia|XFA|SubmitForm|ImportData|GoToE)\b|\/OpenAction\s*<<[^>]{0,400}\/(?:JavaScript|JS|Launch|URI)\b/i;

const DOI_EXTRACT_PATTERN = /\b10\.\d{4,9}\/[^\s<>"{}()[\]\\,;]+/gi;

export function hasDangerousPdfActiveContent(buffer: Buffer): boolean {
  // Scan uncompressed structural dictionary tokens (latin1 preserves PDF syntax bytes safely).
  const latin = buffer.toString("latin1");
  return DANGEROUS_PDF_TOKEN_PATTERN.test(latin);
}

function decodeUtf16BePdfHexStrings(sample: string): string {
  const decoded: string[] = [];
  for (const match of sample.matchAll(/<FEFF([0-9A-Fa-f]{4,2000})>/g)) {
    const hex = match[1]!;
    let text = "";
    for (let i = 0; i + 3 < hex.length; i += 4) {
      const code = Number.parseInt(hex.slice(i, i + 4), 16);
      if (code >= 32 && code < 127) text += String.fromCharCode(code);
      else if (code === 10 || code === 13 || code === 9) text += " ";
    }
    if (text) decoded.push(text);
    if (decoded.length >= 40) break;
  }
  return decoded.join("\n");
}

/**
 * Best-effort DOI extraction from PDF metadata (ASCII, XMP, and UTF-16BE hex Info strings)
 * and uncompressed text streams. Never treats missing DOI as an error; used only to detect
 * clear wrong-paper mismatches.
 */
export function extractNormalizedDoisFromPdf(buffer: Buffer): string[] {
  const sample = buffer.subarray(0, Math.min(buffer.length, 512 * 1024)).toString("latin1");
  const combined = `${sample}\n${decodeUtf16BePdfHexStrings(sample)}`;
  const matches = combined.match(DOI_EXTRACT_PATTERN) ?? [];
  const normalized = new Set<string>();
  for (const raw of matches) {
    const cleaned = normalizeProjectDoi(raw.replace(/[.)\]]+$/, ""));
    if (cleaned && /^10\.\d{4,9}\/\S+$/.test(cleaned)) {
      normalized.add(cleaned);
    }
    if (normalized.size >= 12) break;
  }
  return [...normalized];
}

export interface ValidatedProjectPdfResult {
  pageCount: number;
  identityStatus: "DOI_MATCHED" | "UNVERIFIED";
  extractedDois: string[];
}

/**
 * Full security, structural, and paper-identity validation for project-private PDF uploads:
 * 1. Enforces 10 MiB limit and `%PDF-` / `%%EOF` + active-content scan.
 * 2. Reuses `validateMentorPdf` (bounded worker_threads + pdf-lib, rejects encrypted/corrupted PDFs).
 * 3. Checks DOI mismatch against target paper when both have explicit DOIs (never blocks missing DOI).
 */
export async function validatePrivateProjectPdf(
  buffer: Buffer,
  targetPaperDoi?: string | null,
): Promise<ValidatedProjectPdfResult> {
  if (!buffer || buffer.length === 0) {
    throw AppError.badRequest("Tệp PDF trống. Vui lòng chọn một tệp PDF hợp lệ.");
  }
  if (buffer.length > PRIVATE_PROJECT_PDF_MAX_BYTES) {
    throw AppError.badRequest("PDF limit is 10 MiB");
  }
  if (buffer.length < 5 || buffer.subarray(0, 4).toString("latin1") !== "%PDF") {
    throw AppError.badRequest("Uploaded file is not a valid PDF");
  }
  if (hasDangerousPdfActiveContent(buffer)) {
    throw new AppError(
      400,
      "PDF_UNSAFE_CONTENT",
      "Tệp PDF chứa mã thực thi hoặc nội dung chủ động không được phép (JavaScript/Launch/RichMedia) và đã bị từ chối.",
    );
  }

  const pageCount = await validateMentorPdf(buffer);
  const extractedDois = extractNormalizedDoisFromPdf(buffer);
  const expectedDoi = targetPaperDoi ? normalizeProjectDoi(targetPaperDoi) : "";

  if (expectedDoi && extractedDois.length > 0) {
    if (extractedDois.includes(expectedDoi)) {
      return { pageCount, identityStatus: "DOI_MATCHED", extractedDois };
    }
    throw new AppError(
      409,
      "PDF_IDENTITY_MISMATCH",
      `Tệp PDF tải lên chứa DOI khác (${extractedDois[0]}) so với bài báo đang chọn (${expectedDoi}). Hãy kiểm tra đúng tệp bài báo trước khi tải lên.`,
      { expectedDoi, detectedDois: extractedDois.slice(0, 3) },
    );
  }

  return { pageCount, identityStatus: "UNVERIFIED", extractedDois };
}
