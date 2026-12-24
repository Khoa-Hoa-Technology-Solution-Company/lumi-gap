/**
 * Data of the trend forecast: OpenAlex aggregates of the IT scope (yearly series, first-half counts as primary topic
 * and in any position) and a few representative papers of the local corpus for the AI write-up.
 * Every OpenAlex count is cached in Redis for 7 days. The backtest script reads that cache; a production run does not
 * (withOpenAlexRefresh in trend-forecast.service.ts), so each run costs about 1,400 requests.
 */
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import type { ForecastRepresentativePaper } from "./trend-forecast.prompt.js";
import type { ForecastPanel } from "./trend.forecast.js";
import { openAlexGroupBy } from "./trend.openalex-client.js";
import { DEFAULT_WORK_TYPES_CLAUSE, datesClause, withScope } from "./trend.openalex-scope.js";
import { chunk, countsByPeriod, runAll, scopeTotalsByPeriod, type AnalysisPeriod } from "./trend.openalex-topics.js";
import { itScopeTopics, itScopeWorkClauses, itScopeYearCounts, topicYearCounts } from "./trend.scope.js";

const OR_CHUNK = 10;

/** Jan 2–Jun 30 of a year: 1 January holds the works known only by their year, so it is left out. */
export function firstHalf(year: number): AnalysisPeriod {
  const from = `${year}-01-02`;
  const to = `${year}-06-30`;
  return { key: `${year}-H1`, from, to, complete: true, clause: datesClause(from, to) };
}

/**
 * Works of each half that carry the topic in any of their (up to three) topics, any field. A group_by page of
 * `topics.id` also lists the co-topics of the matched works, so only the ids of the chunk the request filtered on
 * are read; adding pages across chunks would count a work once per chunk it touches.
 */
async function anyTopicCounts(ids: string[], periods: AnalysisPeriod[]): Promise<Map<string, number[]>> {
  const groups = chunk(ids, OR_CHUNK);
  const tasks = periods.flatMap((period, periodIndex) => groups.map((group) => ({ periodIndex, group, filter: withScope(DEFAULT_WORK_TYPES_CLAUSE, `topics.id:${group.join("|")}`, period.clause) })));
  const pages = await runAll(tasks.map((task) => () => openAlexGroupBy(task.filter, "topics.id")));
  const counts = new Map<string, number[]>();
  pages.forEach((page, index) => {
    const { periodIndex, group } = tasks[index]!;
    const wanted = new Set(group);
    for (const row of page.groups) {
      const key = row.key.toUpperCase();
      if (!wanted.has(key)) continue;
      const values = counts.get(key) ?? new Array<number>(periods.length).fill(0);
      values[periodIndex] = row.count;
      counts.set(key, values);
    }
  });
  return counts;
}

export interface ForecastPanelLoad {
  panel: ForecastPanel;
  /** Subfield name of each topic id, for the write-up and the stored rows. */
  subfieldNames: Map<string, string>;
  /** Topic-halves whose any-position count was below the primary count (missing from a group_by page); attention 0. */
  missingAttention: number;
}

/** OpenAlex requests a load costs when nothing is cached (printed by the script before it fetches). */
export async function estimateForecastRequests(halfYears: number[], attention: boolean): Promise<number> {
  const topics = await itScopeTopics();
  const chunks = Math.ceil(topics.length / OR_CHUNK);
  return topics.length + 1 + itScopeWorkClauses().length * (1 + halfYears.length) + halfYears.length * chunks * (attention ? 2 : 1);
}

/** Builds the panel for the given half years (the year before the first decision year up to the decision year). */
export async function loadForecastPanel(halfYears: number[], attention: boolean): Promise<ForecastPanelLoad> {
  const topics = await itScopeTopics();
  const ids = topics.map((topic) => topic.id);
  const periods = halfYears.map(firstHalf);
  const primaryChunks = chunk(ids, OR_CHUNK).map((group) => `primary_topic.id:${group.join("|")}`);
  const [scopeYear, yearSeries, h1ScopeRows, h1Primary, h1Any] = await Promise.all([
    itScopeYearCounts(),
    topicYearCounts(ids),
    scopeTotalsByPeriod(DEFAULT_WORK_TYPES_CLAUSE, periods),
    countsByPeriod(DEFAULT_WORK_TYPES_CLAUSE, periods, "primary_topic.id", primaryChunks),
    attention ? anyTopicCounts(ids, periods) : Promise.resolve(null),
  ]);

  const h1Counts = new Map<number, Map<string, number>>();
  const h1Scope = new Map<number, number>();
  const h1Secondary = attention ? new Map<number, Map<string, number>>() : undefined;
  let missingAttention = 0;
  halfYears.forEach((year, index) => {
    h1Scope.set(year, h1ScopeRows[index] ?? 0);
    const primary = new Map(ids.map((id) => [id, h1Primary.get(id)?.[index] ?? 0]));
    h1Counts.set(year, primary);
    if (h1Secondary && h1Any) {
      h1Secondary.set(
        year,
        new Map(
          ids.map((id) => {
            const any = h1Any.get(id)?.[index] ?? 0;
            const own = primary.get(id) ?? 0;
            if (any < own) missingAttention++;
            return [id, Math.max(0, any - own)];
          }),
        ),
      );
    }
  });

  const subfieldNames = new Map<string, string>();
  for (const topic of topics) if (topic.taxonomy.subfieldName) subfieldNames.set(topic.id, topic.taxonomy.subfieldName);

  return {
    panel: {
      topics: topics.map((topic) => ({ id: topic.id, name: topic.name, ...(topic.taxonomy.subfieldId ? { subfieldId: topic.taxonomy.subfieldId } : {}) })),
      yearCounts: yearSeries,
      scopeYear,
      h1Counts,
      h1Scope,
      ...(h1Secondary ? { h1Secondary } : {}),
    },
    subfieldNames,
    missingAttention,
  };
}

/** Recent (last 2 years), most-cited papers of the local corpus whose primary topic it is; empty when there are none. */
export async function representativePapers(topicId: string, year: number, limit = 5): Promise<ForecastRepresentativePaper[]> {
  const prisma = getPrisma();
  const links = await prisma.paperTopic.findMany({ where: { openalexTopicId: { equals: topicId, mode: "insensitive" }, isPrimary: true }, select: { paperId: true }, take: 5000 });
  if (links.length === 0) return [];
  const papers = await prisma.paper.findMany({
    where: { id: { in: links.map((link) => link.paperId) }, dataStatus: "active", publicationYear: { gte: year - 2 } },
    select: { id: true, legacyMongoId: true, title: true, abstractText: true, publicationYear: true, citationCount: true },
    orderBy: { citationCount: "desc" },
    take: limit,
  });
  return papers.map((paper) => ({ id: publicDatabaseId(paper), title: paper.title, abstractText: paper.abstractText, publicationYear: paper.publicationYear, citationCount: paper.citationCount }));
}
