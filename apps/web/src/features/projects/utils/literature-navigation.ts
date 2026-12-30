import type { ScreeningPaperRow } from "@trend/shared-types";

export type PrimaryLiteratureTab = "my-work" | "queue" | "library" | "analysis";

export type LiteratureView =
  | "my-work"
  | "queue"
  | "my-proposals"
  | "screening"
  | "library"
  | "paper-analysis"
  | "clusters"
  | "evidence"
  | "organize";

export const PRIMARY_LITERATURE_VIEW_MAP: Record<string, PrimaryLiteratureTab> = {
  "my-work": "my-work",
  "queue": "queue",
  "my-proposals": "queue",
  "screening": "queue",
  "library": "library",
  "paper-analysis": "analysis",
  "clusters": "analysis",
  "organize": "library",
  "evidence": "my-work",
};


export function isSelectedForPaperAnalysis({ evidenceSummary }: Pick<ScreeningPaperRow, "evidenceSummary">): boolean {
  return evidenceSummary?.eligible === true;
}

/** A previous extraction remains readable after re-screening, but is not permission to create another. */
export function paperEvidenceAccess(paper: Pick<ScreeningPaperRow, "round" | "evidenceSummary">, readOnly: boolean) {
  const { round, evidenceSummary } = paper;
  const eligible = evidenceSummary?.eligible ?? Boolean(
    round && !round.legacyNeedsAudit && round.extractionReady !== false &&
    (round.publishedResult?.status ?? round.finalDecision?.decision ?? round.status) === "INCLUDED",
  );
  return {
    eligible,
    canView: eligible || (evidenceSummary?.extractionCount ?? 0) > 0,
    canExtract: eligible && !readOnly,
  };
}

export function buildPaperAnalysisParams(current: URLSearchParams, paperId: string): URLSearchParams {
  const next = buildEvidenceParams(current, { surface: "papers", createForPaperId: paperId, from: "paper-analysis" });
  next.set("view", "paper-analysis");
  for (const key of ["compare", "layout", "evidenceStatus", "evidenceFilter"]) next.delete(key);
  return next;
}

export function isProjectResearchAnalysisView(view: string): view is "matrix" | "limitations" {
  return view === "matrix" || view === "limitations";
}

export function resolvePrimaryLiteratureTab(view: string | null | undefined): PrimaryLiteratureTab {
  if (!view) return "my-work";
  return PRIMARY_LITERATURE_VIEW_MAP[view] ?? "my-work";
}

export function buildLiteratureViewParams(current: URLSearchParams, nextView: string): URLSearchParams {
  const next = new URLSearchParams(current);
  if (isProjectResearchAnalysisView(nextView)) {
    next.set("tab", "gaps");
    next.set("research", nextView);
    next.delete("view");
  } else {
    next.set("view", nextView);
  }
  next.delete("paper");
  next.delete("round");
  next.delete("section");
  next.delete("source");
  next.delete("extract");
  next.delete("evidence");
  next.delete("from");
  next.delete("automaticTask");
  next.delete("taskReturn");
  next.delete("workTab");
  if (nextView !== "library") {
    next.delete("status");
  }
  if (nextView !== "clusters") {
    next.delete("compare");
  }
  return next;
}

export function buildAcceptedPapersParams(current: URLSearchParams): URLSearchParams {
  const next = buildLiteratureViewParams(current, "my-work");
  next.set("tab", "papers");
  next.delete("research");
  next.set("workTab", "ACCEPTED");
  return next;
}

export interface EvidenceNavigationOptions {
  /** Focus an existing paper's extractions without opening the create editor. */
  paperId?: string;
  /** Focus a specific ProjectEvidenceItem by ID. */
  evidenceId?: string;
  /** Open the create-extraction editor for this paperId (callers must gate with !readOnly). */
  createForPaperId?: string;
  /** Return destination view (e.g. "my-work", "library", "clusters", "matrix"). */
  from?: string;
  /** Target workspace surface: "papers" (default, ?tab=papers&view=evidence) or "gaps" (?tab=gaps&research=evidence). */
  surface?: "papers" | "gaps";
}

/**
 * Canonical URL builder for Evidence Workspace navigation.
 * Explicitly separates:
 * - `paper`: focus paper & view existing extractions
 * - `evidence`: focus specific evidence item
 * - `extract`: open create-extraction editor for a paper
 * - `from`: return destination view
 */
export function buildEvidenceParams(
  current: URLSearchParams | undefined,
  options: EvidenceNavigationOptions,
): URLSearchParams {
  const next = new URLSearchParams(current ?? undefined);
  next.delete("source");
  next.delete("round");
  next.delete("section");
  next.delete("paper");
  next.delete("evidence");
  next.delete("extract");
  next.delete("from");
  next.delete("status");
  next.delete("automaticTask");
  next.delete("taskReturn");
  next.delete("workTab");
  if (options.surface === "gaps") {
    next.set("tab", "gaps");
    next.set("research", "evidence");
    next.delete("view");
  } else {
    next.set("tab", "papers");
    next.set("view", "evidence");
    next.delete("research");
  }
  if (options.evidenceId) {
    next.set("evidence", options.evidenceId);
  } else if (options.createForPaperId) {
    next.set("extract", options.createForPaperId);
    next.set("paper", options.createForPaperId);
  } else if (options.paperId) {
    next.set("paper", options.paperId);
  }
  if (options.from) {
    next.set("from", options.from);
  }
  return next;
}

export function buildEvidenceHref(projectId: string, options: EvidenceNavigationOptions): string {
  const params = buildEvidenceParams(undefined, options);
  return `/projects/${encodeURIComponent(projectId)}?${params.toString()}`;
}

export function buildLibraryHref(
  projectId: string,
  options?: { status?: string; sourceId?: string },
): string {
  const params = new URLSearchParams({ tab: "papers", view: "library" });
  if (options?.status) params.set("status", options.status);
  if (options?.sourceId) params.set("source", options.sourceId);
  return `/projects/${encodeURIComponent(projectId)}?${params.toString()}`;
}

export type EvidenceIntentStatus = "NOT_STARTED" | "AI_SUGGESTED" | "IN_PROGRESS" | "COMPLETED";

/**
 * Resolve exact navigation intent for a paper's evidence action:
 * - NOT_STARTED / IN_PROGRESS / AI_SUGGESTED (writable) → open 2-column reading & extraction workspace
 * - COMPLETED / readOnly → focus existing paper extractions (no auto-create)
 */
export function buildPaperEvidenceIntent(
  paperId: string,
  status: EvidenceIntentStatus | undefined,
  readOnly: boolean,
  from?: string,
  surface: "papers" | "gaps" = "papers",
): EvidenceNavigationOptions {
  if (!readOnly && status !== "COMPLETED") {
    return { createForPaperId: paperId, from, surface };
  }
  return { paperId, from, surface };
}
