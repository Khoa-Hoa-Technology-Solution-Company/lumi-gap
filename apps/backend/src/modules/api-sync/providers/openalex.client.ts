import { env } from "../../../config/env.js";
import { applyOpenAlexKey, openAlexFetch } from "../../api-keys/openalex-key-fetch.js";
import { logger } from "../../../infrastructure/logger.js";
import type { OpenAlexGroupPage, OpenAlexPage, OpenAlexWork } from "./openalex.types.js";

const BASE_URL = "https://api.openalex.org/works";
const RATE_LIMIT_DELAY_MS = 100; // ≤ 10 req/s — OpenAlex polite pool
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 30_000;
export const OPENALEX_MAX_PER_PAGE = 100;
const OPENALEX_MAX_GROUPS_PER_PAGE = 200;

export interface FetchPageParams {
  /** Legacy topic sync search. Omit for a planned scale-ingest partition. */
  searchText?: string;
  /** Legacy topic sync lower publication-year bound. */
  yearFrom?: number;
  /** Exact, planner-recorded OpenAlex filter for a scale-ingest partition. */
  filterExpression?: string;
  /** "*" for the first page; thereafter use the previous page's nextCursor. */
  cursor?: string;
  /** Reproducible random selection for a planner-approved bounded stratum. */
  sample?: number;
  /** OpenAlex sample seed. Required whenever sample is supplied. */
  seed?: number;
  perPage?: number;
  /** OpenAlex sort expression, e.g. "cited_by_count:desc". Omit for relevance (search) or default order (filter). */
  sort?: string;
  /** Comma-separated root fields to return; omit for whole works. */
  select?: string;
}

export interface FetchGroupCountsParams {
  filterExpression?: string;
  groupBy: OpenAlexGroupBy;
}

export type OpenAlexGroupBy =
  | "primary_topic.domain.id"
  | "primary_topic.field.id"
  | "primary_topic.subfield.id"
  | "primary_topic.id"
  | "publication_year";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Fetch one page of OpenAlex works. Cursor pagination, polite-pool rate
 * limiting (100ms between calls), and exponential-backoff retry on 5xx/429.
 */
export async function fetchOpenAlexPage(params: FetchPageParams): Promise<{
  results: OpenAlexPage["results"];
  nextCursor: string | null;
  total: number;
}> {
  const json = await fetchWithRetry(buildOpenAlexPageUrl(params).toString());
  return {
    results: json.results ?? [],
    nextCursor: json.meta?.next_cursor ?? null,
    total: json.meta?.count ?? 0,
  };
}

/**
 * Read an OpenAlex aggregation snapshot for campaign planning. This is kept
 * separate from paging so a planner never mistakes a sampled page for source
 * population.
 */
export async function fetchOpenAlexGroupCounts(params: FetchGroupCountsParams): Promise<{
  total: number;
  groups: Array<{ key: string; displayName?: string; count: number }>;
}> {
  const url = new URL(BASE_URL);
  if (params.filterExpression) url.searchParams.set("filter", params.filterExpression);
  url.searchParams.set("group_by", params.groupBy);
  // Grouped responses are capped independently from list-work pages. OpenAlex
  // permits up to 200 group buckets, which keeps annual campaign planning from
  // silently dropping older year buckets.
  url.searchParams.set("per_page", String(OPENALEX_MAX_GROUPS_PER_PAGE));
  appendOpenAlexIdentity(url);
  const json = (await fetchWithRetry(url.toString())) as unknown as OpenAlexGroupPage;
  return {
    total: json.meta?.count ?? 0,
    groups: (json.group_by ?? []).map((group) => ({
      key: group.key,
      displayName: group.key_display_name,
      count: group.count,
    })),
  };
}

/**
 * Builds the documented OpenAlex list request. Exported so a contract test can
 * catch accidental reintroduction of the legacy `per-page` parameter or a page
 * size above the provider limit before a large ingest campaign starts.
 */
export function buildOpenAlexPageUrl(params: FetchPageParams): URL {
  const url = new URL(BASE_URL);
  const perPage = Math.min(Math.max(1, params.perPage ?? env.SYNC_BATCH_SIZE), OPENALEX_MAX_PER_PAGE);
  if (params.searchText) url.searchParams.set("search", params.searchText);
  const filterExpression = params.filterExpression ??
    (params.yearFrom ? `from_publication_date:${params.yearFrom}-01-01` : undefined);
  if (filterExpression) url.searchParams.set("filter", filterExpression);
  url.searchParams.set("per_page", String(perPage));
  if (params.sort) url.searchParams.set("sort", params.sort);
  if (params.select) url.searchParams.set("select", params.select);
  if (params.sample !== undefined) {
    if (!Number.isInteger(params.sample) || params.sample < 1 || params.sample > 10_000) {
      throw new Error("OpenAlex sample must be an integer between 1 and 10000");
    }
    if (!Number.isInteger(params.seed)) throw new Error("OpenAlex sample requests require an integer seed");
    url.searchParams.set("sample", String(params.sample));
    url.searchParams.set("seed", String(params.seed));
  }
  if (params.cursor) {
    url.searchParams.set("cursor", params.cursor);
  } else if (params.sample === undefined) {
    throw new Error("OpenAlex cursor is required unless using a seeded sample");
  }
  appendOpenAlexIdentity(url);
  return url;
}

/**
 * Fetch `referenced_works` for up to 50 works by OpenAlex ID in ONE request
 * (filter=openalex_id:W1|W2..., select trims the payload). Returns the stripped
 * id + its referenced_works (also stripped of the URL prefix).
 */
export async function fetchWorksByIds(
  ids: string[],
): Promise<Array<{ id: string; referenced_works: string[] }>> {
  if (ids.length === 0) return [];
  const works = await fetchOpenAlexWorksByIds(ids, "id,referenced_works");
  return works.map((w) => ({
    id: (w.id ?? "").replace("https://openalex.org/", ""),
    referenced_works: (w.referenced_works ?? []).map((r) => r.replace("https://openalex.org/", "")),
  }));
}

/**
 * Fetch up to 50 works by OpenAlex ID in one request. Use `select` to keep
 * backfills cheap; OpenAlex accepts pipe-separated IDs in `filter=openalex_id`.
 */
export async function fetchOpenAlexWorksByIds(
  ids: string[],
  select: string,
): Promise<OpenAlexWork[]> {
  if (ids.length === 0) return [];
  const url = new URL(BASE_URL);
  url.searchParams.set("filter", `openalex_id:${ids.join("|")}`);
  url.searchParams.set("select", select);
  url.searchParams.set("per_page", String(Math.min(ids.length, OPENALEX_MAX_PER_PAGE)));
  appendOpenAlexIdentity(url);

  const json = await fetchWithRetry(url.toString());
  return json.results ?? [];
}

export function appendOpenAlexIdentity(url: URL): void {
  if (env.OPENALEX_MAILTO) url.searchParams.set("mailto", env.OPENALEX_MAILTO);
  // The pooled key (or the env key); openAlexFetch swaps it when OpenAlex rejects it.
  applyOpenAlexKey(url);
}

/** Interactive DOI lookup: fixed provider host, bounded timeout and no URL redirects. */
export async function fetchOpenAlexWorkByDoi(doi: string): Promise<OpenAlexWork | null> {
  if (doi.length > 300 || !/^10\.\d{4,9}\/\S+$/i.test(doi)) throw new Error("Invalid DOI");
  const url = new URL(`${BASE_URL}/doi:${encodeURIComponent(doi)}`);
  appendOpenAlexIdentity(url);
  const response = await openAlexFetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`OpenAlex lookup failed (${response.status})`);
  return await response.json() as OpenAlexWork;
}

/** One page of works in a single attempt, for a caller somebody is waiting on; `signal` bounds the wait. */
export async function fetchOpenAlexWorksOnce(params: FetchPageParams, signal: AbortSignal): Promise<OpenAlexWork[]> {
  return (await fetchOpenAlexPageOnce(params, signal)).results;
}

/** fetchOpenAlexWorksOnce with the number of works that match. */
export async function fetchOpenAlexPageOnce(params: FetchPageParams, signal: AbortSignal): Promise<{ results: OpenAlexWork[]; total: number }> {
  const response = await openAlexFetch(buildOpenAlexPageUrl(params), { redirect: "error", signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`OpenAlex search failed (${response.status})`);
  const page = (await response.json()) as OpenAlexPage;
  return { results: page.results ?? [], total: page.meta?.count ?? 0 };
}

/** Interactive search uses the shared provider credentials, with a short request budget. */
export async function searchOpenAlexWorks(query: string, signal?: AbortSignal): Promise<OpenAlexWork[]> {
  if (query.trim().length < 3 || query.length > 160) throw new Error("Invalid paper search query");
  const timeout = AbortSignal.timeout(10_000);
  return (await fetchOpenAlexWorksOnce({ searchText: query.trim(), cursor: "*", perPage: 20 }, signal ? AbortSignal.any([signal, timeout]) : timeout)).slice(0, 20);
}

/** Search text without the wildcards (`*`, `?`) the default stemmed search rejects, spaces collapsed. */
export function openAlexSearchText(query: string): string {
  return query.replace(/[*?]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Worker-side search for a gap closure check (docs/gap-closure-protocol.md). Retries like the sync pages and
 * throws on final failure: the caller logs the error and the check abstains, never treating it as "no results".
 */
export async function searchOpenAlexWorksForClosure(params: { query: string; perPage: number; yearFrom?: number; yearTo?: number }): Promise<OpenAlexWork[]> {
  // `*` and `?` are wildcards that the stemmed default search rejects with HTTP 400 ("Does X improve Y?" is a
  // natural research question), so they are dropped; the words still match.
  const query = openAlexSearchText(params.query);
  if (query.length < 3 || query.length > 300) throw new Error("Invalid closure search query");
  const filters = [
    params.yearFrom !== undefined ? `from_publication_date:${params.yearFrom}-01-01` : undefined,
    params.yearTo !== undefined ? `to_publication_date:${params.yearTo}-12-31` : undefined,
  ].filter(Boolean).join(",");
  const url = buildOpenAlexPageUrl({ searchText: query, cursor: "*", perPage: params.perPage, filterExpression: filters || undefined });
  const json = await fetchWithRetry(url.toString());
  return (json.results ?? []).slice(0, params.perPage);
}

/** Look up to 50 DOIs in one request (filter=doi:a|b). DOIs must already be normalized ("10.x/..."). */
export async function fetchOpenAlexWorksByDois(dois: string[], select = "id,doi,title,publication_year"): Promise<OpenAlexWork[]> {
  if (dois.length === 0) return [];
  if (dois.length > 50) throw new Error("At most 50 DOIs per OpenAlex request");
  if (dois.some((doi) => doi.length > 300 || !/^10\.\d{4,9}\/[^\s|,]+$/i.test(doi))) throw new Error("Invalid DOI");
  const url = new URL(BASE_URL);
  url.searchParams.set("filter", `doi:${dois.map((doi) => `https://doi.org/${doi}`).join("|")}`);
  url.searchParams.set("select", select);
  url.searchParams.set("per_page", String(Math.min(dois.length, OPENALEX_MAX_PER_PAGE)));
  appendOpenAlexIdentity(url);
  const json = await fetchWithRetry(url.toString());
  return json.results ?? [];
}

export async function fetchOpenAlexWorkById(id: string): Promise<OpenAlexWork | null> {
  if (!/^W\d{1,20}$/.test(id)) throw new Error("Invalid OpenAlex work identifier");
  const url = new URL(`${BASE_URL}/${id}`);
  appendOpenAlexIdentity(url);
  const response = await openAlexFetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`OpenAlex lookup failed (${response.status})`);
  return await response.json() as OpenAlexWork;
}

/**
 * Failure of an OpenAlex request. `retryable` is false for a request the provider rejected for a reason a retry
 * cannot fix (400 bad filter, 401/403 bad api_key, 404, ...), so job runners (BullMQ) should stop retrying it too.
 */
export class OpenAlexRequestError extends Error {
  readonly status?: number;
  readonly retryable: boolean;

  constructor(message: string, options: { status?: number; retryable: boolean; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "OpenAlexRequestError";
    this.status = options.status;
    this.retryable = options.retryable;
  }
}

/** True when retrying the same OpenAlex request (in process or via a queue) cannot succeed. */
export function isNonRetryableOpenAlexError(error: unknown): boolean {
  return error instanceof OpenAlexRequestError && !error.retryable;
}

const ERROR_BODY_MAX_CHARS = 500;

/**
 * GET one OpenAlex page. 429/5xx and network/timeout/parse failures are retried in process with exponential backoff
 * (2s, 4s, 8s); any other non-2xx status fails immediately as a non-retryable OpenAlexRequestError so a bad request
 * never multiplies against the shared daily key.
 */
export async function fetchWithRetry(url: string, attempt = 1): Promise<OpenAlexPage> {
  for (; ; attempt += 1) {
    await sleep(RATE_LIMIT_DELAY_MS);
    const t0 = Date.now();
    let failure: OpenAlexRequestError;
    try {
      const res = await openAlexFetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          "User-Agent": `TrendSystem/0.1 (mailto:${env.OPENALEX_MAILTO ?? "unknown"})`,
          Accept: "application/json",
        },
      });

      if (res.ok) {
        const json = (await res.json()) as OpenAlexPage;
        logger.debug(
          { ms: Date.now() - t0, results: json.results?.length ?? 0 },
          "openalex page fetched",
        );
        return json;
      }

      const body = (await res.text().catch(() => res.statusText)).slice(0, ERROR_BODY_MAX_CHARS);
      const error = new OpenAlexRequestError(`OpenAlex ${res.status}: ${body}`, {
        status: res.status,
        retryable: res.status === 429 || res.status >= 500,
      });
      // A request the provider rejected will be rejected again: do not spend more of the shared key on it.
      if (!error.retryable) throw error;
      failure = error;
    } catch (err) {
      if (err instanceof OpenAlexRequestError && !err.retryable) throw err;
      failure = err instanceof OpenAlexRequestError
        ? err
        : new OpenAlexRequestError(`OpenAlex request failed: ${err instanceof Error ? err.message : String(err)}`, {
          retryable: true,
          cause: err,
        });
    }

    if (attempt > MAX_RETRIES) throw failure;
    const backoff = 2000 * 2 ** (attempt - 1); // 2s, 4s, 8s
    logger.warn({ status: failure.status, err: failure.cause ?? failure, attempt, backoffMs: backoff }, "openalex retry");
    await sleep(backoff);
  }
}
