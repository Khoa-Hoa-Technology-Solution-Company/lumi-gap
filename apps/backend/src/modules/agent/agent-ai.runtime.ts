import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { decryptAiKey } from "../user-ai/user-ai.crypto.js";
import { withAiRuntime, withPlatformAi, type AiProtocol, type PersonalAiRuntime } from "../user-ai/user-ai.runtime.js";

/** Additional data bound into the encryption of an agent key, so it cannot be swapped with a platform or user key. */
export const agentKeyScope = (connectionId: string) => `agent:${connectionId}`;

/** Each process re-reads the active agent connection at most this often; an admin change applies within it. */
const TTL_MS = 30_000;
let current: { value: PersonalAiRuntime | null; loadedAt: number } | null = null;
let inFlight: Promise<PersonalAiRuntime | null> | null = null;

function toRuntime(row: { id: string; provider: string; baseUrl: string; model: string; encryptedKey: string | null; updatedAt: Date }): PersonalAiRuntime {
  return {
    id: row.id, userId: "agent", provider: row.provider as AiProtocol, baseUrl: row.baseUrl, model: row.model,
    // Decrypted lazily, only when a call is actually made.
    get apiKey() { return row.encryptedKey ? decryptAiKey(row.encryptedKey, agentKeyScope(row.id)) : ""; },
    cacheNamespace: `agent:${row.id}:${row.updatedAt.toISOString()}`,
  };
}

export async function refreshAgentAi(force = false): Promise<PersonalAiRuntime | null> {
  if (!force && current && Date.now() - current.loadedAt < TTL_MS) return current.value;
  inFlight ??= (async () => {
    try {
      const row = await getPrisma().agentAiConnection.findFirst({ where: { isActive: true } });
      current = { value: row ? toRuntime(row) : null, loadedAt: Date.now() };
    } catch (error) {
      logger.warn({ err: error }, "could not load the agent AI connection; using the previous or platform settings");
      current = { value: current?.value ?? null, loadedAt: Date.now() };
    } finally {
      inFlight = null;
    }
    return current.value;
  })();
  return inFlight;
}

export function invalidateAgentAi(): void {
  current = null;
}

/**
 * Runs agent LLM work on the admin's agent connection, else on the platform AI (platform connection or env key).
 * A user's personal AI connection bound by requireAuth is deliberately ignored: agent prompts carry the user's
 * history and memories, which must only reach admin-managed providers.
 */
export async function withAgentAi<T>(operation: () => Promise<T>): Promise<T> {
  const runtime = await refreshAgentAi();
  return runtime ? withAiRuntime(runtime, operation) : withPlatformAi(operation);
}
