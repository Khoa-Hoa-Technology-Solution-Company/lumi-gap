const hues = [212, 159, 277, 26, 337, 189, 237, 93];

export function writingMemberColor(id: string) {
  let hash = 0;
  for (const character of id) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return `hsl(${hues[hash % hues.length]} 43% 49%)`;
}
