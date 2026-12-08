import { useLatest } from "@/hooks/use-latest";
import React, { useEffect, useState } from 'react';
import { Crown, Trophy, Medal, Award, ShieldCheck, FileText, Upload, Star, Loader2, ChevronLeft, ChevronRight, TrendingUp, Users } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/panel';
import { StatGrid, StatTile } from '@/components/ui/stat-tile';
import { cn } from '@/utils/cn';
import { api } from '@/services/api-client';
import { useAuthStore } from '@/stores/auth-store';

import { avatars, getLevel, getLevelProgress, getNextLevelPoints } from '@/utils/level';
import { AvatarImage } from '@/components/ui/user-avatar';
import { formatNumber } from '@/utils';

interface RankingUser {
  rank: number;
  id: string;
  name: string;
  university: string;
  role: string;
  points: number;
  credits: number;
  avatarUrl: string | null;
  level?: number;
  isMe?: boolean;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

interface MyRankingStats {
  points: number;
  uploadCreditReward: number;
  uploadedPdfs: number;
  requestedPapers: number;
  ratingsGiven: number;
  penaltyPoints: number;
}

interface MyRanking {
  rank: number;
  user: { id: string; name: string; university: string; role: string; avatarUrl: string | null };
  stats: MyRankingStats;
}

// ────────────────────────── Podium Card ──────────────────────────────────────
interface PodiumCardProps {
  user: RankingUser;
  place: 1 | 2 | 3;
}

function PodiumCard({ user, place }: PodiumCardProps) {
  const isFirst = place === 1;

  const config = {
    1: { badge: 'bg-apricot text-foreground', tile: 'bg-apricot-soft', height: 'md:min-h-[300px]', avatarSize: 'size-28', nameSize: 'text-xl', icon: <Crown className="size-6 text-apricot" fill="currentColor" /> },
    2: { badge: 'bg-surface-3 text-foreground', tile: 'bg-surface-2', height: 'md:min-h-[260px]', avatarSize: 'size-24', nameSize: 'text-lg', icon: <Medal className="size-5 text-muted-foreground" /> },
    3: { badge: 'bg-sage-soft text-success', tile: 'bg-sage-soft', height: 'md:min-h-[230px]', avatarSize: 'size-20', nameSize: 'text-base', icon: <Award className="size-5 text-success" /> },
  }[place];

  return (
    <Panel
      as="article"
      aria-label={`#${place} ${user.name}`}
      className={cn('relative flex flex-col items-center justify-between gap-4 p-5 text-center', config.height)}
    >
      <div className="flex flex-col items-center gap-1.5">
        {config.icon}
        <span className={cn('inline-flex h-7 min-w-[2.5rem] items-center justify-center rounded-pill px-3 font-mono text-sm font-medium', config.badge)}>#{place}</span>
      </div>

      <div className={cn(config.avatarSize, isFirst && 'shrink-0', 'flex items-center justify-center overflow-hidden rounded-full border border-border/70 bg-surface-2')}>
        <AvatarImage
          src={user.avatarUrl}
          alt={user.name}
          className="h-full w-full object-cover"
          fallback={<img src={avatars[user.level ?? 1]!} alt={`Level ${user.level}`} className="h-full w-full object-contain p-1" />}
        />
      </div>

      <div className="w-full min-w-0">
        <h4 className={cn('truncate font-display font-semibold tracking-[-0.02em] text-foreground', config.nameSize)}>{user.name}</h4>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          Lv.{user.level} · {user.university || 'N/A'}
        </p>
      </div>

      <div className={cn('w-full rounded-lg py-2', config.tile)}>
        <span className="font-mono text-xl font-medium tracking-[-0.02em] text-foreground">{formatNumber(user.points)}</span>
        <span className="ml-1 text-xs text-muted-foreground">pts</span>
      </div>
    </Panel>
  );
}

// ────────────────────────── Table Row ────────────────────────────────────────
function TableRow({ user }: { user: RankingUser }) {
  return (
    <tr
      className={cn('transition-colors', user.isMe ? 'bg-primary-soft/60' : 'hover:bg-surface-2')}
    >
      <td className="px-6 py-4 text-center w-16">
        <span className="font-mono text-sm text-muted-foreground">#{user.rank}</span>
      </td>
      <td className="px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 shrink-0 relative">
            <div className="h-full w-full overflow-hidden rounded-full border border-border/70 bg-surface-2">
              <AvatarImage
                src={user.avatarUrl}
                alt={user.name}
                className="h-full w-full object-cover"
                fallback={<img src={avatars[user.level ?? 1]!} alt={`Lv ${user.level}`} className="w-full h-full object-contain p-0.5" />}
              />
            </div>
            <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-foreground rounded-full flex items-center justify-center">
              <span className="font-mono text-[8px] text-background">{user.level}</span>
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`font-bold text-sm truncate ${user.isMe ? 'text-primary' : 'text-foreground'}`}>
                {user.name}
              </span>
              {user.isMe && (
                <span className="shrink-0 rounded-pill bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">You</span>
              )}
            </div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {user.university || '—'}
            </div>
          </div>
        </div>
      </td>
      <td className="px-6 py-4 text-center hidden sm:table-cell">
        <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 text-xs font-medium capitalize text-foreground-2">
          {user.role}
        </span>
      </td>
      <td className="px-6 py-4 text-center hidden md:table-cell">
        <div className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
          <FileText className="w-3 h-3" /> {user.credits}
        </div>
      </td>
      <td className="px-6 py-4 text-right">
        <span className={`font-mono text-base font-medium ${user.isMe ? 'text-primary' : 'text-foreground'}`}>
          {formatNumber(user.points)}
        </span>
        <span className="ml-0.5 text-xs text-muted-foreground">pts</span>
      </td>
    </tr>
  );
}

// ────────────────────────── Main Component ───────────────────────────────────
export function RankingsPage() {
  const [rankings, setRankings] = useState<RankingUser[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [myRanking, setMyRanking] = useState<MyRanking | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageLoading, setPageLoading] = useState(false);
  const [error, setError] = useState(false);
  const currentUser = useAuthStore((s) => s.user);

  const fetchRankings = async (page: number) => {
    setPageLoading(true);
    setError(false);
    try {
      const res = await api.get(`/auth/rankings/top?page=${page}&limit=20`);
      const raw: RankingUser[] = (res.data.data ?? []).map((u: any) => ({
        ...u,
        level: getLevel(u.points),
        isMe: u.id === currentUser?.id,
      }));
      // Before anyone has earned a point every place is a tie at 0: an empty board, not a podium.
      const started = raw.some((u) => u.points > 0) || page > 1;
      setRankings(started ? raw : []);
      setPagination((started ? res.data.meta : null) ?? { page, limit: 20, total: started ? raw.length : 0, totalPages: 1 });
    } catch {
      // Distinguish a real fetch error from a genuinely empty leaderboard.
      setError(true);
    } finally {
      setPageLoading(false);
      setLoading(false);
    }
  };

  const fetchMyRanking = async () => {
    if (!currentUser) return;
    try {
      const res = await api.get('/auth/rankings/me');
      if (res.data.success) setMyRanking(res.data.data as MyRanking);
    } catch {
      // not ranked or not logged in
    }
  };

  const fetchRankingsRef = useLatest(fetchRankings), fetchMyRankingRef = useLatest(fetchMyRanking);
  // Reload the board and the viewer's own place when the signed-in account changes.
  useEffect(() => {
    void fetchRankingsRef.current(1);
    void fetchMyRankingRef.current();
  }, [currentUser?.id, fetchRankingsRef, fetchMyRankingRef]);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > pagination.totalPages) return;
    void fetchRankings(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="relative">
          <Loader2 className="size-8 animate-spin text-primary" />
        </div>
        <p className="text-sm text-muted-foreground">Loading leaderboard…</p>
      </div>
    );
  }

  // Real fetch error → don't masquerade as an empty leaderboard; offer a retry.
  if (error && rankings.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-6">
        <p className="font-display font-semibold text-foreground">Failed to load rankings.</p>
        <p className="text-sm text-muted-foreground">Please try again later.</p>
        <Button onClick={() => void fetchRankings(1)} className="mt-2">
          Retry
        </Button>
      </div>
    );
  }

  const isFirstPage = pagination.page === 1;
  const top3 = isFirstPage ? rankings.slice(0, 3) : [];
  const tableRows = isFirstPage ? rankings.slice(3) : rankings;
  const first = top3[0];
  const second = top3[1];
  const third = top3[2];

  const userPoints = myRanking ? myRanking.stats.points : (currentUser?.points ?? 0);
  const myLevel = getLevel(userPoints);
  const myProgress = getLevelProgress(userPoints, myLevel);
  const myNextLevel = getNextLevelPoints(myLevel);

  function getTierLabel(pts: number) {
    if (pts >= 3000) return 'Legendary';
    if (pts >= 1000) return 'Expert';
    if (pts >= 300) return 'Advanced';
    if (pts >= 75) return 'Scholar';
    return 'Novice';
  }
  const activeTier = getTierLabel(userPoints);

  return (
    <>

      <div className="w-full pb-12">

        {/* ── Page Header ── */}
        <PageHeader
          title="Leaderboard"
          eyebrow="Community"
          description="Top contributors by approved PDFs, useful ratings, and academic impact."
        />

        <div className="flex flex-col gap-8 xl:flex-row">

          {/* ══════════════ MAIN COLUMN ══════════════ */}
          <div className="flex-1 min-w-0 space-y-10">

            {/* ── Podium (first page only) ── */}
            {isFirstPage && (
              <section>

                {rankings.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border py-20 text-center text-muted-foreground">
                    <Trophy className="mx-auto mb-3 size-10 opacity-40" />
                    <p className="font-medium text-foreground-2">No ranking data yet.</p>
                    <p className="text-sm mt-1">Be the first to contribute and earn points!</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-3">
                    {/* Silver (2nd) */}
                    <div className="order-2 md:order-1">
                      {second
                        ? <PodiumCard user={second} place={2} />
                        : <EmptyPodium place={2} />}
                    </div>
                    {/* Gold (1st) — center/tallest */}
                    <div className="order-1 md:order-2">
                      {first
                        ? <PodiumCard user={first} place={1} />
                        : <EmptyPodium place={1} />}
                    </div>
                    {/* Bronze (3rd) */}
                    <div className="order-3">
                      {third
                        ? <PodiumCard user={third} place={3} />
                        : <EmptyPodium place={3} />}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* ── Leaderboard Table ── */}
            <section>
              <Panel className="overflow-hidden">

                {/* Table header bar */}
                <div className="flex items-center justify-between border-b border-border px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <Users className="size-4 text-muted-foreground" />
                    <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">Rankings</h3>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 font-mono text-xs text-foreground-2">
                      {pagination.total} Users
                    </span>
                    {pageLoading && <Loader2 className="w-4 h-4 animate-spin text-primary" />}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-surface-2 text-xs font-medium text-muted-foreground">
                      <tr>
                        <th className="px-6 py-3 w-16 text-center">Rank</th>
                        <th className="px-6 py-3">User</th>
                        <th className="px-6 py-3 text-center hidden sm:table-cell">Role</th>
                        <th className="px-6 py-3 text-center hidden md:table-cell">Credits</th>
                        <th className="px-6 py-3 text-right">Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {tableRows.length === 0 && (
                        <tr>
                          <td colSpan={5} className="text-center py-12 text-muted-foreground text-sm">
                            No users on this page.
                          </td>
                        </tr>
                      )}
                      {tableRows.map((user) => (
                        <TableRow key={user.id} user={user} />
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {pagination.totalPages > 1 && (
                  <div className="flex flex-col items-center justify-between gap-4 border-t border-border px-5 py-3 sm:flex-row">
                    <span className="text-center text-xs text-muted-foreground sm:text-left">
                      Page {pagination.page} of {pagination.totalPages} · {pagination.total} total
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handlePageChange(pagination.page - 1)}
                        disabled={pagination.page <= 1 || pageLoading}
                        className="inline-flex size-9 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label="Previous page"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      {Array.from({ length: Math.min(pagination.totalPages, 5) }, (_, i) => {
                        const p = Math.max(1, pagination.page - 2) + i;
                        if (p > pagination.totalPages) return null;
                        return (
                          <button
                            key={p}
                            onClick={() => handlePageChange(p)}
                            disabled={pageLoading}
                            className={`size-9 rounded-md font-mono text-xs transition-colors ${
                              p === pagination.page
                                ? 'bg-primary text-primary-foreground'
                                : 'border border-border text-muted-foreground hover:bg-surface-2'
                            }`}
                          >
                            {p}
                          </button>
                        );
                      })}

                      <button
                        onClick={() => handlePageChange(pagination.page + 1)}
                        disabled={pagination.page >= pagination.totalPages || pageLoading}
                        className="inline-flex size-9 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label="Next page"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </Panel>
            </section>
          </div>

          {/* ══════════════ SIDEBAR ══════════════ */}
          <aside className="w-full xl:w-[320px] shrink-0 space-y-5">

            {/* ── Your Position Card ── */}
            {myRanking ? (
              <Panel className="p-5">
                <div className="mb-4 flex items-center gap-2">
                  <ShieldCheck className="size-4 text-muted-foreground" />
                  <h3 className="font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">Your Position</h3>
                </div>

                <div className="mb-4 flex items-center gap-4">
                  <div className="size-16 shrink-0 overflow-hidden rounded-full border border-border/70 bg-primary-soft">
                    <AvatarImage
                      src={myRanking.user.avatarUrl}
                      alt={myRanking.user.name}
                      loading="eager"
                      className="h-full w-full object-cover"
                      fallback={<img src={avatars[myLevel]!} alt="My Level" className="h-full w-full object-contain p-2" />}
                    />
                  </div>
                  <div>
                    <div className="font-mono text-4xl font-medium leading-none tracking-[-0.03em] text-foreground">#{myRanking.rank}</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Level {myLevel} · <span className="font-mono">{formatNumber(myRanking.stats.points)}</span> pts
                    </div>
                  </div>
                </div>

                <div className="mb-4">
                  <div className="mb-1.5 flex justify-between font-mono text-[11px] text-muted-foreground">
                    <span>Lv.{myLevel}</span>
                    <span>Lv.{Math.min(myLevel + 1, 10)}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full rounded-full bg-primary transition-all duration-slow" style={{ width: `${myProgress}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[11px] text-muted-foreground">
                    <span>{myRanking.stats.points} pts</span>
                    {myLevel < 10 && <span>Next: {myNextLevel} pts</span>}
                  </div>
                </div>

                <StatGrid className="grid-cols-3 lg:grid-cols-3">
                  <StatTile tone="sage" label="Uploads" value={myRanking.stats.uploadedPdfs} />
                  <StatTile tone="apricot" label="Ratings" value={myRanking.stats.ratingsGiven} />
                  <StatTile tone="primary" label="Papers" value={myRanking.stats.requestedPapers} />
                </StatGrid>
              </Panel>
            ) : null}

            {/* ── Trending ── */}
            <Panel className="p-5">
              <h3 className="mb-4 flex items-center gap-2 font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
                <TrendingUp className="size-4 text-muted-foreground" />
                How Points Are Earned
              </h3>
              <div className="space-y-3">
                {[
                  { icon: <Upload className="w-4 h-4" />, color: 'bg-sage-soft text-success', label: 'Successful PDF Upload', value: '+60–180 pts' },
                  { icon: <Star className="w-4 h-4" />, color: 'bg-primary-soft text-primary', label: 'Rate a Paper / Report', value: '+5 pts each' },
                  { icon: <Award className="w-4 h-4" />, color: 'bg-apricot-soft text-foreground-2', label: 'Download a Paper', value: 'Credits used' },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-3 group">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${item.color} `}>
                      {item.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="truncate text-[13px] font-medium text-foreground">{item.label}</div>
                      <div className="font-mono text-xs text-muted-foreground">{item.value}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>

            {/* ── Level Guide ── */}
            <Panel className="p-5">
              <h3 className="mb-4 flex items-center gap-2 font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">
                <Trophy className="size-4 text-muted-foreground" />
                Level Tiers
              </h3>
              <div className="space-y-2">
                {([
                  { lv: 10, label: 'Legendary', pts: '3000+', img: avatars[10] },
                  { lv: 7, label: 'Expert', pts: '1000+', img: avatars[7] },
                  { lv: 5, label: 'Advanced', pts: '300+', img: avatars[5] },
                  { lv: 3, label: 'Scholar', pts: '75+', img: avatars[3] },
                  { lv: 1, label: 'Novice', pts: '0+', img: avatars[1] },
                ] as const).map((tier) => {
                  const isCurrentTier = activeTier === tier.label;
                  return (
                    <div
                      key={tier.lv}
                      className={`flex items-center gap-2.5 rounded-lg p-2 transition-colors hover:bg-surface-2 ${isCurrentTier ? 'bg-primary-soft' : ''}`}
                    >
                      <img src={tier.img} alt={`Lv${tier.lv}`} className="w-7 h-7 object-contain shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-medium text-foreground">{tier.label}</div>
                        <div className="font-mono text-xs text-muted-foreground">{tier.pts} pts</div>
                      </div>
                      {isCurrentTier && (
                        <span className="rounded-pill bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">YOU</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Panel>

          </aside>
        </div>
      </div>
    </>
  );
}

// ── Empty Podium Slot ──────────────────────────────────────────────────────
function EmptyPodium({ place }: { place: 1 | 2 | 3 }) {
  const icons = { 1: <Crown className="size-7 text-muted-foreground/40" />, 2: <Medal className="size-6 text-muted-foreground/40" />, 3: <Award className="size-6 text-muted-foreground/40" /> };
  return (
    <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border">
      {icons[place]}
      <p className="text-xs text-muted-foreground">Rank #{place} is empty</p>
    </div>
  );
}
