import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getEmbeddingProvider } from "../embedding.factory.js";
import { GeminiEmbeddingProvider } from "../gemini-embedding.provider.js";

const { embedContent, hasKnowledgeEmbeddingKeys, refreshPlatformEmbedding } = vi.hoisted(() => ({
  embedContent: vi.fn(),
  hasKnowledgeEmbeddingKeys: vi.fn(),
  refreshPlatformEmbedding: vi.fn(),
}));
vi.mock("../../llm/gemini.client.js", () => ({ geminiClient: { models: { embedContent } }, LlmQuotaError: class extends Error {} }));
vi.mock("../../api-keys/api-key-pool.js", () => ({ hasKnowledgeEmbeddingKeys, apiKeyPoolSpreads: () => false }));
vi.mock("../../user-ai/platform-embedding.runtime.js", () => ({ refreshPlatformEmbedding }));

const quotaBody = (quotaId: string) => JSON.stringify({
  error: {
    status: "RESOURCE_EXHAUSTED",
    message: "You exceeded your current quota. Quota exceeded for metric: embed_content_free_tier_requests",
    details: [
      { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] },
      { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "35s" },
    ],
  },
});
const rateError = (quotaId: string) => Object.assign(new Error(quotaBody(quotaId)), { status: 429 });
const MINUTE = "EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier";
const DAY = "EmbedContentRequestsPerDayPerUserPerProjectPerModel-FreeTier";

describe("GeminiEmbeddingProvider rate limits", () => {
  const provider = new GeminiEmbeddingProvider();
  const vector = () => ({ embeddings: [{ values: new Array(provider.dimensions).fill(0.1) }] });

  beforeEach(() => {
    vi.useFakeTimers();
    embedContent.mockReset();
    hasKnowledgeEmbeddingKeys.mockReset().mockResolvedValue(false);
    refreshPlatformEmbedding.mockReset().mockResolvedValue(null);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a batch waits out the per-minute limit for as long as Gemini asks", async () => {
    embedContent.mockRejectedValueOnce(rateError(MINUTE)).mockResolvedValue(vector());

    const batch = provider.embedBatch(["a paper"]);
    await vi.advanceTimersByTimeAsync(35_999);
    expect(embedContent).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    await expect(batch).resolves.toHaveLength(1);
    expect(embedContent).toHaveBeenCalledTimes(2);
  });

  it("a single query fails fast on the per-minute limit, so search can fall back", async () => {
    embedContent.mockRejectedValueOnce(rateError(MINUTE));

    await expect(provider.embed("a query")).rejects.toMatchObject({ statusCode: 503 });
    expect(embedContent).toHaveBeenCalledTimes(1);
  });

  it("a batch fails fast on a daily quota, which waiting cannot clear", async () => {
    embedContent.mockRejectedValueOnce(rateError(DAY));

    await expect(provider.embedBatch(["a paper"])).rejects.toMatchObject({ statusCode: 503 });
    expect(embedContent).toHaveBeenCalledTimes(1);
  });

  it("sends paper passages through their own key routing, with or without dedicated keys, and corpus embeddings through theirs", async () => {
    embedContent.mockResolvedValue(vector());
    const knowledge = getEmbeddingProvider("KNOWLEDGE_EMBED");

    await knowledge.embedBatch(["shared before setup"]);
    hasKnowledgeEmbeddingKeys.mockResolvedValue(true);
    await knowledge.embedBatch(["paper passage"]);
    await getEmbeddingProvider().embedBatch(["corpus abstract"]);

    expect(embedContent.mock.calls.map(([params, purpose]) => [params.contents, purpose])).toEqual([
      ["shared before setup", "KNOWLEDGE_EMBED"],
      ["paper passage", "KNOWLEDGE_EMBED"],
      ["corpus abstract", "EMBED"],
    ]);
    expect(refreshPlatformEmbedding).toHaveBeenCalledTimes(2);
  });

  it("fails fast when the quota of every key passages may use is exhausted", async () => {
    hasKnowledgeEmbeddingKeys.mockResolvedValue(true);
    embedContent.mockRejectedValueOnce(rateError(DAY));

    await expect(getEmbeddingProvider("KNOWLEDGE_EMBED").embedBatch(["paper passage"])).rejects.toThrow("Knowledge embeddings quota exhausted");
    expect(embedContent).toHaveBeenCalledOnce();
    expect(refreshPlatformEmbedding).not.toHaveBeenCalled();
  });
});
