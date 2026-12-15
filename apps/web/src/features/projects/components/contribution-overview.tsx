import { creditRoleMetadata } from "@trend/shared-types";
import { Award } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";

export function ContributionOverviewPanel({ projectId, onOpenWork }: { projectId: string; onOpenWork?: () => void }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const query = useWorkspaceResource(projectId, "contribution-overview", () => contributionsApi.overview(projectId));
  if (query.isLoading) return <WorkspaceLoading />;
  if (query.isError) return <WorkspaceError error={query.error} retry={() => void query.refetch()} />;
  const people = query.data?.people ?? [];

  return (
    <section className="rounded-xl border border-border/80 bg-card overflow-hidden" aria-label={t("Credit recognition")}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Award className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">{t("Research contribution overview")}</h3>
            <p className="text-xs text-muted-foreground">
              {isVi
                ? "Tổng hợp vai trò CRediT theo từng thành viên từ các bản khai đóng góp trong dự án."
                : "CRediT roles aggregated per contributor from recorded declarations in this project."}
            </p>
          </div>
        </div>
        {people.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              {t("contributionFlow.independent")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/45" aria-hidden="true" />
              {t("contributionFlow.declared")}
            </span>
          </div>
        )}
      </header>

      <div className="p-4 sm:p-5">
        {!people.length ? (
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-lg border border-dashed border-border bg-muted/15 px-5 py-8 text-center">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
              <Award className="h-4 w-4" />
            </span>
            <p className="max-w-md text-xs sm:text-sm text-muted-foreground">{t("No declared research roles yet.")}</p>
            {onOpenWork && (
              <Button type="button" size="sm" variant="outline" className="mt-1 h-8 text-xs" onClick={onOpenWork}>
                {isVi ? "Đi tới Đóng góp để ghi nhận" : "Go to Contributions"}
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border/70">
            {people.map(person => (
              <li key={person.userId} className="grid items-start gap-2.5 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(11rem,1fr)_minmax(0,3fr)] sm:gap-5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-[11px] font-semibold text-foreground/85"
                  >
                    {person.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}
                  </span>
                  <h4 className="min-w-0 break-words text-sm font-medium text-foreground">{person.name}</h4>
                </div>
                <ul className="min-w-0 flex flex-wrap gap-1.5">
                  {person.declaredRoles.map(role => {
                    const metadata = creditRoleMetadata[role];
                    const label = language === "vi" ? metadata.nameVi : metadata.name;
                    const confirmed = person.independentlyAcknowledgedRoles.includes(role);
                    return (
                      <li
                        key={role}
                        className={`inline-flex flex-wrap items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors ${
                          confirmed
                            ? "border-emerald-500/30 bg-emerald-500/[0.06]"
                            : "border-border bg-muted/25"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${confirmed ? "bg-emerald-500" : "bg-muted-foreground/45"}`}
                        />
                        <Link
                          className="font-medium text-foreground underline-offset-2 hover:text-primary hover:underline"
                          to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations", memberId: person.userId, creditRole: role })}
                          aria-label={t("contributionFlow.roleWork", { role: label })}
                        >
                          {label}
                        </Link>
                        <span className={`text-[11px] ${confirmed ? "font-medium text-emerald-700 dark:text-emerald-300" : "text-muted-foreground"}`}>
                          · {t(confirmed ? "contributionFlow.independent" : "contributionFlow.declared")}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
