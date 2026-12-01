/**
 * Recomputes dataQualityScore (metadata completeness, shown as "Quality" on search cards) and aiScore for papers
 * imported from OpenAlex. The PostgreSQL migration dropped this step from sync, so imported rows kept the default 0
 * and a null aiScore. New imports compute both in sync.service.ts; this script fixes the rows already stored.
 *
 * User uploads (primaryProvider != "openalex") are left alone: they use the upload rubric in paper-quality.ts.
 * Writes go through one UPDATE per batch, so updated_at is not touched. Safe to re-run. Dry run by default.
 *
 * Run: pnpm --filter backend papers:backfill-quality                (counts what would change)
 *      pnpm --filter backend papers:backfill-quality --apply        (writes)
 *      pnpm --filter backend papers:backfill-quality --apply --batch=1000
 */
import "../src/config/env.js";
import { disconnectRedis } from "../src/infrastructure/redis.js";
import { connectPostgres, disconnectPostgres, getPrisma } from "../src/infrastructure/database/prisma.js";
import { computeImportedPaperScores } from "../src/modules/papers/paper-data-quality.js";

function batchSize(): number {
  const arg = process.argv.find((value) => value.startsWith("--batch="));
  const parsed = arg ? Number(arg.slice("--batch=".length)) : 500;
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 5000 ? parsed : 500;
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const size = batchSize();
  await connectPostgres();
  const prisma = getPrisma();
  const now = new Date();
  let cursor: string | undefined;
  let scanned = 0, changed = 0;
  const buckets = new Map<number, number>();

  for (;;) {
    const papers = await prisma.paper.findMany({
      where: { primaryProvider: "openalex" },
      select: { id: true, title: true, abstractText: true, doi: true, journalName: true, publicationYear: true, openAccessUrl: true, citationCount: true, fwci: true, citationNormalizedPercentile: true, dataQualityScore: true, aiScore: true },
      orderBy: { id: "asc" },
      take: size,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!papers.length) break;
    cursor = papers[papers.length - 1]!.id;
    scanned += papers.length;

    const authorCounts = await prisma.paperAuthor.groupBy({ by: ["paperId"], where: { paperId: { in: papers.map((paper) => paper.id) } }, _count: { _all: true } });
    const authorsByPaper = new Map(authorCounts.map((row) => [row.paperId, row._count._all]));

    const ids: string[] = [], qualities: number[] = [], scores: string[] = [];
    for (const paper of papers) {
      const result = computeImportedPaperScores({ ...paper, authorCount: authorsByPaper.get(paper.id) ?? 0 }, now);
      const bucket = Math.round(result.dataQualityScore * 7);
      buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
      // aiScore carries computedAt, so only a different quality or a missing aiScore counts as a change.
      if (paper.aiScore !== null && Math.abs(paper.dataQualityScore - result.dataQualityScore) < 1e-9) continue;
      ids.push(paper.id); qualities.push(result.dataQualityScore); scores.push(JSON.stringify(result.aiScore));
    }
    changed += ids.length;
    if (apply && ids.length) {
      await prisma.$executeRaw`
        UPDATE papers AS p SET data_quality_score = v.quality, ai_score = v.score::jsonb
        FROM unnest(${ids}::uuid[], ${qualities}::float8[], ${scores}::text[]) AS v(id, quality, score)
        WHERE p.id = v.id`;
    }
    console.log(`${scanned} scanned, ${changed} ${apply ? "updated" : "to update"}`);
  }

  console.log("dataQualityScore distribution (fields present out of 7):");
  for (const [fields, count] of [...buckets.entries()].sort((a, b) => a[0] - b[0])) console.log(`  ${fields}/7 (${Math.round((fields / 7) * 100)}%): ${count}`);
  console.log(apply ? `done: ${changed} paper(s) updated` : "dry run; pass --apply to write");
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    await disconnectPostgres().catch(() => undefined);
    await disconnectRedis().catch(() => undefined);
  });
