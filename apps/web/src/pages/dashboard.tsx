import { useState, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  BarChart, Bar, LineChart, Line,
  XAxis, YAxis, Tooltip, ResponsiveContainer, Cell
} from "recharts";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants/api";
import { useCurrentUser } from "@/features/auth";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/ui/panel";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { Pill } from "@/components/ui/pill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { InlineLoader, SectionErrorState } from "@/components/loading";
import { useNavigate } from "react-router-dom";
import {
  Search, Sparkles, Cpu, History, BarChart3, Settings,
  ArrowRight, Clock, Loader2, TrendingUp, Briefcase, Calendar
} from "lucide-react";
import {
  totalSearchVolume,
  averageSearchesPerDay,
  getTopQueryLabel,
  buildSearchTarget,
  fillMissingDays
} from "./dashboard.helpers";
import { isAdminSystemRole, type TopQuery, type VolumeByDay } from "@trend/shared-types";
import { formatNumber } from "@/utils";
import { useI18n } from "@/i18n";

// Hook 1: Admin Dashboard Analytics
function useDashboard(days: number, enabled: boolean) {
  return useQuery({
    queryKey: ["analytics", "dashboard", days],
    queryFn: async () => {
      const res = await api.get(API_ROUTES.analytics.dashboard, { params: { days } });
      return res.data.data as { topQueries: TopQuery[]; volumeByDay: VolumeByDay[]; days: number };
    },
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    enabled,
  });
}

// Hook 2: User Search History
function useMySearchHistory() {
  return useQuery({
    queryKey: ["analytics", "me"],
    queryFn: async () => {
      const res = await api.get(API_ROUTES.analytics.me);
      return res.data.data as Array<{ query: string; mode: string; resultCount: number; createdAt: string }>;
    },
    staleTime: 30_000,
  });
}

// Hook 3: Public Platform Summary Stats
function useSearchSummary() {
  return useQuery({
    queryKey: ["analytics", "summary"],
    queryFn: async () => {
      const res = await api.get(API_ROUTES.analytics.summary);
      return res.data.data as { totalSearches: number; totalPapers: number; uniqueUsers: number };
    },
    staleTime: 60_000,
  });
}

export function DashboardPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { data: user, isLoading: isUserLoading } = useCurrentUser();
  const isAdmin = isAdminSystemRole(user?.user?.systemRole);
  const [days, setDays] = useState<7 | 14 | 30>(7);

  // APIs
  const { data: dash, isLoading: isDashLoading, isFetching: isDashFetching, isError: isDashError, error: dashError, refetch: refetchDash } = useDashboard(days, isAdmin);
  const { data: history, isLoading: isHistoryLoading, isFetching: isHistoryFetching, isError: isHistoryError, error: historyError, refetch: refetchHistory } = useMySearchHistory();
  const { data: summary, isLoading: isSummaryLoading, isFetching: isSummaryFetching, isError: isSummaryError, error: summaryError, refetch: refetchSummary } = useSearchSummary();

  // Admin KPI calculations
  const totalSearchesRange = useMemo(() => {
    return dash?.volumeByDay ? totalSearchVolume(dash.volumeByDay) : 0;
  }, [dash]);

  const avgSearchesDay = useMemo(() => {
    return dash?.volumeByDay ? averageSearchesPerDay(dash.volumeByDay, days) : 0;
  }, [dash, days]);

  const filledVolumeByDay = useMemo(() => {
    return dash?.volumeByDay ? fillMissingDays(dash.volumeByDay, days) : [];
  }, [dash, days]);

  const topQueryLabel = useMemo(() => {
    return dash?.topQueries ? getTopQueryLabel(dash.topQueries) : "No query yet";
  }, [dash]);

  return (
    <main className="space-y-8 pb-12 select-none">
      {isUserLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
      ) : (
        <PageHeader
          title={isAdmin ? "Analytics Dashboard" : "My Research Dashboard"}
          eyebrow={isAdmin ? "Admin" : "Workspace"}
          lede={
            isAdmin
              ? t("Search usage stats, user trends, and platform action center.")
              : t("Welcome back, {{email}}. Continue your research workflow.", { email: user?.user?.email ?? t("researcher") })
          }
        />
      )}

      {/* 1. Quick Actions Section (Available to everyone) */}
      <section>
        <h2 className="font-display text-base font-semibold tracking-[-0.015em] text-foreground mb-4">Quick Actions</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <ActionCard
            title="Search Papers"
            description="Find papers using Boolean or AI Semantic search"
            icon={<Search />}
            onAction={() => navigate("/home")}
          />
          <ActionCard
            title="Explore Trends"
            description="Track topic popularity and emerging keywords"
            icon={<TrendingUp />}
            onAction={() => navigate("/trends")}
          />
          <ActionCard
            title="Create AI Report"
            description="Generate scholarly report for any research topic"
            icon={<Sparkles />}
            onAction={() => navigate("/reports?create=true")}
          />
          <ActionCard
            title="My Projects"
            description="Organize your bibliography and search bookmarks"
            icon={<Briefcase />}
            onAction={() => navigate("/projects")}
          />
        </div>
      </section>

      {/* 2. Platform Summary Stats (Available to everyone) */}
      <section>
        <h2 className="font-display text-base font-semibold tracking-[-0.015em] text-foreground mb-4">Platform Overview</h2>
        {isSummaryLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
            <Skeleton className="h-28 rounded-xl" />
          </div>
        ) : isSummaryError ? (
          <SectionErrorState compact error={summaryError} onRetry={() => void refetchSummary()} retrying={isSummaryFetching} />
        ) : (
          <StatGrid className="lg:grid-cols-3">
            <StatTile label={t("Papers in Corpus")} value={formatNumber(summary?.totalPapers)} hint={t("Total scholarly works indexed")} icon={<Briefcase />} />
            <StatTile label={t("Platform Search Volume")} value={formatNumber(summary?.totalSearches)} hint={t("All-time search requests served")} icon={<Search />} />
            <StatTile label={t("Active Search Users")} value={formatNumber(summary?.uniqueUsers)} hint={t("Unique researcher accounts")} icon={<Calendar />} />
          </StatGrid>
        )}
      </section>

      {/* 3. My Recent Searches Section (Available to everyone) */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-base font-semibold tracking-[-0.015em] text-foreground">My Recent Searches</h2>
        </div>
        {isHistoryLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-12 rounded-xl w-full" />
            <Skeleton className="h-12 rounded-xl w-full" />
            <Skeleton className="h-12 rounded-xl w-full" />
          </div>
        ) : isHistoryError ? (
          <SectionErrorState compact error={historyError} onRetry={() => void refetchHistory()} retrying={isHistoryFetching} />
        ) : !history || history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-6 py-10 text-center select-none">
            <p className="text-sm text-muted-foreground mb-4">No recent searches logged yet. Start exploring now!</p>
            <Button
              onClick={() => navigate("/home")}
             
            >
              Start Searching
            </Button>
          </div>
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-surface-2 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3 font-medium">Search Query</th>
                    <th className="px-6 py-3 font-medium text-center">Search Mode</th>
                    <th className="px-6 py-3 font-medium text-right">Result Count</th>
                    <th className="px-6 py-3 font-medium text-center">Searched On</th>
                    <th className="px-6 py-3 font-medium text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {history.slice(0, 10).map((h, i) => (
                    <tr key={i} className="transition-colors hover:bg-surface-2">
                      <td className="px-6 py-4 font-semibold text-muted-foreground capitalize truncate max-w-xs" title={h.query}>
                        {h.query}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={`px-2.5 py-0.5 rounded-pill text-xs font-medium ${
                          h.mode === 'semantic' ? 'bg-teal-soft text-teal' : 'bg-primary-soft text-primary'
                        }`}>
                          {h.mode}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right font-medium text-muted-foreground">
                        {formatNumber(h.resultCount)} papers
                      </td>
                      <td className="px-6 py-4 text-center text-xs text-muted-foreground">
                        {new Date(h.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex items-center justify-center gap-3">
                          <button
                            type="button"
                            onClick={() => navigate(buildSearchTarget(h.query))}
                            className="text-xs font-extrabold text-primary hover:underline"
                          >
                            Run
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/reports?create=true&query=${encodeURIComponent(h.query)}`)}
                            className="text-xs font-extrabold text-muted-foreground hover:text-primary hover:underline"
                          >
                            Report
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </section>

      {/* 4. Admin Analytics Section (Available to Admins only) */}
      {isAdmin && (
        <section className="space-y-6 border-t border-border pt-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-base font-semibold tracking-[-0.015em] text-foreground">Admin Analytics</h2>
                {isDashFetching && !isDashLoading ? <InlineLoader /> : null}
              </div>
              <p className="text-xs text-muted-foreground mt-1">Real-time system usage trends and user demand data.</p>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full sm:w-auto mt-2 sm:mt-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {([7, 14, 30] as const).map((range) => (
                  <Pill key={range} active={days === range} onClick={() => setDays(range)}>{t("{{n}} Days", { n: range })}</Pill>
                ))}
              </div>
              <Button
                onClick={() => navigate("/admin")}
                className="h-9 w-full gap-1.5 sm:w-auto"
              >
                Open Admin Overview <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>

          {isDashLoading ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <Skeleton className="h-28 rounded-xl" />
                <Skeleton className="h-28 rounded-xl" />
                <Skeleton className="h-28 rounded-xl" />
              </div>
              <Skeleton className="h-64 rounded-xl w-full" />
              <Skeleton className="h-64 rounded-xl w-full" />
            </div>
          ) : isDashError ? (
            <SectionErrorState compact error={dashError} onRetry={() => void refetchDash()} retrying={isDashFetching} />
          ) : dash?.volumeByDay?.length === 0 && dash?.topQueries?.length === 0 ? (
            <div className="py-12 text-center text-muted-foreground border rounded-xl border-dashed">
              No analytics data available for the selected {days}-day period.
            </div>
          ) : (
            <div className="space-y-6">
              {/* Admin KPI stats */}
              <StatGrid className="lg:grid-cols-3">
                <StatTile label={`Searches (${days}d)`} value={formatNumber(totalSearchesRange)} hint={t("Total searches in selected range")} icon={<Search />} />
                <StatTile label={t("Avg Searches/Day")} value={avgSearchesDay.toString()} hint={t("Daily search query frequency")} icon={<Calendar />} />
                <StatTile label={t("Top Query")} value={topQueryLabel} hint={t("Most frequently searched term")} icon={<Search />} />
              </StatGrid>

              {/* Volume By Day Line Chart */}
              <Panel className="p-5">
                <div className="mb-6">
                  <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">Search volume by day</h3>
                  <p className="text-xs text-muted-foreground mt-1">Number of searches logged in the selected time range.</p>
                </div>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={filledVolumeByDay} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <XAxis
                        dataKey="date"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))', fontWeight: 550 }}
                        dy={8}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))', fontWeight: 550 }}
                        tickFormatter={(value) => value === 0 ? '' : value}
                      />
                      <Tooltip
                        contentStyle={{ borderRadius: '8px', border: '1px solid hsl(var(--border))', boxShadow: 'none' }}
                        labelStyle={{ fontWeight: 'bold', color: '#0f172a' }}
                      />
                      <Line
                        type="monotone"
                        dataKey="count"
                        stroke="hsl(var(--chart-1))"
                        strokeWidth={3}
                        dot={{ r: 3, stroke: "hsl(var(--chart-1))", strokeWidth: 1, fill: "#fff" }}
                        activeDot={{ r: 5, fill: "hsl(var(--chart-1))", strokeWidth: 2, stroke: "#fff" }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Panel>

              {/* Top Queries Bar Chart */}
              <Panel className="p-5">
                <div className="mb-6">
                  <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">Top repeated queries</h3>
                  <p className="text-xs text-muted-foreground mt-1">Most frequently searched text across users, useful for understanding research demand.</p>
                </div>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dash?.topQueries ?? []} layout="vertical" margin={{ top: 0, right: 10, left: 10, bottom: 5 }}>
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))', fontWeight: 550 }}
                      />
                      <YAxis
                        dataKey="query"
                        type="category"
                        width={160}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))', fontWeight: 550 }}
                        tickFormatter={(value) => typeof value === 'string' && value.length > 25 ? value.substring(0, 22) + '...' : value}
                      />
                      <Tooltip
                        contentStyle={{ borderRadius: '8px', border: '1px solid hsl(var(--border))', boxShadow: 'none' }}
                      />
                      <Bar
                        dataKey="count"
                        fill="hsl(var(--chart-1))"
                        radius={[0, 6, 6, 0]}
                        barSize={16}
                      >
                        {(dash?.topQueries ?? []).map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={index === 0 ? 'hsl(var(--chart-1))' : 'hsl(var(--chart-1) / 0.5)'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

// Subcomponent: quick action link card
function ActionCard({
  title,
  description,
  icon,
  onAction,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  onAction: () => void;
}) {
  const { t } = useI18n();

  return (
    <button
      type="button"
      onClick={onAction}
      className="group flex flex-col rounded-xl border border-border bg-card p-4 text-left shadow-[0_1px_2px_rgb(15_23_32/0.04)] transition-colors duration-fast hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <div className="w-fit rounded-md bg-primary-soft p-2 text-primary [&_svg]:size-5">{icon}</div>
      <p className="mt-3 font-display text-[15px] font-semibold tracking-[-0.015em] text-foreground">{t(title)}</p>
      <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{t(description)}</p>
    </button>
  );
}
