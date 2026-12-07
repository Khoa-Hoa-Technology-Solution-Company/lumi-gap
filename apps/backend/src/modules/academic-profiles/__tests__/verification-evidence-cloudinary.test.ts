import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  privateUrl: vi.fn(() => "https://private-download.example/temporary"),
  signedR2Url: vi.fn(async () => "https://r2.example/temporary"),
  configure: vi.fn(),
  env: { STORAGE_PROVIDER: "cloudinary", CLOUDINARY_CLOUD_NAME: "test", CLOUDINARY_API_KEY: "test", CLOUDINARY_API_SECRET: "test", R2_BUCKET: "test" },
}));
vi.mock("../../../config/env.js", () => ({ env: mocks.env }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: mocks.signedR2Url }));
vi.mock("cloudinary", () => ({ v2: { config: mocks.configure, utils: { private_download_url: mocks.privateUrl } } }));
import { verificationEvidenceStorage } from "../verification-evidence-storage.service.js";

const owner = "11111111-1111-4111-8111-111111111111";
const key = `verification-evidence/${owner}/22222222-2222-4222-8222-222222222222.pdf`;

afterEach(() => {
  mocks.env.STORAGE_PROVIDER = "cloudinary";
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("temporary authenticated verification evidence downloads", () => {
  it("signs a raw authenticated download for only 60 seconds and checks the owner key", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("private bytes")));
    const before = Math.floor(Date.now() / 1000);
    const location = await verificationEvidenceStorage.adminLocation(key, owner);
    if (location.kind !== "remote") throw new Error("Expected a remote download");
    await location.read();
    const args = mocks.privateUrl.mock.calls[0] as unknown as [string, string, { resource_type: string; type: string; expires_at: number }];
    expect(args[0]).toBe(key);
    expect(args[2]).toMatchObject({ resource_type: "raw", type: "authenticated" });
    expect(args[2].expires_at).toBeGreaterThanOrEqual(before + 60);
    expect(args[2].expires_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 60);
    await expect(verificationEvidenceStorage.adminLocation(key, "33333333-3333-4333-8333-333333333333")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("reads the same owner-scoped key from private Cloudinary storage when R2 returns 404", async () => {
    mocks.env.STORAGE_PROVIDER = "r2";
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(new Response("legacy bytes"));
    vi.stubGlobal("fetch", fetcher);
    const location = await verificationEvidenceStorage.adminLocation(key, owner);
    if (location.kind !== "remote") throw new Error("Expected a remote download");
    expect(await location.read()).toEqual(Buffer.from("legacy bytes"));
    expect(mocks.privateUrl).toHaveBeenCalledWith(key, "", expect.objectContaining({ type: "authenticated", resource_type: "raw" }));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["https://r2.example/temporary", "https://private-download.example/temporary"]);
  });

  it.each([200, 403])("uses only R2 when it responds with HTTP %s", async status => {
    mocks.env.STORAGE_PROVIDER = "r2";
    const fetcher = vi.fn(async () => new Response("r2 body", { status }));
    vi.stubGlobal("fetch", fetcher);
    const location = await verificationEvidenceStorage.adminLocation(key, owner);
    if (location.kind !== "remote") throw new Error("Expected a remote download");
    if (status === 200) await expect(location.read()).resolves.toEqual(Buffer.from("r2 body"));
    else await expect(location.read()).rejects.toMatchObject({ statusCode: 502 });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(mocks.privateUrl).not.toHaveBeenCalled();
  });
});
