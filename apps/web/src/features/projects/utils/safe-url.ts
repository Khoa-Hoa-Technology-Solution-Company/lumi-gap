import { normalizeDoi } from "./doi";

/**
 * Returns a normalized http(s) URL string without embedded credentials,
 * or null for javascript:, data:, vbscript:, or malformed inputs.
 */
export function safeHttpUrl(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function safeDoiUrl(value: string | null | undefined): string | null {
  const normalized = normalizeDoi(value ?? "");
  if (!normalized || !/^10\.\d{4,9}\/\S+$/i.test(normalized)) return null;
  return `https://doi.org/${encodeURIComponent(normalized)}`;
}
