import { sourceDiff } from "./manuscript-version-diff";

// Produce one editor transaction while retaining unchanged collaborative text between author and acknowledgment edits.
export function authorLayoutEdits(before: string, after: string) {
  const changes: { from: number; to: number; insert: string }[] = [];
  let oldPos = 0, newPos = 0, oldStart = 0, newStart = 0;
  const finish = () => {
    let oldEnd = oldPos, newEnd = newPos;
    while (oldStart < oldEnd && newStart < newEnd && before[oldStart] === after[newStart]) { oldStart++; newStart++; }
    while (oldStart < oldEnd && newStart < newEnd && before[oldEnd - 1] === after[newEnd - 1]) { oldEnd--; newEnd--; }
    if (oldEnd !== oldStart || newEnd !== newStart) changes.push({ from: oldStart, to: oldEnd, insert: after.slice(newStart, newEnd) });
  };
  // Associate each newline with the line after it, including trailing empty lines.
  let firstOld = true, firstNew = true;
  for (const line of sourceDiff(before, after)) {
    if (line.kind === "same") {
      // A leading insertion/deletion also changes the separator before the first surviving line.
      if (firstOld !== firstNew) {
        if (!firstOld) oldPos++;
        if (!firstNew) newPos++;
        firstOld = firstNew = true;
      }
      finish();
    }
    if (line.kind !== "added") { oldPos += line.text.length + (firstOld ? 0 : 1); firstOld = false; }
    if (line.kind !== "removed") { newPos += line.text.length + (firstNew ? 0 : 1); firstNew = false; }
    if (line.kind === "same") { oldStart = oldPos; newStart = newPos; }
  }
  finish();
  return changes;
}
