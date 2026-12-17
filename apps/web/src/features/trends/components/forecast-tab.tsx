import { Fragment, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Info, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  type TrendForecastLanguage,
  type TrendForecastResponse,
  type TrendForecastSignalKey,
  type TrendForecastTopic,
  type TrendListScope,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n, type UiLanguageCode } from "@/i18n";
import type { TranslateForecast } from "@/i18n/locales/trend-forecast/en";
import { useAuthStore } from "@/stores/auth-store";
import { formatNumber } from "@/utils";
import { ForecastFieldOverview } from "./forecast-field-overview";
import { ForecastHighlights } from "./forecast-highlights";
import { useCreateResearchBrief } from "@/features/research-briefs/hooks/use-research-briefs";
import { englishCoverageTranslate } from "../coverage-format";
import { OUTLOOK_LABELS, OUTLOOK_STYLE, TIE_NOTE_MIN_GROUP, formatForecastProbability, formatSignedPct, probabilityTies, tiedWithOthers } from "../forecast-format";
import { ForecastResearchDirections, briefPendingKey, type CoverageTranslate, type ForecastBriefActions, type ForecastTrendActions } from "./forecast-research-directions";
import { ExplainForecastTopic } from "./forecast-explain-topic";
import { TextList } from "./forecast-text-list";
import { useExplainForecastTopic, useRefreshTrendForecast, useTrendForecast } from "../hooks/use-trends";

export { formatForecastProbability, formatSignedPct };

export interface ForecastTabProps {
  /** "mine" lists only the topics of the reader's academic profile. */
  scope?: TrendListScope;
  /** With scope "mine": the one profile field shown; empty for all of them. */
  field?: string;
  onFieldChange?: (field: string) => void;
  /** Opens the Topics tab on a direction's topic. */
  onViewEvidence?: (topicName: string, topicId: string) => void;
  /** Topic names picked for the comparison. */
  compareTopics?: readonly string[];
  onToggleCompare?: (topicName: string) => void;
}

/** "Forecast" tab: statistical forecast of which topics will grow fastest. Mounted only while the tab is open. */
export function ForecastTab({ scope = "all", field = "", onFieldChange, onViewEvidence, compareTopics, onToggleCompare }: ForecastTabProps = {}) {
  const { language, t } = useI18n();
  const lang: TrendForecastLanguage = language === "vi" ? "vi" : "en";
  const isAdmin = useAuthStore((state) => state.user?.role === "admin");
  const query = useTrendForecast(lang, scope, field);
  const refresh = useRefreshTrendForecast();
  const explain = useExplainForecastTopic();
  const navigate = useNavigate();
  const createBrief = useCreateResearchBrief();
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const brief: ForecastBriefActions | undefined = query.data ? {
    pendingKey,
    labels: { direction: t("Develop this direction"), topic: t("Develop"), topicAria: (topic) => t("Develop {{topic}}", { topic }) },
    onDevelop: (topicId, directionKind) => {
      if (pendingKey !== null || !query.data) return;
      setPendingKey(briefPendingKey(topicId, directionKind));
      createBrief.mutate({ forecastRunId: query.data.runId, topicId, ...(directionKind ? { directionKind } : {}), language: lang }, {
        onSuccess: (created) => navigate(`/research-briefs/${created.id}`),
        onError: () => toast.error(t("Could not create the research brief. Try again.")),
        onSettled: () => setPendingKey(null),
      });
    },
  } : undefined;
  const trend: ForecastTrendActions | undefined = onViewEvidence && onToggleCompare ? {
    onViewEvidence,
    compareTopics: compareTopics ?? [],
    onToggleCompare,
    labels: {
      evidence: t("Trends view evidence"),
      evidenceAria: (topic) => t("Trends view evidence aria", { topic }),
      addCompare: t("Trends add to compare"),
      removeCompare: t("Trends remove from compare"),
      addCompareAria: (topic) => t("Trends compare aria", { topic }),
      removeCompareAria: (topic) => t("Trends uncompare aria", { topic }),
    },
  } : undefined;
  const onRefresh = isAdmin
    ? () =>
        refresh.mutate(undefined, {
          onSuccess: () => toast.success(t("forecast.queued")),
          onError: () => toast.error(t("forecast.refreshFailed")),
        })
    : undefined;
  return (
    <ForecastPanel
      language={language}
      t={t}
      tc={t}
      data={query.data}
      isLoading={query.isLoading}
      isError={query.isError}
      onRetry={() => void query.refetch()}
      onRefresh={onRefresh}
      refreshing={refresh.isPending}
      queued={refresh.isSuccess}
      brief={brief}
      trend={trend}
      onFieldChange={onFieldChange}
      onExplain={async (topicId) => { if (query.data) await explain.mutateAsync({ runId: query.data.runId, topicId, lang }); }}
    />
  );
}

export interface ForecastPanelProps {
  language: UiLanguageCode;
  t: TranslateForecast;
  /** Translator for the coverage/opportunity strings (global dictionary); English source strings when omitted. */
  tc?: CoverageTranslate;
  /** undefined while loading; null when no forecast run exists. */
  data?: TrendForecastResponse | null;
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  /** Present only for admins. */
  onRefresh?: () => void;
  refreshing?: boolean;
  queued?: boolean;
  /** Present when research briefs can be created from this forecast. */
  brief?: ForecastBriefActions;
  /** Present when the page can open a topic's evidence or comparison. */
  trend?: ForecastTrendActions;
  /** Present when the page can narrow the list to one field of the profile. */
  onFieldChange?: (field: string) => void;
  /** Present when a missing AI explanation can be requested; rejects when it could not be written. */
  onExplain?: (topicId: string) => Promise<void>;
}

/** Presentational part of the tab, without the request, so it can be rendered with a given response. */
export function ForecastPanel({ language, t, tc, data, isLoading, isError, onRetry, onRefresh, refreshing, queued, brief, trend, onFieldChange, onExplain }: ForecastPanelProps) {
  return (
    <div className="space-y-5" data-testid="forecast-tab" data-no-i18n>
      {onRefresh && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            {refreshing && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
            {t("forecast.refresh")}
          </Button>
          {queued && <span role="status" className="text-xs text-foreground-2">{t("forecast.queued")}</span>}
        </div>
      )}
      {isError && !data ? (
        <div role="alert" className="rounded-xl border border-border bg-destructive/10 p-4 text-sm text-verdict-declining dark:text-red-300">
          <p>{t("forecast.error")}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="mt-2 rounded-lg border border-destructive/30 px-3 py-1 text-xs font-medium hover:bg-destructive/15">
              {t("forecast.retry")}
            </button>
          )}
        </div>
      ) : isLoading && data === undefined ? (
        <div role="status" aria-busy="true" className="flex items-center gap-3 rounded-xl border border-border bg-card p-6 text-sm text-foreground-2">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
          <span>{t("forecast.loading")}</span>
        </div>
      ) : data ? (
        <ForecastContent data={data} t={t} tc={tc} language={language} brief={brief} trend={trend} onFieldChange={onFieldChange} onExplain={onExplain} />
      ) : data === null ? (
        <p role="status" className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-foreground-2">{t("forecast.empty")}</p>
      ) : null}
    </div>
  );
}

function formatDate(iso: string, language: UiLanguageCode, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(language, { year: "numeric", month: "short", day: "numeric", timeZone });
}

function ForecastContent({ data, t, tc, language, brief, trend, onFieldChange, onExplain }: { data: TrendForecastResponse; t: TranslateForecast; tc?: CoverageTranslate; language: UiLanguageCode; brief?: ForecastBriefActions; trend?: ForecastTrendActions; onFieldChange?: (field: string) => void; onExplain?: ForecastPanelProps["onExplain"] }) {
  const personal = data.listScope === "mine";
  const ranked = data.topics.filter((topic) => !topic.flagged);
  const flagged = data.topics.filter((topic) => topic.flagged);
  const [openId, setOpenId] = useState<string | null>(null);
  const [researchSubfield, setResearchSubfield] = useState("");
  const researchDirections = data.researchDirections ?? [];
  const researchSubfields = new Set(researchDirections.map((direction) => direction.subfieldName));
  const rankedIds = new Set(ranked.map((topic) => topic.topicId));
  // The API lists only the top topics; the subfield stats span every eligible topic of the run, so they give the real total.
  const eligibleTopics = (data.subfields ?? []).reduce((sum, subfield) => sum + subfield.topics, 0);
  const topicRanks = new Map(ranked.map((topic) => [topic.topicId, { rank: topic.rank, total: Math.max(eligibleTopics, ranked.length) }]));
  const focusTopic = (topicId: string) => {
    setOpenId(topicId);
    setTimeout(() => document.getElementById(`forecast-topic-${topicId}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }), 0);
  };
  const translate = tc ?? englishCoverageTranslate;
  const highlights = personal ? data.highlights ?? [] : [];
  const overview = (
    <ForecastFieldOverview
      data={data}
      t={t}
      canFocusTopic={(id) => rankedIds.has(id)}
      onFocusTopic={focusTopic}
      canExploreSubfield={(name) => researchSubfields.has(name)}
      onExploreSubfield={(name) => exploreSubfield(name)}
    />
  );
  const rankedTable = personal && ranked.length === 0 ? (
    <p role="status" className="rounded-xl border border-border bg-surface-2 p-4 text-sm text-foreground-2">{translate("Trends scope forecast empty")}</p>
  ) : (
    <RankedTable topics={ranked} t={t} tc={translate} language={language} openId={openId} onOpenChange={setOpenId} brief={brief} onExplain={onExplain} />
  );
  const exploreSubfield = (subfield: string) => {
    setResearchSubfield(subfield);
    const section = document.getElementById("forecast-research-directions");
    section?.focus({ preventScroll: true });
    section?.scrollIntoView?.({ block: "start" });
  };
  return (
    <>
      <div role="note" className="flex items-start gap-3 rounded-xl border border-border bg-apricot-soft p-4 dark:border-amber-900/40 dark:bg-amber-950/20">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-foreground-2" />
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-medium text-foreground-2">{t("forecast.noticeTitle")}</h3>
          <p className="text-xs leading-relaxed text-foreground-2/90">
            <span className="font-semibold">{t("forecast.question")}:</span>{" "}
            <span lang={language === "vi" ? "vi" : "en"}>{data.question}</span>
          </p>
          <p className="text-xs text-foreground-2/90">
            {t("forecast.decisionYear")}: {data.decisionYear} · {t("forecast.cutoff")}: {formatDate(data.dataCutoff, language, "UTC")} · {t("forecast.generatedAt")}: {formatDate(data.generatedAt, language)}
          </p>
        </div>
      </div>
      {/* The overview is about all of IT: first for the whole scope, folded away below the reader's own fields. */}
      {!personal && overview}
      {highlights.some((item) => item.topics.length > 0) && (
        <ForecastHighlights
          highlights={highlights}
          t={t}
          tc={translate}
          canFocusTopic={(id) => rankedIds.has(id)}
          onFocusTopic={focusTopic}
          onFieldChange={highlights.length > 1 ? onFieldChange : undefined}
        />
      )}
      {personal && rankedTable}
      <ForecastResearchDirections
        key={data.runId}
        directions={researchDirections}
        subfield={researchSubfield}
        onSubfieldChange={setResearchSubfield}
        contentLanguage={language === "vi" ? "vi" : "en"}
        t={t}
        tc={tc}
        brief={brief}
        trend={trend}
        topicRanks={topicRanks}
        horizonEndYear={data.decisionYear + data.horizon}
      />
      <TrackRecordCard data={data} t={t} />
      {!personal && rankedTable}
      {flagged.length > 0 && <FlaggedSection topics={flagged} t={t} />}
      {personal && (
        <details className="group space-y-3" data-testid="forecast-all-it">
          <summary className="flex cursor-pointer list-none items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-base font-medium text-foreground">{translate("Trends overview all IT title")}</span>
              <span className="block text-xs text-muted-foreground">{translate("Trends overview all IT hint")}</span>
            </span>
          </summary>
          {overview}
        </details>
      )}
    </>
  );
}

function pct(value: number): string {
  return String(Math.round(value * 100));
}

function TrackRecordCard({ data, t }: { data: TrendForecastResponse; t: TranslateForecast }) {
  const record = data.trackRecord;
  const items: Array<[string, string]> = [
    [t("forecast.trustPrecision", { k: record.k }), `${pct(record.precisionAtK)}%`],
    [t("forecast.trustRandom"), `${pct(record.baseRate)}%`],
    ["AUC", record.auc.toFixed(2)],
    [t("forecast.trustYears"), String(record.years)],
  ];
  if (record.eceRaw !== null && record.eceCalibrated !== null) {
    items.push([t("forecast.trustEce"), t("forecast.trustEceValue", { raw: record.eceRaw.toFixed(3), cal: record.eceCalibrated.toFixed(3) })]);
  }
  return (
    <section aria-labelledby="forecast-trust-heading" className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <h3 id="forecast-trust-heading" className="text-base font-medium text-foreground">{t("forecast.trustTitle")}</h3>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-5">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="font-semibold text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 font-mono text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-foreground-2">
        {t("forecast.trustPlain", { p: pct(record.precisionAtK), k: record.k, b: pct(record.baseRate) })}
      </p>
    </section>
  );
}

function RankedTable({ topics, t, tc, language, openId, onOpenChange: setOpenId, brief, onExplain }: { topics: TrendForecastTopic[]; t: TranslateForecast; tc: CoverageTranslate; language: UiLanguageCode; openId: string | null; onOpenChange: (id: string | null) => void; brief?: ForecastBriefActions; onExplain?: ForecastPanelProps["onExplain"] }) {
  const ties = probabilityTies(topics, formatForecastProbability);
  const scoreFormat = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <section className="rounded-xl border border-border bg-card shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm" aria-label={t("forecast.tableLabel")}>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="w-8 px-3 py-2" aria-hidden="true" />
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.rank")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.topic")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.probability")}</th>
              <th scope="col" className="px-3 py-2 font-medium" title={tc("Forecast model score title")}>{tc("Forecast model score column")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.outlook")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.firstHalf")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.lastYear")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.neighbours")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.attention")}</th>
              <th scope="col" className="px-3 py-2 font-medium text-muted-foreground" title={t("forecast.papersHint")}>{t("forecast.papers")}</th>
              {brief && <th className="w-24 px-3 py-2" aria-hidden="true" />}
            </tr>
          </thead>
          <tbody>
            {topics.map((topic) => {
              const open = openId === topic.topicId;
              const Chevron = open ? ChevronDown : ChevronRight;
              return (
                <Fragment key={topic.topicId}>
                  <tr id={`forecast-topic-${topic.topicId}`} className="cursor-pointer border-b border-border/60 hover:bg-surface-2" onClick={() => setOpenId(open ? null : topic.topicId)}>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={topic.topicName}
                        onClick={(event) => { event.stopPropagation(); setOpenId(open ? null : topic.topicId); }}
                        className="text-muted-foreground"
                      >
                        <Chevron className="h-4 w-4" />
                      </button>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{topic.rank}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-foreground">{topic.topicName}</div>
                      {topic.subfieldName && <div className="text-xs text-muted-foreground">{topic.subfieldName}</div>}
                    </td>
                    <td className="px-3 py-2 font-mono">
                      {formatForecastProbability(topic.probability)}
                      {tiedWithOthers(ties, formatForecastProbability(topic.probability)) > 0 && (
                        <div
                          data-testid="forecast-tie-marker"
                          className="font-sans text-xs font-normal text-muted-foreground"
                          title={tc("Forecast tie title", { count: tiedWithOthers(ties, formatForecastProbability(topic.probability)) })}
                        >
                          {tc("Forecast tie same as others", { count: tiedWithOthers(ties, formatForecastProbability(topic.probability)) })}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs" data-testid="forecast-model-score">{scoreFormat.format(topic.rawProbability)}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex rounded-pill px-2.5 py-0.5 text-xs font-medium ${OUTLOOK_STYLE[topic.outlook]}`}>{t(OUTLOOK_LABELS[topic.outlook])}</span>
                    </td>
                    <td className="px-3 py-2 font-mono">{formatSignedPct(topic.signals.firstHalfShareChangePct)}</td>
                    <td className="px-3 py-2 font-mono">{formatSignedPct(topic.signals.lastYearShareChangePct)}</td>
                    <td className="px-3 py-2 font-mono">{formatSignedPct(topic.signals.neighborShareChangePct)}</td>
                    <td className="px-3 py-2 font-mono">{formatSignedPct(topic.signals.secondaryAttentionChangePct)}</td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{formatNumber(topic.signals.papersLastYear)}</td>
                    {brief && (
                      <td className="px-3 py-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={brief.labels.topicAria(topic.topicName)}
                          disabled={brief.pendingKey !== null}
                          onClick={(event) => { event.stopPropagation(); brief.onDevelop(topic.topicId); }}
                        >
                          {brief.pendingKey === briefPendingKey(topic.topicId) && <Loader2 className="animate-spin" aria-hidden="true" />}
                          {brief.labels.topic}
                        </Button>
                      </td>
                    )}
                  </tr>
                  {open && (
                    <tr className="border-b border-border/60 bg-surface-2/50">
                      <td colSpan={brief ? 12 : 11} className="px-5 py-4">
                        <TopicDetail topic={topic} t={t} onExplain={onExplain} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {ties.largest && ties.largest.count >= TIE_NOTE_MIN_GROUP && (
        <p data-testid="forecast-tie-note" className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {tc("Forecast tie note", { count: ties.largest.count, percent: ties.largest.label })}
        </p>
      )}
      <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{t("forecast.shareNote")}</p>
    </section>
  );
}

function TopicDetail({ topic, t, onExplain }: { topic: TrendForecastTopic; t: TranslateForecast; onExplain?: ForecastPanelProps["onExplain"] }) {
  const { explanation } = topic;
  return (
    <div className="space-y-4 text-sm" data-testid="forecast-detail">
      <div>
        <h4 className="text-xs font-semibold text-muted-foreground">{t("forecast.strongest")}</h4>
        <ul className="mt-1.5 flex flex-wrap gap-2">
          {topic.signals.strongest.map(({ signal, pushes }) => (
            <li key={signal} className="inline-flex items-center gap-1.5 rounded-pill border border-border bg-card px-2.5 py-1 text-xs">
              {pushes === "up" ? <ArrowUp className="h-3.5 w-3.5 text-verdict-rising" aria-label={t("forecast.pushUp")} /> : <ArrowDown className="h-3.5 w-3.5 text-verdict-declining" aria-label={t("forecast.pushDown")} />}
              {signalLabel(signal, topic, t)}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h4 className="text-xs font-semibold text-muted-foreground">{t("forecast.explanation")}</h4>
        {explanation ? (
          <div className="mt-1.5 space-y-3">
            <p className="leading-relaxed text-foreground" lang={explanation.language}>{explanation.summary}</p>
            <TextList title={t("forecast.reasons")} language={explanation.language} items={explanation.reasons.map((reason) => reason.text)} />
            <TextList title={t("forecast.drivers")} language={explanation.language} items={explanation.possibleDrivers.map((driver) => driver.text)} />
            <TextList title={t("forecast.suggestions")} language={explanation.language} items={explanation.suggestions} />
            <TextList title={t("forecast.cautions")} language={explanation.language} items={explanation.cautions} />
          </div>
        ) : (
          <>
            <p className="mt-1.5 text-muted-foreground">{t("forecast.noExplanation")}</p>
            {onExplain && <ExplainForecastTopic topicName={topic.topicName} t={t} onExplain={() => onExplain(topic.topicId)} />}
          </>
        )}
      </div>
    </div>
  );
}

function signalLabel(key: TrendForecastSignalKey, topic: TrendForecastTopic, t: TranslateForecast): string {
  if (key === "papersLastYear") return `${t("forecast.papers")}: ${formatNumber(topic.signals.papersLastYear)}`;
  const label = t(`forecast.signal.${key}`);
  if (key === "acceleration") return `${label}: ${t(`forecast.${topic.signals.acceleration}`)}`;
  return `${label}: ${formatSignedPct(topic.signals[key])}`;
}

function FlaggedSection({ topics, t }: { topics: TrendForecastTopic[]; t: TranslateForecast }) {
  return (
    <section aria-labelledby="forecast-flagged-heading" className="rounded-xl border border-border bg-card p-5 shadow-sm" data-testid="forecast-flagged">
      <h3 id="forecast-flagged-heading" className="text-base font-medium text-foreground">{t("forecast.flaggedTitle")}</h3>
      <p className="mt-1 text-xs text-foreground-2">{t("forecast.flaggedBody")}</p>
      <ul className="mt-3 space-y-1.5 text-sm">
        {topics.map((topic) => (
          <li key={topic.topicId} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/50 pb-1.5">
            <span>
              <span className="font-medium text-foreground">{topic.topicName}</span>
              {topic.subfieldName && <span className="ml-2 text-xs text-muted-foreground">{topic.subfieldName}</span>}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {t("forecast.firstHalf")} {formatSignedPct(topic.signals.firstHalfShareChangePct)} · {t("forecast.papers")} {formatNumber(topic.signals.papersLastYear)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
