import { describe, expect, it, vi } from "vitest";
import { buildPdfObjectKey, createDefaultPdfStorageService, createPdfStorageService, parseCloudinaryUri } from "./pdf-storage.service.js";
import { env } from "../config/env.js";

vi.mock("../config/env.js", () => ({
  env: {
    STORAGE_PROVIDER: "r2",
    R2_ENDPOINT: "https://r2.example.invalid",
    R2_ACCESS_KEY_ID: "fixture-access-key",
    R2_SECRET_ACCESS_KEY: "fixture-secret-key",
    R2_BUCKET: "papers-bucket",
    R2_SIGNED_URL_TTL_SECONDS: 60,
    CLOUDINARY_CLOUD_NAME: "demo-cloud",
    CLOUDINARY_API_KEY: "fixture-cloudinary-key",
    CLOUDINARY_API_SECRET: "fixture-cloudinary-secret",
  },
}));

const pdfBuffer = Buffer.from("%PDF-1.4\nmock pdf bytes");

describe("pdf storage service", () => {
  it("builds stable safe object keys without trusting the original filename path", () => {
    const key = buildPdfObjectKey("../Unsafe Paper Name.pdf", "fixed-id");

    expect(key).toBe("papers/fixed-id-Unsafe-Paper-Name.pdf");
  });

  it("stores local PDFs under /uploads for development fallback", async () => {
    const writeFile = vi.fn().mockResolvedValue(undefined);
    const mkdir = vi.fn().mockResolvedValue(undefined);
    const storage = createPdfStorageService({
      provider: "local",
      uploadsDir: "uploads-test",
      writeFile,
      mkdir,
    });

    const result = await storage.savePdf(pdfBuffer, "paper.pdf");

    expect(result.uri).toMatch(/^\/uploads\//);
    expect(mkdir).toHaveBeenCalledWith(expect.stringContaining("uploads-test"), { recursive: true });
    expect(writeFile).toHaveBeenCalledWith(expect.stringContaining("uploads-test"), pdfBuffer);
  });

  it("never resolves a local download outside the configured upload directory", () => {
    const storage = createPdfStorageService({ provider: "local", uploadsDir: "uploads-test" });

    expect(storage.resolveLocalPath("/uploads/paper.pdf")).toMatch(/uploads-test[\\/]paper\.pdf$/);
    expect(storage.resolveLocalPath("/uploads/../secrets.txt")).toBeNull();
    expect(storage.resolveLocalPath("C:\\secrets.txt")).toBeNull();
  });

  it("stores R2 PDFs as r2://bucket/key object references", async () => {
    const putObject = vi.fn().mockResolvedValue(undefined);
    const storage = createPdfStorageService({
      provider: "r2",
      bucket: "papers-bucket",
      putObject,
      getSignedUrl: vi.fn(),
    });

    const result = await storage.savePdf(pdfBuffer, "paper.pdf");

    expect(result.uri).toMatch(/^r2:\/\/papers-bucket\/papers\//);
    expect(putObject).toHaveBeenCalledWith(expect.objectContaining({
      Bucket: "papers-bucket",
      Body: pdfBuffer,
      ContentType: "application/pdf",
    }));
  });

  it("stores Cloudinary PDFs as cloudinary://cloud/key object references", async () => {
    const upload = vi.fn().mockResolvedValue(undefined);
    const storage = createPdfStorageService({
      provider: "cloudinary",
      cloudName: "demo-cloud",
      upload,
      getSignedUrl: vi.fn().mockResolvedValue("https://res.cloudinary.com/demo-cloud/authenticated-url"),
    });

    const result = await storage.savePdf(pdfBuffer, "paper.pdf");

    expect(result).toMatchObject({ provider: "cloudinary", key: expect.stringMatching(/^papers\//) });
    expect(result.uri).toBe(`cloudinary://demo-cloud/${result.key}`);
    expect(parseCloudinaryUri(result.uri)).toEqual({ cloudName: "demo-cloud", key: result.key });
    expect(upload).toHaveBeenCalledWith({ key: result.key, body: pdfBuffer });
    await expect(storage.getSignedDownloadUrl(result.uri)).resolves.toBe("https://res.cloudinary.com/demo-cloud/authenticated-url");
  });

  it("signs older Cloudinary PDFs and current R2 PDFs after switching uploads to R2", async () => {
    const storage = createDefaultPdfStorageService();

    const legacyUrl = new URL((await storage.getSignedDownloadUrl("cloudinary://demo-cloud/papers/old.pdf"))!);
    expect(legacyUrl.pathname).toBe("/v1_1/demo-cloud/raw/download");
    expect(legacyUrl.searchParams.get("public_id")).toBe("papers/old.pdf");
    expect(legacyUrl.searchParams.get("type")).toBe("authenticated");
    expect(legacyUrl.searchParams.has("signature")).toBe(true);

    const currentUrl = new URL((await storage.getSignedDownloadUrl("r2://papers-bucket/papers/new.pdf"))!);
    expect(currentUrl.hostname).toBe("papers-bucket.r2.example.invalid");
    expect(currentUrl.pathname).toBe("/papers/new.pdf");
    expect(currentUrl.searchParams.has("X-Amz-Signature")).toBe(true);

    await expect(storage.getSignedDownloadUrl("cloudinary://other-cloud/papers/old.pdf")).resolves.toBeNull();
    await expect(storage.getSignedDownloadUrl("cloudinary://demo-cloud/")).resolves.toBeNull();
  });

  it("resolves old local PDF paths when uploads use R2 without accepting traversal", () => {
    const storage = createDefaultPdfStorageService();
    expect(storage.resolveLocalPath("/uploads/old-revision.pdf")).toMatch(/uploads[\\/]old-revision\.pdf$/);
    expect(storage.resolveLocalPath("/uploads/../old-revision.pdf")).toBeNull();
  });

  it("reads existing R2 PDFs when new uploads use Cloudinary", async () => {
    const original = env.STORAGE_PROVIDER;
    env.STORAGE_PROVIDER = "cloudinary";
    try {
      const storage = createDefaultPdfStorageService();
      expect(new URL((await storage.getSignedDownloadUrl("r2://papers-bucket/papers/old.pdf"))!).pathname).toBe("/papers/old.pdf");
    } finally {
      env.STORAGE_PROVIDER = original;
    }
  });
});
