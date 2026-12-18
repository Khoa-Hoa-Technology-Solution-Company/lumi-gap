import { useMemo, useState } from "react";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useI18n } from "@/i18n";
import { buildWaveMatrix, type TrendTopicRow, type WaveMode } from "../trend-workspace";

/** Alpha of the brand colour for the five heatmap steps. */
const LEVEL_ALPHA = [0.06, 0.2, 0.4, 0.65, 0.92] as const;

const MAX_WAVE_ROWS = 16;

/** Years x topics heatmap: each row against its own peak year (or against the largest share), ordered by when the topic peaked. */
export function TrendWaves({ rows }: { rows: readonly TrendTopicRow[] }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<WaveMode>("peak");
  const matrix = useMemo(() => buildWaveMatrix(rows.slice(0, MAX_WAVE_ROWS), mode), [rows, mode]);
  const columns = `minmax(7.5rem,11rem) repeat(${matrix.years.length}, minmax(14px, 1fr))`;

  return (
    <Panel aria-labelledby="trend-waves-title">
      <PanelHeader
        title={<span id="trend-waves-title">{t("Topic waves")}</span>}
        description={mode === "peak" ? t("Each row against the peak year of its own topic, ordered by the year it peaked.") : t("Share of all papers per year, ordered by the year each topic peaked.")}
        actions={
          <SegmentedControl
            aria-label={t("Colour scale")}
            value={mode}
            onValueChange={setMode}
            options={[
              { value: "peak", label: t("% of peak") },
              { value: "share", label: t("Share") },
            ]}
          />
        }
      />
      <PanelBody>
        {matrix.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("No yearly data to draw.")}</p>
        ) : (
          <div role="img" aria-label={t("Heatmap of topics by year")} className="overflow-x-auto">
            <div className="grid min-w-[420px] items-center gap-x-[3px] gap-y-[3px]" style={{ gridTemplateColumns: columns }}>
              <span />
              {matrix.years.map((year, index) => (
                <span key={year} className="text-center font-mono text-[10px] text-muted-foreground">{index % 2 === 0 ? String(year).slice(2) : ""}</span>
              ))}
              {matrix.rows.map((row) => (
                <div key={row.topic} className="contents">
                  <span className="truncate pr-2 text-xs text-foreground-2" title={row.topic}>{row.topic}</span>
                  {row.levels.map((level, index) => (
                    <span
                      key={matrix.years[index]}
                      title={level === null ? undefined : `${row.topic} · ${matrix.years[index]} · ${(row.shares[index] ?? 0).toFixed(2)}%`}
                      data-level={level ?? undefined}
                      className={`h-5 rounded-[3px] ${level === null ? "bg-surface-2" : ""}`}
                      style={level === null ? undefined : { background: `hsl(var(--primary) / ${LEVEL_ALPHA[level]})` }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span>{t("Low")}</span>
              {LEVEL_ALPHA.map((alpha) => (
                <span key={alpha} aria-hidden="true" className="h-2.5 w-5 rounded-[3px]" style={{ background: `hsl(var(--primary) / ${alpha})` }} />
              ))}
              <span>{t("High")}</span>
            </div>
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
