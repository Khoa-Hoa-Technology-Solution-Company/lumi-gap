import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  keywordFindMany: vi.fn(),
  createMany: vi.fn(),
  indexPaper: vi.fn(),
  env: {
    PAPER_ANALYSIS_BATCH_SIZE: 10,
    PAPER_ANALYSIS_MAX_PAPERS_PER_RUN: 10,
    PAPER_ANALYSIS_CONCURRENCY: 2,
    PAPER_ANALYSIS_MAX_RUN_MINUTES: 20,
    PAPER_ANALYSIS_BACKLOG_SOURCE: "full" as "full" | "abstract",
  },
}));

vi.mock("../../../config/env.js", () => ({ env: m.env }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
vi.mock("../../../infrastructure/database/database-id.js", () => ({ publicDatabaseId: (row: { id: string }) => row.id }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({
  getPrisma: () => ({
    paper: { findMany: m.findMany },
    paperKeyword: { findMany: m.keywordFindMany, createMany: m.createMany },
  }),
}));
vi.mock("../../knowledge/knowledge.ingest.js", () => ({
  indexPaper: m.indexPaper,
  PAPER_INDEX_LEASE_MS: 15 * 60_000,
  PaperIndexBusyError: class PaperIndexBusyError extends Error {},
}));
vi.mock("../../api-keys/extraction-ai.js", () => ({ withExtractionAi: (operation: () => Promise<unknown>) => operation() }));
vi.mock("../../knowledge/knowledge.text.js", () => ({ RAG_INDEX_VERSION: "test" }));

import { LlmKeysUnavailableError, LlmQuotaError } from "../../llm/gemini.client.js";
import { withExtractionAi } from "../../api-keys/extraction-ai.js";
import { AiProviderHttpError } from "../../user-ai/provider-http.js";
import { PaperIndexBusyError } from "../../knowledge/knowledge.ingest.js";
import { isProviderWideError, runPaperAnalysis } from "../paper-analysis.service.js";

const paper = (id: string) => ({ id, title: `Paper ${id}`, abstractText: "An abstract.", pdfPath: null, openAccessUrl: null });

describe("runPaperAnalysis", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.keywordFindMany.mockResolvedValue([]);
    m.createMany.mockResolvedValue({ count: 0 });
    m.indexPaper.mockResolvedValue({ keyTerms: [] });
  });

  it("indexes every candidate and reports the paper budget when it is used up", async () => {
    m.findMany.mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => paper(String(i))));
    const result = await runPaperAnalysis();
    expect(m.indexPaper).toHaveBeenCalledTimes(10);
    expect(result).toMatchObject({ analyzed: 10, failed: 0, stoppedBy: "paper-budget" });
  });

  it("ends a backlog run without throwing when the quota is used up, instead of failing every paper", async () => {
    m.findMany.mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => paper(String(i))));
    m.indexPaper.mockRejectedValue(new LlmQuotaError("quota"));
    const result = await runPaperAnalysis();
    expect(m.indexPaper.mock.calls.length).toBeLessThanOrEqual(2); // only the papers already in flight
    expect(result).toMatchObject({ stoppedBy: "provider", providerError: "quota" });
  });

  it("skips a paper another run is indexing instead of counting it as failed", async () => {
    m.findMany.mockResolvedValueOnce([paper("a"), paper("b")]);
    m.indexPaper.mockRejectedValueOnce(new PaperIndexBusyError("busy")).mockResolvedValueOnce({ keyTerms: [] });
    const result = await runPaperAnalysis({ maxPapers: 2 });
    expect(result).toMatchObject({ analyzed: 1, failed: 0, skipped: 1 });
  });

  it("still throws for a targeted job so BullMQ retries it", async () => {
    m.findMany.mockResolvedValueOnce([paper("a")]);
    m.indexPaper.mockRejectedValue(new LlmQuotaError("quota"));
    await expect(runPaperAnalysis({ paperIds: ["a"], force: true })).rejects.toBeInstanceOf(LlmQuotaError);
    expect(m.indexPaper).toHaveBeenCalledWith("a", true, withExtractionAi, { abstractOnly: false });
  });

  it("reads only abstracts in fast backlog mode, but the full text for chosen papers", async () => {
    m.env.PAPER_ANALYSIS_BACKLOG_SOURCE = "abstract";
    m.findMany.mockResolvedValue([]); // no more candidates after the first fetch
    try {
      m.findMany.mockResolvedValueOnce([paper("a")]);
      await runPaperAnalysis({ maxPapers: 1 });
      expect(m.indexPaper).toHaveBeenLastCalledWith("a", false, withExtractionAi, { abstractOnly: true });
      m.findMany.mockResolvedValueOnce([paper("b")]);
      await runPaperAnalysis({ paperIds: ["b"] });
      expect(m.indexPaper).toHaveBeenLastCalledWith("b", false, withExtractionAi, { abstractOnly: false });
    } finally {
      m.env.PAPER_ANALYSIS_BACKLOG_SOURCE = "full";
    }
  });

  it("stops starting new papers once the time budget is spent", async () => {
    vi.useFakeTimers();
    try {
      m.findMany.mockResolvedValue(Array.from({ length: 10 }, (_, i) => paper(String(i))));
      m.indexPaper.mockImplementation(async () => { vi.advanceTimersByTime(11 * 60_000); return { keyTerms: [] }; });
      const result = await runPaperAnalysis();
      expect(result.stoppedBy).toBe("time-budget");
      expect(result.analyzed).toBeLessThan(10);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("isProviderWideError", () => {
  it("treats quota and key/endpoint rejections as provider-wide, other failures as per paper", () => {
    expect(isProviderWideError(new LlmQuotaError("quota"))).toBe(true);
    expect(isProviderWideError(new LlmKeysUnavailableError())).toBe(true);
    expect(isProviderWideError(new AiProviderHttpError(401))).toBe(true);
    expect(isProviderWideError(new AiProviderHttpError(404))).toBe(true);
    expect(isProviderWideError(new AiProviderHttpError(429))).toBe(true);
    expect(isProviderWideError(new AiProviderHttpError(429, 5_000))).toBe(false);
    expect(isProviderWideError(new AiProviderHttpError(503))).toBe(false);
    expect(isProviderWideError(new Error("bad pdf"))).toBe(false);
    // Gemini SDK errors after every pooled key was rejected
    expect(isProviderWideError(Object.assign(new Error("Access requires an eligible paid billing account"), { status: 403 }))).toBe(true);
    expect(isProviderWideError(Object.assign(new Error("API key not valid"), { status: 401 }))).toBe(true);
    expect(isProviderWideError(Object.assign(new Error("overloaded"), { status: 503 }))).toBe(false);
  });
});
