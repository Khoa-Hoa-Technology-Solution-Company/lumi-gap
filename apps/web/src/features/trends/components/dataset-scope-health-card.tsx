import React from "react";
import { HeartPulse, AlertTriangle } from "lucide-react";
import type { TrendDataSource, TrendsOverview } from "@trend/shared-types";

interface DatasetScopeHealthCardProps {
  data: TrendsOverview;
  totalInWindow: number;
  activeFiltersCount: number;
  hasCitationFilter: boolean;
  dataSource?: TrendDataSource;
}

export function DatasetScopeHealthCard({
  data,
  totalInWindow,
  activeFiltersCount,
  hasCitationFilter,
  dataSource
}: DatasetScopeHealthCardProps) {
  // Coverage of the local corpus says nothing about OpenAlex, which classifies every work itself.
  const showCoverage = dataSource !== "openalex";
  const hasWarnings = totalInWindow < 500 || activeFiltersCount >= 5 || hasCitationFilter;
  if (showCoverage ? !data.taxonomyCoverage : !hasWarnings) return null;

  const coveragePct = data.taxonomyCoverage?.fullHierarchyCoveragePct ?? 0;
  const isReliable = coveragePct >= 90;
  const isPartial = coveragePct >= 70 && coveragePct < 90;

  return (
    <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4 select-none">
      {showCoverage && (
      <>
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <HeartPulse className="w-3.5 h-3.5 text-red-500" /> Taxonomy Coverage Health
          </h3>
          <span className={`text-[9px] font-semibold px-2 py-0.5 rounded border uppercase tracking-wider ${
            isReliable
              ? "bg-sage-soft text-verdict-rising border-border dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/50"
              : isPartial
              ? "bg-apricot-soft text-foreground-2 border-border dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50"
              : "bg-destructive/10 text-red-750 border-border dark:bg-red-950/20 dark:text-red-400 dark:border-red-900/50"
          }`}>
            {isReliable ? "Reliable" : isPartial ? "Partial" : "Weak"}
          </span>
        </div>
        <p className="text-[10px] text-muted-foreground leading-relaxed font-semibold">
          High taxonomy coverage means filters are based on real OpenAlex classification fields, not inferred labels.
        </p>
      </div>

      <div className="space-y-3.5 border-t border-border pt-3.5">
        <div>
          <div className="flex justify-between text-[10.5px] font-medium text-foreground-2 mb-1">
            <span>Full Hierarchy</span>
            <span>{coveragePct}%</span>
          </div>
          <div className="w-full bg-surface-2 h-1.5 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isReliable ? "bg-verdict-rising" : isPartial ? "bg-verdict-insufficient" : "bg-destructive"
              }`}
              style={{ width: `${coveragePct}%` }}
            />
          </div>
        </div>
        <div>
          <div className="flex justify-between text-[10.5px] font-medium text-foreground-2 mb-1">
            <span>Primary Topic</span>
            <span>{data.taxonomyCoverage.primaryTopicCoveragePct}%</span>
          </div>
          <div className="w-full bg-surface-2 h-1.5 rounded-full overflow-hidden">
            <div className="bg-primary h-full rounded-full" style={{ width: `${data.taxonomyCoverage.primaryTopicCoveragePct}%` }} />
          </div>
        </div>
      </div>
      </>
      )}

      {/* Scope warnings */}
      {hasWarnings && (
        <div className={`space-y-2 ${showCoverage ? "border-t border-border pt-3.5" : ""}`}>
          <div className="text-[9.5px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" /> Scope Warnings
          </div>
          <div className="space-y-1.5">
            {totalInWindow < 500 && (
              <div className="text-[10px] text-amber-750 dark:text-amber-400 bg-apricot-soft px-2 py-1.5 border border-border rounded-lg font-medium leading-normal">
                Scope may be too narrow.
              </div>
            )}
            {activeFiltersCount >= 5 && (
              <div className="text-[10px] text-blue-750 bg-primary-soft px-2 py-1.5 border border-border rounded-lg font-medium leading-normal">
                Many filters may over-constrain results.
              </div>
            )}
            {hasCitationFilter && (
              <div className="text-[10px] text-foreground-2 bg-surface-2 px-2 py-1.5 border border-border rounded-lg font-medium leading-normal">
                Citation filters may bias toward older papers.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
