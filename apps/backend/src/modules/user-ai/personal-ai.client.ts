import { logger } from "../../infrastructure/logger.js";
import type { AiProtocol, PersonalAiRuntime } from "./user-ai.runtime.js";
import { fetchPublicBytes } from "../../infrastructure/public-fetch.js";
import { providerJson } from "./provider-http.js";
import { AppError } from "../../common/exceptions/app-error.js";

type Tool = { name: string; description: string; parameters: object };
type GenerationOptions = { system?: string; temperature?: number; maxOutputTokens?: number };

export async function personalGenerate(config: PersonalAiRuntime, contents: unknown, options: GenerationOptions, tools?: readonly Tool[]) {
  if (config.provider === "gemini") {
    const result = await providerJson(`${config.baseUrl}/v1beta/models/${encodeURIComponent(config.model)}:generateContent`, config.apiKey, "gemini", {
      contents: typeof contents === "string" ? [{ role: "user", parts: [{ text: contents }] }] : contents,
      ...(options.system ? { systemInstruction: { parts: [{ text: options.system }] } } : {}),
      generationConfig: { temperature: options.temperature ?? 0.4, maxOutputTokens: options.maxOutputTokens ?? 1024 },
      ...(tools ? { tools: [{ functionDeclarations: tools }] } : {}),
    });
    return { ...result, text: result.candidates?.[0]?.content?.parts?.filter((part: { text?: string; thought?: boolean }) => part.text && !part.thought).map((part: { text: string }) => part.text).join("") ?? "" };
  }
  const messages = typeof contents === "string" ? [{ role: "user", content: contents }] : contents as object[];
  const result = await providerJson(`${config.baseUrl}/chat/completions`, config.apiKey, "openai-compatible", {
    model: config.model,
    messages: [...(options.system ? [{ role: "system", content: options.system }] : []), ...messages],
    ...(new URL(config.baseUrl).hostname === "api.openai.com" ? {} : { temperature: options.temperature ?? 0.4 }),
    [new URL(config.baseUrl).hostname === "api.openai.com" ? "max_completion_tokens" : "max_tokens"]: options.maxOutputTokens ?? 1024,
    ...(tools ? { tools: tools.map((tool) => ({ type: "function", function: tool })) } : {}),
  });
  const choice = result.choices?.[0];
  if (!choice?.message) {
    // Shape only (never content or credentials), so an empty answer from a gateway can be diagnosed.
    logger.warn({ model: config.model, keys: Object.keys(result ?? {}), choices: Array.isArray(result?.choices) ? result.choices.length : null, finishReason: choice?.finish_reason ?? null, providerError: typeof result?.error?.message === "string" ? result.error.message.slice(0, 300) : null, usage: result?.usage ?? null }, "AI provider returned no assistant message");
    throw AppError.serviceUnavailable("The AI provider returned an empty answer. Long tasks on slow reasoning models can hit the provider's own time limit: try again, or choose a faster model for this connection.");
  }
  const message = choice.message;
  return { text: typeof message.content === "string" ? message.content : "", message,
    candidates: [{ finishReason: choice.finish_reason === "length" ? "MAX_TOKENS" : "STOP" }] };
}

export async function personalOpenAiTools(config: PersonalAiRuntime, prompt: string, tools: readonly Tool[], executor: (call: { name: string; args: Record<string, unknown> }) => Promise<unknown>, options: GenerationOptions, maxTurns: number) {
  const messages: object[] = [{ role: "user", content: prompt }];
  for (let turn = 0; turn < maxTurns; turn++) {
    const result = await personalGenerate(config, messages, options, tools);
    if (result.candidates?.[0]?.finishReason === "MAX_TOKENS") return { truncated: true, text: "" };
    const calls = result.message?.tool_calls;
    if (!calls?.length) return { truncated: false, text: result.text };
    messages.push(result.message);
    for (const call of calls) {
      if (!tools.some((tool) => tool.name === call.function?.name)) throw AppError.serviceUnavailable("AI provider requested an unknown tool");
      let args: Record<string, unknown>;
      try { args = JSON.parse(call.function.arguments); if (!args || Array.isArray(args) || typeof args !== "object") throw new Error(); }
      catch { throw AppError.serviceUnavailable("AI provider returned invalid tool arguments"); }
      const output = await executor({ name: call.function.name, args });
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output) });
    }
  }
  return { truncated: true, text: "" };
}

/** The parts of a personal, agent or platform connection that an image request needs. */
export interface ImageConnection { provider: AiProtocol; baseUrl: string; readonly apiKey: string }

const IMAGE_TIMEOUT_MS = 180_000;
const IMAGE_MAX_BYTES = 16 * 1024 * 1024;

function sniffImageType(data: Buffer, fallback: string | null): string {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (data.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  if (fallback && /^image\/(png|jpeg|webp|gif)$/.test(fallback)) return fallback;
  throw AppError.serviceUnavailable("The AI provider did not return a supported image (PNG, JPEG, WebP or GIF)");
}

/** Reads a base64 string, a data: URI or a public HTTPS URL returned by an image endpoint. */
async function readImagePayload(value: { b64?: unknown; url?: unknown; mimeType?: unknown }) {
  if (typeof value.b64 === "string" && value.b64) {
    const data = Buffer.from(value.b64, "base64");
    return { data, mimeType: sniffImageType(data, typeof value.mimeType === "string" ? value.mimeType : null) };
  }
  if (typeof value.url === "string") {
    const dataUri = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(value.url);
    if (dataUri) {
      const data = Buffer.from(dataUri[2]!, "base64");
      return { data, mimeType: sniffImageType(data, dataUri[1]!.toLowerCase()) };
    }
    const fetched = await fetchPublicBytes(value.url, { accept: "image/*", maxBytes: IMAGE_MAX_BYTES, timeoutMs: 30_000 });
    return { data: fetched.data, mimeType: sniffImageType(fetched.data, fetched.contentType?.split(";")[0]?.trim() ?? null) };
  }
  throw AppError.serviceUnavailable("The AI provider returned no image");
}

/**
 * Generates one image on a connection: OpenAI-compatible gateways use POST {baseUrl}/images/generations, Gemini
 * connections use generateContent with image output. The key is only sent to the connection's own Base URL.
 */
export async function personalGenerateImage(config: ImageConnection, prompt: string, model: string): Promise<{ mimeType: string; data: Buffer }> {
  if (config.provider === "gemini") {
    const result = await providerJson(`${config.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, config.apiKey, "gemini", {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"] },
    }, IMAGE_TIMEOUT_MS, IMAGE_MAX_BYTES);
    const part = result.candidates?.[0]?.content?.parts?.find((item: { inlineData?: { data?: string } }) => item.inlineData?.data);
    return readImagePayload({ b64: part?.inlineData?.data, mimeType: part?.inlineData?.mimeType });
  }
  const result = await providerJson(`${config.baseUrl}/images/generations`, config.apiKey, "openai-compatible", {
    model, prompt, n: 1, size: "1024x1024",
    // DALL-E answers with a short-lived URL unless asked for base64; gpt-image models always return base64.
    ...(/^dall-e/i.test(model) ? { response_format: "b64_json" } : {}),
  }, IMAGE_TIMEOUT_MS, IMAGE_MAX_BYTES);
  const item = Array.isArray(result?.data) ? result.data[0] : undefined;
  if (!item) {
    logger.warn({ model, keys: Object.keys(result ?? {}), providerError: typeof result?.error?.message === "string" ? result.error.message.slice(0, 300) : null }, "AI provider returned no image");
  }
  return readImagePayload({ b64: item?.b64_json, url: item?.url });
}
