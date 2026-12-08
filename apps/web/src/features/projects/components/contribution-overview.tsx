import { creditRoleMetadata } from "@trend/shared-types";
import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";

export function ContributionOverviewPanel({ projectId }: { projectId: string }) {
  const { t, language } = useI18n();
  const query = useWorkspaceResource(projectId, "contribution-overview", () => contributionsApi.overview(projectId));
  if (query.isLoading) return <WorkspaceLoading />;
  if (query.isError) return <WorkspaceError error={query.error} retry={() => void query.refetch()} />;
  const people = query.data?.people ?? [];
  return <section className="space-y-3" aria-label={t("Credit recognition")}>
    <h3 className="font-semibold">{t("Research contribution overview")}</h3>
    {!people.length ? <p className="contribution-empty">{t("No declared research roles yet.")}</p> : (
      <ul className="divide-y border-y">
        {people.map(person => <li key={person.userId} className="grid gap-2 py-3 sm:grid-cols-[minmax(10rem,1fr)_minmax(0,3fr)] sm:gap-5">
          <h4 className="min-w-0 break-words font-medium">{person.name}</h4>
          <ul className="min-w-0 flex flex-wrap gap-2">
            {person.declaredRoles.map(role => {
              const metadata = creditRoleMetadata[role];
              const label = language === "vi" ? metadata.nameVi : metadata.name;
              const confirmed = person.independentlyAcknowledgedRoles.includes(role);
              return <li key={role} className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-1 text-sm">
                <Link className="font-medium text-foreground underline-offset-2 hover:text-primary hover:underline" to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations", memberId: person.userId, creditRole: role })}
                  aria-label={t("contributionFlow.roleWork", { role: label })}>{label}</Link>
                <span className={`text-[11px] ${confirmed ? "font-medium text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}`}>· {t(confirmed ? "contributionFlow.independent" : "contributionFlow.declared")}</span>
              </li>;
            })}
          </ul>
        </li>)}
      </ul>
    )}
  </section>;
}
