import { Link } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { projectSectionHref, WorkspaceError, WorkspaceLoading } from "./workspace-common";

/** Highlights disputed or clarification-needed contribution declarations in a compact flat list. */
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

  const work = issues.data?.items ?? [];
  const workTotal = issues.data?.total ?? work.length;

  if (hideWhenClear) {
    if (issues.isLoading || issues.isError || workTotal === 0) return null;
  } else {
    if (issues.isLoading) return <WorkspaceLoading />;
    if (issues.isError) return <WorkspaceError error={issues.error} retry={() => { void issues.refetch(); }} />;
  }

  if (workTotal === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.04] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <p className="text-[13px] text-foreground/90">{t("contributionFlow.noIssues")}</p>
        </div>
        <Link
          className="text-xs font-medium text-primary hover:underline underline-offset-4 shrink-0"
          to={projectSectionHref(projectId, "contributions", { contributionTab: "work" })}
        >
          {isVi ? "Xem đóng góp →" : "View contributions →"}
        </Link>
      </div>
    );
  }

  return (
    <section
      aria-label={isVi ? "Bản khai đóng góp cần xem xét" : "Contributions needing review"}
      className="rounded-lg border border-amber-500/25 bg-card overflow-hidden"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-amber-500/[0.05] px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <h3 className="text-[13px] font-semibold text-foreground">
            {isVi ? "Cần xem xét" : "Needs review"}
          </h3>
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-amber-500/15 px-1.5 text-[11px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">
            {workTotal}
          </span>
          <span className="hidden truncate text-xs text-muted-foreground sm:inline">
            · {isVi ? "Bản khai đang tranh chấp hoặc cần làm rõ" : "Disputed or awaiting clarification"}
          </span>
        </div>
        {workTotal > work.length && (
          <Link
            className="text-xs font-medium text-primary hover:underline underline-offset-4 shrink-0"
            to={projectSectionHref(projectId, "contributions", { contributionTab: "declarations" })}
          >
            {isVi ? `Xem tất cả (${workTotal}) →` : `View all (${workTotal}) →`}
          </Link>
        )}
      </header>

      <ul className="divide-y divide-border/60">
        {work.map(item => {
          const isDisputed = item.status === "DISPUTED";
          const participants = item.participants.map(person => person.name).join(", ");
          const href = projectSectionHref(projectId, "contributions", {
            contributionTab: hideWhenClear ? "work" : "integrity",
            contributionId: item.id,
          });
          return (
            <li key={item.id}>
              <Link
                to={href}
                className="group flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="truncate text-[13.5px] font-medium text-foreground group-hover:text-primary transition-colors">
                    {item.title}
                  </p>
                  {participants ? (
                    <p className="truncate text-xs text-muted-foreground">{participants}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <Badge
                    variant="outline"
                    className={
                      isDisputed
                        ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[11px] font-medium"
                        : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px] font-medium"
                    }
                  >
                    {t(isDisputed ? "recognition.state.DISPUTED" : "recognition.state.NEEDS_CLARIFICATION")}
                  </Badge>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                    <span className="hidden sm:inline">{isVi ? "Xem xét" : "Review"}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
