import {
  activeLatex, applyManuscriptAttribution, authorLayoutFacts, detectLatexLayoutTraits, escapeManuscriptLatexText,
  extractAuthorsFromLatex, formatAuthorLatexSnippet, isAnonymousAuthorLabel,
  extractAcknowledgementsText, type AuthorSourceFile, type AttributionLatexAuthorEntry, type AuthorLayoutMode,
} from "@trend/shared-types";
import { evaluateDraftLatexSync, extractAcknowledgementExcerptForPerson } from "./attribution-latex-insert";

export interface LayoutDraft {
  mode: AuthorLayoutMode;
  title: string;
  authors: AttributionLatexAuthorEntry[];
  acknowledgements: { name: string; contributionSummary: string }[];
  writeAuthors: boolean;
  contacts: boolean;
  makeTitle: boolean;
  language: "vi" | "en";
}

export function inspectAuthorSource(source: string) {
  const facts = authorLayoutFacts(source);
  const traits = detectLatexLayoutTraits(source);
  const parsed = extractAuthorsFromLatex(source);
  const names = parsed.allNames.filter(name => !isAnonymousAuthorLabel(name));
  return { facts, traits, names };
}

export function checkAuthorOrder(source: string, names: string[]) {
  const parsed = extractAuthorsFromLatex(source);
  return evaluateDraftLatexSync({ available: true, authorMacroFound: parsed.foundAuthorMacro,
    doubleBlind: parsed.doubleBlindDetected, authors: parsed.allNames, acknowledgementsText: "" }, names, []);
}

export function titlePageLatex(title: string, authors: AttributionLatexAuthorEntry[], contacts = true) {
  if (!title.trim() || !authors.length || authors.some(author => !author.name.trim())) return "";
  return ["\\documentclass{article}", "\\title{" + escapeManuscriptLatexText(title.trim()) + "}",
    formatAuthorLatexSnippet(authors, contacts, "article"), "\\date{}",
    "\\begin{document}", "\\maketitle", "\\end{document}", ""].join("\n");
}

const titleCommand = /\\title\s*(?:\[[^\]]*\])?\s*\{/;
const documentStart = /\\begin\s*\{document\}/;

export function titleLayout(source: string) {
  const active = activeLatex(source);
  const facts = authorLayoutFacts(source);
  const custom = /\\begin\s*\{(?:titlepage|frontmatter)\}|\\(?:makecover|maketitlepage|printtitle|includepdf)\b|\\(?:re)?newcommand\s*\{?\\maketitle\b|\\def\s*\\maketitle\b/.test(active);
  return {
    supported: facts.supported && !custom && (!facts.isPdfImport || facts.template === "article"),
    addTitle: !titleCommand.test(active),
    addHeading: !facts.hasMaketitle,
    cover: facts.isPdfImport && !facts.hasMaketitle,
  };
}

// Place the heading in the root, even when metadata lives in a preamble input.
// If a template declares its authors inside the body, keep that order intact.
function renderTitle(content: string, documentSource: string, title: string) {
  const plan = titleLayout(documentSource);
  if (!plan.supported) return undefined;
  let active = activeLatex(content);
  const begin = documentStart.exec(active);
  if (!begin) return undefined;
  if (plan.addTitle) {
    if (!title.trim()) return undefined;
    const at = /\\author\s*\{/.exec(active.slice(0, begin.index))?.index ?? begin.index;
    const header = "\\title{" + escapeManuscriptLatexText(title.trim()) + "}\n";
    content = content.slice(0, at) + header + content.slice(at);
  }
  if (!plan.addHeading) return content;
  const full = activeLatex(documentSource);
  const { documentClass } = detectLatexLayoutTraits(documentSource);
  if (documentClass === "article" && !/\\date\s*\{/.test(full)) {
    const at = documentStart.exec(activeLatex(content))!.index;
    content = content.slice(0, at) + "\\date{}\n" + content.slice(at);
  }
  active = activeLatex(content);
  const start = documentStart.exec(active)!;
  let at = start.index + start[0].length;
  const body = active.slice(at);
  const combinedBody = full.split(documentStart)[1] ?? "";
  const metadata = /\\(?:author|title|institute|affiliation|email|authorrunning|titlerunning|keywords|ccsdesc)\s*(?:\[[^\]]*\])?\s*\{/;
  const acmAbstract = documentClass === "acmart" && /\\begin\s*\{abstract\}/.test(combinedBody);
  if (metadata.test(combinedBody) || acmAbstract) {
    // Insert only at an unambiguous content boundary after the front matter.
    const boundary = /\\(?:section\b|chapter\b|begin\s*\{abstract\})/.exec(
      documentClass === "acmart" ? body.replace(/\\begin\s*\{abstract\}/g, m => " ".repeat(m.length)) : body,
    );
    if (!boundary || metadata.test(body.slice(boundary.index)) ||
        (acmAbstract && !/\\end\s*\{abstract\}/.test(body.slice(0, boundary.index))) ||
        (metadata.test(combinedBody) && !metadata.test(body.slice(0, boundary.index)))) return undefined;
    at += boundary.index;
  }
  const heading = plan.cover ? "\n\\maketitle\n\\thispagestyle{empty}\n\\clearpage\n" : "\n\\maketitle\n";
  return content.slice(0, at) + heading + content.slice(at);
}

export function proposeAuthorLayout(source: string, draft: LayoutDraft, documentSource = source) {
  const noChange = (reason: "custom" | "complex" | "empty" | "same") => ({ content: source, reason });
  if (draft.mode === "separate") {
    const content = titlePageLatex(draft.title, draft.authors, draft.contacts);
    return content ? { content } : noChange("empty");
  }
  const { facts, traits } = inspectAuthorSource(documentSource);
  const active = activeLatex(source);
  const start = /\\begin\s*\{document\}/.exec(active);
  const authorCount = (active.match(/\\author\s*(?:\[[^\]]*\])?\s*\{/g) ?? []).length;
  if (!facts.supported || !/\\begin\s*\{document\}/.test(documentSource.replace(/(?<!\\)%[^\n]*/g, ""))) return noChange("custom");
  if (draft.mode === "anonymous" && traits.documentClass === "acmart") {
    const declaration = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{acmart\}/i.exec(active);
    if (!declaration || source.slice(declaration.index, declaration.index + declaration[0].length).includes("%")) return noChange("complex");
    const options = (declaration[1] ?? "").split(",").map(s => s.trim()).filter(s => s && !/^anonymous(?:\s*=|$)/i.test(s));
    const updated = "\\documentclass[" + [...options, "anonymous"].join(",") + "]{acmart}";
    const content = source.slice(0, declaration.index) + updated + source.slice(declaration.index + declaration[0].length);
    return content === source ? noChange("same") : { content };
  }
  const anonymous = draft.mode === "anonymous";
  const write = anonymous || (draft.writeAuthors && (draft.authors.length > 0 || !draft.acknowledgements.length));
  if (write && (authorCount > 1 && traits.documentClass !== "acmart" ||
      /\\(?:icmlauthor|addauthor)\s*\{|\\author\s*\[/.test(active) ||
      (facts.hasAuthorBlock && !authorCount) || (!start && !authorCount))) return noChange("complex");
  if (anonymous && (!authorCount || !facts.authorCount)) return noChange("same");
  if (write && !anonymous && !draft.authors.length) return noChange("empty");
  const authors = anonymous ? [{ name: "Anonymous Authors" }] : draft.authors;
  const result = applyManuscriptAttribution(source, {
    includeAuthors: write, authorNames: authors.map(a => a.name), authors,
    includeAuthorContactDetails: !anonymous && draft.contacts, includeAcknowledgements: !anonymous,
    appendAcknowledgements: true, acknowledgements: draft.acknowledgements, language: draft.language, documentClass: traits.documentClass,
  });
  let content = result.content;
  // Do not overwrite custom/malformed multi-block layouts or silently duplicate authors.
  if (write && (extractAuthorsFromLatex(content).allNames.length !== authors.length ||
      (content.match(/\\author\s*\{/g) ?? []).length > (source.match(/\\author\s*\{/g) ?? []).length && authorCount > 0 && traits.documentClass !== "acmart")) return noChange("complex");
  if (!anonymous && draft.makeTitle && start && draft.authors.length) {
    const rendered = renderTitle(content, documentSource, draft.title);
    if (rendered === undefined) return noChange("complex");
    content = rendered;
    if (traits.documentClass === "acmart") {
      content = content.replace(/\\documentclass\s*\[([^\]]*)\]\s*\{acmart\}/i, (match, options: string) => {
        if (!/(?:^|,)\s*anonymous\s*(?:=\s*true\s*)?(?:,|$)/i.test(options) || match.includes("%")) return match;
        const kept = options.split(",").filter(option => !/^\s*anonymous\s*(?:=\s*true\s*)?$/i.test(option)).join(",");
        return "\\documentclass" + (kept ? "[" + kept + "]" : "") + "{acmart}";
      });
    }
  }
  return content === source ? noChange("same") : { content };
}

export interface AuthorFileChange {
  path: string;
  before: string;
  content: string;
}

export function proposeAuthorFiles(
  project: { files: AuthorSourceFile[]; combined: string; ambiguous: boolean },
  draft: LayoutDraft,
) {
  const main = project.files[0]!;
  const changes: AuthorFileChange[] = [];
  if (draft.mode === "separate") {
    const page = proposeAuthorLayout(project.combined, draft);
    if ("reason" in page) return { reason: page.reason };
    return { changes: [{ path: "title-page.tex", before: "", content: page.content }] };
  }
  if (project.ambiguous) return { reason: "ambiguous" as const };
  const active = project.files.map(file => ({ file, text: activeLatex(file.text) }));
  const authorFiles = active.filter(({ text }) => /\\(?:author|icmlauthor|addauthor)\b/.test(text));
  const heading = /\\section\*?\s*\{\s*(?:acknowledge?ments?|(?:lời\s+)?cảm\s+ơn)\s*\}|\\begin\{(?:acks|acknowledge?ments?)\}/gi;
  const ackFiles = active.filter(({ text }) => text.match(heading)?.length);
  const anonymous = draft.mode === "anonymous";
  const acmAnonymous = anonymous && detectLatexLayoutTraits(project.combined).documentClass === "acmart";
  const write = draft.writeAuthors || anonymous;
  const existingThanks = extractAcknowledgementsText(project.combined);
  const missing = anonymous ? [] : draft.acknowledgements.filter(ack =>
    !extractAcknowledgementExcerptForPerson(existingThanks, ack.name));
  if (write && !acmAnonymous && (authorFiles.length > 1 ||
      /\\author\s*\{[^}]*\\(?:input|include)\b/.test(authorFiles[0]?.text ?? ""))) {
    return { reason: "ambiguous" as const };
  }
  if (missing.length && (ackFiles.length > 1 || (ackFiles[0]?.text.match(heading)?.length ?? 0) > 1 ||
      (!ackFiles.length && /\\acks\b/i.test(project.combined)))) return { reason: "ambiguous" as const };
  const authorTarget = acmAnonymous ? main : authorFiles[0]?.file ?? main;
  const ackTarget = ackFiles[0]?.file ?? main;
  for (const file of new Set([main, authorTarget, ackTarget])) {
    const writeAuthors = write && file === authorTarget;
    const acknowledgements = file === ackTarget ? missing : [];
    const makeTitle = !anonymous && draft.makeTitle && file === main;
    if (!writeAuthors && !acknowledgements.length && !makeTitle) continue;
    const result = proposeAuthorLayout(file.text, { ...draft, writeAuthors, acknowledgements, makeTitle }, project.combined);
    if ("reason" in result) {
      if (result.reason !== "same") return { reason: result.reason };
    } else {
      changes.push({ path: file.path, before: file.text, content: result.content });
    }
  }
  return { changes };
}
