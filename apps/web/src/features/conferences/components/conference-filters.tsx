import type { ConferenceCoreRank, ConferencePaperType, ConferenceSort } from "@trend/shared-types";
import { CONFERENCE_CORE_RANKS, CONFERENCE_PAPER_TYPES } from "@trend/shared-types";
import { RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { PAPER_TYPE_LABELS, RANK_LABELS } from "../conference-format";

export interface ConferenceFilterState {
  q: string;
  area: string;
  country: string;
  coreRank: ConferenceCoreRank[];
  scopusOnly: boolean;
  paperType: ConferencePaperType | "";
  deadlineWithinDays: number | "";
  includeClosed: boolean;
  sort: ConferenceSort;
}

export const EMPTY_CONFERENCE_FILTERS: ConferenceFilterState = {
  q: "",
  area: "",
  country: "",
  coreRank: [],
  scopusOnly: false,
  paperType: "",
  deadlineWithinDays: "",
  includeClosed: false,
  sort: "deadline",
};

const selectClass = "h-9 w-full rounded-md border border-input bg-background/60 px-3 text-sm font-medium backdrop-blur-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/20";

export function ConferenceFilters({
  value,
  areas,
  countries,
  onChange,
}: {
  value: ConferenceFilterState;
  areas: string[];
  countries: string[];
  onChange: (next: ConferenceFilterState) => void;
}) {
  const { t } = useI18n();
  const set = <K extends keyof ConferenceFilterState>(key: K, next: ConferenceFilterState[K]) => onChange({ ...value, [key]: next });
  const toggleRank = (rank: ConferenceCoreRank) =>
    set("coreRank", value.coreRank.includes(rank) ? value.coreRank.filter((item) => item !== rank) : [...value.coreRank, rank]);
  const isDirty = JSON.stringify({ ...value, sort: "deadline" }) !== JSON.stringify(EMPTY_CONFERENCE_FILTERS);

  return (
    <section className="glass-content space-y-3 rounded-2xl p-4" aria-label={t("Conference filters")}>
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))]">
        <label className="relative block">
          <span className="sr-only">{t("Search conferences")}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={value.q}
            onChange={(event) => set("q", event.target.value)}
            placeholder={t("Search by name, acronym or topic")}
            className="pl-9"
          />
        </label>
        <select aria-label={t("Research area")} className={selectClass} value={value.area} onChange={(event) => set("area", event.target.value)}>
          <option value="">{t("All research areas")}</option>
          {areas.map((area) => <option key={area} value={area}>{area}</option>)}
        </select>
        <select aria-label={t("Country")} className={selectClass} value={value.country} onChange={(event) => set("country", event.target.value)}>
          <option value="">{t("All countries")}</option>
          {countries.map((country) => <option key={country} value={country}>{country}</option>)}
        </select>
        <select aria-label={t("Paper type")} className={selectClass} value={value.paperType} onChange={(event) => set("paperType", event.target.value as ConferencePaperType | "")}>
          <option value="">{t("All paper types")}</option>
          {CONFERENCE_PAPER_TYPES.map((type) => <option key={type} value={type}>{t(PAPER_TYPE_LABELS[type])}</option>)}
        </select>
        <select
          aria-label={t("Deadline window")}
          className={selectClass}
          value={value.deadlineWithinDays}
          onChange={(event) => set("deadlineWithinDays", event.target.value ? Number(event.target.value) : "")}
        >
          <option value="">{t("Any deadline")}</option>
          <option value="7">{t("Within 7 days")}</option>
          <option value="30">{t("Within 30 days")}</option>
          <option value="90">{t("Within 90 days")}</option>
          <option value="180">{t("Within 6 months")}</option>
        </select>
        <select aria-label={t("Sort by")} className={selectClass} value={value.sort} onChange={(event) => set("sort", event.target.value as ConferenceSort)}>
          <option value="deadline">{t("Nearest deadline")}</option>
          <option value="rank">{t("Highest ranking")}</option>
          <option value="recent">{t("Recently updated")}</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("CORE rank")}>
          <span className="mr-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{t("CORE rank")}</span>
          {CONFERENCE_CORE_RANKS.map((rank) => {
            const active = value.coreRank.includes(rank);
            return (
              <button
                key={rank}
                type="button"
                aria-pressed={active}
                onClick={() => toggleRank(rank)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-bold transition-colors",
                  active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background/50 hover:border-foreground/30",
                )}
              >
                {t(RANK_LABELS[rank])}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch checked={value.scopusOnly} onCheckedChange={(checked) => set("scopusOnly", checked)} />
          {t("Scopus-indexed only")}
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch checked={value.includeClosed} onCheckedChange={(checked) => set("includeClosed", checked)} />
          {t("Include closed calls")}
        </label>
        {isDirty ? (
          <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => onChange({ ...EMPTY_CONFERENCE_FILTERS, sort: value.sort })}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />{t("Clear filters")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
