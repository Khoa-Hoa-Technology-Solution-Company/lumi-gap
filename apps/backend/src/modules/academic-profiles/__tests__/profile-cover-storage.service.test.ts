import path from "node:path";
import { S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { normalizeProfileAvatar, normalizeProfileCover, profileAvatarKey, profileAvatarStorage, profileCoverKey, profileCoverStorage, safeProfileAvatarPath, safeProfileCoverPath } from "../profile-cover-storage.service.js";

vi.mock("../../../config/env.js", () => ({ env: {
  STORAGE_PROVIDER: "r2", R2_BUCKET: "test", R2_ENDPOINT: "https://r2.example.test", R2_ACCESS_KEY_ID: "fixture", R2_SECRET_ACCESS_KEY: "fixture", R2_SIGNED_URL_TTL_SECONDS: 60,
  CLOUDINARY_CLOUD_NAME: "demo", CLOUDINARY_API_KEY: "fixture", CLOUDINARY_API_SECRET: "fixture",
} }));

describe("profile cover processing", () => {
  it("decodes and normalizes a real raster image to a bounded WebP cover", async () => {
    const input = await sharp({ create: { width: 1200, height: 400, channels: 3, background: "#526b83" } })
      .png().toBuffer();
    const output = await normalizeProfileCover(input);
    const metadata = await sharp(output).metadata();

    expect(metadata.format).toBe("webp");
    expect(metadata.width).toBe(1600);
    expect(metadata.height).toBe(480);
    expect(metadata.exif).toBeUndefined();
  });

  it("rejects SVG and malformed image bytes even when a client could spoof MIME", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"></svg>');
    await expect(normalizeProfileCover(svg)).rejects.toMatchObject({ statusCode: 400 });
    await expect(normalizeProfileCover(Buffer.from("not an image"))).rejects.toMatchObject({ statusCode: 400 });
  });

  it("normalizes a real avatar to a small square WebP and rejects disguised executable bytes", async () => {
    const input = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#4b6b84" } }).jpeg().toBuffer();
    const output = await normalizeProfileAvatar(input);
    const metadata = await sharp(output).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 512, height: 512 });
    await expect(normalizeProfileAvatar(Buffer.from("MZ\u0090\u0000not-an-image", "latin1"))).rejects.toMatchObject({ statusCode: 400 });
  });

  it("only resolves generated keys inside the configured cover directory", () => {
    const userId = "66f28c765111111111111111";
    const key = profileCoverKey(userId, "550e8400-e29b-41d4-a716-446655440000");
    expect(safeProfileCoverPath(key, "uploads-test")).toBe(path.resolve("uploads-test", key));
    expect(safeProfileCoverPath("profile-covers/../secrets.txt", "uploads-test")).toBeNull();
    expect(safeProfileCoverPath("profile-covers/other-user/cover.webp", "uploads-test")).toBeNull();
  });

  it("only resolves generated avatar keys inside the configured upload root", () => {
    const userId = "550e8400-e29b-41d4-a716-446655440001";
    const key = profileAvatarKey(userId, "550e8400-e29b-41d4-a716-446655440000");
    expect(safeProfileAvatarPath(key, "uploads-test")).toBe(path.resolve("uploads-test", key));
    expect(safeProfileAvatarPath("profile-avatars/../../secrets.txt", "uploads-test")).toBeNull();
  });
});

describe("profile images stored before the R2 migration", () => {
  const owner = "550e8400-e29b-41d4-a716-446655440001";
  const image = "550e8400-e29b-41d4-a716-446655440000";

  it.each([[profileAvatarStorage, profileAvatarKey], [profileCoverStorage, profileCoverKey]] as const)("looks for the same Cloudinary image only after an R2 miss", async (storage, makeKey) => {
    const send = vi.spyOn(S3Client.prototype, "send").mockRejectedValue({ $metadata: { httpStatusCode: 404 } });
    const fetcher = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    try {
      const key = makeKey(owner, image);
      const location = await storage.publicLocation(key);
      if (location.kind !== "redirect") throw new Error("Expected a Cloudinary location");
      const url = new URL(location.url);
      expect(url.origin).toBe("https://res.cloudinary.com");
      expect(url.pathname.startsWith("/demo/image/upload/")).toBe(true);
      expect(url.pathname.endsWith(`/${key}`)).toBe(true);
      expect(send).toHaveBeenCalledOnce();
      expect(fetcher).toHaveBeenCalledOnce();
      send.mockRejectedValue({ $metadata: { httpStatusCode: 403 } });
      await expect(storage.publicLocation(key)).rejects.toMatchObject({ statusCode: 502 });
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      send.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
