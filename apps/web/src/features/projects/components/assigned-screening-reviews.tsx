import { useState } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import { screeningApi } from "../api/screening.api";
import { useResearchResource } from "../hooks/use-project-research";
import { screeningWorkLink } from "../my-work-model";
import { WorkspaceError, WorkspacePager } from "./workspace-common";

export function AssignedScreeningReviews({ projectId }: { projectId: string }) {
  const { t, language } = useI18n();
  const [page, setPage] = useState(1);
  const query = useResearchResource(projectId, ["screening-assigned-reviews", page],
    () => screeningApi.assignedReviews(projectId, page), true, () => true, 15000);

  if (!query.isError && (!query.data || (!query.data.items.length && page === 1))) return null;

  const deadlineFormat = new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" });
  return (
    <section className="mb-4 rounded-lg border bg-card px-3 py-2.5 sm:px-4" aria-label={t("Assigned paper reviews")}>
      <h3 className="text-sm font-semibold text-foreground">{t("Assigned paper reviews")}</h3>
      {query.isError ? <WorkspaceError error={query.error} retry={() => void query.refetch()} /> : (
        <>
          <ul className="mt-1 divide-y">
            {query.data?.items.map(item => (
              <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <Link to={screeningWorkLink(projectId, item, "review")} className="min-w-0 flex-[1_1_16rem] break-words font-medium text-primary hover:underline">
                  {item.title}
                </Link>
                <span className="min-w-0 break-words text-xs text-muted-foreground">{item.assigneeName}</span>
                {item.dueAt && (
                  <time dateTime={item.dueAt} className="text-xs tabular-nums text-muted-foreground">
                    {t("Review deadline")} · {deadlineFormat.format(new Date(item.dueAt))}
                  </time>
                )}
              </li>
            ))}
          </ul>
          <WorkspacePager data={query.data} page={page} onPage={setPage} />
        </>
      )}
    </section>
  );
}
