import type { Job, Queue } from "bullmq";
import { logger } from "./logger.js";

/**
 * Tidies a queue whose "work through the backlog" jobs used to pile up: before deduplication every import, sync page
 * or rate-limited retry queued its own copy. Keeps the first waiting backlog job, removes the other waiting copies and
 * the failed copies (a backlog run is repeated by the next trigger or cron, so a failed one has nothing to retry).
 * Repeat (cron) jobs and targeted jobs are never touched. Run once when a worker starts.
 */
export async function collapseBacklogJobs(queue: Queue, isBacklog: (job: Job) => boolean): Promise<{ waiting: number; failed: number }> {
  const backlog = (jobs: Array<Job | undefined>) => jobs.filter((job): job is Job => Boolean(job) && !job!.repeatJobKey && isBacklog(job!));
  let waiting = 0;
  let failed = 0;
  for (const job of backlog(await queue.getJobs(["waiting", "prioritized", "delayed"], 0, 5000)).slice(1)) {
    try { await job.remove(); waiting++; } catch { /* already picked up or removed */ }
  }
  for (const job of backlog(await queue.getJobs(["failed"], 0, 5000))) {
    try { await job.remove(); failed++; } catch { /* already removed */ }
  }
  if (waiting || failed) logger.info({ queue: queue.name, waiting, failed }, "removed duplicate and failed backlog jobs");
  return { waiting, failed };
}
