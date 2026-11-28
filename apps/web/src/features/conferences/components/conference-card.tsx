import { useState } from "react";
import type { Conference } from "@trend/shared-types";
import { AlertTriangle, CalendarDays, ExternalLink, FileText, Globe2, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import {
  DEADLINE_TONE,
  FORMAT_LABELS,
  formatConferenceDate,
  formatDateRange,
  INDEXING_LABELS,
  PAPER_TYPE_LABELS,
  RANK_LABELS,
  RANK_TONE,
} from "../conference-format";

export function DeadlinePill({ conference }: { conference: Conference }) {
  const { t } = useI18n();
  const days = conference.daysUntilDeadline;
  const isAbstract = conference.abstractDeadline !== null && conference.nextDeadline === conference.abstractDeadline;
  const label =
    conference.deadlineState === "CLOSED"
      ? t("Closed")
      : days === 0
        ? t("Due today")
        : isAbstract
          ? t("Abstract due in {{count}} days", { count: days })
          : t("{{count}} days left", { count: days });
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold", DEADLINE_TONE[conference.deadlineState])}>{label}</span>;
}

export function RankBadge({ conference }: { conference: Pick<Conference, "coreRank" | "rankSource"> }) {
  const { t } = useI18n();
  const key = conference.coreRank ?? "UNRANKED";
  return (
    <span
      className={cn("inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-bold", RANK_TONE[key])}
      title={conference.rankSource ? t("Ranking source: {{source}}", { source: conference.rankSource }) : undefined}
    >
      {t(RANK_LABELS[key])}
    </span>
  );
}

export function CcfBadge({ rank }: { rank: string | null }) {
  const { t } = useI18n();
  if (!rank) return null;
  return (
    <span className="inline-flex items-center rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-xs font-bold text-rose-700 dark:text-rose-300" title={t("China Computer Federation ranking")}>
      {t("CCF {{rank}}", { rank })}
    </span>
  );
}

const TOPIC_PREVIEW = 8;

export function ConferenceCard({ conference }: { conference: Conference }) {
  const { t, language } = useI18n();
  const [showAllTopics, setShowAllTopics] = useState(false);
  const topics = showAllTopics ? conference.topics : conference.topics.slice(0, TOPIC_PREVIEW);
  const location = [conference.city, conference.country].filter((part) => part && part !== "TBA").join(", ");
  const dates: { label: string; value: string | null }[] = [
    { label: t("Abstract"), value: formatConferenceDate(conference.abstractDeadline, language) },
    { label: t("Full paper"), value: formatConferenceDate(conference.submissionDeadline, language) },
    { label: t("Notification"), value: formatConferenceDate(conference.notificationDate, language) },
    { label: t("Conference"), value: formatDateRange(conference.eventStartDate, conference.eventEndDate, language) },
  ];

  return (
    <article className={cn("glass-content flex min-w-0 flex-col gap-4 rounded-2xl p-5", conference.deadlineState === "CLOSED" && "opacity-75")}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-extrabold tracking-tight">
              {conference.acronym}
              {conference.edition ? <span className="font-semibold text-muted-foreground"> {conference.edition}</span> : null}
            </h3>
            <RankBadge conference={conference} />
            <CcfBadge rank={conference.ccfRank} />
            {conference.scopusIndexed ? (
              <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">Scopus</span>
            ) : null}
          </div>
          <p className="text-sm font-medium text-muted-foreground">{conference.name}</p>
        </div>
        <DeadlinePill conference={conference} />
      </header>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
        {dates.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="flex items-center gap-1 font-semibold text-muted-foreground"><CalendarDays className="h-3 w-3" />{item.label}</dt>
            <dd className="break-words font-semibold">{item.value ?? "—"}</dd>
          </div>
        ))}
      </dl>

      {!conference.datesConfirmed ? (
        <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t("Estimated dates. Check the official call for papers before planning your submission.")}
        </p>
      ) : null}

      {conference.source === "CCFDDL" && conference.lastSyncedAt ? (
        <p className="text-[11px] text-muted-foreground">
          {t("Deadlines synced automatically from ccf-deadlines on {{date}}. Check the official call for papers.", { date: formatConferenceDate(conference.lastSyncedAt, language) ?? "" })}
        </p>
      ) : null}

      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t("Accepted topics")}</p>
        <div className="flex flex-wrap gap-1.5">
          {topics.map((topic) => <Badge key={topic} variant="outline" className="font-medium">{topic}</Badge>)}
          {conference.topics.length > TOPIC_PREVIEW ? (
            <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setShowAllTopics((value) => !value)}>
              {showAllTopics ? t("Show less") : t("+{{count}} more", { count: conference.topics.length - TOPIC_PREVIEW })}
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 text-xs sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="font-bold uppercase tracking-wide text-muted-foreground">{t("Paper types")}</p>
          <div className="flex flex-wrap gap-1.5">
            {conference.paperTypes.map((type) => <Badge key={type} variant="soft">{t(PAPER_TYPE_LABELS[type])}</Badge>)}
          </div>
          {conference.pageLimit ? <p className="flex items-center gap-1 text-muted-foreground"><FileText className="h-3 w-3" />{conference.pageLimit}</p> : null}
        </div>
        <div className="space-y-1.5">
          <p className="font-bold uppercase tracking-wide text-muted-foreground">{t("Indexing and publisher")}</p>
          <div className="flex flex-wrap gap-1.5">
            {conference.indexing.map((index) => <Badge key={index} variant="secondary">{t(INDEXING_LABELS[index])}</Badge>)}
          </div>
          {conference.publisher ? <p className="text-muted-foreground">{conference.publisher}</p> : null}
        </div>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
          <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{location || t("Location to be announced")}</span>
          <span className="flex items-center gap-1"><Globe2 className="h-3.5 w-3.5" />{t(FORMAT_LABELS[conference.format])}</span>
          {conference.researchAreas.slice(0, 3).map((area) => <span key={area} className="rounded-full bg-foreground/[0.05] px-2 py-0.5 font-medium">{area}</span>)}
        </div>
        <div className="flex gap-3">
          {conference.cfpUrl ? (
            <a href={conference.cfpUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
              {t("Call for papers")}<ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
          {conference.websiteUrl ? (
            <a href={conference.websiteUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
              {t("Website")}<ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      </footer>
    </article>
  );
}
