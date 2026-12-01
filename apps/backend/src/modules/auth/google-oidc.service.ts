import crypto from "node:crypto";
import { z } from "zod";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "../../config/env.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { redis } from "../../infrastructure/redis.js";
import type { GoogleIdentity } from "./auth.service.js";

const STATE_TTL_SECONDS = 10 * 60;
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
type GoogleLinkContext = { userId: string; sessionId: string };
type StoredState = { nonce: string; codeVerifier: string; returnOrigin?: string; invitationToken?: string; mobile?: MobileOAuthClient; link?: GoogleLinkContext & { startedAt: number } };
type GoogleExchangeResult = { identity: GoogleIdentity; returnOrigin: string; invitationToken?: string; link?: GoogleLinkContext };

async function consumeState(state: string): Promise<StoredState> {
  const raw = await redis.getdel(stateKey(state));
  if (!raw) throw new AppError(401, "GOOGLE_OAUTH_EXPIRED", "Google sign-in state is invalid or expired.");
  try {
    const saved = JSON.parse(raw) as StoredState;
    if (!saved.nonce || !saved.codeVerifier || saved.link && (!Number.isFinite(saved.link.startedAt) || Date.now() - saved.link.startedAt > 5 * 60_000)) throw new Error("Expired state");
    if (saved.mobile && !isAllowedMobileRedirectUri(saved.mobile.redirectUri)) delete saved.mobile;
    saved.returnOrigin = resolveOAuthReturnOrigin(saved.returnOrigin);
    return saved;
  } catch { throw new AppError(401, "GOOGLE_OAUTH_EXPIRED", "Google sign-in state is invalid or expired."); }
}

function stateKey(state: string): string {
  return `oauth:google:state:${crypto.createHash("sha256").update(state).digest("hex")}`;
}

function configured(): { clientId: string; clientSecret: string } {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw AppError.serviceUnavailable("Google sign-in is not configured");
  }
  return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET };
}

export function resolveOAuthReturnOrigin(candidate?: string): string {
  const allowed = [
    ...(env.PUBLIC_WEB_ORIGIN ? [env.PUBLIC_WEB_ORIGIN.trim()] : []),
    ...env.CORS_ORIGIN.split(",").map((value) => value.trim()),
  ].filter(Boolean);
  const fallback = allowed[0] ?? "http://localhost:3000";
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    const normalized = parsed.origin;
    return allowed.some((origin) => new URL(origin).origin === normalized) ? normalized : fallback;
  } catch {
    return fallback;
  }
}

/**
 * The mobile app that started a sign-in: where to send the one-time code, and the
 * PKCE challenge the app must answer when it exchanges that code.
 */
export interface MobileOAuthClient {
  redirectUri: string;
  codeChallenge: string;
}

/** Exact match against MOBILE_OAUTH_REDIRECT_URIS; anything else is refused, never rewritten. */
export function isAllowedMobileRedirectUri(candidate: string): boolean {
  return env.MOBILE_OAUTH_REDIRECT_URIS.includes(candidate);
}

export const googleOidcService = {
  async authorizationUrl(returnOrigin?: string, invitationToken?: string, mobile?: MobileOAuthClient, link?: GoogleLinkContext): Promise<string> {
    const { clientId } = configured();
    if (mobile && !isAllowedMobileRedirectUri(mobile.redirectUri)) {
      throw AppError.badRequest("redirectUri is not an allowed mobile redirect");
    }
    const state = crypto.randomBytes(32).toString("base64url");
    const nonce = crypto.randomBytes(32).toString("base64url");
    const codeVerifier = crypto.randomBytes(48).toString("base64url");
    const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
    const saved: StoredState = { nonce, codeVerifier, returnOrigin: resolveOAuthReturnOrigin(returnOrigin), invitationToken, mobile, link: link ? { ...link, startedAt: Date.now() } : undefined };
    const stored = await redis.set(stateKey(state), JSON.stringify(saved), "EX", STATE_TTL_SECONDS, "NX");
    if (stored !== "OK") throw AppError.serviceUnavailable("Unable to start Google sign-in");
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", clientId);
    url.searchParams.set("redirect_uri", env.GOOGLE_CALLBACK_URL);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("prompt", "select_account");
    return url.toString();
  },

  /**
   * Reads (and consumes) the saved state. Split from `exchange` so the callback
   * knows which client to answer even when the Google step then fails.
   */
  async consumeState(state: string): Promise<StoredState> {
    return consumeState(state);
  },

  async exchange(code: string, state: string): Promise<GoogleExchangeResult> {
    return this.exchangeSaved(code, await this.consumeState(state));
  },

  async exchangeSaved(code: string, saved: StoredState): Promise<GoogleExchangeResult> {
    const { clientId, clientSecret } = configured();

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: env.GOOGLE_CALLBACK_URL,
        grant_type: "authorization_code",
        code_verifier: saved.codeVerifier,
      }),
    });
    if (!response.ok) throw AppError.unauthorized("Google sign-in could not be completed");
    const tokenSet = await response.json() as { id_token?: string };
    if (!tokenSet.id_token) throw AppError.unauthorized("Google identity token is missing");

    let payload: Awaited<ReturnType<typeof jwtVerify>>["payload"] | undefined;
    for (const issuer of GOOGLE_ISSUERS) {
      try {
        payload = (await jwtVerify(tokenSet.id_token, GOOGLE_JWKS, {
          algorithms: ["RS256"], audience: clientId, issuer, requiredClaims: ["sub", "email", "email_verified", "exp", "iat", "nonce"],
        })).payload;
        break;
      } catch { /* Try Google's alternate canonical issuer. */ }
    }
    if (!payload || payload.nonce !== saved.nonce || typeof payload.sub !== "string" || !payload.sub.trim() || payload.sub.length > 255
      || (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId)
      || (payload.azp !== undefined && payload.azp !== clientId)
      || !z.string().email().max(320).safeParse(payload.email).success || typeof payload.email_verified !== "boolean"
      || (payload.hd !== undefined && (typeof payload.hd !== "string" || !payload.hd.trim()))) {
      throw AppError.unauthorized("Google identity token is invalid");
    }
    return {
      returnOrigin: resolveOAuthReturnOrigin(saved.returnOrigin),
      invitationToken: saved.invitationToken,
      link: saved.link,
      identity: {
        subject: payload.sub,
        email: payload.email as string,
        emailVerified: payload.email_verified,
        name: typeof payload.name === "string" ? payload.name : payload.email as string,
        picture: typeof payload.picture === "string" ? payload.picture : undefined,
        hostedDomain: typeof payload.hd === "string" ? payload.hd : undefined,
      },
    };
  },

  async cancel(state: string): Promise<string> {
    return resolveOAuthReturnOrigin((await consumeState(state)).returnOrigin);
  },
};
