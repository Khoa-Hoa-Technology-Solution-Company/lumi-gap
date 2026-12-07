import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { z } from "zod";
import { env } from "../../config/env.js";
import { pdfStorageService } from "../../infrastructure/pdf-storage.service.js";
import type { SourcePage } from "./knowledge.types.js";

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const extractionSchema = z.object({
  pages: z.array(z.object({ pageNumber: z.number().int().min(1).max(200), text: z.string().max(600000) })).min(1).max(200),
  pageCount: z.number().int().min(1).max(200), warnings: z.array(z.string()).max(200),
});

// IPv6 is conservatively rejected here. DNS is resolved once and the checked
// IPv4 address is pinned to the TLS request, including each redirect hop.
export function isPublicIpv4(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [a = -1, b = -1] = address.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0)) || (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0));
}

export async function downloadPublicPdf(value: string, redirects = 0): Promise<Buffer> {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw new Error("PDF source must be a public HTTPS URL");
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some((row) => !isPublicIpv4(row.address))) throw new Error("PDF source resolved to a restricted address");
  const address = addresses[0]!;
  return new Promise<Buffer>((resolve, reject) => {
    const req = request(url, {
      method: "GET", agent: false, family: 4,
      signal: AbortSignal.timeout(30000),
      lookup: (_host, _opts, callback) => callback(null, address.address, 4),
      headers: { Accept: "application/pdf", "User-Agent": "LumiGap-RAG/1.0" },
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode ?? 0) && res.headers.location) {
        res.resume();
        if (redirects >= 3) return reject(new Error("PDF source has too many redirects"));
        downloadPublicPdf(new URL(res.headers.location, url).href, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200 || Number(res.headers["content-length"] ?? 0) > MAX_PDF_BYTES) {
        res.resume(); reject(new Error("PDF source is unavailable or exceeds 25 MiB")); return;
      }
      const buffers: Buffer[] = []; let size = 0;
      res.on("data", (data: Buffer) => {
        size += data.length;
        if (size > MAX_PDF_BYTES) { res.destroy(new Error("PDF exceeds 25 MiB")); return; }
        buffers.push(data);
      });
      res.on("error", reject);
      res.on("end", () => {
        const buffer = Buffer.concat(buffers);
        if (buffer.subarray(0, 5).toString() !== "%PDF-") reject(new Error("Source did not return a PDF"));
        else resolve(buffer);
      });
    });
    req.on("error", reject); req.end();
  });
}

/**
 * Pure Node.js in-process PDF text extractor using pdfjs-dist (legacy build).
 * Preserves per-page mapping and line breaks, and flags likely scanned/image-only PDFs.
 */
export async function extractPdfPagesLocal(buffer: Buffer): Promise<{
  pages: Array<{ pageNumber: number; text: string }>;
  pageCount: number;
  warnings: string[];
  isLikelyScanned: boolean;
}> {
  if (buffer.subarray(0, 5).toString() !== "%PDF-") {
    throw new Error("File is not a valid PDF document");
  }
  const candidates = [
    path.resolve(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.mjs"),
    path.resolve(process.cwd(), "../../node_modules/pdfjs-dist/legacy/build/pdf.mjs"),
    path.resolve(process.cwd(), "../node_modules/pdfjs-dist/legacy/build/pdf.mjs"),
  ];
  type PdfJsModule = {
    getDocument: (opts: Record<string, unknown>) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<Record<string, unknown>> }> }>;
        destroy?: () => Promise<void>;
      }>;
    };
  };
  let pdfjs: PdfJsModule | null = null;
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      pdfjs = (await import(pathToFileURL(candidate).href)) as unknown as PdfJsModule;
      break;
    } catch {
      // try next path
    }
  }
  if (!pdfjs) {
    throw new Error("Local PDF text extractor (pdfjs-dist) is unavailable");
  }

  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  }).promise;

  const maxPages = Math.min(doc.numPages, 200);
  const pages: Array<{ pageNumber: number; text: string }> = [];
  let totalChars = 0;

  try {
    for (let pageNumber = 1; pageNumber <= maxPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const tc = await page.getTextContent();
      const parts: string[] = [];
      let lastY: number | null = null;
      for (const item of tc.items) {
        if (typeof item.str !== "string") continue;
        const transform = Array.isArray(item.transform) ? item.transform : null;
        const y = transform && typeof transform[5] === "number" ? Math.round(transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
          parts.push("\n");
        } else if (parts.length > 0 && !parts[parts.length - 1]!.endsWith("\n") && !parts[parts.length - 1]!.endsWith(" ") && !item.str.startsWith(" ")) {
          parts.push(" ");
        }
        parts.push(item.str);
        if (item.hasEOL === true) parts.push("\n");
        if (y !== null) lastY = y;
      }
      const text = parts
        .join("")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      totalChars += text.replace(/\s+/g, "").length;
      pages.push({ pageNumber, text });
    }
  } finally {
    await doc.destroy?.().catch(() => undefined);
  }

  if (totalChars > 600000) throw new Error("Extracted PDF exceeds text limit");
  const isLikelyScanned = doc.numPages > 0 && totalChars < 40;
  const warnings: string[] = [];
  if (doc.numPages > 200) {
    warnings.push(`PDF has ${doc.numPages} pages; only the first 200 pages were extracted.`);
  }
  if (isLikelyScanned) {
    warnings.push("PDF appears to be scanned or image-only with no extractable text layer; OCR or manual review is required.");
  }
  return { pages, pageCount: doc.numPages, warnings, isLikelyScanned };
}

export async function extractPdfPages(buffer: Buffer) {
  if (env.INTERNAL_SERVICE_KEY && env.AI_REVIEWER_URL) {
    try {
      const body = new FormData();
      body.append("file", new Blob([new Uint8Array(buffer)], { type: "application/pdf" }), "paper.pdf");
      const response = await fetch(`${env.AI_REVIEWER_URL}/internal/extract-text`, {
        method: "POST",
        headers: { "X-Internal-Key": env.INTERNAL_SERVICE_KEY },
        body,
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) {
        const result = extractionSchema.parse(await response.json());
        if (result.pages.reduce((sum, page) => sum + page.text.length, 0) > 600000) {
          throw new Error("Extracted PDF exceeds text limit");
        }
        return result;
      }
    } catch {
      // Fall back to in-process pdfjs-dist extractor when AI_REVIEWER_URL is offline or unreachable
    }
  }
  const local = await extractPdfPagesLocal(buffer);
  return { pages: local.pages, pageCount: local.pageCount, warnings: local.warnings };
}

export async function readStoredPdf(uri: string): Promise<Buffer> {
  const local = pdfStorageService.resolveLocalPath(uri);
  if (local) {
    if ((await fs.stat(local)).size > MAX_PDF_BYTES) throw new Error("Stored PDF exceeds 25 MiB");
    return fs.readFile(local);
  }
  const url = await pdfStorageService.getSignedDownloadUrl(uri);
  if (!url) throw new Error("Stored PDF cannot be resolved");
  return downloadPublicPdf(url);
}

/** Marks an index built from the abstract by the fast backlog mode, though the paper links an open-access PDF. */
export const FAST_BACKLOG_ABSTRACT_WARNING = "Indexed from the abstract only (fast backlog mode); run the analysis again to include the open-access PDF.";

/**
 * True when a ready index skipped the paper's open-access PDF only because of the fast backlog mode, so an explicit
 * user action (project gap discovery) should read the full text once. The new index is shared by every project and
 * user. A PDF that failed to download leaves a different warning, so a broken link is not retried on every run.
 */
export function isFastBacklogAbstractIndex(document: { sourceKind: string; warnings: string[] } | null | undefined): boolean {
  return document?.sourceKind === "abstract" && document.warnings.includes(FAST_BACKLOG_ABSTRACT_WARNING);
}

export async function loadPaperSource(
  paper: { pdfPath: string | null; openAccessUrl: string | null; abstractText: string | null },
  options: { abstractOnly?: boolean } = {},
): Promise<{ pages: SourcePage[]; pageCount: number; sourceKind: string; warnings: string[] }> {
  if (paper.pdfPath) {
    return { ...await extractPdfPages(await readStoredPdf(paper.pdfPath)), sourceKind: "uploaded_pdf" };
  }
  const warnings: string[] = [];
  // Fast backlog mode: skip the open-access download when there is an abstract to index.
  if (options.abstractOnly && paper.abstractText?.trim()) {
    if (paper.openAccessUrl) warnings.push(FAST_BACKLOG_ABSTRACT_WARNING);
  } else if (paper.openAccessUrl) {
    try { return { ...await extractPdfPages(await downloadPublicPdf(paper.openAccessUrl)), sourceKind: "open_access_pdf" }; }
    catch { warnings.push("Open-access PDF could not be indexed; analysis covers only the abstract. Upload a text PDF to index full text."); }
  }
  if (!paper.abstractText?.trim()) throw new Error("Paper has no extractable PDF or abstract");
  return { sourceKind: "abstract", pages: [{ pageNumber: null, text: paper.abstractText }], pageCount: 0, warnings: [...warnings, "Abstract only; full manuscript conclusions and limitations may be missing."] };
}
