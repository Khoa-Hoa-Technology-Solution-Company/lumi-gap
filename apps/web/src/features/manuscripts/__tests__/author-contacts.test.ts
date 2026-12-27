import { describe, expect, it } from "vitest";
import { extractAuthorsFromLatex, formatAuthorLatexSnippet, readLatexAuthorEntries } from "@trend/shared-types";
import { authorFieldIssue, chooseMember, normalizeAuthorOrcid, visibleAuthorContacts, type MemberContact } from "../author-contacts";
import { proposeAuthorLayout } from "../author-layout-proposal";

const people: MemberContact[] = [
  { userId: "a", name: "An Nguyen", email: "a_one@example.test", affiliation: "University A", corresponding: true, orcid: "0000-0002-1825-0097" },
  { userId: "b", name: "An Nguyen", email: "a_two@example.test", affiliation: "University B" },
  { userId: "c", name: "Thanh Văn Sang", email: "sang@example.test", affiliation: "Research & Development" },
];
describe("author contact visibility", () => {
  it("ignores typography and line spacing without removing digits from real names", () => {
    const source = String.raw`\author{
      {\fontsize {40pt} {48pt}\selectfont\bfseries Nguyễn Đình Thanh}\\[10pt]
      {\fontsize{12.5}{15}\selectfont Team 42}
      \and {\fontsize{10}{12}\selectfont Mai Tran}
    }`;
    expect(extractAuthorsFromLatex(source).allNames).toEqual(["Nguyễn Đình Thanh", "Team 42", "Mai Tran"]);
  });
  it("keeps names and ORCIDs separate from nested colors, hyperlinks, sizes and spacing", () => {
    const source = String.raw`\author{
      {\color[RGB]{5,10,20}\fontsize{40}{48}\selectfont\textcolor{blue}{\textbf{Nguyễn Đình Thanh}}}
      \orcidlink{0000-0002-1825-0097}\hspace*{1em}
      \and \href{https://example.org/12}{\textit{Team 42}}$^{2,*}$\\*[8pt]
      {\normalsize\textit{FPT University}}
    }`;
    expect(readLatexAuthorEntries(source)).toMatchObject([
      { name: "Nguyễn Đình Thanh", orcid: "0000-0002-1825-0097" },
      { name: "Team 42", affiliation: "FPT University" },
    ]);
  });
  it("keeps Vietnamese names on separate lines and ignores only the shared institution and contact", () => {
    const source = String.raw`\author{An Nguyễn\\[1em] Lê Minh Khoa\\ Nguyễn Trường Giang\\
      Trường Đại học FPT \\ \texttt{group@example.edu}}`;
    const entries = readLatexAuthorEntries(source);
    expect(entries.map(entry => entry.name)).toEqual(["An Nguyễn", "Lê Minh Khoa", "Nguyễn Trường Giang"]);
    expect(entries.every(entry => !entry.email)).toBe(true);
  });
  it("does not treat line breaks, semicolons or separators inside a footnote as new authors", () => {
    const source = String.raw`\author{\textit{Minh An}\thanks{Lab A \\ Lab B; X \and Y}
      \thanks{Corresponding author: \href{mailto:an@example.edu}{an@example.edu}}
      \\ Thanh Lê\thanks{\texttt{le@example.edu}}}`;
    const entries = readLatexAuthorEntries(source);
    expect(entries).toMatchObject([
      { name: "Minh An", email: "an@example.edu", corresponding: true },
      { name: "Thanh Lê", email: "le@example.edu" },
    ]);
    expect(entries[0]?.affiliation).toBeUndefined();
  });
  it("ignores literal examples and comments, including percent after a line break, when replacing the byline", () => {
    const example = String.raw`\begin{verbatim}\author{Example Name}\end{verbatim}
      \verb|\author{Other Name}|`;
    const source = String.raw`\documentclass{article}
      \author{Minh An\\% } \author{Hidden Name}
        {\small FPT University}}
      \begin{document}\maketitle
      ` + example + String.raw`\end{document}`;
    expect(extractAuthorsFromLatex(source).allNames).toEqual(["Minh An"]);
    const proposal = proposeAuthorLayout(source, { mode: "identified", title: "Example", authors: [{ name: "Mai Tran" }],
      acknowledgements: [], contacts: false, makeTitle: false, writeAuthors: true, language: "en" });
    expect(proposal.content).toContain(example);
    expect(proposal.content).not.toContain("FPT University");
    expect(extractAuthorsFromLatex(proposal.content).allNames).toEqual(["Mai Tran"]);
  });
  it("keeps the typeset name when styles touch and ignores the PDF bookmark and ORCID icon", () => {
    const source = String.raw`\author{\texorpdfstring{\bfseries\textit{Thanh Nguyễn}}{Thanh Nguyen}
      \href{https://orcid.org/0000-0002-1825-0097}{\includegraphics[width=1em]{orcid.pdf}}
      \\ {\normalsize\textit{Test Host}}}`;
    expect(readLatexAuthorEntries(source)).toMatchObject([
      { name: "Thanh Nguyễn", affiliation: "Test Host", orcid: "0000-0002-1825-0097" },
    ]);
  });
  it("reads contact lines for each author, including escaped underscores and mail links", () => {
    const source = String.raw`\author{Minh An\\\texttt{an\_it@example.edu}
      \\ Lê Minh Khoa\\ \href{mailto:khoa@example.edu}{Email}}`;
    expect(readLatexAuthorEntries(source)).toMatchObject([
      { name: "Minh An", email: "an_it@example.edu" },
      { name: "Lê Minh Khoa", email: "khoa@example.edu" },
    ]);
  });
  it("distinguishes accounts with identical names, prevents duplicates and clears details when switching to manual entry", () => {
    const rows = chooseMember([{ name: "", corresponding: true }, { name: "" }], 0, people[1]);
    expect(rows[0]).toMatchObject({ userId: "b", email: "a_two@example.test", affiliation: "University B", corresponding: true });
    expect(chooseMember(rows, 1, people[1])).toBe(rows);
    expect(chooseMember(rows, 0, undefined)[0]).toEqual({ name: "", corresponding: true });
  });
  it("validates email and ORCID including the checksum and supports pasted ORCID links", () => {
    expect(normalizeAuthorOrcid("https://orcid.org/0000-0002-1825-0097")).toBe("0000-0002-1825-0097");
    expect(authorFieldIssue({ name: "A", email: "not-an-address" })).toBe("email");
    expect(authorFieldIssue({ name: "A", orcid: "0000-0002-1825-0096" })).toBe("orcid");
    expect(authorFieldIssue(people[0]!)).toBeNull();
    expect(authorFieldIssue({ name: "A" })).toBeNull();
  });
  it("does not guess a corresponding author or change data when email visibility changes", () => {
    const none = visibleAuthorContacts(people.slice(1), "corresponding");
    expect(none.some(row => row.email)).toBe(false);
    expect(visibleAuthorContacts(people.map(a => ({ ...a, corresponding: true })), "corresponding").some(row => row.email)).toBe(false);
    expect(visibleAuthorContacts(people, "none")[0]).toMatchObject({ affiliation: "University A", orcid: people[0]!.orcid });
    expect(people[0]!.email).toBe("a_one@example.test");
  });
  it.each(["article", "acmart", "IEEEtran", "llncs"] as const)("keeps the right contacts in %s through preview, replacement and reopening", template => {
    const source = "\\documentclass{" + template + "}\n\\title{Example}\n" + formatAuthorLatexSnippet(people, true, template) + "\n\\begin{document}\n\\maketitle\n\\end{document}";
    const parsed = readLatexAuthorEntries(source);
    expect(parsed.map(a => a.email)).toEqual(people.map(a => a.email));
    expect(parsed.map(a => a.affiliation)).toEqual(people.map(a => a.affiliation));
    expect(parsed[0]).toMatchObject({ corresponding: true, orcid: people[0]!.orcid });
    for (const visibility of ["corresponding", "all", "none"] as const) {
      const authors = visibleAuthorContacts(parsed, visibility);
      const result = proposeAuthorLayout(source, { mode: "identified", title: "Example", authors, acknowledgements: [],
        contacts: true, makeTitle: false, writeAuthors: true, language: "en" });
      expect((result.content.match(/@example\.test/g) ?? []).length).toBe(visibility === "none" ? 0 : visibility === "corresponding" ? 1 : 3);
      expect(result.content).toContain("Research \\& Development");
      expect(extractAuthorsFromLatex(result.content).allNames).toEqual(people.map(a => a.name));
      expect(readLatexAuthorEntries(result.content).map(a => a.email)).toEqual(authors.map(a => a.email));
    }
  });
  it("uses the same policy on separate title pages and omits new contacts in anonymous copies", () => {
    const input = { title: "Research", authors: visibleAuthorContacts(people, "corresponding"), acknowledgements: [],
      contacts: true, makeTitle: false, writeAuthors: true, language: "en" as const };
    const source = "\\documentclass{article}\n\\author{An Nguyen}\n\\begin{document}\n\\end{document}";
    const page = proposeAuthorLayout(source, { ...input, mode: "separate" });
    expect(page.content.match(/@example\.test/g)).toHaveLength(1);
    expect(proposeAuthorLayout(source, { ...input, mode: "anonymous" }).content).not.toContain("@example.test");
  });
});
