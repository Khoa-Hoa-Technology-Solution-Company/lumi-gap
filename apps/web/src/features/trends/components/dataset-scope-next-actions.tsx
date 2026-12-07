import React from "react";
import { buildTrendScopedUrl } from "../trend-navigation";
import { Compass, TrendingUp, GitCompare, Search, FileText, ChevronRight, Filter, Globe, Loader2 } from "lucide-react";

import type { TrendTabId as DatasetTrendTab } from "../../../pages/trends.url";

interface DatasetScopeNextActionsProps {
  yearFrom: number;
  yearTo: number;
  subfieldIds: string[];
  subfields: string[];
  topicIds: string[];
  topicsFilter: string[];
  paperKinds: string[];
  openAccessStatuses: string[];
  providers: string[];
  sources: string[];
  languages: string[];
  citationBands: string[];
  scopeTarget: string;
  scopeString: string;
  setActiveTab?: (tab: DatasetTrendTab) => void;
  navigate: (path: string) => void;
  isUpdating: boolean;
  totalInWindow: number;
  activeFiltersCount: number;
  hasAnyFilter: boolean;
}

export function DatasetScopeNextActions({
  yearFrom,
  yearTo,
  subfieldIds,
  subfields,
  topicIds,
  topicsFilter,
  paperKinds,
  openAccessStatuses,
  providers,
  sources,
  languages,
  citationBands,
  scopeTarget,
  scopeString,
  setActiveTab,
  navigate,
  isUpdating,
  totalInWindow,
  activeFiltersCount,
  hasAnyFilter
}: DatasetScopeNextActionsProps) {

  const buildScopedUrl = (path: string, baseParams: Record<string, string>) => buildTrendScopedUrl(path, baseParams, { yearFrom, yearTo, subfieldIds, subfields, topicIds, topicsFilter, paperKinds, openAccessStatuses, providers, sources, languages, citationBands });

  const isDisabled = isUpdating || totalInWindow === 0;

  return (
    <div className="bg-primary-soft border border-border rounded-xl p-5 shadow-sm select-none space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-primary" />
          <h4 className="text-[10px] font-semibold text-foreground uppercase tracking-wider">
            Recommended Next Actions
          </h4>
        </div>
        {/* Filter status indicator on Action Rail */}
        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground">
          {isUpdating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
              <span>Updating scope</span>
            </>
          ) : hasAnyFilter ? (
            <>
              <Filter className="w-3.5 h-3.5 text-blue-500" />
              <span>Carrying {activeFiltersCount} active filters</span>
            </>
          ) : (
            <>
              <Globe className="w-3.5 h-3.5 text-muted-foreground" />
              <span>Using full corpus</span>
            </>
          )}
        </div>
      </div>

      {isUpdating && (
        <div className="rounded-xl border border-border bg-white/70 px-3 py-2 text-[10px] font-medium leading-relaxed text-primary shadow-sm">
          Scoped actions unlock after counts refresh, so Search, Compare, and Report use the latest filters.
        </div>
      )}

      <div className="space-y-3">
        {/* 1. Find signals in this scope */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => {
            if (!isDisabled) {
              setActiveTab?.("topics");
              const el = document.getElementById("trends-tab-panels");
              if (el) el.scrollIntoView({ behavior: "smooth" });
            }
          }}
          className="w-full flex items-center justify-between p-3.5 bg-primary hover:bg-primary disabled:bg-blue-300 disabled:opacity-50 disabled:cursor-not-allowed disabled:border-border text-white rounded-xl text-left transition-all active:scale-[0.98] shadow-md group border border-blue-700"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 bg-primary-soft text-primary rounded-lg group-hover:scale-110 transition-transform shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="text-xs font-semibold leading-tight">Find signals in this scope</div>
              <div className="text-[10px] text-blue-100/90 mt-0.5 font-semibold leading-relaxed">
                Show rising topics and early keywords using this filtered dataset.
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-blue-100 group-hover:translate-x-0.5 transition-transform" />
        </button>

        {/* 2. Compare scoped topics */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => {
            if (!isDisabled) {
              setActiveTab?.("compare");
              const el = document.getElementById("trends-tab-panels");
              if (el) el.scrollIntoView({ behavior: "smooth" });
            }
          }}
          className="w-full flex items-center justify-between p-3.5 bg-card hover:bg-primary-soft dark:hover:bg-slate-855 border border-border disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-left transition-all active:scale-[0.98] shadow-sm group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 bg-teal-soft text-teal rounded-lg group-hover:scale-110 transition-transform shrink-0">
              <GitCompare className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="text-xs font-semibold text-foreground leading-tight">Compare scoped topics</div>
              <div className="text-[10px] text-muted-foreground mt-0.5 font-semibold leading-relaxed">
                Compare trend lines only among topics inside this scope.
              </div>
            </div>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
        </button>

        {/* 3. Search scoped papers */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => {
            if (!isDisabled) {
              navigate(buildScopedUrl("/home", { q: scopeTarget }));
            }
          }}
          className="w-full flex items-center justify-between p-3.5 bg-card hover:bg-primary-soft dark:hover:bg-slate-855 border border-border disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-left transition-all active:scale-[0.98] shadow-sm group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 bg-sage-soft text-foreground-2 dark:text-emerald-400 rounded-lg group-hover:scale-110 transition-transform shrink-0">
              <Search className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="text-xs font-semibold text-foreground leading-tight">Search scoped papers</div>
              <div className="text-[10px] text-muted-foreground mt-0.5 font-semibold leading-relaxed">
                Open Search with these exact filters applied.
              </div>
            </div>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
        </button>

        {/* 4. Generate scoped report */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => {
            if (!isDisabled) {
              navigate(buildScopedUrl("/reports", {
                create: "true",
                topic: scopeTarget,
                query: `Analyze research trends, research gaps, and future directions within ${scopeString}.`,
              }));
            }
          }}
          className="w-full flex items-center justify-between p-3.5 bg-card hover:bg-primary-soft dark:hover:bg-slate-855 border border-border disabled:opacity-50 disabled:cursor-not-allowed rounded-xl text-left transition-all active:scale-[0.98] shadow-sm group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-1.5 bg-teal-soft text-teal rounded-lg group-hover:scale-110 transition-transform shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="truncate">
              <div className="text-xs font-semibold text-foreground leading-tight">Generate scoped report</div>
              <div className="text-[10px] text-muted-foreground mt-0.5 font-semibold leading-relaxed">
                Preview evidence papers from this scope before AI generation.
              </div>
            </div>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground group-hover:translate-x-0.5 transition-transform" />
        </button>
      </div>
    </div>
  );
}
