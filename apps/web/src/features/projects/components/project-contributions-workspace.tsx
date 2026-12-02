import { Link, useSearchParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { ContributionActivityPanel } from "./contribution-activity";
import { WorkContributionsPanel } from "./work-contributions";
import { ContributionAllocationPanel } from "./contribution-allocation";
import { PersonalContributionEvidencePanel } from "./personal-contribution-evidence-panel";
import { SubmissionReadinessPackage } from "./submission-readiness-package";
import { ResearchContributionsPanel } from "./research-contributions-panel";
import { canLeaveWorkspace } from "./workspace-common";
import { ContributionOverviewPanel } from "./contribution-overview";
import { ContributionIntegrityIssues } from "./contribution-integrity-issues";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { WorkspaceError, WorkspaceLoading } from "./workspace-common";
import "../project-contributions.css";

export function ProjectContributionsWorkspace({ projectId, currentUserId, isOwner, readOnly }: {
  projectId: string; currentUserId: string; isOwner: boolean; readOnly: boolean;
}) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = params.get("contributionId") && [null, "work"].includes(params.get("contributionTab")) ? "declarations" : params.get("contributionTab") ?? "work";
  const section = tab === "integrity" ? "integrity" : ["recognition", "credit", "manuscript", "readiness", "allocation"].includes(tab) ? "credit" : "contributions";
  async function selectTab(nextKey: string, create = false) {
    if (!await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params);
    next.set("contributionTab", nextKey);
    ["contributionId", "newContribution", "memberId", "creditRole"].forEach(key => next.delete(key));
    if (create) next.set("newContribution", "1");
    setParams(next);
  }
  return <div className="contributions-workspace coord-panel" data-no-i18n>
    <header className="coord-heading flex flex-wrap items-start justify-between gap-4"><div><h2>{t("Research Integrity & Contributions")}</h2><p>{t("researchContribution.intro")}</p></div>{!readOnly && section === "contributions" && <Button onClick={() => void selectTab("declarations", true)}>{t("Declare contribution")}</Button>}</header>
    <nav className="contribution-tabs" aria-label={t("Contribution sections")}>
      {[["work", "Contributions", "contributions"], ["integrity", "Research integrity", "integrity"], ["credit", "Credit recognition", "credit"]].map(([key, label, value]) => <button key={key} type="button" aria-current={section === value ? "page" : undefined} onClick={() => void selectTab(key!)}>{t(label!)}</button>)}
    </nav>
    {section === "integrity" ? <><p className="contribution-note">{t("Integrity checks identify information to review, not a certificate of research integrity.")}</p><ContributionIntegrityIssues projectId={projectId} /><SubmissionReadinessPackage key="integrity" section="integrity" projectId={projectId} currentUserId={currentUserId} isOwner={isOwner} readOnly={readOnly} /></> : tab === "overview" ? <ContributionWorkspaceOverview projectId={projectId} /> : section === "credit" ? <div className="space-y-6">
      <ContributionOverviewPanel projectId={projectId} />
      <ResearchContributionsPanel projectId={projectId} manuscript readOnly={readOnly} />
      <section className="border-t pt-4"><h3 className="font-medium">{t("Authorship agreements")}</h3><p className="mt-3 text-sm text-muted-foreground">{t("Authorship is agreed against a manuscript version. CRediT roles do not select or order authors.")}</p><Button asChild variant="outline" className="mt-3"><Link to={`/projects/${encodeURIComponent(projectId)}?tab=manuscripts`}>{t("Open manuscript authorship agreements")}</Link></Button></section>
      {tab === "allocation" && <><p className="contribution-note">{t("researchContribution.legacyHint")}</p><ContributionAllocationPanel projectId={projectId} isOwner={false} readOnly onOpenEvidenceTab={() => void selectTab("work")} /></>}
    </div> : <>
      <nav className="research-contribution-secondary" aria-label={t("researchContribution.more")}>
        {[["work", "Research products"], ["my", "mentorWorkspace.myContributions"], ["declarations", "Declared contributions"], ["pending", "Pending acknowledgements"], ["activity", "researchContribution.activity"]].map(([key,label]) => <button key={key} type="button" aria-current={(tab === key || (key === "my" && tab === "evidence")) ? "page" : undefined} onClick={() => void selectTab(key!)}>{t(label!)}</button>)}
      </nav>
      {tab === "activity" ? <ContributionActivityPanel projectId={projectId} /> : (tab === "my" || tab === "evidence") ? <PersonalContributionEvidencePanel projectId={projectId} /> : ["declarations", "pending"].includes(tab) ? <WorkContributionsPanel key={`${tab}:${params.get("newContribution") ?? ""}`} projectId={projectId} currentUserId={currentUserId} readOnly={readOnly} showCreateAction={false} initialFilter={tab === "pending" ? "PENDING" : "TEAM"} initialCreate={params.get("newContribution") === "1"} /> : <ResearchContributionsPanel projectId={projectId} readOnly={readOnly} />}
    </>}
  </div>;
}

function ContributionWorkspaceOverview({ projectId }: { projectId: string }) {
  const { t, language } = useI18n();
  const [params] = useSearchParams();
  const destination = (tab: string) => { const next = new URLSearchParams(params); next.set("tab", "contributions"); next.set("contributionTab", tab); next.delete("contributionId"); return `?${next}`; };
  const work = useWorkspaceResource(projectId, "research-contributions", () => contributionsApi.research(projectId, { page: 1, pageSize: 5, grouped: "true" }), { page: 1, pageSize: 5, grouped: "true" });
  const summary = useWorkspaceResource(projectId, "contribution-summary", () => contributionsApi.summary(projectId));
  if (work.isLoading || summary.isLoading) return <WorkspaceLoading />;
  if (work.isError || summary.isError) return <WorkspaceError error={work.error ?? summary.error} retry={() => { void work.refetch(); void summary.refetch(); }} />;
  const counts = [[work.data?.total ?? 0, "Recorded research work", "work"], [summary.data?.independentlyAcknowledged ?? 0, "Independently acknowledged", "declarations"], [summary.data?.pendingForViewer ?? 0, "Pending acknowledgements", "pending"]] as const;
  return <section className="space-y-5">
    <p className="contribution-note">{t("Recorded actions identify their actors, not authorship or independent verification.")}</p>
    {!!work.data?.total && <ul className="contribution-overview-links">{counts.filter(([count]) => count > 0).map(([count, label, tab]) => <li key={tab}><Link to={destination(tab)}><strong>{count}</strong> {t(label)}</Link></li>)}</ul>}
    {!work.data?.items.length ? <p className="contribution-empty">{t("No recorded research activity yet. Research work appears here automatically; declare only external or missing work.")}</p> : <><h3 className="font-semibold">{t("Recent research work")}</h3><ul className="divide-y">{work.data.items.map(record => <li key={record.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3"><div><strong className="font-medium">{record.actor.name}</strong><p className="text-sm text-muted-foreground">{record.description || t("Recorded research work")}</p></div><time className="text-xs text-muted-foreground" dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleDateString(language)}</time></li>)}</ul></>}
  </section>;
}
