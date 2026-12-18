import type { CitationMetadata } from "./integrity-citations.js";
import { providerCitationStatus } from "./integrity-citations.js";
import { env } from "../../config/env.js";
import { normalizeProjectDoi } from "../projects/project-paper-identity.js";

export interface DoiLookupOutcome {
  doi: string;
  status: "MATCHED" | "NOT_FOUND" | "UNAVAILABLE";
  provider?: "crossref" | "openalex";
  metadata?: CitationMetadata;
  reason?: string;
}

export interface DoiLookupBatchResult {
  outcomes: DoiLookupOutcome[];
  providerAvailable: boolean;
  unavailableReason?: string;
}

const DOI_LOOKUP_TIMEOUT_MS = 5000;
const MAX_ON_DEMAND_DOIS = 15;

export function isValidDoiSyntax(doi: string): boolean {
  const cleaned = normalizeProjectDoi(doi);
  return /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(cleaned);
}

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; json?: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOI_LOOKUP_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, status: response.status };
    const json = (await response.json()) as Record<string, unknown>;
    return { ok: true, status: response.status, json };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function lookupCrossrefDoi(
  doi: string,
  fetchImpl: typeof fetch,
): Promise<DoiLookupOutcome> {
  const mailto = env.CROSSREF_MAILTO?.trim();
  const ua = mailto
    ? `LumiGap/1.0 (mailto:${mailto})`
    : "LumiGap/1.0 (+https://lumigap.io.vn)";
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}${
    mailto ? `?mailto=${encodeURIComponent(mailto)}` : ""
  }`;
  const res = await fetchJsonWithTimeout(url, { Accept: "application/json", "User-Agent": ua }, fetchImpl);
  if (res.status === 404) return { doi, status: "NOT_FOUND", provider: "crossref" };
  if (!res.ok || !res.json) {
    return {
      doi,
      status: "UNAVAILABLE",
      provider: "crossref",
      reason: res.status ? `Crossref returned HTTP ${res.status}` : "Crossref request failed or timed out",
    };
  }
  const msg = (res.json.message ?? {}) as Record<string, unknown>;
  const titles = Array.isArray(msg.title) ? msg.title : [];
  const title = typeof titles[0] === "string" ? titles[0].trim() : "";
  const issued = (msg.issued ?? msg.published ?? {}) as Record<string, unknown>;
  const dateParts = Array.isArray(issued["date-parts"]) ? issued["date-parts"][0] : undefined;
  const year = Array.isArray(dateParts) && typeof dateParts[0] === "number" ? dateParts[0] : 0;
  const authorList = Array.isArray(msg.author) ? msg.author : [];
  const authors = authorList
    .map(item => {
      const rec = (item ?? {}) as Record<string, unknown>;
      const family = typeof rec.family === "string" ? rec.family.trim() : "";
      const given = typeof rec.given === "string" ? rec.given.trim() : "";
      return [given, family].filter(Boolean).join(" ").trim();
    })
    .filter(Boolean);
  const status = providerCitationStatus("crossref", msg);
  return {
    doi,
    status: "MATCHED",
    provider: "crossref",
    metadata: {
      paperId: `external:crossref:${doi}`,
      title: title || doi,
      year,
      doi,
      provider: "crossref",
      observedAt: new Date().toISOString(),
      authors,
      ...status,
    },
  };
}

async function lookupOpenAlexDoi(
  doi: string,
  fetchImpl: typeof fetch,
): Promise<DoiLookupOutcome> {
  const mailto = env.OPENALEX_MAILTO?.trim();
  const url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}${
    mailto ? `?mailto=${encodeURIComponent(mailto)}` : ""
  }`;
  const res = await fetchJsonWithTimeout(url, { Accept: "application/json" }, fetchImpl);
  if (res.status === 404) return { doi, status: "NOT_FOUND", provider: "openalex" };
  if (!res.ok || !res.json) {
    return {
      doi,
      status: "UNAVAILABLE",
      provider: "openalex",
      reason: res.status ? `OpenAlex returned HTTP ${res.status}` : "OpenAlex request failed or timed out",
    };
  }
  const work = res.json;
  const title = typeof work.title === "string" ? work.title.trim() : "";
  const year = typeof work.publication_year === "number" ? work.publication_year : 0;
  const authorships = Array.isArray(work.authorships) ? work.authorships : [];
  const authors = authorships
    .map(item => {
      const rec = (item ?? {}) as Record<string, unknown>;
      const author = (rec.author ?? {}) as Record<string, unknown>;
      return typeof author.display_name === "string" ? author.display_name.trim() : "";
    })
    .filter(Boolean);
  const status = providerCitationStatus("openalex", work);
  return {
    doi,
    status: "MATCHED",
    provider: "openalex",
    metadata: {
      paperId: `external:openalex:${doi}`,
      title: title || doi,
      year,
      doi,
      provider: "openalex",
      observedAt: new Date().toISOString(),
      authors,
      ...status,
    },
  };
}

/**
 * Bounded, polite-pool DOI metadata & retraction lookup via Crossref + OpenAlex.
 * Never sends private manuscript text; sends only normalized DOI identifiers.
 * Respects project externalLookupPolicy ("LOCAL_CORPUS_ONLY" disables network calls).
 */
export async function lookupExternalDois(
  dois: string[],
  options: {
    externalLookupPolicy?: string | null;
    fetchImpl?: typeof fetch;
    maxLookups?: number;
  } = {},
): Promise<DoiLookupBatchResult> {
  if (options.externalLookupPolicy === "LOCAL_CORPUS_ONLY") {
    return {
      outcomes: dois.map(doi => ({
        doi: normalizeProjectDoi(doi),
        status: "UNAVAILABLE",
        reason: "External metadata lookup is disabled by project policy (LOCAL_CORPUS_ONLY).",
      })),
      providerAvailable: false,
      unavailableReason: "External metadata lookup is disabled by project policy (LOCAL_CORPUS_ONLY).",
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const uniqueValid = [...new Set(dois.map(normalizeProjectDoi).filter(isValidDoiSyntax))].slice(
    0,
    options.maxLookups ?? MAX_ON_DEMAND_DOIS,
  );
  if (!uniqueValid.length) {
    return { outcomes: [], providerAvailable: true };
  }

  const outcomes: DoiLookupOutcome[] = [];
  let anyUnavailable = false;
  let lastUnavailableReason: string | undefined;

  for (const doi of uniqueValid) {
    const crossref = await lookupCrossrefDoi(doi, fetchImpl);
    if (crossref.status === "MATCHED") {
      outcomes.push(crossref);
      continue;
    }
    const openalex = await lookupOpenAlexDoi(doi, fetchImpl);
    if (openalex.status === "MATCHED") {
      outcomes.push(openalex);
      continue;
    }
    if (crossref.status === "UNAVAILABLE" || openalex.status === "UNAVAILABLE") {
      anyUnavailable = true;
      lastUnavailableReason = crossref.reason ?? openalex.reason ?? "Metadata provider unavailable";
      outcomes.push({
        doi,
        status: "UNAVAILABLE",
        reason: lastUnavailableReason,
      });
    } else {
      outcomes.push({
        doi,
        status: "NOT_FOUND",
        reason: "DOI not found in Crossref or OpenAlex; manual verification required.",
      });
    }
  }

  return {
    outcomes,
    providerAvailable: !anyUnavailable,
    ...(lastUnavailableReason ? { unavailableReason: lastUnavailableReason } : {}),
  };
}
