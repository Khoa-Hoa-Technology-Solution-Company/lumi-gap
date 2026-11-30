import { describe, expect, it, vi } from "vitest";

vi.mock("../logger.js", () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));

import type { Queue } from "bullmq";
import { backlogRunState, queueBacklogNow } from "../queue-maintenance.js";

function queueReturning(state: string) {
  const job = { id: "7", getState: vi.fn().mockResolvedValue(state), promote: vi.fn().mockResolvedValue(undefined) };
  return { job, queue: { add: vi.fn().mockResolvedValue(job) } as unknown as Queue };
}

describe("queueBacklogNow", () => {
  it("starts a run that was waiting for its retry delay instead of swallowing the click", async () => {
    const { job, queue } = queueReturning("delayed");
    await expect(queueBacklogNow(queue, "manual-embedding", {})).resolves.toEqual({ jobId: "7", status: "started" });
    expect(job.promote).toHaveBeenCalled();
  });

  it("reports a run already going, and a newly queued one", async () => {
    await expect(queueBacklogNow(queueReturning("active").queue, "manual-embedding", {})).resolves.toEqual({ jobId: "7", status: "running" });
    const waiting = queueReturning("waiting");
    await expect(queueBacklogNow(waiting.queue, "manual-embedding", {})).resolves.toEqual({ jobId: "7", status: "queued" });
    expect(waiting.job.promote).not.toHaveBeenCalled();
  });
});

describe("backlogRunState", () => {
  it("reports an active backlog run and when the next delayed one is due, ignoring cron and other jobs", async () => {
    const queue = {
      getJobs: vi.fn(async (states: string[]) => states[0] === "active"
        ? [{ name: "community-embedding", opts: {} }]
        : [{ name: "retry-embedding", timestamp: 1_000, opts: { delay: 60_000 } }, { name: "scheduled-embedding", repeatJobKey: "cron", timestamp: 0, opts: { delay: 10 } }]),
    } as unknown as Queue;
    await expect(backlogRunState(queue, (job) => job.name !== "community-embedding")).resolves.toEqual({ active: false, nextRunAt: new Date(61_000).toISOString() });
  });
});
