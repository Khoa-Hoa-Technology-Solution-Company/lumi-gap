import crypto from "node:crypto";
import type { AgentAiConnection, AgentAiSettings } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { auditService } from "../audit/audit.service.js";
import { normalizeAiBaseUrl } from "../user-ai/provider-http.js";
import { decryptAiKey, encryptAiKey } from "../user-ai/user-ai.crypto.js";
import { discoverModels } from "../user-ai/user-ai.service.js";
import type { AiConnectionDraft } from "../user-ai/user-ai.schema.js";
import { agentKeyScope, invalidateAgentAi } from "./agent-ai.runtime.js";
import type { SaveAgentAiConnectionInput } from "./agent.schema.js";

const MAX_CONNECTIONS = 20;

type Row = { id: string; name: string; provider: string; baseUrl: string; model: string; encryptedKey: string | null; isActive: boolean; updatedAt: Date };
function publicConnection(row: Row): AgentAiConnection {
  return { id: row.id, name: row.name, provider: row.provider as AgentAiConnection["provider"], baseUrl: row.baseUrl, model: row.model, hasApiKey: Boolean(row.encryptedKey), isActive: row.isActive, updatedAt: row.updatedAt.toISOString() };
}

async function existing(id: string) {
  const row = await getPrisma().agentAiConnection.findUnique({ where: { id } });
  if (!row) throw AppError.notFound("Agent AI connection not found");
  return row;
}

/** A saved key is reused only for the same endpoint and protocol. */
async function resolveDraft(input: AiConnectionDraft) {
  const baseUrl = normalizeAiBaseUrl(input.baseUrl, input.provider);
  const saved = input.connectionId ? await existing(input.connectionId) : null;
  const canReuseKey = saved?.baseUrl === baseUrl && saved.provider === input.provider;
  const apiKey = input.apiKey || (canReuseKey && saved?.encryptedKey ? decryptAiKey(saved.encryptedKey, agentKeyScope(saved.id)) : "");
  if (input.provider === "gemini" && !apiKey) throw AppError.badRequest("Enter a Gemini API key. Changing the Base URL requires entering the key again.");
  return { saved, baseUrl, apiKey, provider: input.provider };
}

/** Admin management of the AI connection used only by the LumiGap Agent. */
export const agentAiService = {
  async list(): Promise<AgentAiSettings> {
    const rows = await getPrisma().agentAiConnection.findMany({ orderBy: { createdAt: "asc" } });
    return { connections: rows.map(publicConnection), activeConnectionId: rows.find((row) => row.isActive)?.id ?? null };
  },

  async models(input: AiConnectionDraft) {
    return discoverModels(await resolveDraft(input));
  },

  async save(adminId: string, input: SaveAgentAiConnectionInput) {
    const connection = await resolveDraft(input);
    const models = await discoverModels(connection);
    if (!models.some((option) => option.id === input.model)) throw AppError.badRequest("Choose a model returned by Fetch models for this connection");
    if (!connection.saved && await getPrisma().agentAiConnection.count() >= MAX_CONNECTIONS) throw AppError.badRequest(`You can save up to ${MAX_CONNECTIONS} agent AI connections`);
    // The id is fixed before encrypting, because the key is bound to it.
    const id = connection.saved?.id ?? crypto.randomUUID();
    const data = { name: input.name, provider: connection.provider, baseUrl: connection.baseUrl, model: input.model, encryptedKey: connection.apiKey ? encryptAiKey(connection.apiKey, agentKeyScope(id)) : null };
    let saved: Row;
    if (connection.saved) {
      saved = await getPrisma().agentAiConnection.update({ where: { id }, data });
    } else {
      // The first connection is used right away: an admin who adds a key expects the agent to run on it.
      const noneActive = !await getPrisma().agentAiConnection.findFirst({ where: { isActive: true }, select: { id: true } });
      try {
        saved = await getPrisma().agentAiConnection.create({ data: { ...data, id, createdById: adminId, isActive: noneActive } });
      } catch (error) {
        // Another admin activated a connection in between (single-active unique index): keep this one inactive.
        if (!noneActive || (error as { code?: string }).code !== "P2002") throw error;
        saved = await getPrisma().agentAiConnection.create({ data: { ...data, id, createdById: adminId } });
      }
    }
    invalidateAgentAi();
    await auditService.log("agent_ai.connection.saved", { userId: adminId, targetTableName: "agent_ai_connections", targetRecordId: id, details: { name: input.name, provider: connection.provider, baseUrl: connection.baseUrl, model: input.model } });
    return publicConnection(saved);
  },

  /** Makes one connection the agent's, or none (the agent then uses the platform AI). */
  async activate(adminId: string, connectionId: string | null) {
    await getPrisma().$transaction(async (tx) => {
      if (connectionId && !await tx.agentAiConnection.findUnique({ where: { id: connectionId } })) throw AppError.notFound("Agent AI connection not found");
      // Deactivate first: the partial unique index allows only one active row.
      await tx.agentAiConnection.updateMany({ where: { isActive: true }, data: { isActive: false } });
      if (connectionId) await tx.agentAiConnection.update({ where: { id: connectionId }, data: { isActive: true } });
    });
    invalidateAgentAi();
    await auditService.log("agent_ai.connection.activated", { userId: adminId, targetTableName: "agent_ai_connections", targetRecordId: connectionId ?? undefined, details: { connectionId } });
    return { activeConnectionId: connectionId };
  },

  async remove(adminId: string, connectionId: string) {
    const result = await getPrisma().agentAiConnection.deleteMany({ where: { id: connectionId } });
    if (!result.count) throw AppError.notFound("Agent AI connection not found");
    invalidateAgentAi();
    await auditService.log("agent_ai.connection.deleted", { userId: adminId, targetTableName: "agent_ai_connections", targetRecordId: connectionId });
  },
};
