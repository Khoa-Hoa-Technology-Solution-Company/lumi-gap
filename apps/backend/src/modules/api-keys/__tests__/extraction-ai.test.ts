import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  env: { GEMINI_API_KEY: "env-gemini", OPENALEX_API_KEY: undefined, API_KEY_POOL_STRATEGY: "failover", AI_PROVIDER_TIMEOUT_MS: 1000 },
}));
vi.mock("../../../config/env.js", () => ({ env: mocks.env }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({ platformApiKey: { findMany: mocks.findMany, updateMany: mocks.updateMany } }) }));
vi.mock("../../user-ai/user-ai.crypto.js", () => ({ decryptAiKey: (value: string) => value }));
vi.mock("../../user-ai/platform-ai.runtime.js", () => ({ platformAiRuntime: () => null, refreshPlatformAi: async () => null }));

import { resetApiKeyPoolForTests } from "../api-key-pool.js";
import { classifyEndpointError, UnusableExtractionOutputError, withExtractionAi } from "../extraction-ai.js";
import { AiProviderHttpError } from "../../user-ai/provider-http.js";
import { personalAiRuntime, withAiRuntime } from "../../user-ai/user-ai.runtime.js";
import { AppError } from "../../../common/exceptions/app-error.js";

const endpoint = (id: string, priority: number, extra: Record<string, unknown> = {}) => ({
  id, provider: "OPENAI_COMPATIBLE", priority, purpose: "ALL", baseUrl: `http://localhost:1234/v1/${id}`, model: `model-${id}`,
  encryptedKey: `secret-${id}`, cooldownUntil: null, invalidAt: null, updatedAt: new Date(0), ...extra,
});
const gemini = { id: "g", provider: "GEMINI", priority: 1, purpose: "ALL", baseUrl: null, model: null, encryptedKey: "g", cooldownUntil: null, invalidAt: null, updatedAt: new Date(0) };

/** What the extraction saw: the connection it ran on (null = Gemini/platform default). */
const seen = () => personalAiRuntime() ? { model: personalAiRuntime()!.model, key: personalAiRuntime()!.apiKey } : null;

beforeEach(() => {
  resetApiKeyPoolForTests();
  mocks.findMany.mockReset();
  mocks.updateMany.mockReset().mockResolvedValue({ count: 1 });
});

describe("withExtractionAi", () => {
  it("runs the extraction on the highest-priority endpoint", async () => {
    mocks.findMany.mockResolvedValue([gemini, endpoint("b", 2), endpoint("a", 1)].sort((x, y) => x.priority - y.priority));
    await expect(withExtractionAi(async () => seen())).resolves.toEqual({ model: "model-a", key: "secret-a" });
  });

  it("runs as before (Gemini) when no endpoint is in the pool", async () => {
    mocks.findMany.mockResolvedValue([gemini]);
    await expect(withExtractionAi(async () => seen())).resolves.toBeNull();
  });

  it("moves the paper to the next endpoint, then to Gemini, when endpoints cannot serve it", async () => {
    mocks.findMany.mockResolvedValue([endpoint("a", 1), endpoint("b", 2)]);
    const runs: Array<ReturnType<typeof seen>> = [];
    const result = await withExtractionAi(async () => {
      const connection = seen();
      runs.push(connection);
      if (connection?.model === "model-a") throw new AiProviderHttpError(401);
      if (connection?.model === "model-b") throw AppError.serviceUnavailable("Could not connect to the AI provider. Check the Base URL or try again later.");
      return "done on gemini";
    });
    expect(result).toBe("done on gemini");
    expect(runs).toEqual([{ model: "model-a", key: "secret-a" }, { model: "model-b", key: "secret-b" }, null]);
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "a" }, data: expect.objectContaining({ invalidAt: expect.any(Date) }) }));
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "b" }, data: expect.objectContaining({ cooldownUntil: expect.any(Date) }) }));
  });

  it("does not retry a failure that is about the paper", async () => {
    mocks.findMany.mockResolvedValue([endpoint("a", 1), endpoint("b", 2)]);
    const operation = vi.fn(async () => { throw new Error("Knowledge extraction returned no content"); });
    await expect(withExtractionAi(operation)).rejects.toThrow("no content");
    expect(operation).toHaveBeenCalledTimes(1);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("moves the paper on, without penalising the endpoint, when the endpoint returns unusable output", async () => {
    mocks.findMany.mockResolvedValue([endpoint("a", 1)]);
    const runs: Array<ReturnType<typeof seen>> = [];
    const result = await withExtractionAi(async () => {
      runs.push(seen());
      if (seen()) throw new UnusableExtractionOutputError("Knowledge extraction returned no content");
      return "done on gemini";
    });
    expect(result).toBe("done on gemini");
    expect(runs).toEqual([{ model: "model-a", key: "secret-a" }, null]);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("keeps a user's own AI connection for a job they started", async () => {
    mocks.findMany.mockResolvedValue([endpoint("a", 1)]);
    const own = { id: "c", userId: "u", provider: "gemini" as const, baseUrl: "https://example.test", model: "own-model", apiKey: "own", cacheNamespace: "u" };
    await expect(withAiRuntime(own, () => withExtractionAi(async () => seen()))).resolves.toEqual({ model: "own-model", key: "own" });
  });
});

describe("classifyEndpointError", () => {
  it("separates endpoint failures from per-paper failures", () => {
    expect(classifyEndpointError(new AiProviderHttpError(403))?.kind).toBe("INVALID");
    expect(classifyEndpointError(new AiProviderHttpError(404))?.kind).toBe("INVALID");
    expect(classifyEndpointError(new AiProviderHttpError(429))?.kind).toBe("COOLDOWN");
    expect(classifyEndpointError(new AiProviderHttpError(429, 2000))).toBeNull();
    expect(classifyEndpointError(new AiProviderHttpError(503))).toBeNull();
    expect(classifyEndpointError(AppError.badRequest("Use HTTPS for public AI endpoints. Local HTTP gateways require AI_ALLOW_LOCAL_ENDPOINTS=true in the server .env."))?.kind).toBe("INVALID");
    expect(classifyEndpointError(new Error("The AI provider did not answer within 180 seconds."))).toBeNull();
  });
});
