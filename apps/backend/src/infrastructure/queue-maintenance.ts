import type { Job, JobsOptions, Queue } from "bullmq";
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

/** What a manual "run now" did: queued a new run, started one that was waiting for its delay, or found one running. */
export interface BacklogTriggerResult {
  jobId: string;
  status: "queued" | "started" | "running";
}

/**
 * Queues a deduplicated backlog run for an admin's "run now" button. With deduplication, adding while a run exists
 * returns that run instead of a new one, so the button used to look dead: a retry waiting 15 minutes, or a run still
 * going, swallowed the click. A waiting (delayed) run is now started at once; a running one is reported as running.
 */
export async function queueBacklogNow(queue: Queue, name: string, opts: JobsOptions): Promise<BacklogTriggerResult> {
  const job = await queue.add(name, {}, opts);
  const state = await job.getState().catch(() => "unknown");
  if (state === "active") return { jobId: String(job.id), status: "running" };
  if (state === "delayed") {
    await job.promote().catch((err: unknown) => logger.warn({ err, jobId: job.id }, "could not start the delayed backlog run"));
    return { jobId: String(job.id), status: "started" };
  }
  return { jobId: String(job.id), status: "queued" };
}

/** Whether a backlog run is going now, and when the next waiting one is due (a retry or continuation delay). */
export async function backlogRunState(queue: Queue, isBacklog: (job: Job) => boolean): Promise<{ active: boolean; nextRunAt: string | null }> {
  const backlog = (jobs: Array<Job | undefined>) => jobs.filter((job): job is Job => Boolean(job) && !job!.repeatJobKey && isBacklog(job!));
  const [active, delayed] = await Promise.all([queue.getJobs(["active"], 0, 50), queue.getJobs(["delayed"], 0, 50)]);
  const due = backlog(delayed).map((job) => job.timestamp + (job.opts.delay ?? 0)).sort((a, b) => a - b)[0];
  return { active: backlog(active).length > 0, nextRunAt: due ? new Date(due).toISOString() : null };
}
