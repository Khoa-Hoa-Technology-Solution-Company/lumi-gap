import type { ManuscriptManifest } from "./manuscript.js";
export type LatexHeading = { title: string; line: number; depth: number };
/** A navigation aid, not a TeX evaluator. Ignore comments and verbatim environments. */
export function latexOutline(source: string): LatexHeading[] {
  const headings: LatexHeading[] = [];
  let literal = false;
  for (const [index, raw] of source.split("\n").entries()) {
    const line = raw.replace(/(^|[^\\])(?:\\\\)*%.*/, "$1");
    if (/\\begin\{(?:verbatim\*?|lstlisting|minted)\}/.test(line)) literal = true;
    if (!literal) {
      const match = line.match(/^\s*\\(chapter|section|subsection|subsubsection|paragraph)\*?(?:\[[^\]]*\])?\s*\{/);
      if (match) {
        let nesting = 1, end = match[0].length;
        for (; end < line.length && nesting; end++) {
          if (line[end] === "\\") { end++; continue; }
          if (line[end] === "{") nesting++;
          if (line[end] === "}") nesting--;
        }
        if (!nesting) headings.push({ title: line.slice(match[0].length, end - 1).replace(/\\[A-Za-z]+\*?\s*\{/g, "").replace(/[{}]/g, "").trim(), line: index + 1, depth: ["chapter", "section", "subsection", "subsubsection", "paragraph"].indexOf(match[1]!) });
      }
    }
    if (/\\end\{(?:verbatim\*?|lstlisting|minted)\}/.test(line)) literal = false;
    if (headings.length >= 200) break;
  }
  return headings;
}

export function manuscriptReviewSections(manifest: ManuscriptManifest) {
  return manifest.files.filter(file => file.kind === "TEXT" && file.path.endsWith(".tex") && typeof file.text === "string").flatMap(file => {
    const outline = latexOutline(file.text!), lines = file.text!.split("\n").length;
    return outline.map((heading, index) => ({ filePath: file.path, title: heading.title, fromLine: heading.line, toLine: (outline.slice(index + 1).find(next => next.depth <= heading.depth)?.line ?? lines + 1) - 1 }));
  }).slice(0, 200);
}
