import type { TrendVerdict } from "@trend/shared-types";
import { verdictColor } from "../trend-verdict-colors";

const WIDTH = 96;
const HEIGHT = 24;

/** Inline SVG line of a yearly share, coloured by the verdict. Decorative: the row carries the numbers. */
export function TrendSparkline({ values, verdict }: { values: readonly number[]; verdict: TrendVerdict }) {
  if (values.length < 2) return <span aria-hidden="true" className="block h-6 w-24" />;
  const max = Math.max(...values) || 1;
  const x = (index: number) => 2 + (index / (values.length - 1)) * (WIDTH - 4);
  const y = (value: number) => HEIGHT - 3 - (value / max) * (HEIGHT - 6);
  const points = values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const color = verdictColor(verdict);
  return (
    <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" className="block">
      <line x1={2} x2={WIDTH - 2} y1={HEIGHT - 3} y2={HEIGHT - 3} stroke="hsl(var(--border))" strokeWidth={1} />
      <polyline points={points} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1] as number)} r={2.4} fill={color} />
    </svg>
  );
}
