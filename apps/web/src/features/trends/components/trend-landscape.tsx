import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import type { TrendVerdict } from "@trend/shared-types";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { formatCompactNumber, formatNumber } from "@/utils";
import { formatSigned } from "../../../pages/trends.insights";
import { verdictColor } from "../trend-verdict-colors";
import type { TrendTopicRow } from "../trend-workspace";
import { verdictLabel } from "./trend-verdict-badge";
import { VERDICT_ORDER } from "./verdict-filter";

const AXIS_TICK = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

interface LandscapePoint {
  topic: string;
  size: number;
  growth: number;
  verdict: TrendVerdict;
}

function LandscapeTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: LandscapePoint }> }) {
  const { t } = useI18n();
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="space-y-0.5 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-foreground">{point.topic}</p>
      <p className="text-muted-foreground">{verdictLabel(point.verdict, t)}</p>
      <p className="font-mono text-foreground-2">{formatNumber(point.size)} {t("papers")} · {formatSigned(point.growth, 1)}%</p>
    </div>
  );
}

interface TrendLandscapeProps {
  rows: readonly TrendTopicRow[];
  selectedTopic: string | null;
  onSelect: (topic: string) => void;
}

/** Topic map: size (papers) against growth of the share, one dot per topic coloured by its verdict. */
export function TrendLandscape({ rows, selectedTopic, onSelect }: TrendLandscapeProps) {
  const { t } = useI18n();
  const points: LandscapePoint[] = rows.flatMap((row) =>
    row.relativeChangePct === null ? [] : [{ topic: row.topic, size: row.totalPapers, growth: row.relativeChangePct, verdict: row.verdict }],
  );
  const verdicts = VERDICT_ORDER.filter((verdict) => points.some((point) => point.verdict === verdict));

  return (
    <Panel aria-labelledby="trend-map-title">
      <PanelHeader
        title={<span id="trend-map-title">{t("Topic map")}</span>}
        description={t("Horizontal: papers in the window. Vertical: relative change of the share per year. Top left is a small topic that grows fast.")}
      />
      <PanelBody className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {verdicts.map((verdict) => (
            <span key={verdict} className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="size-2 rounded-full" style={{ background: verdictColor(verdict) }} />
              {verdictLabel(verdict, t)}
            </span>
          ))}
        </div>
        {points.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">{t("No topic has a measured change yet.")}</p>
        ) : (
          <div role="img" aria-label={t("Scatter chart of topic size and growth")} className="h-[340px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
                <CartesianGrid stroke="hsl(var(--border))" />
                <XAxis type="number" dataKey="size" name={t("Papers")} scale="log" domain={["auto", "auto"]} axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={(value: number) => formatCompactNumber(value)} />
                <YAxis type="number" dataKey="growth" name={t("Change per year")} axisLine={false} tickLine={false} tick={AXIS_TICK} tickFormatter={(value: number) => `${value}%`} />
                <ZAxis range={[70, 70]} />
                <ReferenceLine y={0} stroke="hsl(var(--border-strong))" />
                <Tooltip content={<LandscapeTooltip />} cursor={{ strokeDasharray: "3 3" }} />
                {verdicts.map((verdict) => (
                  <Scatter
                    key={verdict}
                    data={points.filter((point) => point.verdict === verdict)}
                    fill={verdictColor(verdict)}
                    fillOpacity={0.85}
                    isAnimationActive={false}
                    cursor="pointer"
                    onClick={(point: LandscapePoint) => onSelect(point.topic)}
                    shape={(props: { cx?: number; cy?: number; payload?: LandscapePoint }) => {
                      const selected = props.payload?.topic === selectedTopic;
                      return (
                        <circle
                          cx={props.cx}
                          cy={props.cy}
                          r={selected ? 7 : 5}
                          fill={verdictColor(verdict)}
                          fillOpacity={0.85}
                          stroke={selected ? "hsl(var(--foreground))" : "hsl(var(--card))"}
                          strokeWidth={selected ? 2 : 1.5}
                        />
                      );
                    }}
                  />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}
      </PanelBody>
    </Panel>
  );
}
