/**
 * Shortens text to at most `max` characters without cutting a word: cuts at the last whitespace so that the result plus
 * "…" fits, and drops trailing punctuation before the ellipsis. Falls back to a hard cut when there is no whitespace.
 */
export function truncateAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = Math.max(0, max - 1);
  const head = text.slice(0, room + 1);
  // text[room] is the first dropped character: if it is whitespace the head already ends on a word boundary.
  const boundary = /\s/.test(text[room] ?? "") ? room : head.search(/\s\S*$/);
  const cut = boundary > 0 ? text.slice(0, boundary) : text.slice(0, room);
  const trimmed = cut.replace(/[\s,;:.\-–—!?]+$/u, "");
  return `${trimmed}…`;
}
