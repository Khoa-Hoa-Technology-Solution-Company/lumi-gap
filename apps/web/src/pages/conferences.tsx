import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { isAdminSystemRole } from "@trend/shared-types";
import type { ConferenceListQuery } from "@trend/shared-types";
import { CalendarSearch, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useConferences, useConferenceStats, type ConferenceFilterQuery } from "@/features/conferences";
import { ConferenceCard } from "@/features/conferences/components/conference-card";
import { ConferenceFilters, EMPTY_CONFERENCE_FILTERS, type ConferenceFilterState } from "@/features/conferences/components/conference-filters";
import { ConferenceRecommendations } from "@/features/conferences/components/conference-recommendations";
import { ConferenceStatsPanel } from "@/features/conferences/components/conference-stats";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";

type View = "calls" | "ai";
const PAGE_SIZE = 12;

function toFilterQuery(state: ConferenceFilterState): ConferenceFilterQuery {
  return {
    q: state.q.trim() || undefined,
    area: state.area || undefined,
    country: state.country || undefined,
    coreRank: state.coreRank.length ? state.coreRank : undefined,
    scopusOnly: state.scopusOnly || undefined,
    paperType: state.paperType || undefined,
    deadlineWithinDays: state.deadlineWithinDays || undefined,
    includeClosed: state.includeClosed || undefined,
  };
}

export function ConferencesPage() {
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: View = searchParams.get("view") === "ai" ? "ai" : "calls";
  const [filters, setFilters] = useState<ConferenceFilterState>(EMPTY_CONFERENCE_FILTERS);
  const [page, setPage] = useState(1);
  const debouncedQ = useDebouncedValue(filters.q, 300);
  const isAdmin = useAuthStore((state) => isAdminSystemRole(state.user?.systemRole));

  const filterQuery = useMemo(() => toFilterQuery({ ...filters, q: debouncedQ }), [filters, debouncedQ]);
  const listQuery: ConferenceListQuery = { ...filterQuery, sort: filters.sort, page, pageSize: PAGE_SIZE };
  const list = useConferences(listQuery);
  const stats = useConferenceStats(filterQuery);
  const totalPages = list.data?.meta.totalPages ?? 1;

  const changeFilters = (next: ConferenceFilterState) => {
    setFilters(next);
    setPage(1);
  };
  const changeView = (next: View) => {
    const params = new URLSearchParams(searchParams);
    if (next === "ai") params.set("view", "ai");
    else params.delete("view");
    setSearchParams(params, { replace: true });
  };

  return (
    <main className="pb-12">
      <PageHeader
        title="Conference Submissions"
        eyebrow="Publish"
        description="Find conferences that are still accepting papers, compare their ranking and indexing, and get AI advice on where to submit your projects."
        actions={isAdmin ? <Button variant="outline" asChild><Link to="/admin/conferences">{t("Manage conferences")}</Link></Button> : undefined}
      />

      <Tabs
        idBase="conference-view"
        label={t("Conference view")}
        className="mb-6"
        value={view}
        onValueChange={changeView}
        items={[
          { value: "calls", label: t("Open calls"), icon: <CalendarSearch /> },
          { value: "ai", label: t("AI recommendations"), icon: <Sparkles /> },
        ]}
      />

      <TabPanel idBase="conference-view" value={view}>
      {view === "ai" ? (
        <ConferenceRecommendations />
      ) : (
        <div className="space-y-5">
          <ConferenceFilters value={filters} areas={stats.data?.areas ?? []} countries={stats.data?.countries ?? []} onChange={changeFilters} />
          <ConferenceStatsPanel stats={stats.data} isLoading={stats.isLoading} />

          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold tracking-[-0.02em]">
              {list.data ? t("{{count}} conferences", { count: list.data.meta.total ?? list.data.items.length }) : t("Conferences")}
            </h2>
          </div>

          {list.isError ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{t("Could not load conferences. Please try again.")}</p>
          ) : list.isLoading ? (
            <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-80 rounded-xl" />)}</div>
          ) : list.data && list.data.items.length === 0 ? (
            <div className="border border-border bg-card rounded-xl p-8 text-center text-sm text-muted-foreground">
              {t("No conference matches these filters.")}
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {list.data?.items.map((conference) => <ConferenceCard key={conference.id} conference={conference} />)}
            </div>
          )}

          {totalPages > 1 ? (
            <nav className="flex items-center justify-center gap-3" aria-label={t("Pagination")}>
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                <ChevronLeft className="h-4 w-4" />{t("Previous")}
              </Button>
              <span className="text-sm font-semibold tabular-nums">{t("Page {{page}} of {{total}}", { page, total: totalPages })}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>
                {t("Next")}<ChevronRight className="h-4 w-4" />
              </Button>
            </nav>
          ) : null}
        </div>
      )}
      </TabPanel>
    </main>
  );
}
