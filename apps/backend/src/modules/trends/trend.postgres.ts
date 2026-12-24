import type {
  RisingKeyword,
  TrendFacetBucket,
  TrendFacets,
  TrendTaxonomyCoverage,
  TrendTopicTaxonomy,
  TrendPeriodsOverview,
  TrendingPeriodTopic,
  TrendingTopic,
  TrendsOverview,
  YearlyCount,
} from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import {
  buildCitationMetric,
  fillMissingCitationYears,
} from "./trend.intelligence.js";
import { fillMissingYears, truncateToCompleteYears } from "./trend.formulas.js";
import { groupedKeywordShifts, risingShifts, splitPeriods, type KeywordCountGroup } from "./trend.keywords.js";
import { benjaminiHochberg } from "./trend.statistics.js";
import { buildRecommendedComparisons, classifyTrend, countVerdicts, fastestRising, pageTopics, topicComparator, shareTrendStatistics } from "./trend.verdict.js";
import type { TrendPeriodsQuery, TrendsOverviewQuery } from "./dto/trends.schema.js";
import type { TrendScopeFilters } from "./trend.openalex-scope.js";
import { DEFAULT_PERIODS } from "./trend.openalex-periods.js";
import { shortId } from "./trend.openalex-client.js";
import { subYearPeriods } from "./trend.openalex-topics.js";

const DEFAULT_WINDOW_YEARS = 5;
const RISING_KEYWORDS_LIMIT = 10;
const NO_COVERAGE: TrendTaxonomyCoverage = {
  totalPapers: 0, papersWithAnyTopic: 0, papersWithPrimaryTopic: 0, papersWithFullHierarchy: 0,
  anyTopicCoveragePct: 0, primaryTopicCoveragePct: 0, fullHierarchyCoveragePct: 0,
};

type CountRow = { id: string | null; name: string | null; count: number };
type YearRow = { year: number; count: number; totalCitations: number };
type TopicYearRow = TrendTopicTaxonomy & { topic: string; year: number; count: number };
type KeywordYearRow = { keyword: string; year: number; count: number };
type PeriodRow = { period: string; count: number };
type TopicPeriodRow = TrendTopicTaxonomy & { topic: string; period: string; count: number };

/** `facets: false` leaves out the facets and the taxonomy coverage (eleven corpus scans) for callers that do not show them. */
export async function getPostgresTrendsOverview(query: TrendsOverviewQuery, options: { facets?: boolean; onlyTopicIds?: readonly string[] } = {}): Promise<TrendsOverview> {
  const withFacets = options.facets !== false;
  const prisma = getPrisma();
  const now = new Date();
  const yearTo = query.yearTo ?? now.getFullYear();
  const yearFrom = query.yearFrom ?? yearTo - DEFAULT_WINDOW_YEARS;
  const lastCompleteYear = Math.min(yearTo, now.getFullYear() - 1);
  const baseWhere = buildPaperWhere(query, yearFrom, yearTo);
  const topicWhere = buildTopicWhere(query, Prisma.sql`pt`);

  const yearlyRows = await prisma.$queryRaw<YearRow[]>(Prisma.sql`
    SELECT
      p.publication_year AS year,
      COUNT(*)::int AS count,
      COALESCE(SUM(p.citation_count), 0)::double precision AS "totalCitations"
    FROM papers p
    WHERE ${baseWhere}
    GROUP BY p.publication_year
    ORDER BY p.publication_year
  `);
  const yearlyTotalPapers = fillMissingYears(
    yearlyRows.map((row) => ({ year: row.year, count: Number(row.count) })),
    yearFrom,
    yearTo,
  );

  const [
    topicRows,
    risingKeywords,
    paperKinds,
    openAccessStatuses,
    providers,
    topSources,
    languages,
    citationBands,
    domains,
    fields,
    subfields,
    topicFacets,
    coverage,
  ] = await Promise.all([
    prisma.$queryRaw<TopicYearRow[]>(Prisma.sql`
      SELECT
        pt.topic_name AS topic,
        pt.openalex_topic_id AS "openalexTopicId",
        pt.domain_id AS "domainId",
        pt.domain_name AS "domainName",
        pt.field_id AS "fieldId",
        pt.field_name AS "fieldName",
        pt.subfield_id AS "subfieldId",
        pt.subfield_name AS "subfieldName",
        p.publication_year AS year,
        COUNT(DISTINCT p.id)::int AS count
      FROM papers p
      JOIN paper_topics pt ON pt.paper_id = p.id
      WHERE ${baseWhere} AND ${topicWhere}
      GROUP BY
        pt.topic_name, pt.openalex_topic_id, pt.domain_id, pt.domain_name,
        pt.field_id, pt.field_name, pt.subfield_id, pt.subfield_name,
        p.publication_year
      ORDER BY pt.topic_name, p.publication_year
    `),
    loadRisingKeywords(baseWhere, yearlyTotalPapers, yearFrom, yearTo, lastCompleteYear),
    withFacets ? scalarFacet(baseWhere, "paperKind", 30) : [],
    withFacets ? scalarFacet(baseWhere, "openAccessStatus", 30) : [],
    withFacets ? scalarFacet(baseWhere, "provider", 30) : [],
    withFacets ? scalarFacet(baseWhere, "source", 20) : [],
    withFacets ? scalarFacet(baseWhere, "language", 30) : [],
    withFacets ? citationBandFacets(baseWhere) : [],
    withFacets ? taxonomyFacet(baseWhere, topicWhere, "domain", 50) : [],
    withFacets ? taxonomyFacet(baseWhere, topicWhere, "field", 50) : [],
    withFacets ? taxonomyFacet(baseWhere, topicWhere, "subfield", 50) : [],
    withFacets ? taxonomyFacet(baseWhere, topicWhere, "topic", 100) : [],
    withFacets ? taxonomyCoverage(baseWhere) : NO_COVERAGE,
  ]);

  const citationTrend = fillMissingCitationYears(
    yearlyRows.map((row) => buildCitationMetric(row.year, Number(row.count), Number(row.totalCitations))),
    yearFrom,
    yearTo,
  );
  const only = options.onlyTopicIds ? new Set(options.onlyTopicIds) : null;
  const topics = buildTopics(topicRows, yearlyRows, yearFrom, yearTo, lastCompleteYear, query.minPapers, query.sortBy)
    .filter((topic) => !only || only.has(shortId(topic.taxonomy?.openalexTopicId ?? "").toUpperCase()));
  const totalPapersInWindow = yearlyRows.reduce((sum, row) => sum + Number(row.count), 0);

  const facets: TrendFacets = {
    paperKinds,
    openAccessStatuses,
    providers,
    topSources,
    languages,
    citationBands,
    domains,
    fields,
    subfields,
    topics: topicFacets,
  };

  return {
    yearFrom,
    yearTo,
    lastCompleteYear,
    totalPapersInWindow,
    uniqueTopicsInScope: new Set(topicRows.map((row) => row.topic)).size,
    testedTopicCount: topics.length,
    candidateStrata: null,
    verdictCounts: countVerdicts(topics),
    yearlyTotalPapers,
    citationTrend,
    facets,
    taxonomyCoverage: coverage,
    recommendedComparisons: buildRecommendedComparisons(topics),
    fastestRising: fastestRising(topics),
    ...pageTopics(topics, query),
    risingKeywords,
    computedAt: now.toISOString(),
  };
}

/**
 * GET /trends/periods from the local corpus (fallback when OpenAlex is not
 * available). Like the yearly local overview, N_t is the filtered corpus of
 * each period, so every verdict is insufficient (LOCAL_CORPUS); the counts and
 * statistics are still filled. Papers without a publication date are left out.
 */
export async function getPostgresTrendPeriods(query: TrendPeriodsQuery): Promise<TrendPeriodsOverview> {
  const prisma = getPrisma();
  const now = new Date();
  const periods = subYearPeriods(query.granularity, query.window, query.periods ?? DEFAULT_PERIODS[query.granularity], now);
  const where = buildScopedWhere(query, [
    Prisma.sql`p.publication_date >= ${periods[0]!.from}::date`,
    Prisma.sql`p.publication_date <= ${periods.at(-1)!.to}::date`,
  ]);
  const topicWhere = buildTopicWhere(query, Prisma.sql`pt`);
  const periodKey = query.granularity === "month" ? Prisma.sql`to_char(p.publication_date, 'YYYY-MM')` : Prisma.sql`to_char(p.publication_date, 'YYYY-"Q"Q')`;

  const [totalRows, topicRows] = await Promise.all([
    prisma.$queryRaw<PeriodRow[]>(Prisma.sql`
      SELECT ${periodKey} AS period, COUNT(*)::int AS count
      FROM papers p
      WHERE ${where}
      GROUP BY 1
    `),
    prisma.$queryRaw<TopicPeriodRow[]>(Prisma.sql`
      SELECT
        pt.topic_name AS topic,
        pt.openalex_topic_id AS "openalexTopicId",
        pt.domain_id AS "domainId",
        pt.domain_name AS "domainName",
        pt.field_id AS "fieldId",
        pt.field_name AS "fieldName",
        pt.subfield_id AS "subfieldId",
        pt.subfield_name AS "subfieldName",
        ${periodKey} AS period,
        COUNT(DISTINCT p.id)::int AS count
      FROM papers p
      JOIN paper_topics pt ON pt.paper_id = p.id
      WHERE ${where} AND ${topicWhere}
      GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
    `),
  ]);

  const index = new Map(periods.map((period, i) => [period.key, i]));
  const totals = periods.map(() => 0);
  for (const row of totalRows) {
    const i = index.get(row.period);
    if (i !== undefined) totals[i] = Number(row.count);
  }
  const groups = new Map<string, { taxonomy?: TrendTopicTaxonomy; counts: number[] }>();
  for (const row of topicRows) {
    const i = index.get(row.period);
    if (i === undefined) continue;
    const group = groups.get(row.topic) ?? { taxonomy: compactTaxonomy(row), counts: periods.map(() => 0) };
    group.counts[i] = (group.counts[i] ?? 0) + Number(row.count);
    groups.set(row.topic, group);
  }

  const built = [...groups]
    .map(([topic, group]) => ({ topic, group, totalPapers: group.counts.reduce((sum, count) => sum + count, 0) }))
    .filter((row) => row.totalPapers >= query.minPapers)
    .map((row) => ({
      ...row,
      // The ordinal stands in for the year: Sen's slope is then per period.
      stats: shareTrendStatistics(
        periods.flatMap((period, i) => {
          const total = totals[i] ?? 0;
          const count = row.group.counts[i] ?? 0;
          return period.complete && total > 0 ? [{ year: i, count, sharePct: (count / Math.max(total, count)) * 100 }] : [];
        }),
      ),
    }));
  const qValues = benjaminiHochberg(built.map((row) => row.stats.mannKendall?.pValue ?? null));
  const topics: TrendingPeriodTopic[] = built.map((row, i) => ({
    topic: row.topic,
    ...(row.group.taxonomy ? { taxonomy: row.group.taxonomy } : {}),
    totalPapers: row.totalPapers,
    periodBreakdown: periods.map((period, p) => ({ period: period.key, count: row.group.counts[p] ?? 0 })),
    classification: classifyTrend({ ...row.stats, source: "local", qValue: qValues[i] ?? null }),
  }));
  topics.sort(topicComparator(query.sortBy));

  return {
    granularity: query.granularity,
    window: query.window,
    periods: periods.map(({ key, from, to, complete }) => ({ key, from, to, complete })),
    periodTotalPapers: periods.map((period, i) => ({ period: period.key, count: totals[i] ?? 0 })),
    totalPapersInWindow: totals.reduce((sum, count) => sum + count, 0),
    testedTopicCount: topics.length,
    candidateStrata: null,
    verdictCounts: countVerdicts(topics),
    ...pageTopics(topics, query),
    computedAt: now.toISOString(),
  };
}

function buildPaperWhere(query: TrendScopeFilters, yearFrom: number, yearTo: number): Prisma.Sql {
  return buildScopedWhere(query, [Prisma.sql`p.publication_year >= ${yearFrom}`, Prisma.sql`p.publication_year <= ${yearTo}`]);
}

function buildScopedWhere(query: TrendScopeFilters, windowConditions: Prisma.Sql[]): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`p.data_status = 'active'`, ...windowConditions];
  addInCondition(conditions, Prisma.sql`p.paper_kind`, query.paperKinds);
  addInCondition(conditions, Prisma.sql`p.open_access_status`, query.openAccessStatuses);
  addInCondition(conditions, Prisma.sql`p.primary_provider`, query.providers);
  addInCondition(conditions, Prisma.sql`p.journal_name`, query.sources);
  addInCondition(conditions, Prisma.sql`LOWER(p.language)`, query.languages?.map((value) => value.toLowerCase()));

  if (query.citationBands?.length) {
    const bands = query.citationBands.map(citationBandCondition);
    conditions.push(Prisma.sql`(${Prisma.join(bands, " OR ")})`);
  }

  const topicConditions = buildTopicConditions(query, Prisma.sql`scope_pt`);
  if (topicConditions.length > 0) {
    conditions.push(Prisma.sql`
      EXISTS (
        SELECT 1 FROM paper_topics scope_pt
        WHERE scope_pt.paper_id = p.id AND ${Prisma.join(topicConditions, " AND ")}
      )
    `);
  }
  return Prisma.join(conditions, " AND ");
}

function buildTopicWhere(query: TrendScopeFilters, alias: Prisma.Sql): Prisma.Sql {
  const conditions = buildTopicConditions(query, alias);
  return conditions.length > 0 ? Prisma.join(conditions, " AND ") : Prisma.sql`TRUE`;
}

function buildTopicConditions(query: TrendScopeFilters, alias: Prisma.Sql): Prisma.Sql[] {
  const conditions: Prisma.Sql[] = [];
  addInCondition(conditions, Prisma.sql`${alias}.domain_name`, query.domains);
  addInCondition(conditions, Prisma.sql`${alias}.field_name`, query.fields);
  addInCondition(conditions, Prisma.sql`${alias}.subfield_name`, query.subfields);
  addInCondition(conditions, Prisma.sql`${alias}.topic_name`, query.topics);
  addInCondition(conditions, Prisma.sql`${alias}.domain_id`, expandOpenAlexIds(query.domainIds));
  addInCondition(conditions, Prisma.sql`${alias}.field_id`, expandOpenAlexIds(query.fieldIds));
  addInCondition(conditions, Prisma.sql`${alias}.subfield_id`, expandOpenAlexIds(query.subfieldIds));
  addInCondition(conditions, Prisma.sql`${alias}.openalex_topic_id`, expandOpenAlexIds(query.topicIds));
  return conditions;
}

function addInCondition(conditions: Prisma.Sql[], column: Prisma.Sql, values?: string[]): void {
  const normalized = [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))];
  if (normalized.length > 0) conditions.push(Prisma.sql`${column} IN (${Prisma.join(normalized)})`);
}

function citationBandCondition(band: string): Prisma.Sql {
  if (band === "0-9") return Prisma.sql`p.citation_count BETWEEN 0 AND 9`;
  if (band === "10-49") return Prisma.sql`p.citation_count BETWEEN 10 AND 49`;
  if (band === "50-99") return Prisma.sql`p.citation_count BETWEEN 50 AND 99`;
  if (band === "100-499") return Prisma.sql`p.citation_count BETWEEN 100 AND 499`;
  if (band === "500-999") return Prisma.sql`p.citation_count BETWEEN 500 AND 999`;
  return Prisma.sql`p.citation_count >= 1000`;
}

async function scalarFacet(
  where: Prisma.Sql,
  field: "paperKind" | "openAccessStatus" | "provider" | "source" | "language",
  limit: number,
): Promise<TrendFacetBucket[]> {
  const column = field === "paperKind"
    ? Prisma.sql`p.paper_kind`
    : field === "openAccessStatus"
      ? Prisma.sql`p.open_access_status`
      : field === "provider"
        ? Prisma.sql`p.primary_provider`
        : field === "source"
          ? Prisma.sql`p.journal_name`
          : Prisma.sql`p.language`;
  const rows = await getPrisma().$queryRaw<CountRow[]>(Prisma.sql`
    SELECT COALESCE(NULLIF(${column}, ''), 'unknown') AS id,
           COALESCE(NULLIF(${column}, ''), 'unknown') AS name,
           COUNT(*)::int AS count
    FROM papers p
    WHERE ${where}
    GROUP BY COALESCE(NULLIF(${column}, ''), 'unknown')
    ORDER BY count DESC, name ASC
    LIMIT ${limit}
  `);
  return rows.map(toFacetBucket);
}

async function taxonomyFacet(
  where: Prisma.Sql,
  topicWhere: Prisma.Sql,
  field: "domain" | "field" | "subfield" | "topic",
  limit: number,
): Promise<TrendFacetBucket[]> {
  const idColumn = field === "domain"
    ? Prisma.sql`pt.domain_id`
    : field === "field"
      ? Prisma.sql`pt.field_id`
      : field === "subfield"
        ? Prisma.sql`pt.subfield_id`
        : Prisma.sql`pt.openalex_topic_id`;
  const nameColumn = field === "domain"
    ? Prisma.sql`pt.domain_name`
    : field === "field"
      ? Prisma.sql`pt.field_name`
      : field === "subfield"
        ? Prisma.sql`pt.subfield_name`
        : Prisma.sql`pt.topic_name`;
  const rows = await getPrisma().$queryRaw<CountRow[]>(Prisma.sql`
    SELECT ${idColumn} AS id, ${nameColumn} AS name, COUNT(DISTINCT p.id)::int AS count
    FROM papers p
    JOIN paper_topics pt ON pt.paper_id = p.id
    WHERE ${where} AND ${topicWhere} AND NULLIF(${nameColumn}, '') IS NOT NULL
    GROUP BY ${idColumn}, ${nameColumn}
    ORDER BY count DESC, name ASC
    LIMIT ${limit}
  `);
  return rows.map(toFacetBucket);
}

async function citationBandFacets(where: Prisma.Sql): Promise<TrendFacetBucket[]> {
  const rows = await getPrisma().$queryRaw<CountRow[]>(Prisma.sql`
    SELECT band AS id, band AS name, COUNT(*)::int AS count
    FROM (
      SELECT CASE
        WHEN p.citation_count >= 1000 THEN '1000+'
        WHEN p.citation_count >= 500 THEN '500-999'
        WHEN p.citation_count >= 100 THEN '100-499'
        WHEN p.citation_count >= 50 THEN '50-99'
        WHEN p.citation_count >= 10 THEN '10-49'
        ELSE '0-9'
      END AS band
      FROM papers p WHERE ${where}
    ) scoped
    GROUP BY band
  `);
  const counts = new Map(rows.map((row) => [row.id, Number(row.count)]));
  return ["0-9", "10-49", "50-99", "100-499", "500-999", "1000+"]
    .filter((band) => (counts.get(band) ?? 0) > 0)
    .map((band) => ({ id: band, name: band, count: counts.get(band) ?? 0 }));
}

async function taxonomyCoverage(where: Prisma.Sql): Promise<TrendTaxonomyCoverage> {
  const [row] = await getPrisma().$queryRaw<Array<{
    totalPapers: number;
    papersWithAnyTopic: number;
    papersWithPrimaryTopic: number;
    papersWithFullHierarchy: number;
  }>>(Prisma.sql`
    SELECT
      COUNT(*)::int AS "totalPapers",
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM paper_topics any_pt WHERE any_pt.paper_id = p.id
      ))::int AS "papersWithAnyTopic",
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM paper_topics primary_pt
        WHERE primary_pt.paper_id = p.id AND primary_pt.is_primary = TRUE
      ))::int AS "papersWithPrimaryTopic",
      COUNT(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM paper_topics full_pt
        WHERE full_pt.paper_id = p.id AND full_pt.is_primary = TRUE
          AND NULLIF(full_pt.openalex_topic_id, '') IS NOT NULL
          AND NULLIF(full_pt.domain_id, '') IS NOT NULL
          AND NULLIF(full_pt.domain_name, '') IS NOT NULL
          AND NULLIF(full_pt.field_id, '') IS NOT NULL
          AND NULLIF(full_pt.field_name, '') IS NOT NULL
          AND NULLIF(full_pt.subfield_id, '') IS NOT NULL
          AND NULLIF(full_pt.subfield_name, '') IS NOT NULL
      ))::int AS "papersWithFullHierarchy"
    FROM papers p
    WHERE ${where}
  `);
  const totalPapers = Number(row?.totalPapers ?? 0);
  const papersWithAnyTopic = Number(row?.papersWithAnyTopic ?? 0);
  const papersWithPrimaryTopic = Number(row?.papersWithPrimaryTopic ?? 0);
  const papersWithFullHierarchy = Number(row?.papersWithFullHierarchy ?? 0);
  return {
    totalPapers,
    papersWithAnyTopic,
    papersWithPrimaryTopic,
    papersWithFullHierarchy,
    anyTopicCoveragePct: percent(papersWithAnyTopic, totalPapers),
    primaryTopicCoveragePct: percent(papersWithPrimaryTopic, totalPapers),
    fullHierarchyCoveragePct: percent(papersWithFullHierarchy, totalPapers),
  };
}

/**
 * Topics of the local corpus with their share trend. N_t is the filtered
 * corpus of each year (what has been synced, not the field), so the verdict
 * is always insufficient (LOCAL_CORPUS); the numbers are still filled and
 * BH-adjusted across the tested topics.
 */
function buildTopics(
  rows: TopicYearRow[],
  yearlyRows: YearRow[],
  yearFrom: number,
  yearTo: number,
  lastCompleteYear: number,
  minPapers: number,
  sortBy: TrendsOverviewQuery["sortBy"],
): TrendingTopic[] {
  const groups = new Map<string, { taxonomy?: TrendTopicTaxonomy; years: Map<number, number> }>();
  for (const row of rows) {
    const group = groups.get(row.topic) ?? { taxonomy: compactTaxonomy(row), years: new Map<number, number>() };
    group.years.set(row.year, (group.years.get(row.year) ?? 0) + Number(row.count));
    groups.set(row.topic, group);
  }
  const totals = new Map(yearlyRows.map((row) => [Number(row.year), Number(row.count)]));
  const built = [];
  for (const [topic, group] of groups) {
    const yearlyBreakdown = fillMissingYears(
      [...group.years].map(([year, count]) => ({ year, count })),
      yearFrom,
      yearTo,
    );
    const totalPapers = yearlyBreakdown.reduce((sum, row) => sum + row.count, 0);
    if (totalPapers < minPapers) continue;
    const shareSeries = truncateToCompleteYears(yearlyBreakdown, lastCompleteYear)
      .filter((row) => (totals.get(row.year) ?? 0) > 0)
      .map((row) => ({ year: row.year, count: row.count, sharePct: (row.count / Math.max(totals.get(row.year) ?? 0, row.count)) * 100 }));
    built.push({
      topic: {
        topic,
        ...(group.taxonomy ? { taxonomy: group.taxonomy } : {}),
        totalPapers,
        yearlyBreakdown,
      },
      stats: shareTrendStatistics(shareSeries),
    });
  }
  const qValues = benjaminiHochberg(built.map((row) => row.stats.mannKendall?.pValue ?? null));
  const topics: TrendingTopic[] = built.map((row, index) => ({
    ...row.topic,
    classification: classifyTrend({ ...row.stats, source: "local", qValue: qValues[index] ?? null }),
  }));
  topics.sort(topicComparator(sortBy));
  return topics;
}

/**
 * Keywords whose share of the scope's papers rose between the earlier and the
 * later half of the complete years: the same 2×2 log odds ratio test with BH
 * correction as the OpenAlex overview (trend.keywords.ts), on local counts.
 */
/**
 * The corpus has one keyword row per keyword and year in the hundreds of thousands; loading them all ran the backend
 * out of memory. PostgreSQL groups the keywords by their two period counts instead (all the test needs) and names at
 * most RISING_KEYWORDS_LIMIT of each group, which is as many as the answer can hold.
 */
async function loadRisingKeywords(
  baseWhere: Prisma.Sql,
  yearlyTotalPapers: YearlyCount[],
  yearFrom: number,
  yearTo: number,
  lastCompleteYear: number,
): Promise<RisingKeyword[]> {
  const halves = splitPeriods(yearlyTotalPapers.filter((row) => row.year <= lastCompleteYear && row.count > 0).map((row) => row.year));
  if (!halves) return [];
  const { periodA, periodB } = halves;
  const totals = new Map(yearlyTotalPapers.map((row) => [row.year, row.count]));
  const sumTotals = (years: number[]) => years.reduce((total, year) => total + (totals.get(year) ?? 0), 0);

  const prisma = getPrisma();
  const groups = await prisma.$queryRaw<KeywordCountGroup[]>(Prisma.sql`
    SELECT "papersA", "papersB", COUNT(*)::int AS size,
           (ARRAY_AGG(keyword ORDER BY keyword))[1:${Prisma.raw(String(RISING_KEYWORDS_LIMIT))}] AS terms
    FROM (
      SELECT pk.keyword_name AS keyword,
             (COUNT(DISTINCT p.id) FILTER (WHERE p.publication_year IN (${Prisma.join(periodA)})))::int AS "papersA",
             (COUNT(DISTINCT p.id) FILTER (WHERE p.publication_year IN (${Prisma.join(periodB)})))::int AS "papersB"
      FROM papers p
      JOIN paper_keywords pk ON pk.paper_id = p.id
      WHERE ${baseWhere}
      GROUP BY pk.keyword_name
    ) counted
    GROUP BY "papersA", "papersB"
  `);
  const rising = risingShifts(groupedKeywordShifts(groups, sumTotals(periodA), sumTotals(periodB)), RISING_KEYWORDS_LIMIT);
  if (rising.length === 0) return [];

  const yearRows = await prisma.$queryRaw<KeywordYearRow[]>(Prisma.sql`
    SELECT pk.keyword_name AS keyword, p.publication_year AS year,
           COUNT(DISTINCT p.id)::int AS count
    FROM papers p
    JOIN paper_keywords pk ON pk.paper_id = p.id
    WHERE ${baseWhere} AND pk.keyword_name IN (${Prisma.join(rising.map((shift) => shift.term))})
    GROUP BY pk.keyword_name, p.publication_year
  `);
  const periods = {
    periodA: { yearFrom: periodA[0]!, yearTo: periodA.at(-1)! },
    periodB: { yearFrom: periodB[0]!, yearTo: periodB.at(-1)! },
  };
  return rising.map((shift) => {
    const counts = yearRows.filter((row) => row.keyword === shift.term).map((row) => ({ year: row.year, count: Number(row.count) }));
    const yearlyBreakdown = fillMissingYears(counts, yearFrom, yearTo);
    return { keyword: shift.term, totalPapers: yearlyBreakdown.reduce((total, row) => total + row.count, 0), yearlyBreakdown, shift: { ...shift, ...periods } };
  });
}

function toFacetBucket(row: CountRow): TrendFacetBucket {
  const name = row.name || row.id || "unknown";
  return {
    id: name,
    name,
    count: Number(row.count),
    ...(row.id && row.id !== name ? { openalexId: row.id } : {}),
  };
}

function compactTaxonomy(row: TrendTopicTaxonomy): TrendTopicTaxonomy | undefined {
  const taxonomy: TrendTopicTaxonomy = {};
  for (const key of [
    "openalexTopicId",
    "domainId",
    "domainName",
    "fieldId",
    "fieldName",
    "subfieldId",
    "subfieldName",
  ] as const) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) taxonomy[key] = value;
  }
  return Object.keys(taxonomy).length > 0 ? taxonomy : undefined;
}

function expandOpenAlexIds(values?: string[]): string[] {
  const expanded = new Set<string>();
  for (const value of values ?? []) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    expanded.add(trimmed);
    const last = trimmed.split("/").filter(Boolean).at(-1);
    if (last) {
      expanded.add(last);
      expanded.add(last.toUpperCase());
    }
  }
  return [...expanded];
}

function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}
