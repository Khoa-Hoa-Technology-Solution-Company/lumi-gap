import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  env: {
    NODE_ENV: "production",
    LOG_LEVEL: "error",
    MANUSCRIPT_COMPILER_URL: undefined as string | undefined,
    MANUSCRIPT_COMPILER_2025_URL: undefined as string | undefined,
    INTERNAL_SERVICE_KEY: "super-secret-compiler-key-must-never-leak",
  },
  redisGet: vi.fn(),
}));

vi.mock("../../../config/env.js", () => ({ env: state.env }));
vi.mock("../../../infrastructure/redis.js", () => ({ redis: { get: state.redisGet } }));
vi.mock("../../../infrastructure/queue.js", () => ({ manuscriptCompileQueue: { add: vi.fn() } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: vi.fn() }));

import {
  assertCompilerReady,
  getCompilerAvailability,
  resetCompilerAvailabilityCache,
} from "../manuscript-compiler.js";

describe("manuscript compiler runtime availability", () => {
  beforeEach(() => {
    state.env.NODE_ENV = "production";
    state.env.MANUSCRIPT_COMPILER_URL = undefined;
    state.env.MANUSCRIPT_COMPILER_2025_URL = undefined;
    state.redisGet.mockReset();
    resetCompilerAvailabilityCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports COMPILER_NOT_CONFIGURED when no compiler endpoint is set", async () => {
    const result = await getCompilerAvailability({ forceRefresh: true });
    expect(result).toEqual({
      available: false,
      reason: "COMPILER_NOT_CONFIGURED",
      versions: [],
      configuredVersions: [],
    });
  });

  it("reports COMPILER_UNAVAILABLE when configured compiler endpoints fail health checks", async () => {
    state.env.MANUSCRIPT_COMPILER_URL = "http://compiler-2022.internal:8020";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")));

    const result = await getCompilerAvailability({ forceRefresh: true });
    expect(result).toEqual({
      available: false,
      reason: "COMPILER_UNAVAILABLE",
      versions: [],
      configuredVersions: ["2022"],
    });
    expect(JSON.stringify(result)).not.toContain("compiler-2022.internal");
    expect(JSON.stringify(result)).not.toContain(state.env.INTERNAL_SERVICE_KEY);
  });

  it("reports WORKER_UNAVAILABLE when compiler health succeeds but compile worker heartbeat is missing", async () => {
    state.env.MANUSCRIPT_COMPILER_URL = "http://compiler-2022.internal:8020";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ available: true, toolchain: "TeX Live 2022 / Debian" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    state.redisGet.mockResolvedValue(null);

    const result = await getCompilerAvailability({ forceRefresh: true, requireWorkerHeartbeat: true });
    expect(result).toEqual({
      available: false,
      reason: "WORKER_UNAVAILABLE",
      versions: ["2022"],
      configuredVersions: ["2022"],
    });
    await expect(assertCompilerReady("2022")).rejects.toThrow("compilation worker is temporarily unavailable");
  });

  it("reports READY with only healthy versions during partial release degradation and caches probes", async () => {
    state.env.MANUSCRIPT_COMPILER_URL = "http://compiler-2022.internal:8020";
    state.env.MANUSCRIPT_COMPILER_2025_URL = "http://compiler-2025.internal:8025";
    const fetchMock = vi.fn().mockImplementation(async (url: URL) => {
      if (String(url).includes("8020")) {
        return new Response(JSON.stringify({ available: true, toolchain: "TeX Live 2022 / Debian" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("down", { status: 503 });
    });
    vi.stubGlobal("fetch", fetchMock);
    state.redisGet.mockResolvedValue(JSON.stringify({ lastSeenAt: new Date().toISOString() }));

    const first = await getCompilerAvailability({ forceRefresh: true, requireWorkerHeartbeat: true });
    expect(first).toEqual({
      available: true,
      reason: "READY",
      versions: ["2022"],
      configuredVersions: ["2022", "2025"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const cached = await getCompilerAvailability({ requireWorkerHeartbeat: true });
    expect(cached).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(assertCompilerReady("2022")).resolves.toBeUndefined();
    await expect(assertCompilerReady("2025")).rejects.toThrow("isolated PDF compiler is temporarily unavailable");
  });

  it("treats stale worker heartbeats (>4m old) as WORKER_UNAVAILABLE", async () => {
    state.env.MANUSCRIPT_COMPILER_URL = "http://compiler-2022.internal:8020";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ available: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    state.redisGet.mockResolvedValue(
      JSON.stringify({ lastSeenAt: new Date(Date.now() - 300_000).toISOString() }),
    );

    const result = await getCompilerAvailability({ forceRefresh: true, requireWorkerHeartbeat: true });
    expect(result.reason).toBe("WORKER_UNAVAILABLE");
    expect(result.available).toBe(false);
  });
});
