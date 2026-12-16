import { describe, expect, it } from "vitest";
import { changeFileSchema, compileSchema, snapshotSchema } from "../dto/manuscript.schema.js";

// Stable Report 5 IDs link these regression checks to the unit-test workbook.
// N: normal, A: abnormal, B: boundary. Expected values are part of the test specification.

describe("Report 5 FN-030: changeFileSchema — File changes", () => {
  // Require a positive version and exactly one file operation.
  // The file is at version 1.
  it("UT-144 [N] Rename to methods.tex.", () => {
    expect(changeFileSchema.safeParse({ expectedVersion: 1, path: "methods.tex" })).toMatchObject({ success: true });
  });

  it("UT-145 [N] Select the main file.", () => {
    expect(changeFileSchema.safeParse({ expectedVersion: 1, main: true })).toMatchObject({ success: true });
  });

  it("UT-146 [B] No operation selected.", () => {
    expect(changeFileSchema.safeParse({ expectedVersion: 1 })).toMatchObject({ success: false });
  });

  it("UT-147 [A] Rename and delete in the same request.", () => {
    expect(changeFileSchema.safeParse({ expectedVersion: 1, path: "a.tex", delete: true })).toMatchObject({ success: false });
  });

  it("UT-148 [B] Version zero.", () => {
    expect(changeFileSchema.safeParse({ expectedVersion: 0, delete: true })).toMatchObject({ success: false });
  });
});

describe("Report 5 FN-031: compileSchema — LaTeX settings", () => {
  // Accept supported engines and TeX Live versions.
  // Validate the requested settings without launching the compiler.
  it("UT-149 [N] Use pdfLaTeX and TeX Live 2025.", () => {
    expect(compileSchema.safeParse({ engine: "pdflatex", texLiveVersion: "2025" })).toMatchObject({ success: true });
  });

  it("UT-150 [N] Use XeLaTeX and TeX Live 2022.", () => {
    expect(compileSchema.safeParse({ engine: "xelatex", texLiveVersion: "2022" })).toMatchObject({ success: true });
  });

  it("UT-151 [B] Use the default settings.", () => {
    expect(compileSchema.safeParse({})).toMatchObject({ success: true });
  });

  it("UT-152 [A] Unknown engine.", () => {
    expect(compileSchema.safeParse({ engine: "other" })).toMatchObject({ success: false });
  });

  it("UT-153 [A] TeX Live 2023.", () => {
    expect(compileSchema.safeParse({ texLiveVersion: "2023" })).toMatchObject({ success: false });
  });
});

describe("Report 5 FN-032: snapshotSchema — Manuscript snapshots", () => {
  // Require a nonempty label and a valid request ID for a saved version.
  // Use a valid request ID and the label “Review copy”.
  it("UT-154 [N] Save the named version.", () => {
    expect(snapshotSchema.safeParse({ clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472", label: "Review copy" })).toMatchObject({ success: true });
  });

  it("UT-155 [A] The label contains only spaces.", () => {
    expect(snapshotSchema.safeParse({ clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472", label: "   " })).toMatchObject({ success: false });
  });

  it("UT-156 [B] The label has 160 characters.", () => {
    expect(snapshotSchema.safeParse({ clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472", label: "a".repeat(160) })).toMatchObject({ success: true });
  });

  it("UT-157 [B] The label has 161 characters.", () => {
    expect(snapshotSchema.safeParse({ clientKey: "781b1e98-053d-4ea9-b734-38153e4b9472", label: "a".repeat(161) })).toMatchObject({ success: false });
  });

  it("UT-158 [A] The request ID is missing.", () => {
    expect(snapshotSchema.safeParse({ clientKey: undefined, label: "Review copy" })).toMatchObject({ success: false });
  });
});
