import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import type { GapSource, GapStatus } from "@trend/shared-types";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/i18n";

export type GapSortKey = "recommended" | "evidence" | "confidence" | "papers" | "newest" | "ai_only_last";

const SORT_OPTIONS: Array<{ value: GapSortKey; label: string }> = [
  { value: "recommended", label: "Recommended (evidence + confidence)" },
  { value: "evidence", label: "Most Evidence-backed" },
  { value: "confidence", label: "Highest Confidence" },
  { value: "papers", label: "Most Supporting Papers" },
  { value: "newest", label: "Newest Opportunities First" },
  { value: "ai_only_last", label: "AI-only Last" },
];

const STATUS_OPTIONS: Array<{ value: GapStatus; label: string }> = [
  { value: "active", label: "Active" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
];

const SOURCE_OPTIONS: Array<{ value: GapSource | "all"; label: string }> = [
  { value: "all", label: "All Sources" },
  { value: "report", label: "Report-generated" },
  { value: "standalone", label: "Standalone Analysis" },
];

const CONFIDENCE_STEPS = [0, 0.5, 0.7, 0.9];

interface GapFilterBarProps {
  clientSearch: string;
  onClientSearchChange: (value: string) => void;
  searchTopic: string;
  onSearchTopicChange: (value: string) => void;
  status: GapStatus;
  onStatusChange: (value: GapStatus) => void;
  source: GapSource | "all";
  onSourceChange: (value: GapSource | "all") => void;
  minConfidence: number;
  onMinConfidenceChange: (value: number) => void;
  sortBy: GapSortKey;
  onSortByChange: (value: GapSortKey) => void;
  sortDisabled: boolean;
}

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const { t } = useI18n();
  return (
    <div className="relative min-w-0 flex-1 sm:min-w-[220px]">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-10 pl-9 pr-16 text-sm" />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 inline-flex h-7 -translate-y-1/2 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-surface-3 hover:text-foreground"
        >
          <X className="size-3" aria-hidden="true" />
          {t("Clear")}
        </button>
      )}
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/** Search inputs plus status / source / confidence filter pills and the sort select. */
export function GapFilterBar(props: GapFilterBarProps) {
  const { t } = useI18n();

  return (
    <Panel className="space-y-3 p-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchField value={props.clientSearch} onChange={props.onClientSearchChange} placeholder={t("Search gaps by title, description, paper, or topic…")} />
        <SearchField value={props.searchTopic} onChange={props.onSearchTopicChange} placeholder={t("Filter by research topic…")} />
      </div>
      <p className="text-xs text-muted-foreground">{t("Search applies to all matching opportunities")}</p>

      <div className="flex flex-col gap-3 border-t border-border pt-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2.5">
          <FilterGroup label={t("Status:")}>
            {STATUS_OPTIONS.map((option) => (
              <Pill key={option.value} active={props.status === option.value} onClick={() => props.onStatusChange(option.value)} className="max-sm:h-10">
                {t(option.label)}
              </Pill>
            ))}
          </FilterGroup>
          <FilterGroup label={t("Source:")}>
            {SOURCE_OPTIONS.map((option) => (
              <Pill key={option.value} active={props.source === option.value} onClick={() => props.onSourceChange(option.value)} className="max-sm:h-10">
                {t(option.label)}
              </Pill>
            ))}
          </FilterGroup>
          <FilterGroup label={t("Confidence")}>
            {CONFIDENCE_STEPS.map((step) => (
              <Pill key={step} active={props.minConfidence === step} onClick={() => props.onMinConfidenceChange(step)} className="max-sm:h-10 font-mono">
                {step === 0 ? t("Any") : `≥ ${Math.round(step * 100)}%`}
              </Pill>
            ))}
          </FilterGroup>
        </div>

        <label className="flex shrink-0 items-center gap-2 text-xs font-medium text-muted-foreground">
          {t("Sort:")}
          <select
            value={props.sortBy}
            disabled={props.sortDisabled}
            onChange={(event) => props.onSortByChange(event.target.value as GapSortKey)}
            className="h-10 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50 sm:h-9 sm:flex-none"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{t(option.label)}</option>
            ))}
          </select>
        </label>
      </div>
    </Panel>
  );
}
