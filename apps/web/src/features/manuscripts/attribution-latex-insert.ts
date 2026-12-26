import type {
  ManuscriptPublicationPolicy,
  ProposedManuscriptAcknowledgement,
  SaveManuscriptAttributionInput,
} from "@trend/shared-types";

export interface AttributionDraftCarryOver {
  proposedAuthors: SaveManuscriptAttributionInput["proposedAuthors"];
  acknowledgements: ProposedManuscriptAcknowledgement[];
  omittedContributors: Array<{ userId: string; justification: string }>;
  publicationPolicy: ManuscriptPublicationPolicy;
}

export interface AttributionLatexAuthorEntry {
  name: string;
  email?: string;
  affiliation?: string;
  orcid?: string;
  corresponding?: boolean;
}

export interface PendingAttributionLatexProposal {
  projectId: string;
  manuscriptId: string;
  sourceSnapshotId: string;
  authorNames: string[];
  authors?: AttributionLatexAuthorEntry[];
  acknowledgements: Array<{ name: string; contributionSummary: string }>;
  draft: AttributionDraftCarryOver;
  createdAt: number;
}

export interface RestoredAttributionDraft {
  projectId: string;
  manuscriptId: string;
  targetSnapshotId: string;
  draft: AttributionDraftCarryOver;
  insertedAuthors: boolean;
  insertedAcknowledgements: boolean;
  createdAt: number;
}

const TTL_MS = 30 * 60 * 1000;
const ACK_START_MARKER = "% lumigap-acknowledgments:start";
const ACK_END_MARKER = "% lumigap-acknowledgments:end";

function pendingKey(projectId: string, manuscriptId: string) {
  return `lumigap:pending-attribution-latex:${projectId}:${manuscriptId}`;
}

function restoreKey(projectId: string, manuscriptId: string) {
  return `lumigap:restore-attribution-draft:${projectId}:${manuscriptId}`;
}

export function savePendingAttributionLatex(proposal: PendingAttributionLatexProposal): void {
  try {
    sessionStorage.setItem(pendingKey(proposal.projectId, proposal.manuscriptId), JSON.stringify(proposal));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function loadPendingAttributionLatex(
  projectId: string,
  manuscriptId: string,
): PendingAttributionLatexProposal | null {
  try {
    const raw = sessionStorage.getItem(pendingKey(projectId, manuscriptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingAttributionLatexProposal;
    if (
      !parsed ||
      parsed.projectId !== projectId ||
      parsed.manuscriptId !== manuscriptId ||
      Date.now() - (parsed.createdAt ?? 0) > TTL_MS
    ) {
      sessionStorage.removeItem(pendingKey(projectId, manuscriptId));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingAttributionLatex(projectId: string, manuscriptId: string): void {
  try {
    sessionStorage.removeItem(pendingKey(projectId, manuscriptId));
  } catch {
    // Ignore
  }
}

export function saveRestoredAttributionDraft(data: RestoredAttributionDraft): void {
  try {
    sessionStorage.setItem(restoreKey(data.projectId, data.manuscriptId), JSON.stringify(data));
  } catch {
    // Ignore
  }
}

export function peekRestoredAttributionDraft(
  projectId: string,
  manuscriptId: string,
  snapshotId: string,
): RestoredAttributionDraft | null {
  try {
    const key = restoreKey(projectId, manuscriptId);
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RestoredAttributionDraft;
    if (
      !parsed ||
      parsed.projectId !== projectId ||
      parsed.manuscriptId !== manuscriptId ||
      Date.now() - (parsed.createdAt ?? 0) > TTL_MS
    ) {
      sessionStorage.removeItem(key);
      return null;
    }
    if (parsed.targetSnapshotId !== snapshotId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearRestoredAttributionDraft(
  projectId: string,
  manuscriptId: string,
): void {
  try {
    sessionStorage.removeItem(restoreKey(projectId, manuscriptId));
  } catch {
    // Ignore
  }
}

export function consumeRestoredAttributionDraft(
  projectId: string,
  manuscriptId: string,
  snapshotId: string,
): RestoredAttributionDraft | null {
  const parsed = peekRestoredAttributionDraft(projectId, manuscriptId, snapshotId);
  if (!parsed) return null;
  clearRestoredAttributionDraft(projectId, manuscriptId);
  return parsed;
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

function escapeLatexText(value: string): string {
  return value
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([#$%&_{}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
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
  const classMatch = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/.exec(source);
  const rawClass = (classMatch?.[1] ?? "").trim();
  const documentClass: LatexDocumentClass = /^IEEEtran$/i.test(rawClass)
    ? "IEEEtran"
    : /^acmart$/i.test(rawClass)
      ? "acmart"
      : /^llncs$/i.test(rawClass)
        ? "llncs"
        : "article";
  const withoutComments = source.replace(/(?<!\\)%[^\n]*/g, "");
  const hasMaketitle = /\\maketitle\b/.test(withoutComments);
  const isPdfImport =
    /\\LGpage\b|\\LGblock\b|Layout-aware editable reconstruction|Reconstructed layout\./i.test(source);
  const isVietnamese = VIETNAMESE_DIACRITIC_RE.test(withoutComments);
  return { documentClass, hasMaketitle, isPdfImport, isVietnamese };
}

function formatAuthorEntryBody(
  entries: AttributionLatexAuthorEntry[],
  includeContactDetails: boolean,
  documentClass: LatexDocumentClass = "article",
): string {
  if (documentClass === "IEEEtran") {
    return entries
      .map(entry => {
        const name = escapeLatexText(entry.name);
        const nameWithMark = includeContactDetails && entry.corresponding ? `${name}\\textsuperscript{*}` : name;
        if (!includeContactDetails) {
          return `  \\IEEEauthorblockN{${name}}`;
        }
        const affParts: string[] = [];
        if (entry.affiliation) affParts.push(`\\textit{${escapeLatexText(entry.affiliation)}}`);
        if (entry.email) affParts.push(`\\texttt{${escapeLatexText(entry.email)}}`);
        if (entry.orcid) affParts.push(`ORCID: ${escapeLatexText(entry.orcid)}`);
        return affParts.length > 0
          ? `  \\IEEEauthorblockN{${nameWithMark}}\n  \\IEEEauthorblockA{${affParts.join(" \\\\ ")}}`
          : `  \\IEEEauthorblockN{${nameWithMark}}`;
      })
      .join("\n  \\and\n");
  }

  if (documentClass === "llncs" || !includeContactDetails) {
    return entries.map(entry => escapeLatexText(entry.name)).join(" \\and ");
  }

  // Clean academic `article` format: keep the author line crisp (name + italic affiliation),
  // and place email / corresponding author / ORCID cleanly in the page footnote via \thanks{...}.
  return entries
    .map(entry => {
      const escapedName = escapeLatexText(entry.name);
      const thanksParts: string[] = [];
      if (entry.corresponding && entry.email) {
        thanksParts.push(`Corresponding author: \\texttt{${escapeLatexText(entry.email)}}`);
      } else if (entry.corresponding) {
        thanksParts.push("Corresponding author");
      } else if (entry.email) {
        thanksParts.push(`\\texttt{${escapeLatexText(entry.email)}}`);
      }
      if (entry.orcid) {
        thanksParts.push(`ORCID: ${escapeLatexText(entry.orcid)}`);
      }
      const thanksNote = thanksParts.length > 0 ? `\\thanks{${thanksParts.join("; ")}}` : "";
      const firstLine = `${escapedName}${thanksNote}`;
      if (entry.affiliation) {
        return `  ${firstLine}\\\\ {\\small\\textit{${escapeLatexText(entry.affiliation)}}}`;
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
        const lines = [`\\author{${escapeLatexText(entry.name)}}`];
        if (includeContactDetails && entry.orcid) {
          lines.push(`\\orcid{${escapeLatexText(entry.orcid)}}`);
        }
        if (includeContactDetails && entry.affiliation) {
          lines.push(`\\affiliation{\\institution{${escapeLatexText(entry.affiliation)}}}`);
        }
        if (includeContactDetails && entry.email) {
          lines.push(`\\email{${escapeLatexText(entry.email)}}`);
        }
        return lines.join("\n");
      })
      .join("\n");
  }
  const body = formatAuthorEntryBody(entries, includeContactDetails, documentClass);
  const multiline = body.includes("\n");
  return multiline ? `\\author{\n${body}\n}` : `\\author{${body}}`;
}

function formatSingleAcknowledgementSentence(
  entry: { name: string; contributionSummary: string },
  isVietnamese: boolean,
): string {
  const name = escapeLatexText(entry.name);
  const rawSummary = entry.contributionSummary.trim().replace(/[.。]+$/, "");
  if (!rawSummary) {
    return isVietnamese
      ? `Nhóm tác giả xin cảm ơn ${name} đã hỗ trợ nghiên cứu này.`
      : `We thank ${name} for their support.`;
  }
  const summary = escapeLatexText(rawSummary);
  if (isVietnamese) {
    if (/^(?:c[aả]m\s+[ơơ]n|xin\s+c[aả]m\s+[ơơ]n|thank|we\s+thank)/i.test(rawSummary)) {
      return `Nhóm tác giả xin gửi lời cảm ơn đến ${name}: ${summary}.`;
    }
    if (/^(?:đã|hỗ\s+trợ|góp\s+ý|đóng\s+góp|hướng\s+dẫn|cung\s+cấp|tham\s+gia|phản\s+biện)(?=\s|$)/i.test(rawSummary)) {
      const normalized = /^đã(?=\s|$)/i.test(rawSummary) ? summary : `đã ${summary}`;
      return `Nhóm tác giả xin cảm ơn ${name} ${normalized}.`;
    }
    return `Nhóm tác giả xin cảm ơn ${name} về ${summary}.`;
  }
  if (/^(?:thank|we\s+thank|the\s+authors\s+thank)\b/i.test(rawSummary)) {
    return `We thank ${name}: ${summary}.`;
  }
  const cleanEn = rawSummary
    .replace(/^for\s+/i, "")
    .replace(/^your\b/i, "their");
  return `We thank ${name} for ${escapeLatexText(cleanEn)}.`;
}

export function formatAcknowledgementsLatexSnippet(
  acknowledgements: Array<{ name: string; contributionSummary: string }>,
  options?: { language?: "vi" | "en" },
): string {
  const validAcks = acknowledgements
    .map(a => ({ name: a.name.trim(), contributionSummary: a.contributionSummary.trim() }))
    .filter(a => a.name.length > 0);
  if (validAcks.length === 0) return "";
  const isVietnamese =
    options?.language === "vi" ||
    (options?.language !== "en" &&
      validAcks.some(a => VIETNAMESE_DIACRITIC_RE.test(a.contributionSummary)));
  const heading = isVietnamese ? "\\section*{Lời cảm ơn}" : "\\section*{Acknowledgments}";
  const ackBody = validAcks
    .map(a => formatSingleAcknowledgementSentence(a, isVietnamese))
    .join(" ");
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

export function applyAttributionToLatexClient(
  source: string,
  options: {
    includeAuthors: boolean;
    authorNames: string[];
    authors?: AttributionLatexAuthorEntry[];
    includeAuthorContactDetails?: boolean;
    includeAcknowledgements: boolean;
    acknowledgements: Array<{ name: string; contributionSummary: string }>;
    customAcknowledgementsBlock?: string;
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
    const match = authorRegex.exec(next);
    if (match) {
      const openIdx = match.index + match[0].length - 1;
      const extracted = extractBalancedBraceArg(next, openIdx);
      if (extracted) {
        if (traits.documentClass === "acmart") {
          // Replace the full contiguous block of \author / \affiliation / \email macros.
          let blockEnd = extracted.endIndex + 1;
          const tailMacroRe = /^\s*\\(?:author|affiliation|email|orcid)\s*(?:\[[^\]]*\])?\s*\{/;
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
      const titleMatch = /\\title\s*(?:\[[^\]]*\])?\s*\{/.exec(next);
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
      const beginDoc = next.indexOf("\\begin{document}");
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
    ? options.customAcknowledgementsBlock?.trim()
      ? wrapManagedAcknowledgementsBlock(options.customAcknowledgementsBlock)
      : formatAcknowledgementsLatexSnippet(options.acknowledgements, {
          language: options.language ?? (traits.isVietnamese ? "vi" : undefined),
        })
    : "";
  if (ackBlock) {
    const startIdx = next.indexOf(ACK_START_MARKER);
    const endIdx = next.indexOf(ACK_END_MARKER);
    if (startIdx >= 0 && endIdx > startIdx) {
      next = next.slice(0, startIdx) + ackBlock + next.slice(endIdx + ACK_END_MARKER.length);
      updatedAcknowledgements = true;
      ackMode = "replace";
      if (focusCharIndex < 0) focusCharIndex = startIdx;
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
        const prefix = next.slice(0, insertAt).trimEnd();
        next = `${prefix}\n\n${ackBlock}\n\n${next.slice(insertAt)}`;
        if (focusCharIndex < 0) focusCharIndex = prefix.length + 2;
      } else {
        const prefix = next.trimEnd();
        next = `${prefix}\n\n${ackBlock}\n`;
        if (focusCharIndex < 0) focusCharIndex = prefix.length + 2;
      }
      updatedAcknowledgements = true;
      ackMode = "insert";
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

function stripDiacritics(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, ch => (ch === "đ" ? "d" : "D"));
}

export function normalizePersonName(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
  const base = normalizePersonName(withoutParens || value);
  if (!base) return [];
  const raw = base.split(" ").filter(Boolean);
  let start = 0;
  while (start < raw.length - 1 && HONORIFIC_TOKENS.has(raw[start]!)) {
    start += 1;
  }
  const stripped = raw.slice(start);
  return stripped.filter((token, idx) => token.length > 1 || idx === 0 || idx === stripped.length - 1);
}

/** Mirrors the backend name matching used for \author{...} reconciliation. */
export function personNamesMatch(a: string, b: string): boolean {
  const na = normalizePersonName(a);
  const nb = normalizePersonName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const ta = normalizePersonTokens(a);
  const tb = normalizePersonTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;

  if (ta.length === tb.length && ta.every(t => tb.includes(t)) && tb.every(t => ta.includes(t))) {
    return true;
  }
  if (ta.length !== tb.length) {
    const shorter = ta.length < tb.length ? ta : tb;
    const longer = ta.length < tb.length ? tb : ta;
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
 * Extracts the sentence from the manuscript's LaTeX Acknowledgments section that
 * mentions `name` (by normalized name tokens), or returns "" when absent.
 */
export function extractAcknowledgementExcerptForPerson(
  acknowledgementsText: string,
  name: string,
): string {
  const raw = acknowledgementsText.trim();
  if (!raw) return "";
  const tokens = normalizePersonTokens(name);
  if (tokens.length === 0) return "";
  const normAll = normalizePersonName(raw);
  if (!tokens.every(t => ` ${normAll} `.includes(` ${t} `))) {
    return "";
  }
  const sentences = raw
    .split(/(?<=[.!?])\s+|\n+/)
    .map(s => s.trim())
    .filter(Boolean);
  const matchingSentence = sentences.find(sentence => {
    const normSentence = normalizePersonName(sentence);
    return tokens.every(t => ` ${normSentence} `.includes(` ${t} `));
  });
  return (matchingSentence ?? raw).slice(0, 300);
}

export interface DraftLatexSyncResult {
  /** False when the snapshot's LaTeX could not be inspected (skip the check). */
  known: boolean;
  doubleBlind: boolean;
  authorsInSync: boolean;
  missingAuthors: string[];
  extraLatexAuthors: string[];
  orderMatches: boolean;
  acknowledgementsInSync: boolean;
  missingAcknowledgements: string[];
}

/**
 * Compares the unsaved draft (authors + acknowledged names) with what the LaTeX
 * source of the snapshot actually contains, so Save can only be used once the
 * paper itself reflects the declaration.
 */
export function evaluateDraftLatexSync(
  latex: { available: boolean; authorMacroFound: boolean; authors: string[]; doubleBlind: boolean; acknowledgementsText: string } | undefined,
  draftAuthorNames: string[],
  draftAcknowledgementNames: string[],
): DraftLatexSyncResult {
  if (!latex || !latex.available) {
    return {
      known: false,
      doubleBlind: false,
      authorsInSync: true,
      missingAuthors: [],
      extraLatexAuthors: [],
      orderMatches: true,
      acknowledgementsInSync: true,
      missingAcknowledgements: [],
    };
  }
  const declared = draftAuthorNames.map(n => n.trim()).filter(Boolean);
  let authorsInSync = true;
  let orderMatches = true;
  const missingAuthors: string[] = [];
  let extraLatexAuthors: string[] = [];
  if (!latex.doubleBlind) {
    const used = new Set<number>();
    const matchedOrder: number[] = [];
    for (const name of declared) {
      const idx = latex.authors.findIndex((ext, i) => !used.has(i) && personNamesMatch(name, ext));
      if (idx >= 0) {
        used.add(idx);
        matchedOrder.push(idx);
      } else {
        missingAuthors.push(name);
      }
    }
    extraLatexAuthors = latex.authors.filter((_, i) => !used.has(i));
    orderMatches = matchedOrder.every((value, i) => i === 0 || value > matchedOrder[i - 1]!);
    authorsInSync = missingAuthors.length === 0 && extraLatexAuthors.length === 0 && orderMatches;
  }
  const ackText = normalizePersonName(latex.acknowledgementsText);
  const missingAcknowledgements = draftAcknowledgementNames
    .map(n => n.trim())
    .filter(Boolean)
    .filter(name => {
      const tokens = normalizePersonTokens(name);
      if (tokens.length === 0) return false;
      return !tokens.every(t => ` ${ackText} `.includes(` ${t} `));
    });
  return {
    known: true,
    doubleBlind: latex.doubleBlind,
    authorsInSync,
    missingAuthors,
    extraLatexAuthors,
    orderMatches,
    acknowledgementsInSync: missingAcknowledgements.length === 0,
    missingAcknowledgements,
  };
}
