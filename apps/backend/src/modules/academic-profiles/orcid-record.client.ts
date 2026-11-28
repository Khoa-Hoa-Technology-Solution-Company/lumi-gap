import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { redis } from "../../infrastructure/redis.js";
import { isValidOrcid } from "./dto/academic-profile.schema.js";

export type OrcidApiEnvironment = "PRODUCTION" | "SANDBOX";

const ALLOWED_PUBLIC_API_HOSTS: Record<OrcidApiEnvironment, { tokenBase: string; apiBase: string }> = {
  PRODUCTION: {
    tokenBase: "https://orcid.org",
    apiBase: "https://pub.orcid.org",
  },
  SANDBOX: {
    tokenBase: "https://sandbox.orcid.org",
    apiBase: "https://pub.sandbox.orcid.org",
  },
};

const TOKEN_TIMEOUT_MS = 10_000;
const RECORD_TIMEOUT_MS = 12_000;
const MAX_TOKEN_BYTES = 16_384;
const MAX_RECORD_BYTES = 2 * 1024 * 1024; // 2 MB cap per ORCID record payload
const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 3_000;

const publicTokenResponseSchema = z.object({
  access_token: z.string().min(1).max(2048),
  token_type: z.string().refine((v) => v.toLowerCase() === "bearer", "Unsupported token_type"),
  scope: z.string().refine((v) => v.split(/\s+/).includes("/read-public"), "Unexpected token scope"),
  expires_in: z.number().int().positive().optional(),
});

const memoryTokenCache = new Map<string, { token: string; expiresAtMs: number }>();

export function configuredOrcidEnvironment(): OrcidApiEnvironment {
  return env.ORCID_BASE_URL === "https://orcid.org" ? "PRODUCTION" : "SANDBOX";
}

export function orcidEnvironmentFromUrl(profileUrl?: string | null): OrcidApiEnvironment {
  if (profileUrl?.startsWith("https://sandbox.orcid.org/")) return "SANDBOX";
  return "PRODUCTION";
}

export function isOrcidPublicApiConfigured(): boolean {
  return Boolean(env.ORCID_CLIENT_ID?.trim() && env.ORCID_CLIENT_SECRET?.trim());
}

export function resetOrcidPublicTokenCacheForTests(): void {
  memoryTokenCache.clear();
}

function tokenCacheKey(environment: OrcidApiEnvironment, clientId: string): string {
  const digest = createHash("sha256").update(`${environment}:${clientId}`).digest("hex").slice(0, 24);
  return `orcid:public-token:${digest}`;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw AppError.serviceUnavailable("ORCID public record response exceeded safety size limits.");
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw AppError.serviceUnavailable("ORCID public record response exceeded safety size limits.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), MAX_RETRY_AFTER_MS);
  }
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), MAX_RETRY_AFTER_MS);
  }
  return null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function fetchWithBoundedRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ status: number; bodyText: string }> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status === 429) {
        const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
        if (attempt < MAX_RETRIES && retryAfterMs !== null) {
          await sleep(retryAfterMs);
          continue;
        }
        throw new AppError(
          429,
          "ORCID_RATE_LIMITED",
          "ORCID Public API is currently rate-limiting requests. Please try again in a few moments.",
        );
      }

      if (response.status >= 500 && attempt < MAX_RETRIES) {
        const backoff = Math.min(250 * 2 ** attempt + Math.floor(Math.random() * 120), 1500);
        await sleep(backoff);
        continue;
      }

      const bodyText = await readBoundedText(response, maxBytes);
      return { status: response.status, bodyText };
    } catch (error) {
      if (error instanceof AppError) throw error;
      lastError = error;
      if (attempt < MAX_RETRIES) {
        const backoff = Math.min(250 * 2 ** attempt + Math.floor(Math.random() * 120), 1500);
        await sleep(backoff);
        continue;
      }
    }
  }
  void lastError;
  throw new AppError(
    503,
    "ORCID_API_UNAVAILABLE",
    "ORCID Public API is temporarily unavailable. Your connected ORCID link remains intact.",
  );
}

/**
 * Obtains and caches an application-level `/read-public` OAuth token using client credentials.
 * Token is kept strictly server-side and never exposed to clients or logs.
 */
async function getPublicReadToken(environment: OrcidApiEnvironment): Promise<string> {
  const clientId = env.ORCID_CLIENT_ID?.trim();
  const clientSecret = env.ORCID_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new AppError(
      503,
      "ORCID_NOT_CONFIGURED",
      "ORCID Public API is not configured on this server.",
    );
  }
  if (configuredOrcidEnvironment() !== environment) {
    throw AppError.conflict(
      environment === "SANDBOX"
        ? "This ORCID link belongs to ORCID Sandbox, which does not match the server's configured ORCID environment."
        : "This ORCID link belongs to Production ORCID, which does not match the server's configured ORCID environment.",
      "ORCID_ENVIRONMENT_MISMATCH",
    );
  }

  const key = tokenCacheKey(environment, clientId);
  const now = Date.now();
  const memCached = memoryTokenCache.get(key);
  if (memCached && memCached.expiresAtMs > now + 15_000) {
    return memCached.token;
  }

  try {
    const redisToken = await redis.get(key);
    if (redisToken) {
      memoryTokenCache.set(key, { token: redisToken, expiresAtMs: now + 60_000 });
      return redisToken;
    }
  } catch {
    // Non-fatal: fall through to fresh token exchange
  }

  const host = ALLOWED_PUBLIC_API_HOSTS[environment];
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "client_credentials",
    scope: "/read-public",
  });

  const { status, bodyText } = await fetchWithBoundedRetry(
    `${host.tokenBase}/oauth/token`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    },
    TOKEN_TIMEOUT_MS,
    MAX_TOKEN_BYTES,
  );

  if (status < 200 || status >= 300) {
    throw new AppError(
      503,
      "ORCID_TOKEN_EXCHANGE_FAILED",
      "ORCID could not authorize public record read access right now. Your ORCID connection remains valid.",
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyText);
  } catch {
    throw new AppError(
      503,
      "ORCID_TOKEN_INVALID",
      "ORCID returned an unreadable authorization response.",
    );
  }

  const parsed = publicTokenResponseSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new AppError(
      503,
      "ORCID_TOKEN_INVALID",
      "ORCID returned an unexpected authorization token payload.",
    );
  }

  const ttlSeconds = Math.max(60, Math.min((parsed.data.expires_in ?? 3600) - 120, 86_400));
  memoryTokenCache.set(key, {
    token: parsed.data.access_token,
    expiresAtMs: now + ttlSeconds * 1000,
  });
  try {
    await redis.set(key, parsed.data.access_token, "EX", ttlSeconds);
  } catch {
    // Non-fatal: in-memory cache still holds the token
  }

  return parsed.data.access_token;
}

/**
 * Fetches an authenticated user's public ORCID v3.0 record from the official allowlisted Public API host.
 * Only reads public data via `/read-public`; never requests Member API or write-back scopes.
 */
export async function fetchOrcidPublicRecord(
  orcid: string,
  environment: OrcidApiEnvironment,
): Promise<Record<string, unknown>> {
  const cleanOrcid = orcid.trim().toUpperCase();
  if (!isValidOrcid(cleanOrcid)) {
    throw AppError.badRequest("Invalid ORCID identifier.", "INVALID_ORCID");
  }

  const host = ALLOWED_PUBLIC_API_HOSTS[environment];
  const accessToken = await getPublicReadToken(environment);
  const url = `${host.apiBase}/v3.0/${encodeURIComponent(cleanOrcid)}/record`;

  const { status, bodyText } = await fetchWithBoundedRetry(
    url,
    {
      method: "GET",
      headers: {
        Accept: "application/vnd.orcid+json",
        Authorization: `Bearer ${accessToken}`,
      },
    },
    RECORD_TIMEOUT_MS,
    MAX_RECORD_BYTES,
  );

  if (status === 404) {
    throw new AppError(
      404,
      "ORCID_RECORD_NOT_FOUND",
      "No public ORCID record could be found for this ORCID iD.",
    );
  }
  if (status === 401 || status === 403) {
    // Clear cached token once in case it was revoked or expired early
    const clientId = env.ORCID_CLIENT_ID?.trim();
    if (clientId) {
      const key = tokenCacheKey(environment, clientId);
      memoryTokenCache.delete(key);
      await redis.del(key).catch(() => {});
    }
    throw new AppError(
      503,
      "ORCID_PUBLIC_READ_UNAUTHORIZED",
      "ORCID Public API declined the public record request. Please try again shortly.",
    );
  }
  if (status < 200 || status >= 300) {
    throw new AppError(
      503,
      "ORCID_API_UNAVAILABLE",
      "ORCID Public API could not return the public record right now.",
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw new AppError(
      503,
      "ORCID_PAYLOAD_INVALID",
      "ORCID returned a malformed public record payload.",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AppError(
      503,
      "ORCID_PAYLOAD_INVALID",
      "ORCID returned an unexpected public record structure.",
    );
  }
  return parsed as Record<string, unknown>;
}
