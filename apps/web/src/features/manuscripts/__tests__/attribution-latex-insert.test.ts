// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import {
  applyAttributionToLatexClient,
  clearPendingAttributionLatex,
  clearRestoredAttributionDraft,
  consumeRestoredAttributionDraft,
  detectLatexLayoutTraits,
  evaluateDraftLatexSync,
  extractAcknowledgementExcerptForPerson,
  formatAcknowledgementsLatexSnippet,
  formatAuthorLatexSnippet,
  loadPendingAttributionLatex,
  peekRestoredAttributionDraft,
  personNamesMatch,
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

  it("formats preview snippets cleanly per template (article footnote, IEEEtran, acmart, smart VI/EN acknowledgments) and persists session handoff", () => {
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
      [
        "\\author{",
        "  Nguyen Dinh Thanh\\thanks{Corresponding author: \\texttt{thanh@fpt.edu.vn}}\\\\ {\\small\\textit{FPT University}}",
        "  \\and",
        "  Le Van B\\thanks{\\texttt{b\\_2@fpt.edu.vn}}\\\\ {\\small\\textit{FPT University}}",
        "}",
      ].join("\n"),
    );

    const ieeeSnippet = formatAuthorLatexSnippet(
      [{ name: "Nguyen Dinh Thanh", affiliation: "FPT University", email: "a@fpt.edu.vn", corresponding: true }],
      true,
      "IEEEtran",
    );
    expect(ieeeSnippet).toContain("\\IEEEauthorblockN{Nguyen Dinh Thanh\\textsuperscript{*}}");
    expect(ieeeSnippet).toContain("\\IEEEauthorblockA{\\textit{FPT University} \\\\ \\texttt{a@fpt.edu.vn}}");

    const acmSnippet = formatAuthorLatexSnippet(
      [{ name: "Nguyen Dinh Thanh", affiliation: "FPT University", email: "a@fpt.edu.vn", orcid: "0000-0002-1825-0097" }],
      true,
      "acmart",
    );
    expect(acmSnippet).toBe(
      "\\author{Nguyen Dinh Thanh}\n\\orcid{0000-0002-1825-0097}\n\\affiliation{\\institution{FPT University}}\n\\email{a@fpt.edu.vn}",
    );

    const articleWithOrcid = formatAuthorLatexSnippet(
      [{ name: "Nguyen Dinh Thanh", affiliation: "FPT University", email: "a@fpt.edu.vn", orcid: "0000-0002-1825-0097", corresponding: true }],
      true,
      "article",
    );
    expect(articleWithOrcid).toContain("Corresponding author: \\texttt{a@fpt.edu.vn}; ORCID: 0000-0002-1825-0097");

    expect(formatAcknowledgementsLatexSnippet([{ name: "Dr. A", contributionSummary: "your valuable review" }])).toContain(
      "We thank Dr. A for their valuable review.",
    );
    const viAck = formatAcknowledgementsLatexSnippet([
      { name: "Nguyễn Đình Thanh", contributionSummary: "góp ý phương pháp luận" },
    ]);
    expect(viAck).toContain("\\section*{Lời cảm ơn}");
    expect(viAck).toContain("Nhóm tác giả xin cảm ơn Nguyễn Đình Thanh đã góp ý phương pháp luận.");
    const viAlreadyThanking = formatAcknowledgementsLatexSnippet([
      { name: "Nguyễn Đình Thanh", contributionSummary: "Cảm ơn nhiều nhé" },
    ]);
    expect(viAlreadyThanking).not.toContain("We thank");
    expect(viAlreadyThanking).toContain("Nhóm tác giả xin gửi lời cảm ơn đến Nguyễn Đình Thanh: Cảm ơn nhiều nhé.");

    const pdfTraits = detectLatexLayoutTraits("\\documentclass{article}\n\\begin{document}\n\\LGpage{1}{2}{3}{4}{5}{6}\n\\end{document}");
    expect(pdfTraits.isPdfImport).toBe(true);
    expect(pdfTraits.hasMaketitle).toBe(false);

    const customApplied = applyAttributionToLatexClient("\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}", {
      includeAuthors: false,
      authorNames: [],
      includeAcknowledgements: true,
      acknowledgements: [{ name: "Dr. A", contributionSummary: "review" }],
      customAcknowledgementsBlock: "\\section*{Lời cảm ơn}\nXin chân thành cảm ơn Dr. A.",
    });
    expect(customApplied.content).toContain("% lumigap-acknowledgments:start\n\\section*{Lời cảm ơn}\nXin chân thành cảm ơn Dr. A.\n% lumigap-acknowledgments:end");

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
    // Non-destructive peek survives React StrictMode double-effects until explicitly cleared
    expect(peekRestoredAttributionDraft("p1", "m1", "s2")?.insertedAuthors).toBe(true);
    expect(peekRestoredAttributionDraft("p1", "m1", "s2")?.insertedAuthors).toBe(true);
    expect(consumeRestoredAttributionDraft("p1", "m1", "s2")?.insertedAuthors).toBe(true);
    // Consumed once
    expect(consumeRestoredAttributionDraft("p1", "m1", "s2")).toBeNull();
    clearRestoredAttributionDraft("p1", "m1");
    expect(peekRestoredAttributionDraft("p1", "m1", "s2")).toBeNull();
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

    // Strict given-name matching: typos and different people sharing surname+middle must NOT match
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn Đình Thanhs")).toBe(false);
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn Đình Nam")).toBe(false);
    expect(personNamesMatch("Lê Văn B", "Lê Văn C")).toBe(false);
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn Đình")).toBe(false);
    // Legitimate variations still match
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyen Dinh Thanh")).toBe(true);
    expect(personNamesMatch("Nguyễn Đình Thanh", "Thanh Dinh Nguyen")).toBe(true);
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn D. Thanh")).toBe(true);
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn Thanh")).toBe(true);
    expect(personNamesMatch("TS. Phạm Bảo Ngọc (Demo)", "Phạm Bảo Ngọc")).toBe(true);
    expect(personNamesMatch("Nguyen Dinh Thanh (K18 HCM)", "Nguyễn Đình Thanh")).toBe(true);

    expect(
      extractAcknowledgementExcerptForPerson(
        "We thank Nguyễn Đình Thanh for valuable feedback. We also thank Dr. A for funding.",
        "Nguyễn Đình Thanh",
      ),
    ).toBe("We thank Nguyễn Đình Thanh for valuable feedback.");
    expect(
      extractAcknowledgementExcerptForPerson("We thank Nguyễn Đình Nam for feedback.", "Nguyễn Đình Thanh"),
    ).toBe("");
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
