import type { RisingKeyword, TrendingTopic } from "@trend/shared-types";

// Types
export type TrendBarDatum = Pick<TrendingTopic, "topic" | "taxonomy" | "totalPapers" | "classification"> & {
  metricLabel: string;
  metricDisplay: string;
};

export type TrendBarChartDatum = TrendBarDatum & {
  value: number;
};

export type RisingKeywordRow = {
  keyword: string;
  totalPapers: number;
  yearlyBreakdown: TrendingTopic["yearlyBreakdown"];
  status: "Hot" | "Rising";
  /** Log odds ratio test between the two halves of the window. */
  shift: RisingKeyword["shift"];
};
