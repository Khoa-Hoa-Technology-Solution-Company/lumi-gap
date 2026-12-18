import { useEffect, useRef } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useI18n } from "@/i18n";
import { EmergingTab } from "./emerging-tab";

interface EarlySignalsSectionProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Scrolls the section into view when it was opened by an old `?tab=emerging` link. */
  scrollIntoViewOnOpen?: boolean;
  subfieldIds: string[];
  topicIds: string[];
}

/** Collapsed section under the forecast. The emerging-keywords request is slow, so it is made only once the section is open. */
export function EarlySignalsSection({ open, onOpenChange, scrollIntoViewOnOpen, subfieldIds, topicIds }: EarlySignalsSectionProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open && scrollIntoViewOnOpen) ref.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [open, scrollIntoViewOnOpen]);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section ref={ref} id="trends-early-signals" aria-labelledby="trends-early-signals-heading" className="scroll-mt-24 rounded-xl border border-border bg-card shadow-sm">
      <h3 id="trends-early-signals-heading" className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="trends-early-signals-body"
          onClick={() => onOpenChange(!open)}
          className="flex w-full items-start gap-3 rounded-xl px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Chevron className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-base font-medium text-foreground">{t("Trends early signals title")}</span>
            <span className="block text-xs font-normal text-foreground-2">{t("Trends early signals note")}</span>
          </span>
        </button>
      </h3>
      {open && (
        <div id="trends-early-signals-body" className="border-t border-border px-4 py-4">
          <EmergingTab subfieldIds={subfieldIds} topicIds={topicIds} />
        </div>
      )}
    </section>
  );
}
