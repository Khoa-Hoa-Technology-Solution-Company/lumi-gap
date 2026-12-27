import { describe, expect, it } from "vitest";
import { authorLayoutEdits } from "../author-layout-edits";
import { resolveAuthorSources } from "@trend/shared-types";
import { checkAuthorOrder, inspectAuthorSource, proposeAuthorFiles, proposeAuthorLayout, type LayoutDraft } from "../author-layout-proposal";

const source = "\\documentclass{article}\n\\title{Example}\n\\author{An Nguyen}\n\\begin{document}\nUnchanged body.\n\\end{document}";
const draft: LayoutDraft = {
  title: "A & B", mode: "identified", language: "en", contacts: true, makeTitle: true, writeAuthors: true,
  authors: [{ name: "An Nguyen" }, { name: "Binh Tran", email: "b_1@example.test" }],
  acknowledgements: [{ name: "Dr. Lan", contributionSummary: "review" }],
};

describe("author formatting assistant", () => {
  const main = { path: "paper.tex", text: source.replace("\\author{An Nguyen}", "% \\input{old}\n\\input{meta/names}")
    .replace("Unchanged body.", "\\maketitle\n\\include{sections/thanks}") };
  const names = { path: "meta/names.tex", text: "\\author{An Nguyen}" };
  const thanks = { path: "sections/thanks.tex", text: "\\section*{Acknowledgements}\nFunding from the library." };

  it("updates only reachable bylines and acknowledgments and leaves funding and include directives intact", () => {
    const project = resolveAuthorSources(main, [names, thanks, { path: "old.tex", text: "\\author{Unrelated}" }]);
    expect(project.ambiguous).toBe(false);
    const { changes } = proposeAuthorFiles(project, draft);
    expect(changes?.map(change => change.path)).toEqual([names.path, thanks.path]);
    expect(changes?.[0]?.content).toContain("Binh Tran");
    expect(changes?.[1]?.content).toContain("Funding from the library.");
    expect(changes?.[1]?.content).toContain("We thank Dr. Lan for review.");
    const edited = changes!.map(change => ({ path: change.path, text: change.content }));
    expect(proposeAuthorFiles(resolveAuthorSources(main, edited), draft)).toEqual({ changes: [] });
  });

  it("inherits the main class and resolves nested includes relative to their parent", () => {
    const acm = { ...main, text: main.text.replace("article", "acmart") };
    const project = resolveAuthorSources(acm, [{ ...names, text: "\\input{byline.tex}" },
      { ...names, path: "meta/byline.tex" }, { ...thanks, text: "\\begin{acks}\nThanks to the lab.\n\\end{acks}" }]);
    const { changes } = proposeAuthorFiles(project, draft);
    expect(changes?.[0]).toMatchObject({ path: "meta/byline.tex", content: expect.stringContaining("\\author{Binh Tran}") });
    expect(changes?.[1]?.content).toContain("review.\n\n\\end{acks}");
    const hidden = proposeAuthorFiles(project, { ...draft, mode: "anonymous" });
    expect(hidden.changes?.map(change => change.path)).toEqual(["paper.tex"]);
    expect(hidden.changes?.[0]?.content).toContain("[anonymous]{acmart}");
  });

  it("uses the main file for new declarations and avoids new identifying text in anonymous mode", () => {
    const blank = { ...main, text: main.text.replace("\\input{meta/names}", "").replace("\\include{sections/thanks}", "") };
    const { changes } = proposeAuthorFiles(resolveAuthorSources(blank, [names, thanks]), draft);
    expect(changes?.map(change => change.path)).toEqual(["paper.tex"]);
    expect(changes?.[0]?.content).toContain("We thank Dr. Lan");
    const hidden = proposeAuthorFiles(resolveAuthorSources(main, [names, thanks]), { ...draft, mode: "anonymous" });
    expect(hidden.changes).toEqual([{ path: names.path, before: names.text, content: "\\author{Anonymous Authors}" }]);
  });

  it.each(["\\input{missing}", "\\input{\\myfile}", "\\input{paper}", "\\author{Another block}"])(
    "requires manual review for %s", extra => {
      const project = resolveAuthorSources({ ...main, text: main.text + "\n" + extra }, [names, thanks]);
      expect(proposeAuthorFiles(project, draft)).toEqual({ reason: "ambiguous" });
    });
  it("previews a standard article, respects order and preserves the original body", () => {
    const result = proposeAuthorLayout(source, draft);
    expect(result.content).toContain("\\maketitle");
    expect(result.content).toContain("We thank Dr. Lan for review.");
    expect(result.content).toContain("b\\_1@example.test");
    expect(checkAuthorOrder(result.content, ["An Nguyen", "Binh Tran"]).authorsInSync).toBe(true);
    expect(checkAuthorOrder(result.content, ["Binh Tran", "An Nguyen"]).orderMatches).toBe(false);
    const changes = authorLayoutEdits(source, result.content);
    const body = source.indexOf("Unchanged");
    expect(changes.some(change => change.from <= body && change.to > body)).toBe(false);
    expect([...changes].reverse().reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), source)).toBe(result.content);
    expect(proposeAuthorLayout(result.content, draft).content).toBe(result.content);
  });

  it("adds one cover before imported pages and keeps the reconstructed source intact", () => {
    const root = { path: "main.tex", text: [
      "\\documentclass{article}", "% \\title{Comment}", "\\author{An Nguyen}",
      "\\begin{document}", "\\input{pages/page-1.tex}", "\\end{document}",
    ].join("\n") };
    const page = { path: "pages/page-1.tex", text: "\\LGpage{420}{595}{34}{41}{35}{48}\nOriginal" };
    const project = resolveAuthorSources(root, [page]);
    const change = proposeAuthorFiles(project, draft).changes!;
    expect(change.map(file => file.path)).toEqual(["main.tex"]);
    const text = change[0]!.content;
    expect(text).toContain("\\title{A \\& B}\n\\author{");
    expect(text).toContain("\\date{}");
    expect(text).toContain("\\maketitle\n\\thispagestyle{empty}\n\\clearpage");
    expect(text.indexOf("\\clearpage")).toBeLessThan(text.indexOf("\\input{pages/page-1.tex}"));
    expect(proposeAuthorFiles(resolveAuthorSources({ ...root, text }, [page]), draft).changes).toEqual([]);
    const hidden = proposeAuthorFiles(project, { ...draft, mode: "anonymous" }).changes![0]!.content;
    expect(hidden).not.toContain("\\maketitle");
    expect(hidden).not.toContain("Binh Tran");
  });

  it("keeps the author declaration in its preamble input and emits the title once in the main file", () => {
    const root = { ...main, text: main.text.replace("\\maketitle", "% \\maketitle") };
    const changes = proposeAuthorFiles(resolveAuthorSources(root, [names, thanks]), draft).changes!;
    expect(changes[0]!.content).toContain("\\begin{document}\n\\maketitle");
    expect(changes[0]!.content).not.toContain("\\author{");
    expect(changes[1]!.content).toContain("Binh Tran");
    expect(changes[1]!.content).not.toContain("\\maketitle");
  });

  it("respects front matter and switches an anonymous ACM class back to identified", () => {
    const acm = source.replace("{article}", "[review,anonymous]{acmart}")
      .replace("Unchanged body.", "\\begin{abstract}Text\\end{abstract}\n\\keywords{Data}\n\\section{Introduction}");
    const updated = proposeAuthorLayout(acm, draft).content;
    expect(updated).toContain("\\documentclass[review]{acmart}");
    expect(updated.indexOf("\\maketitle")).toBeGreaterThan(updated.indexOf("\\keywords"));
    expect(updated.indexOf("\\maketitle")).toBeLessThan(updated.indexOf("\\section"));
  });

  it("does not overwrite custom covers or unknown templates", () => {
    const cover = source.replace("Unchanged body.", "\\begin{titlepage}Custom\\end{titlepage}");
    expect(proposeAuthorLayout(cover, draft)).toEqual({ content: cover, reason: "complex" });
    const custom = source.replace("article", "custom-venue");
    expect(proposeAuthorLayout(custom, draft)).toEqual({ content: custom, reason: "custom" });
    const complex = source.replace("\\author", "\\author[Short]");
    expect(proposeAuthorLayout(complex, draft)).toEqual({ content: complex, reason: "complex" });
  });

  it("preserves ACM names and options in anonymous mode without adding a named acknowledgment", () => {
    const acm = source.replace("{article}", "[review,anonymous=false]{acmart}");
    const result = proposeAuthorLayout(acm, { ...draft, mode: "anonymous" });
    expect(result.content).toContain("\\documentclass[review,anonymous]{acmart}");
    expect(result.content).toContain("\\author{An Nguyen}");
    expect(result.content).not.toContain("Dr. Lan");
    expect(inspectAuthorSource(result.content).facts.anonymous).toBe(true);
  });

  it("adds a new acknowledgment without dropping an earlier managed contribution", () => {
    const first = proposeAuthorLayout(source, draft).content;
    const updated = proposeAuthorLayout(first, { ...draft, writeAuthors: false, acknowledgements: [{name: "Mai Tran", contributionSummary: "editing"}] }).content;
    expect(updated).toContain("We thank Dr. Lan for review.");
    expect(updated).toContain("We thank Mai Tran for editing.");
    expect(updated.indexOf("Mai Tran")).toBeLessThan(updated.indexOf("% lumigap-acknowledgments:end"));
    expect(updated.match(/\\section\*\{Acknowledgments\}/g)).toHaveLength(1);
  });

  it("supports a new block for each declared ACM author", () => {
    const result = proposeAuthorLayout(source.replace("article", "acmart"), draft);
    expect(result.content).toContain("\\author{Binh Tran}");
    expect(result.content).toContain("\\begin{acks}");
  });

  it("previews an anonymous article independently from the real author list", () => {
    const result = proposeAuthorLayout(source, { ...draft, mode: "anonymous" });
    expect(result.content).toContain("\\author{Anonymous Authors}");
    expect(result.content).not.toContain("An Nguyen");
    expect(draft.authors[0]?.name).toBe("An Nguyen");
  });

  it("creates a standalone title page and escapes user text", () => {
    const result = proposeAuthorLayout(source, { ...draft, mode: "separate" });
    expect(result.content).toContain("\\title{A \\& B}");
    expect(result.content).toContain("\\maketitle");
    expect(result.content).not.toContain("Unchanged body");
  });

  it("formats IEEE names and ignores commented examples", () => {
    const ieee = "% \\author{Example}\n" + source.replace("{article}", "[conference]{IEEEtran}");
    expect(inspectAuthorSource(ieee).names).toEqual(["An Nguyen"]);
    const result = proposeAuthorLayout(ieee, draft);
    expect(result.content).toContain("\\IEEEauthorblockN{Binh Tran}");
    expect(result.content).toContain("% \\author{Example}");
  });

  it.each([["", "A"], ["A\nB", "X\nA\nB"], ["A\nB", "B"], ["A\nB\n", "A\n"], ["A\n", "A\nB\n"], ["% A\nB", "% A\n\nB\nC"]])("applies exact line edits to %j", (before, after) => {
    const actual = authorLayoutEdits(before, after).reverse().reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), before);
    expect(actual).toBe(after);
  });
});
