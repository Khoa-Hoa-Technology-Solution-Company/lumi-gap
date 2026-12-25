import { describe, expect, it } from "vitest";
import {
  applyAttributionToLatexSource,
  reconcileManuscriptSnapshotAuthors,
} from "../manuscript-author-reconciliation.js";

const sampleTemplate = `\\documentclass[11pt]{article}
\\title{Study Title}
\\author{}
\\date{}
\\begin{document}
\\maketitle
\\section{Introduction}
Hello world.
\\end{document}
`;

describe("manuscript-author-reconciliation", () => {
  it("flags an empty \\author{} macro as MISMATCH when authors are declared", () => {
    const res = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: sampleTemplate }] },
      proposedAuthors: [
        {
          userId: "u1",
          order: 1,
          displayName: "Nguyễn Đình Thanh",
          creditRoles: ["CONCEPTUALIZATION"],
          confirmed: true,
        } as never,
      ],
    });

    expect(res.status).toBe("MISMATCH");
    expect(res.missingDeclaredAuthors).toEqual(["Nguyễn Đình Thanh"]);
    expect(res.summary).toContain("empty");
  });

  it("allows double-blind \\author{Anonymous Authors} without mismatch", () => {
    const blindTex = sampleTemplate.replace("\\author{}", "\\author{Anonymous Authors}");
    const res = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: blindTex }] },
      proposedAuthors: [
        {
          userId: "u1",
          order: 1,
          displayName: "Nguyễn Đình Thanh",
          creditRoles: ["CONCEPTUALIZATION"],
          confirmed: true,
        } as never,
      ],
    });

    expect(res.status).toBe("DOUBLE_BLIND_CONFIRMED");
  });

  it("applies declared authors and acknowledgments into main.tex cleanly and reconciles as MATCHED", () => {
    const applied = applyAttributionToLatexSource(sampleTemplate, {
      authorNames: ["Nguyễn Đình Thanh", "TS. Phạm Bảo Ngọc"],
      acknowledgements: [{ name: "Thanh Đình", contributionSummary: "data collection and feedback" }],
    });

    expect(applied.updatedAuthors).toBe(true);
    expect(applied.updatedAcknowledgements).toBe(true);
    expect(applied.content).toContain("\\author{Nguyễn Đình Thanh \\and TS. Phạm Bảo Ngọc}");
    expect(applied.content).toContain("\\section*{Acknowledgments}");
    expect(applied.content).toContain("We thank Thanh Đình for data collection and feedback.");

    // Idempotent update replaces the existing managed acknowledgments block cleanly
    const updatedAgain = applyAttributionToLatexSource(applied.content, {
      authorNames: ["Nguyễn Đình Thanh", "TS. Phạm Bảo Ngọc"],
      acknowledgements: [{ name: "Thanh Đình", contributionSummary: "dataset preprocessing" }],
    });
    expect(updatedAgain.content.match(/\\section\*\{Acknowledgments\}/g)).toHaveLength(1);
    expect(updatedAgain.content).toContain("dataset preprocessing");

    const check = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: updatedAgain.content }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["CONCEPTUALIZATION"], confirmed: true } as never,
        { userId: "u2", order: 2, displayName: "TS. Phạm Bảo Ngọc", creditRoles: ["SUPERVISION"], confirmed: true } as never,
      ],
    });
    expect(check.status).toBe("MATCHED");
  });

  it("extracts exact author names when affiliations and emails appear below each author via \\\\ and catches duplicate names", () => {
    const texWithContacts = sampleTemplate.replace(
      "\\author{}",
      "\\author{Nguyễn Đình Thanh\\thanks{Corresponding author}\\\\ {\\small FPT University}\\\\ {\\small \\texttt{a@fpt.edu.vn}} \\and Nguyễn Đình Thanh\\\\ {\\small Test Host}\\\\ {\\small \\texttt{b@fpt.edu.vn}}}",
    );
    const check = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: texWithContacts }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true } as never,
        { userId: "u2", order: 2, displayName: "Nguyễn Đình Thanh", creditRoles: ["CONCEPTUALIZATION"], confirmed: true } as never,
      ],
    });
    expect(check.status).toBe("MATCHED");
    expect(check.unlistedManuscriptAuthors).toEqual([]);
  });
});
