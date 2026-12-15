import { Link, useSearchParams } from "react-router-dom";
import { Activity, Award, ChevronDown, ClipboardList, FileText, History, MoreHorizontal, Plus, ShieldCheck, Users } from "lucide-react";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContributionActivityPanel } from "./contribution-activity";
import { ContributionAllocationPanel } from "./contribution-allocation";
import { PersonalContributionEvidencePanel } from "./personal-contribution-evidence-panel";
import { SubmissionReadinessPackage } from "./submission-readiness-package";
import { ResearchContributionsPanel } from "./research-contributions-panel";
import { canLeaveWorkspace } from "./workspace-common";
import { ContributionOverviewPanel } from "./contribution-overview";
import { ContributionIntegrityIssues } from "./contribution-integrity-issues";
import { UnifiedContributionList } from "./unified-contribution-list";
import "../project-contributions.css";

export function ProjectContributionsWorkspace({ projectId, currentUserId, isOwner, readOnly }: {
  projectId: string; currentUserId: string; isOwner: boolean; readOnly: boolean;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = params.get("contributionTab") ?? "work";
  const section = ["integrity", "readiness"].includes(tab) ? "integrity" : ["recognition", "credit", "manuscript", "allocation"].includes(tab) ? "credit" : "work";
  const history = ["activity", "history"].includes(tab);
  const projectPath = "/projects/" + encodeURIComponent(projectId);

  async function selectTab(nextKey: string, create = false) {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params);
    next.set("contributionTab", nextKey);
    ["contributionId", "newContribution", "editContribution", "memberId", "creditRole", "contributionOrigin", "artifactKind", "artifactId"].forEach(key => next.delete(key));
    if (create) next.set("newContribution", "1");
    setParams(next);
  }

  const tabIcons = { work: ClipboardList, credit: Award, integrity: ShieldCheck } as const;

  return <div className="contributions-workspace coord-panel" data-no-i18n>
    <header className="coord-heading flex flex-wrap items-start justify-between gap-3">
      <div><h2>{t("researchContribution.research")}</h2><p>{t("contributionFlow.intro")}</p></div>
      <div className="flex items-center gap-2">
        {!readOnly && section === "work" && <Button onClick={() => void selectTab(history ? "work" : tab, true)}><Plus className="h-4 w-4" aria-hidden="true" />{t("contributionFlow.create")}</Button>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="icon" className="h-9 w-9" aria-label={t("contributionFlow.moreViews")}>
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("researchContribution.more")}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void selectTab("activity")}>
              <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{t("researchContribution.activity")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void selectTab("history")}>
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{t("contributionFlow.personalHistory")}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
    <nav className="contribution-tabs" aria-label={t("Contribution sections")}>
      {([["work", "Contributions"], ["credit", "Credit recognition"], ["integrity", "Research integrity"]] as const).map(([key, label]) => {
        const Icon = tabIcons[key];
        return (
          <button key={key} type="button" aria-current={section === key ? "page" : undefined} onClick={() => void selectTab(key)}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t(label)}</span>
          </button>
        );
      })}
    </nav>
    {section === "integrity" ? <div className="space-y-5">
      <ContributionIntegrityIssues projectId={projectId} />
      <section className="rounded-xl border border-border/80 bg-card overflow-hidden">
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-3 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">{t("contributionFlow.projectChecks")}</h3>
            <p className="text-xs text-muted-foreground">{t("Integrity checks identify information to review, not a certificate of research integrity.")}</p>
          </div>
        </header>
        <div className="p-4 sm:p-5">
          <SubmissionReadinessPackage section="integrity" projectId={projectId} currentUserId={currentUserId} isOwner={isOwner} readOnly={readOnly} />
        </div>
      </section>
    </div> : section === "credit" ? <div className="space-y-5">
      <ContributionOverviewPanel projectId={projectId} onOpenWork={() => void selectTab("work")} />
      <details className="contribution-disclosure-card group rounded-xl border border-border/80 bg-card overflow-hidden" open={tab === "manuscript" ? true : undefined}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-muted/20 px-4 py-3 transition-colors hover:bg-muted/35 sm:px-5">
          <span className="flex min-w-0 items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">{t("researchContribution.manuscriptTab")}</span>
              <span className="block text-xs font-normal text-muted-foreground">{t("contributionFlow.intro")}</span>
            </span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-t border-border/70 p-4 sm:p-5"><ResearchContributionsPanel projectId={projectId} manuscript readOnly={readOnly} /></div>
      </details>
      <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-border/80 bg-card px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <Users className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">{t("Authorship agreements")}</h3>
            <p className="text-xs text-muted-foreground">{t("contributionFlow.authorship")}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild size="sm" variant="outline" className="h-8 text-xs">
            <Link to={projectPath + "?tab=manuscripts"}>{t("Open manuscript authorship agreements")}</Link>
          </Button>
          {tab !== "allocation" && (
            <Link className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" to={projectPath + "?tab=contributions&contributionTab=allocation"}>
              {t("researchContribution.legacyHistory")}
            </Link>
          )}
        </div>
      </section>
      {tab === "allocation" && <ContributionAllocationPanel projectId={projectId} isOwner={false} readOnly onOpenEvidenceTab={() => void selectTab("work")} />}
    </div> : history ? <div className="space-y-4">
      <Button type="button" variant="outline" size="sm" onClick={() => void selectTab("work")}>{t("contributionFlow.backToWork")}</Button>
      {tab === "activity" ? <ContributionActivityPanel projectId={projectId} /> : <PersonalContributionEvidencePanel projectId={projectId} />}
    </div> : <UnifiedContributionList key={projectId} projectId={projectId} currentUserId={currentUserId} readOnly={readOnly} />}
  </div>;
}
