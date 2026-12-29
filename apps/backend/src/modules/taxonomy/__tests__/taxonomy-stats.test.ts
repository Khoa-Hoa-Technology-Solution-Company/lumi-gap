import { beforeEach, describe, expect, it, vi } from "vitest";
import { taxonomyService } from "../taxonomy.service.js";

const m = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), queryRaw: vi.fn(), paperCount: vi.fn() }));

vi.mock("../../../infrastructure/cache.js", async (original) => ({
  ...(await original<typeof import("../../../infrastructure/cache.js")>()),
  cache: { get: m.get, set: m.set },
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => ({
    paper: { count: m.paperCount },
    researchTopic: { groupBy: async () => [], findMany: async () => [] },
    keyword: { groupBy: async () => [] },
    tag: { groupBy: async () => [] },
    $queryRaw: m.queryRaw,
  }),
}));

describe("taxonomyService.stats coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.paperCount.mockResolvedValue(10);
    m.queryRaw.mockResolvedValue([{ with_topic: 7, with_keyword: 8 }]);
  });

  it("counts the coverage once and stores it", async () => {
    m.get.mockResolvedValue(null);
    expect(await taxonomyService.stats()).toMatchObject({ papers: 10, withTopic: 7, withKeyword: 8 });
    expect(m.set).toHaveBeenCalledWith("taxonomy:coverage:v1", { withTopic: 7, withKeyword: 8 }, 600);
  });

  it("reuses a stored coverage without reading the paper links, while the paper total stays live", async () => {
    m.get.mockResolvedValue({ withTopic: 5, withKeyword: 6 });
    expect(await taxonomyService.stats()).toMatchObject({ papers: 10, withTopic: 5, withKeyword: 6 });
    expect(m.queryRaw).not.toHaveBeenCalled();
  });
});
