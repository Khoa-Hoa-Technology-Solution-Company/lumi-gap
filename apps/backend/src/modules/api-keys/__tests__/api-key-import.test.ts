import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  createMany: vi.fn(),
  deleteMany: vi.fn(),
  audit: vi.fn(),
  invalidate: vi.fn(),
  probeGeminiKey: vi.fn(),
}));
vi.mock("../../../config/env.js", () => ({ env: { GEMINI_API_KEY: "env-gemini", OPENALEX_API_KEY: undefined } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => ({ platformApiKey: {
  findMany: mocks.findMany, findUnique: mocks.findUnique, update: mocks.update, createMany: mocks.createMany, deleteMany: mocks.deleteMany,
} }) }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: mocks.audit } }));
vi.mock("../../llm/gemini.client.js", () => ({ probeGeminiKey: mocks.probeGeminiKey }));
vi.mock("../../user-ai/personal-ai.client.js", () => ({ personalGenerate: vi.fn() }));
vi.mock("../extraction-ai.js", () => ({ classifyEndpointError: () => null }));
// The stored value is "enc:<secret>" in these tests.
vi.mock("../../user-ai/user-ai.crypto.js", () => ({
  encryptAiKey: (value: string) => `enc:${value}`,
  decryptAiKey: (value: string) => value.replace(/^enc:/, ""),
}));
vi.mock("../api-key-pool.js", () => ({ apiKeyScope: (id: string) => `api-key:${id}`, invalidateApiKeys: mocks.invalidate }));

import { apiKeyService } from "../api-key.service.js";
import { BulkDeleteApiKeysSchema, CreateApiKeySchema, ImportApiKeysSchema } from "../api-key.schema.js";

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.createMany.mockResolvedValue({ count: 0 });
});

describe("apiKeyService.importMany", () => {
  it.each(["EMBED", "KNOWLEDGE_EMBED"] as const)("adds encrypted %s keys, skipping keys already saved or repeated", async (purpose) => {
    mocks.findMany.mockResolvedValue([{ id: "old", encryptedKey: "enc:fake-key-saved001", keyHint: "d001" }]);
    const input = ImportApiKeysSchema.parse({
      provider: "GEMINI", purpose, priority: 50,
      keys: [
        { label: "A", apiKey: "fake-key-new00001" },
        { label: "Saved", apiKey: "fake-key-saved001" },
        { label: "A again", apiKey: "fake-key-new00001" },
        { label: "B", apiKey: "fake-key-new00002" },
      ],
    });
    const result = await apiKeyService.importMany("admin-1", input);

    expect(result).toEqual({ created: 2, skipped: [{ label: "Saved", reason: "ALREADY_IN_POOL" }, { label: "A again", reason: "DUPLICATE_IN_FILE" }] });
    const rows = mocks.createMany.mock.calls[0]![0].data as Array<Record<string, unknown>>;
    expect(rows.map((row) => [row.label, row.keyHint, row.purpose, row.priority, row.createdById])).toEqual([
      ["A", "0001", purpose, 50, "admin-1"],
      ["B", "0002", purpose, 50, "admin-1"],
    ]);
    // Never stored in clear; each key is bound to its own row id.
    expect(rows.every((row) => row.encryptedKey === `enc:fake-key-new0000${row.label === "A" ? 1 : 2}` && typeof row.id === "string")).toBe(true);
    expect(mocks.invalidate).toHaveBeenCalled();
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toContain("fake-key");
  });

  it("stops at the per-provider pool limit", async () => {
    mocks.findMany.mockResolvedValue(Array.from({ length: 299 }, (_, index) => ({ id: `r${index}`, encryptedKey: "enc:x", keyHint: "zzzz" })));
    const result = await apiKeyService.importMany("admin-1", ImportApiKeysSchema.parse({
      provider: "OPENALEX", keys: [{ label: "One", apiKey: "fake-key-room0001" }, { label: "Two", apiKey: "fake-key-room0002" }],
    }));
    expect(result).toEqual({ created: 1, skipped: [{ label: "Two", reason: "POOL_FULL" }] });
  });

  it("rejects a purpose other than ALL for OpenAlex", () => {
    expect(ImportApiKeysSchema.safeParse({ provider: "OPENALEX", purpose: "EMBED", keys: [{ label: "x", apiKey: "fake-key-oa000001" }] }).success).toBe(false);
  });

  it("rejects OpenAI-compatible endpoints, which need a base URL and model each", () => {
    expect(ImportApiKeysSchema.safeParse({ provider: "OPENAI_COMPATIBLE", keys: [{ label: "x", apiKey: "fake-key-local001" }] }).success).toBe(false);
  });
});

describe("CreateApiKeySchema", () => {
  const base = { label: "Local", apiKey: "fake-key-local001" };
  it("requires a base URL and model for an OpenAI-compatible endpoint, and only for it", () => {
    expect(CreateApiKeySchema.safeParse({ ...base, provider: "OPENAI_COMPATIBLE", baseUrl: "http://localhost:1234/v1", model: "qwen2.5-7b" }).success).toBe(true);
    expect(CreateApiKeySchema.safeParse({ ...base, provider: "OPENAI_COMPATIBLE", baseUrl: "http://localhost:1234/v1" }).success).toBe(false);
    expect(CreateApiKeySchema.safeParse({ ...base, provider: "GEMINI", baseUrl: "http://localhost:1234/v1", model: "x" }).success).toBe(false);
  });

  it("reserves knowledge embeddings only for Gemini keys", () => {
    expect(CreateApiKeySchema.safeParse({ ...base, provider: "GEMINI", purpose: "KNOWLEDGE_EMBED" }).success).toBe(true);
    expect(CreateApiKeySchema.safeParse({ ...base, provider: "OPENALEX", purpose: "KNOWLEDGE_EMBED" }).success).toBe(false);
  });
});

it("tests a knowledge key using embeddings and reports it in its dedicated group", async () => {
  const key = {
    id: "passages", provider: "GEMINI", label: "Passages", priority: 1, purpose: "KNOWLEDGE_EMBED",
    isEnabled: true, encryptedKey: "enc:fake-key-passages", keyHint: "ages", baseUrl: null, model: null,
    invalidAt: null, cooldownUntil: null, successCount: 0n, createdAt: new Date(0), updatedAt: new Date(0),
  };
  mocks.findUnique.mockResolvedValue(key);
  mocks.update.mockResolvedValue(key);
  mocks.findMany.mockResolvedValue([key]);

  await expect(apiKeyService.test("admin-1", key.id)).resolves.toMatchObject({
    ok: true, key: { purpose: "KNOWLEDGE_EMBED", inUse: true },
  });
  expect(mocks.probeGeminiKey).toHaveBeenCalledWith("fake-key-passages", true);
  const settings = await apiKeyService.list();
  expect(settings.providers.find(({ provider }) => provider === "GEMINI")).toMatchObject({ usingEnvKey: true });
});

describe("apiKeyService.removeMany", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";

  it("deletes the selected keys once each, drops the cached pool and audits the ids", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 2 });
    await expect(apiKeyService.removeMany("admin-1", [a, b, a])).resolves.toEqual({ deleted: 2 });
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [a, b] } } });
    expect(mocks.invalidate).toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith("platform_api_key.bulk_deleted", expect.objectContaining({ details: { requested: 2, deleted: 2, ids: [a, b] } }));
  });

  it("accepts 1 to 300 uuids only", () => {
    expect(BulkDeleteApiKeysSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(BulkDeleteApiKeysSchema.safeParse({ ids: ["not-a-uuid"] }).success).toBe(false);
    expect(BulkDeleteApiKeysSchema.safeParse({ ids: Array.from({ length: 301 }, () => a) }).success).toBe(false);
    expect(BulkDeleteApiKeysSchema.safeParse({ ids: [a] }).success).toBe(true);
  });
});
