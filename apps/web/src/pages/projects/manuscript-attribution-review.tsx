import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { ManuscriptAttributionDialog } from "@/features/manuscripts/components/manuscript-attribution-dialog";
import { manuscriptsApi } from "@/features/manuscripts/manuscripts.api";
import { useI18n } from "@/i18n";

export function ManuscriptAttributionReviewPage() {
  const { projectId = "", id = "", snapshotId = "" } = useParams();
  const { t } = useI18n();
  const fromMentor = useLocation().state?.fromMentorOverview === true;

  const checkQuery = useQuery({
    queryKey: ["manuscript-attribution-check", projectId, id, snapshotId, "current"],
    queryFn: () => manuscriptsApi.attributionCheck(projectId, id, snapshotId),
    enabled: Boolean(projectId && id && snapshotId),
    retry: false,
  });

  if (checkQuery.data?.viewerCanManage) {
    return (
      <Navigate
        replace
        to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(id)}/integrity?snapshot=${encodeURIComponent(snapshotId)}`}
      />
    );
  }

  return (
    <main data-no-i18n className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-3">
        <Link
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          to={fromMentor ? "/mentor-workspace?view=overview" : "/notifications"}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t(fromMentor ? "mentorWorkspace.dashboardTitle" : "Notifications")}
        </Link>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {t("Manuscript Attribution Check")}
            </h1>
          </div>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {t("Review only the manuscript version and attribution shared with you. Project membership is not required.")}
          </p>
        </div>
      </div>

      <ManuscriptAttributionDialog
        key={snapshotId}
        inline
        projectId={projectId}
        manuscriptId={id}
        snapshotId={snapshotId}
        snapshotLabel=""
        sourceVersion={0}
        canWrite={false}
      />
    </main>
  );
}
