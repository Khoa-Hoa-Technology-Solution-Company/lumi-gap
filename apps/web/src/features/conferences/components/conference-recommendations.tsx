import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { ConferenceRecommendationItem, ProjectConferenceRecommendations } from "@trend/shared-types";
import { CalendarDays, FolderKanban, Info, Sparkles, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjects } from "@/features/projects/hooks/use-projects";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { cn } from "@/utils/cn";
import { formatConferenceDate, PAPER_TYPE_LABELS, READINESS_LABELS, READINESS_TONE } from "../conference-format";
import { useConferenceRecommendations } from "../hooks/use-conferences";
import { CcfBadge, DeadlinePill, RankBadge } from "./conference-card";

const ALL_PROJECTS = "__all__";
const selectClass = "h-10 w-full rounded-md border border-input bg-background/60 px-3 text-sm font-medium backdrop-blur-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/20 sm:max-w-md";

function FitMeter({ value }: { value: number }) {
  const { t } = useI18n();
  const tone = value >= 75 ? "bg-emerald-500" : value >= 50 ? "bg-primary" : "bg-amber-500";
  return (
    <div className="flex min-w-[8rem] items-center gap-2" aria-label={t("Fit score {{score}} out of 100", { score: value })}>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/[0.08]">
        <span className={cn("block h-full rounded-full", tone)} style={{ width: `${value}%` }} />
      </span>
      <span className="text-sm font-extrabold tabular-nums">{value}</span>
    </div>
  );
}

function RecommendationRow({ item, rank }: { item: ConferenceRecommendationItem; rank: number }) {
  const { t, language } = useI18n();
  const c = item.conference;
  return (
    <li className="rounded-xl border border-border/70 bg-background/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/12 text-sm font-extrabold text-primary">{rank}</span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-extrabold">{c.acronym}{c.edition ? ` ${c.edition}` : ""}</p>
              <RankBadge conference={c} />
              <CcfBadge rank={c.ccfRank} />
              {c.scopusIndexed ? <Badge variant="secondary">Scopus</Badge> : null}
              <DeadlinePill conference={c} />
            </div>
            <p className="text-sm text-muted-foreground">{c.name}</p>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <CalendarDays className="h-3 w-3" />
              {t("Paper deadline {{date}}", { date: formatConferenceDate(c.submissionDeadline, language) ?? "" })}
              {!c.datesConfirmed ? <span className="font-semibold text-amber-700 dark:text-amber-300"> · {t("estimated")}</span> : null}
            </p>
          </div>
        </div>
        <FitMeter value={item.fitScore} />
      </div>

      {item.reasons.length ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          {item.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {item.suggestedPaperType ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary">
            <Target className="h-3 w-3" />{t("Suggested: {{type}}", { type: t(PAPER_TYPE_LABELS[item.suggestedPaperType]) })}
          </span>
        ) : null}
        <span className={cn("rounded-full px-2.5 py-1 font-semibold", READINESS_TONE[item.readiness])} title={item.readinessNote}>
          {t(READINESS_LABELS[item.readiness])}
        </span>
        {item.matchedTopics.map((topic) => <Badge key={topic} variant="outline">{topic}</Badge>)}
      </div>
      {item.readinessNote ? <p className="mt-2 text-xs text-muted-foreground">{item.readinessNote}</p> : null}
    </li>
  );
}

function ProjectResult({ result }: { result: ProjectConferenceRecommendations }) {
  const { t } = useI18n();
  return (
    <section className="glass-content space-y-4 rounded-2xl p-5" aria-label={result.project.title}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Link to={`/projects/${result.project.id}`} className="flex items-center gap-2 text-base font-extrabold hover:underline">
            <FolderKanban className="h-4 w-4 text-primary" />{result.project.title}
          </Link>
          {result.project.researchKeywords.length ? (
            <p className="text-xs text-muted-foreground">{result.project.researchKeywords.slice(0, 6).join(" · ")}</p>
          ) : null}
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold",
            result.source === "ai" ? "bg-violet-500/15 text-violet-700 dark:text-violet-300" : "bg-muted text-muted-foreground",
          )}
        >
          {result.source === "ai" ? <Sparkles className="h-3 w-3" /> : null}
          {result.source === "ai" ? t("AI analysis") : t("Rule-based match")}
        </span>
      </header>

      {result.summary ? <p className="text-sm leading-relaxed">{result.summary}</p> : null}
      {result.fallbackReason ? (
        <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />{result.fallbackReason}</p>
      ) : null}

      {result.recommendations.length ? (
        <ol className="space-y-3">
          {result.recommendations.map((item, index) => <RecommendationRow key={item.conference.id} item={item} rank={index + 1} />)}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">{t("No suitable open conference was found for this project.")}</p>
      )}
    </section>
  );
}

export function ConferenceRecommendations() {
  const { t, language } = useI18n();
  const user = useAuthStore((state) => state.user);
  const projects = useProjects({ enabled: Boolean(user) });
  const recommend = useConferenceRecommendations();
  const [projectId, setProjectId] = useState<string>(ALL_PROJECTS);

  const activeProjects = useMemo(
    () => (projects.data ?? []).filter((project) => ["PLANNING", "ACTIVE"].includes(project.status) && !project.archivedAt),
    [projects.data],
  );

  if (!user) {
    return (
      <div className="glass-content rounded-2xl p-6 text-sm">
        <p className="font-semibold">{t("Sign in to get AI submission advice for your projects.")}</p>
        <Button asChild className="mt-3"><Link to="/login">{t("Sign in")}</Link></Button>
      </div>
    );
  }

  const run = () =>
    recommend.mutate({
      projectId: projectId === ALL_PROJECTS ? undefined : projectId,
      locale: language === "vi" ? "vi" : "en",
    });

  return (
    <div className="space-y-4">
      <section className="glass-content space-y-3 rounded-2xl p-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-extrabold"><Sparkles className="h-4 w-4 text-primary" />{t("Where should this research be submitted?")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("AI compares each active project's topic, keywords and research stage with the open calls for papers, then ranks the best fits by topic, ranking and deadline.")}
          </p>
        </div>
        {projects.isLoading ? (
          <Skeleton className="h-10 w-full max-w-md rounded-md" />
        ) : activeProjects.length === 0 ? (
          <div className="text-sm">
            <p className="text-muted-foreground">{t("You have no active project yet.")}</p>
            <Button asChild variant="outline" className="mt-2"><Link to="/projects">{t("Go to projects")}</Link></Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <select aria-label={t("Choose a project")} className={selectClass} value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value={ALL_PROJECTS}>{t("All active projects ({{count}})", { count: Math.min(activeProjects.length, 5) })}</option>
              {activeProjects.map((project) => <option key={project._id} value={project._id}>{project.title}</option>)}
            </select>
            <Button onClick={run} loading={recommend.isPending} loadingText={t("Analyzing...")}>
              <Sparkles className="mr-1.5 h-4 w-4" />{t("Suggest conferences")}
            </Button>
          </div>
        )}
        {activeProjects.length > 5 && projectId === ALL_PROJECTS ? (
          <p className="text-xs text-muted-foreground">{t("Only the 5 most recently updated projects are analyzed at once.")}</p>
        ) : null}
      </section>

      {recommend.isError ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{t("Could not get recommendations. Please try again.")}</p>
      ) : null}

      {recommend.isPending ? (
        <div className="space-y-3">{[0, 1].map((index) => <Skeleton key={index} className="h-56 rounded-2xl" />)}</div>
      ) : recommend.data ? (
        recommend.data.projects.length ? (
          recommend.data.projects.map((result) => <ProjectResult key={result.project.id} result={result} />)
        ) : (
          <p className="text-sm text-muted-foreground">{t("No active project to analyze.")}</p>
        )
      ) : null}
    </div>
  );
}
