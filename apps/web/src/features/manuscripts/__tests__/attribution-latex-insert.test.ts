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
  it.each([
    "We thank Nguyễn Đình An. We also thank Lê Văn Thanh.",
    "We thank Nguyễn Đình An and Lê Văn Thanh.",
    "We thank Lê Nguyễn Đình, Thanh Phạm.",
    "We thank Nguyễn X. Thanh.",
    "We thank Nguyễn Đình ThanhPhương.",
    String.raw`We thank \href{mailto:nguyen.dinh.thanh@example.org}{Minh An}.`,
    String.raw`Contact \texttt{nguyen\_dinh\_thanh@example.org} for details.`,
    String.raw`See \url{https://example.org/nguyen/dinh/thanh} and \label{nguyen-dinh-thanh}.`,
    String.raw`See \cite{nguyen-dinh-thanh}. % Nguyễn Đình Thanh`,
  ])("does not assemble an acknowledged name from unrelated words or hidden metadata in %s", text => {
    const name = "Nguyễn Đình Thanh";
    expect(extractAcknowledgementExcerptForPerson(text, name)).toBe("");
    expect(evaluateDraftLatexSync({ available: true, authorMacroFound: true, authors: ["Mai An"],
      doubleBlind: false, acknowledgementsText: text }, ["Mai An"], [name])).toMatchObject({
      authorsInSync: true, acknowledgementsInSync: false, missingAcknowledgements: [name],
    });
  });

  it.each([
    String.raw`{\fontsize{40}{48}\selectfont\bfseries Nguyễn Đình Thanh}`,
    String.raw`\textbf{Nguyễn} \textit{Đình Thanh}`,
    String.raw`\href{mailto:person@example.org}{Nguyễn Đình Thanh}`,
    "TS. Nguyen Dinh Thanh",
    "Nguyễn D. Thanh",
    "Thanh Dinh Nguyen",
  ])("keeps an existing visible acknowledgment for %s and only appends a missing contributor once", byline => {
    const source = "\\begin{document}\n\\section*{Acknowledgments}\nWe thank " + byline
      + " for support. Funded by X.\n\\bibliography{refs}\n\\end{document}";
    const options = { includeAuthors: false, authorNames: [], includeAcknowledgements: true, appendAcknowledgements: true,
      acknowledgements: [{ name: "Nguyễn Đình Thanh", contributionSummary: "" }, { name: "Minh An", contributionSummary: "review" }] };
    const result = applyAttributionToLatexClient(source, options).content;
    expect(result).toBe(source.replace("Funded by X.", "Funded by X.\nWe thank Minh An for review.\n"));
    expect(applyAttributionToLatexClient(result, options).content).toBe(result);
  });

  it("appends a real name even when the same words occur in a mail link or belong to other people", () => {
    const source = String.raw`\begin{document}
\section*{Lời cảm ơn}
Xin cảm ơn Nguyễn Đình An và \href{mailto:nguyen.dinh.thanh@example.org}{Lê Văn Thanh}.
\end{document}`;
    const options = { includeAuthors: false, authorNames: [], includeAcknowledgements: true, appendAcknowledgements: true,
      acknowledgements: [{ name: "Nguyễn Đình Thanh", contributionSummary: "" }] };
    const result = applyAttributionToLatexClient(source, options).content;
    expect(result).toContain("Nhóm tác giả xin cảm ơn Nguyễn Đình Thanh đã hỗ trợ nghiên cứu này.");
    expect(applyAttributionToLatexClient(result, options).content).toBe(result);
  });

  it("keeps manual acknowledgments and inserts only missing people, once", () => {
    const source = "% \\author{Do not edit}\n\\author{Old}\n\\begin{document}\n\\section*{Acknowledgements}\nWe thank Nguyễn Đình Thanh for their support. Funded by X.\n\\begin{thebibliography}{9}\n\\end{thebibliography}\n\\end{document}";
    const options = { includeAuthors: true, authorNames: ["A Nguyen"], includeAcknowledgements: true,
      acknowledgements: [{ name: "Nguyễn Đình Thanh", contributionSummary: "We thank Nguyễn Đình Thanh for your support." },
        { name: "B Tran", contributionSummary: "review" }] };
    const applied = applyAttributionToLatexClient(source, options);
    expect(applied.content).toContain("% \\author{Do not edit}\n\\author{A Nguyen}");
    expect(applied.content.match(/\\section/g)).toHaveLength(1);
    expect(applied.content).toContain("Funded by X.\nWe thank B Tran for review.");
    expect(applied.content.match(/Nguyễn Đình Thanh/g)).toHaveLength(1);
    expect(applyAttributionToLatexClient(applied.content, options).content).toBe(applied.content);
    const snippet = formatAcknowledgementsLatexSnippet(options.acknowledgements, { documentClass: "acmart" });
    expect(snippet).toContain("\\begin{acks}\nWe thank Nguyễn Đình Thanh for their support.");
    expect(snippet.match(/Nguyễn Đình Thanh/g)).toHaveLength(1);
  });

  it("does not require identifying names in anonymous copies or a macro for a separate title page", () => {
    const latex = { available: true, authorMacroFound: true, authors: [], doubleBlind: false, acknowledgementsText: "" };
    expect(evaluateDraftLatexSync(latex, ["A"], ["B"], true)).toMatchObject({ authorsInSync: true, acknowledgementsInSync: true });
    expect(evaluateDraftLatexSync({ ...latex, authorMacroFound: false }, ["A"], []).authorsInSync).toBe(true);
    expect(evaluateDraftLatexSync(latex, ["A"], []).authorsInSync).toBe(false);
  });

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
    expect(ieeeSnippet).toContain("\\IEEEauthorblockA{* Corresponding author \\\\ \\textit{FPT University} \\\\ \\texttt{a@fpt.edu.vn}}");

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
    expect(viAlreadyThanking).toContain("Nhóm tác giả xin chân thành cảm ơn Nguyễn Đình Thanh.");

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
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn X. Thanh")).toBe(false);
    expect(personNamesMatch("Nguyễn D. Thanh", "Nguyễn X. Thanh")).toBe(false);
    expect(personNamesMatch("Nguyễn Đình Thanh", "Nguyễn Đình Thanh 42")).toBe(false);
    expect(personNamesMatch("王明", "王亮")).toBe(false);
    expect(personNamesMatch("王明", "王明")).toBe(true);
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
