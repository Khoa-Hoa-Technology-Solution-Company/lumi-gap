import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import { Link } from "react-router-dom";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { api } from "@/services/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { cn } from "@/utils/cn";

type RankingUser = {
  id: string;
  name: string;
  university: string;
  avatarUrl: string | null;
};

type RankingEntry = RankingUser & { rank: number; points: number };

type RankingPageData = {
  data: RankingEntry[];
  meta: { page: number; totalPages: number };
};

type MyRanking = {
  rank: number;
  user: RankingUser;
  stats: { points: number; uploadedPdfs: number; ratingsGiven: number; requestedPapers: number };
};

export function RankingsPage() {
  const viewer = useAuthStore((state) => state.user);
  return <RankingsContent key={viewer?.id ?? "guest"} viewerId={viewer?.id} />;
}

function RankingsContent({ viewerId }: { viewerId?: string }) {
  const { t, language } = useI18n();
  const [page, setPage] = useState(1);
  const number = new Intl.NumberFormat(language);
  const rankings = useQuery({
    queryKey: ["rankings", viewerId ?? null, page],
    queryFn: async ({ signal }) => {
      const { data } = await api.get<RankingPageData>("/auth/rankings/top", {
        params: { page, limit: 20 },
        signal,
      });
      return data;
    },
  });
  const personal = useQuery({
    queryKey: ["rankings", "me", viewerId],
    enabled: Boolean(viewerId),
    retry: false,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{ data: MyRanking | null }>("/auth/rankings/me", { signal });
      return data.data;
    },
  });

  const board = rankings.data;
  const mine = personal.data;
  return (
    <div className="min-w-0 pb-12">
      <PageHeader title={t("Leaderboard")} description={t("rankings.description")} />

      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Panel className="min-w-0 overflow-hidden">
          {rankings.isPending ? (
            <div role="status" aria-label={t("Loading leaderboard…")} className="space-y-3 p-5">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : rankings.isError ? (
            <div role="alert" className="grid justify-items-center gap-3 px-4 py-12 text-center">
              <p className="font-medium text-foreground">{t("Failed to load rankings.")}</p>
              <Button variant="outline" onClick={() => void rankings.refetch()}>{t("Retry")}</Button>
            </div>
          ) : board && board.data.length > 0 ? (
            <>
              <table className="w-full table-fixed text-left text-sm">
                <thead className="border-b border-border bg-surface-2 text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-[4.25rem] px-3 py-3 text-center font-medium sm:w-24">{t("Rank")}</th>
                    <th scope="col" className="px-2 py-3 font-medium sm:px-4">{t("rankings.contributor")}</th>
                    <th scope="col" className="w-20 px-3 py-3 text-right font-medium sm:w-28 sm:px-5">{t("Points")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {board.data.map((entry) => (
                    <tr key={entry.id} className={cn(entry.id === viewerId && "bg-primary-soft")}>
                      <td className="px-3 py-3 text-center font-medium tabular-nums">#{entry.rank}</td>
                      <td className="px-2 py-3 sm:px-4">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar name={entry.name} src={entry.avatarUrl} className="size-8 text-xs" />
                          <div className="min-w-0">
                            <div className="break-words font-medium" data-no-i18n>{entry.name}</div>
                            {entry.university && <div className="break-words text-xs text-muted-foreground" data-no-i18n>{entry.university}</div>}
                            {entry.id === viewerId && <span className="text-xs text-primary">{t("You")}</span>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums sm:px-5">{number.format(entry.points)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {board.meta.totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
                  {viewerId ? (
                    <>
                      <span className="text-sm text-muted-foreground">{t("rankings.page", { page: board.meta.page, total: board.meta.totalPages })}</span>
                      <div className="flex gap-2">
                        <Button size="icon" variant="outline" aria-label={t("Previous page")} disabled={board.meta.page <= 1} onClick={() => setPage(board.meta.page - 1)}>
                          <ChevronLeft aria-hidden className="size-4" />
                        </Button>
                        <Button size="icon" variant="outline" aria-label={t("Next page")} disabled={board.meta.page >= board.meta.totalPages} onClick={() => setPage(board.meta.page + 1)}>
                          <ChevronRight aria-hidden className="size-4" />
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-sm text-muted-foreground">{t("rankings.guestPreview")}</span>
                      <Button variant="outline" asChild><Link to="/login">{t("Sign in")}</Link></Button>
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="grid justify-items-center gap-2 px-5 py-14 text-center">
              <Trophy aria-hidden className="mb-1 size-8 text-muted-foreground" />
              <h2 className="font-semibold text-foreground">{t("rankings.emptyTitle")}</h2>
              <p className="max-w-sm text-sm text-muted-foreground">{t("rankings.emptyDescription")}</p>
            </div>
          )}
        </Panel>

        <aside className="min-w-0 space-y-4">
          {viewerId && (
            <Panel className="space-y-3 p-4">
              <h2 className="font-semibold">{t("Your Position")}</h2>
              {personal.isPending ? (
                <Skeleton role="status" aria-label={t("Loading leaderboard…")} className="h-8 w-32" />
              ) : personal.isError ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-muted-foreground">{t("rankings.personalError")}</p>
                  <Button size="sm" variant="outline" onClick={() => void personal.refetch()}>{t("Retry")}</Button>
                </div>
              ) : mine ? (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold tabular-nums">#{mine.rank}</span>
                    <span className="text-sm text-muted-foreground">{number.format(mine.stats.points)} {t("Points").toLocaleLowerCase(language)}</span>
                  </div>
                  <StatGrid className="grid-cols-1 sm:grid-cols-3 lg:grid-cols-1">
                    <StatTile label={t("rankings.approvedPdfs")} value={mine.stats.uploadedPdfs} />
                    <StatTile label={t("rankings.paperRatings")} value={mine.stats.ratingsGiven} />
                    <StatTile label={t("rankings.paperRequests")} value={mine.stats.requestedPapers} />
                  </StatGrid>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("rankings.unranked")}</p>
              )}
            </Panel>
          )}
          <Panel className="space-y-2 p-4">
            <h2 className="font-semibold">{t("How Points Are Earned")}</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
              <li>{t("rankings.uploadRule")}</li>
              <li>{t("rankings.ratingRule")}</li>
              <li>{t("rankings.tieRule")}</li>
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
