import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ EMBED_CONTINUOUS: true, EMBED_RETRY_MINUTES: 15 }));
vi.mock("../../../config/env.js", () => ({ env }));

import { embeddingRetryDelayMs, shouldContinueEmbedding } from "../embedding-backlog.js";

const run = (totalEmbedded: number, stoppedBy?: "paper-budget") => ({ papers: { totalEmbedded, totalFailed: 0, batches: 1, ...(stoppedBy ? { stoppedBy } : {}) } });

beforeEach(() => {
  env.EMBED_CONTINUOUS = true;
  env.EMBED_RETRY_MINUTES = 15;
});

describe("shouldContinueEmbedding", () => {
  it("queues the next run only when the paper budget was used up", () => {
    expect(shouldContinueEmbedding(run(3000, "paper-budget"))).toBe(true);
    expect(shouldContinueEmbedding(run(120))).toBe(false); // no candidates left
    expect(shouldContinueEmbedding(run(0, "paper-budget"))).toBe(false);
    expect(shouldContinueEmbedding({})).toBe(false); // community-only job
    expect(shouldContinueEmbedding(undefined)).toBe(false);
  });

  it("does nothing when continuous mode is off", () => {
    env.EMBED_CONTINUOUS = false;
    expect(shouldContinueEmbedding(run(3000, "paper-budget"))).toBe(false);
  });
});

describe("embeddingRetryDelayMs", () => {
  it("retries a backlog run later once its own retries are used up", () => {
    expect(embeddingRetryDelayMs({ name: "continue-embedding", attemptsMade: 2, opts: { attempts: 2 } }, "community")).toBe(15 * 60_000);
    expect(embeddingRetryDelayMs({ name: "scheduled-embedding", attemptsMade: 1, opts: {} }, "community")).toBe(15 * 60_000);
  });

  it("leaves pending retries, community jobs and disabled mode alone", () => {
    expect(embeddingRetryDelayMs({ name: "continue-embedding", attemptsMade: 1, opts: { attempts: 2 } }, "community")).toBeNull();
    expect(embeddingRetryDelayMs({ name: "community", attemptsMade: 1, opts: {} }, "community")).toBeNull();
    env.EMBED_CONTINUOUS = false;
    expect(embeddingRetryDelayMs({ name: "continue-embedding", attemptsMade: 2, opts: { attempts: 2 } }, "community")).toBeNull();
  });
});
