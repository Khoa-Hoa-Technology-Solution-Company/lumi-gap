import { sourceDiff, type DiffLine } from "./manuscript-version-diff";

export interface RepairDiffLine {
  kind: DiffLine["kind"];
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface RepairDiffHunk {
  id: string;
  startLine: number;
  endLine: number;
  removedCount: number;
  addedCount: number;
  lines: RepairDiffLine[];
}

interface InternalSegment {
  kind: "same" | "change";
  id?: string;
  lines: RepairDiffLine[];
}

function annotateLines(diff: DiffLine[], startLine: number): RepairDiffLine[] {
  let oldLine = startLine;
  let newLine = startLine;
  return diff.map(line => {
    if (line.kind === "same") {
      return { kind: "same", text: line.text, oldLine: oldLine++, newLine: newLine++ };
    }
    if (line.kind === "removed") {
      return { kind: "removed", text: line.text, oldLine: oldLine++ };
    }
    return { kind: "added", text: line.text, newLine: newLine++ };
  });
}

function splitSegments(annotated: RepairDiffLine[]): InternalSegment[] {
  const raw: InternalSegment[] = [];
  for (const line of annotated) {
    const kind = line.kind === "same" ? "same" : "change";
    const last = raw.at(-1);
    if (last && last.kind === kind) {
      last.lines.push(line);
    } else {
      raw.push({ kind, lines: [line] });
    }
  }

  // Merge adjacent change blocks separated by a single unchanged line so one local
  // LaTeX fix (e.g. matching \begin / \end wrapper) stays a single reviewable hunk.
  const merged: InternalSegment[] = [];
  for (let i = 0; i < raw.length; i++) {
    const seg = raw[i]!;
    if (
      seg.kind === "same"
      && seg.lines.length <= 1
      && merged.at(-1)?.kind === "change"
      && raw[i + 1]?.kind === "change"
    ) {
      merged.at(-1)!.lines.push(...seg.lines, ...raw[i + 1]!.lines);
      i++;
      continue;
    }
    merged.push({ ...seg, lines: [...seg.lines] });
  }

  let hunkIndex = 0;
  for (const seg of merged) {
    if (seg.kind === "change") {
      seg.id = `hunk-${hunkIndex++}`;
    }
  }
  return merged;
}

/**
 * Compute reviewable line-level diff hunks between original and AI-proposed LaTeX source.
 * Line numbers are offset by `startLine` so windowed or selection-based repairs display
 * exact file line numbers for jumping straight to the error in the editor.
 */
export function buildRepairDiffHunks(
  original: string,
  proposed: string,
  startLine = 1,
  contextLines = 2,
): RepairDiffHunk[] {
  const normOrig = original.replace(/\r\n/g, "\n");
  const normProp = proposed.replace(/\r\n/g, "\n");
  if (normOrig === normProp) return [];

  const annotated = annotateLines(sourceDiff(normOrig, normProp), Math.max(1, startLine));
  const segments = splitSegments(annotated);
  const hunks: RepairDiffHunk[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (seg.kind !== "change" || !seg.id) continue;

    const prevSame = i > 0 && segments[i - 1]!.kind === "same" ? segments[i - 1]!.lines : [];
    const nextSame = i + 1 < segments.length && segments[i + 1]!.kind === "same" ? segments[i + 1]!.lines : [];
    const before = contextLines > 0 ? prevSame.slice(-contextLines) : [];
    const after = contextLines > 0 ? nextSame.slice(0, contextLines) : [];

    const removedLines = seg.lines.filter(l => l.kind === "removed");
    const addedLines = seg.lines.filter(l => l.kind === "added");
    const firstChanged = seg.lines.find(l => l.oldLine !== undefined) ?? seg.lines[0];
    const lastChanged = [...seg.lines].reverse().find(l => l.oldLine !== undefined) ?? firstChanged;
    const hunkStart = firstChanged?.oldLine ?? firstChanged?.newLine ?? startLine;
    const hunkEnd = lastChanged?.oldLine ?? hunkStart;

    hunks.push({
      id: seg.id,
      startLine: hunkStart,
      endLine: Math.max(hunkStart, hunkEnd),
      removedCount: removedLines.length,
      addedCount: addedLines.length,
      lines: [...before, ...seg.lines, ...after],
    });
  }

  return hunks;
}

/**
 * Rebuild source text applying only the hunks accepted by the user.
 * When all hunks are selected, returns `proposed` verbatim to preserve exact formatting.
 */
export function composeSelectedHunks(
  original: string,
  proposed: string,
  selectedHunkIds: ReadonlySet<string>,
): string {
  const normOrig = original.replace(/\r\n/g, "\n");
  const normProp = proposed.replace(/\r\n/g, "\n");
  if (normOrig === normProp) return original;

  const annotated = annotateLines(sourceDiff(normOrig, normProp), 1);
  const segments = splitSegments(annotated);
  const changeIds = segments.filter(s => s.kind === "change" && s.id).map(s => s.id!);

  if (changeIds.length > 0 && changeIds.every(id => selectedHunkIds.has(id))) {
    return proposed;
  }
  if (changeIds.every(id => !selectedHunkIds.has(id))) {
    return original;
  }

  const out: string[] = [];
  for (const seg of segments) {
    if (seg.kind === "same") {
      for (const line of seg.lines) out.push(line.text);
      continue;
    }
    const accept = Boolean(seg.id && selectedHunkIds.has(seg.id));
    for (const line of seg.lines) {
      if (accept && line.kind !== "removed") out.push(line.text);
      if (!accept && line.kind !== "added") out.push(line.text);
    }
  }
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  return out.join(eol);
}

export interface RepairWindow {
  from: number;
  to: number;
  startLine: number;
  endLine: number;
  windowed: boolean;
}

/**
 * Pick a line-aligned slice centered around `anchorLine` when a LaTeX file exceeds
 * the per-request AI character budget (12,000 chars), so users don't get blocked
 * or have to manually highlight around build errors in long manuscripts.
 */
export function selectRepairWindow(
  docText: string,
  anchorLine = 1,
  maxChars = 11_500,
  caretOffset?: number,
): RepairWindow {
  const lines = docText.split("\n");
  if (docText.length <= 12_000) {
    return { from: 0, to: docText.length, startLine: 1, endLine: Math.max(1, lines.length), windowed: false };
  }

  const offsets: number[] = [];
  let cursor = 0;
  for (const line of lines) {
    offsets.push(cursor);
    cursor += line.length + 1;
  }

  const center = Math.max(0, Math.min(lines.length - 1, Math.floor(anchorLine) - 1));
  // A single long paragraph can exceed the budget even before adding context lines.
  if (lines[center]!.length > maxChars) {
    const first = offsets[center]!, last = first + lines[center]!.length;
    const focus = caretOffset !== undefined && caretOffset >= first && caretOffset <= last ? caretOffset : first;
    let from = Math.max(first, Math.min(last - maxChars, focus - Math.floor(maxChars / 2)));
    let to = from + maxChars;
    if (/[\uDC00-\uDFFF]/.test(docText.charAt(from))) from++;
    if (/[\uD800-\uDBFF]/.test(docText.charAt(to - 1))) to--;
    return { from, to, startLine: center + 1, endLine: center + 1, windowed: true };
  }
  let start = center;
  let end = center;
  let total = lines[center]!.length;

  while (start > 0 || end < lines.length - 1) {
    let expanded = false;
    if (start > 0) {
      const add = lines[start - 1]!.length + 1;
      if (total + add <= maxChars) {
        start--;
        total += add;
        expanded = true;
      }
    }
    if (end < lines.length - 1) {
      const add = lines[end + 1]!.length + 1;
      if (total + add <= maxChars) {
        end++;
        total += add;
        expanded = true;
      }
    }
    if (!expanded) break;
  }

  const from = offsets[start]!;
  const to = Math.min(docText.length, offsets[end]! + lines[end]!.length);
  return { from, to, startLine: start + 1, endLine: end + 1, windowed: true };
}
