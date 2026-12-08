import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { creditKeys } from "@/features/credits";
import { Link, useSearchParams } from "react-router-dom";
import { Compass, XCircle, Loader2, ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { FacetChip } from "@/components/ui/pill";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { AsyncTaskProgress } from "@/components/loading";
import { toast } from "sonner";
import { TrendContextCard } from "@/features/trends/components/trend-context-card";
import {
  useGaps,
  useAnalyzeGap,
  useGapAnalysisStatus,
  useActiveGapAnalysis,
  useRetryGapAnalysis,
} from "@/features/gaps";
import type { AnalyzeGapRequest, GapSource, ResearchGapItem } from "@trend/shared-types";
import { GapDetailDrawer } from "@/features/gaps/components/gap-detail-drawer";
import { GapDetailPanel } from "@/features/gaps/components/gap-detail-panel";
import { GapFilterBar, type GapSortKey } from "@/features/gaps/components/gap-filter-bar";
import { GapListRow } from "@/features/gaps/components/gap-list-row";
import { GapProjectDialog } from "@/features/gaps/components/gap-project-dialog";
import { GapAnalysisWorkflow } from "@/features/gaps/components/gap-analysis-workflow";
import { useMediaQuery } from "@/features/gaps/hooks/use-media-query";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";

type GapView = "all" | "shortlist";

type GapGroup = {
  id: string;
  topic: string;
  source: GapSource;
  analysisId?: string;
  sourceReportId?: string;
  gaps: ResearchGapItem[];
};

function getGapGroupId(gap: ResearchGapItem) {
  if (gap.analysisId) return `analysis:${gap.analysisId}`;
  if (gap.sourceReportId) return `report:${gap.sourceReportId}`;
  return `single:${gap.id}`;
}

function groupResearchGaps(gaps: ResearchGapItem[]): GapGroup[] {
  const groups = new Map<string, GapGroup>();

  for (const gap of gaps) {
    const id = getGapGroupId(gap);
    const existing = groups.get(id);

    if (existing) {
      existing.gaps.push(gap);
      continue;
    }

    groups.set(id, {
      id,
      topic: gap.topic,
      source: gap.source,
      analysisId: gap.analysisId,
      sourceReportId: gap.sourceReportId,
      gaps: [gap],
    });
  }

  return [...groups.values()];
}

function AnalysisPoller({
  analysisId,
  onDone,
  onRetry,
  isRetrying,
}: {
  analysisId: string;
  onDone: (gapCount: number) => void;
  onRetry: (analysisId: string) => void;
  isRetrying: boolean;
}) {
  const { t } = useI18n();
  const { data } = useGapAnalysisStatus(analysisId);
  const queryClient = useQueryClient();
  const banner = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (data?.status === "ready") onDone(data.gapIds.length);
  }, [data, onDone]);
  // A finished run charged or refunded credits, and a failure must be seen even when the user is at the form below.
  useEffect(() => {
    if (data?.status !== "ready" && data?.status !== "failed") return;
    void queryClient.invalidateQueries({ queryKey: creditKeys.all });
    if (data.status === "failed") banner.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  }, [data?.status, queryClient]);

  if (data?.status === "failed") {
    return (
      <div ref={banner}><AsyncTaskProgress
        className="max-w-3xl"
        status="failed"
        title={t("Analysis failed for {{topic}}", { topic: data.topic })}
        description={`${data.errorMessage ?? t("Analysis failed.")} ${t("Your credits were refunded. Retry uses the same reviewed papers and settings.")}`}
        onRetry={() => onRetry(analysisId)}
        retrying={isRetrying}
      /></div>
    );
  }
  if (data?.status === "ready") return null;
  return (
    <AsyncTaskProgress
      className="max-w-3xl"
      status={data?.status === "analyzing" ? "running" : "queued"}
      title={data?.topic || t("Research gap analysis")}
      description={data?.status === "analyzing" ? t("Analyzing documents with Gemini AI…") : t("Analysis job queued…")}
    />
  );
}

export function ResearchGapsPage() {
  const { t } = useI18n();
  const userId = useAuthStore((state) => state.user?.id ?? "anonymous");
  const isGapExpert = useAuthStore((state) => Boolean(state.user?.capabilities?.includes("GAP_VALIDATION")));
  const [searchParams] = useSearchParams();
  const [activeAnalysisId, setActiveAnalysisId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"active" | "resolved" | "dismissed">("active");
  const [searchTopic, setSearchTopic] = useState(searchParams.get("topic") || "");
  const [sourceFilter, setSourceFilter] = useState<GapSource | "all">("all");
  const [page, setPage] = useState(1);
  const [minConfidence, setMinConfidence] = useState(0);
  const [debouncedConfidence, setDebouncedConfidence] = useState(0);
  const [selectedGap, setSelectedGap] = useState<ResearchGapItem | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [importIdea, setImportIdea] = useState<{ gap: ResearchGapItem; mode: "select" | "create" } | null>(null);
  const openProjectAction = (gap: ResearchGapItem, mode: "select" | "create") => { setIsDrawerOpen(false); setImportIdea({ gap, mode }); };
  const sourceGapId = searchParams.get("gap");
  const sourceGap = useGaps({ gapId: sourceGapId ?? undefined, pageSize: 1, status: "active" }, Boolean(sourceGapId));
  useEffect(() => { setImportIdea(null); setSelectedGap(null); setIsDrawerOpen(false); }, [userId]);
  useEffect(() => { const gap = sourceGap.data?.data[0]; if (gap && !sourceGap.isPlaceholderData) { setSelectedGap(gap); setIsDrawerOpen(true); } }, [sourceGap.data, sourceGap.isPlaceholderData, sourceGapId]);

  // Search & Sort & Shortlist states
  const [clientSearch, setClientSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<GapSortKey>("newest");
  const [shortlistedGaps, setShortlistedGaps] = useState<ResearchGapItem[]>([]);
  const [isShortlistHydrated, setIsShortlistHydrated] = useState(false);
  const [view, setView] = useState<GapView>("all");
  const showShortlistedOnly = view === "shortlist";
  const isWide = useMediaQuery("(min-width: 1024px)");
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<string[]>([]);
  const shortlistedIds = shortlistedGaps.map((gap) => gap.id);
  const shortlistStorageKey = `research-gap-shortlist:${userId}`;

  useEffect(() => {
    setIsShortlistHydrated(false);
    try {
      const stored = window.localStorage.getItem(shortlistStorageKey);
      setShortlistedGaps(stored ? JSON.parse(stored) as ResearchGapItem[] : []);
    } catch {
      setShortlistedGaps([]);
    } finally {
      setIsShortlistHydrated(true);
    }
  }, [shortlistStorageKey]);

  useEffect(() => {
    if (!isShortlistHydrated) return;
    window.localStorage.setItem(shortlistStorageKey, JSON.stringify(shortlistedGaps));
  }, [isShortlistHydrated, shortlistStorageKey, shortlistedGaps]);

  // Sync with URL params
  const urlSource = searchParams.get("source") as GapSource | null;
  const urlTopic = searchParams.get("topic") || "";
  const urlResearchQuestion = searchParams.get("researchQuestion")?.trim().slice(0, 500) || undefined;
  const fromForecast = searchParams.get("from") === "forecast";
  const briefId = searchParams.get("brief")?.trim() || undefined;
  const urlYear = (key: "yearFrom" | "yearTo") => {
    const value = Number(searchParams.get(key));
    return Number.isInteger(value) && value >= 1900 && value <= 2100 ? value : undefined;
  };

  useEffect(() => {
    if (urlSource) {
      setSourceFilter(urlSource);
    }
    if (urlTopic) {
      setSearchTopic(urlTopic);
    }
  }, [urlSource, urlTopic]);

  // Debounce confidence slider value
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedConfidence(minConfidence), 300);
    return () => clearTimeout(timer);
  }, [minConfidence]);

  // Debounce search box
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(clientSearch), 250);
    return () => clearTimeout(timer);
  }, [clientSearch]);

  // Reset page when API filters change
  useEffect(() => {
    setPage(1);
    setSelectedGap(null);
  }, [filterStatus, debouncedConfidence, debouncedSearch, searchTopic, sourceFilter, sortBy]);

  const {
    data: gapsData,
    isLoading,
    isError,
    refetch,
  } = useGaps({
    status: filterStatus,
    pageSize: 10,
    page,
    minConfidence: debouncedConfidence,
    topic: searchTopic || undefined,
    search: debouncedSearch || undefined,
    source: sourceFilter !== "all" ? sourceFilter : undefined,
    sortBy,
  });

  const { mutate: analyze, isPending } = useAnalyzeGap();
  const { mutate: retryAnalysis, isPending: isRetrying } = useRetryGapAnalysis();
  const { data: activeAnalysis } = useActiveGapAnalysis();

  useEffect(() => {
    if (activeAnalysis && (activeAnalysis.status === "queued" || activeAnalysis.status === "analyzing")) {
      setActiveAnalysisId(activeAnalysis.id);
    }
  }, [activeAnalysis]);

  const handleDone = useCallback((gapCount: number) => {
    setActiveAnalysisId(null);
    void refetch();
    if (gapCount > 0) {
      toast.success(t("Gap analysis completed successfully! Gaps list refreshed."));
    } else {
      toast.info(t("forecast.researchNoCandidates"));
    }
  }, [refetch, t]);

  const handleAnalyze = (payload: AnalyzeGapRequest) => {
    analyze(
      payload,
      {
        onSuccess: ({ analysisId }) => {
          setActiveAnalysisId(analysisId);
          toast.success(t("Gap analysis queued with the reviewed evidence pack."));
        },
        onError: (err: any) => {
          toast.error(err.response?.data?.error?.message || t("Failed to trigger gap analysis."));
        }
      },
    );
  };

  const handleToggleShortlist = useCallback((gap: ResearchGapItem) => {
    setShortlistedGaps(prev => {
      if (prev.some((item) => item.id === gap.id)) {
        return prev.filter((item) => item.id !== gap.id);
      }
      return [...prev, gap];
    });
  }, []);

  const handleMoveUp = useCallback((gapId: string) => {
    setShortlistedGaps(prev => {
      const index = prev.findIndex((gap) => gap.id === gapId);
      if (index <= 0) return prev;
      const next = [...prev];
      const prevItem = next[index - 1];
      if (prevItem === undefined) return prev;
      next[index] = prevItem;
      next[index - 1] = prev[index]!;
      return next;
    });
  }, []);

  const handleMoveDown = useCallback((gapId: string) => {
    setShortlistedGaps(prev => {
      const index = prev.findIndex((gap) => gap.id === gapId);
      if (index === -1 || index >= prev.length - 1) return prev;
      const next = [...prev];
      const nextItem = next[index + 1];
      if (nextItem === undefined) return prev;
      next[index] = nextItem;
      next[index + 1] = prev[index]!;
      return next;
    });
  }, []);

  // A user with no gaps yet must not be told that their (empty) search matched nothing.
  const hasActiveFilters = Boolean(clientSearch.trim() || searchTopic.trim()) || sourceFilter !== "all" || minConfidence > 0 || filterStatus !== "active";
  const clearFilters = () => {
    setClientSearch("");
    setSearchTopic("");
    setSourceFilter("all");
    setMinConfidence(0);
    setFilterStatus("active");
  };

  // The API searches and sorts the entire result set before pagination.
  const processedGaps = useMemo(() => {
    const rawGaps = showShortlistedOnly ? shortlistedGaps : gapsData?.data ?? [];
    if (!showShortlistedOnly || !debouncedSearch.trim()) return rawGaps;
    const q = debouncedSearch.toLowerCase().trim();
    return rawGaps.filter(gap => {
      const titleMatch = gap.title?.toLowerCase().includes(q) ?? false;
      const descMatch = gap.description?.toLowerCase().includes(q) ?? false;
      const topicMatch = gap.topic?.toLowerCase().includes(q) ?? false;
      const probeAMatch = gap.probe?.topicA?.toLowerCase().includes(q) ?? false;
      const probeBMatch = gap.probe?.topicB?.toLowerCase().includes(q) ?? false;
      const paperMatch = gap.supportingPapers?.some(p => p.title?.toLowerCase().includes(q)) ?? false;
      return titleMatch || descMatch || topicMatch || probeAMatch || probeBMatch || paperMatch;
    });
  }, [showShortlistedOnly, shortlistedGaps, gapsData?.data, debouncedSearch]);

  const groupedGaps = useMemo(() => groupResearchGaps(processedGaps), [processedGaps]);

  const toggleGapGroup = useCallback((groupId: string) => {
    setCollapsedGroupIds((prev) =>
      prev.includes(groupId)
        ? prev.filter((id) => id !== groupId)
        : [...prev, groupId],
    );
  }, []);

  const handleRetry = (analysisId: string) => {
    retryAnalysis(analysisId, {
      onSuccess: ({ analysisId: nextAnalysisId }) => {
        setActiveAnalysisId(nextAnalysisId);
        toast.success(t("Gap analysis re-queued with the same evidence pack."));
      },
      onError: (err: any) => {
        toast.error(err.response?.data?.error?.message || t("Failed to retry gap analysis."));
      },
    });
  };

  const selectGap = (gap: ResearchGapItem) => {
    setSelectedGap(gap);
    setIsDrawerOpen(true);
  };
  // Wide screens show the selected gap (or the first one) in the sticky panel; small screens use the drawer.
  const panelGap = (selectedGap && processedGaps.find((gap) => gap.id === selectedGap.id)) ?? selectedGap ?? processedGaps[0] ?? null;
  const showList = !isError && processedGaps.length > 0;
  const totalFound = gapsData?.meta?.total;

  return (
    <main className="min-w-0 space-y-5">
      <PageHeader
        title="Research Gaps"
        eyebrow={<><Compass className="size-3.5" aria-hidden="true" />{t("Evidence-grounded discovery")}</>}
        lede={t("AI-suggested research opportunities grounded in retrieved papers.")}
        facets={
          <>
            {totalFound !== undefined && !showShortlistedOnly && (
              <FacetChip label={t("Opportunities")}>{totalFound}</FacetChip>
            )}
            {searchTopic && (
              <FacetChip label={t("Topic")} onRemove={() => setSearchTopic("")} removeLabel={t("Clear")}>{searchTopic}</FacetChip>
            )}
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>{t("Clear all")}</Button>
            )}
          </>
        }
        actions={isGapExpert ? <Button asChild variant="ghost" size="sm" className="text-muted-foreground"><Link to="/research-gaps/validation">{t("Expert opinion requests")}</Link></Button> : undefined}
      />

      {activeAnalysisId && (
        <AnalysisPoller
          analysisId={activeAnalysisId}
          onDone={handleDone}
          onRetry={handleRetry}
          isRetrying={isRetrying}
        />
      )}

      {fromForecast && (
        <Link to="/trends?tab=forecast" className="inline-flex rounded-sm text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          {t("forecast.researchBackToForecast")}
        </Link>
      )}
      {briefId && (
        <Link to={`/research-briefs/${encodeURIComponent(briefId)}`} className="inline-flex rounded-sm text-sm font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          ← {t("Back to research directions")}
        </Link>
      )}
      {urlTopic && <TrendContextCard topic={urlTopic} topicId={searchParams.get("topicId") ?? undefined} yearFrom={urlYear("yearFrom")} yearTo={urlYear("yearTo")} />}

      <GapAnalysisWorkflow
        key={JSON.stringify([urlTopic, urlResearchQuestion, briefId, urlYear("yearFrom"), urlYear("yearTo")])}
        isAnalyzing={isPending}
        onAnalyze={handleAnalyze}
        defaultTopic={urlTopic || undefined}
        defaultResearchQuestion={urlResearchQuestion}
        briefId={briefId}
        defaultYearFrom={urlYear("yearFrom")}
        defaultYearTo={urlYear("yearTo")}
      />

      <GapFilterBar
        clientSearch={clientSearch}
        onClientSearchChange={setClientSearch}
        searchTopic={searchTopic}
        onSearchTopicChange={setSearchTopic}
        status={filterStatus}
        onStatusChange={setFilterStatus}
        source={sourceFilter}
        onSourceChange={setSourceFilter}
        minConfidence={minConfidence}
        onMinConfidenceChange={setMinConfidence}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sortDisabled={showShortlistedOnly}
      />

      <Tabs<GapView>
        idBase="gap-views"
        label={t("Opportunity views")}
        value={view}
        onValueChange={setView}
        items={[
          { value: "all", label: t("All opportunities"), count: totalFound },
          { value: "shortlist", label: t("Shortlist"), count: shortlistedGaps.length },
        ]}
      />

      <TabPanel idBase="gap-views" value={view} className="space-y-4">
        {isLoading && <div className="flex items-center gap-2 font-medium text-teal"><Loader2 className="size-5 animate-spin" /> {t("Loading research opportunities…")}</div>}

        {isError && (
          <div className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-5">
            <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div>
              <h3 className="mb-1 font-semibold text-destructive">{t("Failed to fetch research opportunities")}</h3>
              <p className="text-sm text-foreground-2">{t("Could not load research opportunities. Please try again later.")}</p>
            </div>
          </div>
        )}

        {processedGaps.length === 0 && !isLoading && !isError && (
          <Panel className="space-y-3 p-10 text-center">
            <Compass className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
            <h3 className="font-display text-base font-semibold text-foreground">
              {showShortlistedOnly
                ? t("Your shortlist is empty")
                : hasActiveFilters
                  ? t("No research opportunities match your search")
                  : t("No research opportunities yet")}
            </h3>
            <p className="mx-auto max-w-md text-sm text-muted-foreground">
              {showShortlistedOnly
                ? t("Star interesting research opportunities from the main list. This shortlist is saved on this device.")
                : hasActiveFilters
                  ? t("We couldn't find matching results. Try clearing the search or lowering the confidence threshold.")
                  : t("Enter a research topic above and review the evidence papers to run your first grounded gap analysis.")}
            </p>
            {showShortlistedOnly ? (
              <Button variant="outline" size="sm" onClick={() => setView("all")}>{t("Show all opportunities")}</Button>
            ) : hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>{t("Clear search")}</Button>
            ) : null}
          </Panel>
        )}

        {showList && (
          <div className={cn("grid items-start gap-4", isWide && "grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
            <Panel as="div" data-testid="gap-list">
              <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
                <h2 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">{t("Research opportunity queue")}</h2>
                <p className="text-xs text-muted-foreground">{t("{{count}} shown", { count: processedGaps.length })}</p>
              </div>
              {groupedGaps.map((group) => {
                const isCollapsed = collapsedGroupIds.includes(group.id);
                return (
                  <section key={group.id} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleGapGroup(group.id)}
                      aria-expanded={!isCollapsed}
                      title={isCollapsed ? t("Expand") : t("Collapse")}
                      className="flex min-h-12 w-full items-center justify-between gap-3 bg-surface-2 px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold text-foreground">{group.topic}</span>
                        <span className="block text-xs text-muted-foreground">
                          {group.gaps.length > 1 ? t("{{count}} research gaps from the same analysis", { count: group.gaps.length }) : t("1 research gap")}
                          {" · "}
                          {group.source === "standalone" ? t("Standalone Analysis") : t("Report-generated")}
                          {group.analysisId ? <>{" · "}<span className="font-mono">{t("ID")} {group.analysisId.slice(-6)}</span></> : null}
                        </span>
                      </span>
                      {isCollapsed ? <ChevronDown className="size-4 shrink-0 text-muted-foreground" /> : <ChevronUp className="size-4 shrink-0 text-muted-foreground" />}
                    </button>
                    {!isCollapsed && (
                      <ul className="divide-y divide-border">
                        {group.gaps.map((gap, gapIndex) => {
                          const absoluteIndex = processedGaps.findIndex((item) => item.id === gap.id);
                          return (
                            <GapListRow
                              key={gap.id}
                              gap={gap}
                              rank={gapIndex + 1}
                              selected={isWide && panelGap?.id === gap.id}
                              onSelect={selectGap}
                              isShortlisted={shortlistedIds.includes(gap.id)}
                              onToggleShortlist={handleToggleShortlist}
                              showReorderButtons={showShortlistedOnly}
                              onMoveUp={handleMoveUp}
                              onMoveDown={handleMoveDown}
                              isFirst={absoluteIndex <= 0}
                              isLast={absoluteIndex === processedGaps.length - 1}
                            />
                          );
                        })}
                      </ul>
                    )}
                  </section>
                );
              })}
            </Panel>

            {isWide && <GapDetailPanel gap={panelGap} onClear={() => setSelectedGap(null)} onProjectAction={openProjectAction} />}
          </div>
        )}
      </TabPanel>

      {!showShortlistedOnly && gapsData?.meta && gapsData.meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-1 pb-4">
          <Button variant="outline" size="icon" className="size-10 sm:size-8" aria-label={t("Previous")} disabled={page <= 1} onClick={() => setPage((prev) => prev - 1)}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="mx-4 text-sm text-muted-foreground">
            {t("Page {{page}} of {{totalPages}}", { page, totalPages: gapsData.meta.totalPages })}
          </span>
          <Button variant="outline" size="icon" className="size-10 sm:size-8" aria-label={t("Next")} disabled={page >= gapsData.meta.totalPages} onClick={() => setPage((prev) => prev + 1)}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}

      {!showShortlistedOnly && gapsData?.meta && (
        <p className="text-xs text-muted-foreground">
          {t("{{count}} research opportunities found", { count: gapsData.meta.total })}
        </p>
      )}

      <GapDetailDrawer
        onProjectAction={openProjectAction}
        gap={selectedGap ? panelGap : null}
        isOpen={isDrawerOpen && !isWide}
        onClose={() => {
          setIsDrawerOpen(false);
          setSelectedGap(null);
        }}
      />
      {importIdea && <GapProjectDialog key={`${userId}:${importIdea.gap.id}`} gap={importIdea.gap} initialMode={importIdea.mode} onClose={() => setImportIdea(null)} />}
    </main>
  );
}
