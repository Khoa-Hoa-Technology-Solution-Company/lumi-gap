import type {
  ManuscriptAuthorReconciliation,
  ProposedManuscriptAuthor,
} from "@trend/shared-types";

interface SnapshotManifestFile {
  path?: string;
  text?: string;
  content?: string;
}

function stripDiacritics(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, ch => (ch === "đ" ? "d" : "D"));
}

function normalizeName(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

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

function stripLatexComments(tex: string): string {
  return tex
    .split(/\r?\n/)
    .map(line => {
      for (let i = 0; i < line.length; i += 1) {
        if (line[i] === "%" && (i === 0 || line[i - 1] !== "\\")) {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join("\n");
}

function cleanAuthorSegment(raw: string): string {
  let text = raw;
  // Remove commands whose arguments are metadata/affiliations/footnotes rather than names
  const dropWithArg = [
    "thanks",
    "affil",
    "affiliation",
    "email",
    "inst",
    "orcidID",
    "orcid",
    "IEEEauthorblockA",
    "IEEEauthorrefmark",
    "footnote",
    "corref",
    "fnref",
    "address",
    "textsuperscript",
  ];
  for (const cmd of dropWithArg) {
    const regex = new RegExp(`\\\\${cmd}\\s*(?:\\[[^\\]]*\\])?\\s*\\{`, "g");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const openIdx = match.index + match[0].length - 1;
      const extracted = extractBalancedBraceArg(text, openIdx);
      if (!extracted) break;
      text = text.slice(0, match.index) + " " + text.slice(extracted.endIndex + 1);
      regex.lastIndex = match.index;
    }
  }
  // Unwrap simple formatting commands like \textbf{...}, \emph{...}, \IEEEauthorblockN{...}
  text = text.replace(/\\(?:textbf|textit|emph|textrm|textsc|underline|IEEEauthorblockN|authorname)\s*\{([^{}]*)\}/g, "$1");
  // Remove remaining LaTeX commands and math superscripts
  text = text.replace(/\$\^\{[^}]*\}\$/g, " ");
  text = text.replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, " ");
  text = text.replace(/[{}~^_]/g, " ");
  // Remove obvious email addresses
  text = text.replace(/\S+@\S+\.\S+/g, " ");
  return text.replace(/\s+/g, " ").trim();
}

function extractAuthorsFromLatex(combinedLatex: string): {
  extractedNames: string[];
  allNames: string[];
  doubleBlindDetected: boolean;
  foundAuthorMacro: boolean;
} {
  const cleaned = stripLatexComments(combinedLatex);
  const doubleBlindPattern =
    /\\(?:anonymous|icmlanonymous|blindcopy|reviewcopy)\b|anonymous\s+author(?:s|\(s\))?|double[- ]blind\s+review|withheld\s+for\s+(?:anonymous|blind)\s+review/i;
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
  const metadataLinePattern =
    /\\(?:small|footnotesize|scriptsize|tiny|texttt|email|affil|affiliation|address|inst)\b|@|\bemail\s*:|\b(?:university|institute|department|college|school|faculty|laboratory|independent)\b|(?:đại\s+học|trường|viện|khoa)/i;
  for (const block of rawBlocks) {
    // Split on \and or semicolons first so each author's multi-line affiliation/email
    // lines (e.g. Name \\ {\small Affiliation} \\ {\small \texttt{email}}) stay attached
    // to that author and aren't misread as extra authors.
    const parts = block
      .split(/\\and\b|;/)
      .flatMap(entry => {
        const lines = entry.split(/\\\\/).map(l => l.trim()).filter(Boolean);
        if (lines.length > 1 && lines.slice(1).some(l => metadataLinePattern.test(l))) {
          return [lines[0]!];
        }
        return lines;
      })
      .flatMap(part => {
        const stripped = cleanAuthorSegment(part);
        if (!stripped) return [];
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
      if (trimmed.length >= 2 && /[a-zA-Z\u00C0-\u024F\u1E00-\u1EFF]/.test(trimmed)) {
        names.push(trimmed);
      }
    }
  }

  const uniqueNames = [...new Set(names)];
  const anonymousOnly =
    uniqueNames.length > 0 &&
    uniqueNames.every(name => /anonymous|blind|redacted|withheld/i.test(name));

  return {
    extractedNames: uniqueNames,
    allNames: names,
    doubleBlindDetected: doubleBlindDetected || anonymousOnly,
    foundAuthorMacro: true,
  };
}

function extractAcknowledgementsText(combinedLatex: string): string {
  const cleaned = stripLatexComments(combinedLatex);
  const parts: string[] = [];
  const sectionPattern =
    /\\section\*?\s*\{\s*(?:Acknowledge?ments?|L[ơờ]i\s+c[aả]m\s+[ơơ]n|C[aả]m\s+[ơơ]n)\s*\}|\\begin\{acknowledge?ments?\}|\\acks\b/gi;
  let match: RegExpExecArray | null;
  while ((match = sectionPattern.exec(cleaned)) !== null) {
    const start = match.index + match[0].length;
    const rest = cleaned.slice(start);
    const end = rest.search(/\\section\b|\\chapter\b|\\bibliography\b|\\bibliographystyle\b|\\printbibliography\b|\\end\{acknowledge?ments?\}|\\end\{document\}|\\appendix\b/);
    parts.push(rest.slice(0, end >= 0 ? end : 4000));
  }
  return parts.join("\n").replace(/\s+/g, " ").trim().slice(0, 4000);
}

export interface SnapshotLatexAttribution {
  /** False when the snapshot has no LaTeX text to inspect. */
  available: boolean;
  authorMacroFound: boolean;
  /** Author names in \author{...} in source order (not deduplicated). */
  authors: string[];
  doubleBlind: boolean;
  /** Plain text of any Acknowledgments section (comments stripped, max 4000 chars). */
  acknowledgementsText: string;
}

/**
 * Read-only inspection of the LaTeX author block and Acknowledgments section of a
 * snapshot so the client can show a live checklist of whether the *draft*
 * declaration is already reflected in the manuscript, before saving.
 */
export function inspectSnapshotLatexAttribution(manifest: unknown): SnapshotLatexAttribution {
  const manifestObj = manifest && typeof manifest === "object" ? (manifest as { files?: SnapshotManifestFile[] }) : null;
  const files = Array.isArray(manifestObj?.files) ? manifestObj.files : [];
  const combinedLatex = files
    .filter(f => typeof (f.text ?? f.content) === "string" && (!f.path || /\.tex$/i.test(f.path)))
    .map(f => f.text ?? f.content ?? "")
    .join("\n\n");
  if (!combinedLatex.trim()) {
    return { available: false, authorMacroFound: false, authors: [], doubleBlind: false, acknowledgementsText: "" };
  }
  const { allNames, doubleBlindDetected, foundAuthorMacro } = extractAuthorsFromLatex(combinedLatex);
  return {
    available: true,
    authorMacroFound: foundAuthorMacro,
    authors: allNames.slice(0, 100),
    doubleBlind: doubleBlindDetected,
    acknowledgementsText: extractAcknowledgementsText(combinedLatex),
  };
}

const HONORIFIC_TOKENS = new Set([
  "dr",
  "prof",
  "assoc",
  "asst",
  "mr",
  "ms",
  "mrs",
  "ts",
  "ths",
  "pgs",
  "gs",
  "cn",
  "ks",
]);

function normalizePersonTokens(value: string): string[] {
  const withoutParens = value.replace(/\([^)]*\)/g, " ").trim();
  const base = normalizeName(withoutParens || value);
  if (!base) return [];
  const raw = base.split(" ").filter(Boolean);
  let start = 0;
  while (start < raw.length - 1 && HONORIFIC_TOKENS.has(raw[start]!)) {
    start += 1;
  }
  const stripped = raw.slice(start);
  // Drop only single-letter *middle* initials (e.g. "Nguyen D. Thanh"), while preserving
  // first/last single-letter names such as "Le Van B" or "Dr. A".
  return stripped.filter((token, idx) => token.length > 1 || idx === 0 || idx === stripped.length - 1);
}

/** Checks whether the snapshot's Acknowledgments LaTeX text mentions a person by normalized tokens. */
export function acknowledgementMentionsPerson(acknowledgementsText: string, name: string): boolean {
  const normAck = normalizeName(acknowledgementsText);
  if (!normAck) return false;
  const tokens = normalizePersonTokens(name);
  if (tokens.length === 0) return false;
  return tokens.every(t => ` ${normAck} `.includes(` ${t} `));
}

function namesMatch(proposedName: string, extractedName: string): boolean {
  const normProposed = normalizeName(proposedName);
  const normExtracted = normalizeName(extractedName);
  if (!normProposed || !normExtracted) return false;
  if (normProposed === normExtracted) return true;

  const pTokens = normalizePersonTokens(proposedName);
  const eTokens = normalizePersonTokens(extractedName);
  if (pTokens.length === 0 || eTokens.length === 0) return false;

  // Exact token set match (handles "Nguyen Dinh Thanh" vs "Thanh Dinh Nguyen",
  // honorifics like "TS. Pham Bao Ngoc", and parenthetical tags like "(K18 HCM)").
  if (
    pTokens.length === eTokens.length &&
    pTokens.every(t => eTokens.includes(t)) &&
    eTokens.every(t => pTokens.includes(t))
  ) {
    return true;
  }

  // Allow omitted middle name / middle initial ONLY when lengths differ and
  // BOTH the first and last name tokens of the fuller name match exactly.
  // This prevents typos ("Nguyễn Đình Thanhs") or same surname+middle ("Nguyễn Đình Nam")
  // from falsely matching "Nguyễn Đình Thanh".
  if (pTokens.length !== eTokens.length) {
    const shorter = pTokens.length < eTokens.length ? pTokens : eTokens;
    const longer = pTokens.length < eTokens.length ? eTokens : pTokens;
    if (
      shorter.length >= 2 &&
      shorter.every(t => longer.includes(t)) &&
      shorter.includes(longer[0]!) &&
      shorter.includes(longer[longer.length - 1]!)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Reconciles the declared attribution proposedAuthors against the LaTeX source
 * files stored in the manuscript snapshot manifest.
 *
 * - Supports double-blind / anonymized manuscripts explicitly.
 * - Never fakes MATCHED when the template has no parseable author macro: returns MANUAL_REVIEW_REQUIRED.
 */
export function reconcileManuscriptSnapshotAuthors(params: {
  manifest: unknown;
  proposedAuthors: ProposedManuscriptAuthor[];
  doubleBlindPolicy?: boolean;
}): ManuscriptAuthorReconciliation {
  const { manifest, proposedAuthors, doubleBlindPolicy = false } = params;
  const manifestObj = manifest && typeof manifest === "object" ? (manifest as { files?: SnapshotManifestFile[] }) : null;
  const files = Array.isArray(manifestObj?.files) ? manifestObj.files : [];
  const texFiles = files.filter(
    f =>
      typeof (f.text ?? f.content) === "string" &&
      (!f.path || /\.tex$/i.test(f.path)),
  );
  const combinedLatex = texFiles.map(f => f.text ?? f.content ?? "").join("\n\n");

  if (doubleBlindPolicy) {
    return {
      status: "DOUBLE_BLIND_CONFIRMED",
      doubleBlind: true,
      extractedAuthors: [],
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: "Double-blind submission policy is enabled; author names are expected to be anonymized in the manuscript.",
    };
  }

  if (!combinedLatex.trim()) {
    return {
      status: "MANUAL_REVIEW_REQUIRED",
      doubleBlind: false,
      extractedAuthors: [],
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: "No LaTeX source text was available in this snapshot for automated author matching. Manual verification is required.",
    };
  }

  const { allNames, extractedNames, doubleBlindDetected, foundAuthorMacro } = extractAuthorsFromLatex(combinedLatex);

  if (doubleBlindDetected) {
    return {
      status: "DOUBLE_BLIND_CONFIRMED",
      doubleBlind: true,
      extractedAuthors: extractedNames,
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: "Anonymous / double-blind review markers were detected in the LaTeX source.",
    };
  }

  if (!foundAuthorMacro) {
    return {
      status: "MANUAL_REVIEW_REQUIRED",
      doubleBlind: false,
      extractedAuthors: [],
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: "Could not automatically parse an \\author{...} block from this LaTeX template. Manual verification against the compiled PDF is required.",
    };
  }

  if (extractedNames.length === 0) {
    if (proposedAuthors.length > 0) {
      const missingNames = proposedAuthors.map(a => a.displayName || a.name || a.userId);
      return {
        status: "MISMATCH",
        doubleBlind: false,
        extractedAuthors: [],
        missingDeclaredAuthors: missingNames,
        unlistedManuscriptAuthors: [],
        summary: `LaTeX \\author{} is empty. Add all declared authors (${missingNames.join(", ")}) or use \\author{Anonymous Authors} for double-blind review.`,
      };
    }
    return {
      status: "MANUAL_REVIEW_REQUIRED",
      doubleBlind: false,
      extractedAuthors: [],
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: "LaTeX \\author{} is currently empty.",
    };
  }

  if (proposedAuthors.length === 0) {
    return {
      status: "MISMATCH",
      doubleBlind: false,
      extractedAuthors: extractedNames,
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: extractedNames,
      summary: `LaTeX source lists ${extractedNames.length} author(s), but no proposed authors have been declared in Manuscript Attribution yet.`,
    };
  }

  const matchedExtractedIndices = new Set<number>();
  const missingDeclaredAuthors: string[] = [];

  for (const author of proposedAuthors) {
    const candidateNames = [author.displayName, author.name].filter(
      (n): n is string => typeof n === "string" && n.trim().length > 0,
    );
    const matchIndex = allNames.findIndex(
      (ext, idx) => !matchedExtractedIndices.has(idx) && candidateNames.some(cand => namesMatch(cand, ext)),
    );
    if (matchIndex >= 0) {
      matchedExtractedIndices.add(matchIndex);
    } else {
      missingDeclaredAuthors.push(author.displayName || author.name || author.userId);
    }
  }

  const unlistedManuscriptAuthors = allNames.filter((_, idx) => !matchedExtractedIndices.has(idx));

  if (missingDeclaredAuthors.length === 0 && unlistedManuscriptAuthors.length === 0) {
    return {
      status: "MATCHED",
      doubleBlind: false,
      extractedAuthors: extractedNames,
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: `All ${proposedAuthors.length} declared author(s) match the LaTeX manuscript author list.`,
    };
  }

  const parts: string[] = [];
  if (missingDeclaredAuthors.length > 0) {
    parts.push(`Missing from LaTeX \\author{}: ${missingDeclaredAuthors.join(", ")}`);
  }
  if (unlistedManuscriptAuthors.length > 0) {
    parts.push(`Listed in LaTeX but not declared in Attribution: ${unlistedManuscriptAuthors.join(", ")}`);
  }

  return {
    status: "MISMATCH",
    doubleBlind: false,
    extractedAuthors: extractedNames,
    missingDeclaredAuthors,
    unlistedManuscriptAuthors,
    summary: parts.join(". "),
  };
}

function escapeLatexText(value: string): string {
  return value
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([#$%&_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

const ACK_START_MARKER = "% lumigap-acknowledgments:start";
const ACK_END_MARKER = "% lumigap-acknowledgments:end";

/**
 * Updates (or inserts) the LaTeX `\author{...}` macro and optional Acknowledgments
 * section in a main `.tex` document without disturbing the rest of the paper.
 */
export function applyAttributionToLatexSource(
  source: string,
  input: {
    authorNames: string[];
    acknowledgements?: Array<{ name: string; contributionSummary: string }>;
  },
): { content: string; updatedAuthors: boolean; updatedAcknowledgements: boolean } {
  const cleanNames = input.authorNames.map(n => n.trim()).filter(Boolean);
  let next = source;
  let updatedAuthors = false;
  let updatedAcknowledgements = false;

  if (cleanNames.length > 0) {
    const authorBody = cleanNames.map(escapeLatexText).join(" \\and ");
    const authorMacro = `\\author{${authorBody}}`;
    const authorRegex = /\\author\s*(?:\[[^\]]*\])?\s*\{/g;
    const match = authorRegex.exec(next);
    if (match) {
      const openIdx = match.index + match[0].length - 1;
      const extracted = extractBalancedBraceArg(next, openIdx);
      if (extracted) {
        const replacement = `${next.slice(match.index, openIdx)}{${authorBody}}`;
        next = next.slice(0, match.index) + replacement + next.slice(extracted.endIndex + 1);
        updatedAuthors = true;
      }
    }
    if (!updatedAuthors) {
      const titleMatch = /\\title\s*(?:\[[^\]]*\])?\s*\{/.exec(next);
      if (titleMatch) {
        const titleOpen = titleMatch.index + titleMatch[0].length - 1;
        const titleArg = extractBalancedBraceArg(next, titleOpen);
        if (titleArg) {
          const insertPos = titleArg.endIndex + 1;
          next = `${next.slice(0, insertPos)}\n${authorMacro}${next.slice(insertPos)}`;
          updatedAuthors = true;
        }
      }
    }
    if (!updatedAuthors) {
      const beginDoc = next.indexOf("\\begin{document}");
      if (beginDoc >= 0) {
        next = `${next.slice(0, beginDoc)}${authorMacro}\n${next.slice(beginDoc)}`;
        updatedAuthors = true;
      } else {
        next = `${authorMacro}\n${next}`;
        updatedAuthors = true;
      }
    }
  }

  const validAcks = (input.acknowledgements ?? [])
    .map(a => ({ name: a.name.trim(), contributionSummary: a.contributionSummary.trim() }))
    .filter(a => a.name.length > 0);

  if (validAcks.length > 0) {
    const viRe = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
    const isVi = validAcks.some(a => viRe.test(a.contributionSummary));
    const heading = isVi ? "\\section*{Lời cảm ơn}" : "\\section*{Acknowledgments}";
    const ackBody = validAcks
      .map(a => {
        const name = escapeLatexText(a.name);
        const rawSummary = a.contributionSummary.replace(/[.。]+$/, "");
        if (!rawSummary) {
          return isVi
            ? `Nhóm tác giả xin cảm ơn ${name} đã hỗ trợ nghiên cứu này.`
            : `We thank ${name} for their support.`;
        }
        if (isVi) {
          if (/^(?:c[aả]m\s+[ơơ]n|xin\s+c[aả]m\s+[ơơ]n|thank|we\s+thank)/i.test(rawSummary)) {
            return `Nhóm tác giả xin gửi lời cảm ơn đến ${name}: ${escapeLatexText(rawSummary)}.`;
          }
          if (/^(?:đã|hỗ\s+trợ|góp\s+ý|đóng\s+góp|hướng\s+dẫn|cung\s+cấp|tham\s+gia|phản\s+biện)(?=\s|$)/i.test(rawSummary)) {
            const normalized = /^đã(?=\s|$)/i.test(rawSummary) ? escapeLatexText(rawSummary) : `đã ${escapeLatexText(rawSummary)}`;
            return `Nhóm tác giả xin cảm ơn ${name} ${normalized}.`;
          }
          return `Nhóm tác giả xin cảm ơn ${name} về ${escapeLatexText(rawSummary)}.`;
        }
        const cleanEn = rawSummary.replace(/^for\s+/i, "").replace(/^your\b/i, "their");
        return `We thank ${name} for ${escapeLatexText(cleanEn)}.`;
      })
      .join(" ");
    const ackBlock = `${ACK_START_MARKER}\n${heading}\n${ackBody}\n${ACK_END_MARKER}`;

    const startIdx = next.indexOf(ACK_START_MARKER);
    const endIdx = next.indexOf(ACK_END_MARKER);
    if (startIdx >= 0 && endIdx > startIdx) {
      next = next.slice(0, startIdx) + ackBlock + next.slice(endIdx + ACK_END_MARKER.length);
      updatedAcknowledgements = true;
    } else {
      const anchorPatterns = [
        /\\bibliographystyle\b/,
        /\\bibliography\b/,
        /\\printbibliography\b/,
        /\\end\{document\}/,
      ];
      let insertAt = -1;
      for (const pattern of anchorPatterns) {
        const m = pattern.exec(next);
        if (m) {
          insertAt = m.index;
          break;
        }
      }
      if (insertAt >= 0) {
        next = `${next.slice(0, insertAt).trimEnd()}\n\n${ackBlock}\n\n${next.slice(insertAt)}`;
      } else {
        next = `${next.trimEnd()}\n\n${ackBlock}\n`;
      }
      updatedAcknowledgements = true;
    }
  }

  return { content: next, updatedAuthors, updatedAcknowledgements };
}
