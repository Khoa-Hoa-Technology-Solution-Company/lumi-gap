import { acknowledgementNameMatcher } from "./manuscript-author-names.js";

export function isAnonymousAuthorLabel(name: string) {
  return /^(?:anonymous(?: author(?:s|\(s\))?)?|redacted|withheld(?: for (?:anonymous|blind|double[- ]blind) review)?|blind review)$/i.test(name.trim());
}

export interface AttributionLatexAuthorEntry {
  name: string;
  email?: string;
  affiliation?: string;
  orcid?: string;
  corresponding?: boolean;
}

const ACK_START_MARKER = "% lumigap-acknowledgments:start";
const ACK_END_MARKER = "% lumigap-acknowledgments:end";

function extractBalancedBraceArg(source: string, openBraceIndex: number): { content: string; endIndex: number } | null {
  if (source[openBraceIndex] !== "{") return null;
  let depth = 0;
  for (let i = openBraceIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "\\" && i + 1 < source.length) {
      i += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return { content: source.slice(openBraceIndex + 1, i), endIndex: i };
      }
    }
  }
  return null;
}

export function escapeManuscriptLatexText(value: string): string {
  return value.replace(/[\\#$%&_{}~^]/g, ch => {
    if (ch === "\\") return "\\textbackslash{}";
    if (ch === "~") return "\\textasciitilde{}";
    if (ch === "^") return "\\textasciicircum{}";
    return "\\" + ch;
  });
}

// Ignore examples and comments without shifting source edits. Consume escaped
// percent signs and pairs of backslashes first: \% is text, \\% starts a comment.
export function activeLatex(source: string) {
  return source.replace(
    /\\[\\%]|%[^\r\n]*|\\begin\{(verbatim\*?|lstlisting|minted|comment)\}[\s\S]*?\\end\{\1\}|\\verb\*?([^a-zA-Z\s])[^\r\n]*?\2/g,
    token => token.length === 2 && token.startsWith("\\") ? token : token.replace(/[^\r\n]/g, " "),
  );
}

export interface AuthorSourceFile {
  path: string;
  text: string;
}

export interface AuthorSourcePatch {
  path: string;
  edits: Array<{ from: number; to: number; insert: string }>;
}

export function hasLatexInputs(source: string) {
  return /\\(?:input|include|subfile|import|subimport|includeonly)\b/.test(activeLatex(source));
}

// Follow only static references from the root. Never edit an unrelated .tex file
// just because its name resembles "authors" or "acknowledgments".
export function resolveAuthorSources(main: AuthorSourceFile, files: AuthorSourceFile[]) {
  const available = new Map(files.map(file => [file.path, file]));
  const reachable = new Map<string, AuthorSourceFile>();
  let ambiguous = false;
  function normalize(path: string) {
    const parts: string[] = [];
    for (const part of path.split("/")) {
      if (part === "." || part === "") continue;
      if (part === "..") {
        if (!parts.pop()) return "";
      } else parts.push(part);
    }
    return parts.join("/");
  }
  function visit(file: AuthorSourceFile): string {
    if (reachable.has(file.path)) {
      ambiguous = true;
      return "";
    }
    reachable.set(file.path, file);
    const active = activeLatex(file.text);
    const input = /\\(?:input|include)\b\s*\{([^{}\\%#]+)\}/g;
    if (hasLatexInputs(active.replace(input, ""))) ambiguous = true;
    const folder = file.path.slice(0, file.path.lastIndexOf("/") + 1);
    const parts: string[] = [];
    let offset = 0;
    for (const match of active.matchAll(input)) {
      const name = match[1]!.trim();
      const target = /\.tex$/i.test(name) ? name : name + ".tex";
      const root = available.get(normalize(target));
      const relative = available.get(normalize(folder + target));
      const child = root ?? relative;
      if (!child || (root && relative && root !== relative)) {
        ambiguous = true;
        continue;
      }
      parts.push(file.text.slice(offset, match.index), "\n", visit(child), "\n");
      offset = match.index! + match[0].length;
    }
    return parts.join("") + file.text.slice(offset);
  }
  const combined = visit(main);
  return { combined, files: [...reachable.values()], ambiguous };
}

function cleanNameText(raw: string, prose = false): string {
  let text = raw;
  // Discard non-name arguments before stripping the remaining formatting commands.
  const dropWithArg = [
    "texorpdfstring",
    "includegraphics",
    "fontsize",
    "fontfamily",
    "fontseries",
    "fontshape",
    "fontencoding",
    "hspace",
    "vspace",
    "raisebox",
    "color",
    "textcolor",
    "colorbox",
    "href",
    "url",
    "orcidlink",
    ...(prose ? ["label", "ref", "cite", "citep", "citet", "nocite", "pageref", "path", "nolinkurl"] : ["thanks", "footnote"]),
    "affil",
    "affiliation",
    "email",
    "inst",
    "orcidID",
    "orcid",
    "IEEEauthorblockA",
    "IEEEauthorrefmark",
    "corref",
    "fnref",
    "address",
    "textsuperscript",
  ];
  for (const cmd of dropWithArg) {
    const regex = new RegExp(`\\\\${cmd}\\*?\\s*(?:\\[[^\\]]*\\])?\\s*\\{`, "g");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const extracted = extractBalancedBraceArg(text, openIdx);
      if (!extracted) break;
      let end = extracted.endIndex + 1;
      if (cmd === "fontsize" || cmd === "texorpdfstring") {
        while (end < text.length && /\s/.test(text[end]!)) end++;
        const second = extractBalancedBraceArg(text, end);
        if (!second) continue;
        end = second.endIndex + 1;
      }
      // Keep the typeset branch, not the PDF bookmark alternative.
      const replacement = cmd === "texorpdfstring" ? " " + extracted.content + " " : " ";
      text = text.slice(0, match.index) + replacement + text.slice(end);
      regex.lastIndex = match.index;
    }
  }
  // Strip commands before braces so adjacent styles cannot consume the first
  // word of a name, e.g. \bfseries\textit{Thanh Nguyen}.
  text = text.replace(/\$\s*(?:\{\})?\s*\^\s*(?:\{[^}]*\}|[\d*])\s*\$/g, " ");
  text = text.replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, " ");
  text = text.replace(/\\_/g, "_").replace(/[{}~^]/g, " ");
  if (prose) {
    text = text.replace(/(?:https?:\/\/|www\.)[^\s{}]+|[\w.+%'-]+@[\w.-]+\.[a-z]{2,}/gi, "…");
    text = text.replace(/\\\\|\n\s*\n/g, " … ");
  } else text = text.replace(/\S+@\S+\.\S+/g, " ");
  return text.replace(/[_\s]+/g, " ").trim();
}

// Separators inside \thanks{...} (email; ORCID) belong to the same author.
function splitAuthorEntries(block: string, separator: "author" | "line" = "author") {
  const parts: string[] = [];
  let start = 0, depth = 0;
  for (const match of block.matchAll(/\\\\\*?(?:\s*\[[^\]]*\])?|\\and\b|\\.|[{};]/g)) {
    if (match[0] === "{") depth++;
    else if (match[0] === "}") depth = Math.max(0, depth - 1);
    else if (!depth && (separator === "line" ? match[0].startsWith("\\\\") : match[0] === ";" || match[0] === "\\and")) {
      parts.push(block.slice(start, match.index));
      start = match.index! + match[0].length;
    }
  }
  parts.push(block.slice(start));
  return parts;
}

function isAuthorDetail(line: string, name: string) {
  if (!name) return true;
  if (/\\(?:thanks|orcidlink|orcidID|inst)\s*\{/.test(line)) return false;
  return /^\s*\{?\s*\\(?:small|footnotesize|scriptsize|tiny|affil|affiliation|address|normalsize\s*\\textit)\b/.test(line)
    || /@|^e-?mail\b|^orcid\s*:|\b(?:university|institute|department|college|school|faculty|laboratory|independent)\b/i.test(name)
    || /đại\s+học|học\s+viện|viện\s+nghiên\s+cứu|^(?:khoa|trường)\s+(?:công nghệ|khoa học|kỹ thuật|kinh tế)/i.test(name);
}

// A line break can separate authors or introduce contact details.
function authorRows(block: string) {
  return splitAuthorEntries(block).flatMap(entry => {
    const rows: { name: string; byline: string; details: string }[] = [];
    for (const line of splitAuthorEntries(entry, "line")) {
      if (!line.trim()) continue;
      const name = cleanNameText(line);
      const previous = rows[rows.length - 1];
      if (previous && isAuthorDetail(line, name)) {
        previous.details += "\n" + line;
      } else if (name) {
        rows.push({ name, byline: line, details: "" });
      }
    }
    // A final line of contact details below several names can be shared.
    // Retain per-person details when every author has their own contact line.
    if (rows.length > 1 && !rows.every(row => row.details.includes("@"))) {
      for (const row of rows) row.details = "";
    }
    return rows;
  });
}

export function extractAuthorsFromLatex(combinedLatex: string): {
  extractedNames: string[];
  allNames: string[];
  doubleBlindDetected: boolean;
  foundAuthorMacro: boolean;
} {
  const cleaned = activeLatex(combinedLatex);
  const doubleBlindPattern =
    /\\(?:anonymous|icmlanonymous|blindcopy)\b|\\documentclass\s*\[(?:[^,\]]*,)*\s*anonymous(?:\s*=\s*true)?\s*(?=,|\])/i;
  const doubleBlindDetected = doubleBlindPattern.test(cleaned);

  const rawBlocks: string[] = [];
  const hasIeeeBlocks = /\\IEEEauthorblockN\s*\{/.test(cleaned);
  const macroPatterns = hasIeeeBlocks
    ? [/\\IEEEauthorblockN\s*\{/g]
    : [
        /\\author\s*(?:\[[^\]]*\])?\s*\{/g,
        /\\icmlauthor\s*\{/g,
        /\\addauthor\s*\{/g,
      ];

  for (const pattern of macroPatterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(cleaned)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const extracted = extractBalancedBraceArg(cleaned, openIdx);
      if (extracted) {
        rawBlocks.push(extracted.content);
        pattern.lastIndex = extracted.endIndex + 1;
      }
    }
  }

  if (rawBlocks.length === 0) {
    return { extractedNames: [], allNames: [], doubleBlindDetected, foundAuthorMacro: false };
  }

  const names: string[] = [];
  for (const block of rawBlocks) {
    const parts = authorRows(block)
      .flatMap(({ name: stripped }) => {
        // Split comma-separated names when there are multiple capitalized name tokens
        if (stripped.includes(",")) {
          const commaParts = stripped.split(",").map(p => p.trim()).filter(Boolean);
          if (commaParts.every(p => p.split(/\s+/).length >= 2)) {
            return commaParts;
          }
        }
        return [stripped];
      });

    for (const candidate of parts) {
      const trimmed = candidate.replace(/^and\s+/i, "").trim();
      if (trimmed.length >= 2 && /\p{L}/u.test(trimmed)) {
        names.push(trimmed);
      }
    }
  }

  const uniqueNames = [...new Set(names)];
  const anonymousOnly =
    uniqueNames.length > 0 &&
    uniqueNames.every(isAnonymousAuthorLabel);

  return {
    extractedNames: uniqueNames,
    allNames: names,
    doubleBlindDetected: doubleBlindDetected || anonymousOnly,
    foundAuthorMacro: true,
  };
}

export function extractAcknowledgementsText(combinedLatex: string): string {
  const cleaned = activeLatex(combinedLatex);
  const parts: string[] = [];
  const sectionPattern =
    /\\section\*?\s*\{\s*(?:Acknowledge?ments?|L[ơờ]i\s+c[aả]m\s+[ơơ]n|C[aả]m\s+[ơơ]n)\s*\}|\\begin\{(?:acknowledge?ments?|acks)\}|\\acks\b/gi;
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(cleaned)) !== null) {
    const start = match.index + match[0].length;
    const rest = cleaned.slice(start);
    const end = rest.search(/\\section\b|\\chapter\b|\\bibliography\b|\\bibliographystyle\b|\\printbibliography\b|\\end\{(?:acknowledge?ments?|acks|thebibliography)\}|\\begin\{thebibliography\}|\\end\{document\}|\\appendix\b/);
    parts.push(rest.slice(0, end >= 0 ? end : 4000));
  }
  return parts.map(part => part.trim().replace(/\s+/g, " ")).filter(Boolean).join("\n\n").slice(0, 4000);
}

/** One check for the draft, server validation and automatic insertion. */
export function extractAcknowledgementExcerptForPerson(text: string, name: string): string {
  if (!text.trim() || !name.trim()) return "";
  const matches = acknowledgementNameMatcher(name);
  const visible = cleanNameText(activeLatex(text), true);
  const sentences = visible.split(/(?<!(?<!\p{L})(?:Dr|Prof|TS|PGS|ThS|GS|Mr|Ms|Mrs|\p{L})\.)(?<=[.!?])\s+/iu);
  for (const sentence of sentences) {
    // Keep initials within the phrase even when followed by a period.
    if (matches(sentence.replace(/(?<!\p{L})(\p{L})\.(?=\s)/gu, "$1"))) {
      return sentence.replace(/\(\s*…\s*\)/g, "").replace(/\s+([.,!?])/g, "$1").trim().slice(0, 300);
    }
  }
  return "";
}

/** Read only contact fields belonging to a recognizable, ordered byline. Never associate an email by display name. */
export function readLatexAuthorEntries(source: string): AttributionLatexAuthorEntry[] {
  const text = activeLatex(source);
  const names = extractAuthorsFromLatex(text).allNames.filter(name => !isAnonymousAuthorLabel(name));
  const fallback = names.map(name => ({ name }));
  if (!names.length) return fallback;
  const blocks = [...text.matchAll(/\\author\s*(?:\[[^\]]*\])?\s*\{/g)];
  if (!blocks.length) return fallback;
  const template = detectLatexLayoutTraits(source).documentClass;
  const field = (input: string, command: string) => {
    const match = new RegExp("\\\\" + command + "\\s*\\{").exec(input);
    return match ? extractBalancedBraceArg(input, match.index + match[0].length - 1)?.content.trim() : undefined;
  };
  const unescape = (s?: string) => s?.replace(/\\([#$%&_{}])/g, "$1").replace(/\\textasciitilde\{\}/g, "~").replace(/\\textasciicircum\{\}/g, "^").trim() || undefined;
  const chunks = blocks.flatMap(block => {
    const author = extractBalancedBraceArg(text, block.index! + block[0].length - 1);
    if (!author) return [];
    if (template === "IEEEtran") {
      return splitAuthorEntries(author.content).map(byline => ({ byline, details: "" }));
    }
    if (template !== "acmart") return authorRows(author.content);
    let end = author.endIndex + 1;
    for (;;) {
      const next = /^\s*\\(?:orcid|email|affiliation|authornote(?=\{Corresponding author\}))\s*\{/.exec(text.slice(end));
      if (!next) break;
      const part = extractBalancedBraceArg(text, end + next[0].length - 1);
      if (!part) break;
      end = part.endIndex + 1;
    }
    return [{ byline: author.content, details: text.slice(author.endIndex + 1, end) }];
  });
  if (chunks.length !== names.length) return fallback;
  const institutions = template === "llncs" ? splitAuthorEntries(field(text, "institute") ?? "") : [];
  return chunks.map(({ byline, details }, index) => {
    const chunk = byline + details;
    const inst = field(chunk, "inst");
    const institute = institutions[inst ? Number(inst) - 1 : institutions.length === 1 ? 0 : index];
    const contact = template === "IEEEtran" ? field(chunk, "IEEEauthorblockA") ?? "" : institute ?? chunk;
    const addresses = [...new Set(unescape(contact)?.match(/[\w.+'-]+@[\w.-]+\.[a-z]{2,}/gi))];
    const explicit = unescape(field(contact, "email") ?? field(contact, "texttt"));
    const email = addresses.length > 1 ? undefined : explicit?.includes("@") ? explicit : addresses[0];
    const orcid = field(chunk, "orcid") ?? field(chunk, "orcidID") ?? field(chunk, "orcidlink")
      ?? /(?:ORCID:|orcid\.org\/)\s*(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i.exec(contact)?.[1];
    const affiliation = unescape(field(chunk, "institution") ?? field(template === "IEEEtran" ? contact : details, "textit")
      ?? institute?.split(/\\\\|\\email\b/)[0]);
    return {
      name: names[index]!, affiliation, orcid,
      email: email?.includes("@") && !(institutions.length === 1 && names.length > 1) ? email : undefined,
      corresponding: /Corresponding author/i.test(chunk),
    };
  });
}

function normalizeAuthorEntries(
  input: string[] | AttributionLatexAuthorEntry[],
): AttributionLatexAuthorEntry[] {
  return input
    .map(item =>
      typeof item === "string"
        ? { name: item.trim() }
        : {
            name: item.name.trim(),
            email: item.email?.trim() || undefined,
            affiliation: item.affiliation?.trim() || undefined,
            orcid: item.orcid?.trim() || undefined,
            corresponding: Boolean(item.corresponding),
          },
    )
    .filter(entry => entry.name.length > 0);
}

export type LatexDocumentClass = "article" | "IEEEtran" | "acmart" | "llncs";

export interface LatexLayoutTraits {
  documentClass: LatexDocumentClass;
  hasMaketitle: boolean;
  isPdfImport: boolean;
  isVietnamese: boolean;
}

const VIETNAMESE_DIACRITIC_RE =
  /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

export function detectLatexLayoutTraits(source: string): LatexLayoutTraits {
  const withoutComments = activeLatex(source);
  const classMatch = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/.exec(withoutComments);
  const rawClass = (classMatch?.[1] ?? "").trim();
  const documentClass: LatexDocumentClass = /^IEEEtran$/i.test(rawClass)
    ? "IEEEtran"
    : /^acmart$/i.test(rawClass)
      ? "acmart"
      : /^llncs$/i.test(rawClass)
        ? "llncs"
        : "article";
  const hasMaketitle = /\\maketitle\b/.test(withoutComments);
  const isPdfImport =
    /\\LGpage\b|\\LGblock\b|Layout-aware editable reconstruction|Reconstructed layout\./i.test(source);
  const body = withoutComments.split(/\\begin\{document\}/).at(-1) ?? "";
  const isVietnamese = /\\section\*?\s*\{\s*(?:Lời )?cảm ơn/i.test(body) ||
    (!/\\section\*?\s*\{\s*acknowledge?ments?/i.test(body) &&
      VIETNAMESE_DIACRITIC_RE.test(body.replace(/\\author\s*\{[^\n]*/g, "")));
  return { documentClass, hasMaketitle, isPdfImport, isVietnamese };
}

export function authorLayoutFacts(source: string) {
  const active = activeLatex(source);
  const layout = detectLatexLayoutTraits(source);
  const parsed = extractAuthorsFromLatex(source);
  const declaration = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([\w.-]+)\}/.exec(active);
  const template = declaration?.[2]?.slice(0, 64) ?? "";
  return {
    template, supported: /^(article|acmart|IEEEtran|llncs)$/i.test(template),
    hasMaketitle: layout.hasMaketitle, isPdfImport: layout.isPdfImport,
    hasAcknowledgements: !!extractAcknowledgementsText(source),
    authorCount: parsed.allNames.filter(name => !isAnonymousAuthorLabel(name)).length,
    hasAuthorBlock: parsed.foundAuthorMacro, anonymous: parsed.doubleBlindDetected,
    usesContactDetails: /\\(?:thanks|affiliation|email|institute|inst|orcid|IEEEauthorblockA|address)\b/.test(active),
  };
}

function formatAuthorEntryBody(
  entries: AttributionLatexAuthorEntry[],
  includeContactDetails: boolean,
  documentClass: LatexDocumentClass = "article",
): string {
  if (documentClass === "IEEEtran") {
    return entries
      .map(entry => {
        const name = escapeManuscriptLatexText(entry.name);
        const nameWithMark = includeContactDetails && entry.corresponding ? `${name}\\textsuperscript{*}` : name;
        if (!includeContactDetails) {
          return `  \\IEEEauthorblockN{${name}}`;
        }
        const affParts: string[] = [];
        if (entry.corresponding) affParts.push("* Corresponding author");
        if (entry.affiliation) affParts.push(`\\textit{${escapeManuscriptLatexText(entry.affiliation)}}`);
        if (entry.email) affParts.push(`\\texttt{${escapeManuscriptLatexText(entry.email)}}`);
        if (entry.orcid) affParts.push(`ORCID: ${escapeManuscriptLatexText(entry.orcid)}`);
        return affParts.length > 0
          ? `  \\IEEEauthorblockN{${nameWithMark}}\n  \\IEEEauthorblockA{${affParts.join(" \\\\ ")}}`
          : `  \\IEEEauthorblockN{${nameWithMark}}`;
      })
      .join("\n  \\and\n");
  }

  if (!includeContactDetails) {
    return entries.map(entry => escapeManuscriptLatexText(entry.name)).join(" \\and ");
  }

  // Clean academic `article` format: keep the author line crisp (name + italic affiliation),
  // and place email / corresponding author / ORCID cleanly in the page footnote via \thanks{...}.
  return entries
    .map(entry => {
      const escapedName = escapeManuscriptLatexText(entry.name);
      const thanksParts: string[] = [];
      if (entry.corresponding && entry.email) {
        thanksParts.push(`Corresponding author: \\texttt{${escapeManuscriptLatexText(entry.email)}}`);
      } else if (entry.corresponding) {
        thanksParts.push("Corresponding author");
      } else if (entry.email) {
        thanksParts.push(`\\texttt{${escapeManuscriptLatexText(entry.email)}}`);
      }
      if (entry.orcid) {
        thanksParts.push(`ORCID: ${escapeManuscriptLatexText(entry.orcid)}`);
      }
      const thanksNote = thanksParts.length > 0 ? `\\thanks{${thanksParts.join("; ")}}` : "";
      const firstLine = `${escapedName}${thanksNote}`;
      if (entry.affiliation) {
        return `  ${firstLine}\\\\ {\\small\\textit{${escapeManuscriptLatexText(entry.affiliation)}}}`;
      }
      return `  ${firstLine}`;
    })
    .join("\n  \\and\n");
}

export function formatAuthorLatexSnippet(
  authors: string[] | AttributionLatexAuthorEntry[],
  includeContactDetails = false,
  documentClass: LatexDocumentClass = "article",
): string {
  const entries = normalizeAuthorEntries(authors);
  if (entries.length === 0) return "";
  if (documentClass === "acmart") {
    return entries
      .map(entry => {
        const lines = [`\\author{${escapeManuscriptLatexText(entry.name)}}`];
        if (includeContactDetails && entry.corresponding) lines.push("\\authornote{Corresponding author}");
        if (includeContactDetails && entry.orcid) {
          lines.push(`\\orcid{${escapeManuscriptLatexText(entry.orcid)}}`);
        }
        if (includeContactDetails && entry.affiliation) {
          lines.push(`\\affiliation{\\institution{${escapeManuscriptLatexText(entry.affiliation)}}}`);
        }
        if (includeContactDetails && entry.email) {
          lines.push(`\\email{${escapeManuscriptLatexText(entry.email)}}`);
        }
        return lines.join("\n");
      })
      .join("\n");
  }
  if (documentClass === "llncs" && includeContactDetails) {
    const numbered = entries.length > 1 && entries.some(entry => entry.affiliation || entry.email);
    const names = entries.map((entry, index) => escapeManuscriptLatexText(entry.name) +
      (numbered ? "\\inst{" + (index + 1) + "}" : "") +
      (entry.orcid ? "\\orcidID{" + escapeManuscriptLatexText(entry.orcid) + "}" : "") +
      (entry.corresponding ? "\\thanks{Corresponding author}" : ""));
    const institutions = entries.map(entry => [
      entry.affiliation && escapeManuscriptLatexText(entry.affiliation),
      entry.email && "\\email{" + escapeManuscriptLatexText(entry.email) + "}",
    ].filter(Boolean).join(" \\\\ "));
    return "\\author{" + names.join(" \\and ") + "}" +
      (institutions.some(Boolean) ? "\n\\institute{" + institutions.join(" \\and ") + "}" : "");
  }
  const body = formatAuthorEntryBody(entries, includeContactDetails, documentClass);
  const multiline = body.includes("\n");
  return multiline ? `\\author{\n${body}\n}` : `\\author{${body}}`;
}

function formatSingleAcknowledgementSentence(
  entry: { name: string; contributionSummary: string },
  isVietnamese: boolean,
): string {
  const name = escapeManuscriptLatexText(entry.name);
  const rawSummary = entry.contributionSummary.trim().replace(/[.。]+$/, "");
  if (!rawSummary) {
    return isVietnamese
      ? `Nhóm tác giả xin cảm ơn ${name} đã hỗ trợ nghiên cứu này.`
      : `We thank ${name} for their support.`;
  }
  const complete = /^(?:(?:the authors|we|i)\s+thank\b|(?:nhóm tác giả |chúng tôi )?(?:xin )?(?:chân thành )?cảm ơn\s)/i;
  if (complete.test(rawSummary) && rawSummary.toLowerCase().includes(entry.name.toLowerCase())) {
    const sentence = rawSummary.replace(/\bfor your\b/i, "for their");
    return escapeManuscriptLatexText(sentence) + (/[!?]$/.test(sentence) ? "" : ".");
  }
  if (isVietnamese) {
    const detail = rawSummary.replace(/^(?:(?:nhóm tác giả|chúng tôi)\s+)?(?:xin\s+)?(?:chân thành\s+)?cảm ơn(?:\s+bạn)?(?:\s+rất)?(?:\s+nhiều)?(?:\s+nhé)?(?:\s+vì)?\s*/i, "");
    if (!detail) return `Nhóm tác giả xin chân thành cảm ơn ${name}.`;
    const summary = escapeManuscriptLatexText(detail);
    if (/^(?:đã|hỗ\s+trợ|góp\s+ý|đóng\s+góp|hướng\s+dẫn|cung\s+cấp|tham\s+gia|phản\s+biện)(?=\s|$)/i.test(detail)) {
      const normalized = /^đã(?=\s|$)/i.test(detail) ? summary : `đã ${summary}`;
      return `Nhóm tác giả xin cảm ơn ${name} ${normalized}.`;
    }
    return `Nhóm tác giả xin cảm ơn ${name} về ${summary}.`;
  }
  const cleanEn = rawSummary
    .replace(/^(?:(?:the authors|we|i)\s+)?thank(?:s|\s+you)?\b\s*/i, "")
    .replace(/^for\s+/i, "")
    .replace(/^your\b/i, "their");
  if (!cleanEn) return `We thank ${name} for their support.`;
  return `We thank ${name} for ${escapeManuscriptLatexText(cleanEn)}.`;
}

export function formatAcknowledgementsLatexSnippet(
  acknowledgements: Array<{ name: string; contributionSummary: string }>,
  options?: { language?: "vi" | "en"; documentClass?: LatexDocumentClass },
): string {
  const validAcks = acknowledgements
    .map(a => ({ name: a.name.trim(), contributionSummary: a.contributionSummary.trim() }))
    .filter(a => a.name.length > 0);
  if (validAcks.length === 0) return "";
  const isVietnamese =
    options?.language === "vi" ||
    (options?.language !== "en" &&
      validAcks.some(a => VIETNAMESE_DIACRITIC_RE.test(a.contributionSummary.replace(a.name, ""))));
  const heading = isVietnamese ? "\\section*{Lời cảm ơn}" : "\\section*{Acknowledgments}";
  const ackBody = validAcks
    .map(a => formatSingleAcknowledgementSentence(a, isVietnamese))
    .join(" ");
  if (options?.documentClass === "acmart") {
    return `${ACK_START_MARKER}\n\\begin{acks}\n${ackBody}\n\\end{acks}\n${ACK_END_MARKER}`;
  }
  return `${ACK_START_MARKER}\n${heading}\n${ackBody}\n${ACK_END_MARKER}`;
}

export function wrapManagedAcknowledgementsBlock(rawBlock: string): string {
  const trimmed = rawBlock.trim();
  if (!trimmed) return "";
  if (trimmed.includes(ACK_START_MARKER) && trimmed.includes(ACK_END_MARKER)) {
    return trimmed;
  }
  return `${ACK_START_MARKER}\n${trimmed}\n${ACK_END_MARKER}`;
}

export function applyManuscriptAttribution(
  source: string,
  options: {
    includeAuthors: boolean;
    authorNames: string[];
    authors?: AttributionLatexAuthorEntry[];
    includeAuthorContactDetails?: boolean;
    includeAcknowledgements: boolean;
    acknowledgements: Array<{ name: string; contributionSummary: string }>;
    customAcknowledgementsBlock?: string;
    /** The editor assistant adds people without replacing a previous declaration's managed prose. */
    appendAcknowledgements?: boolean;
    /** Included source files inherit the class of the main document. */
    documentClass?: LatexDocumentClass;
    language?: "vi" | "en";
  },
): {
  content: string;
  updatedAuthors: boolean;
  updatedAcknowledgements: boolean;
  authorMode: "replace" | "insert" | "none";
  ackMode: "replace" | "insert" | "none";
  focusLine: number;
} {
  let next = source;
  let updatedAuthors = false;
  let updatedAcknowledgements = false;
  let authorMode: "replace" | "insert" | "none" = "none";
  let ackMode: "replace" | "insert" | "none" = "none";
  let focusCharIndex = -1;

  const traits = detectLatexLayoutTraits(source);
  if (options.documentClass) traits.documentClass = options.documentClass;
  const authorEntries = options.includeAuthors
    ? normalizeAuthorEntries(options.authors?.length ? options.authors : options.authorNames)
    : [];
  if (authorEntries.length > 0) {
    const authorMacro = formatAuthorLatexSnippet(
      authorEntries,
      Boolean(options.includeAuthorContactDetails),
      traits.documentClass,
    );
    const authorRegex = /\\author\s*(?:\[[^\]]*\])?\s*\{/g;
    const active = activeLatex(next);
    const match = authorRegex.exec(active);
    if (match) {
      const openIdx = match.index + match[0].length - 1;
      const extracted = extractBalancedBraceArg(active, openIdx);
      if (extracted) {
        if (traits.documentClass === "llncs") {
          let end = extracted.endIndex + 1;
          const institute = /^\s*\\institute\s*\{/.exec(next.slice(end));
          let instituteSuffix = "";
          if (institute) {
            const arg = extractBalancedBraceArg(next, end + institute[0].length - 1);
            if (arg && authorMacro.includes("\\institute{")) end = arg.endIndex + 1;
            else if (arg && authorEntries.every(entry => isAnonymousAuthorLabel(entry.name))) {
              end = arg.endIndex + 1;
              instituteSuffix = "\n\\institute{}";
            } else if (arg && options.includeAuthorContactDetails && /\\email\s*\{/.test(arg.content)) {
              // Remove old generated addresses even when the new byline has no affiliation.
              end = arg.endIndex + 1;
              const kept = arg.content.replace(/(?:\\\\\s*)?\\email\s*\{[^{}]*\}/g, "");
              instituteSuffix = "\n\\institute{" + kept.trim() + "}";
            }
          }
          next = next.slice(0, match.index) + authorMacro + instituteSuffix + next.slice(end);
        } else if (traits.documentClass === "acmart") {
          // Replace the full contiguous block of \author / \affiliation / \email macros.
          let blockEnd = extracted.endIndex + 1;
          const tailMacroRe = /^\s*\\(?:author|affiliation|email|orcid|authornote(?=\{Corresponding author\}))\s*(?:\[[^\]]*\])?\s*\{/;
          while (blockEnd < next.length) {
            const sub = tailMacroRe.exec(next.slice(blockEnd));
            if (!sub) break;
            const subOpen = blockEnd + sub[0].length - 1;
            const subArg = extractBalancedBraceArg(next, subOpen);
            if (!subArg) break;
            blockEnd = subArg.endIndex + 1;
          }
          next = next.slice(0, match.index) + authorMacro + next.slice(blockEnd);
        } else {
          const authorBody = formatAuthorEntryBody(
            authorEntries,
            Boolean(options.includeAuthorContactDetails),
            traits.documentClass,
          );
          const wrappedBody = authorBody.includes("\n") ? `\n${authorBody}\n` : authorBody;
          const replacement = `${next.slice(match.index, openIdx)}{${wrappedBody}}`;
          next = next.slice(0, match.index) + replacement + next.slice(extracted.endIndex + 1);
        }
        updatedAuthors = true;
        authorMode = "replace";
        focusCharIndex = match.index;
      }
    }
    if (!updatedAuthors) {
      const titleMatch = /\\title\s*(?:\[[^\]]*\])?\s*\{/.exec(activeLatex(next));
      if (titleMatch) {
        const titleOpen = titleMatch.index + titleMatch[0].length - 1;
        const titleArg = extractBalancedBraceArg(next, titleOpen);
        if (titleArg) {
          const insertPos = titleArg.endIndex + 1;
          next = `${next.slice(0, insertPos)}\n${authorMacro}${next.slice(insertPos)}`;
          updatedAuthors = true;
          authorMode = "insert";
          focusCharIndex = insertPos + 1;
        }
      }
    }
    if (!updatedAuthors) {
      const beginDoc = activeLatex(next).indexOf("\\begin{document}");
      if (beginDoc >= 0) {
        next = `${next.slice(0, beginDoc)}${authorMacro}\n${next.slice(beginDoc)}`;
        updatedAuthors = true;
        authorMode = "insert";
        focusCharIndex = beginDoc;
      } else {
        next = `${authorMacro}\n${next}`;
        updatedAuthors = true;
        authorMode = "insert";
        focusCharIndex = 0;
      }
    }
  }

  const ackBlock = options.includeAcknowledgements
    ? options.customAcknowledgementsBlock !== undefined
      ? wrapManagedAcknowledgementsBlock(options.customAcknowledgementsBlock)
      : formatAcknowledgementsLatexSnippet(options.acknowledgements, {
          documentClass: traits.documentClass,
          language: options.language ?? (traits.isVietnamese ? "vi" : undefined),
        })
    : "";
  if (ackBlock) {
    const startIdx = next.indexOf(ACK_START_MARKER);
    const endIdx = next.indexOf(ACK_END_MARKER);
    if (!options.appendAcknowledgements && startIdx >= 0 && endIdx > startIdx) {
      next = next.slice(0, startIdx) + ackBlock + next.slice(endIdx + ACK_END_MARKER.length);
      updatedAcknowledgements = true;
      ackMode = "replace";
      if (focusCharIndex < 0) focusCharIndex = startIdx;
    } else {
      const active = activeLatex(next);
      const heading = /\\section\*?\s*\{\s*(?:acknowledge?ments?|(?:lời\s+)?cảm\s+ơn)\s*\}|\\begin\{(?:acks|acknowledge?ments?)\}/i.exec(active);
      const boundary = /\\(?:bibliographystyle|bibliography|printbibliography|appendix)\b|\\begin\{thebibliography\}|\\end\{document\}/;
      if (heading) {
        // Keep manual prose, funding statements and the template's heading intact.
        const start = heading.index + heading[0].length;
        const rest = active.slice(start, endIdx >= start ? endIdx : undefined);
        const end = [boundary, /\\(?:section|chapter)\b|\\end\{(?:acks|acknowledge?ments?)\}/i]
          .map(pattern => pattern.exec(rest)?.index ?? rest.length);
        const body = next.slice(start, start + Math.min(...end)).trimEnd();
        const known = activeLatex(body).replace(/\s+/g, " ").toLowerCase();
        const vi = /cảm\s+ơn/i.test(heading[0]) || (heading[0].includes("{acks}") && options.language === "vi");
        const extra = options.customAcknowledgementsBlock?.trim()
          ? ackBlock.replace(ACK_START_MARKER, "").replace(ACK_END_MARKER, "")
              .replace(/\\section\*?\s*\{[^}]*\}|\\(?:begin|end)\{(?:acks|acknowledge?ments?)\}/gi, "").trim()
          : options.acknowledgements.filter(a => a.name.trim() && !extractAcknowledgementExcerptForPerson(body, a.name))
              .map(a => formatSingleAcknowledgementSentence(a, vi)).join(" ");
        if (extra && !known.includes(extra.replace(/\s+/g, " ").toLowerCase())) {
          const at = start + body.length;
          next = next.slice(0, at) + "\n" + extra + "\n" + next.slice(at);
          updatedAcknowledgements = true;
          ackMode = "insert";
          if (focusCharIndex < 0) focusCharIndex = at;
        }
      } else {
        const at = boundary.exec(active)?.index ?? next.length;
        const prefix = next.slice(0, at).trimEnd();
        next = prefix + "\n\n" + ackBlock + "\n\n" + next.slice(at);
        if (focusCharIndex < 0) focusCharIndex = prefix.length + 2;
        updatedAcknowledgements = true;
        ackMode = "insert";
      }
    }
  }

  const focusLine = focusCharIndex >= 0 ? next.slice(0, focusCharIndex).split("\n").length : 1;
  return {
    content: next,
    updatedAuthors,
    updatedAcknowledgements,
    authorMode,
    ackMode,
    focusLine,
  };
}
