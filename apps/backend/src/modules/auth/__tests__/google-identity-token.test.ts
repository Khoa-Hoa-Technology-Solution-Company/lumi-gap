import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

const state = vi.hoisted(() => ({ resolveKey: null as ReturnType<typeof createLocalJWKSet> | null }));
vi.mock("jose", async importOriginal => {
  const actual = await importOriginal<typeof import("jose")>();
  return { ...actual, createRemoteJWKSet: () => (...args: Parameters<ReturnType<typeof actual.createLocalJWKSet>>) => state.resolveKey!(...args) };
});
vi.mock("../../../config/env.js", () => ({ env: {
  GOOGLE_CLIENT_ID: "lumi-gap-test.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "test-only-not-a-credential",
  GOOGLE_CALLBACK_URL: "http://localhost:4000/api/v1/auth/google/callback", PUBLIC_WEB_ORIGIN: "http://localhost:8080", CORS_ORIGIN: "http://localhost:8080",
} }));
vi.mock("../../../infrastructure/redis.js", () => ({ redis: { set: vi.fn(), getdel: vi.fn() } }));
import { redis } from "../../../infrastructure/redis.js";
import { googleOidcService } from "../google-oidc.service.js";
import { googleIdentityMayRecogniseInstitution } from "../../academic-profiles/academic-identity.policy.js";

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
const audience = "lumi-gap-test.apps.googleusercontent.com";
beforeAll(async () => { keys = await generateKeyPair("RS256"); state.resolveKey = createLocalJWKSet({ keys: [{ ...await exportJWK(keys.publicKey), kid: "qa" }] }); });
beforeEach(() => { vi.mocked(redis.getdel).mockResolvedValue(JSON.stringify({ nonce: "expected-nonce", codeVerifier: "qa-pkce", returnOrigin: "http://localhost:8080" })); });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
async function exchange(payload: Record<string, unknown> = {}, options: { audience?: string | string[]; issuer?: string; expires?: string; wrongKey?: boolean; omitIat?: boolean; omitExp?: boolean } = {}) {
  const signing = options.wrongKey ? await generateKeyPair("RS256") : keys;
  const jwt = new SignJWT({ nonce: "expected-nonce", email: "staff@university.edu", email_verified: true, hd: "university.edu", ...payload })
    .setProtectedHeader({ alg: "RS256", kid: "qa" }).setSubject("google-user").setIssuer(options.issuer ?? "https://accounts.google.com")
    .setAudience(options.audience ?? audience);
  if (!options.omitIat) jwt.setIssuedAt();
  if (!options.omitExp) jwt.setExpirationTime(options.expires ?? "2m");
  const token = await jwt.sign(signing.privateKey);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ id_token: token }), { status: 200, headers: { "content-type": "application/json" } })));
  return googleOidcService.exchange("authorization-code", "one-time-state");
}
describe("verified Google identity before institution recognition", () => {
  it("validates the signed ID token and passes matching hosted-domain proof to recognition", async () => {
    const result = await exchange();
    expect(result.identity).toMatchObject({ email: "staff@university.edu", hostedDomain: "university.edu", emailVerified: true });
    expect(googleIdentityMayRecogniseInstitution(result.identity)).toBe(true);
  });
  it.each([
    ["wrong audience", {}, { audience: "another-client" }],
    ["wrong issuer", {}, { issuer: "https://attacker.example" }],
    ["expired token", {}, { expires: "-1h" }],
    ["wrong signing key", {}, { wrongKey: true }],
    ["wrong nonce", { nonce: "another-nonce" }, {}],
    ["malformed hosted domain", { hd: ["university.edu"] }, {}],
    ["empty hosted domain", { hd: "" }, {}],
    ["missing issuance time", {}, { omitIat: true }],
    ["missing expiration", {}, { omitExp: true }],
    ["incorrect authorized party", { azp: "another-client" }, {}],
    ["multiple audiences without authorized party", {}, { audience: [audience, "another-client"] }],
  ])("rejects %s", async (_name, payload, options) => {
    await expect(exchange(payload, options)).rejects.toMatchObject({ statusCode: 401 });
  });
  it("does not infer an institution from an inconsistent hosted domain", async () => {
    const result = await exchange({ hd: "other.edu" });
    expect(googleIdentityMayRecogniseInstitution(result.identity)).toBe(false);
  });
  it("accepts multiple audiences only with this client as authorized party", async () => {
    expect((await exchange({ azp: audience }, { audience: [audience, "another-client"] })).identity.subject).toBe("google-user");
  });
  it("expires the recent authenticated link context before making a token request", async () => {
    vi.mocked(redis.getdel).mockResolvedValue(JSON.stringify({ nonce: "expected-nonce", codeVerifier: "qa-pkce", link: { userId: "owner", sessionId: "session", startedAt: Date.now() - 301_000 } }));
    const fetchSpy = vi.fn(); vi.stubGlobal("fetch", fetchSpy);
    await expect(googleOidcService.exchange("code", "expired-link")).rejects.toMatchObject({ code: "GOOGLE_OAUTH_EXPIRED" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it("requires an unused OAuth state before exchanging any token", async () => {
    vi.mocked(redis.getdel).mockResolvedValue(null);
    const fetchSpy = vi.fn(); vi.stubGlobal("fetch", fetchSpy);
    await expect(googleOidcService.exchange("code", "consumed-state")).rejects.toMatchObject({ statusCode: 401 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
