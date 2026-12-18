import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";

const env = vi.hoisted(() => ({
  GOOGLE_CLIENT_ID: "lumi-gap-test.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "test-only-not-a-credential",
  GOOGLE_CALLBACK_URL: "http://localhost:4000/api/v1/auth/google/callback",
  PUBLIC_WEB_ORIGIN: "https://lumigap.io.vn",
  CORS_ORIGIN: "http://localhost:3000",
  MOBILE_OAUTH_REDIRECT_URIS: ["lumigap://auth/callback"],
}));
vi.mock("../../../config/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../config/env.js")>();
  return { ...actual, env };
});
const redis = vi.hoisted(() => ({ set: vi.fn(), getdel: vi.fn() }));
vi.mock("../../../infrastructure/redis.js", () => ({ redis }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn() } }));
const authService = vi.hoisted(() => ({ googleLogin: vi.fn() }));
vi.mock("../auth.service.js", () => ({ authService }));
vi.mock("../../../infrastructure/mail/transactional-mail.js", () => ({ resolveLocaleFromAcceptLanguage: () => "vi" }));

import { AppError } from "../../../common/exceptions/app-error.js";
import { isMobileOAuthRedirectUri } from "../../../config/env.js";
import { GoogleStartQuerySchema } from "../dto/auth.schema.js";
import { googleOidcService } from "../google-oidc.service.js";
import { authController, googleLoginErrorCode } from "../auth.controller.js";
import { googleOAuthCookieName } from "../google-oauth-browser-binding.js";

const challenge = "c".repeat(43);
const mobile = { redirectUri: "lumigap://auth/callback", codeChallenge: challenge };

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("MOBILE_OAUTH_REDIRECT_URIS entries", () => {
  it.each([
    ["lumigap://auth/callback", true],
    ["https://lumigap.io.vn/auth/mobile-callback", true],
    ["http://lumigap.io.vn/callback", false],
    ["javascript://alert", false],
    ["lumigap://auth/callback?x=1", false],
    ["lumigap://auth/callback#frag", false],
    ["https://user:pass@lumigap.io.vn/cb", false],
    ["not a url", false],
  ])("%s -> %s", (value, expected) => {
    expect(isMobileOAuthRedirectUri(value)).toBe(expected);
  });
});

describe("GET /auth/google query", () => {
  it("keeps the web form unchanged", () => {
    expect(GoogleStartQuerySchema.parse({ returnOrigin: "https://lumigap.io.vn" })).toMatchObject({ client: "web" });
  });

  it("requires redirectUri and codeChallenge for mobile", () => {
    const result = GoogleStartQuerySchema.safeParse({ client: "mobile" });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0]).sort()).toEqual(["codeChallenge", "redirectUri"]);
  });

  it("rejects a challenge that is not RFC 7636 shaped", () => {
    expect(GoogleStartQuerySchema.safeParse({ client: "mobile", redirectUri: mobile.redirectUri, codeChallenge: "short" }).success).toBe(false);
    expect(GoogleStartQuerySchema.safeParse({ client: "mobile", redirectUri: mobile.redirectUri, codeChallenge: `${"a".repeat(43)}+/` }).success).toBe(false);
  });

  it("rejects a method other than S256", () => {
    expect(GoogleStartQuerySchema.safeParse({ client: "mobile", ...mobile, codeChallengeMethod: "plain" }).success).toBe(false);
  });
});

describe("googleOidcService mobile state", () => {
  it("refuses a redirect that is not in the allowlist (exact match)", async () => {
    await expect(googleOidcService.authorizationUrl(undefined, undefined, { ...mobile, redirectUri: "lumigap://auth/callback/evil" }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(redis.set).not.toHaveBeenCalled();
  });

  it("stores the mobile client in the one-time state", async () => {
    redis.set.mockResolvedValue("OK");
    const url = new URL(await googleOidcService.authorizationUrl(undefined, "invite-1", mobile));
    expect(url.hostname).toBe("accounts.google.com");
    const saved = JSON.parse(redis.set.mock.calls[0]![1] as string);
    expect(saved).toMatchObject({ mobile, invitationToken: "invite-1" });
  });

  it("drops a mobile redirect removed from the allowlist since the sign-in started", async () => {
    redis.getdel.mockResolvedValue(JSON.stringify({ nonce: "n", codeVerifier: "v", mobile: { ...mobile, redirectUri: "oldapp://cb" } }));
    const saved = await googleOidcService.consumeState("state");
    expect(saved.mobile).toBeUndefined();
  });
});

describe("googleLoginErrorCode", () => {
  it.each([
    [new AppError(401, "GOOGLE_EMAIL_NOT_VERIFIED", "x"), undefined, "EMAIL_NOT_VERIFIED"],
    [AppError.conflict("x"), undefined, "ACCOUNT_CONFLICT"],
    [AppError.forbidden("x"), undefined, "ACCOUNT_RESTRICTED"],
    [AppError.serviceUnavailable("x"), undefined, "GOOGLE_LOGIN_UNAVAILABLE"],
    [AppError.unauthorized("x"), undefined, "GOOGLE_LOGIN_FAILED"],
    [new Error("boom"), undefined, "GOOGLE_LOGIN_FAILED"],
    [new Error("declined"), "access_denied", "GOOGLE_LOGIN_CANCELLED"],
  ])("%s", (error, googleError, expected) => {
    expect(googleLoginErrorCode(error, googleError)).toBe(expected);
  });
});

function callbackRequest(query: Record<string, string>, cookie?: string): Request {
  return { query, get: (name: string) => name === "cookie" ? cookie : undefined, ip: "127.0.0.1" } as unknown as Request;
}

function captureRedirect() {
  const res = { redirect: vi.fn(), clearCookie: vi.fn() } as unknown as Response & { redirect: ReturnType<typeof vi.fn> };
  return res;
}

describe("Google callback for a mobile sign-in", () => {
  const authResult = { user: { id: "u1" }, tokens: { accessToken: "a", refreshToken: "r" } };

  it("sends the one-time code to the app redirect, bound to the challenge", async () => {
    vi.spyOn(googleOidcService, "consumeState").mockResolvedValue({ nonce: "n", codeVerifier: "v", mobile });
    vi.spyOn(googleOidcService, "exchangeSaved").mockResolvedValue({ identity: {} as never, returnOrigin: "https://lumigap.io.vn" });
    authService.googleLogin.mockResolvedValue(authResult);
    redis.set.mockResolvedValue("OK");
    const res = captureRedirect();

    await authController.googleCallback(callbackRequest({ code: "google-code", state: "s" }), res);

    const target = new URL(res.redirect.mock.calls[0]![0] as string);
    expect(`${target.protocol}//${target.host}${target.pathname}`).toBe("lumigap://auth/callback");
    expect(target.searchParams.get("code")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(target.searchParams.get("error")).toBeNull();
    expect(JSON.parse(redis.set.mock.calls[0]![1] as string)).toMatchObject({ codeChallenge: challenge });
  });

  it("reports a failure to the app with a code, never the message", async () => {
    vi.spyOn(googleOidcService, "consumeState").mockResolvedValue({ nonce: "n", codeVerifier: "v", mobile });
    vi.spyOn(googleOidcService, "exchangeSaved").mockResolvedValue({ identity: {} as never, returnOrigin: "https://lumigap.io.vn" });
    authService.googleLogin.mockRejectedValue(AppError.conflict("This Google identity is already linked to another account"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = captureRedirect();

    await authController.googleCallback(callbackRequest({ code: "google-code", state: "s" }), res);

    const location = res.redirect.mock.calls[0]![0] as string;
    expect(location).toBe("lumigap://auth/callback?error=ACCOUNT_CONFLICT");
    expect(location).not.toContain("linked");
  });

  it("reports a declined Google consent as cancelled", async () => {
    vi.spyOn(googleOidcService, "consumeState").mockResolvedValue({ nonce: "n", codeVerifier: "v", mobile });
    const exchangeSaved = vi.spyOn(googleOidcService, "exchangeSaved");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = captureRedirect();

    await authController.googleCallback(callbackRequest({ error: "access_denied", state: "s" }), res);

    expect(res.redirect).toHaveBeenCalledWith("lumigap://auth/callback?error=GOOGLE_LOGIN_CANCELLED");
    expect(exchangeSaved).not.toHaveBeenCalled();
  });

  it("falls back to the web login when the state is unknown (client cannot be told)", async () => {
    vi.spyOn(googleOidcService, "consumeState").mockRejectedValue(AppError.unauthorized("expired"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = captureRedirect();

    await authController.googleCallback(callbackRequest({ code: "google-code", state: "s" }), res);

    expect(res.redirect).toHaveBeenCalledWith("https://lumigap.io.vn/login?error=GOOGLE_OAUTH_FAILED");
  });

  it("keeps the web callback browser-bound without requiring a mobile verifier", async () => {
    vi.spyOn(googleOidcService, "consumeState").mockResolvedValue({ nonce: "n", codeVerifier: "v", returnOrigin: "https://lumigap.io.vn" });
    vi.spyOn(googleOidcService, "exchangeSaved").mockResolvedValue({ identity: {} as never, returnOrigin: "https://lumigap.io.vn" });
    authService.googleLogin.mockResolvedValue(authResult);
    redis.set.mockResolvedValue("OK");
    const res = captureRedirect();

    const webState = "s".repeat(43);
    const cookie = `${googleOAuthCookieName(webState, false)}=${webState}`;
    await authController.googleCallback(callbackRequest({ code: "google-code", state: webState }, cookie), res);

    const target = new URL(res.redirect.mock.calls[0]![0] as string);
    expect(target.origin + target.pathname).toBe("https://lumigap.io.vn/auth/oauth-callback");
    expect(JSON.parse(redis.set.mock.calls[0]![1] as string).codeChallenge).toBeUndefined();
  });
});
