import type { MouseEvent } from "react";
import { ArrowDown } from "lucide-react";
import { useI18n } from "@/i18n";

const PROMPTS = [
  { label: "The findings", question: "What does the evidence tell us?" },
  { label: "The limits", question: "Where do the answers stop?" },
  { label: "The possibility", question: "What could you investigate next?" },
] as const;

function scrollToQuestionSpace(event: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("home-question-space");
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "start",
  });
}

/**
 * High-contrast editorial pause band between featured literature and the
 * orbital question space. Uses deep ink in light mode and elevated slate-navy
 * in dark mode so the page has clear visual rhythm without leaving the palette.
 */
export function HomeResearchBridge() {
  const { t } = useI18n();

  return (
    <section
      id="home-research-bridge"
      aria-labelledby="home-research-bridge-heading"
      className="home-bridge-band overflow-hidden rounded-2xl border border-border px-6 py-10 sm:px-10 sm:py-12"
    >
      <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-12">
        <div>
          <p className="home-bridge-eyebrow mb-3 text-xs font-semibold uppercase tracking-[0.08em]">
            {t("From a paper to a possibility")}
          </p>
          <h2
            id="home-research-bridge-heading"
            className="font-display text-[1.75rem] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[2.375rem]"
          >
            {t("Read a paper.")}
            <br />
            <span className="home-bridge-accent">{t("Find your next question.")}</span>
          </h2>
        </div>

        <div className="space-y-3">
          <p className="home-bridge-muted max-w-[46ch] text-[0.9375rem] leading-relaxed">
            {t("A finding, a limitation, an unanswered detail. Your next research idea can begin with what you notice while reading.")}
          </p>
          <a
            href="#home-question-space"
            onClick={scrollToQuestionSpace}
            className="home-bridge-link inline-flex items-center gap-2.5 text-sm font-semibold transition-colors"
          >
            <span>{t("Find a question to explore")}</span>
            <ArrowDown className="size-4" aria-hidden="true" />
          </a>
        </div>
      </div>

      <ol className="mt-8 grid gap-6 sm:grid-cols-3 lg:gap-8">
        {PROMPTS.map((prompt, index) => (
          <li key={prompt.label} className="home-bridge-step border-t pt-4">
            <div className="home-bridge-muted flex items-baseline gap-2.5 text-xs font-medium">
              <span className="home-bridge-accent font-mono">{String(index + 1).padStart(2, "0")}</span>
              <span>{t(prompt.label)}</span>
            </div>
            <p className="mt-2 font-display text-lg font-medium leading-snug tracking-[-0.015em]">
              {t(prompt.question)}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
