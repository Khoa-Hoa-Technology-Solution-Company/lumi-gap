const HONORIFICS = new Set([
  "dr", "prof", "assoc", "asst", "mr", "ms", "mrs", "ts", "ths", "pgs", "gs", "cn", "ks",
]);

export function normalizePersonName(value: string): string {
  return value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}

function nameTokens(value: string): string[] {
  const withoutTags = value.replace(/\([^)]*\)/g, " ").trim();
  const tokens = normalizePersonName(withoutTags || value).split(" ").filter(Boolean);
  let first = 0;
  while (first < tokens.length - 1 && HONORIFICS.has(tokens[first]!)) first++;
  return tokens.slice(first);
}

// In prose, the name must appear as a single phrase. Matching arbitrary words
// across the paragraph can combine two different contributors into one.
export function acknowledgementNameMatcher(value: string) {
  const tokens = nameTokens(value);
  const reversed = [...tokens].reverse();
  return (text: string) => {
    if (!tokens.length) return false;
    return text.split(/[,;:!?&/|()….\n]/u).some(part => {
      const words = normalizePersonName(part).split(" ");
      return words.some((word, i) => {
        if (i + tokens.length > words.length) return false;
        const expected = word === tokens[0] ? tokens : reversed;
        return expected.every((token, j) => {
          const actual = words[i + j]!;
          if (token === actual) return true;
          return j > 0 && j < tokens.length - 1 && (token.length === 1 || actual.length === 1)
            && /^\p{L}/u.test(token) && token[0] === actual[0];
        });
      });
    });
  };
}

export function personNamesMatch(a: string, b: string): boolean {
  const left = nameTokens(a);
  const right = nameTokens(b);
  if (!left.length || !right.length) return false;
  // Allow publication name order, preserving the number of occurrences of each token.
  if (left.length === right.length && [...left].sort().join(" ") === [...right].sort().join(" ")) return true;
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  if (shorter.length < 2) return false;
  const first = longer[0], last = longer[longer.length - 1];
  const start = shorter[0], end = shorter[shorter.length - 1];
  if (!((start === first && end === last) || (start === last && end === first))) return false;

  // A middle name may be omitted or abbreviated, but a conflicting initial
  // cannot stand for it. Consume exact matches before matching initials.
  const middle = longer.slice(1, -1);
  const remaining = shorter.slice(1, -1).filter(token => {
    const index = middle.indexOf(token);
    if (index < 0) return true;
    middle.splice(index, 1);
    return false;
  });
  for (const token of remaining) {
    const index = middle.findIndex(other => (token.length === 1 || other.length === 1)
      && /^\p{L}/u.test(token) && token[0] === other[0]);
    if (index < 0) return false;
    middle.splice(index, 1);
  }
  return true;
}
