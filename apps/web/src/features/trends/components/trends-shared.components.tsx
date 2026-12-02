import React from "react";
import type { RisingKeyword, TrendFacetBucket, TrendingTopic } from "@trend/shared-types";
import { formatNumber } from "@/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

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

/** Checkbox list of the buckets of one facet, with each share of the dataset. */
export function FacetGroup({
  title,
  buckets,
  total,
  activeValues = [],
  onBucketClick,
}: {
  title: string;
  buckets: TrendFacetBucket[];
  total: number;
  activeValues?: string[];
  onBucketClick?: (value: string, openalexId?: string) => void;
}) {
  return (
    <div className="space-y-3.5">
      <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{title}</h4>
      <div className="space-y-2.5">
        {(buckets ?? []).slice(0, 4).map((b) => {
          const isSelected = activeValues.includes(b.id || b.name) || (b.openalexId && activeValues.includes(b.openalexId));
          const percentage = total > 0 ? Math.min(100, Math.round((b.count / total) * 100)) : 0;
          return (
            <div
              key={b.id || b.name}
              onClick={() => onBucketClick?.(b.id || b.name, b.openalexId)}
              className={`text-xs group cursor-pointer p-1.5 rounded-lg border transition-all duration-150 select-none ${
                isSelected
                  ? "bg-primary-soft border-border"
                  : "border-transparent hover:bg-surface-2 dark:hover:bg-slate-900/30"
              }`}
            >
              <div className="flex justify-between items-center font-semibold text-foreground-2 mb-1.5 gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors shrink-0 ${
                    isSelected
                      ? "bg-primary border-blue-600 text-white"
                      : "border-border bg-white group-hover:border-blue-500"
                  }`}>
                    {isSelected && (
                      <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </div>
                  <span className="truncate capitalize font-medium leading-none text-foreground-2" title={b.name}>{b.name}</span>
                </div>
                <span className="text-muted-foreground font-medium text-[11px] shrink-0">{formatNumber(b.count)}</span>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="w-full bg-slate-105 h-1.5 rounded-full overflow-hidden cursor-help">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isSelected ? "bg-primary" : "bg-primary/60 group-hover:bg-primary"
                      }`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </TooltipTrigger>
                <TooltipContent className="bg-popover text-popover-foreground border shadow-sm text-xs p-2">
                  Represents <strong>{percentage}%</strong> of the current filtered dataset scope ({formatNumber(b.count)} / {formatNumber(total)} papers).
                </TooltipContent>
              </Tooltip>
            </div>
          );
        })}
        {(!buckets || buckets.length === 0) && (
          <p className="text-xs text-muted-foreground italic pl-1.5">No data</p>
        )}
      </div>
    </div>
  );
}
