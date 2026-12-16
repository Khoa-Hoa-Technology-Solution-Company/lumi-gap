import { useState } from "react";
import type { TrendForecastResponse, TrendForecastSubfieldStat } from "@trend/shared-types";
import type { TranslateForecast } from "@/i18n/locales/trend-forecast/en";
import { TextList } from "./forecast-text-list";

const LIFT_BAR_CAP = 4;

export interface ForecastFieldOverviewProps {
  /** Shown under the title, e.g. that the overview is wider than the list below it. */
  scopeNote?: string;
  data: TrendForecastResponse;
  t: TranslateForecast;
  /** True when the topic has a row in the ranked table that a chip can open. */
  canFocusTopic?: (topicId: string) => boolean;
  onFocusTopic?: (topicId: string) => void;
  canExploreSubfield?: (subfield: string) => boolean;
  onExploreSubfield?: (subfield: string) => void;
}

/** Field-level overview: AI synthesis (when present) and the per-subfield table. */
export function ForecastFieldOverview({ data, t, scopeNote, canFocusTopic, onFocusTopic, canExploreSubfield, onExploreSubfield }: ForecastFieldOverviewProps) {
  // Runs stored before the field overview existed (or an older API) have neither field.
  const summary = data.fieldSummary ?? null;
  const names = new Map(data.topics.map((topic) => [topic.topicId, topic.topicName]));
  return (
    <section aria-labelledby="forecast-overview-heading" className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm" data-testid="forecast-overview">
      <h3 id="forecast-overview-heading" className="text-base font-medium text-foreground">{t("forecast.overviewTitle")}</h3>
      {scopeNote && <p className="text-xs text-muted-foreground">{scopeNote}</p>}
      {summary ? (
        <div className="space-y-4">
          <p className="text-lg font-semibold leading-snug text-foreground" lang={summary.language}>{summary.headline}</p>
          <p className="text-sm leading-relaxed text-foreground-2" lang={summary.language}>{summary.summary}</p>
          {summary.themes.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">{t("forecast.overviewThemes")}</h4>
              <div className="mt-1.5 grid gap-3 md:grid-cols-2">
                {summary.themes.map((theme, index) => (
                  <div key={index} className="rounded-lg border border-border bg-surface-2/50 p-3" data-testid="forecast-theme">
                    <h5 className="text-sm font-medium text-foreground" lang={summary.language}>{theme.title}</h5>
                    <p className="mt-1 text-xs leading-relaxed text-foreground-2" lang={summary.language}>{theme.text}</p>
                    {theme.topicIds.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {theme.topicIds.map((id) => {
                          const label = names.get(id) ?? id;
                          const cls = "rounded-pill border border-border bg-card px-2 py-0.5 text-xs text-foreground-2";
                          return canFocusTopic?.(id) && onFocusTopic ? (
                            <button key={id} type="button" onClick={() => onFocusTopic(id)} className={`${cls} hover:bg-surface-3`}>{label}</button>
                          ) : (
                            <span key={id} className={cls}>{label}</span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {summary.subfieldOutlook.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">{t("forecast.overviewSubfieldOutlook")}</h4>
              <ul className="mt-1 space-y-1 text-sm text-foreground-2">
                {summary.subfieldOutlook.map((item, index) => (
                  <li key={index}>
                    <span className="font-semibold text-foreground">{item.subfieldName}</span>{" "}
                    <span lang={summary.language}>{item.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <TextList title={t("forecast.suggestions")} language={summary.language} items={summary.suggestions} />
          {summary.cautions.length > 0 && (
            <div className="text-muted-foreground">
              <TextList title={t("forecast.cautions")} language={summary.language} items={summary.cautions} />
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("forecast.overviewNone")}</p>
      )}
      <SubfieldTable subfields={data.subfields ?? []} t={t} canExploreSubfield={canExploreSubfield} onExploreSubfield={onExploreSubfield} />
    </section>
  );
}

function SubfieldTable({ subfields, t, canExploreSubfield, onExploreSubfield }: {
  subfields: TrendForecastSubfieldStat[];
  t: TranslateForecast;
} & Pick<ForecastFieldOverviewProps, "canExploreSubfield" | "onExploreSubfield">) {
  const [showSmall, setShowSmall] = useState(false);
  if (subfields.length === 0) return null;
  const regular = subfields.filter((item) => !item.small);
  const small = subfields.filter((item) => item.small);
  const rows = showSmall ? [...regular, ...small] : regular;
  return (
    <div className="space-y-2" data-testid="forecast-subfields">
      <h4 className="text-xs font-semibold text-muted-foreground">{t("forecast.subfieldTitle")}</h4>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm" aria-label={t("forecast.subfieldTitle")}>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.subfieldName")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.subfieldTopics")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.outlookLikely")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.subfieldExpected")}</th>
              <th scope="col" className="px-3 py-2 font-medium">{t("forecast.subfieldLift")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => {
              const highlight = item.lift > 1 && !item.small;
              const width = Math.min(100, (Math.max(0, item.lift) / LIFT_BAR_CAP) * 100);
              return (
                <tr key={item.subfieldName} className="border-b border-border/60">
                  <td className="px-3 py-2">
                    {onExploreSubfield && canExploreSubfield?.(item.subfieldName) ? (
                      <button
                        type="button"
                        aria-controls="forecast-research-directions"
                        aria-label={t("forecast.researchExploreSubfield", { field: item.subfieldName })}
                        onClick={() => onExploreSubfield(item.subfieldName)}
                        className="text-left font-medium text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {item.subfieldName}
                      </button>
                    ) : <span className="font-medium text-foreground">{item.subfieldName}</span>}
                    {item.small && <span className="ml-2 rounded-pill bg-surface-3 px-2 py-0.5 text-xs text-muted-foreground">{t("forecast.subfieldSmallTag")}</span>}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{item.topics}</td>
                  <td className="px-3 py-2 font-mono text-xs">{item.likely}</td>
                  <td className="px-3 py-2 font-mono text-xs">{item.expectedFastGrowers.toFixed(1)}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
                        <div className={`h-full rounded-full ${highlight ? "bg-verdict-rising" : "bg-muted-foreground/40"}`} style={{ width: `${width}%` }} />
                      </div>
                      <span className={`font-mono text-xs ${highlight ? "font-semibold text-verdict-rising" : "text-muted-foreground"}`}>×{item.lift.toFixed(2)}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t("forecast.subfieldLiftHint")}</p>
      {small.length > 0 && (
        <button type="button" onClick={() => setShowSmall((value) => !value)} aria-expanded={showSmall} className="text-xs font-medium text-primary hover:underline">
          {t(showSmall ? "forecast.subfieldSmallHide" : "forecast.subfieldSmallToggle", { n: small.length })}
        </button>
      )}
    </div>
  );
}
