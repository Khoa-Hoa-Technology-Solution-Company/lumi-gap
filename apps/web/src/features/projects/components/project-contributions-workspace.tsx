import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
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

  return <div className="contributions-workspace coord-panel" data-no-i18n>
    <header className="coord-heading flex flex-wrap items-start justify-between gap-3">
      <div><h2>{t("researchContribution.research")}</h2><p>{t("contributionFlow.intro")}</p></div>
      {!readOnly && section === "work" && <Button onClick={() => void selectTab(history ? "work" : tab, true)}><Plus className="h-4 w-4" aria-hidden="true" />{t("contributionFlow.create")}</Button>}
    </header>
    <nav className="contribution-tabs" aria-label={t("Contribution sections")}>
      {([["work", "Contributions"], ["credit", "Credit recognition"], ["integrity", "Research integrity"]] as const).map(([key, label]) =>
        <button key={key} type="button" aria-current={section === key ? "page" : undefined} onClick={() => void selectTab(key)}>{t(label)}</button>
      )}
    </nav>
    {section === "integrity" ? <div className="space-y-4">
      <ContributionIntegrityIssues projectId={projectId} />
      <details className="contribution-feed-extra border-t pt-3" open={tab === "readiness" ? true : undefined}>
        <summary>{t("contributionFlow.projectChecks")}</summary>
        <div className="pt-4"><SubmissionReadinessPackage section="integrity" projectId={projectId} currentUserId={currentUserId} isOwner={isOwner} readOnly={readOnly} /></div>
      </details>
    </div> : section === "credit" ? <div className="space-y-5">
      <ContributionOverviewPanel projectId={projectId} />
      <details className="contribution-feed-extra border-t pt-3" open={tab === "manuscript" ? true : undefined}>
        <summary>{t("researchContribution.manuscriptTab")}</summary>
        <div className="pt-3"><ResearchContributionsPanel projectId={projectId} manuscript readOnly={readOnly} /></div>
      </details>
      <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t pt-4">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold">{t("Authorship agreements")}</h3>
          <p className="text-xs text-muted-foreground">{t("contributionFlow.authorship")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link className="coord-inline-link" to={projectPath + "?tab=manuscripts"}>{t("Open manuscript authorship agreements")}</Link>
          {tab !== "allocation" && <Link className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" to={projectPath + "?tab=contributions&contributionTab=allocation"}>{t("researchContribution.legacyHistory")}</Link>}
        </div>
      </section>
      {tab === "allocation" && <ContributionAllocationPanel projectId={projectId} isOwner={false} readOnly onOpenEvidenceTab={() => void selectTab("work")} />}
    </div> : history ? <div className="space-y-4">
      <Button type="button" variant="outline" size="sm" onClick={() => void selectTab("work")}>{t("contributionFlow.backToWork")}</Button>
      {tab === "activity" ? <ContributionActivityPanel projectId={projectId} /> : <PersonalContributionEvidencePanel projectId={projectId} />}
    </div> : <UnifiedContributionList key={projectId} projectId={projectId} currentUserId={currentUserId} readOnly={readOnly} />}
  </div>;
}
