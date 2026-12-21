import crypto from "node:crypto";
import type { PlatformApiKey, PlatformApiKeyBulkDeleteResult, PlatformApiKeyImportResult, PlatformApiKeyProvider, PlatformApiKeySettings, PlatformApiKeyRefreshResult, PlatformApiKeyStatus, PlatformApiKeyTestResult } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { probeGeminiKey } from "../llm/gemini.client.js";
import { personalGenerate } from "../user-ai/personal-ai.client.js";
import { normalizeAiBaseUrl } from "../user-ai/provider-http.js";
import { decryptAiKey, encryptAiKey } from "../user-ai/user-ai.crypto.js";
import { classifyGeminiKeyError, classifyOpenAlexKeyResponse } from "./api-key-errors.js";
import { apiKeyScope, invalidateApiKeys, type ApiKeyEndpoint } from "./api-key-pool.js";
import { classifyEndpointError } from "./extraction-ai.js";
import { ApiKeyPurposeSchema, type CreateApiKeyInput, type ImportApiKeysInput, type UpdateApiKeyInput } from "./api-key.schema.js";

const REFRESH_PARALLELISM = 4;

const MAX_KEYS_PER_PROVIDER = 300;
const PROVIDERS: PlatformApiKeyProvider[] = ["GEMINI", "OPENALEX", "OPENAI_COMPATIBLE"];

type Row = Awaited<ReturnType<ReturnType<typeof getPrisma>["platformApiKey"]["findMany"]>>[number];

function statusOf(row: Row, now: number): PlatformApiKeyStatus {
  if (!row.isEnabled) return "DISABLED";
  if (row.invalidAt) return "INVALID";
  if (row.cooldownUntil && row.cooldownUntil.getTime() > now) return "COOLDOWN";
  return "ACTIVE";
}

/**
 * The first ready key for each Gemini purpose, or the first ready key for other providers.
 */
function inUseIds(rows: Row[], now: number): Set<string> {
  const ready = rows.filter((row) => statusOf(row, now) === "ACTIVE");
  // Mirrors poolFor in api-key-pool.ts: reserved keys first, then this purpose's half of the shared keys, then the rest.
  const shared = rows.filter((row) => row.isEnabled && row.purpose === "ALL");
  const firstFor = (purpose: string) => {
    const mine = purpose === "GENERATE" ? 0 : 1;
    const half = (parity: number) => shared.filter((_, index) => index % 2 === parity).find((row) => ready.includes(row));
    return (ready.find((row) => row.purpose === purpose) ?? half(mine) ?? half(1 - mine))?.id;
  };
  // Passage embeddings: a dedicated key, else a shared key apart from the ones generation and corpus embeddings use.
  const knowledgeFor = (generate?: string, embed?: string) => ready.find((row) => row.purpose === "KNOWLEDGE_EMBED")?.id
    ?? shared.find((row) => ready.includes(row) && row.id !== generate && row.id !== embed)?.id ?? generate ?? embed;
  const ids = rows[0]?.provider === "GEMINI"
    ? [firstFor("GENERATE"), firstFor("EMBED"), knowledgeFor(firstFor("GENERATE"), firstFor("EMBED"))]
    : [ready[0]?.id];
  return new Set(ids.filter((id): id is string => Boolean(id)));
}

function present(row: Row, inUse: Set<string>, now: number): PlatformApiKey {
  const status = statusOf(row, now);
  return {
    id: row.id,
    provider: row.provider as PlatformApiKeyProvider,
    label: row.label,
    keyHint: row.keyHint,
    priority: row.priority,
    purpose: ApiKeyPurposeSchema.catch("ALL").parse(row.purpose),
    baseUrl: row.baseUrl,
    model: row.model,
    isEnabled: row.isEnabled,
    status,
    inUse: inUse.has(row.id),
    cooldownUntil: status === "COOLDOWN" ? row.cooldownUntil!.toISOString() : null,
    lastError: row.lastError,
    lastErrorAt: row.lastErrorAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    successCount: Number(row.successCount),
    failureCount: row.failureCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const hint = (secret: string) => secret.slice(-4);
const envKeyFor = (provider: PlatformApiKeyProvider) => provider === "OPENAI_COMPATIBLE" ? "" : provider === "GEMINI"
  ? (env.GEMINI_API_KEY && env.GEMINI_API_KEY !== "mock-gemini-key" ? env.GEMINI_API_KEY : "")
  : (env.OPENALEX_API_KEY ?? "");

async function rowsFor(provider?: PlatformApiKeyProvider) {
  return getPrisma().platformApiKey.findMany({
    where: provider ? { provider } : undefined,
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
}

async function existing(id: string) {
  const row = await getPrisma().platformApiKey.findUnique({ where: { id } });
  if (!row) throw AppError.notFound("API key not found");
  return row;
}

async function resolveAdminUuid(rawAdminId: string): Promise<string | null> {
  const parsed = parseDatabaseId(rawAdminId);
  if (parsed?.kind === "legacyMongoId") {
    const user = await getPrisma().user.findUnique({
      where: { legacyMongoId: parsed.value },
      select: { id: true },
    });
    return user?.id ?? null;
  }
  return parsed?.value ?? rawAdminId;
}

async function presentOne(row: Row): Promise<PlatformApiKey> {
  const now = Date.now();
  const rows = await rowsFor(row.provider as PlatformApiKeyProvider);
  return present(row, inUseIds(rows, now), now);
}

/** A key already in the pool for the provider, compared on the decrypted secret (pools are small). */
async function assertNotDuplicate(provider: PlatformApiKeyProvider, secret: string, exceptId?: string) {
  // Local gateways often take any placeholder key, so several endpoints may share one.
  if (provider === "OPENAI_COMPATIBLE") return;
  const rows = await getPrisma().platformApiKey.findMany({ where: { provider, keyHint: hint(secret) }, select: { id: true, encryptedKey: true } });
  for (const row of rows) {
    if (row.id === exceptId) continue;
    let saved = "";
    try { saved = decryptAiKey(row.encryptedKey, apiKeyScope(row.id)); } catch { continue; }
    if (saved === secret) throw AppError.conflict("This API key is already in the pool");
  }
}

/** Calls the provider with the key once; returns null when it works, else the provider's reason. */
async function probe(provider: PlatformApiKeyProvider, secret: string, endpoint: ApiKeyEndpoint | null, purpose: string): Promise<{ failure: ReturnType<typeof classifyGeminiKeyError>; message: string } | null> {
  if (provider === "OPENAI_COMPATIBLE") {
    if (!endpoint) return { failure: { kind: "INVALID", reason: "The endpoint has no base URL or model" }, message: "The endpoint has no base URL or model" };
    try {
      // One tiny completion proves the URL, the key and the model together.
      await personalGenerate({ id: "probe", userId: "platform-extraction", provider: "openai-compatible", baseUrl: endpoint.baseUrl, model: endpoint.model, apiKey: secret, cacheNamespace: "probe" },
        "Reply with OK.", { temperature: 0, maxOutputTokens: 16 });
      return null;
    } catch (error) {
      const failure = classifyEndpointError(error);
      return { failure, message: failure?.reason ?? `Endpoint test call failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300) };
    }
  }
  if (provider === "GEMINI") {
    try {
      await probeGeminiKey(secret, purpose === "KNOWLEDGE_EMBED");
      return null;
    } catch (error) {
      const failure = classifyGeminiKeyError(error);
      const status = (error as { status?: unknown } | null)?.status;
      return { failure, message: failure?.reason ?? `Gemini test call failed${typeof status === "number" ? ` (${status})` : ""}: ${String((error as Error)?.message ?? error).split("\n")[0]!.slice(0, 300)}` };
    }
  }
  // cursor=* requires a valid key, so this proves the key works for paging, not just anonymous access.
  const url = new URL("https://api.openalex.org/works");
  url.searchParams.set("per_page", "1");
  url.searchParams.set("select", "id");
  url.searchParams.set("cursor", "*");
  if (env.OPENALEX_MAILTO) url.searchParams.set("mailto", env.OPENALEX_MAILTO);
  url.searchParams.set("api_key", secret);
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000), headers: { Accept: "application/json" } });
    if (response.ok) return null;
    const body = (await response.text().catch(() => "")).slice(0, 1000);
    const failure = classifyOpenAlexKeyResponse(response.status, body);
    return { failure, message: failure?.reason ?? `OpenAlex test call failed (${response.status})` };
  } catch (error) {
    return { failure: null, message: `OpenAlex test call failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300) };
  }
}

const endpointOf = (row: { baseUrl: string | null; model: string | null }): ApiKeyEndpoint | null =>
  row.baseUrl && row.model ? { baseUrl: row.baseUrl, model: row.model } : null;

/** Stores a test result: success clears the key's errors; a key rejection takes it out of rotation like a live call. */
async function recordProbe(id: string, result: Awaited<ReturnType<typeof probe>>) {
  const now = new Date();
  if (!result) {
    return getPrisma().platformApiKey.update({ where: { id }, data: { invalidAt: null, cooldownUntil: null, lastError: null, lastErrorAt: null } });
  }
  const { failure, message } = result;
  return getPrisma().platformApiKey.update({
    where: { id },
    data: {
      ...(failure?.kind === "INVALID" ? { invalidAt: now } : {}),
      ...(failure?.kind === "COOLDOWN" ? { cooldownUntil: new Date(now.getTime() + (failure.cooldownMs ?? 3_600_000)) } : {}),
      lastError: message,
      lastErrorAt: now,
    },
  });
}

/** Admin management of the platform API key pool (Gemini and OpenAlex) behind automatic key rotation. */
export const apiKeyService = {
  async list(): Promise<PlatformApiKeySettings> {
    const rows = await rowsFor();
    const now = Date.now();
    return {
      providers: PROVIDERS.map((provider) => {
        const own = rows.filter((row) => row.provider === provider);
        const inUse = inUseIds(own, now);
        const hasEnvKey = Boolean(envKeyFor(provider));
        const usingEnvKey = hasEnvKey && !own.some((row) => row.purpose !== "KNOWLEDGE_EMBED" && inUse.has(row.id));
        return { provider, keys: own.map((row) => present(row, inUse, now)), hasEnvKey, usingEnvKey };
      }),
    };
  },

  /** Adds a key, then tests it so the admin sees at once whether the provider accepts it. */
  async create(adminId: string, input: CreateApiKeyInput): Promise<PlatformApiKeyTestResult> {
    if (await getPrisma().platformApiKey.count({ where: { provider: input.provider } }) >= MAX_KEYS_PER_PROVIDER) {
      throw AppError.badRequest(`You can save up to ${MAX_KEYS_PER_PROVIDER} keys per provider`);
    }
    await assertNotDuplicate(input.provider, input.apiKey);
    const endpoint = input.provider === "OPENAI_COMPATIBLE" ? { baseUrl: normalizeAiBaseUrl(input.baseUrl!, "openai-compatible"), model: input.model! } : null;
    // The id is fixed before encrypting, because the key is bound to it.
    const id = crypto.randomUUID();
    const createdById = await resolveAdminUuid(adminId);
    await getPrisma().platformApiKey.create({
      data: { id, provider: input.provider, label: input.label, priority: input.priority, purpose: input.purpose, ...(endpoint ?? {}), encryptedKey: encryptAiKey(input.apiKey, apiKeyScope(id)), keyHint: hint(input.apiKey), createdById },
    });
    await auditService.log("platform_api_key.created", { userId: adminId, targetTableName: "platform_api_keys", targetRecordId: id, details: { provider: input.provider, label: input.label, priority: input.priority, purpose: input.purpose, ...(endpoint ?? {}) } });
    const result = await probe(input.provider, input.apiKey, endpoint, input.purpose);
    const row = await recordProbe(id, result);
    invalidateApiKeys();
    return { ok: !result, message: result?.message ?? "The provider accepted the key.", key: await presentOne(row) };
  },

  /**
   * Adds many keys in one transaction. Keys already in the pool, repeated in the file, or past the pool limit are
   * skipped with a reason instead of failing the whole import. Keys are not tested here (that would cost two provider
   * calls each inside the request); a bad key is taken out of rotation on its first call, or by "Refresh status".
   */
  async importMany(adminId: string, input: ImportApiKeysInput): Promise<PlatformApiKeyImportResult> {
    const skipped: PlatformApiKeyImportResult["skipped"] = [];
    const existingRows = await getPrisma().platformApiKey.findMany({ where: { provider: input.provider }, select: { id: true, encryptedKey: true, keyHint: true } });
    const saved = new Set<string>();
    const hints = new Set(input.keys.map((key) => hint(key.apiKey)));
    // Only rows that share the last 4 characters can be duplicates, so only those are decrypted.
    for (const row of existingRows) {
      if (!hints.has(row.keyHint)) continue;
      try { saved.add(decryptAiKey(row.encryptedKey, apiKeyScope(row.id))); } catch { /* unreadable row: cannot be a duplicate we can detect */ }
    }
    let room = MAX_KEYS_PER_PROVIDER - existingRows.length;
    const seen = new Set<string>();
    const data: Prisma.PlatformApiKeyCreateManyInput[] = [];
    const createdById = await resolveAdminUuid(adminId);
    for (const key of input.keys) {
      if (saved.has(key.apiKey)) { skipped.push({ label: key.label, reason: "ALREADY_IN_POOL" }); continue; }
      if (seen.has(key.apiKey)) { skipped.push({ label: key.label, reason: "DUPLICATE_IN_FILE" }); continue; }
      if (room <= 0) { skipped.push({ label: key.label, reason: "POOL_FULL" }); continue; }
      seen.add(key.apiKey);
      room--;
      // The id is fixed before encrypting, because the key is bound to it.
      const id = crypto.randomUUID();
      data.push({ id, provider: input.provider, label: key.label, priority: input.priority, purpose: input.purpose, encryptedKey: encryptAiKey(key.apiKey, apiKeyScope(id)), keyHint: hint(key.apiKey), createdById });
    }
    if (data.length) await getPrisma().platformApiKey.createMany({ data });
    invalidateApiKeys();
    await auditService.log("platform_api_key.imported", { userId: adminId, targetTableName: "platform_api_keys", details: { provider: input.provider, purpose: input.purpose, priority: input.priority, created: data.length, skipped: skipped.length } });
    return { created: data.length, skipped };
  },

  async update(adminId: string, id: string, input: UpdateApiKeyInput): Promise<PlatformApiKey> {
    const row = await existing(id);
    const provider = row.provider as PlatformApiKeyProvider;
    if (input.apiKey) await assertNotDuplicate(provider, input.apiKey, id);
    if (input.purpose && input.purpose !== "ALL" && provider !== "GEMINI") throw AppError.badRequest("Only Gemini keys can be reserved for generation or embeddings");
    if ((input.baseUrl || input.model) && provider !== "OPENAI_COMPATIBLE") throw AppError.badRequest("Only an OpenAI-compatible endpoint has a base URL and a model");
    const baseUrl = input.baseUrl ? normalizeAiBaseUrl(input.baseUrl, "openai-compatible") : undefined;
    // A new endpoint or model deserves a fresh chance, like a replaced key.
    const endpointChanged = (baseUrl !== undefined && baseUrl !== row.baseUrl) || (input.model !== undefined && input.model !== row.model);
    const updated = await getPrisma().platformApiKey.update({
      where: { id },
      data: {
        label: input.label,
        priority: input.priority,
        isEnabled: input.isEnabled,
        purpose: input.purpose,
        baseUrl,
        model: input.model,
        ...(endpointChanged ? { invalidAt: null, cooldownUntil: null, lastError: null, lastErrorAt: null } : {}),
        ...(input.apiKey ? {
          encryptedKey: encryptAiKey(input.apiKey, apiKeyScope(id)), keyHint: hint(input.apiKey),
          invalidAt: null, cooldownUntil: null, lastError: null, lastErrorAt: null, successCount: 0, failureCount: 0, lastUsedAt: null,
        } : {}),
        // Re-enabling gives the key a fresh chance; a still-bad key is taken out again on its next call.
        ...(input.isEnabled === true && !row.isEnabled ? { cooldownUntil: null } : {}),
      },
    });
    invalidateApiKeys();
    await auditService.log("platform_api_key.updated", { userId: adminId, targetTableName: "platform_api_keys", targetRecordId: id, details: { label: input.label, priority: input.priority, isEnabled: input.isEnabled, purpose: input.purpose, baseUrl, model: input.model, keyReplaced: Boolean(input.apiKey) } });
    return presentOne(updated);
  },

  /** Calls the provider with the key; success puts an invalid or cooling-down key back into rotation. */
  async test(adminId: string, id: string): Promise<PlatformApiKeyTestResult> {
    const row = await existing(id);
    const result = await probe(row.provider as PlatformApiKeyProvider, decryptAiKey(row.encryptedKey, apiKeyScope(row.id)), endpointOf(row), row.purpose);
    const updated = await recordProbe(id, result);
    invalidateApiKeys();
    await auditService.log("platform_api_key.tested", { userId: adminId, targetTableName: "platform_api_keys", targetRecordId: id, details: { ok: !result } });
    return { ok: !result, message: result?.message ?? "The provider accepted the key. It is back in rotation.", key: await presentOne(updated) };
  },

  /**
   * Re-tests every enabled key (of one provider, or all) so the pool status is current: keys that work again leave
   * cooldown or the rejected state at once, keys that still fail record the provider's latest reason.
   */
  async refresh(adminId: string, provider?: PlatformApiKeyProvider): Promise<PlatformApiKeyRefreshResult> {
    const rows = (await rowsFor(provider)).filter((row) => row.isEnabled);
    let ok = 0;
    let failed = 0;
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(REFRESH_PARALLELISM, rows.length) }, async () => {
      while (next < rows.length) {
        const row = rows[next++]!;
        let result: Awaited<ReturnType<typeof probe>>;
        try {
          result = await probe(row.provider as PlatformApiKeyProvider, decryptAiKey(row.encryptedKey, apiKeyScope(row.id)), endpointOf(row), row.purpose);
        } catch (error) {
          result = { failure: null, message: `Could not test the key: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300) };
        }
        await recordProbe(row.id, result);
        if (result) failed++; else ok++;
      }
    }));
    invalidateApiKeys();
    await auditService.log("platform_api_key.refreshed", { userId: adminId, targetTableName: "platform_api_keys", details: { provider: provider ?? "ALL", tested: rows.length, ok, failed } });
    return { tested: rows.length, ok, failed, settings: await this.list() };
  },

  /** Deletes the selected keys in one statement; ids that no longer exist are simply not counted. */
  async removeMany(adminId: string, ids: string[]): Promise<PlatformApiKeyBulkDeleteResult> {
    const unique = [...new Set(ids)];
    const result = await getPrisma().platformApiKey.deleteMany({ where: { id: { in: unique } } });
    invalidateApiKeys();
    await auditService.log("platform_api_key.bulk_deleted", { userId: adminId, targetTableName: "platform_api_keys", details: { requested: unique.length, deleted: result.count, ids: unique } });
    return { deleted: result.count };
  },

  async remove(adminId: string, id: string): Promise<void> {
    const result = await getPrisma().platformApiKey.deleteMany({ where: { id } });
    if (!result.count) throw AppError.notFound("API key not found");
    invalidateApiKeys();
    await auditService.log("platform_api_key.deleted", { userId: adminId, targetTableName: "platform_api_keys", targetRecordId: id });
  },
};
