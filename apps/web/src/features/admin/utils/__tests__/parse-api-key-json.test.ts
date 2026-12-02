import { describe, expect, it } from "vitest";
import { parseApiKeyJson } from "../parse-api-key-json";

describe("parseApiKeyJson", () => {
  it("accepts 8 to 4096 visible characters and rejects whitespace and control characters", () => {
    const keys = ["a".repeat(8), "a".repeat(4096), "a".repeat(7), "a".repeat(4097), "fake-key\u0000zero", "fake-key\u001funit", "fake-key\u007fdel", "fake-key\tx", "fake-key\u00a0nbsp", "fake-key-ü-ok"];
    const result = parseApiKeyJson(JSON.stringify(keys));
    expect(result.keys.map((key) => key.apiKey)).toEqual(["a".repeat(8), "a".repeat(4096), "fake-key-ü-ok"]);
    expect(result.invalidEntries).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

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
