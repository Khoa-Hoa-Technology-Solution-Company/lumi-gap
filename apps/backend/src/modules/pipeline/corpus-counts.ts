import { cache } from "../../infrastructure/cache.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";

/** Whole-corpus totals shown on the admin pages. */
export interface CorpusCounts {
  total: number;
  active: number;
  analyzable: number;
  embedded: number;
  aiAnalyzed: number;
}

interface StoredCounts { at: number; counts: CorpusCounts }

const CACHE_KEY = "pipeline:corpus-counts:v1";
const STORE_TTL_SECONDS = 24 * 60 * 60;
export const CORPUS_COUNTS_FRESH_MS = 60_000;

let reading: Promise<CorpusCounts> | null = null;
let refreshing: Promise<CorpusCounts> | null = null;

async function countCorpus(): Promise<CorpusCounts> {
  const prisma = getPrisma();
  const [total, active, analyzable, embedded, aiAnalyzed] = await Promise.all([
    prisma.paper.count(),
    prisma.paper.count({ where: { dataStatus: "active" } }),
    prisma.paper.count({ where: { isAiAnalyzable: true } }),
    prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM papers WHERE is_ai_analyzable = TRUE AND embedding IS NOT NULL
    `.then((rows) => Number(rows[0]?.count ?? 0)),
    prisma.paper.count({ where: { isAiAnalyzable: true, aiAnalysis: { not: null as never } } }),
  ]);
  return { total, active, analyzable, embedded, aiAnalyzed };
}

function refresh(): Promise<CorpusCounts> {
  refreshing ??= (async () => {
    const counts = await countCorpus();
    await cache.set(CACHE_KEY, { at: Date.now(), counts } satisfies StoredCounts, STORE_TTL_SECONDS);
    return counts;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

async function read(): Promise<CorpusCounts> {
  const stored = await cache.get<StoredCounts>(CACHE_KEY);
  if (!stored) return refresh();
  if (Date.now() - stored.at >= CORPUS_COUNTS_FRESH_MS) {
    void refresh().catch((err) => logger.warn({ err }, "corpus counts refresh failed; keeping the stored totals"));
  }
  return stored.counts;
}

/**
 * Totals older than a minute are still returned while a background count replaces them. After many papers were added
 * or updated and before the next vacuum, counting has to open the papers themselves, which takes tens of seconds on a
 * cold cache; admin pages poll these numbers and must not wait for that. Only the very first call waits.
 */
export function getCorpusCounts(): Promise<CorpusCounts> {
  reading ??= read().finally(() => { reading = null; });
  return reading;
}
