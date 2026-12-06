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
  doubleBlindDetected: boolean;
  foundAuthorMacro: boolean;
} {
  const cleaned = stripLatexComments(combinedLatex);
  const doubleBlindPattern =
    /\\(?:anonymous|icmlanonymous|blindcopy|reviewcopy)\b|anonymous\s+author(?:s|\(s\))?|double[- ]blind\s+review|withheld\s+for\s+(?:anonymous|blind)\s+review/i;
  const doubleBlindDetected = doubleBlindPattern.test(cleaned);

  const rawBlocks: string[] = [];
  const macroPatterns = [
    /\\author\s*(?:\[[^\]]*\])?\s*\{/g,
    /\\IEEEauthorblockN\s*\{/g,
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
    return { extractedNames: [], doubleBlindDetected, foundAuthorMacro: false };
  }

  const names: string[] = [];
  for (const block of rawBlocks) {
    // Split on \and, \\, semicolons, or commas when separating multiple authors
    const parts = block
      .split(/\\and\b|\\\\|;/)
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
    doubleBlindDetected: doubleBlindDetected || anonymousOnly,
    foundAuthorMacro: true,
  };
}

function namesMatch(proposedName: string, extractedName: string): boolean {
  const normProposed = normalizeName(proposedName);
  const normExtracted = normalizeName(extractedName);
  if (!normProposed || !normExtracted) return false;
  if (normProposed === normExtracted) return true;

  const pTokens = normProposed.split(" ").filter(t => t.length > 1);
  const eTokens = normExtracted.split(" ").filter(t => t.length > 1);
  if (pTokens.length === 0 || eTokens.length === 0) return false;

  // Exact token set match (handles "Nguyen Van An" vs "An Van Nguyen")
  if (pTokens.length === eTokens.length && pTokens.every(t => eTokens.includes(t))) {
    return true;
  }
  // Substring containment when at least 2 multi-char tokens match (handles middle-initial or affiliation suffix)
  const overlap = pTokens.filter(t => eTokens.includes(t));
  if (overlap.length >= Math.min(2, pTokens.length) && overlap.length >= Math.ceil(pTokens.length * 0.6)) {
    return true;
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

  const { extractedNames, doubleBlindDetected, foundAuthorMacro } = extractAuthorsFromLatex(combinedLatex);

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

  if (!foundAuthorMacro || extractedNames.length === 0) {
    return {
      status: "MANUAL_REVIEW_REQUIRED",
      doubleBlind: false,
      extractedAuthors: [],
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: "Could not automatically parse an \\author{...} block from this LaTeX template. Manual verification against the compiled PDF is required.",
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
    const matchIndex = extractedNames.findIndex(ext =>
      candidateNames.some(cand => namesMatch(cand, ext)),
    );
    if (matchIndex >= 0) {
      matchedExtractedIndices.add(matchIndex);
    } else {
      missingDeclaredAuthors.push(author.displayName || author.name || author.userId);
    }
  }

  const unlistedManuscriptAuthors = extractedNames.filter((_, idx) => !matchedExtractedIndices.has(idx));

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
