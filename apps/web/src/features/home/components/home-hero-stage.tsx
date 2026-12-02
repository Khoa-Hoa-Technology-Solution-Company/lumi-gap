import type { ReactNode } from "react";
import researchOrbitImg from "@/assets/home/research-orbit.webp";

interface HomeHeroStageProps {
  eyebrow: ReactNode;
  titleId: string;
  title: ReactNode;
  lede: ReactNode;
  children: ReactNode;
}

/**
 * Elevated focal hero container for the primary search bar:
 * softly tinted surface differentiated from the page ground, subtle blurred
 * research-orbit artwork & drafting arcs at the edges, and an elevated search
 * composer centerpiece that keeps text contrast razor-sharp in light & dark mode.
 */
export function HomeHeroStage({ eyebrow, titleId, title, lede, children }: HomeHeroStageProps) {
  return (
    <section
      aria-labelledby={titleId}
      className="home-hero-stage relative isolate overflow-hidden rounded-2xl border border-border px-5 py-9 sm:px-10 sm:py-12"
    >
      {/* Subtle top optical hairline echoing LumiGap's prism palette (primary -> teal -> apricot) */}
      <div className="home-hero-prism-line pointer-events-none absolute inset-x-0 top-0 h-[2px]" aria-hidden="true" />

      {/* Fine academic coordinate dot-grid softly masked away from the center */}
      <div className="home-hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />

      {/* Subtle blurred scholarly orbit artwork framing the right flank */}
      <img
        src={researchOrbitImg}
        alt=""
        aria-hidden="true"
        className="home-hero-orbit-art pointer-events-none absolute -right-14 -top-10 hidden h-[340px] w-[340px] select-none object-contain md:block"
      />

      {/* Delicate architectural orbital arcs framing the left flank */}
      <svg
        viewBox="0 0 320 320"
        fill="none"
        aria-hidden="true"
        className="home-hero-left-arcs pointer-events-none absolute -bottom-24 -left-20 hidden h-[300px] w-[300px] md:block"
      >
        <circle cx="160" cy="160" r="142" stroke="currentColor" strokeWidth="1" strokeDasharray="4 7" />
        <circle cx="160" cy="160" r="98" stroke="currentColor" strokeWidth="1" />
        <circle cx="258" cy="160" r="4" fill="hsl(var(--teal))" />
        <circle cx="160" cy="18" r="3.5" fill="hsl(var(--apricot))" />
      </svg>

      {/* Main focal content */}
      <div className="relative z-10 mx-auto max-w-[800px] text-center">
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-3.5 py-1 text-xs font-semibold text-primary shadow-[0_1px_2px_rgb(15_23_32/0.05)]">
          {eyebrow}
        </p>
        <h1
          id={titleId}
          className="font-display text-[1.95rem] font-semibold leading-[1.1] tracking-[-0.035em] text-foreground sm:text-[2.625rem]"
        >
          {title}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-[0.95rem] leading-relaxed text-foreground-2">
          {lede}
        </p>
        <div
          id="home-research-heading"
          className="home-hero-composer-slot mt-7 scroll-mt-[calc(var(--app-header-height)+16px)] text-left"
        >
          {children}
        </div>
      </div>
    </section>
  );
}
