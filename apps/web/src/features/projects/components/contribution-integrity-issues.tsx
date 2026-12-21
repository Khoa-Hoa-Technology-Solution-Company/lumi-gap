import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { projectsApi } from "../api/projects.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";

/** Uses the existing work and case permissions for summaries and destinations. */
export function ContributionIntegrityIssues({ projectId, hideWhenClear = false }: { projectId: string; hideWhenClear?: boolean }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const issues = useWorkspaceResource(projectId, "contribution-integrity-issues", async () => {
    const [disputed, clarification] = await Promise.all([
      contributionsApi.work(projectId, { status: "DISPUTED", page: 1, pageSize: 5 }),
      contributionsApi.work(projectId, { status: "NEEDS_CHANGES", page: 1, pageSize: 5 }),
    ]);
    const items = [...disputed.items, ...clarification.items];
    const total = (typeof disputed.total === "number" ? disputed.total : disputed.items.length)
      + (typeof clarification.total === "number" ? clarification.total : clarification.items.length);
    return { items, total };
  });
  const cases = useWorkspaceResource(projectId, "contribution-integrity-cases", () => projectsApi.integrityCases(projectId));
  const work = issues.data?.items ?? [];
  const workTotal = issues.data?.total ?? work.length;
  const openCases = (cases.data ?? []).filter(item =>
    item.kind !== "DATA_LEAK_INCIDENT" && !["CLOSED", "RESOLVED"].includes(item.status),
  );
  if (hideWhenClear) {
    if (issues.isLoading || cases.isLoading || issues.isError || cases.isError) return null;
  } else {
    if (issues.isLoading || cases.isLoading) return <WorkspaceLoading />;
    if (issues.isError || cases.isError) return <WorkspaceError error={issues.error ?? cases.error} retry={() => { void issues.refetch(); void cases.refetch(); }} />;
  }

  const totalOpen = workTotal + openCases.length;
  if (hideWhenClear && totalOpen === 0) return null;

  return (
    <section className="rounded-xl border border-border/80 bg-card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          {totalOpen > 0 ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">{t("Contribution issues to review")}</h3>
            <p className="text-xs text-muted-foreground">
              {isVi
                ? "Các bản khai đang tranh chấp, cần làm rõ hoặc hồ sơ liêm chính đang mở."
                : "Disputed declarations, clarification requests, and open formal integrity cases."}
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className={
            totalOpen > 0
              ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px] font-medium"
              : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium"
          }
        >
          {totalOpen > 0
            ? (isVi ? `${totalOpen} cần xem xét` : `${totalOpen} to review`)
            : (isVi ? "Không có vấn đề mở" : "All clear")}
        </Badge>
      </header>

      <div className="p-4 sm:p-5 space-y-4">
        {totalOpen === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <p className="text-xs sm:text-sm text-foreground/90">{t("contributionFlow.noIssues")}</p>
            </div>
            <Link
              className="text-xs font-medium text-primary hover:underline underline-offset-2 shrink-0"
              to={projectSectionHref(projectId, "contributions", { contributionTab: "work" })}
            >
              {isVi ? "Xem danh sách Đóng góp →" : "View Contributions →"}
            </Link>
          </div>
        )}

        {work.length > 0 && (
          <ul className="divide-y divide-border/70 rounded-lg border border-border/70 bg-background">
            {work.map(item => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="break-words text-sm font-medium text-foreground">{item.title}</strong>
                    <Badge
                      variant="outline"
                      className={
                        item.status === "DISPUTED"
                          ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px]"
                          : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px]"
                      }
                    >
                      {t(item.status === "DISPUTED" ? "recognition.state.DISPUTED" : "recognition.state.NEEDS_CLARIFICATION")}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{item.participants.map(person => person.name).join(", ")}</p>
                </div>
                <Button asChild size="sm" variant="outline" className="h-8 text-xs shrink-0">
                  <Link to={projectSectionHref(projectId, "contributions", { contributionTab: hideWhenClear ? "work" : "integrity", contributionId: item.id })}>
                    {t("View contribution evidence")}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {workTotal > work.length && (
          <div className="flex justify-end">
            <Link
              className="text-xs font-medium text-primary hover:underline underline-offset-2"
              to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations" })}
            >
              {isVi ? `Xem toàn bộ ${workTotal} bản khai cần rà soát →` : `View all ${workTotal} declarations to review →`}
            </Link>
          </div>
        )}

        {openCases.length > 0 && (
          <section className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("contributionFlow.formalCases")}</h4>
            <ul className="divide-y divide-border/70 rounded-lg border border-border/70 bg-background">
              {openCases.map(item => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3">
                  <div className="min-w-0 space-y-0.5">
                    <strong className="break-words text-sm font-medium text-foreground">{item.title}</strong>
                    <p className="text-xs text-muted-foreground">{t(item.status)}{item.respondent ? " · " + item.respondent.name : ""}</p>
                  </div>
                  <Button asChild size="sm" variant="outline" className="h-8 text-xs shrink-0">
                    <Link to={projectSectionHref(projectId, "members", { team: "settings", section: "audit" }) + "#integrity-case-" + encodeURIComponent(item.id)}>
                      {t("contributionFlow.openCase")}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}
