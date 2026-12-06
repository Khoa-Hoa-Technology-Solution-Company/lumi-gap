import { useState } from "react";
import { Link } from "react-router-dom";
import { FileSearch } from "lucide-react";
import type { TrendForecastLanguage, TrendForecastResearchDirection } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import type { TranslateForecast } from "@/i18n/locales/trend-forecast/en";
import { cn } from "@/utils/cn";
import { getForecastResearchTargets } from "../trend-navigation";

const KIND_LABELS = {
  "field-validation": "forecast.directionFieldValidation",
  reproducibility: "forecast.directionReproducibility",
  transfer: "forecast.directionTransfer",
} as const;
const SELECT_CLASS = "h-10 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

interface ForecastResearchDirectionsProps {
  directions: TrendForecastResearchDirection[];
  subfield: string;
  onSubfieldChange: (subfield: string) => void;
  contentLanguage: TrendForecastLanguage;
  t: TranslateForecast;
}

export function ForecastResearchDirections({ directions, subfield, onSubfieldChange, contentLanguage, t }: ForecastResearchDirectionsProps) {
  const [topicId, setTopicId] = useState<string>();
  const subfields = [...new Set(directions.map((direction) => direction.subfieldName))];
  const activeSubfield = subfields.includes(subfield) ? subfield : "";
  const visible = activeSubfield ? directions.filter((direction) => direction.subfieldName === activeSubfield) : directions;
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
                </button>
              </li>
            ))}
          </ul>
          <DirectionDetail direction={active} contentLanguage={contentLanguage} t={t} />
        </div>
      ) : (
        <p className="px-5 py-4 text-sm text-muted-foreground">{t("forecast.researchEmpty")}</p>
      )}
    </section>
  );
}

function DirectionDetail({ direction, contentLanguage, t }: {
  direction: TrendForecastResearchDirection;
  contentLanguage: TrendForecastLanguage;
  t: TranslateForecast;
}) {
  const targets = getForecastResearchTargets(direction);
  return (
    <article className="min-w-0 px-4 py-4 sm:px-5" aria-labelledby="forecast-direction-question">
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
        <span>{direction.subfieldName}</span>
        <span className="lg:hidden">{t(KIND_LABELS[direction.kind])}</span>
      </p>
      <h4 id="forecast-direction-question" className="mt-1 max-w-prose font-display text-base font-semibold leading-snug text-foreground" lang={contentLanguage}>
        {direction.researchQuestion}
      </h4>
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
        <Button asChild size="sm"><Link to={targets.gaps}><FileSearch className="mr-1.5 size-4" aria-hidden="true" />{t("forecast.researchReviewEvidence")}</Link></Button>
        <Button asChild size="sm" variant="outline"><Link to={targets.search}>{t("forecast.researchSearchPapers")}</Link></Button>
        <Button asChild size="sm" variant="ghost"><Link to={targets.trend}>{t("forecast.researchTopicTrend")}</Link></Button>
      </div>
    </article>
  );
}
