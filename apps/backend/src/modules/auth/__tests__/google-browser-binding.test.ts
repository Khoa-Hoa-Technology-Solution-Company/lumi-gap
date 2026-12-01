import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { googleOAuthCookieName, hasGoogleOAuthBrowserBinding } from "../google-oauth-browser-binding.js";

const mocks = vi.hoisted(() => ({ exchange: vi.fn(), cancel: vi.fn(), authorizationUrl: vi.fn(), login: vi.fn(), link: vi.fn() }));
vi.mock("../../../config/env.js", () => ({ env: { NODE_ENV: "production", PUBLIC_WEB_ORIGIN: "https://lumigap.example", CORS_ORIGIN: "https://lumigap.example" } }));
vi.mock("../auth.service.js", () => ({ authService: { googleLogin: mocks.login, linkGoogleIdentity: mocks.link } }));
vi.mock("../google-oidc.service.js", () => ({ googleOidcService: mocks }));
vi.mock("../oauth-exchange.service.js", () => ({ oauthExchangeService: { create: vi.fn().mockResolvedValue("one-use-code") } }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn() } }));
import { authController } from "../auth.controller.js";

const state = randomBytes(32).toString("base64url");
const cookie = `${googleOAuthCookieName(state, true)}=${state}`;
const response = () => ({ redirect: vi.fn(), cookie: vi.fn(), clearCookie: vi.fn() });
beforeEach(() => vi.clearAllMocks());

describe("initiating-browser binding for Google OAuth", () => {
  it("accepts only the current state cookie, including concurrent browser flows", () => {
    expect(hasGoogleOAuthBrowserBinding(`other=abc; ${cookie}`, state, true)).toBe(true);
    expect(hasGoogleOAuthBrowserBinding(cookie, randomBytes(32).toString("base64url"), true)).toBe(false);
    for (const bad of [undefined, "", `${googleOAuthCookieName(state, true)}=${"é".repeat(state.length)}`, cookie.replace(state, "x".repeat(state.length))]) {
      expect(hasGoogleOAuthBrowserBinding(bad, state, true)).toBe(false);
    }
    expect(hasGoogleOAuthBrowserBinding(cookie, "x".repeat(129), true)).toBe(false);
  });

  it("sets a secure HttpOnly host cookie at the OAuth entry point", async () => {
    mocks.authorizationUrl.mockResolvedValue(`https://accounts.google.com/o/oauth2/v2/auth?state=${state}`);
    const res = response();
    await authController.googleStart({ query: {} } as Request, res as unknown as Response);
    expect(res.cookie).toHaveBeenCalledWith(googleOAuthCookieName(state, true), state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600_000 });
    expect(googleOAuthCookieName(state, true)).toMatch(/^__Host-/);
  });

  it("does not exchange, consume or link an OAuth flow from a different browser", async () => {
    for (const header of [undefined, "wrong=cookie"]) {
      const res = response();
      await authController.googleCallback({ query: { state, code: "code" }, get: () => header } as unknown as Request, res as unknown as Response);
      expect(res.redirect).toHaveBeenCalledWith("https://lumigap.example/login?error=GOOGLE_OAUTH_EXPIRED");
    }
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.cancel).not.toHaveBeenCalled();
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.link).not.toHaveBeenCalled();
  });

  it("clears the browser cookie and consumes cancelled flows", async () => {
    mocks.cancel.mockResolvedValue("https://lumigap.example");
    const res = response();
    await authController.googleCallback({ query: { state, error: "access_denied" }, get: () => cookie } as unknown as Request, res as unknown as Response);
    expect(mocks.cancel).toHaveBeenCalledWith(state);
    expect(res.clearCookie).toHaveBeenCalledWith(googleOAuthCookieName(state, true), { httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    expect(res.redirect).toHaveBeenCalledWith("https://lumigap.example/login?error=GOOGLE_OAUTH_CANCELLED");
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
});
