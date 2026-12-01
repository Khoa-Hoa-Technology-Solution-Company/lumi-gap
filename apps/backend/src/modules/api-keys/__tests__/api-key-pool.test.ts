import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  env: { GEMINI_API_KEY: "env-gemini", OPENALEX_API_KEY: "env-openalex" as string | undefined, API_KEY_POOL_STRATEGY: "failover" as "failover" | "spread" },
}));
vi.mock("../../../config/env.js", () => ({ env: mocks.env }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({ platformApiKey: { findMany: mocks.findMany, updateMany: mocks.updateMany } }) }));
// The stored value is the secret itself in these tests.
vi.mock("../../user-ai/user-ai.crypto.js", () => ({ decryptAiKey: (value: string) => value }));

import { currentApiKey, hasApiKey, hasKnowledgeEmbeddingKeys, refreshApiKeys, resetApiKeyPoolForTests, withApiKey } from "../api-key-pool.js";
import type { PlatformApiKeyPurpose } from "@trend/shared-types";
import { classifyGeminiKeyError, classifyOpenAlexKeyResponse, geminiRateLimitMs } from "../api-key-errors.js";
import { openAlexFetch } from "../openalex-key-fetch.js";

const row = (id: string, provider: "GEMINI" | "OPENALEX", priority: number, extra: Partial<{ cooldownUntil: Date | null; invalidAt: Date | null }> = {}) => ({
  id, provider, priority, encryptedKey: `secret-${id}`, cooldownUntil: null, invalidAt: null, ...extra,
});
const geminiError = (status: number, message: string) => Object.assign(new Error(message), { status });
const keyRejected = (error: unknown) => classifyGeminiKeyError(error);

beforeEach(() => {
  resetApiKeyPoolForTests();
  mocks.findMany.mockReset();
  mocks.updateMany.mockReset().mockResolvedValue({ count: 1 });
  mocks.env.GEMINI_API_KEY = "env-gemini";
  mocks.env.OPENALEX_API_KEY = "env-openalex";
  mocks.env.API_KEY_POOL_STRATEGY = "failover";
});
afterEach(() => vi.unstubAllGlobals());

describe("key selection", () => {
  it("uses enabled pool keys in priority order, skipping invalid and cooling-down keys, then the env key", async () => {
    mocks.findMany.mockResolvedValue([
      row("a", "GEMINI", 1, { invalidAt: new Date() }),
      row("b", "GEMINI", 2, { cooldownUntil: new Date(Date.now() + 60_000) }),
      row("c", "GEMINI", 3),
    ]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI")).toMatchObject({ id: "c", secret: "secret-c" });
  });

  it("falls back to the env key when the pool is empty or unreadable", async () => {
    mocks.findMany.mockRejectedValue(new Error("db down"));
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI")).toEqual({ id: null, secret: "env-gemini" });
  });

  it("reports a key as available from either the pool or the env", async () => {
    mocks.env.OPENALEX_API_KEY = undefined;
    mocks.findMany.mockResolvedValue([]);
    expect(await hasApiKey("OPENALEX")).toBe(false);
    resetApiKeyPoolForTests();
    mocks.findMany.mockResolvedValue([row("o", "OPENALEX", 1)]);
    expect(await hasApiKey("OPENALEX")).toBe(true);
  });
});

describe("withApiKey failover", () => {
  it("moves to the next key when Gemini denies the key, and records the cooldown for every process", async () => {
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1), row("b", "GEMINI", 2)]);
    const call = vi.fn(async (key: { secret: string }) => {
      if (key.secret === "secret-a") throw geminiError(403, '{"error":{"code":403,"message":"Access requires an eligible paid billing account in a supported region","status":"PERMISSION_DENIED"}}');
      return "ok";
    });
    await expect(withApiKey("GEMINI", call, keyRejected)).resolves.toBe("ok");
    expect(call.mock.calls.map(([key]) => key.secret)).toEqual(["secret-a", "secret-b"]);
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "a" }, data: expect.objectContaining({ cooldownUntil: expect.any(Date), failureCount: { increment: 1 } }) }));
    // Later calls start from the healthy key.
    call.mockClear();
    await withApiKey("GEMINI", call, keyRejected);
    expect(call.mock.calls.map(([key]) => key.secret)).toEqual(["secret-b"]);
  });

  it("marks an invalid key and ends with the env key when every pool key is rejected", async () => {
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1)]);
    const call = vi.fn(async (key: { secret: string }) => {
      if (key.secret === "secret-a") throw geminiError(400, "API key not valid. Please pass a valid API key. [API_KEY_INVALID]");
      return key.secret;
    });
    await expect(withApiKey("GEMINI", call, keyRejected)).resolves.toBe("env-gemini");
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ invalidAt: expect.any(Date) }) }));
  });

  it("throws the last rejection once no key is left", async () => {
    mocks.env.GEMINI_API_KEY = "mock-gemini-key";
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1), row("b", "GEMINI", 2)]);
    const quota = geminiError(429, '{"error":{"message":"You exceeded your current quota","details":[{"violations":[{"quotaId":"EmbedContentRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}');
    const call = vi.fn().mockRejectedValue(quota);
    await expect(withApiKey("GEMINI", call, keyRejected)).rejects.toBe(quota);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("does not rotate on errors that are not about the key", async () => {
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1), row("b", "GEMINI", 2)]);
    const perMinute = geminiError(429, '{"error":{"message":"Quota exceeded","details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel"}]}]}}');
    for (const error of [perMinute, geminiError(503, "overloaded"), new Error("network")]) {
      const call = vi.fn().mockRejectedValue(error);
      await expect(withApiKey("GEMINI", call, keyRejected)).rejects.toBe(error);
      expect(call).toHaveBeenCalledTimes(1);
    }
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});

describe("recovery across processes", () => {
  const quota = geminiError(429, '{"error":{"message":"You exceeded your current quota","details":[{"violations":[{"quotaId":"EmbedContentRequestsPerDayPerProjectPerModel-FreeTier"}]}]}}');

  it("uses a key again once an admin clears it in the database, even though this process marked it", async () => {
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1, { updatedAt: new Date(0) } as never), row("b", "GEMINI", 2, { updatedAt: new Date(0) } as never)]);
    await withApiKey("GEMINI", async (key) => { if (key.secret === "secret-a") throw quota; return "ok"; }, keyRejected);
    // The failure write has not landed yet: the local mark keeps "a" out.
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI")?.id).toBe("b");
    // "Refresh all" tested "a" and cleared it: the row changed after the mark.
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1, { updatedAt: new Date(Date.now() + 1000) } as never), row("b", "GEMINI", 2, { updatedAt: new Date(0) } as never)]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI")?.id).toBe("a");
  });

  it("keeps the env key's own cooldown, which has no row to reconcile with", async () => {
    mocks.findMany.mockResolvedValue([]);
    await expect(withApiKey("GEMINI", async () => { throw quota; }, keyRejected)).rejects.toBe(quota);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI")).toEqual({ id: null, secret: "env-gemini" }); // last resort is still returned
    mocks.findMany.mockResolvedValue([row("c", "GEMINI", 5)]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI")?.id).toBe("c");
  });
});

describe("OpenAlex", () => {
  it("classifies key rejections and daily budget, but not a too-fast 429", () => {
    expect(classifyOpenAlexKeyResponse(401, "Invalid api_key")?.kind).toBe("INVALID");
    expect(classifyOpenAlexKeyResponse(429, "You have used your daily credits")?.kind).toBe("COOLDOWN");
    expect(classifyOpenAlexKeyResponse(429, "Too many requests per second")).toBeNull();
    expect(classifyOpenAlexKeyResponse(500, "error")).toBeNull();
  });

  it("repeats the request with the next key when OpenAlex rejects the api_key", async () => {
    mocks.findMany.mockResolvedValue([row("a", "OPENALEX", 1), row("b", "OPENALEX", 2)]);
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => {
      const key = url.searchParams.get("api_key")!;
      seen.push(key);
      return key === "secret-a" ? new Response("Invalid api_key", { status: 401 }) : new Response("{}", { status: 200 });
    }));
    const response = await openAlexFetch("https://api.openalex.org/works?per_page=1&api_key=stale");
    expect(response.status).toBe(200);
    expect(seen).toEqual(["secret-a", "secret-b"]);
  });

  it("returns the provider response unchanged when no other key is left", async () => {
    mocks.env.OPENALEX_API_KEY = undefined;
    mocks.findMany.mockResolvedValue([row("a", "OPENALEX", 1)]);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Invalid api_key", { status: 401 })));
    expect((await openAlexFetch("https://api.openalex.org/works")).status).toBe(401);
  });
});

describe("spread strategy", () => {
  const perMinute = () => geminiError(429, '{"error":{"message":"Quota exceeded","details":[{"violations":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel"}]},{"retryDelay":"20s"}]}}');

  it("takes turns over the ready pool keys", async () => {
    mocks.env.API_KEY_POOL_STRATEGY = "spread";
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1), row("b", "GEMINI", 2), row("c", "GEMINI", 3)]);
    await refreshApiKeys(true);
    expect([1, 2, 3, 4].map(() => currentApiKey("GEMINI")?.id)).toEqual(["a", "b", "c", "a"]);
  });

  it("moves past a key that hit a per-minute limit without marking it rejected", async () => {
    mocks.env.API_KEY_POOL_STRATEGY = "spread";
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1), row("b", "GEMINI", 2)]);
    const seen: string[] = [];
    const call = vi.fn(async (key: { id: string | null; secret: string }) => {
      seen.push(key.secret);
      if (key.secret === "secret-a") throw perMinute();
      return key.secret;
    });
    await expect(withApiKey("GEMINI", call, keyRejected, geminiRateLimitMs)).resolves.toBe("secret-b");
    expect(seen).toEqual(["secret-a", "secret-b"]);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    // "a" rests for the delay Gemini asked for, so the next calls start on "b".
    expect(currentApiKey("GEMINI")?.id).toBe("b");
  });

  it("keeps the failover behaviour by default: a per-minute limit is left to the caller", async () => {
    mocks.findMany.mockResolvedValue([row("a", "GEMINI", 1), row("b", "GEMINI", 2)]);
    const error = perMinute();
    const call = vi.fn().mockRejectedValue(error);
    await expect(withApiKey("GEMINI", call, keyRejected, geminiRateLimitMs)).rejects.toBe(error);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("reads the rest time from a per-minute 429 only", () => {
    expect(geminiRateLimitMs(perMinute())).toBe(20_000);
    expect(geminiRateLimitMs(geminiError(429, '{"error":{"details":[{"violations":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel"}]}]}}'))).toBeNull();
    expect(geminiRateLimitMs(geminiError(503, "overloaded"))).toBeNull();
  });
});

describe("key purpose", () => {
  const withPurpose = (id: string, priority: number, purpose: PlatformApiKeyPurpose) => ({ ...row(id, "GEMINI", priority), purpose });

  it("gives extraction and embeddings their own keys, with shared keys as the backup", async () => {
    mocks.findMany.mockResolvedValue([withPurpose("shared", 1, "ALL"), withPurpose("llm", 5, "GENERATE"), withPurpose("embed", 9, "EMBED")]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI", "GENERATE")?.id).toBe("llm");
    expect(currentApiKey("GEMINI", "EMBED")?.id).toBe("embed");
    expect(currentApiKey("GEMINI")?.id).toBe("shared");
  });

  it("never sends a call to a key reserved for the other kind", async () => {
    mocks.findMany.mockResolvedValue([withPurpose("embed", 1, "EMBED")]);
    mocks.env.GEMINI_API_KEY = "env-gemini";
    const seen: string[] = [];
    await withApiKey("GEMINI", async (key) => { seen.push(key.secret); return key.secret; }, keyRejected, undefined, "GENERATE");
    expect(seen).toEqual(["env-gemini"]);
  });

  it("prefers dedicated passage keys, then borrows shared keys and finally the env key when they are rejected", async () => {
    mocks.findMany.mockResolvedValue([
      withPurpose("passages-first", 1, "KNOWLEDGE_EMBED"),
      withPurpose("passages-backup", 2, "KNOWLEDGE_EMBED"),
      { ...withPurpose("passages-cooling", 3, "KNOWLEDGE_EMBED"), cooldownUntil: new Date(Date.now() + 3600_000) },
      withPurpose("shared", 3, "ALL"),
      withPurpose("llm", 4, "GENERATE"),
      withPurpose("corpus", 5, "EMBED"),
    ]);
    expect(await hasKnowledgeEmbeddingKeys()).toBe(true);
    expect(currentApiKey("GEMINI", "GENERATE")?.id).toBe("llm");
    expect(currentApiKey("GEMINI", "EMBED")?.id).toBe("corpus");
    expect(currentApiKey("GEMINI", "KNOWLEDGE_EMBED")?.id).toBe("passages-first");

    const rejected = geminiError(401, "invalid API key");
    const seen: string[] = [];
    const result = await withApiKey("GEMINI", async (key) => {
      seen.push(key.id ?? "env");
      if (key.id !== null) throw rejected;
      return "ok";
    }, keyRejected, undefined, "KNOWLEDGE_EMBED");
    expect(result).toBe("ok");
    // Never a key reserved for generation or corpus embeddings.
    expect(seen).toEqual(["passages-first", "passages-backup", "shared", "env"]);
  });

  it("stops preferring dedicated passage keys once none of them can serve a call", async () => {
    mocks.findMany.mockResolvedValue([
      { ...withPurpose("passages-dead", 1, "KNOWLEDGE_EMBED"), invalidAt: new Date() },
      { ...withPurpose("passages-resting", 2, "KNOWLEDGE_EMBED"), cooldownUntil: new Date(Date.now() + 3600_000) },
      withPurpose("shared", 3, "ALL"),
    ]);
    // The embedding factory then routes passages to the platform embedding connection when one is active.
    expect(await hasKnowledgeEmbeddingKeys()).toBe(false);
  });

  it("borrows the shared key corpus embeddings are not using, and theirs only as a last resort", async () => {
    mocks.findMany.mockResolvedValue([row("k1", "GEMINI", 1), row("k2", "GEMINI", 2), row("k3", "GEMINI", 3)]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI", "GENERATE")?.id).toBe("k1");
    expect(currentApiKey("GEMINI", "EMBED")?.id).toBe("k2");
    expect(currentApiKey("GEMINI", "KNOWLEDGE_EMBED")?.id).toBe("k3");

    mocks.findMany.mockResolvedValue([row("k1", "GEMINI", 1), row("k2", "GEMINI", 2)]);
    await refreshApiKeys(true);
    // Only two keys: generation's key before the corpus embedding key.
    expect(currentApiKey("GEMINI", "KNOWLEDGE_EMBED")?.id).toBe("k1");
  });
});

describe("automatic split of shared keys", () => {
  it("puts extraction and embeddings on different shared keys, borrowing the other half only when needed", async () => {
    mocks.findMany.mockResolvedValue([row("k1", "GEMINI", 1), row("k2", "GEMINI", 2), row("k3", "GEMINI", 3), row("k4", "GEMINI", 4)]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI", "GENERATE")?.id).toBe("k1");
    expect(currentApiKey("GEMINI", "EMBED")?.id).toBe("k2");

    mocks.findMany.mockResolvedValue([
      row("k1", "GEMINI", 1, { invalidAt: new Date() }), row("k2", "GEMINI", 2),
      row("k3", "GEMINI", 3, { invalidAt: new Date() }), row("k4", "GEMINI", 4),
    ]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI", "GENERATE")?.id).toBe("k2"); // its own half is out, so it borrows
  });

  it("shares a single key between both kinds", async () => {
    mocks.findMany.mockResolvedValue([row("only", "GEMINI", 1)]);
    await refreshApiKeys(true);
    expect(currentApiKey("GEMINI", "GENERATE")?.id).toBe("only");
    expect(currentApiKey("GEMINI", "EMBED")?.id).toBe("only");
  });
});
