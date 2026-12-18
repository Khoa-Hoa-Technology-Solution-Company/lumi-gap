import type { IntegrityExecutionStatus, ReviewCitationSourceDetail } from "@trend/shared-types";
import { env } from "../../config/env.js";
import { isValidDoiSyntax, lookupExternalDois } from "../workspaces/integrity-doi-lookup.js";
import { providerCitationStatus } from "../workspaces/integrity-citations.js";
import { normalizeProjectDoi } from "../projects/project-paper-identity.js";

export interface ExtractedDocumentPage {
  pageNumber: number;
  text: string;
}

export interface ParsedReferenceEntry {
  refNumber?: number;
  key: string;
  rawText: string;
  pageNumber: number;
  doi?: string;
  url?: string;
  year?: string;
  authors?: string;
  title?: string;
}

export interface PdfReferenceCheckOutput {
  status: IntegrityExecutionStatus;
  extractionState:
    | "EXTRACTED_WITH_REFERENCES"
    | "NO_REFERENCES_SECTION"
    | "EXCERPT_WITHOUT_REFERENCES"
    | "SCANNED_PDF_NO_TEXT"
    | "EXTRACTION_FAILED";
  pageCount: number;
  totalChars: number;
  referenceCount: number;
  summary: string;
  limitations: string[];
  sources: ReviewCitationSourceDetail[];
}

const REFERENCE_HEADING_RE =
  /^\s*(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited|literature\s+cited|tài\s+liệu\s+tham\s+khảo)\s*$/i;

const NEXT_SECTION_RE =
  /^\s*(?:appendix|phụ\s+lục|acknowledg?ments?|lời\s+cảm\s+ơn|author\s+contributions?|biography)\b/i;

const DOI_RE = /10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g;
const URL_RE = /https?:\/\/[^\s<>)\]]+/gi;
const YEAR_RE = /\b(19\d{2}|20[0-2]\d)\b/;

function dehyphenate(text: string): string {
  return text.replace(/([A-Za-zÀ-ỹ])-\s*\n\s*([A-Za-zÀ-ỹ])/g, "$1$2");
}

function normalizeTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(w => w.length >= 3),
  );
}

export function tokenDiceSimilarity(a: string, b: string): number {
  const sa = normalizeTokens(a);
  const sb = normalizeTokens(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let overlap = 0;
  for (const t of sa) if (sb.has(t)) overlap++;
  return (2 * overlap) / (sa.size + sb.size);
}

function parseReferenceFields(rawText: string, pageNumber: number, index: number, refNumber?: number): ParsedReferenceEntry {
  const cleaned = rawText.replace(/\s+/g, " ").trim();
  const doiMatches = cleaned.match(DOI_RE) ?? [];
  const doi = doiMatches
    .map(m => normalizeProjectDoi(m.replace(/[.,;)\]]+$/, "")))
    .find(isValidDoiSyntax);
  const urlMatch = cleaned.match(URL_RE)?.[0]?.replace(/[.,;)\]]+$/, "");
  const yearMatch = cleaned.match(YEAR_RE)?.[1];

  // Strip leading reference numbering like "[1]" or "1."
  const withoutNum = cleaned.replace(/^(?:\[\d+\]|\d+\.)\s*/, "").trim();
  // Try quoted title first: "Title..." or “Title...”
  const quotedTitle = withoutNum.match(/[“"]([^”"]{12,260})[”"]/)?.[1]?.trim();

  let authors: string | undefined;
  let title: string | undefined = quotedTitle;

  if (!title) {
    // Pattern: Authors (Year). Title. Venue...
    const parenYear = withoutNum.match(/^(.{3,160}?)\s*\((?:19\d{2}|20[0-2]\d)[a-z]?\)\.?\s+([^.?!]{12,260})/);
    if (parenYear) {
      authors = parenYear[1]?.trim();
      title = parenYear[2]?.trim();
    } else {
      // Split by sentence periods: Author(s). Title. Venue, Year.
      const segments = withoutNum.split(/\.\s+/).map(s => s.trim()).filter(Boolean);
      if (segments.length >= 2) {
        authors = segments[0]?.slice(0, 180);
        title = segments[1]?.slice(0, 260);
      } else {
        title = withoutNum.slice(0, 220);
      }
    }
  } else {
    const beforeQuote = withoutNum.split(/[“"]/)[0]?.replace(/[,.(\s]+$/, "").trim();
    if (beforeQuote && beforeQuote.length >= 3) authors = beforeQuote.slice(0, 180);
  }

  return {
    ...(refNumber !== undefined ? { refNumber } : {}),
    key: refNumber !== undefined ? `[${refNumber}]` : `ref-${index + 1}`,
    rawText: cleaned.slice(0, 500),
    pageNumber,
    ...(doi ? { doi } : {}),
    ...(urlMatch ? { url: urlMatch } : {}),
    ...(yearMatch ? { year: yearMatch } : {}),
    ...(authors ? { authors } : {}),
    ...(title ? { title } : {}),
  };
}

/**
 * Step A: Locate References / Bibliography section and extract structured reference entries + in-text numeric citations.
 */
export function extractReferencesFromPages(pages: ExtractedDocumentPage[]): {
  hasReferencesHeading: boolean;
  references: ParsedReferenceEntry[];
  inTextNumericRefs: number[];
  inlineDoisOutsideRefs: Array<{ doi: string; pageNumber: number }>;
} {
  let refStartPageIdx = -1;
  let refStartLineIdx = -1;

  const pageLines = pages.map(p => ({
    pageNumber: p.pageNumber,
    lines: dehyphenate(p.text).split("\n").map(l => l.trim()).filter(Boolean),
  }));

  // Find the LAST matching References heading (avoids Table of Contents match)
  for (let pi = 0; pi < pageLines.length; pi++) {
    const lines = pageLines[pi]!.lines;
    for (let li = 0; li < lines.length; li++) {
      if (REFERENCE_HEADING_RE.test(lines[li]!)) {
        refStartPageIdx = pi;
        refStartLineIdx = li;
      }
    }
  }

  // Extract in-text numeric citations [1], [2, 3], [4-6] from body before References
  const inTextSet = new Set<number>();
  const inlineDoiMap = new Map<string, number>();

  for (let pi = 0; pi < pageLines.length; pi++) {
    const isRefPage = pi === refStartPageIdx;
    if (refStartPageIdx !== -1 && pi > refStartPageIdx) break;
    const lines = isRefPage ? pageLines[pi]!.lines.slice(0, refStartLineIdx) : pageLines[pi]!.lines;
    const bodyText = lines.join(" ");
    for (const m of bodyText.matchAll(/\[(\d+(?:\s*[-–,]\s*\d+)*)\]/g)) {
      const inner = m[1] ?? "";
      for (const token of inner.split(",")) {
        const range = token.trim().match(/^(\d+)\s*[-–]\s*(\d+)$/);
        if (range) {
          const a = Number(range[1]);
          const b = Number(range[2]);
          if (a >= 1 && b >= a && b - a <= 20) {
            for (let n = a; n <= b; n++) inTextSet.add(n);
          }
        } else if (/^\d+$/.test(token.trim())) {
          const n = Number(token.trim());
          if (n >= 1 && n <= 500) inTextSet.add(n);
        }
      }
    }
    for (const rawDoi of bodyText.match(DOI_RE) ?? []) {
      const normalized = normalizeProjectDoi(rawDoi.replace(/[.,;)\]]+$/, ""));
      if (isValidDoiSyntax(normalized) && !inlineDoiMap.has(normalized)) {
        inlineDoiMap.set(normalized, pageLines[pi]!.pageNumber);
      }
    }
  }

  if (refStartPageIdx === -1) {
    return {
      hasReferencesHeading: false,
      references: [],
      inTextNumericRefs: [...inTextSet].sort((a, b) => a - b),
      inlineDoisOutsideRefs: [...inlineDoiMap.entries()].map(([doi, pageNumber]) => ({ doi, pageNumber })),
    };
  }

  // Collect reference lines from heading until Appendix / end of document
  const refLinePairs: Array<{ line: string; pageNumber: number }> = [];
  outer: for (let pi = refStartPageIdx; pi < pageLines.length; pi++) {
    const startLi = pi === refStartPageIdx ? refStartLineIdx + 1 : 0;
    for (let li = startLi; li < pageLines[pi]!.lines.length; li++) {
      const line = pageLines[pi]!.lines[li]!;
      if (NEXT_SECTION_RE.test(line)) break outer;
      // Skip bare page numbers
      if (/^\d{1,3}$/.test(line)) continue;
      refLinePairs.push({ line, pageNumber: pageLines[pi]!.pageNumber });
    }
  }

  // Split into individual reference items: prefer numbered `[1]` or `1.` entries if present
  const hasBracketNums = refLinePairs.some(p => /^\[\d+\]\s+/.test(p.line));
  const hasDotNums = !hasBracketNums && refLinePairs.filter(p => /^\d+\.\s+[A-ZÀ-Ỹ]/.test(p.line)).length >= 2;
  const starterRe = hasBracketNums ? /^\[(\d+)\]\s+/ : hasDotNums ? /^(\d+)\.\s+(?=[A-ZÀ-Ỹ])/ : null;

  const grouped: Array<{ text: string; pageNumber: number; refNumber?: number }> = [];
  if (starterRe) {
    for (const pair of refLinePairs) {
      const m = pair.line.match(starterRe);
      if (m) {
        grouped.push({ text: pair.line, pageNumber: pair.pageNumber, refNumber: Number(m[1]) });
      } else if (grouped.length > 0) {
        grouped[grouped.length - 1]!.text += ` ${pair.line}`;
      }
    }
  } else {
    // Author-year style: start a new item when line begins with "Surname, I." and previous item already has a year or ends with a period
    for (const pair of refLinePairs) {
      const looksLikeAuthorStart = /^[A-ZÀ-Ỹ][A-Za-zÀ-ỹ'-]+,\s+[A-ZÀ-Ỹ]/.test(pair.line);
      if (grouped.length === 0 || (looksLikeAuthorStart && grouped[grouped.length - 1]!.text.length >= 35)) {
        grouped.push({ text: pair.line, pageNumber: pair.pageNumber });
      } else {
        grouped[grouped.length - 1]!.text += ` ${pair.line}`;
      }
    }
  }

  const references = grouped
    .filter(g => g.text.trim().length >= 20)
    .slice(0, 60)
    .map((g, idx) => parseReferenceFields(g.text, g.pageNumber, idx, g.refNumber));

  return {
    hasReferencesHeading: true,
    references,
    inTextNumericRefs: [...inTextSet].sort((a, b) => a - b),
    inlineDoisOutsideRefs: [...inlineDoiMap.entries()].map(([doi, pageNumber]) => ({ doi, pageNumber })),
  };
}

interface BibliographicCandidate {
  title: string;
  year?: number;
  authors: string[];
  doi?: string;
  provider: "crossref" | "openalex";
  status: "RETRACTED" | "CORRECTED" | "UNKNOWN";
  statusNoticeDoi?: string;
}

async function searchCrossrefByTitle(
  query: string,
  fetchImpl: typeof fetch,
): Promise<{ candidates: BibliographicCandidate[]; available: boolean }> {
  const mailto = env.CROSSREF_MAILTO?.trim();
  const ua = mailto ? `LumiGap/1.0 (mailto:${mailto})` : "LumiGap/1.0 (+https://lumigap.io.vn)";
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query.slice(0, 260))}&rows=3${
    mailto ? `&mailto=${encodeURIComponent(mailto)}` : ""
  }`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": ua }, signal: controller.signal });
    if (!res.ok) return { candidates: [], available: false };
    const json = (await res.json()) as { message?: { items?: Array<Record<string, unknown>> } };
    const items = Array.isArray(json.message?.items) ? json.message!.items! : [];
    return {
      available: true,
      candidates: items.map(msg => {
        const titles = Array.isArray(msg.title) ? msg.title : [];
        const title = typeof titles[0] === "string" ? titles[0].trim() : "";
        const issued = (msg.issued ?? msg.published ?? {}) as Record<string, unknown>;
        const dp = Array.isArray(issued["date-parts"]) ? issued["date-parts"][0] : undefined;
        const year = Array.isArray(dp) && typeof dp[0] === "number" ? dp[0] : undefined;
        const authors = (Array.isArray(msg.author) ? msg.author : [])
          .map(a => {
            const r = (a ?? {}) as Record<string, unknown>;
            return [r.given, r.family].filter(x => typeof x === "string" && x.trim()).join(" ").trim();
          })
          .filter(Boolean);
        const doi = typeof msg.DOI === "string" ? normalizeProjectDoi(msg.DOI) : undefined;
        const st = providerCitationStatus("crossref", msg);
        return { title, year, authors, doi, provider: "crossref" as const, ...st };
      }),
    };
  } catch {
    return { candidates: [], available: false };
  } finally {
    clearTimeout(timer);
  }
}

async function searchOpenAlexByTitle(
  query: string,
  fetchImpl: typeof fetch,
): Promise<{ candidates: BibliographicCandidate[]; available: boolean }> {
  const mailto = env.OPENALEX_MAILTO?.trim();
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(query.slice(0, 200))}&per-page=3${
    mailto ? `&mailto=${encodeURIComponent(mailto)}` : ""
  }`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    if (!res.ok) return { candidates: [], available: false };
    const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const items = Array.isArray(json.results) ? json.results! : [];
    return {
      available: true,
      candidates: items.map(work => {
        const title = typeof work.title === "string" ? work.title.trim() : "";
        const year = typeof work.publication_year === "number" ? work.publication_year : undefined;
        const authors = (Array.isArray(work.authorships) ? work.authorships : [])
          .map(a => {
            const rec = (a ?? {}) as Record<string, unknown>;
            const author = (rec.author ?? {}) as Record<string, unknown>;
            return typeof author.display_name === "string" ? author.display_name.trim() : "";
          })
          .filter(Boolean);
        const rawDoi = typeof work.doi === "string" ? work.doi : undefined;
        const doi = rawDoi ? normalizeProjectDoi(rawDoi) : undefined;
        const st = providerCitationStatus("openalex", work);
        return { title, year, authors, doi, provider: "openalex" as const, ...st };
      }),
    };
  } catch {
    return { candidates: [], available: false };
  } finally {
    clearTimeout(timer);
  }
}

function scoreCandidate(ref: ParsedReferenceEntry, cand: BibliographicCandidate): { score: number; titleSim: number; yearMatch: boolean; authorMatch: boolean } {
  const titleTarget = ref.title || ref.rawText;
  const titleSim = cand.title ? tokenDiceSimilarity(titleTarget, cand.title) : 0;
  const refYear = ref.year ? Number(ref.year) : null;
  const yearMatch = Boolean(refYear && cand.year && Math.abs(refYear - cand.year) <= 1);
  const refAuthorTokens = normalizeTokens(ref.authors || ref.rawText);
  const candAuthorSurnames = cand.authors
    .map(a => a.split(/\s+/).at(-1) ?? "")
    .map(s => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, ""))
    .filter(s => s.length >= 3);
  const authorMatch = candAuthorSurnames.some(s => refAuthorTokens.has(s));

  const score = titleSim * 0.7 + (yearMatch ? 0.15 : 0) + (authorMatch ? 0.15 : 0);
  return { score, titleSim, yearMatch, authorMatch };
}

/**
 * Full 5-step PDF/Plain-text Reference & Citation Checker:
 * Extracts references (with or without DOI), resolves DOIs AND title/author/year via Crossref + OpenAlex,
 * scores candidate matches conservatively, and flags in-text missing references / duplicates.
 */
export async function runPdfReferenceChecker(params: {
  pages: ExtractedDocumentPage[];
  pageCount: number;
  isLikelyScanned?: boolean;
  reviewScopeMode: "FULL" | "EXCERPT";
  sharedSectionTitles?: string[];
  externalLookupPolicy?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<PdfReferenceCheckOutput> {
  const checkedAt = new Date().toISOString();
  const fetchImpl = params.fetchImpl ?? fetch;
  const totalChars = params.pages.reduce((sum, p) => sum + p.text.replace(/\s+/g, "").length, 0);

  if (params.isLikelyScanned || (params.pageCount > 0 && totalChars < 40)) {
    return {
      status: "UNAVAILABLE",
      extractionState: "SCANNED_PDF_NO_TEXT",
      pageCount: params.pageCount,
      totalChars,
      referenceCount: 0,
      summary: `PDF có ${params.pageCount} trang nhưng không có lớp văn bản trích xuất được (có thể là bản scan/ảnh) — cần OCR hoặc kiểm tra thủ công.`,
      limitations: [
        "Không thể trích xuất văn bản từ PDF scan/ảnh; chưa kiểm tra được danh mục tài liệu tham khảo.",
      ],
      sources: [],
    };
  }

  const extracted = extractReferencesFromPages(params.pages);

  // Case: No References heading AND no inline DOIs
  if (!extracted.hasReferencesHeading && extracted.inlineDoisOutsideRefs.length === 0) {
    if (params.reviewScopeMode === "EXCERPT") {
      return {
        status: "COMPLETED",
        extractionState: "EXCERPT_WITHOUT_REFERENCES",
        pageCount: params.pageCount,
        totalChars,
        referenceCount: 0,
        summary: "Không có danh mục tài liệu tham khảo trong phần được chia sẻ.",
        limitations: [
          "Đang rà soát bản trích được chia sẻ — danh mục tài liệu tham khảo nằm ngoài phạm vi này hoặc chưa được đính kèm.",
        ],
        sources: [],
      };
    }

    return {
      status: "COMPLETED",
      extractionState: "NO_REFERENCES_SECTION",
      pageCount: params.pageCount,
      totalChars,
      referenceCount: 0,
      summary: "Không tìm thấy danh mục tài liệu tham khảo trong bản thảo này.",
      limitations: [
        "Tài liệu không có tiêu đề mục References / Bibliography / Tài liệu tham khảo nhận diện được; cần kiểm tra thủ công.",
      ],
      sources: [],
    };
  }

  // Build list of references to verify (prefer parsed References section; fallback to inline DOIs)
  const refsToVerify: ParsedReferenceEntry[] =
    extracted.references.length > 0
      ? extracted.references
      : extracted.inlineDoisOutsideRefs.map((item, idx) => ({
          key: item.doi,
          rawText: `DOI: ${item.doi}`,
          pageNumber: item.pageNumber,
          doi: item.doi,
          title: item.doi,
        }));

  // Batch DOI lookup for entries with DOIs
  const dois = refsToVerify.map(r => r.doi).filter((d): d is string => Boolean(d));
  const doiBatch =
    dois.length > 0
      ? await lookupExternalDois(dois, {
          externalLookupPolicy: params.externalLookupPolicy,
          fetchImpl,
          maxLookups: 20,
        })
      : { outcomes: [], providerAvailable: true };
  const doiOutcomeMap = new Map(doiBatch.outcomes.map(o => [normalizeProjectDoi(o.doi), o]));

  const sources: ReviewCitationSourceDetail[] = [];
  let anyProviderUnavailable = !doiBatch.providerAvailable;
  let titleLookupBudget = 12; // polite cap for non-DOI bibliographic queries

  for (const ref of refsToVerify) {
    const locator = `Page ${ref.pageNumber} (${ref.key})`;

    if (ref.doi) {
      const outcome = doiOutcomeMap.get(normalizeProjectDoi(ref.doi));
      if (outcome?.status === "MATCHED" && outcome.metadata) {
        const meta = outcome.metadata;
        const titleSim = ref.title && meta.title ? tokenDiceSimilarity(ref.title, meta.title) : 1;
        const yearMismatch = Boolean(ref.year && meta.year && Math.abs(Number(ref.year) - meta.year) > 2);
        const isMismatch = (ref.title && ref.title.length >= 20 && titleSim < 0.35) || yearMismatch;

        sources.push({
          key: ref.key,
          title: meta.title || ref.title,
          authors: meta.authors?.length ? meta.authors.join(", ") : ref.authors,
          year: meta.year ? String(meta.year) : ref.year,
          doi: ref.doi,
          provider: meta.provider,
          verificationStatus:
            meta.status === "RETRACTED"
              ? "RETRACTED"
              : meta.status === "CORRECTED"
                ? "CORRECTED"
                : isMismatch
                  ? "MISMATCH"
                  : "VERIFIED",
          ...(meta.status === "RETRACTED"
            ? { reason: "Thông báo thu hồi từ nhà cung cấp dữ liệu; cần kiểm tra mục đích trích dẫn." }
            : meta.status === "CORRECTED"
              ? { reason: "Có thông báo đính chính (erratum/correction); cần kiểm tra nội dung trích dẫn." }
              : isMismatch
                ? { reason: `Metadata đối chiếu từ ${meta.provider} có sai lệch tiêu đề/năm với mục tài liệu gốc.` }
                : {}),
          locator,
          ...(meta.statusNoticeDoi ? { statusNoticeDoi: meta.statusNoticeDoi } : {}),
          checkedAt: meta.observedAt,
        });
      } else if (outcome?.status === "UNAVAILABLE") {
        anyProviderUnavailable = true;
        sources.push({
          key: ref.key,
          title: ref.title || ref.rawText.slice(0, 120),
          authors: ref.authors,
          year: ref.year,
          doi: ref.doi,
          verificationStatus: "UNVERIFIED",
          reason: outcome.reason ?? "Không thể kết nối nhà cung cấp metadata (Crossref/OpenAlex) để đối chiếu DOI.",
          locator,
          checkedAt,
        });
      } else {
        sources.push({
          key: ref.key,
          title: ref.title || ref.rawText.slice(0, 120),
          authors: ref.authors,
          year: ref.year,
          doi: ref.doi,
          verificationStatus: "UNVERIFIED",
          reason: "Không tìm thấy DOI trên Crossref/OpenAlex — không kết luận nguồn giả; cần xác minh thủ công.",
          locator,
          checkedAt,
        });
      }
      continue;
    }

    // Step B & C: No DOI — perform Title + Author + Year bibliographic lookup!
    if (params.externalLookupPolicy === "LOCAL_CORPUS_ONLY") {
      anyProviderUnavailable = true;
      sources.push({
        key: ref.key,
        title: ref.title || ref.rawText.slice(0, 120),
        authors: ref.authors,
        year: ref.year,
        verificationStatus: "UNVERIFIED",
        reason: "Không có DOI và dự án tắt tra cứu bên ngoài (LOCAL_CORPUS_ONLY); cần xác minh thủ công.",
        locator,
        checkedAt,
      });
      continue;
    }

    if (titleLookupBudget > 0 && (ref.title || ref.rawText.length >= 25)) {
      titleLookupBudget--;
      const queryText = [ref.title || ref.rawText.slice(0, 160), ref.authors?.split(",")[0], ref.year].filter(Boolean).join(" ");
      let res = await searchCrossrefByTitle(queryText, fetchImpl);
      if (!res.available || res.candidates.length === 0) {
        const oa = await searchOpenAlexByTitle(queryText, fetchImpl);
        if (oa.available && oa.candidates.length > 0) res = oa;
        else if (!res.available && !oa.available) anyProviderUnavailable = true;
      }

      if (!res.available) {
        sources.push({
          key: ref.key,
          title: ref.title || ref.rawText.slice(0, 120),
          authors: ref.authors,
          year: ref.year,
          verificationStatus: "UNVERIFIED",
          reason: "Không có DOI và nhà cung cấp Crossref/OpenAlex tạm không phản hồi; cần thử lại hoặc xác minh thủ công.",
          locator,
          checkedAt,
        });
        continue;
      }

      const scored = res.candidates
        .map(c => ({ cand: c, ...scoreCandidate(ref, c) }))
        .sort((a, b) => b.score - a.score);
      const top = scored[0];
      const second = scored[1];

      if (top && top.titleSim >= 0.72 && (top.yearMatch || top.authorMatch || top.titleSim >= 0.85)) {
        const isAmbiguous = Boolean(second && second.titleSim >= 0.7 && top.score - second.score < 0.05 && second.cand.doi !== top.cand.doi);
        sources.push({
          key: ref.key,
          title: top.cand.title || ref.title,
          authors: top.cand.authors.length ? top.cand.authors.join(", ") : ref.authors,
          year: top.cand.year ? String(top.cand.year) : ref.year,
          doi: top.cand.doi,
          provider: top.cand.provider,
          verificationStatus:
            top.cand.status === "RETRACTED"
              ? "RETRACTED"
              : top.cand.status === "CORRECTED"
                ? "CORRECTED"
                : isAmbiguous
                  ? "UNVERIFIED"
                  : "VERIFIED",
          ...(top.cand.status === "RETRACTED"
            ? { reason: "Đối chiếu theo tiêu đề/tác giả phát hiện thông báo thu hồi; cần kiểm tra mục đích trích dẫn." }
            : isAmbiguous
              ? { reason: "Có nhiều kết quả ứng viên tương đương trên Crossref/OpenAlex — cần xác minh thủ công." }
              : { reason: `Đối chiếu qua tiêu đề/tác giả/năm trên ${top.cand.provider} (không có DOI trong bản thảo).` }),
          locator,
          ...(top.cand.statusNoticeDoi ? { statusNoticeDoi: top.cand.statusNoticeDoi } : {}),
          checkedAt,
        });
      } else {
        sources.push({
          key: ref.key,
          title: ref.title || ref.rawText.slice(0, 120),
          authors: ref.authors,
          year: ref.year,
          verificationStatus: "UNVERIFIED",
          reason: "Không có DOI và chưa khớp đủ độ tin cậy qua tiêu đề/tác giả/năm (sách, luận văn, báo cáo kỹ thuật cần xác minh thủ công; không kết luận nguồn giả).",
          locator,
          checkedAt,
        });
      }
    } else {
      sources.push({
        key: ref.key,
        title: ref.title || ref.rawText.slice(0, 120),
        authors: ref.authors,
        year: ref.year,
        verificationStatus: "UNVERIFIED",
        reason: "Vượt giới hạn tra cứu tự động theo tiêu đề trong một lượt — cần xác minh thủ công.",
        locator,
        checkedAt,
      });
    }
  }

  // Step E: In-text numeric citation validation (missing references) when numbered bibliography exists
  const existingRefNums = new Set(refsToVerify.map(r => r.refNumber).filter((n): n is number => n !== undefined));
  if (existingRefNums.size > 0 && extracted.inTextNumericRefs.length > 0) {
    for (const num of extracted.inTextNumericRefs) {
      if (!existingRefNums.has(num)) {
        sources.push({
          key: `[${num}]`,
          verificationStatus: "MISSING_ENTRY",
          reason: `Trích dẫn trong văn bản [${num}] không có mục tương ứng trong danh mục tài liệu tham khảo.`,
          checkedAt,
        });
      }
    }
  }

  const verifiedCount = sources.filter(s => s.verificationStatus === "VERIFIED").length;
  const attentionCount = sources.filter(s =>
    ["MISMATCH", "RETRACTED", "MISSING_ENTRY", "CORRECTED"].includes(s.verificationStatus),
  ).length;
  const unverifiedCount = sources.filter(s => s.verificationStatus === "UNVERIFIED").length;

  const status: IntegrityExecutionStatus = anyProviderUnavailable
    ? verifiedCount > 0
      ? "PARTIAL"
      : "UNAVAILABLE"
    : "COMPLETED";

  const summary =
    `${refsToVerify.length} tài liệu tham khảo (${params.pageCount} trang): ` +
    `${verifiedCount} đã đối chiếu` +
    (attentionCount > 0 ? ` · ${attentionCount} cần xem xét` : "") +
    (unverifiedCount > 0 ? ` · ${unverifiedCount} chưa xác minh` : "");

  return {
    status,
    extractionState: "EXTRACTED_WITH_REFERENCES",
    pageCount: params.pageCount,
    totalChars,
    referenceCount: refsToVerify.length,
    summary,
    limitations: [
      "Không có DOI hoặc không tìm thấy trên Crossref/OpenAlex không đồng nghĩa với tài liệu giả.",
      "Metadata khớp không chứng minh nguồn tài liệu hỗ trợ lập luận khoa học trong bài.",
    ],
    sources,
  };
}
