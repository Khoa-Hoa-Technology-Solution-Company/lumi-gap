import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { generate, fallbackEnv } = vi.hoisted(() => ({
  generate: vi.fn(),
  fallbackEnv: { GEMINI_API_KEY: "test", GEMINI_MODEL_FAST: "test-model", GEMINI_MODEL_DEEP: "test-model", GEMINI_MODEL_FALLBACK: undefined as string | undefined },
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class { models = { generateContent: generate }; },
}));
vi.mock("../../../config/env.js", () => ({ env: fallbackEnv }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
import { generateJSON, generateText, generateWithTools, LlmQuotaError, LlmTruncationError, LlmUnavailableError } from "../gemini.client.js";

beforeEach(() => { generate.mockReset(); fallbackEnv.GEMINI_MODEL_FALLBACK = undefined; });
afterEach(() => vi.useRealTimers());

describe("Gemini generation recovery", () => {
  it("recovers from temporary overload with bounded retries", async () => {
    vi.useFakeTimers();
    generate.mockRejectedValueOnce({ status: 503 }).mockRejectedValueOnce({ status: 503 })
      .mockResolvedValue({ text: "Recovered", candidates: [{ finishReason: "STOP" }] });
    const assertion = expect(generateText("Evidence")).resolves.toBe("Recovered");
    await vi.runAllTimersAsync();
    await assertion;
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it("stops after three unsuccessful attempts and reports the overload as 503", async () => {
    vi.useFakeTimers();
    generate.mockRejectedValue({ status: 503, message: "This model is currently experiencing high demand." });
    const assertion = expect(generateText("Evidence")).rejects.toMatchObject({ name: "LlmUnavailableError", statusCode: 503, code: "LLM_UNAVAILABLE", providerStatus: 503 });
    await vi.runAllTimersAsync();
    await assertion;
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it.each([500, 502, 504])("reports a provider %i as 503 without retrying it", async (status) => {
    generate.mockRejectedValue({ status });
    await expect(generateText("Evidence")).rejects.toBeInstanceOf(LlmUnavailableError);
    expect(generate).toHaveBeenCalledOnce();
  });

  it("reports provider overload during a tool-calling run as 503 after bounded retries", async () => {
    vi.useFakeTimers();
    generate.mockRejectedValue({ status: 503 });
    const assertion = expect(generateWithTools("Evidence", [], async () => null, { maxTurns: 2, maxOutputTokens: 100 })).rejects.toMatchObject({ statusCode: 503, code: "LLM_UNAVAILABLE" });
    await vi.runAllTimersAsync();
    await assertion;
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it("retries an overloaded turn of a tool-calling run without re-running finished tools", async () => {
    vi.useFakeTimers();
    const executor = vi.fn().mockResolvedValue({ count: 42 });
    generate
      .mockResolvedValueOnce({ candidates: [{ finishReason: "STOP", content: { parts: [{ functionCall: { name: "count_papers", args: { topic: "x" } } }] } }] })
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValue({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "42 papers" }] } }] });
    const assertion = expect(generateWithTools("Evidence", [], executor, { maxTurns: 3, maxOutputTokens: 100 })).resolves.toBe("42 papers");
    await vi.runAllTimersAsync();
    await assertion;
    expect(generate).toHaveBeenCalledTimes(3);
    expect(executor).toHaveBeenCalledOnce();
  });

  it("requests native Gemini JSON for structured workflows", async () => {
    generate.mockResolvedValueOnce({ text: '{"finding":"Cited result"}' });

    const responseJsonSchema = { type: "object", properties: { finding: { type: "string" } } };
    await expect(generateJSON("Summarize evidence", { responseJsonSchema })).resolves.toEqual({ finding: "Cited result" });
    expect(generate.mock.calls[0][0].config).toMatchObject({ responseMimeType: "application/json", responseJsonSchema });
  });

  it("uses the configured fallback after the primary generation is unavailable", async () => {
    fallbackEnv.GEMINI_MODEL_FALLBACK = "fallback-model";
    generate.mockRejectedValueOnce({ status: 502 }).mockResolvedValueOnce({ text: "Recovered" });

    await expect(generateText("Evidence")).resolves.toBe("Recovered");
    expect(generate.mock.calls.map(([request]) => request.model)).toEqual(["test-model", "fallback-model"]);
  });

  it("keeps the fallback model throughout a tool-calling run", async () => {
    fallbackEnv.GEMINI_MODEL_FALLBACK = "fallback-model";
    const executor = vi.fn().mockResolvedValue({ count: 42 });
    generate.mockRejectedValueOnce({ status: 502 })
      .mockResolvedValueOnce({ candidates: [{ content: { parts: [{ functionCall: { name: "count_papers" } }] } }] })
      .mockResolvedValueOnce({ candidates: [{ content: { parts: [{ text: "42 papers" }] } }] });

    await expect(generateWithTools("Evidence", [], executor, { maxTurns: 2 })).resolves.toBe("42 papers");
    expect(generate.mock.calls.map(([request]) => request.model)).toEqual(["test-model", "fallback-model", "fallback-model"]);
    expect(executor).toHaveBeenCalledOnce();
  });

  it("does not switch models after an earlier tool turn succeeded", async () => {
    fallbackEnv.GEMINI_MODEL_FALLBACK = "fallback-model";
    const executor = vi.fn().mockResolvedValue({ count: 42 });
    generate.mockResolvedValueOnce({ candidates: [{ content: { parts: [{ functionCall: { name: "count_papers" } }] } }] })
      .mockRejectedValueOnce({ status: 502 });

    await expect(generateWithTools("Evidence", [], executor, { maxTurns: 2 })).rejects.toBeInstanceOf(LlmUnavailableError);
    expect(generate.mock.calls.map(([request]) => request.model)).toEqual(["test-model", "test-model"]);
    expect(executor).toHaveBeenCalledOnce();
  });

  it("honors the provider's retry delay for a per-minute quota", async () => {
    vi.useFakeTimers();
    generate.mockRejectedValueOnce({ status: 429, message: JSON.stringify({ error: { details: [
      { violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier", quotaValue: "5" }] },
      { retryDelay: "20s" },
    ] } }) }).mockResolvedValue({ text: "Recovered", candidates: [{ finishReason: "STOP" }] });
    const result = generateText("Evidence");
    const assertion = expect(result).resolves.toBe("Recovered");
    await vi.advanceTimersByTimeAsync(20000);
    expect(generate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it.each([
    { status: 404, message: "Model no longer available" },
    { status: 429, message: "You exceeded your current quota" },
  ])("does not retry permanent model or quota errors ($status)", async (error) => {
    generate.mockRejectedValue(error);
    await expect(generateText("Evidence")).rejects.toBe(error);
    expect(generate).toHaveBeenCalledOnce();
  });

  it.each([
    { quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "20" },
    { quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier", quotaValue: "0" },
  ])("surfaces exhausted quota without SDK JSON or worker retries ($quotaValue)", async (violation) => {
    generate.mockRejectedValue({ status: 429, message: JSON.stringify({ error: { details: [
      { violations: [violation] }, { retryDelay: "52783s" },
    ] } }) });
    const error = await generateText("Evidence").catch((err: unknown) => err);
    expect(error).toBeInstanceOf(LlmQuotaError);
    expect(error).toMatchObject({ statusCode: 429, code: "LLM_QUOTA_EXHAUSTED", nonRetryable: true });
    expect((error as Error).message).toContain("project with available quota");
    expect((error as Error).message).not.toContain("violations");
    expect(generate).toHaveBeenCalledOnce();
  });

  it("keeps truncated content non-retryable", async () => {
    generate.mockResolvedValue({ text: '{"partial":', candidates: [{ finishReason: "MAX_TOKENS" }] });
    await expect(generateText("Evidence")).rejects.toBeInstanceOf(LlmTruncationError);
    expect(generate).toHaveBeenCalledOnce();
  });
});
