/** One key read from an imported JSON file, ready for POST /admin/api-keys/import. */
export interface ParsedApiKey {
  label: string;
  apiKey: string;
}

export interface ParsedApiKeyFile {
  keys: ParsedApiKey[];
  /** Entries without a usable key, by their 1-based position in the file. */
  invalidEntries: number[];
}

const KEY_FIELDS = ["apiKey", "api_key", "key", "secret"] as const;
const NAME_FIELDS = ["label", "name", "keyName", "displayName"] as const;
const PROJECT_FIELDS = ["projectId", "project_id", "project"] as const;
const MAX_LABEL = 100;
/** 8 to 4096 characters, none of them whitespace or a control character (U+0000–U+001F, U+007F). */
function isKeyShaped(value: string): boolean {
  if (value.length < 8 || value.length > 4096) return false;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f || /\s/.test(value[index]!)) return false;
  }
  return true;
}

function text(entry: Record<string, unknown>, fields: readonly string[]): string {
  for (const field of fields) {
    const value = entry[field];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/**
 * Reads a JSON key file: an array of objects (or `{ "keys": [...] }`) with the key under `apiKey`, `api_key`, `key`
 * or `secret`. The label is the entry's name plus its project, e.g. the Google Cloud export
 * `[{ "projectId": "...", "keyName": "Gemini Key Batch", "apiKey": "..." }]` becomes "Gemini Key Batch · <projectId>".
 * A plain array of key strings also works. Throws when the file is not JSON or holds no list.
 */
export function parseApiKeyJson(raw: string): ParsedApiKeyFile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("NOT_JSON");
  }
  const list = Array.isArray(data) ? data : (data && typeof data === "object" && Array.isArray((data as { keys?: unknown }).keys) ? (data as { keys: unknown[] }).keys : null);
  if (!list) throw new Error("NO_LIST");

  const keys: ParsedApiKey[] = [];
  const invalidEntries: number[] = [];
  list.forEach((item, index) => {
    const entry = typeof item === "string" ? { apiKey: item } : item && typeof item === "object" ? item as Record<string, unknown> : null;
    const apiKey = entry ? text(entry, KEY_FIELDS) : "";
    if (!entry || !isKeyShaped(apiKey)) {
      invalidEntries.push(index + 1);
      return;
    }
    const name = text(entry, NAME_FIELDS);
    const project = text(entry, PROJECT_FIELDS);
    const label = [name, project].filter(Boolean).join(" · ") || `Imported key ${index + 1}`;
    keys.push({ label: label.slice(0, MAX_LABEL), apiKey });
  });
  return { keys, invalidEntries };
}
