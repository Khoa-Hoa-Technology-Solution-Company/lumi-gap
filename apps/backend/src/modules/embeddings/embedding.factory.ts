import { refreshPlatformEmbedding } from "../user-ai/platform-embedding.runtime.js";
import { hasKnowledgeEmbeddingKeys, type EmbeddingKeyPurpose } from "../api-keys/api-key-pool.js";
import type { EmbeddingProvider } from "./embedding.provider.js";
import { GeminiEmbeddingProvider } from "./gemini-embedding.provider.js";
import { CachingEmbeddingProvider } from "./caching-embedding.provider.js";
import { OpenAiEmbeddingProvider, type EmbeddingEndpoint } from "./openai-embedding.provider.js";

/**
 * Paper passages: a usable dedicated Gemini key first, then the platform embedding connection, then the shared Gemini
 * pool. Other embeddings: the platform embedding connection, else the shared Gemini pool. All routes use the same
 * embedding space.
 */
class RoutingEmbeddingProvider implements EmbeddingProvider {
  private readonly gemini = new GeminiEmbeddingProvider();
  private connection: { key: string; provider: EmbeddingProvider } | null = null;
  readonly modelName = this.gemini.modelName;
  readonly modelVersion = this.gemini.modelVersion;
  readonly dimensions = this.gemini.dimensions;

  constructor(private readonly knowledgeGemini?: EmbeddingProvider) {}

  private async target(): Promise<EmbeddingProvider> {
    if (this.knowledgeGemini && await hasKnowledgeEmbeddingKeys()) return this.knowledgeGemini;
    const active = await refreshPlatformEmbedding();
    // Passage embeddings on Gemini go through their own routing (dedicated keys first, then shared keys apart from
    // the corpus embedding key), even when no dedicated key exists.
    if (!active) return this.knowledgeGemini ?? this.gemini;
    const key = `${active.id}:${active.version}`;
    if (this.connection?.key !== key) this.connection = { key, provider: new OpenAiEmbeddingProvider(active) };
    return this.connection.provider;
  }

  async embed(text: string): Promise<number[]> {
    return (await this.target()).embed(text);
  }

  async embedBatch(texts: string[]): Promise<number[][]> {
    return (await this.target()).embedBatch(texts);
  }
}

let singleton: EmbeddingProvider | null = null;
let knowledgeProvider: EmbeddingProvider | null = null;

/**
 * Return the configured embedding provider. Centralize the choice here so the
 * rest of the codebase stays provider-agnostic. Query embeddings are cached
 * (CachingEmbeddingProvider) so repeated search/report/gap queries don't re-spend
 * the embed quota, on whichever endpoint serves them.
 */
export function getEmbeddingProvider(purpose: EmbeddingKeyPurpose = "EMBED"): EmbeddingProvider {
  if (purpose === "KNOWLEDGE_EMBED") {
    return knowledgeProvider ??= new CachingEmbeddingProvider(new RoutingEmbeddingProvider(new GeminiEmbeddingProvider(purpose)));
  }
  return singleton ??= new CachingEmbeddingProvider(new RoutingEmbeddingProvider());
}

/** A provider for one endpoint regardless of the active connection, for checking a connection before it is used. */
export function embeddingProviderFor(endpoint: EmbeddingEndpoint): EmbeddingProvider {
  return new OpenAiEmbeddingProvider(endpoint);
}
