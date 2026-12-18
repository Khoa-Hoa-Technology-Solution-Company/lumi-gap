import React from "react";
import { Loader2, RotateCcw, LayoutGrid, Calendar } from "lucide-react";
import type { TrendDataSource } from "@trend/shared-types";
import { formatNumber } from "@/utils";

interface DatasetScopeImpactCardProps {
  hasAnyFilter: boolean;
  clearAllFilters?: () => void;
  isUpdating: boolean;
  totalInWindow: number;
  uniqueTopicsInScope: number;
  scopeString: string;
  yearFrom: number;
  yearTo: number;
  lastCompleteYear?: number;
  dataSource?: TrendDataSource;
}

export function DatasetScopeImpactCard({
  hasAnyFilter,
  clearAllFilters,
  isUpdating,
  totalInWindow,
  uniqueTopicsInScope,
  scopeString,
  yearFrom,
  yearTo,
  lastCompleteYear,
  dataSource
}: DatasetScopeImpactCardProps) {
  const isOpenAlex = dataSource === "openalex";
  const isYtd = lastCompleteYear ? yearTo > lastCompleteYear : false;

  return (
    <div
      className={`bg-white dark:bg-[#121212] border rounded-xl p-5 shadow-sm space-y-4 transition-colors ${
        isUpdating
          ? "border-border"
          : "border-border"
      }`}
      aria-busy={isUpdating}
    >
      <div className="flex items-center justify-between gap-4 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
            Scope Impact Summary
          </span>
          {isUpdating && (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500 shrink-0" />
          )}
        </div>

        {hasAnyFilter && clearAllFilters && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="px-2.5 py-1 bg-destructive/10 hover:bg-destructive/15 dark:hover:bg-destructive/15 border border-border hover:border-destructive/30 text-destructive hover:text-destructive dark:text-foreground-2 dark:hover:text-destructive rounded-lg text-[10px] font-semibold flex items-center gap-1 transition-all active:scale-95 shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            Clear all filters
          </button>
        )}
      </div>

      {/* Dynamic stats */}
      <div className="space-y-4 select-none">
        <div>
          <div className="text-2xl font-semibold text-foreground leading-none tracking-tight">
            {formatNumber(totalInWindow)} papers
          </div>
          <p className="text-[10px] text-muted-foreground font-medium mt-1 uppercase tracking-wider">
            {isUpdating
              ? "Refreshing filtered scope"
              : hasAnyFilter
                ? "Current filtered scope"
                : isOpenAlex
                  ? "All OpenAlex works"
                  : "Full active dataset"}
          </p>
        </div>
        <div>
          <div className="text-lg font-semibold text-foreground leading-none tracking-tight">
            {formatNumber(uniqueTopicsInScope)} unique topics
          </div>
          <p className="text-[10px] text-muted-foreground font-medium mt-1 uppercase tracking-wider">
            Available after current filters
          </p>
        </div>

        {/* Composed Active Taxonomy Path */}
        <div className="bg-surface-2 rounded-xl p-3.5 border border-border space-y-1.5">
          <div className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <LayoutGrid className="w-3 h-3 text-blue-500" /> Active Taxonomy Path
          </div>
          <div className="text-[11.5px] font-medium text-foreground-2 capitalize leading-relaxed break-words">
            {scopeString}
          </div>
        </div>

        {/* Dynamic Impact Sentence */}
        <div className="text-[11px] font-semibold text-muted-foreground leading-normal bg-primary-soft border-l-2 border-blue-500 px-3 py-2 rounded-r-xl">
          {isUpdating ? (
            <span className="text-primary font-medium">
              Applying filters. The previous dataset remains visible until the new scoped counts finish loading.
            </span>
          ) : !hasAnyFilter ? (
            isOpenAlex
              ? <span>You are analyzing all OpenAlex works in the year range. Add a research area or metadata filter to focus the trend analysis.</span>
              : <span>You are analyzing the full active corpus. Add a research area or metadata filter to focus the trend analysis.</span>
          ) : totalInWindow < 500 ? (
            <span className="text-foreground-2 font-medium">This scope is narrow. Treat growth signals as exploratory unless supporting evidence volume is high.</span>
          ) : (
            <span>This scope keeps {formatNumber(totalInWindow)} papers. All Trends tabs and scoped actions now use this filtered dataset.</span>
          )}
        </div>

        {/* Scope status notice */}
        <div className="text-[11px] font-semibold text-muted-foreground leading-relaxed border-t border-border pt-3 flex items-start gap-2">
          <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
          {isYtd ? (
            <span>Metric window: {yearFrom}-{yearTo}. {yearTo} is year-to-date and excluded from growth math.</span>
          ) : (
            <span>Metric window: {yearFrom}-{yearTo}. Uses complete-year trend math.</span>
          )}
        </div>
      </div>
    </div>
  );
}
