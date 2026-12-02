import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Plus, Search } from "lucide-react";
import type { TrendFacetBucket } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { DEFAULT_TREND_YEAR_FROM, DEFAULT_TREND_YEAR_TO, parseTrendSortKey, type TrendSortKey } from "../../../pages/trends.insights";
import { DEFAULT_TREND_MIN_PAPERS } from "../../../pages/trends.url";

const MIN_YEAR = 1900;

interface TrendsFilterPopoverProps {
  yearFrom: number;
  yearTo: number;
  onYearFrom: (year: number) => void;
  onYearTo: (year: number) => void;
  minPapers: number;
  onMinPapers: (value: number) => void;
  sortBy: TrendSortKey;
  onSortBy: (value: TrendSortKey) => void;
  subfields?: TrendFacetBucket[];
  topics?: TrendFacetBucket[];
  subfieldId: string;
  topicId: string;
  onPickSubfield: (id: string, name: string) => void;
  onPickTopic: (id: string, name: string) => void;
  /** Opens the detail page of the typed topic. */
  onOpenTopic: (topic: string) => void;
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

const SELECT_CLASS =
  "h-11 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground hover:border-border-strong focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/15 disabled:opacity-50 sm:h-9";

/** Number input that commits on blur or Enter, so typing "20" does not fire a request for "2". */
function CommittedNumberInput({ id, value, min, fallback, onCommit, className }: { id: string; value: number; min: number; fallback: number; onCommit: (value: number) => void; className?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = parseInt(draft, 10);
    const next = Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
    setDraft(String(next));
    onCommit(next);
  };
  return (
    <Input
      id={id}
      type="number"
      min={min}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        commit();
        event.currentTarget.blur();
      }}
      className={className}
    />
  );
}

/** "Add filter" button with a popover for the topic search, year range, minimum papers, sort and the IT-scope subfield / topic. */
export function TrendsFilterPopover({
  yearFrom, yearTo, onYearFrom, onYearTo, minPapers, onMinPapers, sortBy, onSortBy,
  subfields, topics, subfieldId, topicId, onPickSubfield, onPickTopic, onOpenTopic,
}: TrendsFilterPopoverProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [topicQuery, setTopicQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const baseId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    setOpen(false);
    triggerRef.current?.focus();
  };

  const openTopic = () => {
    const value = topicQuery.trim();
    if (value) onOpenTopic(value);
  };

  const pickFrom = (list: TrendFacetBucket[] | undefined, id: string, pick: (id: string, name: string) => void) =>
    pick(id, list?.find((bucket) => bucket.openalexId === id || bucket.id === id)?.name ?? "");

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${baseId}-panel`}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-dashed border-border-strong px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:border-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <Plus className="size-3.5" aria-hidden="true" />
        {t("Add filter")}
      </button>
      {open ? (
        <div
          id={`${baseId}-panel`}
          role="dialog"
          aria-label={t("Add filter")}
          className="absolute left-0 top-full z-30 mt-2 w-[min(24rem,calc(100vw-2rem))] space-y-4 rounded-xl border border-border bg-card p-4 shadow-lg max-sm:fixed max-sm:inset-x-4 max-sm:top-auto max-sm:w-auto"
        >
          <Field label={t("Open a topic")} htmlFor={`${baseId}-topic`}>
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  id={`${baseId}-topic`}
                  type="search"
                  value={topicQuery}
                  placeholder={t("Search a topic to open detail...")}
                  onChange={(event) => setTopicQuery(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && openTopic()}
                  className="pl-8"
                />
              </div>
              <Button type="button" variant="outline" size="sm" className="h-11 sm:h-9" onClick={openTopic} disabled={!topicQuery.trim()}>{t("Open")}</Button>
            </div>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={t("From")} htmlFor={`${baseId}-from`}>
              <CommittedNumberInput id={`${baseId}-from`} value={yearFrom} min={MIN_YEAR} fallback={DEFAULT_TREND_YEAR_FROM} onCommit={onYearFrom} />
            </Field>
            <Field label={t("To")} htmlFor={`${baseId}-to`}>
              <CommittedNumberInput id={`${baseId}-to`} value={yearTo} min={MIN_YEAR} fallback={DEFAULT_TREND_YEAR_TO} onCommit={onYearTo} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Min Papers")} htmlFor={`${baseId}-min`}>
              <CommittedNumberInput id={`${baseId}-min`} value={minPapers} min={1} fallback={DEFAULT_TREND_MIN_PAPERS} onCommit={onMinPapers} />
            </Field>
            <Field label={t("Sort topics by")} htmlFor={`${baseId}-sort`}>
              <select id={`${baseId}-sort`} value={sortBy} onChange={(event) => onSortBy(parseTrendSortKey(event.target.value))} className={SELECT_CLASS}>
                <option value="trend">{t("Trend (default)")}</option>
                <option value="total">{t("Total papers")}</option>
              </select>
            </Field>
          </div>

          {subfields && subfields.length > 0 ? (
            <Field label={t("Subfield")} htmlFor={`${baseId}-subfield`}>
              <select id={`${baseId}-subfield`} value={subfieldId} onChange={(event) => pickFrom(subfields, event.target.value, onPickSubfield)} className={SELECT_CLASS}>
                <option value="">{t("All subfields")}</option>
                {subfields.map((bucket) => (
                  <option key={bucket.openalexId ?? bucket.id} value={bucket.openalexId ?? bucket.id}>{bucket.name} ({bucket.count})</option>
                ))}
              </select>
            </Field>
          ) : null}
          {topics && topics.length > 0 ? (
            <Field label={t("Topic")} htmlFor={`${baseId}-scope-topic`}>
              <select id={`${baseId}-scope-topic`} value={topicId} onChange={(event) => pickFrom(topics, event.target.value, onPickTopic)} className={SELECT_CLASS}>
                <option value="">{t("All topics")}</option>
                {topics.map((bucket) => (
                  <option key={bucket.openalexId ?? bucket.id} value={bucket.openalexId ?? bucket.id}>{bucket.name} ({bucket.count})</option>
                ))}
              </select>
            </Field>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("This page covers the Information Technology scope. Choose a subfield or a topic to narrow the list.")}</p>
        </div>
      ) : null}
    </div>
  );
}
