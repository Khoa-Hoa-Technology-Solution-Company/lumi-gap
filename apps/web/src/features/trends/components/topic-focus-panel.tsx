import { useEffect, useRef, type ReactNode } from "react";
import { Crosshair, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

interface TopicFocusPanelProps {
  topic: string;
  onClear: () => void;
  /** The topic's trend evidence and AI explanation. */
  children: ReactNode;
}

/** Frames the Topics tab's focused topic: says which one it is, lets the reader drop it, and brings it into view when it changes. */
export function TopicFocusPanel({ topic, onClear, children }: TopicFocusPanelProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [topic]);
  return (
    <section ref={ref} aria-label={t("Trends focus label")} data-testid="topic-focus-panel" className="scroll-mt-24 space-y-3 rounded-xl border border-primary/40 bg-primary-soft/40 p-3 sm:p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Crosshair className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">{t("Trends focus label")}</p>
            <h3 className="break-words font-display text-base font-semibold text-foreground">{topic}</h3>
            <p className="text-xs text-foreground-2">{t("Trends focus hint")}</p>
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onClear}>
          <X className="mr-1.5 size-4" aria-hidden="true" />{t("Trends focus clear")}
        </Button>
      </header>
      {children}
    </section>
  );
}
