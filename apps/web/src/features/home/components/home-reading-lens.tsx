import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, BookMarked, Quote } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

const LENSES = [
  {
    label: "Frame the question",
    description: "Give your reading a purpose. Start with the question you want the literature to help answer.",
    note: "How do language models perform outside standard benchmarks?",
    caption: "A question to investigate",
    badgeClass: "bg-primary-soft text-primary",
    stageTint: "bg-primary-soft/55 dark:bg-primary-soft/35",
  },
  {
    label: "Read the evidence",
    description: "Look at the study design, evaluation setting and source behind each claim. Keep the context with your notes.",
    note: "Which datasets, methods and evaluation settings does each study use?",
    caption: "A prompt for closer reading",
    badgeClass: "bg-teal-soft text-teal",
    stageTint: "bg-teal-soft/60 dark:bg-teal-soft/35",
  },
  {
    label: "Spot the limitation",
    description: "Record what a study leaves unanswered. Compare those limitations before choosing your next direction.",
    note: "What still needs to be tested in a different real-world context?",
    caption: "A direction to validate",
    badgeClass: "bg-apricot-soft text-apricot",
    stageTint: "bg-apricot-soft/60 dark:bg-apricot-soft/35",
  },
] as const;

/**
 * Interactive 3-step reading workflow stage with distinct tonal shifts
 * (primary -> teal -> apricot) per reading lens.
 */
export function HomeReadingLens() {
  const { t } = useI18n();
  const [active, setActive] = useState(0);
  const lens = LENSES[active]!;

  return (
    <section id="home-reading" aria-labelledby="home-reading-heading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-teal">
            <BookMarked className="size-3.5" aria-hidden="true" />
            {t("Guided reading")}
          </p>
          <h2
            id="home-reading-heading"
            className="font-display text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-[2rem]"
          >
            {t("Read beyond the abstract.")}
          </h2>
          <p className="text-[0.9375rem] leading-relaxed text-foreground-2">
            {t("Turn a reading session into questions, evidence and directions you can return to.")}
          </p>
        </div>

        <Link
          to="/bookmarks"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          {t("Open your reading library")}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      {/* Step selector tabs */}
      <div
        className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
        role="group"
        aria-label={t("Explore a reading approach")}
      >
        {LENSES.map((item, index) => {
          const isActive = active === index;
          return (
            <button
              key={item.label}
              type="button"
              aria-pressed={isActive}
              aria-controls="home-reading-note"
              onClick={() => setActive(index)}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] font-semibold transition-colors",
                isActive
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-foreground-2 hover:border-border-strong hover:text-foreground",
              )}
            >
              <span className="font-mono text-[11px] opacity-75" aria-hidden="true">
                0{index + 1}
              </span>
              {t(item.label)}
            </button>
          );
        })}
      </div>

      {/* Split preview stage */}
      <Panel id="home-reading-note" className="grid overflow-hidden lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className={cn("flex flex-col justify-between p-6 transition-colors duration-200 sm:p-8", lens.stageTint)}>
          <span className="text-xs font-medium text-foreground-2">
            {t("Example workflow")} / {t("Language model evaluation")}
          </span>

          <div className="mt-6 space-y-4" key={active} aria-live="polite" aria-atomic="true">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", lens.badgeClass)}>
              <Quote className="size-3" aria-hidden="true" />
              {t(lens.caption)}
            </span>
            <blockquote className="font-display text-xl font-semibold leading-snug tracking-[-0.02em] text-foreground sm:text-2xl">
              {t(lens.note)}
            </blockquote>
            <p className="max-w-[48ch] text-sm leading-relaxed text-foreground-2">
              {t(lens.description)}
            </p>
          </div>

          <p className="mt-6 text-[11px] text-muted-foreground">
            {t("An example reading approach, not a summary of a published paper.")}
          </p>
        </div>

        <div className="grid content-center gap-2 border-t border-border bg-card p-4 sm:p-6 lg:border-l lg:border-t-0">
          {LENSES.map((item, index) => {
            const isFocused = active === index;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => setActive(index)}
                className={cn(
                  "flex items-start gap-3.5 rounded-xl border p-4 text-left transition-colors",
                  isFocused
                    ? "border-border-strong bg-surface-2"
                    : "border-transparent hover:bg-surface-2/60",
                )}
              >
                <span className={cn("mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold", item.badgeClass)}>
                  0{index + 1}
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-semibold text-foreground">{t(item.label)}</strong>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t(item.note)}</p>
                </div>
              </button>
            );
          })}
        </div>
      </Panel>
    </section>
  );
}
