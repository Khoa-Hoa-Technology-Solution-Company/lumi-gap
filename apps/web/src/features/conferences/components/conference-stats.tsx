import type { ReactNode } from "react";
import type { ConferenceCount, ConferenceStats } from "@trend/shared-types";
import { AlarmClock, CalendarClock, CalendarRange, BadgeCheck, Trophy } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { formatMonth, formatMonthShort, INDEXING_LABELS, PAPER_TYPE_LABELS, RANK_LABELS } from "../conference-format";

function Tile({ icon, label, value, hint, tone }: { icon: ReactNode; label: string; value: number; hint?: string; tone: string }) {
  return (
    <div className="glass-content flex min-w-0 items-center gap-3 rounded-2xl p-4">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}>{icon}</span>
      <div className="min-w-0">
        <p className="text-2xl font-extrabold leading-none tabular-nums">{value}</p>
        <p className="mt-1 truncate text-xs font-semibold text-muted-foreground">{label}</p>
        {hint ? <p className="truncate text-[11px] text-muted-foreground/80">{hint}</p> : null}
      </div>
    </div>
  );
}

function BarList({ title, items, labelFor }: { title: string; items: ConferenceCount[]; labelFor: (key: string) => string }) {
  const { t } = useI18n();
  const max = Math.max(1, ...items.map((item) => item.count));
  return (
    <section className="glass-content min-w-0 rounded-2xl p-4" aria-label={title}>
      <h3 className="mb-3 text-sm font-bold tracking-tight">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("No data for these filters")}</p>
      ) : (
        <ul className="space-y-2">
          {items.slice(0, 7).map((item) => (
            <li key={item.key} className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-2 text-xs">
              <span className="truncate font-medium" title={labelFor(item.key)}>{labelFor(item.key)}</span>
              <span className="h-2 overflow-hidden rounded-full bg-foreground/[0.06]">
                <span className="block h-full rounded-full bg-primary/80" style={{ width: `${(item.count / max) * 100}%` }} />
              </span>
              <span className="w-6 text-right font-semibold tabular-nums">{item.count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MonthColumns({ items, className }: { items: ConferenceCount[]; className?: string }) {
  const { t, language } = useI18n();
  const max = Math.max(1, ...items.map((item) => item.count));
  return (
    <section className={cn("glass-content min-w-0 rounded-2xl p-4", className)} aria-label={t("Deadlines by month")}>
      <h3 className="mb-3 text-sm font-bold tracking-tight">{t("Deadlines by month")}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("No open deadlines")}</p>
      ) : (
        <div className="flex h-32 items-end gap-1.5" role="img" aria-label={items.map((item) => `${item.key}: ${item.count}`).join(", ")}>
          {items.slice(0, 12).map((item, index) => {
            // Show the year only under the first column and under each January.
            const showYear = index === 0 || item.key.endsWith("-01");
            return (
              <div key={item.key} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={formatMonth(item.key, language)}>
                <span className="text-[11px] font-semibold tabular-nums">{item.count}</span>
                <span className="w-full max-w-8 rounded-t-md bg-primary/75" style={{ height: `${Math.max(6, (item.count / max) * 72)}px` }} />
                <span className="flex flex-col items-center text-[10px] leading-tight text-muted-foreground">
                  <span>{formatMonthShort(item.key, language)}</span>
                  <span className={cn("tabular-nums", !showYear && "invisible")}>{item.key.slice(2, 4)}</span>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function ConferenceStatsPanel({ stats, isLoading }: { stats: ConferenceStats | undefined; isLoading: boolean }) {
  const { t } = useI18n();
  if (isLoading && !stats) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-[76px] rounded-2xl" />)}
      </div>
    );
  }
  if (!stats) return null;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile icon={<CalendarRange className="h-5 w-5" />} label={t("Open for submission")} value={stats.open} hint={stats.closed ? t("{{count}} closed", { count: stats.closed }) : undefined} tone="bg-primary/12 text-primary" />
        <Tile icon={<AlarmClock className="h-5 w-5" />} label={t("Closing within 7 days")} value={stats.closingIn7Days} tone="bg-orange-500/15 text-orange-600 dark:text-orange-300" />
        <Tile icon={<CalendarClock className="h-5 w-5" />} label={t("Closing within 30 days")} value={stats.closingIn30Days} hint={t("{{count}} within 90 days", { count: stats.closingIn90Days })} tone="bg-amber-500/15 text-amber-600 dark:text-amber-300" />
        <Tile icon={<BadgeCheck className="h-5 w-5" />} label={t("Scopus-indexed")} value={stats.scopusIndexed} tone="bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" />
        <Tile icon={<Trophy className="h-5 w-5" />} label={t("CORE-ranked")} value={stats.ranked} tone="bg-violet-500/15 text-violet-600 dark:text-violet-300" />
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
        <BarList title={t("By CORE rank")} items={stats.byCoreRank} labelFor={(key) => t(RANK_LABELS[key as keyof typeof RANK_LABELS] ?? key)} />
        <BarList title={t("By indexing")} items={stats.byIndexing} labelFor={(key) => t(INDEXING_LABELS[key as keyof typeof INDEXING_LABELS] ?? key)} />
        <BarList title={t("Accepted paper types")} items={stats.byPaperType} labelFor={(key) => t(PAPER_TYPE_LABELS[key as keyof typeof PAPER_TYPE_LABELS] ?? key)} />
        <BarList title={t("By country")} items={stats.byCountry} labelFor={(key) => key} />
        <MonthColumns items={stats.byDeadlineMonth} className="md:col-span-2" />
      </div>
    </div>
  );
}
