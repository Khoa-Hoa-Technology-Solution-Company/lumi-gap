const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const CHUNK_IDS = new RegExp(
  `(?:[,;:]\\s*)?(?:(?:\\bsource\\s+)?\\bchunks?|đoạn(?:\\s+nguồn)?)(?:\\s+ids?)?[\\s:\`#]*${UUID}\`?(?:\\s*(?:,|;|&|\\band\\b|\\bvà(?=\\s))\\s*(?:(?:chunks?|đoạn(?:\\s+nguồn)?)\\s+)?\`?${UUID}\`?)*`,
  "gi",
);
const UNKNOWN_PAGE = /(?:[,;]\s*)?\b(?:PDF page (?:unavailable|not available|unknown|n\/a)|trang PDF (?:không có|không khả dụng|không xác định))(?![\p{L}\p{N}])/giu;

/**
 * AI reports and gaps cite the passage they rest on by its database id: "(abstract, PDF page unavailable, chunk 3f2a…)".
 * The server checks those ids; a reader cannot use them. Keeps what means something ("abstract", "PDF page 5").
 * Same rule as the mobile `withoutSourceLocators`.
 */
export function withoutSourceLocators(text: string): string {
  const cleaned = text.replace(CHUNK_IDS, "").replace(UNKNOWN_PAGE, "");
  if (cleaned === text) return text;
  return cleaned
    .replace(/\([ \t]*[,;][ \t]*/g, "(")
    .replace(/[ \t]*[,;]?[ \t]*\)/g, ")")
    .replace(/[ \t]*\([ \t]*\)/g, "");
}
