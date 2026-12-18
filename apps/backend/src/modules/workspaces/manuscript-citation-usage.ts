import type { WorkspaceContext } from "../projects/workspace-access.js";
import { loadManuscriptGovernanceMap } from "./manuscript-governance.js";
import { citationKey, sourceText } from "./manuscript-source.js";

export interface ManuscriptCitationPresence {
  citationKey: string;
  inBib: boolean;
  citedInTex: boolean;
  nociteOnly: boolean;
}

export interface PaperManuscriptUsageItem {
  id: string;
  title: string;
  citationKey: string;
  inBib: boolean;
  citedInTex: boolean;
  nociteOnly?: boolean;
}

export interface PaperManuscriptUsageSummary {
  citedInManuscripts: PaperManuscriptUsageItem[];
  manuscriptCitationCount: number;
  bibliographyManuscriptCount: number;
}

/**
 * Strip unescaped LaTeX `%` line comments while preserving escaped `\%`.
 */
export function stripLatexComments(tex: string): string {
  return tex
    .split(/\r?\n/)
    .map(line => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "%") {
          let backslashes = 0;
          for (let j = i - 1; j >= 0 && line[j] === "\\"; j--) backslashes++;
          if (backslashes % 2 === 0) return line.slice(0, i);
        }
      }
      return line;
    })
    .join("\n");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Determine how a paper appears in a manuscript:
 * - `inBib`: has `% lumigap-paper:<paperId>` marker or `@type{key,` entry in `.bib`.
 * - `citedInTex`: referenced by an active in-text citation command (excluding `\nocite` and `%` comments).
 * - `nociteOnly`: referenced only by `\nocite{...}` without an active in-text citation.
 */
export function analyzePaperCitationInManuscript(
  bibText: string,
  texText: string,
  paperId: string,
  fallbackKey: string,
): ManuscriptCitationPresence {
  const marker = `% lumigap-paper:${paperId}`;
  const markerIdx = bibText.indexOf(marker);
  const retainedKey =
    markerIdx >= 0
      ? bibText.slice(markerIdx + marker.length).match(/^\s*@[A-Za-z]+\s*\{\s*([A-Za-z0-9_:.-]+)\s*,/)?.[1]
      : undefined;
  const resolvedKey = retainedKey ?? fallbackKey;
  const keyEscaped = escapeRegExp(resolvedKey);
  const inBib =
    markerIdx >= 0 ||
    new RegExp(`@[A-Za-z]+\\s*\\{\\s*${keyEscaped}\\s*,`).test(bibText);

  const cleanTex = stripLatexComments(texText);
  const citeRegex = /\\([A-Za-z]*cite[A-Za-z]*)\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]*)\}/gi;
  let citedInTex = false;
  let hasNocite = false;
  for (const match of cleanTex.matchAll(citeRegex)) {
    const commandName = (match[1] ?? "").toLowerCase();
    const keys = (match[2] ?? "")
      .split(",")
      .map(k => k.trim())
      .filter(Boolean);
    if (!keys.includes(resolvedKey)) continue;
    if (commandName === "nocite") {
      hasNocite = true;
    } else {
      citedInTex = true;
      break;
    }
  }

  return {
    citationKey: resolvedKey,
    inBib,
    citedInTex,
    nociteOnly: !citedInTex && hasNocite,
  };
}

/**
 * Batch-project accurate manuscript citation vs bibliography usage for a set of project papers.
 * Uses a single query for drafts + a single query for `.bib`/`.tex` files (no N+1).
 */
export async function batchProjectManuscriptUsage(
  c: WorkspaceContext,
  papers: Array<{ id: string; publicationYear: number | null; authors: string[] }>,
): Promise<Map<string, PaperManuscriptUsageSummary>> {
  const result = new Map<string, PaperManuscriptUsageSummary>();
  if (
    !c.role ||
    !papers.length ||
    typeof c.tx.draftWorkspace?.findMany !== "function" ||
    typeof c.tx.manuscriptFile?.findMany !== "function"
  ) {
    return result;
  }

  const projectDrafts = await c.tx.draftWorkspace.findMany({
    where: { projectId: c.project.id, writingMode: "LATEX", deletedAt: null },
    select: { id: true, name: true, createdById: true, archivedAt: true, deletedAt: true },
    take: 50,
  });
  if (!projectDrafts.length) return result;

  const govMap = await loadManuscriptGovernanceMap(c.tx, c.project, c.actorId, c.role, projectDrafts);
  const readableDrafts = projectDrafts.filter(
    d => c.role === "OWNER" || d.createdById === c.actorId || govMap.get(d.id)?.governance.ownershipScope === "COLLABORATIVE",
  );
  if (!readableDrafts.length) return result;

  const manuscriptFiles = await c.tx.manuscriptFile.findMany({
    where: { workspaceId: { in: readableDrafts.map(d => d.id) }, deletedAt: null, kind: "TEXT" },
    select: { workspaceId: true, path: true, crdtState: true },
  });

  const draftBuffers = new Map<string, { bibText: string; texText: string }>();
  for (const draft of readableDrafts) {
    const bibParts: string[] = [];
    const texParts: string[] = [];
    for (const mf of manuscriptFiles) {
      if (mf.workspaceId !== draft.id || !mf.crdtState) continue;
      if (mf.path.endsWith(".bib")) bibParts.push(sourceText(mf.crdtState));
      else if (mf.path.endsWith(".tex")) texParts.push(sourceText(mf.crdtState));
    }
    draftBuffers.set(draft.id, { bibText: bibParts.join("\n"), texText: texParts.join("\n") });
  }

  for (const p of papers) {
    const defaultKey = citationKey({ id: p.id, publicationYear: p.publicationYear ?? 0 }, p.authors);
    const items: PaperManuscriptUsageItem[] = [];
    let citedCount = 0;
    let bibOnlyCount = 0;
    for (const draft of readableDrafts) {
      const buf = draftBuffers.get(draft.id);
      if (!buf) continue;
      const presence = analyzePaperCitationInManuscript(buf.bibText, buf.texText, p.id, defaultKey);
      if (presence.citedInTex || presence.inBib) {
        items.push({
          id: draft.id,
          title: draft.name,
          citationKey: presence.citationKey,
          inBib: presence.inBib,
          citedInTex: presence.citedInTex,
          ...(presence.nociteOnly ? { nociteOnly: true } : {}),
        });
        if (presence.citedInTex) citedCount++;
        else if (presence.inBib) bibOnlyCount++;
      }
    }
    if (items.length) {
      items.sort((a, b) => Number(b.citedInTex) - Number(a.citedInTex) || a.title.localeCompare(b.title));
      result.set(p.id, {
        citedInManuscripts: items,
        manuscriptCitationCount: citedCount,
        bibliographyManuscriptCount: bibOnlyCount,
      });
    }
  }

  return result;
}
