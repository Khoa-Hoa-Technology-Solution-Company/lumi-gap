import { beforeEach, describe, expect, it, vi } from "vitest";

const request = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock("../provider-http.js", () => ({ providerJson: request }));
vi.mock("../../../infrastructure/public-fetch.js", () => ({ fetchPublicBytes: download }));
const { personalGenerateImage } = await import("../personal-ai.client.js");

const connection = { provider: "openai-compatible" as const, baseUrl: "https://gateway.example/v1", apiKey: "test-secret" };
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 5]);
beforeEach(() => { request.mockReset(); download.mockReset(); });

describe("image generation on an AI connection", () => {
  it("calls /images/generations on the connection's Base URL and reads base64 output", async () => {
    request.mockResolvedValue({ data: [{ b64_json: png.toString("base64") }] });
    const image = await personalGenerateImage(connection, "a calm lab", "gpt-image-1");
    expect(image).toEqual({ mimeType: "image/png", data: png });
    const [url, key, provider, body] = request.mock.calls[0]!;
    expect([url, key, provider]).toEqual(["https://gateway.example/v1/images/generations", "test-secret", "openai-compatible"]);
    expect(body).toEqual({ model: "gpt-image-1", prompt: "a calm lab", n: 1, size: "1024x1024" });
  });

  it("asks DALL-E for base64 and accepts data URIs and public image URLs", async () => {
    request.mockResolvedValueOnce({ data: [{ url: `data:image/jpeg;base64,${jpeg.toString("base64")}` }] });
    expect((await personalGenerateImage(connection, "p", "dall-e-3")).mimeType).toBe("image/jpeg");
    expect(request.mock.calls[0]![3]).toMatchObject({ response_format: "b64_json" });

    request.mockResolvedValueOnce({ data: [{ url: "https://cdn.example/img.png" }] });
    download.mockResolvedValue({ data: png, contentType: "image/png" });
    expect((await personalGenerateImage(connection, "p", "flux")).data).toEqual(png);
    expect(download).toHaveBeenCalledWith("https://cdn.example/img.png", expect.objectContaining({ accept: "image/*" }));
  });

  it("uses generateContent with image output on Gemini connections", async () => {
    request.mockResolvedValue({ candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: png.toString("base64") } }] } }] });
    const image = await personalGenerateImage({ ...connection, provider: "gemini", baseUrl: "https://gemini.example" }, "p", "gemini-2.5-flash-image");
    expect(image.data).toEqual(png);
    expect(request.mock.calls[0]![0]).toBe("https://gemini.example/v1beta/models/gemini-2.5-flash-image:generateContent");
  });

  it("rejects answers without a real image", async () => {
    request.mockResolvedValueOnce({ data: [] });
    await expect(personalGenerateImage(connection, "p", "gpt-image-1")).rejects.toThrow(/no image/i);
    request.mockResolvedValueOnce({ data: [{ b64_json: Buffer.from("<svg onload=alert(1)>").toString("base64") }] });
    await expect(personalGenerateImage(connection, "p", "gpt-image-1")).rejects.toThrow(/supported image/i);
  });
});
