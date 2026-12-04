import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    paperTopic: { findMany: vi.fn() },
    paper: { findMany: vi.fn() },
    paperAuthor: { groupBy: vi.fn() },
    paperKeyword: { groupBy: vi.fn() },
  },
  statistics: vi.fn(),
  generate: vi.fn(),
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.prisma }));
// No Redis in unit tests: every overview is computed.
vi.mock("../../../infrastructure/cache.js", async (importActual) => ({ ...(await importActual<object>()), cache: { get: async () => null, set: async () => undefined } }));
vi.mock("../trend.evidence.js", () => ({ computeTopicStatistics: mocks.statistics }));
vi.mock("../trend.openalex-client.js", async (importActual) => ({ ...(await importActual<object>()), isOpenAlexBudgetAvailable: () => false }));
vi.mock("../trend.postgres.js", () => ({ getPostgresTrendsOverview: async () => ({ topics: [] }), getPostgresTrendPeriods: async () => ({}) }));
vi.mock("../../llm/llm.run.js", () => ({ cachedGenerateJSON: mocks.generate }));
vi.mock("../../llm/gemini.client.js", () => ({ LlmContentError: class extends Error {} }));
vi.mock("../../user-ai/user-ai.runtime.js", () => ({ aiModel: () => "test-model" }));
vi.mock("../trend-explain.prompt.js", () => ({
  TREND_EXPLAIN_PROMPT_VERSION: "test",
  TREND_EXPLAIN_SYSTEM_PROMPT: "",
  buildAllowedTrendNumbers: () => new Set(),
  buildTrendExplainPrompt: () => "prompt",
  buildTrendMetricTrace: () => [],
  pickRepresentativePapers: () => [],
  validateTrendExplanation: () => undefined,
  generateTrendExplanationWithRetry: (generate: (prompt: string, options: { bypassCache: boolean }) => unknown, prompt: string) => generate(prompt, { bypassCache: false }),
}));

import { topicPaperPool, trendService } from "../trend.service.js";

const TOPIC_ROW = { paperId: "p1", topicName: "Graph Neural Networks", openalexTopicId: "T1254", domainId: "3", domainName: "Physical Sciences", fieldId: "17", fieldName: "Computer Science", subfieldId: "1702", subfieldName: "Artificial Intelligence" };
const PAPER = { id: "11111111-1111-4111-8111-111111111111", title: "GNN survey", publicationYear: 2022, citationCount: 10, journalName: "J", dataStatus: "active" };

describe("local topic detail", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.paperTopic.findMany.mockResolvedValue([TOPIC_ROW]);
    mocks.prisma.paper.findMany.mockResolvedValue([PAPER]);
    mocks.prisma.paperAuthor.groupBy.mockResolvedValue([]);
    mocks.prisma.paperKeyword.groupBy.mockResolvedValue([]);
    mocks.statistics.mockResolvedValue({ classification: { verdict: "rising" } });
  });

  it("matches a topic id exactly after shortening an OpenAlex URL", async () => {
    await trendService.topic("Graph Neural Networks", { topicId: "https://openalex.org/T1254", yearFrom: 2016, yearTo: 2026 });

    for (const [args] of mocks.prisma.paperTopic.findMany.mock.calls) {
      expect(args.where).toEqual({ openalexTopicId: { equals: "T1254", mode: "insensitive" } });
    }
  });

  it("reports the topic id as taxonomy.openalexTopicId and uses it for the statistics", async () => {
    const detail = await trendService.topic("Graph Neural Networks", { yearFrom: 2016, yearTo: 2026 });

    expect(detail.dataSource).toBe("local");
    expect(detail.taxonomy).toMatchObject({ openalexTopicId: "T1254", fieldId: "17" });
    expect(mocks.statistics.mock.calls[0]![0]).toMatchObject({ topicId: "T1254", fieldId: "17" });
  });
});

describe("trend explanation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.paperTopic.findMany.mockResolvedValue([TOPIC_ROW]);
    mocks.prisma.paper.findMany.mockResolvedValue([PAPER]);
    mocks.prisma.paperAuthor.groupBy.mockResolvedValue([]);
    mocks.prisma.paperKeyword.groupBy.mockResolvedValue([]);
    mocks.statistics.mockResolvedValue({ classification: { verdict: "rising" } });
    mocks.generate.mockResolvedValue({ possibleDrivers: [] });
  });

  it("explains the exact OpenAlex topic a topic page linked, not a topic resolved by name", async () => {
    await trendService.explain({ topic: "Graph Neural Networks", topicId: "https://openalex.org/T1254", yearFrom: 2016, yearTo: 2026, language: "en" } as never);

    for (const [args] of mocks.prisma.paperTopic.findMany.mock.calls) {
      if (args.where.openalexTopicId || args.where.topicName?.equals) expect(args.where).toEqual({ openalexTopicId: { equals: "T1254", mode: "insensitive" } });
    }
    expect(mocks.generate.mock.calls[0]![0].keyParts).toMatchObject({ topic: "Graph Neural Networks", topicId: "https://openalex.org/T1254" });
  });
});

describe("topicPaperPool", () => {
  const paper = (id: string, title: string, citationCount: number, doi: string | null = null) => ({ id, title, citationCount, doi });

  it("keeps only papers whose primary topic it is, most cited first", () => {
    const papers = [paper("a", "Attention Is All You Need", 900), paper("b", "Latent Dirichlet Allocation", 400), paper("c", "Auto-Encoding Variational Bayes", 500)];
    const topics = [
      { paperId: "a", isPrimary: false },
      { paperId: "b", isPrimary: true },
      { paperId: "c", isPrimary: false },
    ];
    expect(topicPaperPool(papers, topics).map((row) => row.id)).toEqual(["b"]);
  });

  it("drops a second record of the same work by title or DOI, keeping the more cited one", () => {
    const papers = [
      paper("arxiv", "BERT: Pre-training of Deep Bidirectional Transformers", 640, "10.48550/arXiv.1810.04805"),
      paper("naacl", "BERT — pre-training of deep bidirectional transformers", 960, "10.18653/v1/n19-1423"),
      paper("copy", "A different title", 10, "10.18653/V1/N19-1423"),
      paper("other", "RoBERTa", 420),
    ];
    const topics = papers.map((row) => ({ paperId: row.id, isPrimary: true }));
    expect(topicPaperPool(papers, topics).map((row) => row.id)).toEqual(["naacl", "other"]);
  });

  it("falls back to every paper of the topic when none has it as primary", () => {
    const papers = [paper("a", "One", 1), paper("b", "Two", 2)];
    expect(topicPaperPool(papers, [{ paperId: "a", isPrimary: false }, { paperId: "b", isPrimary: false }]).map((row) => row.id)).toEqual(["b", "a"]);
  });
});
