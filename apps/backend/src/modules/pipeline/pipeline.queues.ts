/**
 * Queues whose failed jobs may be retried as-is. Kept free of imports so tool definitions can use it without
 * opening Redis connections. Excluded on purpose:
 * - report, gaps: a failed run already refunded the user's credits, so rerunning the job would be free work;
 *   the user creates a new one instead.
 * - ai-jobs: the run's state lives in ai_runs; use the AI run retry, which also re-checks the attempt limit.
 * - community-posts: never retried, so a scheduled post cannot be published twice.
 */
export const RETRYABLE_QUEUE_NAMES = [
  "api-sync", "openalex-ingest", "corpus-validation", "embedding", "paper-analysis", "notifications", "community-summary", "tagging", "topic-backfill",
] as const;
