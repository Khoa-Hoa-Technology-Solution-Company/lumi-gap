import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  FileText,
  Loader2,
  Medal,
  ShieldCheck,
  Star,
  ThumbsUp,
  TrendingUp,
  Trophy,
  Upload,
  Users,
} from "lucide-react";
import { Link } from "react-router-dom";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { StatGrid, StatTile } from "@/components/ui/stat-tile";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { api } from "@/services/api-client";
import { useAuthStore } from "@/stores/auth-store";
import { cn } from "@/utils/cn";
import { avatars, getLevel, getLevelProgress, getNextLevelPoints } from "@/utils/level";

type RankingUser = {
  id: string;
  name: string;
  university: string;
  role?: string;
  avatarUrl: string | null;
};

type RankingEntry = RankingUser & {
  rank: number;
  points: number;
  credits?: number;
};

type RankingPageData = {
  data: RankingEntry[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

type MyRanking = {
  rank: number;
  user: RankingUser;
  stats: {
    points: number;
    uploadedPdfs: number;
    ratingsGiven: number;
    requestedPapers: number;
    forumAcceptedAnswers?: number;
    forumLikesReceived?: number;
    forumPoints?: number;
  };
};

type TierKey = "legendary" | "expert" | "advanced" | "scholar" | "novice";

const LEVEL_TIERS = [
  { key: "legendary" as const, lv: 10, labelKey: "rankings.tierLegendary", pts: "3,000+", img: avatars[10]! },
  { key: "expert" as const, lv: 7, labelKey: "rankings.tierExpert", pts: "1,000+", img: avatars[7]! },
  { key: "advanced" as const, lv: 5, labelKey: "rankings.tierAdvanced", pts: "300+", img: avatars[5]! },
  { key: "scholar" as const, lv: 3, labelKey: "rankings.tierScholar", pts: "75+", img: avatars[3]! },
  { key: "novice" as const, lv: 1, labelKey: "rankings.tierNovice", pts: "0+", img: avatars[1]! },
] as const;

function getTierKey(points: number): TierKey {
  if (points >= 3000) return "legendary";
  if (points >= 1000) return "expert";
  if (points >= 300) return "advanced";
  if (points >= 75) return "scholar";
  return "novice";
}

function getRoleLabel(role: string | undefined, t: (key: string) => string): string | null {
  if (!role) return null;
  const normalized = role.toLowerCase();
  if (normalized === "student") return t("rankings.roleStudent");
  if (normalized === "researcher") return t("rankings.roleResearcher");
  if (normalized === "lecturer") return t("rankings.roleLecturer");
  return role;
}

// ────────────────────────── Podium Card ──────────────────────────────────────
function PodiumCard({
  entry,
  slot,
  isMe,
  formatNum,
}: {
  entry: RankingEntry;
  slot: 1 | 2 | 3;
  isMe: boolean;
  formatNum: (value: number) => string;
}) {
  const { t } = useI18n();
  const level = getLevel(entry.points);
  const isFirst = slot === 1;

  const config = {
    1: {
      badge: "bg-apricot text-foreground",
      tile: "bg-apricot-soft",
      height: "md:min-h-[300px]",
      avatarSize: "size-28",
      nameSize: "text-xl",
      icon: <Crown aria-hidden className="size-6 text-apricot" fill="currentColor" />,
    },
    2: {
      badge: "bg-surface-3 text-foreground",
      tile: "bg-surface-2",
      height: "md:min-h-[260px]",
      avatarSize: "size-24",
      nameSize: "text-lg",
      icon: <Medal aria-hidden className="size-5 text-muted-foreground" />,
    },
    3: {
      badge: "bg-sage-soft text-success",
      tile: "bg-sage-soft",
      height: "md:min-h-[230px]",
      avatarSize: "size-20",
      nameSize: "text-base",
      icon: <Award aria-hidden className="size-5 text-success" />,
    },
  }[slot];

  return (
    <Panel
      as="article"
      aria-label={`#${entry.rank} ${entry.name}`}
      className={cn(
        "relative flex flex-col items-center justify-between gap-4 p-5 text-center",
        config.height,
        isMe && "ring-1 ring-primary/40",
      )}
    >
      <div className="flex flex-col items-center gap-1.5">
        {config.icon}
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex h-7 min-w-[2.5rem] items-center justify-center rounded-pill px-3 font-mono text-sm font-medium tabular-nums",
              config.badge,
            )}
          >
            #{entry.rank}
          </span>
          {isMe && (
            <span className="inline-flex h-6 items-center rounded-pill bg-primary px-2 text-[11px] font-medium text-primary-foreground">
              {t("You")}
            </span>
          )}
        </div>
      </div>

      <div
        className={cn(
          config.avatarSize,
          isFirst && "shrink-0",
          "flex items-center justify-center overflow-hidden rounded-full border border-border/70 bg-surface-2",
        )}
      >
        <AvatarImage
          src={entry.avatarUrl}
          alt={entry.name}
          className="h-full w-full object-cover"
          fallback={
            <img
              src={avatars[level]!}
              alt={t("rankings.levelLabel", { level })}
              className="h-full w-full object-contain p-1"
            />
          }
        />
      </div>

      <div className="w-full min-w-0">
        <h4
          className={cn(
            "truncate font-display font-semibold tracking-[-0.02em] text-foreground",
            config.nameSize,
          )}
          data-no-i18n
        >
          {entry.name}
        </h4>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {t("rankings.levelShort", { level })}
          {entry.university ? (
            <>
              {" · "}
              <span data-no-i18n>{entry.university}</span>
            </>
          ) : null}
        </p>
      </div>

      <div className={cn("w-full rounded-lg py-2", config.tile)}>
        <span className="font-mono text-xl font-medium tracking-[-0.02em] tabular-nums text-foreground">
          {formatNum(entry.points)}
        </span>
        <span className="ml-1 text-xs text-muted-foreground">{t("rankings.ptsUnit")}</span>
      </div>
    </Panel>
  );
}

// ────────────────────────── Empty Podium Slot ────────────────────────────────
function EmptyPodium({ slot }: { slot: 1 | 2 | 3 }) {
  const { t } = useI18n();
  const icons = {
    1: <Crown aria-hidden className="size-7 text-muted-foreground/40" />,
    2: <Medal aria-hidden className="size-6 text-muted-foreground/40" />,
    3: <Award aria-hidden className="size-6 text-muted-foreground/40" />,
  };
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border">
      {icons[slot]}
      <p className="text-xs text-muted-foreground">{t("rankings.emptySlot", { place: slot })}</p>
    </div>
  );
}

// ────────────────────────── Table Row ────────────────────────────────────────
function TableRow({
  entry,
  isMe,
  formatNum,
}: {
  entry: RankingEntry;
  isMe: boolean;
  formatNum: (value: number) => string;
}) {
  const { t } = useI18n();
  const level = getLevel(entry.points);
  const roleLabel = getRoleLabel(entry.role, t);

  return (
    <tr className={cn("transition-colors", isMe ? "bg-primary-soft/60" : "hover:bg-surface-2")}>
      <td className="w-16 px-4 py-3.5 text-center sm:px-6">
        <span className="font-mono text-sm tabular-nums text-muted-foreground">#{entry.rank}</span>
      </td>
      <td className="px-3 py-3.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative size-9 shrink-0">
            <div className="h-full w-full overflow-hidden rounded-full border border-border/70 bg-surface-2">
              <AvatarImage
                src={entry.avatarUrl}
                alt={entry.name}
                className="h-full w-full object-cover"
                fallback={
                  <img
                    src={avatars[level]!}
                    alt={t("rankings.levelLabel", { level })}
                    className="h-full w-full object-contain p-0.5"
                  />
                }
              />
            </div>
            <div
              title={t("rankings.levelLabel", { level })}
              className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-foreground"
            >
              <span className="font-mono text-[8px] font-medium text-background">{level}</span>
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "truncate text-sm font-semibold",
                  isMe ? "text-primary" : "text-foreground",
                )}
                data-no-i18n
              >
                {entry.name}
              </span>
              {isMe && (
                <span className="shrink-0 rounded-pill bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
                  {t("You")}
                </span>
              )}
            </div>
            {entry.university && (
              <div className="mt-0.5 truncate text-xs text-muted-foreground" data-no-i18n>
                {entry.university}
              </div>
            )}
          </div>
        </div>
      </td>
      <td className="hidden px-4 py-3.5 text-center sm:table-cell sm:px-6">
        {roleLabel ? (
          <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 text-xs font-medium text-foreground-2">
            {roleLabel}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </td>
      <td className="hidden px-4 py-3.5 text-center md:table-cell md:px-6">
        <div className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
          <FileText aria-hidden className="size-3" />
          {formatNum(entry.credits ?? 0)}
        </div>
      </td>
      <td className="px-4 py-3.5 text-right sm:px-6">
        <span
          className={cn(
            "font-mono text-base font-medium tabular-nums",
            isMe ? "text-primary" : "text-foreground",
          )}
        >
          {formatNum(entry.points)}
        </span>
        <span className="ml-1 text-xs text-muted-foreground">{t("rankings.ptsUnit")}</span>
      </td>
    </tr>
  );
}

// ────────────────────────── Main Page ────────────────────────────────────────
export function RankingsPage() {
  const viewer = useAuthStore((state) => state.user);
  return <RankingsContent key={viewer?.id ?? "guest"} viewerId={viewer?.id} />;
}

function RankingsContent({ viewerId }: { viewerId?: string }) {
  const { t, language } = useI18n();
  const [page, setPage] = useState(1);
  const number = new Intl.NumberFormat(language);
  const formatNum = (value: number) => number.format(value);

  const rankings = useQuery<RankingPageData>({
    queryKey: ["rankings", viewerId ?? null, page],
    placeholderData: (previous) => previous,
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
  const entries = board?.data ?? [];
  const meta = board?.meta ?? { page: 1, limit: 20, total: 0, totalPages: 1 };
  const isFirstPage = meta.page === 1;
  const top3 = isFirstPage ? entries.slice(0, 3) : [];
  const tableRows = isFirstPage ? entries.slice(3) : entries;
  const first = top3[0];
  const second = top3[1];
  const third = top3[2];

  const myPoints = mine?.stats.points ?? 0;
  const myLevel = getLevel(myPoints);
  const myProgress = getLevelProgress(myPoints, myLevel);
  const myNextLevel = getNextLevelPoints(myLevel);
  const activeTierKey = mine ? getTierKey(myPoints) : null;

  const handlePageChange = (nextPage: number) => {
    if (nextPage < 1 || nextPage > meta.totalPages || nextPage === meta.page) return;
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const pageWindowStart = Math.max(1, Math.min(meta.page - 2, meta.totalPages - 4));
  const visiblePages = Array.from(
    { length: Math.min(meta.totalPages, 5) },
    (_, i) => pageWindowStart + i,
  ).filter((p) => p <= meta.totalPages);

  return (
    <div className="min-w-0 pb-12">
      <PageHeader
        title="Leaderboard"
        eyebrow="rankings.eyebrow"
        description="rankings.description"
      />

      <div className="flex min-w-0 flex-col gap-8 xl:flex-row">
        {/* ══════════════ MAIN COLUMN ══════════════ */}
        <div className="min-w-0 flex-1 space-y-8">
          {rankings.isPending ? (
            <div role="status" aria-label={t("Loading leaderboard…")} className="space-y-6">
              <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-3">
                <Skeleton className="h-[240px] rounded-xl" />
                <Skeleton className="h-[280px] rounded-xl" />
                <Skeleton className="h-[210px] rounded-xl" />
              </div>
              <Panel className="space-y-3 p-5">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </Panel>
            </div>
          ) : rankings.isError && !board ? (
            <Panel>
              <div role="alert" className="grid justify-items-center gap-3 px-4 py-14 text-center">
                <p className="font-medium text-foreground">{t("Failed to load rankings.")}</p>
                <Button variant="outline" onClick={() => void rankings.refetch()}>
                  {t("Retry")}
                </Button>
              </div>
            </Panel>
          ) : entries.length === 0 ? (
            <Panel>
              <div className="grid justify-items-center gap-2 px-5 py-16 text-center">
                <Trophy aria-hidden className="mb-1 size-9 text-muted-foreground/50" />
                <h2 className="font-semibold text-foreground">{t("rankings.emptyTitle")}</h2>
                <p className="max-w-sm text-sm text-muted-foreground">
                  {t("rankings.emptyDescription")}
                </p>
              </div>
            </Panel>
          ) : (
            <>
              {/* ── Top 3 Podium (first page only) ── */}
              {isFirstPage && (
                <section aria-label={t("Leaderboard")}>
                  <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-3">
                    {/* Silver (2nd) */}
                    <div className="order-2 md:order-1">
                      {second ? (
                        <PodiumCard
                          entry={second}
                          slot={2}
                          isMe={second.id === viewerId}
                          formatNum={formatNum}
                        />
                      ) : (
                        <EmptyPodium slot={2} />
                      )}
                    </div>
                    {/* Gold (1st) — center / tallest */}
                    <div className="order-1 md:order-2">
                      {first ? (
                        <PodiumCard
                          entry={first}
                          slot={1}
                          isMe={first.id === viewerId}
                          formatNum={formatNum}
                        />
                      ) : (
                        <EmptyPodium slot={1} />
                      )}
                    </div>
                    {/* Bronze (3rd) */}
                    <div className="order-3">
                      {third ? (
                        <PodiumCard
                          entry={third}
                          slot={3}
                          isMe={third.id === viewerId}
                          formatNum={formatNum}
                        />
                      ) : (
                        <EmptyPodium slot={3} />
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* ── Leaderboard Table (rows #4+ on page 1, or all rows on pages 2+) ── */}
              {(tableRows.length > 0 || !isFirstPage) && (
                <section>
                  <Panel className="min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border px-5 py-4">
                      <div className="flex items-center gap-2.5">
                        <Users aria-hidden className="size-4 text-muted-foreground" />
                        <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
                          {t("Rankings")}
                        </h3>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 font-mono text-xs tabular-nums text-foreground-2">
                          {t("rankings.usersCount", { count: formatNum(meta.total) })}
                        </span>
                        {rankings.isFetching && (
                          <Loader2 aria-hidden className="size-4 animate-spin text-primary" />
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-border bg-surface-2 text-xs font-medium text-muted-foreground">
                          <tr>
                            <th scope="col" className="w-16 px-4 py-3 text-center sm:px-6">
                              {t("Rank")}
                            </th>
                            <th scope="col" className="px-3 py-3 sm:px-6">
                              {t("rankings.contributor")}
                            </th>
                            <th
                              scope="col"
                              className="hidden px-4 py-3 text-center sm:table-cell sm:px-6"
                            >
                              {t("rankings.role")}
                            </th>
                            <th
                              scope="col"
                              className="hidden px-4 py-3 text-center md:table-cell md:px-6"
                            >
                              {t("rankings.credits")}
                            </th>
                            <th scope="col" className="px-4 py-3 text-right sm:px-6">
                              {t("Points")}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {tableRows.map((entry) => (
                            <TableRow
                              key={entry.id}
                              entry={entry}
                              isMe={entry.id === viewerId}
                              formatNum={formatNum}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {meta.totalPages > 1 && (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3">
                        {viewerId ? (
                          <>
                            <span className="text-xs text-muted-foreground">
                              {t("rankings.pageWithTotal", {
                                page: meta.page,
                                total: meta.totalPages,
                                count: formatNum(meta.total),
                              })}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="icon"
                                variant="outline"
                                aria-label={t("Previous page")}
                                disabled={meta.page <= 1 || rankings.isFetching}
                                onClick={() => handlePageChange(meta.page - 1)}
                              >
                                <ChevronLeft aria-hidden className="size-4" />
                              </Button>

                              {visiblePages.map((p) => (
                                <Button
                                  key={p}
                                  size="icon"
                                  variant={p === meta.page ? "default" : "outline"}
                                  disabled={rankings.isFetching}
                                  onClick={() => handlePageChange(p)}
                                  className="font-mono text-xs tabular-nums"
                                >
                                  {p}
                                </Button>
                              ))}

                              <Button
                                size="icon"
                                variant="outline"
                                aria-label={t("Next page")}
                                disabled={meta.page >= meta.totalPages || rankings.isFetching}
                                onClick={() => handlePageChange(meta.page + 1)}
                              >
                                <ChevronRight aria-hidden className="size-4" />
                              </Button>
                            </div>
                          </>
                        ) : (
                          <>
                            <span className="text-sm text-muted-foreground">
                              {t("rankings.guestPreview")}
                            </span>
                            <Button variant="outline" asChild>
                              <Link to="/login">{t("Sign in")}</Link>
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </Panel>
                </section>
              )}
            </>
          )}
        </div>

        {/* ══════════════ SIDEBAR ══════════════ */}
        <aside className="w-full shrink-0 space-y-5 xl:w-[320px]">
          {/* ── Your Position Card ── */}
          {viewerId && (
            <Panel className="p-5">
              <div className="mb-4 flex items-center gap-2">
                <ShieldCheck aria-hidden className="size-4 text-muted-foreground" />
                <h2 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
                  {t("Your Position")}
                </h2>
              </div>

              {personal.isPending ? (
                <div
                  role="status"
                  aria-label={t("Loading leaderboard…")}
                  className="space-y-3"
                >
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-2 w-full" />
                  <div className="grid grid-cols-2 gap-2.5">
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                  </div>
                </div>
              ) : personal.isError ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-muted-foreground">
                    {t("rankings.personalError")}
                  </p>
                  <Button size="sm" variant="outline" onClick={() => void personal.refetch()}>
                    {t("Retry")}
                  </Button>
                </div>
              ) : mine ? (
                <>
                  <div className="mb-4 flex items-center gap-4">
                    <div className="size-16 shrink-0 overflow-hidden rounded-full border border-border/70 bg-primary-soft">
                      <AvatarImage
                        src={mine.user.avatarUrl}
                        alt={mine.user.name}
                        loading="eager"
                        className="h-full w-full object-cover"
                        fallback={
                          <img
                            src={avatars[myLevel]!}
                            alt={t("rankings.levelLabel", { level: myLevel })}
                            className="h-full w-full object-contain p-2"
                          />
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="font-mono text-4xl font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground">
                        #{mine.rank}
                      </div>
                      <div className="mt-1.5 text-xs text-muted-foreground">
                        {t("rankings.levelLabel", { level: myLevel })} ·{" "}
                        <span className="font-mono tabular-nums">{formatNum(myPoints)}</span>{" "}
                        {t("rankings.ptsUnit")}
                      </div>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="mb-1.5 flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
                      <span>{t("rankings.levelShort", { level: myLevel })}</span>
                      <span>{t("rankings.levelShort", { level: Math.min(myLevel + 1, 10) })}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-slow"
                        style={{ width: `${myProgress}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-muted-foreground">
                      <span>
                        {formatNum(myPoints)} {t("rankings.ptsUnit")}
                      </span>
                      <span>
                        {myLevel < 10
                          ? t("rankings.nextLevel", { points: formatNum(myNextLevel) })
                          : t("rankings.maxLevel")}
                      </span>
                    </div>
                  </div>

                  <StatGrid className="grid-cols-2 lg:grid-cols-2">
                    <StatTile
                      tone="sage"
                      label={t("rankings.approvedPdfs")}
                      value={formatNum(mine.stats.uploadedPdfs)}
                    />
                    <StatTile
                      tone="apricot"
                      label={t("rankings.paperRatings")}
                      value={formatNum(mine.stats.ratingsGiven)}
                    />
                    <StatTile
                      tone="teal"
                      label={t("rankings.forumAcceptedAnswers")}
                      value={formatNum(mine.stats.forumAcceptedAnswers ?? 0)}
                    />
                    <StatTile
                      tone="primary"
                      label={t("rankings.forumLikes")}
                      value={formatNum(mine.stats.forumLikesReceived ?? 0)}
                    />
                  </StatGrid>

                  <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-xs text-muted-foreground">
                    <span>{t("rankings.paperRequests")}</span>
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {formatNum(mine.stats.requestedPapers)}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("rankings.unranked")}</p>
              )}
            </Panel>
          )}

          {/* ── How Points Are Earned ── */}
          <Panel className="p-5">
            <h2 className="mb-4 flex items-center gap-2 font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
              <TrendingUp aria-hidden className="size-4 text-muted-foreground" />
              {t("How Points Are Earned")}
            </h2>
            <div className="space-y-3">
              {[
                {
                  key: "upload",
                  icon: <Upload aria-hidden className="size-4" />,
                  color: "bg-sage-soft text-success",
                  title: t("rankings.ruleUploadTitle"),
                  value: t("rankings.ruleUploadValue"),
                },
                {
                  key: "rating",
                  icon: <Star aria-hidden className="size-4" />,
                  color: "bg-primary-soft text-primary",
                  title: t("rankings.ruleRatingTitle"),
                  value: t("rankings.ruleRatingValue"),
                },
                {
                  key: "forum-accepted",
                  icon: <CheckCircle2 aria-hidden className="size-4" />,
                  color: "bg-teal-soft text-teal",
                  title: t("rankings.ruleForumAcceptedTitle"),
                  value: t("rankings.ruleForumAcceptedValue"),
                },
                {
                  key: "forum-like",
                  icon: <ThumbsUp aria-hidden className="size-4" />,
                  color: "bg-apricot-soft text-foreground-2",
                  title: t("rankings.ruleForumLikeTitle"),
                  value: t("rankings.ruleForumLikeValue"),
                },
              ].map((item) => (
                <div key={item.key} className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-lg",
                      item.color,
                    )}
                  >
                    {item.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-foreground">
                      {item.title}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{item.value}</div>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3.5 border-t border-border pt-3 text-xs text-muted-foreground">
              {t("rankings.tieRule")}
            </p>
          </Panel>

          {/* ── Level Tiers ── */}
          <Panel className="p-5">
            <h2 className="mb-4 flex items-center gap-2 font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
              <Trophy aria-hidden className="size-4 text-muted-foreground" />
              {t("Level Tiers")}
            </h2>
            <div className="space-y-2">
              {LEVEL_TIERS.map((tier) => {
                const isCurrentTier = activeTierKey === tier.key;
                return (
                  <div
                    key={tier.lv}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg p-2 transition-colors hover:bg-surface-2",
                      isCurrentTier && "bg-primary-soft",
                    )}
                  >
                    <img
                      src={tier.img}
                      alt={t("rankings.levelShort", { level: tier.lv })}
                      className="size-7 shrink-0 object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-foreground">
                        {t(tier.labelKey)}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {tier.pts} {t("rankings.ptsUnit")}
                      </div>
                    </div>
                    {isCurrentTier && (
                      <span className="rounded-pill bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
                        {t("You")}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
