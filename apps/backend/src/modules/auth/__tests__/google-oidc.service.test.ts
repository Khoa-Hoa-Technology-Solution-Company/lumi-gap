import { describe, expect, it, vi } from "vitest";

// This tests the allowlist, independently of a developer's root .env/ports.
vi.mock("../../../config/env.js", () => ({
  env: {
    PUBLIC_WEB_ORIGIN: "https://lumigap.io.vn",
    CORS_ORIGIN: "http://localhost:3000,http://localhost:5173",
  },
}));

vi.mock("../../../infrastructure/redis.js", () => ({
  redis: { set: vi.fn(), getdel: vi.fn() },
}));

import { resolveOAuthReturnOrigin } from "../google-oidc.service.js";

describe("Google OAuth return origin", () => {
  it("allows PUBLIC_WEB_ORIGIN and configured local web origins", () => {
    expect(resolveOAuthReturnOrigin("https://lumigap.io.vn")).toBe("https://lumigap.io.vn");
    expect(resolveOAuthReturnOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    expect(resolveOAuthReturnOrigin("http://localhost:5173")).toBe("http://localhost:5173");
  });

  it("falls back to PUBLIC_WEB_ORIGIN for unconfigured and malformed origins", () => {
    expect(resolveOAuthReturnOrigin("https://attacker.example")).toBe("https://lumigap.io.vn");
    expect(resolveOAuthReturnOrigin("not-a-url")).toBe("https://lumigap.io.vn");
  });
});
