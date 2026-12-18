import { describe, expect, it } from "vitest";
import { buildRepairDiffHunks, composeSelectedHunks, selectRepairWindow } from "../latex-repair-diff";

describe("latex-repair-diff", () => {
  it("groups multi-location LaTeX fixes into independent hunks with accurate file line numbers", () => {
    const original = [
      "\\documentclass{article}",
      "\\begin{document}",
      "\\begin{abstractt}",
      "Summary line.",
      "\\end{abstractt}",
      "Paragraph 1.",
      "Paragraph 2.",
      "Paragraph 3.",
      "Equation $x = 1",
      "\\end{document}",
    ].join("\n");

    const proposed = [
      "\\documentclass{article}",
      "\\begin{document}",
      "\\begin{abstract}",
      "Summary line.",
      "\\end{abstract}",
      "Paragraph 1.",
      "Paragraph 2.",
      "Paragraph 3.",
      "Equation $x = 1$",
      "\\end{document}",
    ].join("\n");

    const hunks = buildRepairDiffHunks(original, proposed, 10, 1);
    expect(hunks).toHaveLength(2);
    expect(hunks[0]).toMatchObject({ id: "hunk-0", startLine: 12, removedCount: 2, addedCount: 2 });
    expect(hunks[1]).toMatchObject({ id: "hunk-1", startLine: 18, removedCount: 1, addedCount: 1 });

    // Accept only hunk-0
    const partial = composeSelectedHunks(original, proposed, new Set(["hunk-0"]));
    expect(partial).toContain("\\begin{abstract}");
    expect(partial).toContain("\\end{abstract}");
    expect(partial).toContain("Equation $x = 1\n");

    // Accept all hunks -> returns exact proposed string
    const full = composeSelectedHunks(original, proposed, new Set(["hunk-0", "hunk-1"]));
    expect(full).toBe(proposed);

    // Accept none -> returns original
    expect(composeSelectedHunks(original, proposed, new Set())).toBe(original);
  });

  it.each(["", "intro\n"])("bounds a very long line around the cursor without splitting Unicode (%j)", prefix => {
    const doc = prefix + "😀".repeat(7500) + "error" + "😀".repeat(7500);
    const line = prefix ? 2 : 1;
    const win = selectRepairWindow(doc, line, 11500, doc.indexOf("error") + 1);
    const slice = doc.slice(win.from, win.to);
    expect(win).toMatchObject({ windowed: true, startLine: line, endLine: line });
    expect(slice.length).toBeLessThanOrEqual(11500);
    expect(slice).toContain("error");
    expect(slice).not.toMatch(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);
  });

  it("auto-windows files exceeding 12,000 characters centered around the compiler error line", () => {
    const lines = Array.from({ length: 300 }, (_, i) => `Line ${i + 1}: ${"a".repeat(60)}`);
    const doc = lines.join("\n");
    expect(doc.length).toBeGreaterThan(12_000);

    const win = selectRepairWindow(doc, 180, 2000);
    expect(win.windowed).toBe(true);
    expect(win.startLine).toBeLessThan(180);
    expect(win.endLine).toBeGreaterThan(180);
    const slice = doc.slice(win.from, win.to);
    expect(slice.length).toBeLessThanOrEqual(2000);
    expect(slice).toContain("Line 180:");
    // Line-aligned boundaries
    expect(slice.startsWith(`Line ${win.startLine}:`)).toBe(true);
  });
});
