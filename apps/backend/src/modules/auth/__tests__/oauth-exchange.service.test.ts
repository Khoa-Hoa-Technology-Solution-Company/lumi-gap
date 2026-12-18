import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthResponse } from "@trend/shared-types";

const redisMock = vi.hoisted(() => ({
  set: vi.fn(),
  getdel: vi.fn(),
}));

vi.mock("../../../infrastructure/redis.js", () => ({ redis: redisMock }));

import { oauthExchangeService } from "../oauth-exchange.service.js";

const authResult: AuthResponse = {
  user: {
    id: "user-1",
    email: "researcher@example.test",
    fullName: "Researcher",
    role: "researcher",
    systemRole: "USER",
    accountStatus: "ACTIVE",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  tokens: {
    accessToken: "access-token",
    refreshToken: "refresh-token",
    accessTokenExpiresAt: "2026-01-01T00:15:00.000Z",
  },
};

describe("oauthExchangeService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stores a short-lived exchange result without putting tokens in the code", async () => {
    redisMock.set.mockResolvedValue("OK");

    const code = await oauthExchangeService.create(authResult);

    expect(code).not.toContain(authResult.tokens.accessToken);
    expect(code).not.toContain(authResult.tokens.refreshToken);
    expect(redisMock.set).toHaveBeenCalledWith(
      expect.stringMatching(/^oauth:exchange:[a-f0-9]{64}$/),
      JSON.stringify({ result: authResult }),
      "EX",
      60,
      "NX",
    );
  });

  it("atomically consumes a code once", async () => {
    redisMock.getdel.mockResolvedValueOnce(JSON.stringify({ result: authResult })).mockResolvedValueOnce(null);

    await expect(oauthExchangeService.consume("one-time-code")).resolves.toEqual(authResult);
    await expect(oauthExchangeService.consume("one-time-code")).rejects.toMatchObject({
      statusCode: 401,
      code: "UNAUTHORIZED",
    });
  });

  describe("mobile PKCE binding", () => {
    const verifier = "a".repeat(43) + "-mobile-verifier";
    const challenge = createHash("sha256").update(verifier).digest("base64url");

    it("stores the challenge with the result", async () => {
      redisMock.set.mockResolvedValue("OK");
      await oauthExchangeService.create(authResult, { codeChallenge: challenge });
      expect(redisMock.set.mock.calls[0]![1]).toBe(JSON.stringify({ result: authResult, codeChallenge: challenge }));
    });

    it("returns the session only for the matching verifier", async () => {
      redisMock.getdel.mockResolvedValueOnce(JSON.stringify({ result: authResult, codeChallenge: challenge }));
      await expect(oauthExchangeService.consume("mobile-code", verifier)).resolves.toEqual(authResult);
    });

    it.each([
      ["a wrong verifier", "b".repeat(50)],
      ["no verifier", undefined],
    ])("rejects %s and burns the code", async (_name, attempt) => {
      redisMock.getdel.mockResolvedValueOnce(JSON.stringify({ result: authResult, codeChallenge: challenge })).mockResolvedValueOnce(null);
      await expect(oauthExchangeService.consume("mobile-code", attempt)).rejects.toMatchObject({ statusCode: 401 });
      // The right verifier cannot be tried afterwards: the code was deleted on the first attempt.
      await expect(oauthExchangeService.consume("mobile-code", verifier)).rejects.toMatchObject({ statusCode: 401 });
      expect(redisMock.getdel).toHaveBeenCalledTimes(2);
    });

    it("ignores a verifier for a web code (no challenge stored)", async () => {
      redisMock.getdel.mockResolvedValueOnce(JSON.stringify({ result: authResult }));
      await expect(oauthExchangeService.consume("web-code", verifier)).resolves.toEqual(authResult);
    });

    it("rejects a malformed record", async () => {
      redisMock.getdel.mockResolvedValueOnce(JSON.stringify({ unexpected: true }));
      await expect(oauthExchangeService.consume("odd-code")).rejects.toMatchObject({ statusCode: 401 });
    });
  });
});
