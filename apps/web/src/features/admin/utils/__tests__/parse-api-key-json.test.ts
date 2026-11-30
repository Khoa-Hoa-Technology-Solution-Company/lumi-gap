import { describe, expect, it } from "vitest";
import { parseApiKeyJson } from "../parse-api-key-json";

describe("parseApiKeyJson", () => {
  it("reads the Google Cloud key export and labels each key with its name and project", () => {
    const file = JSON.stringify([
      { projectId: "project-a", projectNumber: "1", keyName: "Gemini Key Batch", apiKey: "fake-key-aaaa1111" },
      { projectId: "project-b", projectNumber: "2", keyName: "Gemini API Key", apiKey: "fake-key-bbbb2222" },
    ]);
    expect(parseApiKeyJson(file)).toEqual({
      keys: [
        { label: "Gemini Key Batch · project-a", apiKey: "fake-key-aaaa1111" },
        { label: "Gemini API Key · project-b", apiKey: "fake-key-bbbb2222" },
      ],
      invalidEntries: [],
    });
  });

  it("accepts { keys: [...] }, plain key strings and other field names, and reports unusable entries", () => {
    const file = JSON.stringify({ keys: ["fake-key-plain0001", { name: "Backup", api_key: "fake-key-snake0002" }, { label: "No key" }, { apiKey: "has space x" }, 42] });
    const result = parseApiKeyJson(file);
    expect(result.keys).toEqual([
      { label: "Imported key 1", apiKey: "fake-key-plain0001" },
      { label: "Backup", apiKey: "fake-key-snake0002" },
    ]);
    expect(result.invalidEntries).toEqual([3, 4, 5]);
  });

  it("rejects text that is not JSON or holds no list", () => {
    expect(() => parseApiKeyJson("not json")).toThrow("NOT_JSON");
    expect(() => parseApiKeyJson(JSON.stringify({ apiKey: "fake-key-single01" }))).toThrow("NO_LIST");
  });

  it("keeps labels within the 100-character limit", () => {
    const [key] = parseApiKeyJson(JSON.stringify([{ keyName: "k".repeat(90), projectId: "p".repeat(40), apiKey: "fake-key-long0001" }])).keys;
    expect(key!.label.length).toBe(100);
  });
});
