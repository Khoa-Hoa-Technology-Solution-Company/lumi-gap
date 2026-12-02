import { useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Search, Sparkles } from "lucide-react";
import type { Paper, ScoredPaper, SearchUnderstanding } from "@trend/shared-types";
import { PaperCard } from "@/components/paper-card";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { FacetChip, Pill } from "@/components/ui/pill";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { InlineLoader } from "@/components/loading";
import { searchApi } from "@/features/search/api/search.api";
import { papersApi } from "@/features/papers/api/papers.api";
import { useBookmarks } from "@/features/bookmarks/hooks/use-bookmarks";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { homePaperKeywords, homeSearchRequest, homeTagFilter, LITERATURE_PATH } from "../utils/home-search";
import { SearchCoverageNotice } from "./search-coverage-notice";
import { SearchUnderstandingBar } from "./search-understanding-bar";

const SORTS = [["relevance", "Relevance"], ["year", "Newest first"], ["citations", "Most cited"]] as const;
const STATE_CLASS = "grid justify-items-center gap-3 px-5 py-10 text-center text-sm text-muted-foreground [&>div]:flex [&>div]:flex-wrap [&>div]:justify-center [&>div]:gap-2";

/** Literature results: header with applied facets, the composer slot, then the paper list in a panel. */
export function HomeSearchResults({ composer }: { composer?: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const { t, language } = useI18n();
  const authenticated = useAuthStore((state) => Boolean(state.tokens?.accessToken));
  const userId = useAuthStore((state) => state.user?.id);
  const client = useQueryClient();
  const { mode, request } = homeSearchRequest(params);
  const needsSignIn = Boolean(request.rerank && !authenticated);
  const invalidQuery = request.q.length > 500;
  const actorScope = authenticated ? userId : "guest";
  const results = useQuery({
    queryKey: ["home", "literature", actorScope, mode, request],
    queryFn: async ({ signal }) => {
      const data = mode === "semantic" ? await searchApi.semantic(request, signal) : await papersApi.list(request, signal);
      void client.invalidateQueries({ queryKey: ["analytics", "summary"] });
      if (request.rerank) void client.invalidateQueries({ queryKey: ["credits"] });
      return data;
    },
    enabled: !needsSignIn && !invalidQuery,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === actorScope ? previous : undefined,
  });
  const isUpdatingResults = Boolean(results.data) && results.isFetching;
  const bookmarks = useBookmarks({ enabled: authenticated });
  const bookmarkByPaper = new Map(bookmarks.data?.filter((bookmark) => bookmark.targetKind === "paper").map((bookmark) => [bookmark.targetId, bookmark.id]));
  const papers = (results.data?.papers ?? []) as Array<Paper & Partial<ScoredPaper>>;
  const meta = results.data?.meta;
  const understanding = meta && "understanding" in meta ? (meta.understanding as SearchUnderstanding | undefined) : undefined;
  const totalPages = Math.max(1, meta?.totalPages ?? 1);
  useEffect(() => {
    if (meta && request.page! > totalPages) setParams((previous) => { const next = new URLSearchParams(previous); next.set("page", String(totalPages)); return next; }, { replace: true });
  }, [meta, request.page, totalPages, setParams]);

  function update(key: string, value: string) {
    setParams((previous) => { const next = new URLSearchParams(previous); next.set(key, value); if (key !== "page") next.delete("page"); return next; });
  }
  /** Drops whole params, or only one value of a repeated param. */
  function remove(keys: string[], value?: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const key of keys) {
        const rest = value === undefined ? [] : next.getAll(key).filter((item) => item !== value);
        next.delete(key);
        rest.forEach((item) => next.append(key, item));
      }
      next.delete("page");
      return next;
    });
  }
  const keywordParams = new URLSearchParams(params); keywordParams.set("mode", "keyword"); keywordParams.delete("rerank"); keywordParams.delete("minScore"); keywordParams.delete("page");
  const withoutRerank = new URLSearchParams(params); withoutRerank.delete("rerank");
  const signInHref = "/login?returnTo=" + encodeURIComponent(LITERATURE_PATH + "?" + params.toString());
  const yearFrom = params.get("yearFrom"), yearTo = params.get("yearTo");
  const removeLabel = t("Remove filter");
  const searching = results.isPending && !needsSignIn && !invalidQuery;
  const facets = <>
    <FacetChip label={t("Mode")}>{t(mode === "semantic" ? "Semantic" : "Keyword")}</FacetChip>
    {params.get("provider") ? <FacetChip label={t("Source")} onRemove={() => remove(["provider"])} removeLabel={removeLabel}>{params.get("provider")}</FacetChip> : null}
    {yearFrom || yearTo ? <FacetChip label={t("Year")} onRemove={() => remove(["yearFrom", "yearTo"])} removeLabel={removeLabel}><span className="font-mono">{yearFrom ?? "…"}–{yearTo ?? "…"}</span></FacetChip> : null}
    {params.get("openAccess") === "true" ? <FacetChip onRemove={() => remove(["openAccess"])} removeLabel={removeLabel}>{t("Open access only")}</FacetChip> : null}
    {params.getAll("type").map((type) => <FacetChip key={type} label={t("Type")} onRemove={() => remove(["type"], type)} removeLabel={removeLabel}><span className="capitalize">{type}</span></FacetChip>)}
    {request.rerank ? <FacetChip>{t("AI Rerank")}</FacetChip> : null}
  </>;

  return <section id="home-search-results" aria-label={t("Search results")} data-no-i18n>
    <PageHeader
      title={t(request.q ? "Literature for “{{query}}”" : "Explore the literature", { query: request.q })}
      eyebrow={<>{mode === "semantic" ? <Sparkles className="size-3.5 text-teal" aria-hidden="true" /> : <Search className="size-3.5" aria-hidden="true" />}{t("Literature")}</>}
      lede={<span className="flex flex-wrap items-center gap-3"><span aria-live="polite">{searching ? t("Searching literature…") : meta ? t("{{count}} papers found", { count: meta.total.toLocaleString(language) }) : null}</span>{isUpdatingResults ? <InlineLoader label={t("loading.updatingResults")} /> : null}</span>}
      facets={facets}
      className="mb-4 sm:mb-5"
    />
    {composer ? <div className="mb-5">{composer}</div> : null}
    {(mode === "semantic" || homeTagFilter(params)) && !invalidQuery && !needsSignIn ? <SearchUnderstandingBar understanding={understanding} searchParams={params} onChange={(next) => setParams(next)} /> : null}
    {mode === "semantic" && understanding?.coverage && !invalidQuery && !needsSignIn ? <SearchCoverageNotice coverage={understanding.coverage} authenticated={authenticated} signInHref={signInHref} /> : null}
    <Panel className="mt-4">
      <PanelHeader
        title={t("Papers")}
        actions={<div role="group" aria-label={t("Sort by:")} className="flex flex-wrap items-center gap-1.5">{SORTS.map(([value, label]) => <Pill key={value} active={request.sort === value} onClick={() => update("sort", value)}>{t(label)}</Pill>)}</div>}
      />
      <div className="px-2 pb-2">
        {invalidQuery ? <div className={STATE_CLASS} role="alert"><p>{t("Search queries can contain at most 500 characters.")}</p></div>
          : needsSignIn ? <div className={STATE_CLASS} role="status"><p>{t("Sign in to use AI reranking.")}</p><div><Button asChild><Link to={signInHref}>{t("Sign in")}</Link></Button><Button asChild variant="outline"><Link to={LITERATURE_PATH + "?" + withoutRerank.toString()}>{t("Search without AI reranking")}</Link></Button></div></div>
          : results.isPending ? <div role="status" aria-label={t("Searching literature…")} className="grid gap-1">{[0, 1, 2].map((item) => <div key={item} className="grid gap-2 px-3 py-3.5"><Skeleton className="h-5 w-4/5" /><Skeleton className="h-4 w-1/2" /><Skeleton className="h-10 w-full" /></div>)}</div>
          : results.isError ? <div className={STATE_CLASS} role="alert"><p>{t("Could not load search results. Please try again.")}</p><div><Button onClick={() => { void results.refetch(); }}>{t("Retry")}</Button>{mode === "semantic" ? <Button asChild variant="outline"><Link to={LITERATURE_PATH + "?" + keywordParams.toString()}>{t("Try keyword search")}</Link></Button> : null}</div></div>
          : papers.length === 0 ? <div className={STATE_CLASS} role="status"><Search className="size-6" aria-hidden="true" /><h3 className="font-display text-base font-semibold text-foreground">{t("No matching papers found.")}</h3><p>{t("Try a broader query or change your filters.")}</p>{mode === "semantic" ? <Button asChild variant="outline"><Link to={LITERATURE_PATH + "?" + keywordParams.toString()}>{t("Try keyword search")}</Link></Button> : null}</div>
          : <div className={results.isPlaceholderData && results.isFetching ? "grid gap-0.5 opacity-65 transition-opacity duration-150" : "grid gap-0.5"} aria-busy={results.isFetching || undefined}>{papers.map((paper) => <PaperCard key={paper.id} id={paper.id} title={paper.title} authors={paper.authors?.slice(0, 3).map((author) => author.displayName).join(", ") || t("Authors unavailable")} journal={paper.journalName || t("Journal unavailable")} abstract={paper.abstractText || t("No abstract available for this paper.")} score={paper.score?.toFixed(2) ?? "N/A"} doi={paper.externalIds?.doi} keywords={homePaperKeywords(paper.keywords)} publicationYear={paper.publicationYear} citationCount={paper.citationCount} primaryProvider={paper.primaryProvider} language={paper.language} paperKind={paper.paperKind} openAccessUrl={paper.openAccessUrl} dataQualityScore={paper.dataQualityScore} aiScore={paper.aiScore?.finalScore} rerankScore={paper.rerankScore} taxonomyBoostScore={paper.taxonomyBoostScore} searchMode={mode} detailSearch={request.q ? `?q=${encodeURIComponent(request.q)}` : ""} showBookmark={authenticated} isBookmarked={bookmarkByPaper.has(paper.id)} bookmarkId={bookmarkByPaper.get(paper.id)} />)}</div>}
      </div>
    </Panel>
    {meta && !results.isError && !results.isPending && totalPages > 1 ? <nav className="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm sm:gap-4" aria-label={t("Search result pages")}><Button variant="outline" disabled={request.page === 1} onClick={() => update("page", String(request.page! - 1))}><ChevronLeft aria-hidden="true" />{t("Previous")}</Button><span className="font-mono text-[13px] text-muted-foreground">{t("Page {{page}} of {{total}}", { page: request.page, total: totalPages })}</span><Button variant="outline" disabled={request.page! >= totalPages} onClick={() => update("page", String(request.page! + 1))}>{t("Next")}<ChevronRight aria-hidden="true" /></Button></nav> : null}
  </section>;
}
