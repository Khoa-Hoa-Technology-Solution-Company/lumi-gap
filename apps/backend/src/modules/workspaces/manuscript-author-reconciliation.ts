import { extractAcknowledgementExcerptForPerson, personNamesMatch, applyManuscriptAttribution, isAnonymousAuthorLabel, extractAuthorsFromLatex, extractAcknowledgementsText, resolveAuthorSources, readLatexAuthorEntries } from "@trend/shared-types";
import type {
  ManuscriptAuthorReconciliation,
  ProposedManuscriptAuthor,
} from "@trend/shared-types";

interface SnapshotManifestFile {
  id?: string;
  path?: string;
  text?: string;
  content?: string;
}

function snapshotSource(manifest: unknown) {
  const data = manifest as { files?: SnapshotManifestFile[]; mainFileId?: string } | null;
  const files = (Array.isArray(data?.files) ? data.files : [])
    .filter(file => typeof (file.text ?? file.content) === "string" && (!file.path || /\.tex$/i.test(file.path)))
    .map(file => ({ id: file.id, path: file.path ?? "", text: file.text ?? file.content ?? "" }));
  const main = data?.mainFileId && files.find(file => file.id === data.mainFileId);
  if (main && main.path && files.every(file => file.path)) {
    const source = resolveAuthorSources(main, files);
    if (!source.ambiguous) return source.combined;
  }
  // Legacy manifests and non-static templates still need the conservative full scan.
  return files.map(file => file.text).join("\n\n");
}

export interface SnapshotLatexAttribution {
  /** False when the snapshot has no LaTeX text to inspect. */
  available: boolean;
  authorMacroFound: boolean;
  /** Author names in \author{...} in source order (not deduplicated). */
  authors: string[];
  authorEntries?: ReturnType<typeof readLatexAuthorEntries>;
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
  const combinedLatex = snapshotSource(manifest);
  if (!combinedLatex.trim()) {
    return { available: false, authorMacroFound: false, authors: [], doubleBlind: false, acknowledgementsText: "" };
  }
  const { allNames, doubleBlindDetected, foundAuthorMacro } = extractAuthorsFromLatex(combinedLatex);
  return {
    available: true,
    authorMacroFound: foundAuthorMacro,
    authors: allNames.slice(0, 100),
    authorEntries: readLatexAuthorEntries(combinedLatex).slice(0, 100),
    doubleBlind: doubleBlindDetected,
    acknowledgementsText: extractAcknowledgementsText(combinedLatex),
  };
}

export function acknowledgementMentionsPerson(acknowledgementsText: string, name: string): boolean {
  return !!extractAcknowledgementExcerptForPerson(acknowledgementsText, name);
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
  const { manifest, proposedAuthors } = params;
  const combinedLatex = snapshotSource(manifest);

  const { allNames, extractedNames, doubleBlindDetected, foundAuthorMacro } = extractAuthorsFromLatex(combinedLatex);
  const anonymous = params.doubleBlindPolicy ?? doubleBlindDetected;
  // Templates can suppress a real byline at render time. If present it must still agree with the declaration.
  if (anonymous && extractedNames.every(isAnonymousAuthorLabel)) {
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
  let orderMatches = true;
  let previousIndex = -1;
  const missingDeclaredAuthors: string[] = [];

  for (const author of proposedAuthors) {
    const publicationName = author.displayName?.trim() || author.name?.trim() || "";
    const matchIndex = allNames.findIndex(
      (ext, idx) => !matchedExtractedIndices.has(idx) && personNamesMatch(publicationName, ext),
    );
    if (matchIndex >= 0) {
      if (matchIndex < previousIndex) orderMatches = false;
      previousIndex = matchIndex;
      matchedExtractedIndices.add(matchIndex);
    } else {
      missingDeclaredAuthors.push(author.displayName || author.name || author.userId);
    }
  }

  const unlistedManuscriptAuthors = allNames.filter((_, idx) => !matchedExtractedIndices.has(idx));

  if (orderMatches && missingDeclaredAuthors.length === 0 && unlistedManuscriptAuthors.length === 0) {
    return {
      status: anonymous ? "DOUBLE_BLIND_CONFIRMED" : "MATCHED",
      doubleBlind: anonymous,
      extractedAuthors: extractedNames,
      missingDeclaredAuthors: [],
      unlistedManuscriptAuthors: [],
      summary: `All ${proposedAuthors.length} declared author(s) match the LaTeX manuscript author list.`,
    };
  }

  const parts: string[] = [];
  if (!orderMatches) parts.push("Author order differs from the declaration");
  if (missingDeclaredAuthors.length > 0) {
    parts.push(`Missing from LaTeX \\author{}: ${missingDeclaredAuthors.join(", ")}`);
  }
  if (unlistedManuscriptAuthors.length > 0) {
    parts.push(`Listed in LaTeX but not declared in Attribution: ${unlistedManuscriptAuthors.join(", ")}`);
  }

  return {
    status: "MISMATCH",
    doubleBlind: anonymous,
    extractedAuthors: extractedNames,
    missingDeclaredAuthors,
    unlistedManuscriptAuthors,
    summary: parts.join(". "),
  };
}

export function applyAttributionToLatexSource(
  source: string,
  input: {
    authorNames: string[];
    acknowledgements?: Array<{ name: string; contributionSummary: string }>;
  },
) {
  return applyManuscriptAttribution(source, {
    includeAuthors: true, authorNames: input.authorNames,
    includeAcknowledgements: true, acknowledgements: input.acknowledgements ?? [],
  });
}
