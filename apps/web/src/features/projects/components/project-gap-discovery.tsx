import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { ArrowUpRight, Coins, Compass, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import type { GapAnalysisResult, ProjectGapDiscoveryResult } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useAnalyzeGap, useGapAnalysisStatus } from "@/features/gaps/hooks/use-gaps";
import { useI18n } from "@/i18n";
import { researchApi } from "../api/project-research.api";
import { useResearchResource } from "../hooks/use-project-research";
import { WorkspaceError, WorkspaceLoading, WorkspacePager } from "./workspace-common";
import { ProjectGapProgress } from "./project-gap-progress";
import "../project-gap-discovery.css";

export function ProjectGapDiscovery({
  projectId,
  defaultTopic = "",
  readOnly = false,
  onAnalysisChange,
}: {
  projectId: string;
  defaultTopic?: string;
  readOnly?: boolean;
  onAnalysisChange?: (analysis: GapAnalysisResult | null) => void;
}) {
  const { t } = useI18n();
  const client = useQueryClient();
  const overview = useResearchResource(
    projectId,
    ["discovery"],
    () => researchApi.discovery(projectId),
    true,
    (data) =>
      data?.latestAnalysis?.status === "queued" ||
      data?.latestAnalysis?.status === "analyzing"
  );
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [editingAnalysisId, setEditingAnalysisId] = useState<string | null>(null);
  const selectorId = useId();
  const query = useDebouncedValue(search, 250);
  const topic = defaultTopic.trim().length >= 3 ? defaultTopic.slice(0, 200) : "Research gaps";
  const papers = useResearchResource(
    projectId,
    ["discovery-papers", page, query],
    () => researchApi.library(projectId, { state: "INCLUDED", page, pageSize: 50, q: query })
  );
  const [selection, setSelection] = useState<Map<string, string> | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const analyze = useAnalyzeGap();
  const run = useGapAnalysisStatus(runId);
  const lastFinished = useRef<string | null>(null);
  const wasRunningRef = useRef(false);
  const sharedLatest = overview.data?.latestAnalysis;
  const latest =
    sharedLatest && run.data && sharedLatest.id !== run.data.id && sharedLatest.createdAt > run.data.createdAt
      ? sharedLatest
      : run.data ?? sharedLatest;
  const running =
    latest?.status === "queued" ||
    latest?.status === "analyzing" ||
    Boolean(runId && !run.data && !run.isError);
  const maximum = overview.data?.maxPapers ?? 10;
  const minimum = overview.data?.minPapers ?? 2;
  const eligible = papers.data?.items.filter(
    (paper) => !paper.dataStatus || paper.dataStatus === "active"
  );
  const selected =
    selection ?? new Map(eligible?.slice(0, maximum).map((paper) => [paper.paperId, paper.title]));
  const busy = running || analyze.isPending;
  const analysisPapers = latest?.selectedPaperIds?.length
    ? latest.selectedPaperIds
    : latest?.discovery?.papers.map((paper) => paper.id) ?? [];
  const selectionCollapsed =
    latest?.status === "ready" && editingAnalysisId !== latest.id;
  const selectionChanged =
    latest?.status === "ready" &&
    JSON.stringify([...selected.keys()].sort()) !== JSON.stringify([...analysisPapers].sort());

  const isModal = latest?.status === "ready";
  // Before the first analysis the papers are already chosen (the first included ones), so the screen starts with
  // one card and one button; the full picker opens only when the user wants to change the papers.
  const [pickerOpen, setPickerOpen] = useState(false);
  const showStartCard = !isModal && !pickerOpen && !busy && !overview.isLoading && !overview.isError
    && !papers.isLoading && !papers.isError && (overview.data?.eligibleCount ?? 0) >= minimum;
  // The selection cannot change during a run, so only the progress panel is shown.
  const pickerHidden = selectionCollapsed || showStartCard || busy;
  const tooFewPapers = Boolean(overview.data && overview.data.eligibleCount < minimum);

  useEffect(() => {
    if (!isModal || pickerHidden) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setEditingAnalysisId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModal, pickerHidden]);

  useEffect(() => {
    onAnalysisChange?.(latest ?? null);
  }, [latest, onAnalysisChange]);

  useEffect(() => {
    if (running || analyze.isPending) {
      wasRunningRef.current = true;
    } else if (wasRunningRef.current) {
      if (latest?.status === "ready") {
        wasRunningRef.current = false;
        const count = latest.gapIds?.length ?? 0;
        toast.success(t("Analysis complete"), {
          description: t("{{count}} candidate gaps found", { count }),
        });
        setEditingAnalysisId(null);
      } else if (latest?.status === "failed") {
        wasRunningRef.current = false;
        toast.error(t("Analysis interrupted"), {
          description:
            latest.errorMessage ||
            t("The previous analysis failed. Try again with the selected papers."),
        });
      }
    }
  }, [running, analyze.isPending, latest?.status, latest?.gapIds?.length, latest?.errorMessage, t]);

  const latestId = latest?.id, latestStatus = latest?.status;
  useEffect(() => {
    if (
      !latestId ||
      (latestStatus !== "ready" && latestStatus !== "failed") ||
      lastFinished.current === latestId
    )
      return;
    lastFinished.current = latestId;
    void client.invalidateQueries({ queryKey: ["gaps"] });
    void client.invalidateQueries({ queryKey: ["project-research"] });
    void client.invalidateQueries({ queryKey: ["credits"] });
  }, [latestId, latestStatus, client, projectId]);

  async function start() {
    if (running || analyze.isPending) return;
    try {
      const result = await analyze.mutateAsync({
        projectId,
        topic: topic.trim(),
        projectDiscovery: true,
        evidenceMode: "selected",
        selectedPaperIds: [...selected.keys()],
      });
      setRunId(result.analysisId);
      void overview.refetch();
    } catch {
      /* Keep the selected papers and topic for retry. */
    }
  }

  const errorMessage = isAxiosError(analyze.error)
    ? analyze.error.response?.data?.error?.message
    : undefined;

  function togglePaper(id: string, title: string, checked: boolean) {
    setSelection((current) => {
      const next = new Map(current ?? selected);
      if (checked) {
        if (next.size < maximum) next.set(id, title);
      } else next.delete(id);
      return next;
    });
  }

  const visiblePapers = selectedOnly
    ? [...selected]
        .filter(([, title]) => title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
        .map(
          ([paperId, title]) =>
            eligible?.find((paper) => paper.paperId === paperId) ?? {
              paperId,
              title,
              publicationYear: undefined,
              journalName: undefined,
              authors: undefined,
            }
        )
    : eligible ?? [];

  function changeView(next: boolean) {
    setSelection(new Map(selected));
    setSelectedOnly(next);
    setSearch("");
    setPage(1);
  }

  const actionDisabled =
    readOnly ||
    busy ||
    overview.isLoading ||
    overview.isError ||
    (overview.data?.eligibleCount ?? 0) < minimum ||
    papers.isLoading ||
    papers.isError ||
    selected.size < minimum ||
    selected.size > maximum;

  const startError = analyze.isError && (
    <div role="alert" className="research-notice">
      <p>{errorMessage ?? t("Could not start analysis. Your selection is kept.")}</p>
      <Button
        variant="outline"
        onClick={() => {
          void overview.refetch();
          void papers.refetch();
          analyze.reset();
        }}
      >
        {t("Refresh sources")}
      </Button>
    </div>
  );

  return (
    <section
      className="gap-discovery"
      data-no-i18n
      aria-busy={overview.isLoading}
      aria-label={t("Research gap discovery")}
    >
      <header className="gap-discovery-heading">
        <div>
          <h2>
            <Compass className="h-6 w-6 text-primary" aria-hidden="true" />
            {t("Research Gaps")}
          </h2>
          {isModal && !busy ? (
            <p className="gap-discovery-source-summary" role="status">
              {t("Latest analysis")} · {t("Based on {{count}} analyzed papers", { count: analysisPapers.length })} ·{" "}
              {latest.gapIds.length
                ? t("{{count}} candidate gaps found", { count: latest.gapIds.length })
                : t("No grounded gap found in these papers. Try a different selection.")}
            </p>
          ) : (
            <p>{t("Select papers, analyze and explore research gaps.")}</p>
          )}
        </div>
        {isModal && !busy && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={!selectionCollapsed}
            aria-controls={selectorId}
            onClick={() => setEditingAnalysisId(selectionCollapsed ? latest.id : null)}
          >
            <SlidersHorizontal size={14} className="mr-1.5" aria-hidden="true" />
            {t(selectionCollapsed ? "Change paper selection" : "Hide paper selection")}
          </Button>
        )}
      </header>

      {latest?.analysisMode === "DRAFT" && <p className="screening-notice">Kết quả sơ bộ từ bộ bài nháp — cần kiểm chứng trước khi sử dụng trong nghiên cứu.</p>}
      {busy && (
        <ProjectGapProgress
          analysis={
            !analyze.isPending && (latest?.status === "queued" || latest?.status === "analyzing")
              ? latest
              : null
          }
          selectedCount={selected.size}
          submitting={analyze.isPending}
        />
      )}

      {showStartCard && (
        <div className="gap-discovery-start" role="region" aria-label={t("Analysis setup")}>
          <div>
            <strong>{t("AI compares {{count}} included papers and proposes research gaps linked to their sources.", { count: selected.size })}</strong>
            <p className="research-help">
              {[...selected.values()].slice(0, 3).join(" · ")}
              {selected.size > 3 ? ` · +${selected.size - 3}` : ""}
            </p>
          </div>
          <div className="gap-discovery-start-actions">
            <Button disabled={actionDisabled} onClick={() => void start()}>
              <Sparkles size={16} className="mr-1.5" />
              {t("Find research gaps · 30 credits")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setPickerOpen(true)}>
              <SlidersHorizontal size={14} className="mr-1.5" />
              {t("Change papers")}
            </Button>
          </div>
        </div>
      )}

      <div
        className={isModal ? "gap-discovery-modal-overlay" : undefined}
        hidden={pickerHidden}
        onClick={
          isModal
            ? (event) => {
                if (event.target === event.currentTarget) {
                  setEditingAnalysisId(null);
                }
              }
            : undefined
        }
      >
        <div
          id={selectorId}
          className="gap-discovery-workbench"
          data-modal={isModal}
          hidden={pickerHidden}
          role={isModal ? "dialog" : undefined}
          aria-modal={isModal ? "true" : undefined}
          aria-labelledby={isModal ? "gap-modal-title" : undefined}
        >
          <div className="gap-discovery-library">
            <div className="gap-discovery-library-heading">
              <div>
                <h3 id={isModal ? "gap-modal-title" : undefined}>{t("Choose papers")}</h3>
                <p>
                  {t("Choose {{min}}–{{max}} relevant papers to compare their findings.", {
                    min: minimum,
                    max: maximum,
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link to={`/projects/${projectId}?tab=papers`} className="gap-open-literature-link">
                  <span>{t("Open Literature")}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
                {isModal && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="gap-modal-close-btn"
                    aria-label={t("Close")}
                    onClick={() => setEditingAnalysisId(null)}
                  >
                    <X size={16} />
                  </Button>
                )}
              </div>
            </div>

          {overview.isLoading ? (
            <WorkspaceLoading />
          ) : overview.isError ? (
            <WorkspaceError error={overview.error} retry={() => void overview.refetch()} />
          ) : tooFewPapers ? (
            <div className="gap-discovery-empty" role="status">
              <p>
                {t(
                  "Mark at least {{count}} papers Relevant / Included in Literature, then return here to analyze them.",
                  { count: minimum }
                )}
              </p>
            </div>
          ) : (
            <>
              <div className="gap-discovery-toolbar">
                <div className="gap-discovery-views" role="group" aria-label={t("Paper view")}>
                  <button type="button" aria-pressed={!selectedOnly} onClick={() => changeView(false)}>
                    {t("Relevant papers")}
                    <span>{overview.data?.eligibleCount}</span>
                  </button>
                  <button type="button" aria-pressed={selectedOnly} onClick={() => changeView(true)}>
                    {t("Selected papers")}
                    <span>{selected.size}</span>
                  </button>
                </div>

                <label className="gap-discovery-search">
                  <Search size={16} aria-hidden="true" />
                  <Input
                    aria-label={t("Search relevant papers")}
                    placeholder={t(selectedOnly ? "Search selected papers" : "Search title or DOI")}
                    value={search}
                    maxLength={200}
                    disabled={readOnly}
                    onChange={(event) => {
                      setSelection(new Map(selected));
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                  />
                </label>
              </div>

              {papers.isLoading ? (
                <WorkspaceLoading />
              ) : papers.isError ? (
                <WorkspaceError error={papers.error} retry={() => void papers.refetch()} />
              ) : (
                <>
                  <div
                    className="gap-discovery-paper-list"
                    role="group"
                    aria-label={t(selectedOnly ? "Selected papers" : "Relevant papers")}
                  >
                    {visiblePapers.map((paper) => (
                      <label
                        key={paper.paperId}
                        className="gap-discovery-paper"
                        data-selected={selected.has(paper.paperId)}
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(paper.paperId)}
                          disabled={
                            readOnly ||
                            (!selected.has(paper.paperId) && selected.size >= maximum)
                          }
                          onChange={(event) =>
                            togglePaper(paper.paperId, paper.title, event.target.checked)
                          }
                        />
                        <span className="gap-discovery-paper-body">
                          <span className="gap-discovery-paper-title">{paper.title}</span>
                          <span className="gap-discovery-paper-meta">
                            {[
                              paper.publicationYear,
                              paper.journalName,
                              paper.authors?.length
                                ? paper.authors.slice(0, 2).join(", ") + (paper.authors.length > 2 ? " et al." : "")
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>

                  {visiblePapers.length === 0 && (
                    <p className="gap-discovery-no-match" role="status">
                      {t(
                        selectedOnly && !search
                          ? "No papers selected yet."
                          : "No matching papers. Try another search."
                      )}
                    </p>
                  )}

                  {!selectedOnly && (
                    <WorkspacePager
                      data={papers.data}
                      page={page}
                      onPage={(next) => {
                        setSelection(new Map(selected));
                        setPage(next);
                      }}
                    />
                  )}
                </>
              )}

            </>
          )}
        </div>

        {!tooFewPapers && (
          <footer className="gap-discovery-setup" aria-label={t("Analysis setup")}>
            {isModal && startError}
            <div className="gap-discovery-selection">
              <strong aria-live="polite">
                {t("{{count}} selected for analysis", { count: selected.size })}
              </strong>
              <Button
                variant="ghost"
                size="sm"
                disabled={
                  readOnly ||
                  papers.isLoading ||
                  papers.isError ||
                  !eligible?.length ||
                  selected.size >= maximum ||
                  eligible.every((paper) => selected.has(paper.paperId))
                }
                onClick={() => {
                  const next = new Map(selected);
                  for (const paper of eligible ?? []) {
                    if (next.size >= maximum) break;
                    next.set(paper.paperId, paper.title);
                  }
                  setSelection(next);
                }}
              >
                {t(search || papers.data?.hasNext ? "Select shown" : "Select all")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={readOnly || !selected.size}
                onClick={() => setSelection(new Map())}
              >
                {t("Clear selection")}
              </Button>
            </div>
            <div className="gap-discovery-action">
              <small>
                <Coins size={14} aria-hidden="true" />
                {t("30 credits per analysis")}
              </small>
              <Button disabled={actionDisabled} onClick={() => void start()}>
                <Sparkles size={16} className="mr-1.5" aria-hidden="true" />
                {t("Analyze papers")}
              </Button>
            </div>
            {selected.size < minimum && overview.data ? (
              <p className="gap-discovery-selection-help" role="status">
                {t("Choose {{count}} more papers to analyze.", { count: minimum - selected.size })}
              </p>
            ) : selectionChanged ? (
              <p className="gap-discovery-selection-help">
                {t("Your current selection applies to the next analysis.")}
              </p>
            ) : null}
          </footer>
        )}
      </div>
    </div>

      {(!isModal || pickerHidden) && startError}

      {run.isError && <WorkspaceError error={run.error} retry={() => void run.refetch()} />}

      {!busy && latest?.status === "failed" && (
        <p role="alert" className="research-notice">
          {t(
            !latest.errorMessage || latest.errorMessage === "Gap analysis failed. Please try again later."
              ? "The previous analysis failed. Try again with the selected papers."
              : latest.errorMessage
          )}
        </p>
      )}

    </section>
  );
}

/** The [n] numbering is shared with the stored synthesis and never changes on sorting. */
export function DiscoveryResults({
  result,
}: {
  projectId: string;
  result: ProjectGapDiscoveryResult;
}) {
  const { t } = useI18n();
  return (
    <div className="gap-discovery-results-body">
      <p className="research-help">
        {t(
          "AI interpretations await human review. Quotations are indexed source text; abstract-only coverage is limited."
        )}
      </p>
      {result.synthesis && (
        <section className="gap-discovery-synthesis">
          <h3>{t("Cross-paper findings")}</h3>
          {(
            [
              ["commonFindings", "Shared findings"],
              ["contradictions", "Differences and contradictions"],
              ["openQuestions", "Unresolved questions"],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <h4>{t(label)}</h4>
              <p>{result.synthesis?.[key] || t("Not reported in the available sources")}</p>
            </div>
          ))}
        </section>
      )}
      {result.papers.map((paper, index) => (
        <details key={paper.id}>
          <summary>
            [{index + 1}] {paper.title}
          </summary>
          <div className="gap-discovery-extraction">
            <Link
              className="research-source-link"
              to={`/papers/${encodeURIComponent(paper.id)}`}
            >
              {t("Open source paper")}
            </Link>
            <p className="research-help">
              {t("Source coverage")}: {paper.sourceKind}
              {paper.warnings.map((warning, number) => (
                <span className="block" key={number}>
                  {warning}
                </span>
              ))}
            </p>
            {(
              [
                ["researchQuestions", "Research questions"],
                ["methods", "Methods"],
                ["findings", "Findings"],
                ["limitations", "Limitations"],
                ["futureWork", "Future work"],
              ] as const
            ).map(([key, label]) => {
              const value = paper.analysis[key];
              return (
                <div key={key}>
                  <h4>{t(label)}</h4>
                  {Array.isArray(value) && value.length ? (
                    <ul>
                      {value.map((text, number) => (
                        <li key={number}>{text}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>
                      {typeof value === "string" && value
                        ? value
                        : t("Not reported in the available sources")}
                    </p>
                  )}
                </div>
              );
            })}
            {!!paper.relations?.length && (
              <>
                <h4>{t("Source-linked statements")}</h4>
                {paper.relations.map((relation, number) => (
                  <figure key={number}>
                    <blockquote>{relation.quote}</blockquote>
                    <figcaption>
                      {t(relation.kind)} ·{" "}
                      {relation.pageNumber
                        ? t("Page {{page}}", { page: relation.pageNumber })
                        : t("Indexed source")}{" "}
                      · {relation.chunkId}
                    </figcaption>
                  </figure>
                ))}
              </>
            )}
            <h4>{t("Source passages")}</h4>
            {paper.passages.length ? (
              paper.passages.map((passage) => (
                <figure key={passage.id}>
                  <blockquote>{passage.text}</blockquote>
                  <figcaption>
                    {passage.pageNumber
                      ? t("Page {{page}}", { page: passage.pageNumber })
                      : t("Indexed source")}{" "}
                    · {passage.id}
                  </figcaption>
                </figure>
              ))
            ) : (
              <p>{t("No source passage available. Verify the original paper.")}</p>
            )}
          </div>
        </details>
      ))}
    </div>
  );
}
