import { describe, expect, it } from "vitest";
import {
  acknowledgementMentionsPerson,
  applyAttributionToLatexSource,
  inspectSnapshotLatexAttribution,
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
  it("matches visible names in acknowledgments, never contact addresses, fragments or other sections", () => {
    const inspect = (body: string) => inspectSnapshotLatexAttribution({
      files: [{ path: "main.tex", text: "\\author{Mai An}\n\\section*{Acknowledgments}\n" + body
        + "\n\\section{References}\nNguyễn Đình Thanh" }],
    });
    const hidden = inspect(String.raw`We thank Nguyễn Đình An and Lê Văn Thanh.
      \href{mailto:nguyen.dinh.thanh@example.org}{Minh An}. % Nguyễn Đình Thanh`);
    expect(acknowledgementMentionsPerson(hidden.acknowledgementsText, "Nguyễn Đình Thanh")).toBe(false);
    expect(acknowledgementMentionsPerson(hidden.acknowledgementsText, "Minh An")).toBe(true);
    const visible = inspect(String.raw`We thank {\fontsize{40}{48}\selectfont\bfseries Nguyễn Đình Thanh}.`);
    expect(acknowledgementMentionsPerson(visible.acknowledgementsText, "Nguyen Dinh Thanh")).toBe(true);
    expect(visible.authors).toEqual(["Mai An"]);
  });

  it("checks initials, publication names, missing authors and order even with styled multiline bylines", () => {
    const proposedAuthors = [
      { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", name: "Tên Tài Khoản" },
      { userId: "u2", order: 2, displayName: "Lê Minh Khoa" },
    ] as never[];
    const check = (byline: string) => reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: "\\author{" + byline + "\\\\ FPT University}" }] },
      proposedAuthors,
    });
    expect(check("\\textcolor{blue}{Nguyễn D. Thanh}\\\\ Lê Minh Khoa").status).toBe("MATCHED");
    expect(check("Nguyễn X. Thanh\\\\ Lê Minh Khoa").status).toBe("MISMATCH");
    expect(check("Tên Tài Khoản\\\\ Lê Minh Khoa").status).toBe("MISMATCH");
    expect(check("Lê Minh Khoa\\\\ Nguyễn Đình Thanh").status).toBe("MISMATCH");
    expect(check("Nguyễn Đình Thanh").missingDeclaredAuthors).toEqual(["Lê Minh Khoa"]);
    expect(check("Nguyễn Đình Thanh\\\\ Lê Minh Khoa\\\\ 王明").unlistedManuscriptAuthors).toEqual(["王明"]);
  });

  it("ignores the size and baseline of a styled author while preserving contact details", () => {
    const text = String.raw`\title{aaaa}
\author{
    {\fontsize{40}{48}\selectfont\bfseries Nguyễn Đình Thanh}
    \thanks{Corresponding author: \texttt{thanh.it@example.edu}}\\[10pt]
    {\normalsize\textit{FPT University}}
}
\date{}`;
    const manifest = { files: [{ path: "main.tex", text }] };
    expect(inspectSnapshotLatexAttribution(manifest)).toMatchObject({
      authors: ["Nguyễn Đình Thanh"],
      authorEntries: [{ name: "Nguyễn Đình Thanh", email: "thanh.it@example.edu", corresponding: true, affiliation: "FPT University" }],
    });
    const reconcile = (displayName: string) => reconcileManuscriptSnapshotAuthors({
      manifest, proposedAuthors: [{ userId: "u1", order: 1, displayName, creditRoles: [], confirmed: true } as never],
    });
    expect(reconcile("Nguyễn Đình Thanh").status).toBe("MATCHED");
    expect(reconcile("Nguyễn Đình An").status).toBe("MISMATCH");
  });

  it("inspects included sources in order without counting an unused copy of the byline", () => {
    const manifest = { mainFileId: "m", files: [
      { path: "old.tex", text: "\\author{Old Name}" },
      { path: "authors.tex", text: "\\author{Anh Tran}" },
      { path: "thanks.tex", text: "Thanks to Minh." },
      { id: "m", path: "paper.tex", text: "\\input{authors}\n\\section*{Acknowledgments}\n\\input{thanks}\n\\bibliography{refs}" },
    ] };
    expect(inspectSnapshotLatexAttribution(manifest)).toMatchObject({ authors: ["Anh Tran"], acknowledgementsText: "Thanks to Minh." });
  });
  it("does not let anonymous mode bypass a conflicting named byline or order", () => {
    const check = (names: string) => reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: sampleTemplate.replace("\\author{}", "\\author{" + names + "}") }] },
      doubleBlindPolicy: true,
      proposedAuthors: ["Anh Tran", "Mai Nguyen"].map((displayName, i) => ({ userId: String(i), displayName, order: i + 1, creditRoles: [], confirmed: true } as never)),
    });
    expect(check("Anonymous Authors").status).toBe("DOUBLE_BLIND_CONFIRMED");
    expect(check("Anh Tran \\and Mai Nguyen").status).toBe("DOUBLE_BLIND_CONFIRMED");
    expect(check("Anh Tran").status).toBe("MISMATCH");
    expect(check("Mai Nguyen \\and Anh Tran").status).toBe("MISMATCH");
  });

  it("recognizes anonymous class options and ACM acks without treating ordinary prose as policy", () => {
    const inspect = (text: string) => inspectSnapshotLatexAttribution({ files: [{ path: "main.tex", text }] });
    expect(inspect("\\documentclass[review,anonymous]{acmart}\n\\author{A Tran}\n\\begin{acks}We thank Ana\\end{acks}")).toMatchObject({
      doubleBlind: true, acknowledgementsText: "We thank Ana",
    });
    expect(inspect("\\documentclass[anonymous=false]{acmart}\n\\author{John Blind}\nWe study double-blind review.").doubleBlind).toBe(false);
  });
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

  it("reconciles manually authored IEEEtran, ACM, clean article footnotes, and Vietnamese Lời cảm ơn accurately", () => {
    const ieeeTex = `\\documentclass[conference]{IEEEtran}
\\author{
  \\IEEEauthorblockN{Nguyễn Đình Thanh\\textsuperscript{*}}
  \\IEEEauthorblockA{\\textit{FPT University} \\\\ \\texttt{a@fpt.edu.vn}}
  \\and
  \\IEEEauthorblockN{Lê Văn B}
  \\IEEEauthorblockA{\\textit{FPT University}}
}
\\begin{document}\\maketitle\\end{document}`;
    const ieeeCheck = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: ieeeTex }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true } as never,
        { userId: "u2", order: 2, displayName: "Lê Văn B", creditRoles: ["CONCEPTUALIZATION"], confirmed: true } as never,
      ],
    });
    expect(ieeeCheck.status).toBe("MATCHED");
    expect(ieeeCheck.extractedAuthors).toEqual(["Nguyễn Đình Thanh", "Lê Văn B"]);
    expect(ieeeCheck.unlistedManuscriptAuthors).toEqual([]);

    const acmTex = `\\documentclass[sigconf]{acmart}
\\author{Nguyễn Đình Thanh}
\\affiliation{\\institution{FPT University}}
\\email{a@fpt.edu.vn}
\\author{Lê Văn B}
\\affiliation{\\institution{FPT University}}
\\begin{document}
\\section*{Lời cảm ơn}
Nhóm tác giả xin cảm ơn TS. Phạm Bảo Ngọc đã góp ý phương pháp luận.
\\end{document}`;
    const inspected = inspectSnapshotLatexAttribution({ files: [{ path: "main.tex", text: acmTex }] });
    expect(inspected.authors).toEqual(["Nguyễn Đình Thanh", "Lê Văn B"]);
    expect(inspected.acknowledgementsText).toContain("TS. Phạm Bảo Ngọc");

    const manualArticleTex = `\\documentclass{article}
\\author{
  Nguyễn Đình Thanh\\thanks{Corresponding author: \\texttt{a@fpt.edu.vn}}\\\\ {\\small\\textit{FPT University}}
  \\and
  Lê Văn B\\\\ FPT University
}
\\begin{document}\\maketitle\\end{document}`;
    const manualCheck = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: manualArticleTex }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true } as never,
        { userId: "u2", order: 2, displayName: "Lê Văn B", creditRoles: ["CONCEPTUALIZATION"], confirmed: true } as never,
      ],
    });
    expect(manualCheck.status).toBe("MATCHED");
    expect(manualCheck.unlistedManuscriptAuthors).toEqual([]);
  });

  it("rejects given-name typos and same-surname+middle-name collisions while still accepting middle initials and reordered full names", () => {
    const typoTex = sampleTemplate.replace("\\author{}", "\\author{Nguyễn Đình Thanhs}");
    const typoCheck = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: typoTex }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true } as never,
      ],
    });
    expect(typoCheck.status).toBe("MISMATCH");
    expect(typoCheck.missingDeclaredAuthors).toEqual(["Nguyễn Đình Thanh"]);

    const differentPersonTex = sampleTemplate.replace("\\author{}", "\\author{Nguyễn Đình Nam}");
    const differentPersonCheck = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: differentPersonTex }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true } as never,
      ],
    });
    expect(differentPersonCheck.status).toBe("MISMATCH");

    const validVariationsTex = sampleTemplate.replace(
      "\\author{}",
      "\\author{Nguyễn D. Thanh \\and Thanh Dinh Nguyen \\and Phạm Bảo Ngọc}",
    );
    const validCheck = reconcileManuscriptSnapshotAuthors({
      manifest: { files: [{ path: "main.tex", text: validVariationsTex }] },
      proposedAuthors: [
        { userId: "u1", order: 1, displayName: "Nguyễn Đình Thanh", creditRoles: ["WRITING_ORIGINAL_DRAFT"], confirmed: true } as never,
        { userId: "u2", order: 2, displayName: "Nguyen Dinh Thanh (K18 HCM)", creditRoles: ["CONCEPTUALIZATION"], confirmed: true } as never,
        { userId: "u3", order: 3, displayName: "TS. Phạm Bảo Ngọc (Demo)", creditRoles: ["SUPERVISION"], confirmed: true } as never,
      ],
    });
    expect(validCheck.status).toBe("MATCHED");
  });
});
