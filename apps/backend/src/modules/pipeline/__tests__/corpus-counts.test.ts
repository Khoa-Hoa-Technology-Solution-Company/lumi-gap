import { beforeEach, describe, expect, it, vi } from "vitest";
import { CORPUS_COUNTS_FRESH_MS, getCorpusCounts } from "../corpus-counts.js";

const m = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), count: vi.fn(), queryRaw: vi.fn() }));
vi.mock("../../../infrastructure/cache.js", async (original) => ({
  ...(await original<typeof import("../../../infrastructure/cache.js")>()),
  cache: { get: m.get, set: m.set },
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({ paper: { count: m.count }, $queryRaw: m.queryRaw }) }));

const counted = { total: 5, active: 5, analyzable: 5, embedded: 3, aiAnalyzed: 5 };
const old = { total: 1, active: 1, analyzable: 1, embedded: 1, aiAnalyzed: 1 };

describe("getCorpusCounts", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.count.mockResolvedValue(5);
    m.queryRaw.mockResolvedValue([{ count: 3n }]);
  });

  it("counts once for concurrent callers when nothing is stored", async () => {
    m.get.mockResolvedValue(null);
    expect(await Promise.all([getCorpusCounts(), getCorpusCounts()])).toEqual([counted, counted]);
    expect(m.queryRaw).toHaveBeenCalledTimes(1);
    expect(m.set).toHaveBeenCalledWith(expect.any(String), { at: expect.any(Number), counts: counted }, 86_400);
  });

  it("does not touch the database while the stored totals are fresh", async () => {
    m.get.mockResolvedValue({ at: Date.now(), counts: old });
    expect(await getCorpusCounts()).toEqual(old);
    expect(m.queryRaw).not.toHaveBeenCalled();
  });

  it("returns old totals without waiting and replaces them in the background", async () => {
    let finish!: (rows: Array<{ count: bigint }>) => void;
    m.queryRaw.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    m.get.mockResolvedValue({ at: Date.now() - CORPUS_COUNTS_FRESH_MS, counts: old });
    expect(await getCorpusCounts()).toEqual(old);
    expect(await getCorpusCounts()).toEqual(old);
    expect(m.queryRaw).toHaveBeenCalledTimes(1);
    finish([{ count: 3n }]);
    await vi.waitFor(() => expect(m.set).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ counts: counted }), 86_400));
  });

  it("keeps the old totals when the background count fails", async () => {
    m.queryRaw.mockRejectedValue(new Error("db down"));
    m.get.mockResolvedValue({ at: 0, counts: old });
    expect(await getCorpusCounts()).toEqual(old);
    await new Promise((resolve) => setImmediate(resolve));
    expect(m.set).not.toHaveBeenCalled();
  });
});
