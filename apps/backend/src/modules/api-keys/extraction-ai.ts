import { createHash } from "node:crypto";
import { logger } from "../../infrastructure/logger.js";
import { AiProviderHttpError } from "../user-ai/provider-http.js";
import { personalAiRuntime, withAiRuntime, type PersonalAiRuntime } from "../user-ai/user-ai.runtime.js";
import { readyApiKeys, refreshApiKeys, reportApiKeyFailure, reportApiKeySuccess, type ApiKeyFailure, type SelectedApiKey } from "./api-key-pool.js";

/** An endpoint that does not answer (the machine is off, the tunnel is down) is tried again after this. */
const UNREACHABLE_COOLDOWN_MS = 5 * 60_000;
/** An endpoint that refuses for quota with no retry delay is tried again after this. */
const QUOTA_COOLDOWN_MS = 15 * 60_000;

/**
 * The model answered, but the answer had nothing usable in it (wrong shape, every field empty). Small/local models do
 * this on some papers. The endpoint is still healthy, so it is not penalised, but the paper moves on to the next
 * endpoint (or Gemini) instead of failing: with temperature 0 the same endpoint would return the same answer again.
 */
export class UnusableExtractionOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnusableExtractionOutputError";
  }
}

/**
 * Whether an error from an OPENAI_COMPATIBLE endpoint means the endpoint itself cannot serve extraction now, so the
 * paper should move to the next endpoint (or Gemini). Anything else (bad output, a slow answer) is about the paper.
 */
export function classifyEndpointError(error: unknown): ApiKeyFailure | null {
  if (error instanceof AiProviderHttpError) {
    if (error.status === 401 || error.status === 403) return { kind: "INVALID", reason: `The endpoint rejected the key (${error.status}).` };
    if (error.status === 404) return { kind: "INVALID", reason: "The endpoint or the model was not found (404). Check the base URL and the model name." };
    if (error.status === 429 && error.nonRetryable) return { kind: "COOLDOWN", reason: "The endpoint refused for quota or rate limit (429).", cooldownMs: QUOTA_COOLDOWN_MS };
    return null;
  }
  const message = error instanceof Error ? error.message : "";
  // Messages from provider-http.ts: the endpoint cannot be reached, or the server settings do not allow it.
  if (/^Could not connect to the AI provider|hostname could not be resolved/.test(message)) {
    return { kind: "COOLDOWN", reason: `The endpoint could not be reached: ${message}`, cooldownMs: UNREACHABLE_COOLDOWN_MS };
  }
  if (/^Use HTTPS for public AI endpoints|private or reserved network/.test(message)) return { kind: "INVALID", reason: message };
  return null;
}

function runtimeFor(key: SelectedApiKey): PersonalAiRuntime {
  const endpoint = key.endpoint!;
  return {
    id: key.id!, userId: "platform-extraction", provider: "openai-compatible", baseUrl: endpoint.baseUrl, model: endpoint.model,
    get apiKey() { return key.secret; },
    // Extraction output depends on the model behind the endpoint, not on which key reached it.
    cacheNamespace: `extraction-endpoint:${createHash("sha256").update(`${endpoint.baseUrl}\n${endpoint.model}`).digest("hex").slice(0, 16)}`,
  };
}

/**
 * Runs one paper's extraction on an OPENAI_COMPATIBLE endpoint from the key pool, when there is one:
 * - a user's own AI connection (a job they started) still wins;
 * - endpoints are tried by priority; one that rejects the key, is missing the model or cannot be reached is taken out
 *   of rotation (like any pool key) and the paper is retried on the next one;
 * - with no usable endpoint, the paper runs as before (platform AI connection or the Gemini key pool).
 * Only the LLM calls move: embeddings inside `operation` always use the Gemini key pool.
 */
export async function withExtractionAi<T>(operation: () => Promise<T>): Promise<T> {
  if (personalAiRuntime()) return operation();
  await refreshApiKeys();
  const tried = new Set<string>();
  for (;;) {
    const key = readyApiKeys("OPENAI_COMPATIBLE").find((candidate) => candidate.endpoint && !tried.has(candidate.id!));
    if (!key) return operation();
    tried.add(key.id!);
    try {
      const result = await withAiRuntime(runtimeFor(key), operation);
      reportApiKeySuccess(key);
      return result;
    } catch (error) {
      if (error instanceof UnusableExtractionOutputError) {
        logger.warn({ keyId: key.id, reason: error.message }, "extraction endpoint returned unusable output; retrying the paper on the next endpoint or Gemini");
        continue;
      }
      const failure = classifyEndpointError(error);
      if (!failure) throw error;
      reportApiKeyFailure("OPENAI_COMPATIBLE", key, failure);
      logger.warn({ keyId: key.id, kind: failure.kind }, "extraction endpoint unavailable; retrying the paper on the next endpoint or Gemini");
    }
  }
}
