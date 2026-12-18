import { env } from "../../config/env.js";
import type { EmbeddingRunResult } from "./embedding.service.js";

/**
 * Drains the embedding backlog instead of waiting for the next EMBED_CRON tick: a paper run that used its whole
 * EMBED_MAX_PAPERS_PER_RUN budget (so papers are probably left) asks for the next run at once. A run that found no
 * more candidates ends the chain.
 */
export function shouldContinueEmbedding(result: { papers?: EmbeddingRunResult } | undefined): boolean {
  if (!env.EMBED_CONTINUOUS) return false;
  const papers = result?.papers;
  return papers?.stoppedBy === "paper-budget" && papers.totalEmbedded > 0;
}

/**
 * After a backlog run failed for good (its retries are used up: a rate limit, a quota, a network outage), how long
 * to wait before trying again, instead of leaving the backlog until the next EMBED_CRON tick. Null: do not retry
 * (a community-only job, retries still pending, or continuous mode off).
 */
export function embeddingRetryDelayMs(job: { name: string; attemptsMade: number; opts: { attempts?: number } }, communityJobName: string): number | null {
  if (!env.EMBED_CONTINUOUS || job.name === communityJobName) return null;
  if (job.attemptsMade < (job.opts.attempts ?? 1)) return null;
  return env.EMBED_RETRY_MINUTES * 60_000;
}
