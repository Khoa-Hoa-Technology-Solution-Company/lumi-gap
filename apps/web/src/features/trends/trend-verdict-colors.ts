import type { TrendVerdict } from "@trend/shared-types";

const VERDICT_TOKEN: Record<TrendVerdict, string> = {
  rising: "--verdict-rising",
  saturated: "--verdict-saturated",
  past_peak: "--verdict-past-peak",
  declining: "--verdict-declining",
  stable: "--verdict-stable",
  insufficient: "--verdict-insufficient",
};

/** CSS colour of a verdict token, for SVG fills, chart series and dots (switches with the dark theme). */
export function verdictColor(verdict: TrendVerdict): string {
  return `hsl(var(${VERDICT_TOKEN[verdict]}))`;
}
