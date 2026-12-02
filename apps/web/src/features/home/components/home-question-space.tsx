import type { MouseEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Atom,
  Brain,
  ChartNoAxesCombined,
  Cpu,
  GraduationCap,
  HeartPulse,
  Leaf,
  Microscope,
  Network,
  Orbit,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { LITERATURE_PATH } from "../utils/home-search";

type AccentTone = "primary" | "teal" | "apricot" | "sage";

const TONE_BADGE: Record<AccentTone, string> = {
  primary: "bg-primary-soft text-primary",
  teal: "bg-teal-soft text-teal",
  apricot: "bg-apricot-soft text-apricot",
  sage: "bg-sage-soft text-sage",
};

const PROMPTS: ReadonlyArray<{ field: string; question: string; icon: LucideIcon; tone: AccentTone }> = [
  { field: "Artificial intelligence", question: "How can we make language models more reliable?", icon: Brain, tone: "primary" },
  { field: "Medicine", question: "How can earlier diagnosis improve patient outcomes?", icon: HeartPulse, tone: "teal" },
  { field: "Education", question: "How does AI change the way we learn?", icon: GraduationCap, tone: "apricot" },
  { field: "Climate & environment", question: "Which materials could help us store clean energy?", icon: Leaf, tone: "sage" },
  { field: "Materials science", question: "What could carbon nanotubes make possible?", icon: Atom, tone: "teal" },
  { field: "Economics & innovation", question: "What drives innovation in emerging economies?", icon: ChartNoAxesCombined, tone: "apricot" },
  { field: "Life sciences", question: "How do cells respond to a changing environment?", icon: Microscope, tone: "sage" },
  { field: "Computer science", question: "How can we build more energy-efficient computing?", icon: Cpu, tone: "primary" },
];

function focusSearch(event: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("home-research-heading");
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "center",
  });
  target.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true });
}

/**
 * Orbital research question canvas: central invitation surrounded by eight
 * discipline cards accented across LumiGap's four semantic tones.
 */
export function HomeQuestionSpace() {
  const { t } = useI18n();

  return (
    <section
      id="home-question-space"
      aria-labelledby="home-question-space-heading"
      className="home-question-space"
    >
      <div className="home-question-space-panel">
        <svg
          className="home-question-space-map"
          viewBox="0 0 1280 780"
          preserveAspectRatio="none"
          fill="none"
          aria-hidden="true"
        >
          <ellipse className="home-question-space-orbit" cx="640" cy="390" rx="460" ry="290" />
          <ellipse className="home-question-space-orbit home-question-space-orbit-inner" cx="640" cy="390" rx="320" ry="225" />
          <g className="home-question-space-paths">
            <path d="M 170 240 C 340 225 320 365 495 370 M 160 520 C 345 525 320 425 490 420 M 405 105 C 425 215 510 220 545 295 M 875 125 C 860 220 775 235 735 295 M 1120 240 C 980 230 965 360 795 368 M 1125 520 C 960 510 955 420 790 426 M 410 665 C 420 555 525 570 545 495 M 875 665 C 865 560 760 560 735 495" />
          </g>
          <g className="home-question-space-map-nodes">
            <circle cx="345" cy="312" r="4.5" />
            <circle cx="348" cy="482" r="4.5" />
            <circle cx="460" cy="226" r="4" />
            <circle cx="835" cy="226" r="4" />
            <circle cx="948" cy="312" r="4.5" />
            <circle cx="940" cy="476" r="4.5" />
            <circle cx="478" cy="566" r="4" />
            <circle cx="812" cy="570" r="4" />
          </g>
        </svg>

        <div className="home-question-space-copy">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-primary-soft px-3.5 py-1 text-xs font-semibold text-primary">
            <Orbit className="size-3.5" aria-hidden="true" />
            {t("Where ideas begin")}
          </p>
          <h2
            id="home-question-space-heading"
            className="font-display text-[2rem] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[2.75rem]"
          >
            {t("One question.")}
            <br />
            <span className="text-primary">{t("A new direction.")}</span>
          </h2>
          <p className="mx-auto mt-3.5 max-w-[44ch] text-[0.9375rem] leading-relaxed text-foreground-2">
            {t("Every research journey starts with curiosity. Follow a question, connect the evidence and see where it takes you.")}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <Button asChild size="default" className="rounded-xl">
              <a href="#home-research-heading" onClick={focusSearch}>
                {t("Ask your question")}
                <ArrowRight className="ml-1.5 size-4" aria-hidden="true" />
              </a>
            </Button>
            <Button asChild variant="outline" size="default" className="rounded-xl bg-card">
              <Link to="/research-gaps">
                {t("Explore research directions")}
                <ArrowUpRight className="ml-1.5 size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        <ul className="home-question-space-prompts" aria-label={t("Research questions to explore")}>
          {PROMPTS.map((prompt, index) => {
            const Icon = prompt.icon;
            return (
              <li key={prompt.field} className={`home-question-space-prompt home-question-space-prompt-${index + 1}`}>
                <Link
                  to={`${LITERATURE_PATH}?q=${encodeURIComponent(t(prompt.question))}`}
                  className="home-question-space-card group flex flex-col justify-between rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgb(15_23_32/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-float"
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${TONE_BADGE[prompt.tone]}`}>
                      <Icon className="size-3.5" aria-hidden="true" />
                    </span>
                    <span className="truncate text-xs font-semibold text-foreground-2">{t(prompt.field)}</span>
                    <span className="ml-auto font-mono text-[11px] text-muted-foreground" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <p className="mt-3 text-[13.5px] font-medium leading-snug text-foreground group-hover:text-primary">
                    {t(prompt.question)}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-xs font-medium text-primary">
                    <span>{t("Explore this question")}</span>
                    <ArrowUpRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="home-question-space-footnotes" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5">
            <Orbit className="size-3.5 text-primary" />
            {t("Follow your curiosity")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Network className="size-3.5 text-teal" />
            {t("Connect the evidence")}
          </span>
        </div>
      </div>
    </section>
  );
}
