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

export function consumeRestoredAttributionDraft(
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
    sessionStorage.removeItem(key);
    return parsed;
  } catch {
    return null;
  }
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
            corresponding: Boolean(item.corresponding),
          },
    )
    .filter(entry => entry.name.length > 0);
}

function formatAuthorEntryBody(
  entries: AttributionLatexAuthorEntry[],
  includeContactDetails: boolean,
): string {
  return entries
    .map(entry => {
      const escapedName = escapeLatexText(entry.name);
      if (!includeContactDetails) return escapedName;
      const lines: string[] = [
        entry.corresponding ? `${escapedName}\\thanks{Corresponding author}` : escapedName,
      ];
      if (entry.affiliation) lines.push(`{\\small ${escapeLatexText(entry.affiliation)}}`);
      if (entry.email) lines.push(`{\\small \\texttt{${escapeLatexText(entry.email)}}}`);
      return lines.join("\\\\ ");
    })
    .join(" \\and ");
}

export function formatAuthorLatexSnippet(
  authors: string[] | AttributionLatexAuthorEntry[],
  includeContactDetails = false,
): string {
  const entries = normalizeAuthorEntries(authors);
  if (entries.length === 0) return "";
  return `\\author{${formatAuthorEntryBody(entries, includeContactDetails)}}`;
}

export function formatAcknowledgementsLatexSnippet(
  acknowledgements: Array<{ name: string; contributionSummary: string }>,
): string {
  const validAcks = acknowledgements
    .map(a => ({ name: a.name.trim(), contributionSummary: a.contributionSummary.trim() }))
    .filter(a => a.name.length > 0);
  if (validAcks.length === 0) return "";
  const ackBody = validAcks
    .map(a =>
      a.contributionSummary
        ? `We thank ${escapeLatexText(a.name)} for ${escapeLatexText(a.contributionSummary)}.`
        : `We thank ${escapeLatexText(a.name)} for their support.`,
    )
    .join(" ");
  return `${ACK_START_MARKER}\n\\section*{Acknowledgments}\n${ackBody}\n${ACK_END_MARKER}`;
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

  const authorEntries = options.includeAuthors
    ? normalizeAuthorEntries(options.authors?.length ? options.authors : options.authorNames)
    : [];
  if (authorEntries.length > 0) {
    const authorBody = formatAuthorEntryBody(authorEntries, Boolean(options.includeAuthorContactDetails));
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
    ? formatAcknowledgementsLatexSnippet(options.acknowledgements)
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

/** Mirrors the backend name matching used for \author{...} reconciliation. */
export function personNamesMatch(a: string, b: string): boolean {
  const na = normalizePersonName(a);
  const nb = normalizePersonName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = na.split(" ").filter(t => t.length > 1);
  const tb = nb.split(" ").filter(t => t.length > 1);
  if (ta.length === 0 || tb.length === 0) return false;
  if (ta.length === tb.length && ta.every(t => tb.includes(t))) return true;
  const overlap = ta.filter(t => tb.includes(t));
  return overlap.length >= Math.min(2, ta.length) && overlap.length >= Math.ceil(ta.length * 0.6);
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
      const tokens = normalizePersonName(name).split(" ").filter(t => t.length > 1);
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
