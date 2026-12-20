import { Link, useSearchParams } from "react-router-dom";
import { Activity, ArrowLeft, Award, ClipboardList, FileText, History, MoreHorizontal, Plus, ShieldCheck } from "lucide-react";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContributionActivityPanel } from "./contribution-activity";
import { ContributionAllocationPanel } from "./contribution-allocation";
import { PersonalContributionEvidencePanel } from "./personal-contribution-evidence-panel";
import { SubmissionReadinessPackage } from "./submission-readiness-package";
import { ResearchContributionsPanel } from "./research-contributions-panel";
import { canLeaveWorkspace } from "./workspace-common";
import { ContributionOverviewPanel } from "./contribution-overview";
import { ContributionIntegrityIssues } from "./contribution-integrity-issues";
import { UnifiedContributionList } from "./unified-contribution-list";
import { ContributionEditor } from "./work-contributions";
import "../project-contributions.css";

export function ProjectContributionsWorkspace({ projectId, currentUserId, isOwner, readOnly }: {
  projectId: string; currentUserId: string; isOwner: boolean; readOnly: boolean;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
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

  const creditCreateOpen = section === "credit" && !readOnly && params.get("newContribution") === "1";

  function closeCreditEditor() {
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete("newContribution");
      return next;
    }, { replace: true });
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
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("researchContribution.more")}</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => void selectTab("activity")}>
              <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{t("researchContribution.activity")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void selectTab("manuscript")}>
              <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{t("researchContribution.manuscriptTab")}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void selectTab("history")}>
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{t("contributionFlow.personalHistory")}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void selectTab("allocation")}>
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>{t("researchContribution.legacyHistory")}</span>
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
    </div> : section === "credit" ? (
      tab === "manuscript" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => void selectTab("credit")}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isVi ? "Quay lại Ghi nhận công lao" : "Back to Credit recognition"}</span>
            </Button>
          </div>
          <ResearchContributionsPanel projectId={projectId} manuscript readOnly={readOnly} />
        </div>
      ) : tab === "allocation" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => void selectTab("credit")}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isVi ? "Quay lại Ghi nhận công lao" : "Back to Credit recognition"}</span>
            </Button>
          </div>
          <ContributionAllocationPanel projectId={projectId} isOwner={false} readOnly onOpenEvidenceTab={() => void selectTab("work")} />
        </div>
      ) : (
        <div className="space-y-4">
          <ContributionOverviewPanel
            projectId={projectId}
            readOnly={readOnly}
            onOpenWork={() => void selectTab("work")}
            onCreateContribution={!readOnly ? () => void selectTab(tab, true) : undefined}
          />
          {creditCreateOpen && (
            <ContributionEditor
              projectId={projectId}
              currentUserId={currentUserId}
              readOnly={readOnly}
              close={closeCreditEditor}
              saved={() => closeCreditEditor()}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
            <span>{t("contributionFlow.authorship")}</span>
            <Link
              className="shrink-0 font-medium text-primary underline-offset-2 hover:underline"
              to={projectPath + "?tab=manuscripts"}
            >
              {t("Open manuscript authorship agreements")} →
            </Link>
          </div>
        </div>
      )
    ) : history ? <div className="space-y-4">
      <Button type="button" variant="outline" size="sm" onClick={() => void selectTab("work")}>{t("contributionFlow.backToWork")}</Button>
      {tab === "activity" ? <ContributionActivityPanel projectId={projectId} /> : <PersonalContributionEvidencePanel projectId={projectId} />}
    </div> : <UnifiedContributionList key={projectId} projectId={projectId} currentUserId={currentUserId} readOnly={readOnly} />}
  </div>;
}
