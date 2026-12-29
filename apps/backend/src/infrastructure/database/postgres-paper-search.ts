import { Prisma } from "../../generated/prisma/client.js";
import {
  citationBandRange,
  expandOpenAlexIds,
  lowercase,
  uniqueStrings,
} from "../../modules/papers/paper-filter.match.js";

import { parseDatabaseId } from "./database-id.js";
import { getPrisma } from "./prisma.js";

export const PAPER_EMBEDDING_DIMENSIONS = 768;

/** pgvector stores float32 values and accumulates cosine norms in float32. */
export function isUsableSearchVector(vector: readonly number[] | undefined): vector is readonly number[] {
  if (vector?.length !== PAPER_EMBEDDING_DIMENSIONS) return false;
  let squaredNorm = 0;
  for (const value of vector) {
    const float = Math.fround(value);
    if (!Number.isFinite(float)) return false;
    squaredNorm = Math.fround(squaredNorm + Math.fround(float * float));
    if (!Number.isFinite(squaredNorm)) return false;
  }
  return squaredNorm > 0;
}

/** Reciprocal Rank Fusion constant (Cormack et al.). */
export const RRF_K = 60;

export type PostgresPaperSearchFilters = {
  publicationYearFrom?: number;
  publicationYearTo?: number;
  dataStatus?: string;
  paperKinds?: string[];
  openAccess?: boolean;
  openAccessStatuses?: string[];
  providers?: string[];
  sources?: string[];
  languages?: string[];
  citationBands?: string[];
  domains?: string[];
  fields?: string[];
  subfields?: string[];
  topics?: string[];
  domainIds?: string[];
  fieldIds?: string[];
  subfieldIds?: string[];
  topicIds?: string[];
  /** keywords.id values; a paper matches when it carries any of them. Non-UUID values are ignored. */
  keywordIds?: string[];
  /** tags.id values; a paper matches when it carries any of them and the row is not `blocked`. Non-UUID values are ignored. */
  tagIds?: string[];
  paperIds?: string[];
};

export type PostgresPaperSearchRow = {
  id: string;
  legacyMongoId: string | null;
  /** Cosine similarity 0..1; falls back to normalized keyword rank for papers without an embedding. */
  score: number;
  /** RRF fusion of vector + full-text ranks, normalized 0..1. */
  hybridScore: number;
};

function textArray(values: readonly string[]): Prisma.Sql {
  return Prisma.sql`${[...values]}::text[]`;
}

function taxonomyCondition(filters: PostgresPaperSearchFilters): Prisma.Sql | null {
  const columns: Array<[string[] | undefined, string, boolean]> = [
    [filters.topics, "topic_name", false],
    [filters.domains, "domain_name", false],
    [filters.fields, "field_name", false],
    [filters.subfields, "subfield_name", false],
    [filters.topicIds, "openalex_topic_id", true],
    [filters.domainIds, "domain_id", true],
    [filters.fieldIds, "field_id", true],
    [filters.subfieldIds, "subfield_id", true],
  ];
  const conditions: Prisma.Sql[] = [];
  for (const [input, column, openAlexId] of columns) {
    const unique = uniqueStrings(input);
    const values = openAlexId ? expandOpenAlexIds(unique) : unique;
    if (values.length) conditions.push(Prisma.sql`${Prisma.raw(`pt.${column}`)} = ANY(${textArray(values)})`);
  }
  if (!conditions.length) return null;
  // One EXISTS so every taxonomy predicate must hold on the SAME topic row.
  return Prisma.sql`EXISTS (
    SELECT 1 FROM paper_topics pt
    WHERE pt.paper_id = p.id AND ${Prisma.join(conditions, " AND ")}
  )`;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function keywordCondition(filters: PostgresPaperSearchFilters): Prisma.Sql | null {
  if (filters.keywordIds === undefined) return null;
  const requested = uniqueStrings(filters.keywordIds);
  if (!requested.length) return null;
  const ids = requested.filter((id) => UUID_PATTERN.test(id)).map((id) => id.toLowerCase());
  // Keywords were requested but none is usable: match nothing instead of silently dropping the filter.
  if (!ids.length) return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (
    SELECT 1 FROM paper_keywords pk
    WHERE pk.paper_id = p.id AND pk.keyword_id = ANY(${ids}::uuid[])
  )`;
}

function tagCondition(filters: PostgresPaperSearchFilters): Prisma.Sql | null {
  if (filters.tagIds === undefined) return null;
  const requested = uniqueStrings(filters.tagIds);
  if (!requested.length) return null;
  const ids = requested.filter((id) => UUID_PATTERN.test(id)).map((id) => id.toLowerCase());
  // Same rule as keywords: requested but unusable matches nothing instead of dropping the filter.
  if (!ids.length) return Prisma.sql`FALSE`;
  return Prisma.sql`EXISTS (
    SELECT 1 FROM paper_tags ptg
    WHERE ptg.paper_id = p.id AND ptg.tag_id = ANY(${ids}::uuid[]) AND ptg.source <> 'blocked'
  )`;
}

export function filterSql(filters: PostgresPaperSearchFilters): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (filters.publicationYearFrom !== undefined) {
    conditions.push(Prisma.sql`p.publication_year >= ${filters.publicationYearFrom}`);
  }
  if (filters.publicationYearTo !== undefined) {
    conditions.push(Prisma.sql`p.publication_year <= ${filters.publicationYearTo}`);
  }
  if (filters.dataStatus !== undefined) conditions.push(Prisma.sql`p.data_status = ${filters.dataStatus}`);

  const paperKinds = uniqueStrings(filters.paperKinds);
  if (paperKinds.length) conditions.push(Prisma.sql`p.paper_kind = ANY(${textArray(paperKinds)})`);
  const sources = uniqueStrings(filters.sources);
  if (sources.length) conditions.push(Prisma.sql`p.journal_name = ANY(${textArray(sources)})`);

  for (const [input, column] of [
    [filters.openAccessStatuses, "p.open_access_status"],
    [filters.providers, "p.primary_provider"],
    [filters.languages, "p.language"],
  ] as const) {
    const values = lowercase(input);
    if (values.length) conditions.push(Prisma.sql`lower(${Prisma.raw(column)}) = ANY(${textArray(values)})`);
  }

  if (filters.openAccess) {
    conditions.push(Prisma.sql`(p.open_access_url IS NOT NULL AND p.open_access_url <> '')`);
  }

  const bands = uniqueStrings(filters.citationBands).flatMap((band) => {
    const range = citationBandRange(band);
    if (!range) return [];
    return [range.max === undefined
      ? Prisma.sql`p.citation_count >= ${range.min}`
      : Prisma.sql`(p.citation_count >= ${range.min} AND p.citation_count <= ${range.max})`];
  });
  if (bands.length) conditions.push(Prisma.sql`(${Prisma.join(bands, " OR ")})`);

  if (filters.paperIds !== undefined) {
    const uuids: string[] = [];
    const legacyIds: string[] = [];
    for (const raw of uniqueStrings(filters.paperIds)) {
      const parsed = parseDatabaseId(raw);
      if (parsed?.kind === "uuid") uuids.push(parsed.value);
      else if (parsed?.kind === "legacyMongoId") legacyIds.push(parsed.value);
    }
    const idConditions: Prisma.Sql[] = [];
    if (uuids.length) idConditions.push(Prisma.sql`p.id = ANY(${[...uuids]}::uuid[])`);
    if (legacyIds.length) idConditions.push(Prisma.sql`p.legacy_mongo_id = ANY(${textArray(legacyIds)})`);
    // Selected IDs that match nothing must yield no rows, not "no filter".
    conditions.push(idConditions.length ? Prisma.sql`(${Prisma.join(idConditions, " OR ")})` : Prisma.sql`FALSE`);
  }

  const taxonomy = taxonomyCondition(filters);
  if (taxonomy) conditions.push(taxonomy);

  const keyword = keywordCondition(filters);
  if (keyword) conditions.push(keyword);

  const tag = tagCondition(filters);
  if (tag) conditions.push(tag);

  return conditions.length > 0 ? Prisma.sql`AND ${Prisma.join(conditions, " AND ")}` : Prisma.empty;
}

export function vectorParameter(embedding: readonly number[]): string {
  if (embedding.length !== PAPER_EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding must contain exactly ${PAPER_EMBEDDING_DIMENSIONS} values`);
  }
  if (!embedding.every(Number.isFinite)) throw new Error("Embedding contains a non-finite value");
  return `[${embedding.join(",")}]`;
}

/**
 * Vector + full-text search fused with Reciprocal Rank Fusion in one query.
 * Every filter is applied in SQL BEFORE ranking and LIMIT, so results are never
 * truncated by a post-hoc filter. Either input may be omitted (vector-only or
 * keyword-only); at least one is required.
 */
export function buildHybridSearchSql(input: {
  embedding?: readonly number[];
  query?: string;
  filters?: PostgresPaperSearchFilters;
  limit: number;
  /** Papers preselected by findVectorCandidates: the vector branch ranks only these. */
  vectorCandidateIds?: readonly string[];
  /** Rank at most this many full-text matches: title matches first (ts_rank_cd favours them too), then the most cited. */
  maxKeywordMatches?: number;
}): Prisma.Sql {
  const { limit } = input;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("limit must be an integer between 1 and 500");
  }
  const query = input.query?.trim();
  const vector = input.embedding ? vectorParameter(input.embedding) : undefined;
  if (!vector && !query) throw new Error("Hybrid search requires an embedding or a query");

  const filters = filterSql(input.filters ?? {});
  const tsQuery = query ? Prisma.sql`websearch_to_tsquery('simple', ${query})` : undefined;
  const vectorLiteral = vector ? Prisma.sql`CAST(${vector} AS vector)` : undefined;

  const candidateCondition = input.vectorCandidateIds
    ? Prisma.sql`AND id = ANY(${[...input.vectorCandidateIds]}::uuid[])`
    : Prisma.empty;

  const vecCte = vectorLiteral
    ? Prisma.sql`
      SELECT f.id, row_number() OVER (ORDER BY f.embedding <=> ${vectorLiteral}, f.id) AS rnk
      FROM (
        SELECT id, embedding FROM filtered
        WHERE embedding IS NOT NULL ${candidateCondition}
        ORDER BY embedding <=> ${vectorLiteral}, id
        LIMIT ${limit}
      ) f`
    : Prisma.sql`SELECT NULL::uuid AS id, NULL::bigint AS rnk WHERE FALSE`;
  const keywordMatches = input.maxKeywordMatches
    ? Prisma.sql`(
          SELECT id, search_document FROM filtered
          WHERE search_document @@ ${tsQuery}
          ORDER BY to_tsvector('simple', title) @@ ${tsQuery} DESC, citation_count DESC, id
          LIMIT ${input.maxKeywordMatches}
        ) matches`
    : Prisma.sql`filtered WHERE search_document @@ ${tsQuery}`;
  const kwCte = tsQuery
    ? Prisma.sql`
      SELECT f.id, f.rank, row_number() OVER (ORDER BY f.rank DESC, f.id) AS rnk
      FROM (
        SELECT id, ts_rank_cd(search_document, ${tsQuery})::double precision AS rank FROM ${keywordMatches}
        ORDER BY rank DESC, id
        LIMIT ${limit}
      ) f`
    : Prisma.sql`SELECT NULL::uuid AS id, NULL::double precision AS rank, NULL::bigint AS rnk WHERE FALSE`;

  const activeLists = (vector ? 1 : 0) + (query ? 1 : 0);
  const rrfK = Prisma.raw(String(RRF_K));
  const maxRrf = Prisma.raw(String(activeLists / (RRF_K + 1)));
  const scoreSql = vectorLiteral
    ? Prisma.sql`coalesce(1 - ((p.embedding <=> ${vectorLiteral}) / 2.0), fused.kw_rank / (1 + fused.kw_rank), 0)::double precision`
    : Prisma.sql`coalesce(fused.kw_rank / (1 + fused.kw_rank), 0)::double precision`;

  // NOT MATERIALIZED: `filtered` is referenced twice (vec, kw); without it
  // PostgreSQL copies every candidate row (incl. 768-dim vectors) into a temp
  // store and cannot use the GIN index for the keyword branch.
  return Prisma.sql`
    WITH filtered AS NOT MATERIALIZED (
      SELECT p.id, p.embedding, p.search_document, p.title, p.citation_count
      FROM papers p
      WHERE TRUE
        ${filters}
    ),
    vec AS (${vecCte}),
    kw AS (${kwCte}),
    fused AS (
      SELECT
        coalesce(vec.id, kw.id) AS id,
        kw.rank AS kw_rank,
        coalesce(1.0 / (${rrfK} + vec.rnk), 0) + coalesce(1.0 / (${rrfK} + kw.rnk), 0) AS rrf
      FROM vec
      FULL OUTER JOIN kw ON vec.id = kw.id
    )
    SELECT
      p.id,
      p.legacy_mongo_id AS "legacyMongoId",
      ${scoreSql} AS score,
      (fused.rrf / ${maxRrf})::double precision AS "hybridScore"
    FROM fused
    JOIN papers p ON p.id = fused.id
    ORDER BY fused.rrf DESC, p.id
    LIMIT ${limit}
  `;
}

/**
 * Candidates read from the binary index (pgvector allows an hnsw.ef_search of at most 1000). Each one costs a random
 * read of its full 3 KB vector, so more candidates mean better recall but a slower first search on a cold cache.
 */
export const VECTOR_CANDIDATES = 500;

/** Ranking reads each match's full search document from disk; for "learning" (a third of the corpus) that took 30 s. */
export const MAX_RANKED_KEYWORD_MATCHES = 1000;

/**
 * Papers whose binary-quantized embedding is closest to the query, through papers_embedding_binary_hnsw_idx. Comparing
 * every full vector takes tens of seconds on a corpus of hundreds of thousands; this takes milliseconds.
 * Returns null when fewer than VECTOR_CANDIDATES were found: the filters are then narrow (or the corpus small), the
 * index scan may have stopped early, and the caller must compare the filtered papers exactly instead.
 */
export async function findVectorCandidates(
  embedding: readonly number[],
  filters: PostgresPaperSearchFilters = {},
): Promise<string[] | null> {
  const vector = vectorParameter(embedding);
  const count = Prisma.raw(String(VECTOR_CANDIDATES));
  // SET LOCAL only lives for this transaction, so pooled connections keep their defaults. The timeout is far above
  // Prisma's 5 s default: right after a restart the index is read from disk, and slow is better than an error.
  const rows = await getPrisma().$transaction(async (tx) => {
    await tx.$executeRaw(Prisma.sql`SET LOCAL hnsw.ef_search = ${count}`);
    await tx.$executeRaw(Prisma.sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
    return tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT p.id
      FROM papers p
      WHERE p.embedding IS NOT NULL
        ${filterSql(filters)}
      ORDER BY binary_quantize(p.embedding)::bit(768) <~> binary_quantize(CAST(${vector} AS vector(768)))::bit(768)
      LIMIT ${count}
    `);
  }, { maxWait: 10_000, timeout: 60_000 });
  return rows.length < VECTOR_CANDIDATES ? null : rows.map((row) => row.id);
}

/**
 * `approximate` preselects the vector candidates through the index and caps the ranked full-text matches: use it where a person waits for the answer. Leave
 * it off for background analysis (reports, gaps), which compares every paper exactly.
 */
export async function searchPapersHybrid(
  { approximate, ...input }: Omit<Parameters<typeof buildHybridSearchSql>[0], "vectorCandidateIds" | "maxKeywordMatches"> & { approximate?: boolean },
): Promise<PostgresPaperSearchRow[]> {
  const candidates = approximate && input.embedding ? await findVectorCandidates(input.embedding, input.filters) : null;
  return getPrisma().$queryRaw<PostgresPaperSearchRow[]>(
    buildHybridSearchSql({ ...input, vectorCandidateIds: candidates ?? undefined, maxKeywordMatches: approximate ? MAX_RANKED_KEYWORD_MATCHES : undefined }),
  );
}

export type PaperNeighbourRow = {
  id: string;
  legacyMongoId: string | null;
  title: string;
  publicationYear: number | null;
  citationCount: number | null;
  similarity: number;
};

/**
 * Nearest active papers to a paper's own stored embedding (cosine, 0..1). Reuses the vector already in
 * PostgreSQL, so no embedding API call is made; returns [] when the paper has no embedding yet.
 * Candidates come from the vector index, then the full vectors rank them.
 */
export async function findPaperEmbeddingNeighbours(paperId: string, limit: number): Promise<PaperNeighbourRow[]> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("limit must be an integer between 1 and 100");
  const [source] = await getPrisma().$queryRaw<{ embedding: string }[]>(Prisma.sql`
    SELECT embedding::text AS embedding FROM papers WHERE id = ${paperId}::uuid AND embedding IS NOT NULL
  `);
  if (!source) return [];
  const vector = Prisma.sql`CAST(${source.embedding} AS vector)`;
  const candidates = await findVectorCandidates(JSON.parse(source.embedding) as number[], { dataStatus: "active" });
  return getPrisma().$queryRaw<PaperNeighbourRow[]>(Prisma.sql`
    SELECT
      p.id,
      p.legacy_mongo_id AS "legacyMongoId",
      p.title,
      p.publication_year AS "publicationYear",
      p.citation_count AS "citationCount",
      (1 - ((p.embedding <=> ${vector}) / 2.0))::double precision AS similarity
    FROM papers p
    WHERE p.embedding IS NOT NULL AND p.data_status = 'active' AND p.id <> ${paperId}::uuid
      ${candidates ? Prisma.sql`AND p.id = ANY(${candidates}::uuid[])` : Prisma.empty}
    ORDER BY p.embedding <=> ${vector}, p.id
    LIMIT ${limit}
  `);
}
