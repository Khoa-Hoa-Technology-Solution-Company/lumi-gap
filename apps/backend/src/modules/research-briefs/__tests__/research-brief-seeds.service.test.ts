import { beforeEach, describe, expect, it, vi } from "vitest";

const BRIEF = "22222222-2222-4222-8222-222222222222";
const requestedAt = new Date("2026-12-22T09:00:00.000Z");
const JOB = { briefId: BRIEF, requestedAt: requestedAt.toISOString() };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const mocks = vi.hoisted(() => ({
  env: { BRIEF_SEEDS_FROM_OPENALEX: true },
  prisma: {
    researchBrief: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    paper: { findMany: vi.fn() },
    paperTopic: { findMany: vi.fn() },
    apiProvider: { findUnique: vi.fn() },
  },
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  fetchPage: vi.fn(),
  ingest: vi.fn(),
  budget: vi.fn(),
  queueAdd: vi.fn(),
  embeddingAdd: vi.fn(),
  hasLiveJob: vi.fn(),
}));
vi.mock("../../../config/env.js", async (importOriginal) => {
  const { env } = await importOriginal<typeof import("../../../config/env.js")>();
  return { env: new Proxy(env, { get: (target, key) => (key in mocks.env ? mocks.env[key as keyof typeof mocks.env] : target[key as keyof typeof target]) }) };
});
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.prisma }));
vi.mock("../../../infrastructure/cache.js", () => ({ cache: { get: mocks.cacheGet, set: mocks.cacheSet } }));
vi.mock("../../../infrastructure/queue.js", () => ({ aiJobsQueue: { add: mocks.queueAdd }, embeddingQueue: { add: mocks.embeddingAdd }, EMBEDDING_BACKLOG_JOB: {}, hasLiveJob: mocks.hasLiveJob }));
vi.mock("../../api-sync/sync.service.js", () => ({ ingestOpenAlexWorks: mocks.ingest }));
vi.mock("../../trends/trend.openalex-client.js", () => ({ isOpenAlexBudgetAvailable: mocks.budget }));
vi.mock("../../api-sync/providers/openalex.client.js", () => ({
  fetchOpenAlexPage: mocks.fetchPage,
  OpenAlexRequestError: class extends Error {
    status?: number;
    retryable: boolean;
    constructor(message: string, options: { status?: number; retryable: boolean }) { super(message); this.status = options.status; this.retryable = options.retryable; }
  },
}));

import { OpenAlexRequestError } from "../../api-sync/providers/openalex.client.js";
import type { OpenAlexWork } from "../../api-sync/providers/openalex.types.js";
import { enqueueSeedSelection, researchBriefSeedsJob } from "../research-brief-seeds.service.js";

const abstract = Object.fromEntries(Array.from({ length: 80 }, (_, index) => [`evidence${index}`, [index]]));
const work = (n: number, title = `Study number ${n}`) => ({ id: `https://openalex.org/W${n}`, title, display_name: title, publication_year: 2025, cited_by_count: 100 - n, language: "en", abstract_inverted_index: abstract, authorships: [] }) as unknown as OpenAlexWork;
const page = (results: OpenAlexWork[], total = results.length) => ({ results, total, nextCursor: null });
const briefRow = (overrides: Record<string, unknown> = {}) => ({
  id: BRIEF, status: "DRAFT", topicId: "T14414", topicName: "AI in Education", directionKind: "reproducibility", sourceSnapshot: { decisionYear: 2026 },
  seedPaperIds: [], seedSource: null, questions: [], selectedQuestion: null, ...overrides,
});
/** Data of the update that stored the result, or undefined. */
const stored = () => mocks.prisma.researchBrief.updateMany.mock.calls.map(([call]) => call).find((call) => call.data.seedsStatus === "ready");
const statuses = () => mocks.prisma.researchBrief.updateMany.mock.calls.map(([call]) => call.data.seedsStatus);
const process = (lastAttempt = false) => researchBriefSeedsJob.process(JOB, { lastAttempt });

describe("research brief paper selection", () => {
  /** Papers in the corpus, matched by OpenAlex id like the real lookup. */
  let corpus: Array<{ id: string; openalexId: string; doi: string | null; dataStatus: string; isAiAnalyzable: boolean }>;
  /** Papers whose primary topic is the brief's. */
  let topicPapers: Array<{ id: string; title: string; doi: string | null }>;

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.env.BRIEF_SEEDS_FROM_OPENALEX = true;
    corpus = [];
    topicPapers = [];
    mocks.budget.mockReturnValue(true);
    mocks.cacheGet.mockResolvedValue(null);
    mocks.queueAdd.mockResolvedValue(undefined);
    mocks.embeddingAdd.mockResolvedValue(undefined);
    mocks.prisma.researchBrief.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.researchBrief.findUnique.mockResolvedValue(briefRow());
    mocks.prisma.apiProvider.findUnique.mockResolvedValue({ id: uuid(999) });
    mocks.prisma.paperTopic.findMany.mockImplementation(async () => topicPapers.map((paper) => ({ paperId: paper.id })));
    mocks.prisma.paper.findMany.mockImplementation(async ({ where }: { where: { OR?: Array<Record<string, { in: string[] }>> } }) => {
      if (!where.OR) return topicPapers;
      const ids = where.OR.flatMap((part) => part.openalexId?.in ?? []);
      const uuids = where.OR.flatMap((part) => part.id?.in ?? []);
      return ids.length ? corpus.filter((row) => ids.includes(row.openalexId)) : uuids.map((id) => ({ id, legacyMongoId: null }));
    });
    mocks.fetchPage.mockImplementation(async ({ filterExpression }: { filterExpression: string }) => {
      if (filterExpression.startsWith("openalex_id:")) return page(filterExpression.slice(12).split("|").map((id) => work(Number(id.slice(1)))));
      if (filterExpression.includes("title.search.exact")) return page([{ ...work(301, "A survey of tutoring"), cited_by_count: 50 }]);
      if (filterExpression.includes("search.exact")) return page([work(101, "A replication study of tutoring"), work(102, "Reproducibility of essay scoring")]);
      if (filterExpression.includes("from_publication_date")) return page([work(201)]);
      return page(Array.from({ length: 12 }, (_, index) => work(index + 1)), 12_345);
    });
    mocks.ingest.mockImplementation(async (works: OpenAlexWork[]) => ({
      records: works.map((item) => ({ work: item, action: "insert", paper: { id: uuid(Number(item.id!.split("W")[1])), dataStatus: "active", isAiAnalyzable: true } })),
      insertedCount: works.length, rejectedCount: 0, rejectedWorks: [],
    }));
  });

  it("imports the chosen papers and records where they come from", async () => {
    await process();
    const { where, data } = stored()!;
    expect(data.seedPaperIds).toEqual([301, 1, 2, 201, 101, 102].map(uuid));
    expect(data.seedSource).toMatchObject({ origin: "openalex", eligiblePapers: 12_345, yearFrom: 2024, yearTo: 2026, fallbackReason: null, chosenAs: { [uuid(101)]: "reproducibility", [uuid(102)]: "reproducibility", [uuid(1)]: "topic", [uuid(201)]: "recent", [uuid(301)]: "overview" } });
    expect(where).toEqual({ id: BRIEF, seedsRequestedAt: requestedAt, status: "DRAFT", seedsStatus: "running" });
    expect(mocks.fetchPage).toHaveBeenCalledTimes(4);
    expect(mocks.ingest).toHaveBeenCalledTimes(1);
    expect(mocks.ingest.mock.calls[0]![2]).toEqual({ origin: { source: "brief-seed", detail: "AI in Education" } });
    expect(mocks.embeddingAdd).toHaveBeenCalledTimes(1);
  });

  it("reuses papers of the corpus without importing them again", async () => {
    corpus = [301, 1, 2, 201, 101, 102].map((n) => ({ id: uuid(n + 500), openalexId: `W${n}`, doi: null, dataStatus: "active", isAiAnalyzable: true }));
    await process();
    expect(stored()!.data.seedPaperIds).toEqual([801, 501, 502, 701, 601, 602].map(uuid));
    expect(mocks.ingest).not.toHaveBeenCalled();
    expect(mocks.embeddingAdd).not.toHaveBeenCalled();
  });

  it("skips a withdrawn paper without importing it, and takes the next one", async () => {
    corpus = [{ id: uuid(501), openalexId: "W1", doi: null, dataStatus: "archived", isAiAnalyzable: true }];
    await process();
    expect(stored()!.data.seedPaperIds).toEqual([301, 2, 201, 101, 102, 3].map(uuid));
    expect(mocks.ingest.mock.calls.flatMap(([works]) => works.map((item: OpenAlexWork) => item.id))).not.toContain("https://openalex.org/W1");
  });

  it("starts from five studies when the topic has no overview", async () => {
    const pages = mocks.fetchPage.getMockImplementation()!;
    mocks.fetchPage.mockImplementation(async (params: { filterExpression: string }) => (params.filterExpression.includes("title.search.exact") ? page([]) : pages(params)));
    await process();
    expect(stored()!.data.seedPaperIds).toEqual([1, 2, 201, 101, 102].map(uuid));
  });

  it("replaces papers that could not be imported", async () => {
    const insertAll = mocks.ingest.getMockImplementation()!;
    mocks.ingest.mockImplementationOnce(async (works: OpenAlexWork[]) => {
      const result = await insertAll(works);
      return { ...result, records: result.records.slice(0, 3), insertedCount: 3, rejectedCount: 3, rejectedWorks: works.slice(3).map((item) => ({ work: item, errorMessage: "bad" })) };
    });
    await process();
    expect(stored()!.data.seedPaperIds).toEqual([301, 1, 2, 3, 4, 5].map(uuid));
  });

  it("puts no study in the place of an overview that could not be imported", async () => {
    const insertAll = mocks.ingest.getMockImplementation()!;
    mocks.ingest.mockImplementationOnce(async (works: OpenAlexWork[]) => {
      const result = await insertAll(works);
      return { ...result, records: result.records.slice(1), insertedCount: 5, rejectedCount: 1, rejectedWorks: [{ work: works[0]!, errorMessage: "bad" }] };
    });
    await process();
    expect(stored()!.data.seedPaperIds).toEqual([1, 2, 201, 101, 102].map(uuid));
  });

  it("reads a cached selection and fetches only the works it must import", async () => {
    const ranked = [1, 2, 3, 4, 5].map((n) => ({ openalexId: `W${n}`, title: `Study number ${n}`, doi: null, publicationYear: 2025, citationCount: 1, topicFit: 1, role: "topic" }));
    mocks.cacheGet.mockResolvedValue({ ranked, eligiblePapers: 50 });
    corpus = [{ id: uuid(501), openalexId: "W1", doi: null, dataStatus: "active", isAiAnalyzable: true }];
    await process();
    expect(mocks.fetchPage).toHaveBeenCalledTimes(1);
    expect(mocks.fetchPage.mock.calls[0]![0].filterExpression).toBe("openalex_id:W2|W3|W4|W5");
    expect(stored()!.data.seedPaperIds).toEqual([501, 2, 3, 4, 5].map(uuid));
  });

  describe("without OpenAlex", () => {
    const outage = new OpenAlexRequestError("down", { status: 503, retryable: true });

    it("lets the queue retry a temporary error, then uses the topic's own papers", async () => {
      topicPapers = [{ id: uuid(700), title: "Local paper", doi: null }];
      mocks.fetchPage.mockRejectedValue(outage);
      await expect(process(false)).rejects.toBe(outage);
      expect(stored()).toBeUndefined();
      await process(true);
      expect(stored()!.data).toMatchObject({ seedPaperIds: [uuid(700)], seedSource: { origin: "corpus", fallbackReason: "openalex_unavailable", eligiblePapers: null, chosenAs: {} } });
    });

    it.each([
      ["the budget is used up", () => mocks.budget.mockReturnValue(false), "openalex_budget_exhausted"],
      ["the feature is off", () => { mocks.env.BRIEF_SEEDS_FROM_OPENALEX = false; }, "disabled"],
      ["nothing matches", () => mocks.fetchPage.mockResolvedValue(page([])), "no_match"],
    ])("falls back at once when %s", async (_name, arrange, reason) => {
      arrange();
      topicPapers = [{ id: uuid(700), title: "Local paper", doi: null }];
      await process(false);
      expect(stored()!.data.seedSource).toMatchObject({ origin: "corpus", fallbackReason: reason });
    });

    it("fails when the corpus has no paper on the topic", async () => {
      mocks.fetchPage.mockRejectedValue(outage);
      await process(true);
      expect(statuses()).toEqual(["running", "failed"]);
    });

    it("keeps papers chosen on OpenAlex earlier instead of replacing them with corpus papers", async () => {
      topicPapers = [{ id: uuid(700), title: "Local paper", doi: null }];
      mocks.prisma.researchBrief.findUnique.mockResolvedValue(briefRow({ seedPaperIds: [uuid(1)], seedSource: { origin: "openalex" } }));
      mocks.fetchPage.mockRejectedValue(outage);
      await process(true);
      expect(statuses()).toEqual(["running", "failed"]);
    });
  });

  it("keeps the papers questions cite and the user added, after the new ones and within the limit", async () => {
    mocks.prisma.researchBrief.findUnique.mockResolvedValue(briefRow({
      seedPaperIds: [uuid(801), uuid(802), uuid(803), uuid(804)],
      seedSource: { origin: "openalex", chosenAs: { [uuid(801)]: "reproducibility", [uuid(804)]: "reproducibility" }, addedPaperIds: [uuid(803)] },
      selectedQuestion: { paperIds: [uuid(802)] },
      questions: [{ paperIds: [uuid(801)] }, { paperIds: [uuid(1), uuid(805), uuid(806), uuid(807)] }],
    }));
    await process();
    const { data } = stored()!;
    expect(data.seedPaperIds).toEqual([301, 1, 2, 201, 101, 102, 802, 803, 801, 805].map(uuid));
    expect(data.seedSource).toMatchObject({ addedPaperIds: [uuid(803)], chosenAs: { [uuid(801)]: "reproducibility" } });
    expect(data.seedSource.chosenAs).not.toHaveProperty(uuid(804));
  });

  it("does nothing when another request or the user took over", async () => {
    mocks.prisma.researchBrief.updateMany.mockResolvedValue({ count: 0 });
    await process();
    expect(mocks.fetchPage).not.toHaveBeenCalled();
    expect(statuses()).toEqual(["running"]);
  });

  it("does not choose papers for a brief that is no longer a draft", async () => {
    mocks.prisma.researchBrief.findUnique.mockResolvedValue(briefRow({ status: "CONVERTED" }));
    await process();
    expect(mocks.fetchPage).not.toHaveBeenCalled();
    expect(statuses()).toEqual(["running", "failed"]);
  });

  it("marks the brief failed when the job cannot be queued", async () => {
    mocks.queueAdd.mockRejectedValue(new Error("redis down"));
    await expect(enqueueSeedSelection(BRIEF, requestedAt)).rejects.toThrow("redis down");
    expect(statuses()).toEqual(["failed"]);
  });

  it("sweeps only selections whose job is gone", async () => {
    mocks.prisma.researchBrief.findMany.mockResolvedValue([{ id: uuid(1), seedsRequestedAt: requestedAt }, { id: uuid(2), seedsRequestedAt: requestedAt }]);
    mocks.hasLiveJob.mockImplementation(async (_queue: unknown, id: string) => id === `brief-seeds-${uuid(1)}-${requestedAt.getTime()}`);
    await researchBriefSeedsJob.sweepStuck();
    expect(mocks.prisma.researchBrief.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.researchBrief.updateMany.mock.calls[0]![0].where.id).toBe(uuid(2));
  });
});
