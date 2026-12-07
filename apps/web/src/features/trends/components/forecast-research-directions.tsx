import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Check, FileSearch, GitCompare, Loader2, Sparkles } from "lucide-react";
import type { TrendForecastLanguage, TrendForecastResearchDirection, TrendForecastResearchKind } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import type { TranslateForecast } from "@/i18n/locales/trend-forecast/en";
import { cn } from "@/utils/cn";
import { getForecastResearchTargets } from "../trend-navigation";
import {
  OPPORTUNITY_KEYS, OPPORTUNITY_ORDER, OPPORTUNITY_STYLE, coverageSummary, englishCoverageTranslate, explainOpportunity, formatCoveragePercent,
  matchesMyArea, opportunityOf, sortDirections, type CoverageTranslate, type DirectionSort,
} from "../coverage-format";
import type { OpportunityLabel, TrendForecastOutlook } from "@trend/shared-types";

export type { CoverageTranslate };

const KIND_LABELS = {
  "field-validation": "forecast.directionFieldValidation",
  reproducibility: "forecast.directionReproducibility",
  transfer: "forecast.directionTransfer",
} as const;
const OUTLOOK_KEYS = { likely: "forecast.outlookLikely", possible: "forecast.outlookPossible", unlikely: "forecast.outlookUnlikely" } as const satisfies Record<TrendForecastOutlook, string>;
const SORT_OPTIONS: Array<[DirectionSort, string]> = [
  ["look-first", "Coverage sort look first"],
  ["probability", "Coverage sort probability"],
  ["coverage", "Coverage sort coverage ascending"],
];
const SELECT_CLASS = "h-10 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

/** Turns a forecast direction or topic into a research brief; omitted where creating briefs is not possible. */
export interface ForecastBriefActions {
  /** `topicId:kind` of the request in flight. */
  pendingKey: string | null;
  onDevelop: (topicId: string, directionKind?: TrendForecastResearchKind) => void;
  labels: { direction: string; topic: string; topicAria: (topicName: string) => string };
}

/** Moves a direction's topic on to the Topics tab (evidence) or into the Compare tab; omitted where the page cannot navigate. */
export interface ForecastTrendActions {
  onViewEvidence: (topicName: string, topicId: string) => void;
  /** Topic names already picked for the comparison. */
  compareTopics: readonly string[];
  onToggleCompare: (topicName: string) => void;
  labels: {
    evidence: string;
    evidenceAria: (topicName: string) => string;
    addCompare: string;
    removeCompare: string;
    addCompareAria: (topicName: string) => string;
    removeCompareAria: (topicName: string) => string;
  };
}

export const briefPendingKey = (topicId: string, kind?: TrendForecastResearchKind) => `${topicId}:${kind ?? "topic"}`;

interface ForecastResearchDirectionsProps {
  directions: TrendForecastResearchDirection[];
  subfield: string;
  onSubfieldChange: (subfield: string) => void;
  contentLanguage: TrendForecastLanguage;
  t: TranslateForecast;
  /** Translator for the coverage strings; English source strings when omitted. */
  tc?: CoverageTranslate;
  brief?: ForecastBriefActions;
  trend?: ForecastTrendActions;
  /** Rank of each ranked forecast topic by topicId, with the number of ranked topics. */
  topicRanks?: ReadonlyMap<string, { rank: number; total: number }>;
  /** decisionYear + horizon, used by the "Why?" explanation. */
  horizonEndYear?: number;
}

export function ForecastResearchDirections({ directions, subfield, onSubfieldChange, contentLanguage, t, tc = englishCoverageTranslate, brief, trend, topicRanks, horizonEndYear }: ForecastResearchDirectionsProps) {
  const [topicId, setTopicId] = useState<string>();
  const [view, setView] = useState<"explore" | "my-area">("explore");
  const [sort, setSort] = useState<DirectionSort>("look-first");
  const [opportunityFilter, setOpportunityFilter] = useState<OpportunityLabel | "all">("all");
  const [areaSubfield, setAreaSubfield] = useState("");
  const [keyword, setKeyword] = useState("");
  const subfields = [...new Set(directions.map((direction) => direction.subfieldName))];
  const activeSubfield = subfields.includes(subfield) ? subfield : "";
  const bySubfield = activeSubfield ? directions.filter((direction) => direction.subfieldName === activeSubfield) : directions;
  const inArea = view === "my-area" ? bySubfield.filter((direction) => matchesMyArea(direction, areaSubfield, keyword)) : bySubfield;
  const filtered = opportunityFilter === "all" ? inArea : inArea.filter((direction) => opportunityOf(direction) === opportunityFilter);
  const visible = sortDirections(filtered, sort);
  const active = visible.find((direction) => direction.topicId === topicId) ?? visible[0];

  return (
    <section
      id="forecast-research-directions"
      tabIndex={-1}
      aria-labelledby="forecast-research-heading"
      className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
    >
      <header className="flex flex-col gap-4 border-b border-border px-4 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-5">
        <div className="max-w-prose">
          <h3 id="forecast-research-heading" className="font-display text-lg font-semibold text-foreground">{t("forecast.researchTitle")}</h3>
          <p className="mt-1 text-sm leading-relaxed text-foreground-2">{t("forecast.researchIntro")}</p>
        </div>
        {directions.length > 0 && (
          <label className="flex w-full flex-col gap-1 text-xs font-medium text-foreground-2 sm:max-w-64">
            {t("forecast.subfieldName")}
            <select
              value={activeSubfield}
              onChange={(event) => onSubfieldChange(event.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{t("forecast.researchAllSubfields")}</option>
              {subfields.map((field) => <option key={field} value={field}>{field}</option>)}
            </select>
          </label>
        )}
      </header>
      {directions.length > 0 && (
        <CoverageControls
          tc={tc} view={view} onView={setView} sort={sort} onSort={setSort} filter={opportunityFilter} onFilter={setOpportunityFilter}
          subfields={subfields} areaSubfield={areaSubfield} onAreaSubfield={setAreaSubfield} keyword={keyword} onKeyword={setKeyword}
        />
      )}
      {active ? (
        <div className="grid min-w-0 lg:grid-cols-[minmax(13rem,1fr)_minmax(0,2fr)]">
          <label className="flex min-w-0 flex-col gap-1 border-b border-border bg-surface-2 px-4 py-3 text-xs font-medium text-foreground-2 sm:px-5 lg:hidden">
            {t("forecast.topic")}
            <select value={active.topicId} onChange={(event) => setTopicId(event.target.value)} className={SELECT_CLASS}>
              {visible.map((direction) => <option key={direction.topicId} value={direction.topicId}>{direction.topicName}</option>)}
            </select>
          </label>
          <ul className="hidden max-h-[25rem] divide-y divide-border overflow-y-auto border-r border-border bg-surface-2 lg:block">
            {visible.map((direction) => (
              <li key={direction.topicId}>
                <button
                  type="button"
                  aria-pressed={active.topicId === direction.topicId}
                  onClick={() => setTopicId(direction.topicId)}
                  className={cn(
                    "flex w-full flex-col items-start gap-1 border-l-2 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    active.topicId === direction.topicId ? "border-primary bg-primary-soft" : "border-transparent hover:bg-surface-3",
                  )}
                >
                  <span className="break-words text-sm font-medium text-foreground">{direction.topicName}</span>
                  <span className="text-xs text-foreground-2">{t(KIND_LABELS[direction.kind])}</span>
                  <OpportunityBadge opportunity={opportunityOf(direction)} tc={tc} />
                </button>
              </li>
            ))}
          </ul>
          <DirectionDetail direction={active} contentLanguage={contentLanguage} t={t} tc={tc} brief={brief} trend={trend} rank={topicRanks?.get(active.topicId)} horizonEndYear={horizonEndYear} />
        </div>
      ) : (
        <p className="px-5 py-4 text-sm text-muted-foreground">{directions.length > 0 && inArea.length === 0 && view === "my-area" ? tc("Coverage no match") : t("forecast.researchEmpty")}</p>
      )}
    </section>
  );
}

function OpportunityBadge({ opportunity, tc }: { opportunity: OpportunityLabel; tc: CoverageTranslate }) {
  return (
    <span data-opportunity={opportunity} className={cn("inline-flex rounded-pill px-2 py-0.5 text-xs font-medium", OPPORTUNITY_STYLE[opportunity])}>
      {tc(OPPORTUNITY_KEYS[opportunity])}
    </span>
  );
}

interface CoverageControlsProps {
  tc: CoverageTranslate;
  view: "explore" | "my-area";
  onView: (view: "explore" | "my-area") => void;
  sort: DirectionSort;
  onSort: (sort: DirectionSort) => void;
  filter: OpportunityLabel | "all";
  onFilter: (filter: OpportunityLabel | "all") => void;
  subfields: string[];
  areaSubfield: string;
  onAreaSubfield: (value: string) => void;
  keyword: string;
  onKeyword: (value: string) => void;
}

function CoverageControls({ tc, view, onView, sort, onSort, filter, onFilter, subfields, areaSubfield, onAreaSubfield, keyword, onKeyword }: CoverageControlsProps) {
  const views = [["explore", "Coverage view explore"], ["my-area", "Coverage view my area"]] as const;
  const chip = (active: boolean) => cn("rounded-pill border px-3 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", active ? "border-primary bg-primary-soft text-primary" : "border-border text-foreground-2 hover:bg-surface-3");
  return (
    <div className="space-y-3 border-b border-border bg-surface-2 px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label={tc("Coverage view mode")} className="flex gap-1.5">
          {views.map(([value, key]) => (
            <button key={value} type="button" aria-pressed={view === value} onClick={() => onView(value)} className={chip(view === value)}>{tc(key)}</button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-foreground-2">
          {tc("Coverage sort label")}
          <select value={sort} onChange={(event) => onSort(event.target.value as DirectionSort)} className={SELECT_CLASS} aria-label={tc("Coverage sort label")}>
            {SORT_OPTIONS.map(([value, key]) => <option key={value} value={value}>{tc(key)}</option>)}
          </select>
        </label>
      </div>
      <div role="group" aria-label={tc("Coverage filter label")} className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={filter === "all"} onClick={() => onFilter("all")} className={chip(filter === "all")}>{tc("Coverage filter all")}</button>
        {OPPORTUNITY_ORDER.map((value) => (
          <button key={value} type="button" aria-pressed={filter === value} data-filter={value} onClick={() => onFilter(value)} className={chip(filter === value)}>{tc(OPPORTUNITY_KEYS[value])}</button>
        ))}
      </div>
      {view === "my-area" && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{tc("Coverage my area hint")}</p>
          <div className="flex flex-wrap gap-3">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-foreground-2">
              {tc("Coverage my area subfield")}
              <select value={areaSubfield} onChange={(event) => onAreaSubfield(event.target.value)} className={SELECT_CLASS} aria-label={tc("Coverage my area subfield")}>
                <option value="">{tc("Coverage my area all subfields")}</option>
                {subfields.map((field) => <option key={field} value={field}>{field}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium text-foreground-2">
              {tc("Coverage my area keyword")}
              <input type="search" value={keyword} onChange={(event) => onKeyword(event.target.value)} aria-label={tc("Coverage my area keyword")} className={SELECT_CLASS} />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

function CoverageAxes({ direction, language, t, tc, rank }: { direction: TrendForecastResearchDirection; language: TrendForecastLanguage; t: TranslateForecast; tc: CoverageTranslate; rank?: { rank: number; total: number } }) {
  const { coverage, lensMedianCoverage, probability, outlook } = direction;
  const note = coverage
    ? tc("Coverage estimate note with terms", { terms: coverage.searchTerms.join(", ") })
    : tc("Coverage estimate note");
  return (
    <div className="mt-3 grid gap-3 rounded-lg border border-border bg-surface-2 p-3 text-xs sm:grid-cols-2" data-testid="direction-axes">
      <div>
        <h5 className="font-semibold text-foreground-2">{tc("Coverage momentum label")}</h5>
        <p className="mt-1 text-foreground" data-axis="momentum">
          {probability === undefined ? "—" : formatCoveragePercent(probability >= 0.99 ? 0.99 : Math.max(0.01, probability), language)}
          {outlook && ` · ${t(OUTLOOK_KEYS[outlook])}`}
          {rank && ` · ${tc("Forecast momentum rank", { rank: rank.rank, total: rank.total })}`}
        </p>
      </div>
      <div>
        <h5 className="font-semibold text-foreground-2">{tc("Coverage axis label")}</h5>
        <p className="mt-1 text-foreground" data-axis="coverage" title={note}>{coverage ? coverageSummary(coverage, language, tc) : tc("Coverage figure missing")}</p>
        {coverage && coverage.coverage !== null && (lensMedianCoverage === null || lensMedianCoverage === undefined) && (
          <p className="text-muted-foreground">{tc("Coverage lens median too few")}</p>
        )}
        {coverage && lensMedianCoverage !== null && lensMedianCoverage !== undefined && (
          <p className="text-muted-foreground">{tc("Coverage lens median", { percent: formatCoveragePercent(lensMedianCoverage, language) })}</p>
        )}
      </div>
      <p className="text-muted-foreground sm:col-span-2" role="note">{note}</p>
    </div>
  );
}

function DirectionDetail({ direction, contentLanguage, t, tc, brief, trend, rank, horizonEndYear }: {
  direction: TrendForecastResearchDirection;
  contentLanguage: TrendForecastLanguage;
  t: TranslateForecast;
  tc: CoverageTranslate;
  brief?: ForecastBriefActions;
  trend?: ForecastTrendActions;
  rank?: { rank: number; total: number };
  horizonEndYear?: number;
}) {
  const pending = brief?.pendingKey === briefPendingKey(direction.topicId, direction.kind);
  const targets = getForecastResearchTargets(direction);
  const comparing = trend?.compareTopics.includes(direction.topicName) ?? false;
  return (
    <article className="min-w-0 px-4 py-4 sm:px-5" aria-labelledby="forecast-direction-question">
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
        <span>{direction.subfieldName}</span>
        <span className="lg:hidden">{t(KIND_LABELS[direction.kind])}</span>
      </p>
      <h4 id="forecast-direction-question" className="mt-1 max-w-prose font-display text-base font-semibold leading-snug text-foreground" lang={contentLanguage}>
        {direction.researchQuestion}
      </h4>
      <OpportunityBadgeRow direction={direction} language={contentLanguage} t={t} tc={tc} rank={rank} horizonEndYear={horizonEndYear} />
      <CoverageAxes direction={direction} language={contentLanguage} t={t} tc={tc} rank={rank} />
      <div className="mt-3 border-y border-border py-2">
        <h5 className="text-xs font-semibold text-foreground-2">{t("forecast.researchSignals")}</h5>
        <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs">
          {direction.signals.map(({ signal, changePct }) => (
            <div key={signal} className="flex items-baseline gap-1.5">
              <dt className="text-muted-foreground">{t(`forecast.signal.${signal}`)}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{changePct > 0 ? "+" : ""}{changePct}%</dd>
            </div>
          ))}
        </dl>
      </div>
      <dl className="mt-3 max-w-prose space-y-2 text-sm leading-relaxed">
        <div>
          <dt className="font-medium text-foreground">{t("forecast.researchScope")}</dt>
          <dd className="text-foreground-2" lang={contentLanguage}>{direction.scope}</dd>
        </div>
        <div>
          <dt className="font-medium text-foreground">{t("forecast.researchEvidence")}</dt>
          <dd className="text-foreground-2" lang={contentLanguage}>{direction.evidenceToSeek}</dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        {brief && (
          <Button type="button" size="sm" disabled={brief.pendingKey !== null} onClick={() => brief.onDevelop(direction.topicId, direction.kind)}>
            {pending ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="mr-1.5 size-4" aria-hidden="true" />}{brief.labels.direction}
          </Button>
        )}
        <Button asChild size="sm" variant={brief ? "outline" : "default"}><Link to={targets.gaps}><FileSearch className="mr-1.5 size-4" aria-hidden="true" />{t("forecast.researchReviewEvidence")}</Link></Button>
        <Button asChild size="sm" variant="outline"><Link to={targets.search}>{t("forecast.researchSearchPapers")}</Link></Button>
        {trend && (
          <>
            <Button type="button" size="sm" variant="outline" aria-label={trend.labels.evidenceAria(direction.topicName)} onClick={() => trend.onViewEvidence(direction.topicName, direction.topicId)}>
              <BarChart3 className="mr-1.5 size-4" aria-hidden="true" />{trend.labels.evidence}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={comparing ? "secondary" : "outline"}
              aria-pressed={comparing}
              aria-label={comparing ? trend.labels.removeCompareAria(direction.topicName) : trend.labels.addCompareAria(direction.topicName)}
              onClick={() => trend.onToggleCompare(direction.topicName)}
            >
              {comparing ? <Check className="mr-1.5 size-4" aria-hidden="true" /> : <GitCompare className="mr-1.5 size-4" aria-hidden="true" />}
              {comparing ? trend.labels.removeCompare : trend.labels.addCompare}
            </Button>
          </>
        )}
        {/* The topic page is a different place from the Topics tab: it holds this topic's full trend history. */}
        <Button asChild size="sm" variant="ghost"><Link to={targets.trend}>{t("forecast.researchTopicTrend")}</Link></Button>
      </div>
    </article>
  );
}

function OpportunityBadgeRow({ direction, language, t, tc, rank, horizonEndYear }: {
  direction: TrendForecastResearchDirection;
  language: TrendForecastLanguage;
  t: TranslateForecast;
  tc: CoverageTranslate;
  rank?: { rank: number; total: number };
  horizonEndYear?: number;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const lines = open
    ? explainOpportunity(direction, { rank: rank?.rank, total: rank?.total, horizonEndYear, outlookWord: direction.outlook ? t(OUTLOOK_KEYS[direction.outlook]) : undefined }, language, tc)
    : [];
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <OpportunityBadge opportunity={opportunityOf(direction)} tc={tc} />
        <button
          type="button"
          data-no-i18n
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className="rounded-pill border border-border px-2.5 py-0.5 text-xs font-medium text-foreground-2 hover:bg-surface-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {tc("Opportunity why button")}
        </button>
      </div>
      {open && (
        <div id={panelId} data-testid="opportunity-why" className="mt-2 max-w-prose space-y-1.5 rounded-lg border border-border bg-surface-2 p-3 text-xs leading-relaxed text-foreground-2">
          {lines.map((line) => <p key={line}>{line}</p>)}
        </div>
      )}
    </div>
  );
}
