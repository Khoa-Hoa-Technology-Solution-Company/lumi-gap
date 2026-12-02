import { env } from "../../config/env.js";
import type { PlatformApiKeyPurpose } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { decryptAiKey } from "../user-ai/user-ai.crypto.js";
import { ApiKeyPurposeSchema } from "./api-key.schema.js";

/** OPENAI_COMPATIBLE: an OpenAI-compatible endpoint (base URL + model) used only for paper extraction; it has no env key. */
export type ApiKeyProvider = "GEMINI" | "OPENALEX" | "OPENAI_COMPATIBLE";

/** Additional data bound into the encryption of a pooled key, so it cannot be swapped with another row's key. */
export const apiKeyScope = (id: string) => `api-key:${id}`;

/**
 * Why the provider rejected a key. INVALID: the key itself is wrong, revoked or expired; it is skipped until an admin
 * tests or replaces it. COOLDOWN: quota, billing or permission; retried after `cooldownMs`.
 */
export interface ApiKeyFailure {
  kind: "INVALID" | "COOLDOWN";
  reason: string;
  cooldownMs?: number;
}

/** The key a call uses. `id` is null for the env key (GEMINI_API_KEY / OPENALEX_API_KEY). */
export interface SelectedApiKey {
  id: string | null;
  secret: string;
  /** OPENAI_COMPATIBLE only. */
  endpoint?: ApiKeyEndpoint;
}

/** Where an OPENAI_COMPATIBLE key is sent. */
export interface ApiKeyEndpoint {
  baseUrl: string;
  model: string;
}

/**
 * What a call needs a key for. Knowledge embeddings can reserve a separate pool from generation and shared embeddings.
 */
export type ApiKeyPurpose = Exclude<PlatformApiKeyPurpose, "ALL">;
export type EmbeddingKeyPurpose = Exclude<ApiKeyPurpose, "GENERATE">;

interface PoolEntry {
  id: string;
  priority: number;
  purpose: PlatformApiKeyPurpose;
  cooldownUntil: number;
  invalid: boolean;
  endpoint?: ApiKeyEndpoint;
  readonly secret: string;
}

export const DEFAULT_COOLDOWN_MS = 60 * 60_000;
/** Each process (API, every worker) re-reads the pool at most this often; admin changes apply within it. */
const TTL_MS = 30_000;
const MAX_ERROR_LENGTH = 500;

let snapshot: { entries: Record<ApiKeyProvider, PoolEntry[]>; loadedAt: number } | null = null;
let inFlight: Promise<void> | null = null;
/**
 * Marks made in this process, kept until the database copy catches up (the write is asynchronous). For pool keys
 * `refreshApiKeys` drops a mark once the row has changed since it was made, so a key an admin tests or refreshes
 * back into rotation is used again by every process within the TTL. The env key has no row, so its marks only expire.
 */
const localCooldown = new Map<string, { until: number; markedAt: number }>();
const localInvalid = new Map<string, number>();
/**
 * Short per-minute rests (API_KEY_POOL_STRATEGY=spread), until when. Never written to the database, so they are kept
 * apart from the marks above: `reconcileLocalMarks` would drop them as soon as any write (a success count) touched the row.
 */
const localRateLimit = new Map<string, number>();
/** Successful calls not yet written to the database; flushed on the next refresh. */
const pendingSuccess = new Map<string, { count: number; at: Date }>();
/** Round-robin positions for API_KEY_POOL_STRATEGY=spread, per provider, purpose and key group. */
const cursor = new Map<string, number>();

/**
 * failover (default): every call uses the highest-priority ready key; the others are backups for a rejected key.
 * spread: calls take turns over the ready keys, and a key that hits a per-minute limit rests for the provider's
 * retry delay while the call moves on to the next key. Only for keys from projects you pay for: spreading one
 * workload over several free-tier projects to get more quota breaks the Gemini API terms.
 */
export function apiKeyPoolSpreads(): boolean {
  return env.API_KEY_POOL_STRATEGY === "spread";
}

const ENV_ID = (provider: ApiKeyProvider) => `env:${provider}`;

/** The .env fallback: one key per provider for every purpose (purpose-specific keys live in the pool). */
function envKey(provider: ApiKeyProvider): string {
  if (provider === "OPENAI_COMPATIBLE") return "";
  const value = provider === "GEMINI" ? env.GEMINI_API_KEY : env.OPENALEX_API_KEY;
  return value && value !== "mock-gemini-key" ? value : "";
}

function toEntry(row: { id: string; priority: number; purpose?: string | null; baseUrl?: string | null; model?: string | null; encryptedKey: string; cooldownUntil: Date | null; invalidAt: Date | null }): PoolEntry {
  let decrypted: string | undefined;
  return {
    id: row.id,
    priority: row.priority,
    purpose: ApiKeyPurposeSchema.catch("ALL").parse(row.purpose),
    cooldownUntil: row.cooldownUntil?.getTime() ?? 0,
    invalid: row.invalidAt !== null,
    ...(row.baseUrl && row.model ? { endpoint: { baseUrl: row.baseUrl, model: row.model } } : {}),
    // Decrypted lazily, only when a call actually uses the key.
    get secret() { return (decrypted ??= decryptAiKey(row.encryptedKey, apiKeyScope(row.id))); },
  };
}

async function flushSuccess(): Promise<void> {
  if (!pendingSuccess.size) return;
  const batch = [...pendingSuccess.entries()];
  pendingSuccess.clear();
  await Promise.all(batch.map(([id, { count, at }]) => getPrisma().platformApiKey.updateMany({
    where: { id },
    data: { successCount: { increment: count }, lastUsedAt: at },
  }).catch((error: unknown) => logger.debug({ err: error, id }, "could not record API key usage"))));
}

/**
 * Loads the enabled pool keys when the cached copy is older than the TTL. A database failure keeps the previous
 * pool (or none, so the env keys are used) rather than failing the provider call.
 */
export async function refreshApiKeys(force = false): Promise<void> {
  if (!force && snapshot && Date.now() - snapshot.loadedAt < TTL_MS) return;
  inFlight ??= (async () => {
    try {
      await flushSuccess();
      const rows = await getPrisma().platformApiKey.findMany({
        where: { isEnabled: true },
        orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
        select: { id: true, provider: true, priority: true, purpose: true, baseUrl: true, model: true, encryptedKey: true, cooldownUntil: true, invalidAt: true, updatedAt: true },
      });
      reconcileLocalMarks(rows);
      const entries: Record<ApiKeyProvider, PoolEntry[]> = { GEMINI: [], OPENALEX: [], OPENAI_COMPATIBLE: [] };
      for (const row of rows) {
        if (row.provider === "GEMINI" || row.provider === "OPENALEX") entries[row.provider].push(toEntry(row));
        // An endpoint key without its base URL or model cannot be called (the database constraint prevents it anyway).
        else if (row.provider === "OPENAI_COMPATIBLE" && row.baseUrl && row.model) entries.OPENAI_COMPATIBLE.push(toEntry(row));
      }
      snapshot = { entries, loadedAt: Date.now() };
    } catch (error) {
      logger.warn({ err: error }, "could not load the platform API key pool; using the previous pool or env keys");
      snapshot = { entries: snapshot?.entries ?? { GEMINI: [], OPENALEX: [], OPENAI_COMPATIBLE: [] }, loadedAt: Date.now() };
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * Once a pool row was written at or after a local mark, the database is the source of truth for that key: it holds
 * this process's own failure (same cooldown or invalid flag) or a newer admin change that cleared it. Marks for keys
 * no longer in the enabled pool are dropped too, so a re-enabled key starts fresh.
 */
function reconcileLocalMarks(rows: Array<{ id: string; updatedAt: Date | null }>): void {
  const updatedAt = new Map(rows.map((row) => [row.id, row.updatedAt?.getTime() ?? 0]));
  const caughtUp = (id: string, markedAt: number) => {
    if (id.startsWith("env:")) return false;
    const written = updatedAt.get(id);
    return written === undefined || written >= markedAt;
  };
  for (const [id, mark] of localCooldown) if (caughtUp(id, mark.markedAt)) localCooldown.delete(id);
  for (const [id, markedAt] of localInvalid) if (caughtUp(id, markedAt)) localInvalid.delete(id);
}

/** Drops the cached pool in this process (after an admin change); other processes follow within the TTL. */
export function invalidateApiKeys(): void {
  snapshot = null;
  localCooldown.clear();
  localInvalid.clear();
  localRateLimit.clear();
}

function cooldownOf(id: string, entry?: PoolEntry, includeRateLimit = true): number {
  return Math.max(entry?.cooldownUntil ?? 0, localCooldown.get(id)?.until ?? 0, (includeRateLimit ? localRateLimit.get(id) : undefined) ?? 0);
}

function usable(entry: PoolEntry, now: number): boolean {
  return !entry.invalid && !localInvalid.has(entry.id) && cooldownOf(entry.id, entry) <= now;
}

/**
 * Keys that may serve `purpose`, in groups tried in order: the purpose's own reserved keys, then its half of the
 * shared (ALL) keys, then the other half. Shared keys are split by position (generation takes the 1st, 3rd, ...,
 * embeddings the 2nd, 4th, ...), so extraction and embeddings run on different keys without any setup and only borrow
 * the other half when theirs are resting. Knowledge embeddings use only their dedicated keys.
 */
export function poolFor(provider: ApiKeyProvider, purpose?: ApiKeyPurpose): PoolEntry[][] {
  const entries = snapshot?.entries[provider] ?? [];
  if (!purpose) return [entries.filter((entry) => entry.purpose !== "KNOWLEDGE_EMBED")];
  const reserved = entries.filter((entry) => entry.purpose === purpose);
  // Passage embeddings prefer their own keys, then borrow shared keys (ordered in `candidates` so the keys generation
  // and corpus embeddings are on now come last), so a dead dedicated key never stops extraction.
  if (purpose === "KNOWLEDGE_EMBED") return [reserved, entries.filter((entry) => entry.purpose === "ALL")];
  const shared = entries.filter((entry) => entry.purpose === "ALL");
  const mine = purpose === "GENERATE" ? 0 : 1;
  return [
    reserved,
    shared.filter((_, index) => index % 2 === mine),
    shared.filter((_, index) => index % 2 !== mine),
  ];
}

/**
 * A dedicated passage key can serve a call now. Rejected or resting dedicated keys do not count, so passages then use
 * the platform embedding connection (when one is active) instead of failing on dead keys.
 */
export async function hasKnowledgeEmbeddingKeys(): Promise<boolean> {
  await refreshApiKeys();
  const now = Date.now();
  return snapshot?.entries.GEMINI.some((entry) => entry.purpose === "KNOWLEDGE_EMBED" && usable(entry, now)) ?? false;
}

const cursorKey = (provider: ApiKeyProvider, purpose: ApiKeyPurpose | undefined, group: number) => `${provider}:${purpose ?? "ANY"}:${group}`;

/** Pool keys in the order calls try them: usable keys by priority (the purpose's own keys first), then the env key. */
function candidates(provider: ApiKeyProvider, purpose?: ApiKeyPurpose, now = Date.now(), rotate = true): SelectedApiKey[] {
  const out: SelectedApiKey[] = [];
  // Shared keys borrowed by passage embeddings: the ones neither corpus embeddings nor generation would pick now go
  // first, then generation's, then corpus embeddings' key, so the two embedding workers stay on different keys.
  const busy = purpose === "KNOWLEDGE_EMBED"
    ? new Map([[candidates(provider, "GENERATE", now, false)[0]?.id, 1], [candidates(provider, "EMBED", now, false)[0]?.id, 2]].filter(([id]) => id) as Array<[string, number]>)
    : null;
  poolFor(provider, purpose).forEach((group, index) => {
    let ready = group.filter((entry) => usable(entry, now));
    if (busy && index > 0) ready = ready.map((entry, order) => ({ entry, order })).sort((a, b) => (busy.get(a.entry.id) ?? 0) - (busy.get(b.entry.id) ?? 0) || a.order - b.order).map(({ entry }) => entry);
    if (rotate && apiKeyPoolSpreads() && ready.length > 1 && !(busy && index > 0)) {
      const key = cursorKey(provider, purpose, index);
      const position = cursor.get(key) ?? 0;
      cursor.set(key, position + 1);
      const start = position % ready.length;
      ready = [...ready.slice(start), ...ready.slice(0, start)];
    }
    for (const entry of ready) out.push({ id: entry.id, get secret() { return entry.secret; }, ...(entry.endpoint ? { endpoint: entry.endpoint } : {}) });
  });
  const fallback = envKey(provider);
  if (fallback && cooldownOf(ENV_ID(provider)) <= now && !localInvalid.has(ENV_ID(provider))) out.push({ id: null, secret: fallback });
  return out;
}

/**
 * The key a call should use now: the first usable pool key, else the env key. When every key is cooling down it
 * returns the one that recovers first (or the env key), so the provider's own error reaches the caller.
 * Dedicated passage keys respect quota cooldowns and can only retry short, per-minute limits.
 * Call `refreshApiKeys()` first in long-lived code paths.
 */
export function currentApiKey(provider: ApiKeyProvider, purpose?: ApiKeyPurpose): SelectedApiKey | null {
  const first = candidates(provider, purpose)[0];
  if (first) return first;
  const fallback = envKey(provider);
  if (fallback) return { id: null, secret: fallback };
  const now = Date.now();
  const entries = poolFor(provider, purpose).flat().filter((entry) =>
    !entry.invalid && !localInvalid.has(entry.id) && (purpose !== "KNOWLEDGE_EMBED" || cooldownOf(entry.id, entry, false) <= now),
  );
  const soonest = entries.sort((a, b) => cooldownOf(a.id, a) - cooldownOf(b.id, b))[0];
  return soonest ? { id: soonest.id, get secret() { return soonest.secret; }, ...(soonest.endpoint ? { endpoint: soonest.endpoint } : {}) } : null;
}

/**
 * The usable keys of the provider in the order calls try them, without the env key. For callers that pick a key
 * themselves (paper extraction picks an OPENAI_COMPATIBLE endpoint per paper). Call `refreshApiKeys()` first.
 */
export function readyApiKeys(provider: ApiKeyProvider): SelectedApiKey[] {
  return candidates(provider).filter((key) => key.id !== null);
}

/** True when any key (pool or env) can be used for the provider; refreshes the pool first. */
export async function hasApiKey(provider: ApiKeyProvider): Promise<boolean> {
  await refreshApiKeys();
  return Boolean(envKey(provider)) || (snapshot?.entries[provider].some((entry) => !entry.invalid) ?? false);
}

/** Maps a secret back to its pool entry, for callers that only carry the key inside a URL. */
export function apiKeyIdForSecret(provider: ApiKeyProvider, secret: string): string | null | undefined {
  if (secret && secret === envKey(provider)) return null;
  return snapshot?.entries[provider].find((entry) => entry.secret === secret)?.id;
}

export function reportApiKeySuccess(key: SelectedApiKey): void {
  if (!key.id) return;
  const pending = pendingSuccess.get(key.id);
  pendingSuccess.set(key.id, { count: (pending?.count ?? 0) + 1, at: new Date() });
}

/** Takes a rejected key out of rotation in this process now and in every process through the database. */
export function reportApiKeyFailure(provider: ApiKeyProvider, key: SelectedApiKey, failure: ApiKeyFailure): void {
  const id = key.id ?? ENV_ID(provider);
  const now = new Date();
  const lastError = failure.reason.slice(0, MAX_ERROR_LENGTH);
  if (failure.kind === "INVALID") localInvalid.set(id, now.getTime());
  else localCooldown.set(id, { until: now.getTime() + (failure.cooldownMs ?? DEFAULT_COOLDOWN_MS), markedAt: now.getTime() });
  logger.warn({ provider, keyId: key.id ?? "env", kind: failure.kind, reason: lastError }, "platform API key rejected; rotating to the next key");
  if (!key.id) return;
  void getPrisma().platformApiKey.updateMany({
    where: { id: key.id },
    data: {
      ...(failure.kind === "INVALID" ? { invalidAt: now } : { cooldownUntil: new Date(now.getTime() + (failure.cooldownMs ?? DEFAULT_COOLDOWN_MS)) }),
      lastError,
      lastErrorAt: now,
      failureCount: { increment: 1 },
    },
  }).catch((error: unknown) => logger.warn({ err: error, id: key.id }, "could not record the API key failure"));
}

/**
 * A key hit a short limit (requests per minute). It rests in this process only, for `ms`; nothing is written to the
 * database or shown as an error, because the key is fine and recovers by itself.
 */
export function reportApiKeyRateLimited(provider: ApiKeyProvider, key: SelectedApiKey, ms: number): void {
  const id = key.id ?? ENV_ID(provider);
  localRateLimit.set(id, Math.max(localRateLimit.get(id) ?? 0, Date.now() + ms));
  logger.debug({ provider, keyId: key.id ?? "env", restMs: ms }, "API key rate-limited; moving to the next key");
}

/** Milliseconds until the first key of the provider is ready again (0 when one is ready now). */
export function msUntilApiKeyReady(provider: ApiKeyProvider, purpose?: ApiKeyPurpose): number {
  const now = Date.now();
  const ids = [...poolFor(provider, purpose).flat().filter((entry) => !entry.invalid && !localInvalid.has(entry.id)).map((entry) => cooldownOf(entry.id, entry))];
  if (envKey(provider) && !localInvalid.has(ENV_ID(provider))) ids.push(cooldownOf(ENV_ID(provider)));
  if (!ids.length) return 0;
  return Math.max(0, Math.min(...ids) - now);
}

/**
 * Runs `call` with the current key and, when `classify` says the provider rejected that key, retries with the next
 * usable key until one succeeds or none is left. Any other error is thrown unchanged. The last key's error is
 * thrown when every key was rejected.
 */
export async function withApiKey<T>(
  provider: ApiKeyProvider,
  call: (key: SelectedApiKey) => Promise<T>,
  classify: (error: unknown) => ApiKeyFailure | null,
  /** With API_KEY_POOL_STRATEGY=spread: how long a key must rest after a per-minute limit, or null when it is not one. */
  rateLimitMs?: (error: unknown) => number | null,
  /** The kind of call, so a key reserved for the other kind is never used. */
  purpose?: ApiKeyPurpose,
): Promise<T> {
  await refreshApiKeys();
  const tried = new Set<string>();
  let key = currentApiKey(provider, purpose);
  if (!key) return call({ id: null, secret: "" });
  for (;;) {
    tried.add(key.id ?? ENV_ID(provider));
    try {
      const result = await call(key);
      reportApiKeySuccess(key);
      return result;
    } catch (error) {
      const failure = classify(error);
      if (!failure) {
        const restMs = apiKeyPoolSpreads() && rateLimitMs ? rateLimitMs(error) : null;
        if (restMs === null) throw error;
        reportApiKeyRateLimited(provider, key, restMs);
        const next = candidates(provider, purpose).find((candidate) => !tried.has(candidate.id ?? ENV_ID(provider)));
        if (!next) throw error; // every key is resting: the caller's own backoff waits it out
        key = next;
        continue;
      }
      reportApiKeyFailure(provider, key, failure);
      const next = candidates(provider, purpose).find((candidate) => !tried.has(candidate.id ?? ENV_ID(provider)));
      if (!next) throw error;
      key = next;
    }
  }
}

/** Test hook: forget all cached state. */
export function resetApiKeyPoolForTests(): void {
  snapshot = null;
  inFlight = null;
  localCooldown.clear();
  localInvalid.clear();
  localRateLimit.clear();
  pendingSuccess.clear();
  cursor.clear();
}
