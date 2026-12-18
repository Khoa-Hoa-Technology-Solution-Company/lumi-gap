import { GoogleGenAI } from "@google/genai";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { aiModel, personalAiRuntime, resolveAiConnection } from "../user-ai/user-ai.runtime.js";
import { refreshPlatformAi } from "../user-ai/platform-ai.runtime.js";
import { personalGenerate, personalGenerateImage, personalOpenAiTools } from "../user-ai/personal-ai.client.js";
import { apiKeyPoolSpreads, msUntilApiKeyReady, withApiKey, type ApiKeyPurpose, type EmbeddingKeyPurpose } from "../api-keys/api-key-pool.js";
import { classifyGeminiKeyError, geminiRateLimitMs } from "../api-keys/api-key-errors.js";

/**
 * Thin singleton wrapper around the Google GenAI SDK.
 *
 * Use `GEMINI_MODEL_FAST` for high-volume cheap calls (summary, scoring) and
 * `GEMINI_MODEL_DEEP` for low-volume high-quality calls (report, gap analysis).
 *
 * Always go through `generateText` / `generateJSON` so retries, logging, and
 * future cost tracking live in one place.
 *
 * The platform key comes from the admin-managed key pool (Admin → API Keys), falling back to GEMINI_API_KEY. When
 * Gemini rejects a key (invalid, billing, daily quota) the call is repeated with the next key, so one bad key does
 * not stop reports, analysis or embeddings.
 */
const clients = new Map<string, GoogleGenAI>();
function clientFor(apiKey: string): GoogleGenAI {
  let client = clients.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({ apiKey, httpOptions: { baseUrl: env.GEMINI_BASE_URL } });
    clients.set(apiKey, client);
  }
  return client;
}

/** Runs a Gemini SDK call with the platform key pool, rotating to the next key when Gemini rejects one. */
export function withGeminiKey<T>(call: (client: GoogleGenAI) => Promise<T>, purpose: ApiKeyPurpose = "GENERATE"): Promise<T> {
  return withApiKey("GEMINI", (key) => call(clientFor(key.secret)), classifyGeminiKeyError, geminiRateLimitMs, purpose);
}

type GeminiModels = GoogleGenAI["models"];
/** SDK-shaped client over the key pool; every call picks the current key and fails over like `withGeminiKey`. */
const client = {
  models: {
    generateContent: (params: Parameters<GeminiModels["generateContent"]>[0]) => withGeminiKey((c) => c.models.generateContent(params)),
    embedContent: (params: Parameters<GeminiModels["embedContent"]>[0], purpose: EmbeddingKeyPurpose = "EMBED") =>
      withGeminiKey((c) => c.models.embedContent(params), purpose),
  },
};

function exhaustedQuota(error: unknown, model: string): LlmQuotaError | undefined {
  const providerError = (error ?? {}) as { status?: number; message?: string };
  if (providerError.status !== 429) return undefined;
  try {
    const body = JSON.parse(providerError.message ?? "") as {
      error?: { details?: Array<{ retryDelay?: string; violations?: Array<{ quotaId?: string; quotaValue?: string }> }> };
    };
    const details = body.error?.details ?? [];
    const violations = details.flatMap((detail) => detail.violations ?? []);
    const zeroQuota = violations.some((violation) => violation.quotaValue === "0");
    const dailyQuota = violations.some((violation) => /PerDay|Daily|PerMonth/i.test(violation.quotaId ?? ""));
    if (!zeroQuota && !dailyQuota) return undefined;
    const seconds = Number.parseFloat(details.find((detail) => detail.retryDelay)?.retryDelay ?? "");
    const wait = Number.isFinite(seconds) && seconds > 0 ? ` (about ${Math.ceil(seconds / 3600)} hours)` : "";
    return new LlmQuotaError(zeroQuota
      ? `Gemini quota is unavailable for ${model}. Configure an API key from a project with available quota or enable billing.`
      : `Gemini daily or monthly quota is exhausted for ${model}. Retry after the quota resets${wait}, or configure an API key from a project with available quota.`);
  } catch { return undefined; }
}

/** Quota that cannot recover during this job; safe to display in HTTP and index errors. */
export class LlmQuotaError extends AppError {
  readonly nonRetryable = true;
  constructor(message: string) {
    super(429, "LLM_QUOTA_EXHAUSTED", message);
    this.name = "LlmQuotaError";
  }
}

/**
 * Every Gemini key (pool and env) was rejected as expired or invalid: a server configuration problem that fails every
 * call the same way until an admin fixes the keys. Batch workers stop on it instead of failing item after item.
 */
export class LlmKeysUnavailableError extends AppError {
  constructor(message = "AI service is unavailable (every Gemini API key is expired or invalid). Check Admin → API Keys or GEMINI_API_KEY.") {
    super(503, "SERVICE_UNAVAILABLE", message);
    this.name = "LlmKeysUnavailableError";
  }
}

/**
 * The provider is overloaded or failing on its side (HTTP 500/502/503/504) and our retries did not get through.
 * Shown as 503 with a "try again" message instead of an internal error. Not marked nonRetryable: a BullMQ
 * job may succeed on its next attempt.
 */
export class LlmUnavailableError extends AppError {
  constructor(model: string, readonly providerStatus: number) {
    super(503, "LLM_UNAVAILABLE", `The AI model (${model}) is temporarily overloaded or unavailable. Please try again in a minute.`);
    this.name = "LlmUnavailableError";
  }
}

const PROVIDER_UNAVAILABLE_STATUSES = new Set([500, 502, 503, 504]);

/** Provider SDK error after retries → a displayable AppError when it is a quota or availability failure; else unchanged. */
function toProviderError(error: unknown, model: string): unknown {
  if (error instanceof AppError) return error;
  const quotaError = exhaustedQuota(error, model);
  if (quotaError) return quotaError;
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && PROVIDER_UNAVAILABLE_STATUSES.has(status) ? new LlmUnavailableError(model, status) : error;
}

function generationRetryDelay(error: unknown, attempt: number): number | undefined {
  const providerError = (error ?? {}) as { status?: number; message?: string; retryDelayMs?: number; nonRetryable?: boolean };
  if (providerError.nonRetryable) return undefined;
  const backoff = 1000 * 2 ** attempt;
  if (providerError.status === 503) return backoff;
  if (providerError.status !== 429) return undefined;
  if (providerError.retryDelayMs !== undefined) return Math.max(backoff, providerError.retryDelayMs);
  // A per-minute limit can recover within a request; a daily/zero quota cannot.
  try {
    const body = JSON.parse(providerError.message ?? "") as {
      error?: { details?: Array<{ retryDelay?: string; violations?: Array<{ quotaId?: string; quotaValue?: string }> }> };
    };
    const details = body.error?.details ?? [];
    const violations = details.flatMap((detail) => detail.violations ?? []);
    if (violations.some((violation) => /PerDay|Daily|PerMonth/i.test(violation.quotaId ?? "") || violation.quotaValue === "0")) return undefined;
    if (violations.some((violation) => /PerMinute|PerSecond/i.test(violation.quotaId ?? ""))) {
      const retrySeconds = Number.parseFloat(details.find((detail) => detail.retryDelay)?.retryDelay ?? "");
      if (!Number.isFinite(retrySeconds)) return undefined;
      const delay = Math.ceil(retrySeconds * 1000) + 1000;
      // A spread key pool already moved past every resting key: wait only until the first is ready again.
      if (apiKeyPoolSpreads() && !personalAiRuntime()) return Math.max(1000, Math.min(delay, msUntilApiKeyReady("GEMINI", "GENERATE") + 500));
      return delay <= 60000 ? Math.max(backoff, delay) : undefined;
    }
  } catch { /* Older provider errors may contain only a message. */ }
  const message = String(providerError.message ?? error).toLowerCase();
  return /quota exceeded|exceeded your current quota|free_tier_requests|resource_exhausted/.test(message) ? undefined : backoff;
}

/**
 * Runs one model call, retrying overload (503) and per-minute rate limits (429) up to twice with backoff.
 * Quota exhaustion and other errors fail at once, converted to a displayable AppError where possible.
 */
async function withGenerationRetry<T>(model: string, call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const quotaError = exhaustedQuota(error, model);
      if (quotaError) throw quotaError;
      const delayMs = generationRetryDelay(error, attempt);
      if (attempt >= 2 || delayMs === undefined) throw toProviderError(error, model);
      logger.warn({ model, attempt: attempt + 1, delayMs }, "gemini temporarily unavailable; retrying");
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function generatePlatformText<T>(model: string, call: (selectedModel: string) => Promise<T>, allowFallback = true) {
  try {
    return { model, result: await withGenerationRetry(model, () => call(model)) };
  } catch (error) {
    const fallback = env.GEMINI_MODEL_FALLBACK;
    if (!allowFallback || !fallback || fallback === model || !(error instanceof LlmUnavailableError)) throw error;
    logger.warn({ model, fallback, providerStatus: error.providerStatus }, "using the configured Gemini fallback model");
    return { model: fallback, result: await withGenerationRetry(fallback, () => call(fallback)) };
  }
}

export interface GenerateOptions {
  /** Override the default model. Default: GEMINI_MODEL_FAST. */
  model?: string;
  /** System instruction prepended to the prompt. */
  system?: string;
  /** 0..2 — lower = deterministic. Default 0.4. */
  temperature?: number;
  /** Max output tokens. Default 1024. */
  maxOutputTokens?: number;
  /** Enable native JSON output on the platform Gemini connection. */
  responseMimeType?: "application/json";
  /** Optional application schema for a native JSON response. */
  responseJsonSchema?: object;
}

/**
 * Thrown when generation stops because the output hit maxOutputTokens.
 * Retrying with the same budget can never succeed — callers (BullMQ workers)
 * should treat this as non-retryable and fail fast instead of burning quota.
 */
export class LlmTruncationError extends Error {
  readonly nonRetryable = true;
  constructor(model: string, maxOutputTokens: number) {
    super(`Gemini output truncated at MAX_TOKENS (model=${model}, budget=${maxOutputTokens})`);
    this.name = "LlmTruncationError";
  }
}

/**
 * Thrown when the model returns content that is structurally invalid and will
 * not self-heal on retry — unparseable JSON, malformed report shape, or an
 * out-of-range citation. Marked non-retryable so BullMQ workers fail fast
 * instead of burning 5× the (paid, rate-limited) Gemini quota on a hopeless retry.
 */
export class LlmContentError extends Error {
  readonly nonRetryable = true;
  constructor(message: string) {
    super(message);
    this.name = "LlmContentError";
  }
}

export async function generateText(prompt: string, opts: GenerateOptions = {}): Promise<string> {
  await refreshPlatformAi();
  let model = personalAiRuntime()?.model ?? opts.model ?? aiModel();
  // Personal connection, else the admin's platform connection; null = env Gemini key through the SDK.
  const personal = resolveAiConnection(model);
  const maxOutputTokens = opts.maxOutputTokens ?? 1024;
  const t0 = Date.now();
  try {
    const request = {
      model,
      contents: prompt,
      config: {
        systemInstruction: opts.system,
        temperature: opts.temperature ?? 0.4,
        maxOutputTokens,
        responseMimeType: opts.responseMimeType,
        responseJsonSchema: opts.responseJsonSchema,
        httpOptions: { timeout: 60000 },
      },
    };
    const generation = personal
      ? { model, result: await withGenerationRetry(model, () => personalGenerate(personal, prompt, { ...opts, maxOutputTokens })) }
      : await generatePlatformText(model, selectedModel => client.models.generateContent({ ...request, model: selectedModel }));
    model = generation.model;
    const result = generation.result;
    // result.text silently returns the PARTIAL text when the model ran out of
    // output budget — detect and fail fast rather than hand back broken JSON.
    const finishReason = String(result.candidates?.[0]?.finishReason ?? "");
    if (finishReason === "MAX_TOKENS") {
      logger.error({ model, maxOutputTokens }, "gemini output truncated at MAX_TOKENS");
      throw new LlmTruncationError(model, maxOutputTokens);
    }
    const text = result.text ?? "";
    logger.debug({ model, ms: Date.now() - t0, chars: text.length }, "gemini.text");
    return text;
  } catch (err) {
    if (!(err instanceof LlmTruncationError)) logger.error({ err, model }, "gemini.text failed");
    throw err;
  }
}

/** Generate and parse JSON. Adds an explicit instruction to return JSON only. */
export async function generateJSON<T = unknown>(
  prompt: string,
  opts: GenerateOptions = {},
): Promise<T> {
  const raw = await generateText(prompt, {
    ...opts,
    responseMimeType: "application/json",
    system: [
      opts.system ?? "",
      "Return ONLY valid JSON. No markdown fences, no commentary.",
    ]
      .filter(Boolean)
      .join("\n"),
  });
  try {
    return JSON.parse(stripJsonFence(raw)) as T;
  } catch {
    // Non-JSON output won't become valid by retrying the same call — fail fast.
    throw new LlmContentError("LLM returned non-JSON output");
  }
}

export interface GeneratedImage { mimeType: string; data: Buffer }

/**
 * Generates one image. Inside a connection (personal, agent or platform) the image goes to that connection: an
 * OpenAI-compatible gateway uses /images/generations with AI_IMAGE_MODEL, a Gemini connection uses GEMINI_IMAGE_MODEL.
 * Without one, the Gemini key pool and GEMINI_IMAGE_MODEL are used. Callers must treat a failure as optional (the
 * content can be published without an illustration).
 */
export async function generateImage(prompt: string, opts: { model?: string; timeoutMs?: number } = {}): Promise<GeneratedImage> {
  const connection = resolveAiConnection(opts.model ?? "");
  if (connection) {
    const model = opts.model || (connection.provider === "gemini" ? env.GEMINI_IMAGE_MODEL : env.AI_IMAGE_MODEL);
    const t0 = Date.now();
    const image = await personalGenerateImage(connection, prompt, model);
    logger.debug({ model, provider: connection.provider, ms: Date.now() - t0, bytes: image.data.length }, "ai.image");
    return image;
  }
  const model = opts.model || env.GEMINI_IMAGE_MODEL;
  const t0 = Date.now();
  const result = await withGenerationRetry(model, () => client.models.generateContent({
    model,
    contents: prompt,
    config: { responseModalities: ["IMAGE"], httpOptions: { timeout: opts.timeoutMs ?? 90_000 } },
  }));
  const part = result.candidates?.[0]?.content?.parts?.find((item) => item.inlineData?.data);
  if (!part?.inlineData?.data) throw new LlmContentError(`Image model ${model} returned no image`);
  const mimeType = part.inlineData.mimeType ?? "image/png";
  const data = Buffer.from(part.inlineData.data, "base64");
  logger.debug({ model, ms: Date.now() - t0, bytes: data.length }, "gemini.image");
  return { mimeType, data };
}

function stripJsonFence(s: string): string {
  return s
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
}

/**
 * Multi-turn function-calling loop.
 * Returns final text from Gemini after it finishes calling tools.
 * Throws LlmTruncationError (nonRetryable) if maxTurns exceeded.
 */
export async function generateWithTools(
  prompt: string,
  tools: ReadonlyArray<{ name: string; description: string; parameters: object }>,
  executor: (call: { name: string; args: Record<string, unknown> }) => Promise<unknown>,
  opts: GenerateOptions & { maxTurns?: number } = {},
): Promise<string> {
  await refreshPlatformAi();
  let model = personalAiRuntime()?.model ?? opts.model ?? aiModel("deep");
  const personal = resolveAiConnection(model);
  const maxOutputTokens = opts.maxOutputTokens ?? env.DEEP_ANALYSIS_MAX_OUTPUT_TOKENS;
  const maxTurns = opts.maxTurns ?? env.DEEP_ANALYSIS_MAX_TURNS;

  if (personal?.provider === "openai-compatible") {
    const result = await personalOpenAiTools(personal, prompt, tools, executor, { ...opts, maxOutputTokens }, maxTurns);
    if (result.truncated) throw new LlmTruncationError(model, maxOutputTokens);
    return result.text;
  }

  type Part = { text?: string; functionCall?: unknown; functionResponse?: unknown };
  type Turn = { role: string; parts: Part[] };

  const history: Turn[] = [{ role: "user", parts: [{ text: prompt }] }];

  for (let turn = 0; turn < maxTurns; turn++) {
    // Keep one Gemini model after the first turn: its function calls may contain model-specific thought signatures.
    const generation = personal
      ? { model, result: await withGenerationRetry(model, () => personalGenerate(personal, history, { ...opts, maxOutputTokens }, tools)) }
      : await generatePlatformText(model, selectedModel => client.models.generateContent({
        model: selectedModel,
        contents: history as unknown as Parameters<typeof client.models.generateContent>[0]["contents"],
        config: {
          systemInstruction: opts.system,
          temperature: opts.temperature ?? 0.3,
          maxOutputTokens,
          tools: [{ functionDeclarations: tools as unknown as object[] }],
        },
      }), turn === 0);
    model = generation.model;
    const result = generation.result;

    const finishReason = String(result.candidates?.[0]?.finishReason ?? "");
    if (finishReason === "MAX_TOKENS") {
      logger.error({ model, maxOutputTokens, turn }, "gemini output truncated (deepAnalysis)");
      throw new LlmTruncationError(model, maxOutputTokens);
    }

    const parts = (result.candidates?.[0]?.content?.parts ?? []) as Part[];
    const fnCalls = parts.filter((p) => p.functionCall);
    const textContent = parts.filter((p) => p.text).map((p) => p.text as string).join("");

    history.push({ role: "model", parts });

    if (fnCalls.length === 0) {
      logger.debug({ model, turns: turn + 1, chars: textContent.length }, "gemini.tools done");
      return textContent;
    }

    const toolResults = await Promise.all(
      fnCalls.map(async (p) => {
        const fc = p.functionCall as { name: string; args?: Record<string, unknown> };
        const output = await executor({ name: fc.name, args: fc.args ?? {} });
        return { name: fc.name, response: { output } };
      }),
    );

    history.push({
      role: "user",
      parts: toolResults.map((r) => ({ functionResponse: r })),
    });
  }

  logger.error({ model, maxTurns }, "generateWithTools: maxTurns exhausted");
  throw new LlmTruncationError(model, maxOutputTokens);
}

export { client as geminiClient };

/**
 * Checks one key outside the pool (Admin → API Keys → Test): an embedding with GEMINI_EMBEDDING_MODEL and a one-token
 * generation with GEMINI_MODEL_FAST. Dedicated Knowledge embeddings keys only need the embedding probe.
 */
export async function probeGeminiKey(apiKey: string, embeddingOnly = false): Promise<void> {
  const probe = new GoogleGenAI({ apiKey, httpOptions: { baseUrl: env.GEMINI_BASE_URL, timeout: 20_000 } });
  await probe.models.embedContent({ model: env.GEMINI_EMBEDDING_MODEL, contents: "ping", config: { outputDimensionality: env.GEMINI_EMBEDDING_DIMENSIONS } });
  if (!embeddingOnly) {
    await probe.models.generateContent({ model: env.GEMINI_MODEL_FAST, contents: "ping", config: { maxOutputTokens: 1 } });
  }
}
