import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";
import { env } from "../../config/env.js";
import { logger } from "../../infrastructure/logger.js";

/**
 * Firebase Cloud Messaging HTTP v1 sender for the Flutter app. Authenticates
 * with the service-account key (OAuth 2.0 JWT bearer grant), so no Firebase
 * SDK is needed. The access token is cached until shortly before it expires.
 */

const ServiceAccountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().email(),
  private_key: z.string().includes("PRIVATE KEY"),
});
type ServiceAccount = z.infer<typeof ServiceAccountSchema>;

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const EARLY_REFRESH_MS = 60_000;

/** Android notification channel created by the app (see flutter push setup). */
export const FCM_ANDROID_CHANNEL_ID = "lumigap_default";

export type FcmSendResult =
  /** Delivered to FCM. */
  | "ok"
  /** The token is no longer valid: disable it. */
  | "unregistered"
  /** Worth retrying later (quota, server error, network). */
  | "transient"
  /** Rejected for another reason (bad payload, auth): do not retry this token now. */
  | "failed";

export interface FcmMessage {
  title: string;
  body: string;
  data: Record<string, string>;
}

let account: ServiceAccount | null | undefined;
let warnedInvalid = false;

/** The parsed service account, or null when FCM is not configured (or misconfigured). */
export function fcmServiceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  const raw = env.FCM_SERVICE_ACCOUNT_JSON_BASE64;
  if (!raw) return (account = null);
  try {
    account = ServiceAccountSchema.parse(JSON.parse(Buffer.from(raw, "base64").toString("utf8")));
  } catch {
    if (!warnedInvalid) logger.error("FCM_SERVICE_ACCOUNT_JSON_BASE64 is not a valid service-account key; FCM push disabled");
    warnedInvalid = true;
    account = null;
  }
  return account;
}

let cached: { token: string; expiresAt: number } | null = null;
let inflight: Promise<string> | null = null;

async function fetchAccessToken(sa: ServiceAccount): Promise<string> {
  const key = await importPKCS8(sa.private_key, "RS256");
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) throw new Error(`FCM OAuth token request failed with HTTP ${response.status}`);
  const payload = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!payload.access_token) throw new Error("FCM OAuth token response has no access_token");
  cached = { token: payload.access_token, expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000 };
  return payload.access_token;
}

/** One token request at a time; concurrent sends share it. */
async function accessToken(sa: ServiceAccount, force = false): Promise<string> {
  if (!force && cached && cached.expiresAt - EARLY_REFRESH_MS > Date.now()) return cached.token;
  if (!inflight) inflight = fetchAccessToken(sa).finally(() => { inflight = null; });
  return inflight;
}

interface FcmErrorBody {
  error?: {
    status?: string;
    details?: Array<{ errorCode?: string; fieldViolations?: Array<{ field?: string }> }>;
  };
}

function errorCodes(body: unknown): string[] {
  const error = (body as FcmErrorBody | null)?.error;
  return [error?.status, ...(error?.details ?? []).map((detail) => detail.errorCode)].filter((code): code is string => Boolean(code));
}

/** True only when FCM names the token field as the invalid argument (not the payload). */
function tokenRejected(body: unknown): boolean {
  const details = (body as FcmErrorBody | null)?.error?.details ?? [];
  return details.some((detail) => detail.fieldViolations?.some((violation) => violation.field === "message.token"));
}

/** Sends one message to one device token. Never throws for an HTTP outcome. */
export async function sendFcm(token: string, message: FcmMessage): Promise<FcmSendResult> {
  const sa = fcmServiceAccount();
  if (!sa) return "failed";
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
  const payload = JSON.stringify({
    message: {
      token,
      notification: { title: message.title, body: message.body },
      data: message.data,
      android: { priority: "HIGH", notification: { channel_id: FCM_ANDROID_CHANNEL_ID } },
    },
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    let response: Response;
    try {
      const bearer = await accessToken(sa, attempt > 0);
      response = await fetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
        body: payload,
      });
    } catch (err) {
      logger.warn({ err }, "FCM request failed before a response");
      return "transient";
    }
    if (response.ok) return "ok";
    // An expired or revoked access token: fetch a new one once.
    if (response.status === 401 && attempt === 0) continue;
    const body: unknown = await response.json().catch(() => null);
    const codes = errorCodes(body);
    if (response.status === 404 || codes.includes("UNREGISTERED")) return "unregistered";
    // A malformed token. Any other INVALID_ARGUMENT is our payload: never drop
    // every user's token because of it.
    if (response.status === 400 && tokenRejected(body)) return "unregistered";
    if (response.status === 429 || response.status >= 500) return "transient";
    logger.warn({ status: response.status, codes }, "FCM rejected a message");
    return "failed";
  }
  return "failed";
}

/** Test hook: forget the cached key and token. */
export function resetFcmClientForTests(): void {
  account = undefined;
  warnedInvalid = false;
  cached = null;
  inflight = null;
}
