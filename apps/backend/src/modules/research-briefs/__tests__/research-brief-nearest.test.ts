import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: { paper: { findMany: vi.fn() }, apiProvider: { findUnique: vi.fn() } },
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  fetchOnce: vi.fn(),
  fetchById: vi.fn(),
  ingest: vi.fn(),
  budget: vi.fn(),
  embeddingAdd: vi.fn(),
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.prisma }));
vi.mock("../../../infrastructure/cache.js", () => ({ cache: { get: mocks.cacheGet, set: mocks.cacheSet }, hashKey: (parts: unknown) => JSON.stringify(parts) }));
vi.mock("../../../infrastructure/queue.js", () => ({ embeddingQueue: { add: mocks.embeddingAdd }, EMBEDDING_BACKLOG_JOB: {} }));
vi.mock("../../api-sync/sync.service.js", () => ({ ingestOpenAlexWorks: mocks.ingest }));
vi.mock("../../trends/trend.openalex-client.js", () => ({ isOpenAlexBudgetAvailable: mocks.budget }));
vi.mock("../../api-sync/providers/openalex.client.js", () => ({ fetchOpenAlexWorksOnce: mocks.fetchOnce, fetchOpenAlexWorkById: mocks.fetchById }));

import type { ResearchBriefQuestion } from "@trend/shared-types";
import type { OpenAlexWork } from "../../api-sync/providers/openalex.types.js";
import { nearestFilter, nearestSearchWords, pickNearest, rankNearest } from "../research-brief-nearest.rules.js";
import { localNearestPaper, withNearestPapers } from "../research-brief-nearest.service.js";

const index = (text: string) => Object.fromEntries(text.split(" ").map((word, position) => [word, [position]]));
const work = (n: number, title: string, abstract = "", extra: Record<string, unknown> = {}) => ({ id: `https://openalex.org/W${n}`, title, publication_year: 2025, cited_by_count: n, abstract_inverted_index: index(abstract), ...extra }) as unknown as OpenAlexWork;
const long = Array.from({ length: 80 }, (_, position) => `evidence${position}`).join(" ");
const question = (searchQuery?: string) => ({ question: "q", scope: "s", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: null, origin: "ai", ...(searchQuery ? { searchQuery } : {}) }) as ResearchBriefQuestion;

describe("nearest paper rules", () => {
  it("searches the most specific words, at most six, and no operators", () => {
    expect(nearestSearchWords("field validation of iTransformer traffic forecasting performance study evaluation")).toEqual(["itransformer", "traffic", "forecasting", "field", "validation", "performance"]);
    expect(nearestSearchWords("tutoring NOT cheating, AND essays|exams:x")).toEqual(["tutoring", "cheating", "essays", "exams"]);
    expect(nearestSearchWords("field study evaluation")).toEqual([]);
    expect(nearestSearchWords("")).toEqual([]);
  });

  it("builds a filter that only the fixed parts can shape", () => {
    expect(nearestFilter(["bin-picking", "pose"], 2026)).toBe("title_and_abstract.search:bin-picking OR pose,publication_year:2019-2026,has_abstract:true,type:article|review|preprint|conference-paper|book-chapter");
  });

  it("puts papers with more of the words first and drops those with too few", () => {
    const words = ["tactile", "sensor", "calibration", "forecasting"];
    const ranked = rankNearest(words, [work(1, "Tactile things"), work(2, "Sensors that forecast"), work(3, "Calibration of a tactile sensor"), work(4, "Unrelated"), work(5, "Sensor notes", "with tactile hints")]);
    expect(ranked.map((paper) => paper.openalexId)).toEqual(["W3", "W2", "W5"]);
    expect(ranked[0]).toEqual({ openalexId: "W3", title: "Calibration of a tactile sensor", publicationYear: 2025, citationCount: 3, doi: null });
  });

  it("leaves out the brief's papers, by id, DOI or title, and repeats of one work", () => {
    const paper = (n: number, title: string, doi: string | null = null) => ({ openalexId: `W${n}`, title, publicationYear: 2025, citationCount: 0, doi });
    const ranked = [paper(1, "A"), paper(2, "B"), paper(3, "C", "10.1/c"), paper(4, "D"), paper(5, "d!"), paper(6, "E"), paper(7, "F"), paper(8, "G")];
    const listed = [{ openalexId: "W1", title: "Another title", doi: null }, { openalexId: null, title: "b", doi: null }, { openalexId: null, title: "Published C", doi: "10.1/C" }];
    expect(pickNearest(ranked, listed).map((item) => item.openalexId)).toEqual(["W4", "W6", "W7"]);
  });
});

describe("nearest paper search", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.budget.mockReturnValue(true);
    mocks.cacheGet.mockResolvedValue(null);
    mocks.embeddingAdd.mockResolvedValue(undefined);
    mocks.prisma.paper.findMany.mockResolvedValue([]);
    mocks.prisma.apiProvider.findUnique.mockResolvedValue({ id: "provider" });
  });

  it("gives every question its papers and caches the search", async () => {
    mocks.fetchOnce.mockResolvedValue([work(3, "Tactile sensor calibration")]);
    const [first] = await withNearestPapers([question("tactile sensor calibration")], ["p"], 2026);
    expect(first!.nearestPapers).toMatchObject([{ openalexId: "W3" }]);
    expect(mocks.cacheSet).toHaveBeenCalledTimes(1);
    mocks.cacheGet.mockResolvedValue(first!.nearestPapers);
    await withNearestPapers([question("tactile sensor calibration")], [], 2026);
    expect(mocks.fetchOnce).toHaveBeenCalledTimes(1);
  });

  it("tells no match from a search that failed, one question at a time", async () => {
    mocks.fetchOnce.mockImplementation(async ({ filterExpression }: { filterExpression: string }) => { if (filterExpression.includes("robot")) throw new Error("timeout"); return []; });
    const result = await withNearestPapers([question("robot handover intention"), question("tactile sensor calibration"), question()], [], 2026);
    expect(result.map((item) => item.nearestPapers)).toEqual([null, [], null]);
    expect(mocks.cacheSet).toHaveBeenCalledTimes(1);
  });

  it("never fails the questions", async () => {
    mocks.prisma.paper.findMany.mockRejectedValue(new Error("db"));
    await expect(withNearestPapers([question("robot handover intention")], [], 2026)).resolves.toMatchObject([{ question: "q", nearestPapers: null }]);
    mocks.budget.mockReturnValue(false);
    await expect(withNearestPapers([question("robot handover intention")], [], 2026)).resolves.toMatchObject([{ nearestPapers: null }]);
    expect(mocks.fetchOnce).not.toHaveBeenCalled();
  });

  describe("adding one", () => {
    const paper = { openalexId: "W9", doi: "10.1/x" };
    const local = (over: Record<string, unknown> = {}) => ({ id: "local", openalexId: "W9", doi: null, dataStatus: "active", isAiAnalyzable: true, ...over });

    it("reuses the paper of the corpus, and refuses one that was withdrawn", async () => {
      mocks.prisma.paper.findMany.mockResolvedValue([local({ openalexId: null, doi: "10.1/x" })]);
      await expect(localNearestPaper(paper, "Topic")).resolves.toBe("local");
      mocks.prisma.paper.findMany.mockResolvedValue([local(), local({ id: "old", dataStatus: "archived" })]);
      await expect(localNearestPaper(paper, "Topic")).rejects.toMatchObject({ statusCode: 409 });
      expect(mocks.fetchById).not.toHaveBeenCalled();
      expect(mocks.ingest).not.toHaveBeenCalled();
    });

    it("imports a new paper with its origin and queues its embedding", async () => {
      mocks.fetchById.mockResolvedValue(work(9, "New", long));
      mocks.ingest.mockResolvedValue({ records: [{ paper: { id: "new", dataStatus: "active" } }], insertedCount: 1, rejectedCount: 0, rejectedWorks: [] });
      await expect(localNearestPaper(paper, "Topic")).resolves.toBe("new");
      expect(mocks.ingest).toHaveBeenCalledWith([expect.objectContaining({ id: "https://openalex.org/W9" })], "provider", { origin: { source: "brief-seed", detail: "Topic" } });
      expect(mocks.embeddingAdd).toHaveBeenCalledTimes(1);
    });

    it("imports nothing when OpenAlex fails or has no usable abstract", async () => {
      mocks.fetchById.mockRejectedValue(new Error("timeout"));
      await expect(localNearestPaper(paper, "Topic")).rejects.toMatchObject({ statusCode: 503 });
      mocks.fetchById.mockResolvedValue(work(9, "New", "too short"));
      await expect(localNearestPaper(paper, "Topic")).rejects.toMatchObject({ statusCode: 409 });
      expect(mocks.ingest).not.toHaveBeenCalled();
    });
  });
});
