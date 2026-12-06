import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { projectsApi } from "../api/projects.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";

/** Uses the existing work and case permissions for summaries and destinations. */
export function ContributionIntegrityIssues({ projectId }: { projectId: string }) {
  const { t } = useI18n();
  const issues = useWorkspaceResource(projectId, "contribution-integrity-issues", async () => {
    const [disputed, clarification] = await Promise.all([
      contributionsApi.work(projectId, { status: "DISPUTED", page: 1, pageSize: 5 }),
      contributionsApi.work(projectId, { status: "NEEDS_CHANGES", page: 1, pageSize: 5 }),
    ]);
    return [...disputed.items, ...clarification.items];
  });
  const cases = useWorkspaceResource(projectId, "contribution-integrity-cases", () => projectsApi.integrityCases(projectId));
  const work = issues.data ?? [];
  const openCases = (cases.data ?? []).filter(item =>
    item.kind !== "DATA_LEAK_INCIDENT" && !["CLOSED", "RESOLVED"].includes(item.status),
  );
  if (issues.isLoading || cases.isLoading) return <WorkspaceLoading />;
  if (issues.isError || cases.isError) return <WorkspaceError error={issues.error ?? cases.error} retry={() => { void issues.refetch(); void cases.refetch(); }} />;

  return <section className="space-y-3 pb-2">
    <h3 className="font-semibold">{t("Contribution issues to review")}</h3>
    {!work.length && !openCases.length && <p className="text-sm text-muted-foreground">{t("contributionFlow.noIssues")}</p>}
    {work.length > 0 && <ul className="divide-y border-y">
      {work.map(item => <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
        <div className="min-w-0">
          <strong className="break-words font-medium">{item.title}</strong>
          <p className="text-xs text-muted-foreground">{t(item.status === "DISPUTED" ? "recognition.state.DISPUTED" : "recognition.state.NEEDS_CLARIFICATION")} · {item.participants.map(person => person.name).join(", ")}</p>
        </div>
        <Link className="coord-inline-link text-sm" to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations", contributionId: item.id })}>
          {t("View contribution evidence")}
        </Link>
      </li>)}
    </ul>}
    {openCases.length > 0 && <section className="space-y-2">
      <h4 className="text-sm font-semibold">{t("contributionFlow.formalCases")}</h4>
      <ul className="divide-y border-y">
        {openCases.map(item => <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
          <div className="min-w-0">
            <strong className="break-words font-medium">{item.title}</strong>
            <p className="text-xs text-muted-foreground">{t(item.status)}{item.respondent ? " · " + item.respondent.name : ""}</p>
          </div>
          <Link className="coord-inline-link text-sm"
            to={projectSectionHref(projectId, "members", { team: "settings", section: "audit" }) + "#integrity-case-" + encodeURIComponent(item.id)}>
            {t("contributionFlow.openCase")}
          </Link>
        </li>)}
      </ul>
    </section>}
  </section>;
}
