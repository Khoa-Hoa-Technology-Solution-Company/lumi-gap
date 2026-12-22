/** Lookups of local papers shared by the research brief services. */
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { distinctWorks } from "./research-brief.mapping.js";
import { MAX_SEED_PAPERS } from "./research-brief-seeds.rules.js";

/** Local papers of a list of public ids (uuid or legacy), in the order given; unknown ids are dropped. */
export async function papersByPublicIds(ids: readonly string[]): Promise<Array<{ id: string; legacyMongoId: string | null }>> {
  const parsed = ids.map((id) => ({ raw: id, parsed: parseDatabaseId(id) }));
  const uuids = parsed.flatMap((item) => (item.parsed?.kind === "uuid" ? [item.parsed.value] : []));
  const legacy = parsed.flatMap((item) => (item.parsed?.kind === "legacyMongoId" ? [item.parsed.value] : []));
  if (!uuids.length && !legacy.length) return [];
  const rows = await getPrisma().paper.findMany({
    where: { OR: [...(uuids.length ? [{ id: { in: uuids } }] : []), ...(legacy.length ? [{ legacyMongoId: { in: legacy } }] : [])] },
    select: { id: true, legacyMongoId: true },
  });
  const byKey = new Map<string, { id: string; legacyMongoId: string | null }>();
  for (const row of rows) { byKey.set(row.id, row); if (row.legacyMongoId) byKey.set(row.legacyMongoId, row); }
  const seen = new Set<string>();
  const out: Array<{ id: string; legacyMongoId: string | null }> = [];
  for (const item of parsed) {
    const row = item.parsed ? byKey.get(item.parsed.value) : undefined;
    if (row && !seen.has(row.id)) { seen.add(row.id); out.push(row); }
  }
  return out;
}

/** Up to 5 recent, most-cited local papers whose primary topic it is (same query as the forecast explanation), as local uuids. */
export async function primaryTopicSeedPaperIds(topicId: string, decisionYear: number): Promise<string[]> {
  const prisma = getPrisma();
  const links = await prisma.paperTopic.findMany({ where: { openalexTopicId: { equals: topicId, mode: "insensitive" }, isPrimary: true }, select: { paperId: true }, take: 5000 });
  if (links.length === 0) return [];
  const papers = await prisma.paper.findMany({
    where: { id: { in: links.map((link) => link.paperId) }, dataStatus: "active", publicationYear: { gte: decisionYear - 2 } },
    select: { id: true, title: true, doi: true },
    orderBy: { citationCount: "desc" },
    take: MAX_SEED_PAPERS * 4,
  });
  return distinctWorks(papers).slice(0, MAX_SEED_PAPERS).map((paper) => paper.id);
}
