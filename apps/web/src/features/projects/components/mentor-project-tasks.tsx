import { ArrowUpRight } from "lucide-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import type { MentorWorkQuery } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { Button } from "@/components/ui/button";
import { useMentorWorkspace } from "../hooks/use-mentor-workspace";
import { MentorWorkQueue, MentorQueueLoading } from "./mentor-work-queue";
import { DiscussionDetail } from "./workspace-discussions";
import { mentorWorkspaceDestination, readMentorWorkFilters, writeMentorWorkFilters } from "../utils/mentor-workspace-navigation";

export function MentorProjectTasks({ projectId, readOnly = false }: { projectId: string; readOnly?: boolean }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const filters = readMentorWorkFilters(params);
  const setFilters = (next: MentorWorkQuery) => setParams(current => writeMentorWorkFilters(current, next));
  const selected = params.get("workItem");
  const discussion = params.get("discussion");
  const query = useMentorWorkspace({ ...filters, projectId, ...(selected ? { item: selected, status: "ALL", page: 1 } : {}) }, !discussion);
  const item = query.data?.items.find(row => row.id === selected);
  const close = () => setParams(current => { const next = new URLSearchParams(current); next.delete("workItem"); next.delete("discussion"); return next; });

  return (
    <div className="coord-tasks mentor-project-work space-y-4" data-no-i18n>
      <div className="mentor-project-work-header">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            {t("mentorWorkspace.projectWork")}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("mentorWorkspace.projectWorkHint")}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm" className="h-8 shrink-0 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground">
          <Link to="/mentor-workspace?view=work">
            <span>{t("mentorWorkspace.viewAllWork")}</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </Button>
      </div>

      {discussion ? (
        <DiscussionDetail projectId={projectId} selected={discussion} readOnly={readOnly} owner={false} mentor onClose={close} onSaved={() => undefined} onRecordDecision={() => undefined} />
      ) : selected ? (
        <section className="mentor-task-detail">
          <Button variant="outline" size="sm" onClick={close}>{t("mentorWorkspace.backWork")}</Button>
          {query.isLoading ? (
            <MentorQueueLoading />
          ) : query.isError || !item ? (
            <p role="status">{t("mentorWorkspace.unavailable")}</p>
          ) : (
            <>
              <h2 className="mt-5 text-xl font-semibold">{item.title}</h2>
              <p>{item.description}</p>
              <p>{item.sender} · {t(`mentorWorkspace.status.${item.status}`)}</p>
              {item.accessIssue && (
                <div role="status" className="mt-4 rounded-md border bg-muted/30 p-4 text-sm">
                  <strong>{t("mentorWorkspace.sharingRequired")}</strong>
                  <p>{t("mentorWorkspace.manuscriptNotShared")}</p>
                  <p>{t("mentorWorkspace.sharingInstructions")}</p>
                </div>
              )}
              {(item.href.includes("view=resources") || item.href.startsWith("/submissions/") || item.href.startsWith("/reviews/") || item.href.startsWith("/review-requests/") || (item.accessIssue && item.canContactTeam)) && (
                <Button asChild className="mt-4">
                  <Link to={pathname === "/mentor-workspace" ? mentorWorkspaceDestination(item.href) : item.href}>
                    {t(item.accessIssue ? "mentorWorkspace.contactTeam" : item.href.includes("view=resources") ? "mentorWorkspace.sharedResources" : item.kind === "TASK" ? "mentorWorkspace.openManuscript" : "Open review workspace")}
                  </Link>
                </Button>
              )}
            </>
          )}
        </section>
      ) : (
        <MentorWorkQueue
          projectOnly
          data={query.data}
          query={filters}
          onChange={setFilters}
          loading={query.isLoading}
          fetching={query.isFetching}
          error={query.error}
          retry={() => void query.refetch()}
        />
      )}
    </div>
  );
}
