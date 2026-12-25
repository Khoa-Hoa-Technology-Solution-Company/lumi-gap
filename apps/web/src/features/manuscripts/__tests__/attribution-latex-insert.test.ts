// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import {
  applyAttributionToLatexClient,
  clearPendingAttributionLatex,
  consumeRestoredAttributionDraft,
  evaluateDraftLatexSync,
  formatAcknowledgementsLatexSnippet,
  formatAuthorLatexSnippet,
  loadPendingAttributionLatex,
  savePendingAttributionLatex,
  saveRestoredAttributionDraft,
} from "../attribution-latex-insert";

describe("attribution-latex-insert", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("replaces empty \\author{} and appends managed Acknowledgments before \\end{document}", () => {
    const source = [
      "\\documentclass{article}",
      "\\title{Study}",
      "\\author{}",
      "\\begin{document}",
      "\\maketitle",
      "Hello world.",
      "\\end{document}",
    ].join("\n");

    const result = applyAttributionToLatexClient(source, {
      includeAuthors: true,
      authorNames: ["Nguyen Dinh Thanh", "Le Van B"],
      includeAcknowledgements: true,
      acknowledgements: [{ name: "Dr. Pham Bao Ngoc", contributionSummary: "supervision & feedback" }],
    });

    expect(result.updatedAuthors).toBe(true);
    expect(result.updatedAcknowledgements).toBe(true);
    expect(result.authorMode).toBe("replace");
    expect(result.ackMode).toBe("insert");
    expect(result.focusLine).toBe(3);
    expect(result.content).toContain("\\author{Nguyen Dinh Thanh \\and Le Van B}");
    expect(result.content).toContain("\\section*{Acknowledgments}");
    expect(result.content).toContain("We thank Dr. Pham Bao Ngoc for supervision \\& feedback.");
    expect(result.content.indexOf("\\section*{Acknowledgments}")).toBeLessThan(
      result.content.indexOf("\\end{document}"),
    );
  });

  it("respects unchecked options and updates existing acknowledgments idempotently", () => {
    const source = [
      "\\title{Study}",
      "\\author{Old Name}",
      "\\begin{document}",
      "% lumigap-acknowledgments:start",
      "\\section*{Acknowledgments}",
      "Old ack.",
      "% lumigap-acknowledgments:end",
      "\\end{document}",
    ].join("\n");

    const result = applyAttributionToLatexClient(source, {
      includeAuthors: false,
      authorNames: ["New Name"],
      includeAcknowledgements: true,
      acknowledgements: [{ name: "Mentor X", contributionSummary: "" }],
    });

    expect(result.updatedAuthors).toBe(false);
    expect(result.updatedAcknowledgements).toBe(true);
    expect(result.ackMode).toBe("replace");
    expect(result.content).toContain("\\author{Old Name}");
    expect(result.content).toContain("We thank Mentor X for their support.");
    expect(result.content).not.toContain("Old ack.");
  });

  it("formats preview snippets safely (showing affiliation & email under author name) and persists/consumes session handoff", () => {
    expect(formatAuthorLatexSnippet(["A & B"])).toBe("\\author{A \\& B}");
    expect(
      formatAuthorLatexSnippet(
        [
          { name: "Nguyen Dinh Thanh", affiliation: "FPT University", email: "thanh@fpt.edu.vn", corresponding: true },
          { name: "Le Van B", affiliation: "FPT University", email: "b_2@fpt.edu.vn" },
        ],
        true,
      ),
    ).toBe(
      "\\author{Nguyen Dinh Thanh\\thanks{Corresponding author}\\\\ {\\small FPT University}\\\\ {\\small \\texttt{thanh@fpt.edu.vn}} \\and Le Van B\\\\ {\\small FPT University}\\\\ {\\small \\texttt{b\\_2@fpt.edu.vn}}}",
    );
    expect(formatAcknowledgementsLatexSnippet([{ name: "Dr. A", contributionSummary: "review" }])).toContain(
      "\\section*{Acknowledgments}",
    );

    const draft = {
      proposedAuthors: [],
      acknowledgements: [],
      omittedContributors: [],
      publicationPolicy: { name: "Team", version: "1", requireAcknowledgementPermission: true },
    };
    savePendingAttributionLatex({
      projectId: "p1",
      manuscriptId: "m1",
      sourceSnapshotId: "s1",
      authorNames: ["Author A"],
      acknowledgements: [],
      draft,
      createdAt: Date.now(),
    });
    expect(loadPendingAttributionLatex("p1", "m1")?.authorNames).toEqual(["Author A"]);
    clearPendingAttributionLatex("p1", "m1");
    expect(loadPendingAttributionLatex("p1", "m1")).toBeNull();

    saveRestoredAttributionDraft({
      projectId: "p1",
      manuscriptId: "m1",
      targetSnapshotId: "s2",
      draft,
      insertedAuthors: true,
      insertedAcknowledgements: false,
      createdAt: Date.now(),
    });
    expect(consumeRestoredAttributionDraft("p1", "m1", "s1")).toBeNull();
    expect(consumeRestoredAttributionDraft("p1", "m1", "s2")?.insertedAuthors).toBe(true);
    // Consumed once
    expect(consumeRestoredAttributionDraft("p1", "m1", "s2")).toBeNull();
  });

  it("checks 1-to-1 author count (catching duplicate names), order, and acknowledgments against snapshot LaTeX", () => {
    const syncMissingSecond = evaluateDraftLatexSync(
      {
        available: true,
        authorMacroFound: true,
        authors: ["Nguyễn Đình Thanh"],
        doubleBlind: false,
        acknowledgementsText: "",
      },
      ["Nguyễn Đình Thanh", "Nguyễn Đình Thanh"],
      ["Nguyen Dinh Thanh (K18 HCM)"],
    );
    expect(syncMissingSecond.authorsInSync).toBe(false);
    expect(syncMissingSecond.missingAuthors).toEqual(["Nguyễn Đình Thanh"]);
    expect(syncMissingSecond.acknowledgementsInSync).toBe(false);
    expect(syncMissingSecond.missingAcknowledgements).toEqual(["Nguyen Dinh Thanh (K18 HCM)"]);

    const syncMatched = evaluateDraftLatexSync(
      {
        available: true,
        authorMacroFound: true,
        authors: ["Nguyễn Đình Thanh", "Nguyễn Đình Thanh"],
        doubleBlind: false,
        acknowledgementsText: "We thank Nguyen Dinh Thanh (K18 HCM) for their support.",
      },
      ["Nguyễn Đình Thanh", "Nguyễn Đình Thanh"],
      ["Nguyen Dinh Thanh (K18 HCM)"],
    );
    expect(syncMatched.authorsInSync).toBe(true);
    expect(syncMatched.acknowledgementsInSync).toBe(true);
  });
});
