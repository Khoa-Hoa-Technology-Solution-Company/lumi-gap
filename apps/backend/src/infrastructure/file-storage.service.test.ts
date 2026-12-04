import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createR2FileStorageService, fileStorageService, parseR2PublicUrl } from "./file-storage.service.js";

const r2Env = vi.hoisted(() => ({
  STORAGE_PROVIDER: "local",
  R2_ENDPOINT: "https://account-id.r2.cloudflarestorage.com",
  R2_ACCESS_KEY_ID: "test-key",
  R2_SECRET_ACCESS_KEY: "test-secret",
  R2_BUCKET: "test-bucket",
  R2_PUBLIC_URL: undefined as string | undefined,
}));

vi.mock("../config/env.js", () => ({ env: r2Env }));

const uploadOptions = {
  contentType: "application/pdf",
  size: 4,
  originalName: "test.pdf",
  folder: "general",
};

describe("optional general file storage", () => {
  it("can be imported without configuring an unsupported optional provider", async () => {
    expect(typeof fileStorageService.uploadFile).toBe("function");
    await expect(fileStorageService.uploadFile(Buffer.from("test"), uploadOptions)).rejects.toThrow("Local file storage not yet implemented");
  });
});

describe("R2 public URLs", () => {
  beforeEach(() => {
    r2Env.R2_PUBLIC_URL = "https://assets.lumigap.io.vn/media///";
  });

  afterEach(() => {
    r2Env.R2_PUBLIC_URL = undefined;
    vi.restoreAllMocks();
  });

  it("joins boundary slashes and round-trips the encoded object key", () => {
    const storage = createR2FileStorageService();
    const key = "general//Hồ sơ #1?.pdf";
    const url = storage.getPublicUrl(`//${key}`);
    expect(url).toBe("https://assets.lumigap.io.vn/media/general//H%E1%BB%93%20s%C6%A1%20%231%3F.pdf");
    expect(parseR2PublicUrl(`${url}?download=1#page=2`)).toBe(key);
  });

  it("generates the same URL for uploads and direct lookup", async () => {
    r2Env.R2_PUBLIC_URL = "https://assets.lumigap.io.vn/";
    const send = vi.spyOn(S3Client.prototype, "send").mockResolvedValue({});
    const storage = createR2FileStorageService();
    const uploaded = await storage.uploadFile(Buffer.from("test"), uploadOptions);
    expect(uploaded.url).toBe(`https://assets.lumigap.io.vn/${uploaded.key}`);
    expect(uploaded.url).toBe(storage.getPublicUrl(uploaded.key));
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(PutObjectCommand);
    expect(send.mock.calls[0]?.[0].input).toMatchObject({ Bucket: "test-bucket", Key: uploaded.key });
  });

  it.each([
    "https://assets.lumigap.io.vn.example/media/test.pdf",
    "https://assets.lumigap.io.vn/media-other/test.pdf",
    "http://assets.lumigap.io.vn/media/test.pdf",
    "https://assets.lumigap.io.vn/media/",
    "https://assets.lumigap.io.vn/media/%zz",
  ])("rejects an invalid public object URL (%s)", async (url) => {
    const send = vi.spyOn(S3Client.prototype, "send").mockResolvedValue({});
    expect(parseR2PublicUrl(url)).toBeNull();
    await expect(createR2FileStorageService().deleteFile(url)).rejects.toThrow("Invalid R2 public URL");
    expect(send).not.toHaveBeenCalled();
  });

  it("sends an encoded public URL's decoded key to the configured bucket for deletion", async () => {
    const send = vi.spyOn(S3Client.prototype, "send").mockResolvedValue({});
    const storage = createR2FileStorageService();
    await expect(storage.deleteFile("r2://different-bucket/general/test.pdf")).rejects.toThrow("Invalid R2 object URI");
    expect(send).not.toHaveBeenCalled();
    await storage.deleteFile(storage.getPublicUrl("general/test #1.pdf"));
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(DeleteObjectCommand);
    expect(send.mock.calls[0]?.[0].input).toEqual({ Bucket: "test-bucket", Key: "general/test #1.pdf" });
  });

  it("keeps returning a storage URI when there is no public base URL", async () => {
    r2Env.R2_PUBLIC_URL = undefined;
    vi.spyOn(S3Client.prototype, "send").mockResolvedValue({});
    const storage = createR2FileStorageService();
    const uploaded = await storage.uploadFile(Buffer.from("test"), uploadOptions);
    expect(uploaded.url).toBe(`r2://test-bucket/${uploaded.key}`);
  });
});
