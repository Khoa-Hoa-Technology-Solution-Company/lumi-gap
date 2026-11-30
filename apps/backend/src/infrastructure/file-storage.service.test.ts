import { describe, expect, it, vi } from "vitest";
vi.mock("../config/env.js", () => ({ env: { STORAGE_PROVIDER: "local" } }));

describe("optional general file storage", () => {
  it("can be imported without configuring an unsupported optional provider", async () => {
    const { fileStorageService } = await import("./file-storage.service.js");
    expect(typeof fileStorageService.uploadFile).toBe("function");
    await expect(fileStorageService.uploadFile(Buffer.from("test"), { contentType: "application/pdf", size: 4, originalName: "test.pdf", folder: "general" })).rejects.toThrow("Local file storage not yet implemented");
  });
});
