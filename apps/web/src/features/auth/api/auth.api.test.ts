import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

// Use the real cookie engine from our existing jsdom test dependency.
const { CookieJar } = createRequire(import.meta.url)("jsdom") as {
  CookieJar: new () => { setCookieSync(cookie: string, url: string): unknown; getCookieStringSync(url: string): string };
};

const mocks = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/services/api-client", () => ({ API_BASE_URL: "/api/v1", api: { post: mocks.post } }));
import { authApi } from "./auth.api";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", { location: new URL("https://lumigap.io.vn") });
  vi.stubEnv("VITE_GOOGLE_OAUTH_BASE", "https://api.lumigap.io.vn/api/v1");
  mocks.post.mockResolvedValue({ data: { data: { authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth" } } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("Google OAuth on separate web and callback hosts", () => {
  it("starts on the callback host while retaining the frontend return origin and invitation", () => {
    const callback = new URL("https://api.lumigap.io.vn/api/v1/auth/google/callback");
    const start = new URL(authApi.googleAuthorizationUrl("invitation/with?reserved&characters"));
    expect(start.origin).toBe(callback.origin);
    expect(start.pathname).toBe("/api/v1/auth/google");
    expect(start.searchParams.get("returnOrigin")).toBe("https://lumigap.io.vn");
    expect(start.searchParams.get("invitationToken")).toBe("invitation/with?reserved&characters");
    expect(start.searchParams.has("state")).toBe(false);
  });

  it("sets link-flow cookies on the callback host using credentials and existing authenticated client", async () => {
    await expect(authApi.linkGoogle("test-password")).resolves.toEqual({ authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth" });
    expect(mocks.post).toHaveBeenCalledWith("https://api.lumigap.io.vn/api/v1/auth/google/link",
      { password: "test-password", returnOrigin: "https://lumigap.io.vn" }, { withCredentials: true });
  });

  it("delivers the host-only browser-binding cookie to the production callback without sharing it with the web host", () => {
    const cookie = "__Host-lumigap-google-test=opaque-test-state; Path=/; Secure; HttpOnly; SameSite=Lax";
    const callback = "https://api.lumigap.io.vn/api/v1/auth/google/callback";
    const jar = new CookieJar();
    jar.setCookieSync(cookie, authApi.googleAuthorizationUrl());
    expect(jar.getCookieStringSync(callback)).toBe("__Host-lumigap-google-test=opaque-test-state");
    expect(jar.getCookieStringSync("https://lumigap.io.vn/")).toBe("");
    expect(new CookieJar().getCookieStringSync(callback)).toBe("");
    // Negative control: the former same-origin start reproduces the missing cookie.
    const oldJar = new CookieJar();
    oldJar.setCookieSync(cookie, "https://lumigap.io.vn/api/v1/auth/google");
    expect(oldJar.getCookieStringSync(callback)).toBe("");
  });

  it("keeps local Google login and linking on the existing proxy when no override is configured", async () => {
    vi.stubEnv("VITE_GOOGLE_OAUTH_BASE", "");
    vi.stubGlobal("window", { location: new URL("http://localhost:8080") });
    expect(authApi.googleAuthorizationUrl()).toBe("http://localhost:8080/api/v1/auth/google?returnOrigin=http%3A%2F%2Flocalhost%3A8080");
    await authApi.linkGoogle("test-password");
    expect(mocks.post).toHaveBeenCalledWith("http://localhost:8080/api/v1/auth/google/link",
      { password: "test-password", returnOrigin: "http://localhost:8080" }, { withCredentials: true });
  });

  it.each([undefined, "   "])("falls back to the API proxy for an unset or blank override (%s)", value => {
    vi.stubEnv("VITE_GOOGLE_OAUTH_BASE", value);
    const start = new URL(authApi.googleAuthorizationUrl());
    expect(start.origin).toBe("https://lumigap.io.vn");
    expect(start.pathname).toBe("/api/v1/auth/google");
    expect(start.searchParams.has("invitationToken")).toBe(false);
  });

  it("normalizes configured trailing slashes for both OAuth entry points", async () => {
    vi.stubEnv("VITE_GOOGLE_OAUTH_BASE", " https://api.lumigap.io.vn/api/v1/ ");
    expect(new URL(authApi.googleAuthorizationUrl()).pathname).toBe("/api/v1/auth/google");
    await authApi.linkGoogle("test-password");
    expect(mocks.post.mock.calls[0]?.[0]).toBe("https://api.lumigap.io.vn/api/v1/auth/google/link");
  });

  it("leaves ordinary password login on its existing API route", async () => {
    await authApi.login({ email: "person@example.test", password: "test-password" });
    expect(mocks.post).toHaveBeenCalledWith("/auth/login", { email: "person@example.test", password: "test-password" });
  });
});
