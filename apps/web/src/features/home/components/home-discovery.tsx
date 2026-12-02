import type { MouseEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  ChevronDown,
  FileCheck2,
  FileText,
  FolderKanban,
  HelpCircle,
  MessageSquare,
  Search,
  Sparkles,
  TrendingUp,
  Users,
} from "lucide-react";
import researchLibraryImg from "@/assets/home/research-library.jpg";
import researchOrbitImg from "@/assets/home/research-orbit.webp";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { useHomeFeaturedPapers } from "../hooks/use-home-featured-papers";
import { useHomeOverview } from "../hooks/use-home-overview";
import { LITERATURE_PATH } from "../utils/home-search";
import { HomeLibraryInsights } from "./home-library-insights";
import { HomeQuestionSpace } from "./home-question-space";
import { HomeReadingLens } from "./home-reading-lens";
import { HomeResearchBridge } from "./home-research-bridge";

const VISIBLE_RAIL_PAPERS = 4;

const FAQ_ITEMS = [
  {
    question: "When should I use semantic or keyword search?",
    answer:
      "Use semantic search for a question or an idea. Use keyword search for exact terms, names or phrases. You can choose the mode in the search toolbar.",
  },
  {
    question: "What does the publication chart represent?",
    answer:
      "The chart shows papers currently indexed in LumiGap, grouped by publication year. It describes this library, rather than all published research. The current year is still accumulating papers.",
  },
  {
    question: "Is a suggested gap already a research finding?",
    answer:
      "A candidate gap is a starting point for investigation. Read the supporting papers, check the context and validate the question before treating it as a research conclusion.",
  },
  {
    question: "Can I work with other researchers?",
    answer:
      "Create a project to organise papers and evidence with collaborators. Communities and the Research Forum offer a place to discuss methods, questions and findings.",
  },
] as const;

function focusComposer(event: MouseEvent<HTMLAnchorElement>) {
  const target = document.getElementById("home-research-heading");
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({
    behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    block: "center",
  });
  target.querySelector<HTMLInputElement>('input[type="search"]')?.focus({ preventScroll: true });
}

/** Compact inline overview strip directly under the search composer. */
function HomeOverviewStrip({ authenticated }: { authenticated: boolean }) {
  const { t } = useI18n();
  const query = useHomeOverview();
  const data = query.data;

  if (query.isLoading) {
    return (
      <div
        role="status"
        aria-label={t("Loading library trends")}
        className="mx-auto mt-5 flex max-w-3xl flex-wrap items-center justify-center gap-3"
      >
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-9 w-36 rounded-full" />
        ))}
      </div>
    );
  }

  if (query.isError || !data) {
    return null;
  }

  const workspace = authenticated ? data.workspace : undefined;
  const items = workspace
    ? [
        { icon: BookOpen, label: t("Papers in library"), value: formatNumber(data.summary.totalPapers), tone: "text-primary" },
        { icon: BookMarked, label: t("Saved papers"), value: formatNumber(workspace.bookmarkCount), tone: "text-teal" },
        { icon: FileText, label: t("Reports"), value: formatNumber(workspace.reportCount), tone: "text-apricot" },
        { icon: FolderKanban, label: t("Projects"), value: formatNumber(workspace.projectCount), tone: "text-sage" },
      ]
    : [
        { icon: BookOpen, label: t("Papers in library"), value: formatNumber(data.summary.totalPapers), tone: "text-primary" },
        { icon: Search, label: t("Searches run"), value: formatNumber(data.summary.totalSearches), tone: "text-teal" },
        { icon: Users, label: t("Researchers"), value: formatNumber(data.summary.uniqueUsers), tone: "text-sage" },
      ];

  return (
    <dl
      aria-label={t("Library overview")}
      className="mx-auto mt-5 flex max-w-3xl flex-wrap items-center justify-center gap-2.5"
    >
      {items.map(({ icon: Icon, label, value, tone }) => (
        <div
          key={label}
          className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs shadow-[0_1px_2px_rgb(15_23_32/0.04)]"
        >
          <Icon className={`size-3.5 shrink-0 ${tone}`} aria-hidden="true" />
          <dd className="font-mono text-[13px] font-medium text-foreground">{value}</dd>
          <dt className="text-muted-foreground">{label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** Light, scannable horizontal featured-papers rail (click into any paper for detail). */
function FeaturedPapersRail() {
  const { t } = useI18n();
  const year = new Date().getFullYear();
  const query = useHomeFeaturedPapers();
  const papers = (query.data?.papers ?? []).slice(0, VISIBLE_RAIL_PAPERS);

  return (
    <section id="home-workflow" aria-labelledby="home-featured-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            {t("LumiGap library · {{from}}–{{to}}", { from: year - 1, to: year })}
          </p>
          <h2
            id="home-featured-heading"
            className="mt-1 font-display text-2xl font-semibold tracking-[-0.025em] text-foreground"
          >
            {t("Most cited papers")}
          </h2>
        </div>
        <Link
          to={`${LITERATURE_PATH}?sort=citations`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          {t("Browse literature")}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>

      {query.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label={t("Loading featured papers")}>
          {[0, 1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : !papers.length ? (
        <Panel className="home-featured-empty flex flex-wrap items-center justify-between gap-4 px-5 py-5 text-sm text-muted-foreground">
          <p>{t(query.isError ? "Featured papers are temporarily unavailable." : "Your next read will appear as the library grows.")}</p>
          {query.isError ? (
            <Button variant="outline" size="sm" onClick={() => { void query.refetch(); }}>
              {t("Reload featured papers")}
            </Button>
          ) : (
            <Link to={LITERATURE_PATH} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
              {t("Browse literature")}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          )}
        </Panel>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label={t("Featured papers")}>
          {papers.map((paper) => (
            <li key={paper.id} className="min-w-0">
              <Link
                to={`/papers/${encodeURIComponent(paper.id)}`}
                className="group flex h-full flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgb(15_23_32/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-float"
              >
                <div className="space-y-2.5">
                  <span className="inline-block max-w-full truncate rounded-md bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                    {paper.journalName ?? paper.primaryProvider}
                  </span>
                  <h3 className="line-clamp-3 font-display text-[0.9375rem] font-semibold leading-snug tracking-[-0.015em] text-foreground group-hover:text-primary">
                    {paper.title}
                  </h3>
                  <p className="line-clamp-1 text-xs text-muted-foreground">
                    {paper.authors.slice(0, 2).map((author) => author.displayName).join(", ") || t("Authors unavailable")}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                  <span className="font-mono">
                    {paper.publicationYear ?? "—"} · {formatNumber(paper.citationCount ?? 0)} {t("citations")}
                  </span>
                  <ArrowUpRight className="size-3.5 text-primary transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Editorial Home page body preserving the deployed LumiGap narrative structure
 * with distinct surface & semantic color contrast per band, strictly following
 * the current Modern Academic Minimalism token system.
 */
export function HomeDiscovery({ authenticated = false }: { authenticated?: boolean }) {
  const { t } = useI18n();

  return (
    <div className="home-discovery mt-2 space-y-14 sm:space-y-16" data-no-i18n>
      <HomeOverviewStrip authenticated={authenticated} />

      {/* 1. Scannable Featured Literature Rail */}
      <FeaturedPapersRail />

      {/* 2. High-Contrast Deep Navy Editorial Pause */}
      <HomeResearchBridge />

      {/* 3. Signature Orbital Research Question Canvas */}
      <HomeQuestionSpace />

      {/* 4. Interactive 3-Tone Reading Lens Stage */}
      <HomeReadingLens />

      {/* 5. See the Field — Warm Apricot Accent + Live Library Insights Chart */}
      <section
        id="home-landscape"
        aria-labelledby="home-landscape-heading"
        className="grid items-center gap-8 rounded-2xl border border-border bg-apricot-soft/45 p-6 dark:bg-apricot-soft/25 sm:p-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-12"
      >
        <div className="space-y-4">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-apricot">
            <TrendingUp className="size-3.5" aria-hidden="true" />
            {t("Field momentum")}
          </p>
          <h2
            id="home-landscape-heading"
            className="font-display text-[1.75rem] font-semibold leading-[1.12] tracking-[-0.03em] text-foreground sm:text-[2.25rem]"
          >
            {t("See the field.")}
            <br />
            <span className="text-foreground-2">{t("Find your direction.")}</span>
          </h2>
          <p className="max-w-[40ch] text-[0.9375rem] leading-relaxed text-foreground-2">
            {t("Understand how the literature changes over time before choosing where to investigate next.")}
          </p>
          <Link
            to="/trends"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            {t("Explore publication trends")}
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <HomeLibraryInsights />
      </section>

      {/* 6. Workspace Toolkit — 4 Distinct Color-Toned Cards with Real Visuals */}
      <section id="home-toolkit" aria-labelledby="home-tools-heading" className="space-y-6">
        <div className="max-w-2xl space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
            {t("Research tools")}
          </p>
          <h2
            id="home-tools-heading"
            className="font-display text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-[2rem]"
          >
            {t("From a first idea to your next submission.")}
          </h2>
          <p className="text-[0.9375rem] text-foreground-2">
            {t("A workspace for the work that happens around every paper.")}
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {/* Card 1: AI Paper Review — Primary Blue Soft Band */}
          <Link
            to="/papers/review"
            className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-primary-soft/65 p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-float dark:bg-primary-soft/35"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-card px-3 py-1 text-xs font-semibold text-primary shadow-[0_1px_2px_rgb(15_23_32/0.04)]">
                <FileCheck2 className="size-3.5" aria-hidden="true" />
                {t("AI paper review")}
              </span>
              <ArrowUpRight className="size-4 text-primary transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
            </div>

            <div className="mt-8 space-y-2">
              <p className="text-xs font-medium text-foreground-2">{t("Manuscript review")}</p>
              <h3 className="font-display text-xl font-semibold leading-snug tracking-[-0.02em] text-foreground sm:text-2xl">
                {t("A stronger manuscript starts with a closer look.")}
              </h3>
              <p className="max-w-[48ch] text-sm leading-relaxed text-foreground-2">
                {t("Use AI-assisted review to examine a manuscript, or check its format before the next submission.")}
              </p>
            </div>
          </Link>

          {/* Card 2: Check Paper Format — Teal Soft Band */}
          <Link
            to="/papers/format-check"
            className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-teal-soft/70 p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-float dark:bg-teal-soft/35"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-card px-3 py-1 text-xs font-semibold text-teal shadow-[0_1px_2px_rgb(15_23_32/0.04)]">
                <FileText className="size-3.5" aria-hidden="true" />
                {t("Check paper format")}
              </span>
              <ArrowUpRight className="size-4 text-teal transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
            </div>

            <div className="mt-8 space-y-2">
              <p className="text-xs font-medium text-foreground-2">{t("Submission readiness")}</p>
              <h3 className="font-display text-xl font-semibold leading-snug tracking-[-0.02em] text-foreground sm:text-2xl">
                {t("Prepare for the next submission.")}
              </h3>
              <p className="max-w-[48ch] text-sm leading-relaxed text-foreground-2">
                {t("Check the structure and formatting of your paper before submitting.")}
              </p>
            </div>
          </Link>

          {/* Card 3: Analytical Reports — Card with Research Orbit Artwork */}
          <Link
            to="/reports"
            className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-float"
          >
            <div className="flex h-44 items-center justify-center bg-apricot-soft/55 p-4 dark:bg-apricot-soft/25">
              <img
                src={researchOrbitImg}
                alt={t("Interconnected papers synthesized into a research report")}
                loading="lazy"
                className="h-full max-h-36 w-auto object-contain mix-blend-multiply transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transform-none dark:rounded-xl dark:bg-white/95 dark:p-2 dark:mix-blend-normal"
              />
            </div>
            <div className="space-y-2 p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-apricot">
                  <FileText className="size-3.5" aria-hidden="true" />
                  {t("View your reports")}
                </span>
                <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold tracking-[-0.02em] text-foreground">
                {t("Bring the findings together.")}
              </h3>
              <p className="text-sm leading-relaxed text-foreground-2">
                {t("Open your reports to revisit analyses and organise the next stage of your research.")}
              </p>
            </div>
          </Link>

          {/* Card 4: Research Communities — Sage Soft Accent with Real Library Collaboration Photo */}
          <Link
            to="/communities"
            className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-float"
          >
            <div className="h-44 overflow-hidden bg-sage-soft/60 dark:bg-sage-soft/30">
              <img
                src={researchLibraryImg}
                alt={t("Researchers collaborating together in an academic library")}
                loading="lazy"
                className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transform-none"
              />
            </div>
            <div className="space-y-2 p-6">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sage">
                  <MessageSquare className="size-3.5" aria-hidden="true" />
                  {t("Explore research communities")}
                </span>
                <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" aria-hidden="true" />
              </div>
              <h3 className="font-display text-xl font-semibold tracking-[-0.02em] text-foreground">
                {t("Better questions come from conversation.")}
              </h3>
              <p className="text-sm leading-relaxed text-foreground-2">
                {t("Join a research community to exchange questions, discuss methods and find a different perspective.")}
              </p>
            </div>
          </Link>
        </div>
      </section>

      {/* 7. Before You Begin — Clean Collapsible FAQ Accordion */}
      <section
        id="home-faq"
        aria-labelledby="home-faq-heading"
        className="grid gap-8 border-t border-border pt-10 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:gap-12"
      >
        <div className="space-y-3">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <HelpCircle className="size-3.5" aria-hidden="true" />
            {t("Quick guide")}
          </p>
          <h2
            id="home-faq-heading"
            className="font-display text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-[1.875rem]"
          >
            {t("Before you begin.")}
          </h2>
          <p className="text-sm leading-relaxed text-foreground-2">
            {t("A few answers for a more informed start.")}
          </p>
          <Link
            to="/forum"
            className="inline-flex items-center gap-1.5 pt-1 text-sm font-semibold text-primary hover:underline"
          >
            {t("Visit the Research Forum")}
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <Panel className="divide-y divide-border overflow-hidden">
          {FAQ_ITEMS.map((item) => (
            <details key={item.question} className="group px-5">
              <summary
                data-marker="none"
                className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[0.9375rem] font-semibold text-foreground [&::-webkit-details-marker]:hidden"
              >
                <span>{t(item.question)}</span>
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 group-open:text-primary"
                  aria-hidden="true"
                />
              </summary>
              <p className="pb-4 text-sm leading-relaxed text-foreground-2">{t(item.answer)}</p>
            </details>
          ))}
        </Panel>
      </section>

      {/* 8. Distinct Closing CTA Band */}
      <section
        aria-label={t("Start your next research question")}
        className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-border bg-primary-soft/65 px-6 py-8 dark:bg-primary-soft/35 sm:flex-row sm:items-center sm:px-9"
      >
        <div className="space-y-1.5">
          <p className="font-display text-2xl font-semibold tracking-[-0.025em] text-foreground sm:text-[1.875rem]">
            {t("Make space for your next idea.")}
          </p>
          <span className="block text-sm text-foreground-2">
            {t("Start with a question. Build on the evidence.")}
          </span>
        </div>
        <Button asChild size="lg" className="shrink-0 rounded-xl">
          <a href="#home-research-heading" onClick={focusComposer}>
            <Sparkles className="mr-2 size-4" aria-hidden="true" />
            {t("Start with a question")}
            <ArrowUpRight className="ml-2 size-4" aria-hidden="true" />
          </a>
        </Button>
      </section>
    </div>
  );
}
