import type { TagDetail, TagSuggestion, TagSuggestionKind, TagSuggestionList, TagSuggestionStatus } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { Prisma } from "../../generated/prisma/client.js";
import { cache } from "../../infrastructure/cache.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { taggingQueue } from "../../infrastructure/queue.js";
import { slugifyTag } from "../taxonomy/taxonomy.normalize.js";
import type { AcceptTagSuggestionInput, ListTagSuggestionsQuery, MergeTagSuggestionInput } from "./dto/tag.schema.js";
import { tagService } from "./tag.service.js";

export const SUGGEST_TAGS_JOB = "suggest-tags";

/** A candidate covering more than this share of all in-scope papers is too broad to be a useful filter. */
export const MAX_SCOPE_SHARE = 0.5;
/** A candidate needs at least this share of its papers outside every specific active tag (see narrowTagsCte). */
export const MIN_UNCOVERED_SHARE = 0.2;
/** Growth is clamped into this range for the score, so one tiny prior window cannot dominate the ranking. */
const GROWTH_FLOOR = -0.5;
const GROWTH_CAP = 2;
const GENERATED_AT_KEY = "tag-suggestions:generated-at";
const GENERATED_AT_TTL_SECONDS = 90 * 24 * 3600;
const LIST_LIMIT = 200;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

type SuggestionRow = Awaited<ReturnType<ReturnType<typeof getPrisma>["tagSuggestion"]["findFirstOrThrow"]>>;

/** One target's numbers from the stats query. */
export interface CandidateStats {
  kind: TagSuggestionKind;
  targetId: string;
  name: string;
  paperCount: number;
  uncoveredCount: number;
  recentCount: number;
  priorCount: number;
}

export interface RankedCandidate extends CandidateStats {
  targetKey: string;
  growthRate: number;
  score: number;
}

export interface SuggestOptions {
  minPapers: number;
  max: number;
  /** Active papers in scope; candidates above MAX_SCOPE_SHARE of it are dropped. */
  scopeTotal: number;
  /** Targets an active tag already includes ("topic:<id>", "keyword:<id>"; subfields use "topic:"). */
  ruledTargets: ReadonlySet<string>;
  /** Targets an admin already accepted or dismissed. */
  decidedKeys: ReadonlySet<string>;
  /** Every existing tag slug (active or archived): accepting would clash. */
  takenSlugs: ReadonlySet<string>;
}

export function targetKey(kind: TagSuggestionKind, targetId: string): string {
  return `${kind}:${targetId}`;
}

export function growthRate(recent: number, prior: number): number {
  return (recent - prior) / Math.max(prior, 1);
}

/** Uncovered papers weighted by growth: rank by size first, and let a rising topic overtake a flat one. */
export function scoreCandidate(uncovered: number, growth: number): number {
  return uncovered * (1 + Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, growth)));
}

/**
 * Pure ranking step: drop candidates that are too small, too broad, already ruled, already decided, mostly tagged,
 * or would clash with an existing tag name; keep the best per name; return the top `max` by score.
 */
export function rankCandidates(stats: readonly CandidateStats[], options: SuggestOptions): RankedCandidate[] {
  const ranked: RankedCandidate[] = [];
  for (const s of stats) {
    const key = targetKey(s.kind, s.targetId);
    const ruleKey = s.kind === "keyword" ? key : `topic:${s.targetId}`;
    if (s.paperCount < options.minPapers) continue;
    if (options.scopeTotal > 0 && s.paperCount > options.scopeTotal * MAX_SCOPE_SHARE) continue;
    if (options.ruledTargets.has(ruleKey) || options.decidedKeys.has(key)) continue;
    if (s.uncoveredCount < s.paperCount * MIN_UNCOVERED_SHARE) continue;
    const slug = slugifyTag(s.name);
    if (!slug || options.takenSlugs.has(slug)) continue;
    const growth = growthRate(s.recentCount, s.priorCount);
    ranked.push({ ...s, targetKey: key, growthRate: growth, score: scoreCandidate(s.uncoveredCount, growth) });
  }
  ranked.sort((a, b) => b.score - a.score || b.paperCount - a.paperCount || a.targetKey.localeCompare(b.targetKey));

  // A keyword and a node often share a name ("Federated learning"); keep the higher-ranked one.
  const seen = new Set<string>();
  const picked: RankedCandidate[] = [];
  for (const candidate of ranked) {
    const slug = slugifyTag(candidate.name);
    if (seen.has(slug)) continue;
    seen.add(slug);
    picked.push(candidate);
    if (picked.length >= options.max) break;
  }
  return picked;
}

/** Active papers with at least one topic in the configured OpenAlex fields. */
function scopeCte(fieldIds: readonly string[]) {
  return Prisma.sql`
    scope AS (
      SELECT p.id, p.publication_year AS year
      FROM papers p
      WHERE p.data_status = 'active'
        AND EXISTS (SELECT 1 FROM paper_topics spt WHERE spt.paper_id = p.id AND spt.field_id = ANY(${[...fieldIds]}::text[]))
    )`;
}

/**
 * Active tags specific enough to count as covering a paper: those holding at most MAX_SCOPE_SHARE of the scope.
 * A field-wide tag ("Computer Science") holds every in-scope paper and would otherwise hide every gap. Needs scope.
 */
const narrowTagsCte = Prisma.sql`
    tag_scope AS (
      SELECT ptg.tag_id, COUNT(*) AS n
      FROM paper_tags ptg
      JOIN tags t ON t.id = ptg.tag_id AND t.status = 'active'
      JOIN scope s ON s.id = ptg.paper_id
      WHERE ptg.source <> 'blocked'
      GROUP BY ptg.tag_id
    ),
    narrow_tags AS (
      SELECT tag_id FROM tag_scope WHERE n <= (SELECT COUNT(*) FROM scope) * ${MAX_SCOPE_SHARE}::float8
    )`;

async function loadCandidateStats(fieldIds: readonly string[], minPapers: number, year: number): Promise<CandidateStats[]> {
  const rows = await getPrisma().$queryRaw<Array<{
    kind: TagSuggestionKind; target_id: string; name: string;
    paper_count: number; uncovered: number; recent: number; prior: number;
  }>>(Prisma.sql`
    WITH ${scopeCte(fieldIds)}, ${narrowTagsCte},
    covered AS (
      SELECT DISTINCT ptg.paper_id
      FROM paper_tags ptg JOIN narrow_tags nt ON nt.tag_id = ptg.tag_id
      WHERE ptg.source <> 'blocked'
    ),
    members AS (
      SELECT 'topic'::text AS kind, pt.topic_id AS target_id, pt.paper_id
      FROM paper_topics pt
      JOIN scope s ON s.id = pt.paper_id
      JOIN research_topics rt ON rt.id = pt.topic_id AND rt.level = 'topic' AND rt.status = 'active'
      WHERE pt.field_id = ANY(${[...fieldIds]}::text[])
      UNION
      SELECT 'subfield'::text, rt.id, pt.paper_id
      FROM paper_topics pt
      JOIN scope s ON s.id = pt.paper_id
      JOIN research_topics rt ON rt.level = 'subfield' AND rt.openalex_id = pt.subfield_id AND rt.status = 'active'
      WHERE pt.field_id = ANY(${[...fieldIds]}::text[])
      UNION
      SELECT 'keyword'::text, pk.keyword_id, pk.paper_id
      FROM paper_keywords pk
      JOIN scope s ON s.id = pk.paper_id
      JOIN keywords k ON k.id = pk.keyword_id AND k.status = 'active'
    ),
    stats AS (
      SELECT m.kind, m.target_id,
        COUNT(*)::int AS paper_count,
        COUNT(*) FILTER (WHERE c.paper_id IS NULL)::int AS uncovered,
        COUNT(*) FILTER (WHERE s.year BETWEEN ${year - 1} AND ${year})::int AS recent,
        COUNT(*) FILTER (WHERE s.year BETWEEN ${year - 3} AND ${year - 2})::int AS prior
      FROM members m
      JOIN scope s ON s.id = m.paper_id
      LEFT JOIN covered c ON c.paper_id = m.paper_id
      GROUP BY m.kind, m.target_id
      HAVING COUNT(*) >= ${minPapers}
    )
    SELECT st.kind, st.target_id::text AS target_id, COALESCE(rt.topic_name, k.keyword_name) AS name,
      st.paper_count, st.uncovered, st.recent, st.prior
    FROM stats st
    LEFT JOIN research_topics rt ON st.kind <> 'keyword' AND rt.id = st.target_id
    LEFT JOIN keywords k ON st.kind = 'keyword' AND k.id = st.target_id`);
  return rows.filter((r) => r.name).map((r) => ({
    kind: r.kind,
    targetId: r.target_id,
    name: r.name,
    paperCount: Number(r.paper_count),
    uncoveredCount: Number(r.uncovered),
    recentCount: Number(r.recent),
    priorCount: Number(r.prior),
  }));
}

/** For each picked candidate: the specific active tag holding most of its in-scope papers. */
async function loadOverlaps(fieldIds: readonly string[], picked: readonly RankedCandidate[]) {
  const ids = (kind: TagSuggestionKind) => picked.filter((c) => c.kind === kind).map((c) => c.targetId);
  if (!picked.length) return new Map<string, { tagId: string; papers: number }>();
  const rows = await getPrisma().$queryRaw<Array<{ key: string; tag_id: string; papers: number }>>(Prisma.sql`
    WITH ${scopeCte(fieldIds)}, ${narrowTagsCte},
    members AS (
      SELECT 'topic:' || pt.topic_id::text AS key, pt.paper_id
      FROM paper_topics pt JOIN scope s ON s.id = pt.paper_id
      WHERE pt.topic_id = ANY(${ids("topic")}::uuid[])
      UNION
      SELECT 'subfield:' || rt.id::text, pt.paper_id
      FROM paper_topics pt
      JOIN scope s ON s.id = pt.paper_id
      JOIN research_topics rt ON rt.level = 'subfield' AND rt.openalex_id = pt.subfield_id
      WHERE rt.id = ANY(${ids("subfield")}::uuid[]) AND pt.field_id = ANY(${[...fieldIds]}::text[])
      UNION
      SELECT 'keyword:' || pk.keyword_id::text, pk.paper_id
      FROM paper_keywords pk JOIN scope s ON s.id = pk.paper_id
      WHERE pk.keyword_id = ANY(${ids("keyword")}::uuid[])
    ),
    hits AS (
      SELECT m.key, ptg.tag_id, COUNT(*)::int AS papers
      FROM members m
      JOIN paper_tags ptg ON ptg.paper_id = m.paper_id AND ptg.source <> 'blocked'
      JOIN narrow_tags nt ON nt.tag_id = ptg.tag_id
      GROUP BY m.key, ptg.tag_id
    )
    SELECT DISTINCT ON (key) key, tag_id::text AS tag_id, papers
    FROM hits
    ORDER BY key, papers DESC, tag_id`);
  return new Map(rows.map((r) => [r.key, { tagId: r.tag_id, papers: Number(r.papers) }]));
}

function toSuggestion(row: SuggestionRow, overlapNames: ReadonlyMap<string, string>): TagSuggestion {
  const overlapName = row.overlapTagId ? overlapNames.get(row.overlapTagId) : undefined;
  return {
    id: row.id,
    kind: row.kind as TagSuggestionKind,
    targetId: (row.researchTopicId ?? row.keywordId) as string,
    name: row.name,
    status: row.status as TagSuggestionStatus,
    paperCount: row.paperCount,
    uncoveredCount: row.uncoveredCount,
    recentCount: row.recentCount,
    priorCount: row.priorCount,
    growthRate: row.growthRate,
    score: row.score,
    overlapTag: row.overlapTagId && overlapName ? { id: row.overlapTagId, name: overlapName } : null,
    overlapShare: row.overlapTagId && overlapName ? row.overlapShare : null,
    createdTagId: row.createdTagId ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function ruleFor(row: SuggestionRow) {
  return row.kind === "keyword"
    ? { ruleKind: "keyword" as const, keywordId: row.keywordId as string, effect: "include" as const }
    : { ruleKind: "topic" as const, researchTopicId: row.researchTopicId as string, effect: "include" as const };
}

async function loadPending(id: string): Promise<SuggestionRow> {
  const row = await getPrisma().tagSuggestion.findUnique({ where: { id } });
  if (!row) throw AppError.notFound("Suggestion not found");
  if (row.status !== "pending") throw AppError.conflict(`This suggestion was already ${row.status}`, { status: row.status });
  return row;
}

async function decide(id: string, actorId: string | undefined, status: TagSuggestionStatus, createdTagId: string | null) {
  return getPrisma().tagSuggestion.update({
    where: { id },
    data: {
      status,
      createdTagId,
      decidedById: actorId && UUID_RE.test(actorId) ? actorId : null,
      decidedAt: status === "pending" ? null : new Date(),
    },
  });
}

async function describe(row: SuggestionRow): Promise<TagSuggestion> {
  const tag = row.overlapTagId
    ? await getPrisma().tag.findUnique({ where: { id: row.overlapTagId }, select: { id: true, name: true } })
    : null;
  return toSuggestion(row, new Map(tag ? [[tag.id, tag.name]] : []));
}

export const tagSuggestionService = {
  /**
   * Rebuild the pending queue: rank every in-scope topic, subfield and keyword, keep the top TAG_SUGGEST_MAX as
   * pending, and drop pending rows that no longer qualify. Accepted and dismissed rows are never touched.
   */
  async generate(now = new Date()): Promise<{ candidates: number; pending: number }> {
    const prisma = getPrisma();
    const fieldIds = env.TAG_SUGGEST_FIELD_IDS;
    const minPapers = env.TAG_SUGGEST_MIN_PAPERS;
    const year = now.getUTCFullYear();

    const [stats, scopeRows, rules, decided, tags] = await Promise.all([
      loadCandidateStats(fieldIds, minPapers, year),
      prisma.$queryRaw<Array<{ n: number }>>(Prisma.sql`WITH ${scopeCte(fieldIds)} SELECT COUNT(*)::int AS n FROM scope`),
      prisma.tagRule.findMany({ where: { effect: "include" }, select: { tagId: true, researchTopicId: true, keywordId: true } }),
      prisma.tagSuggestion.findMany({ where: { status: { not: "pending" } }, select: { targetKey: true } }),
      prisma.tag.findMany({ select: { id: true, slug: true, status: true } }),
    ]);
    const activeTags = new Set(tags.filter((t) => t.status === "active").map((t) => t.id));
    const ruledTargets = new Set(rules.filter((r) => activeTags.has(r.tagId)).map((r) =>
      (r.researchTopicId ? `topic:${r.researchTopicId}` : `keyword:${r.keywordId}`)));

    const picked = rankCandidates(stats, {
      minPapers,
      max: env.TAG_SUGGEST_MAX,
      scopeTotal: Number(scopeRows[0]?.n ?? 0),
      ruledTargets,
      decidedKeys: new Set(decided.map((d) => d.targetKey)),
      takenSlugs: new Set(tags.map((t) => t.slug)),
    });
    const overlaps = await loadOverlaps(fieldIds, picked);

    await prisma.$transaction(async (tx) => {
      await tx.tagSuggestion.deleteMany({ where: { status: "pending", targetKey: { notIn: picked.map((c) => c.targetKey) } } });
      for (const c of picked) {
        const overlap = overlaps.get(c.targetKey);
        const values = {
          name: c.name.slice(0, 200),
          paperCount: c.paperCount,
          uncoveredCount: c.uncoveredCount,
          recentCount: c.recentCount,
          priorCount: c.priorCount,
          growthRate: c.growthRate,
          score: c.score,
          overlapTagId: overlap?.tagId ?? null,
          overlapShare: overlap ? overlap.papers / Math.max(c.paperCount, 1) : null,
        };
        await tx.tagSuggestion.upsert({
          where: { targetKey: c.targetKey },
          create: {
            targetKey: c.targetKey,
            kind: c.kind,
            researchTopicId: c.kind === "keyword" ? null : c.targetId,
            keywordId: c.kind === "keyword" ? c.targetId : null,
            ...values,
          },
          update: values,
        });
      }
    });
    await cache.set(GENERATED_AT_KEY, now.toISOString(), GENERATED_AT_TTL_SECONDS);
    return { candidates: stats.length, pending: picked.length };
  },

  async list(query: ListTagSuggestionsQuery): Promise<TagSuggestionList> {
    const prisma = getPrisma();
    const rows = await prisma.tagSuggestion.findMany({
      where: { status: query.status },
      orderBy: query.status === "pending" ? [{ score: "desc" }, { id: "asc" }] : [{ decidedAt: "desc" }, { id: "asc" }],
      take: LIST_LIMIT,
    });
    const overlapIds = [...new Set(rows.flatMap((r) => (r.overlapTagId ? [r.overlapTagId] : [])))];
    const tags = overlapIds.length
      ? await prisma.tag.findMany({ where: { id: { in: overlapIds } }, select: { id: true, name: true } })
      : [];
    const names = new Map(tags.map((t) => [t.id, t.name]));
    return {
      suggestions: rows.map((r) => toSuggestion(r, names)),
      generatedAt: await cache.get<string>(GENERATED_AT_KEY),
      settings: { fieldIds: env.TAG_SUGGEST_FIELD_IDS, minPapers: env.TAG_SUGGEST_MIN_PAPERS, max: env.TAG_SUGGEST_MAX },
    };
  },

  async enqueueGenerate(): Promise<{ jobId: string }> {
    try {
      const job = await taggingQueue.add(SUGGEST_TAGS_JOB, {});
      return { jobId: String(job.id) };
    } catch (error) {
      logger.error({ error }, "could not enqueue suggest-tags job");
      throw AppError.serviceUnavailable("Could not queue the suggestion job; try again shortly");
    }
  },

  /** Create a tag with one include rule on the suggested target. */
  async accept(actorId: string | undefined, id: string, input: AcceptTagSuggestionInput) {
    const row = await loadPending(id);
    const growth = Math.round(row.growthRate * 100);
    const tag = await tagService.create(actorId, {
      name: input.name ?? row.name,
      description: `Suggested from the ${row.kind} “${row.name}”: ${row.paperCount} papers`
        + (row.priorCount > 0 ? `, ${growth >= 0 ? "+" : ""}${growth}% over two years.` : "."),
      rules: [ruleFor(row)],
    });
    const updated = await decide(id, actorId, "accepted", tag.id);
    return { suggestion: await describe(updated), tag };
  },

  /** Add the suggested target as an include rule of an existing active tag. */
  async merge(actorId: string | undefined, id: string, input: MergeTagSuggestionInput): Promise<{ suggestion: TagSuggestion; tag: TagDetail }> {
    const row = await loadPending(id);
    const target = await tagService.get(input.tagId);
    if (target.status !== "active") throw AppError.badRequest("Merge into an active tag");
    const rules = [
      ...target.rules.map((r) => (r.ruleKind === "keyword"
        ? { ruleKind: "keyword" as const, keywordId: r.keywordId as string, effect: r.effect }
        : { ruleKind: "topic" as const, researchTopicId: r.researchTopicId as string, effect: r.effect })),
      ruleFor(row),
    ];
    const tag = await tagService.replaceRules(input.tagId, { rules });
    const updated = await decide(id, actorId, "accepted", tag.id);
    return { suggestion: await describe(updated), tag };
  },

  async dismiss(actorId: string | undefined, id: string): Promise<TagSuggestion> {
    await loadPending(id);
    return describe(await decide(id, actorId, "dismissed", null));
  },

  /** Put a dismissed suggestion back in the queue; the next run re-ranks it. */
  async restore(id: string): Promise<TagSuggestion> {
    const row = await getPrisma().tagSuggestion.findUnique({ where: { id } });
    if (!row) throw AppError.notFound("Suggestion not found");
    if (row.status !== "dismissed") throw AppError.conflict("Only a dismissed suggestion can be restored");
    return describe(await decide(id, undefined, "pending", null));
  },
};
