import { env } from "../../config/env.js";
import { geminiClient, LlmQuotaError } from "../llm/gemini.client.js";
import { logger } from "../../infrastructure/logger.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { apiKeyPoolSpreads, msUntilApiKeyReady, type EmbeddingKeyPurpose } from "../api-keys/api-key-pool.js";
import type { EmbeddingProvider } from "./embedding.provider.js";

/** True when an error looks like an expired/invalid Gemini API key. */
function isApiKeyError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return msg.includes("api key") || msg.includes("api_key") || msg.includes("expired");
}

/** Daily/free-tier quota exhaustion is not transient within this request. */
function isQuotaExhausted(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes("quota exceeded") ||
    msg.includes("exceeded your current quota") ||
    msg.includes("free_tier_requests") ||
    msg.includes("resource_exhausted")
  );
}

/** The free tier's 100 requests per minute clear by themselves, unlike a daily quota. */
function isPerMinuteLimit(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return msg.includes("perminute") && !msg.includes("perday");
}

/** The wait Gemini asks for, as `"retryDelay":"35s"` or "Please retry in 34.5s". */
function retryDelayMs(err: unknown): number {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  const seconds = Number(/retry(?:delay| in)\W*(\d+(?:\.\d+)?)s/.exec(msg)?.[1] ?? 0);
  return seconds > 0 ? Math.ceil(seconds) * 1000 + 1000 : 0;
}

/**
 * Gemini embedding provider. Uses `gemini-embedding-2` by default.
 *
 * NOTE: this model's `embedContent` collapses an array of texts into a SINGLE
 * content (one embedding) — true request batching does NOT work here, confirmed
 * in practice ("count mismatch: got 1, expected N"). So `embedBatch` embeds each
 * text individually in small concurrent waves. The real throughput limit is the
 * Gemini free-tier RPM, not the request count — handled by retry/backoff below.
 */
const EMBED_CONCURRENCY = Math.max(1, env.GEMINI_EMBED_CONCURRENCY ?? 3); // small waves to stay under the RPM
const MAX_RETRIES = 4;
const EMBED_REQUEST_TIMEOUT_MS = 15_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function withEmbedTimeout<T>(op: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Gemini embedding timed out after ${EMBED_REQUEST_TIMEOUT_MS}ms`)),
      EMBED_REQUEST_TIMEOUT_MS,
    );
  });
  return Promise.race([op, timeout]).finally(() => clearTimeout(timer));
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly modelName = env.GEMINI_EMBEDDING_MODEL;
  readonly modelVersion = env.GEMINI_EMBEDDING_VERSION;
  readonly dimensions = env.GEMINI_EMBEDDING_DIMENSIONS;

  constructor(private readonly purpose: EmbeddingKeyPurpose = "EMBED") {}

  async embed(text: string): Promise<number[]> {
    return this.embedWithRetry(text, 1);
  }

  /** Single embedding with exponential-backoff retry on 429/503 (free-tier
   *  rate limits and transient server errors). Only a batch may wait out the
   *  per-minute limit: a search must fail fast and fall back to text retrieval. */
  private async embedWithRetry(text: string, attempt: number, waitOutMinuteLimit = false): Promise<number[]> {
    try {
      const res = await withEmbedTimeout(
        geminiClient.models.embedContent({
          model: this.modelName,
          contents: text,
          config: { outputDimensionality: this.dimensions },
        }, this.purpose),
      );
      return this.validateVec(res.embeddings?.[0]?.values);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 429 && isQuotaExhausted(err) && !(waitOutMinuteLimit && isPerMinuteLimit(err))) {
        logger.warn({ status, purpose: this.purpose }, "gemini embed quota exhausted; failing fast");
        if (this.purpose === "KNOWLEDGE_EMBED") {
          throw new LlmQuotaError("Knowledge embeddings quota exhausted. Check the dedicated keys in Admin → API Keys.");
        }
        throw AppError.serviceUnavailable("AI embedding quota exhausted. Retry later or use fallback retrieval.");
      }
      if ((status === 429 || status === 503) && attempt <= MAX_RETRIES) {
        // With a spread key pool the error means every key is resting: wait only until the first one is ready.
        const backoff = apiKeyPoolSpreads() && status === 429
          ? Math.max(1000, Math.min(msUntilApiKeyReady("GEMINI", this.purpose) + 500, retryDelayMs(err) || 60_000))
          : Math.max(3000 * 2 ** (attempt - 1), retryDelayMs(err)); // 3s, 6s, 12s, 24s
        logger.warn({ status, attempt, backoffMs: backoff, purpose: this.purpose }, "gemini embed rate-limited — retrying");
        await sleep(backoff);
        return this.embedWithRetry(text, attempt + 1, waitOutMinuteLimit);
      }
      // Expired/invalid key is a server config problem, not the caller's fault —
      // surface an actionable 503 (raw error stays in the log, never the client).
      if (isApiKeyError(err)) {
        logger.error({ err }, "gemini API key appears expired/invalid");
        throw AppError.serviceUnavailable(
          "AI service is unavailable (every Gemini API key is expired or invalid). Check Admin → API Keys or GEMINI_API_KEY.",
        );
      }
      throw err;
    }
  }

  /** Embed each text individually (this model returns one vector per request),
   *  in small concurrent waves to balance speed against the free-tier RPM. */
  async embedBatch(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const out: number[][] = new Array(texts.length);
    for (let i = 0; i < texts.length; i += EMBED_CONCURRENCY) {
      const slice = texts.slice(i, i + EMBED_CONCURRENCY);
      const vecs = await Promise.all(slice.map((t) => this.embedWithRetry(t, 1, true)));
      vecs.forEach((v, j) => (out[i + j] = v));
    }
    return out;
  }

  /** Reject empty or wrong-dimension vectors before they reach the DB — a bad
   *  vector would corrupt the 768-dim Atlas index (vector search errors / drops it). */
  private validateVec(vec: number[] | undefined): number[] {
    if (!vec || vec.length === 0) throw new Error("Empty embedding response from Gemini");
    if (vec.length !== this.dimensions) {
      throw new Error(`Embedding dimension mismatch: got ${vec.length}, expected ${this.dimensions}`);
    }
    return vec;
  }
}
