import { extractAcknowledgementExcerptForPerson, isAnonymousAuthorLabel, personNamesMatch } from "@trend/shared-types";
import type { AttributionLatexAuthorEntry, ManuscriptAttributionDraft } from "@trend/shared-types";

export type AttributionDraftCarryOver = ManuscriptAttributionDraft;

export {
  extractAcknowledgementExcerptForPerson, normalizePersonName, personNamesMatch,
  type AttributionLatexAuthorEntry, type LatexDocumentClass, type LatexLayoutTraits,
  applyManuscriptAttribution as applyAttributionToLatexClient,
  detectLatexLayoutTraits, formatAcknowledgementsLatexSnippet, formatAuthorLatexSnippet,
  wrapManagedAcknowledgementsBlock,
} from "@trend/shared-types";

export interface PendingAttributionLatexProposal {
  /** Already previewed in the editor. Restore the review action only for this owner. */
  preparedBy?: string;
  projectId: string;
  manuscriptId: string;
  sourceSnapshotId: string;
  authorNames: string[];
  authors?: Array<AttributionLatexAuthorEntry & { userId?: string }>;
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
  anonymous = latex?.doubleBlind ?? false,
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
  if (latex.authorMacroFound && !(anonymous && latex.authors.every(isAnonymousAuthorLabel))) {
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
  const missingAcknowledgements = anonymous ? [] : draftAcknowledgementNames
    .map(n => n.trim())
    .filter(name => name && !extractAcknowledgementExcerptForPerson(latex.acknowledgementsText, name));
  return {
    known: true,
    doubleBlind: anonymous,
    authorsInSync,
    missingAuthors,
    extraLatexAuthors,
    orderMatches,
    acknowledgementsInSync: missingAcknowledgements.length === 0,
    missingAcknowledgements,
  };
}
