import { ArrowRight } from "lucide-react";
import type { TrendForecastHighlight } from "@trend/shared-types";
import type { TranslateForecast } from "@/i18n/locales/trend-forecast/en";
import type { CoverageTranslate } from "../coverage-format";
import { OUTLOOK_LABELS, OUTLOOK_STYLE, formatForecastProbability, formatSignedPct } from "../forecast-format";

export interface ForecastHighlightsProps {
  highlights: TrendForecastHighlight[];
  t: TranslateForecast;
  tc: CoverageTranslate;
  /** True when the topic has a row in the ranked table. */
  canFocusTopic: (topicId: string) => boolean;
  onFocusTopic: (topicId: string) => void;
  /** Shows one field only; left out when one is already chosen or the profile has just one. */
  onFieldChange?: (field: string) => void;
}

/** The strongest forecasts of each field of the reader's profile, side by side so that no field hides the others. */
export function ForecastHighlights({ highlights, t, tc, canFocusTopic, onFocusTopic, onFieldChange }: ForecastHighlightsProps) {
  return (
    <section aria-labelledby="forecast-highlights-heading" className="space-y-3" data-testid="forecast-highlights">
      <div>
        <h3 id="forecast-highlights-heading" className="text-lg font-semibold text-foreground">{tc("Trends highlights title")}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{tc("Trends highlights note")}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {highlights.map(({ field, topics }) => (
          <article key={field} className="flex flex-col rounded-xl border border-border bg-card p-4 shadow-sm" data-testid="forecast-highlight">
            <h4 className="text-sm font-semibold text-foreground">{field}</h4>
            {topics.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">{tc("Trends highlights none")}</p>
            ) : (
              <ol className="mt-2 flex-1 divide-y divide-border/60">
                {topics.map((topic) => (
                  <li key={topic.topicId} className="space-y-1 py-2.5">
                    {canFocusTopic(topic.topicId) ? (
                      <button type="button" onClick={() => onFocusTopic(topic.topicId)} className="text-left text-sm font-medium text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{topic.topicName}</button>
                    ) : <span className="text-sm font-medium text-foreground">{topic.topicName}</span>}
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className={`inline-flex rounded-pill px-2 py-0.5 font-medium ${OUTLOOK_STYLE[topic.outlook]}`}>{t(OUTLOOK_LABELS[topic.outlook])} · {formatForecastProbability(topic.probability)}</span>
                      <span>{t("forecast.firstHalf")} <span className="font-mono">{formatSignedPct(topic.signals.firstHalfShareChangePct)}</span></span>
                    </p>
                  </li>
                ))}
              </ol>
            )}
            {onFieldChange && topics.length > 0 && (
              <button type="button" onClick={() => onFieldChange(field)} aria-label={tc("Trends highlights only field aria", { field })} className="mt-2 inline-flex items-center gap-1 self-start text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                {tc("Trends highlights only field")}<ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
