import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Link } from "react-router-dom";
import { Check, Link2 } from "lucide-react";
import { creditRoleMetadata, type ManuscriptAttributionCheckView, type ManuscriptAttributionWorkRecord } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "../manuscripts.api";

export function AttributionWorkRecords({ projectId, check }: { projectId: string; check: ManuscriptAttributionCheckView }) {
  const { language, t } = useI18n();
  const vi = language === "vi";
  const queryClient = useQueryClient();
  const { manuscriptId, snapshotId, workContributionRecords } = check;
  const linkWork = useMutation({
    mutationFn: (record: ManuscriptAttributionWorkRecord) =>
      manuscriptsApi.linkAttributionWork(projectId, manuscriptId, snapshotId, record.id, record.version),
    onSuccess: async updated => {
      queryClient.setQueryData(["manuscript-attribution-check", projectId, manuscriptId, snapshotId, "current"], updated);
      queryClient.setQueriesData({ queryKey: ["author-layout-declaration", updated.viewerId, projectId, manuscriptId, snapshotId] }, updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["manuscript-attribution-check", projectId, manuscriptId, snapshotId] }),
        queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] }),
      ]);
    },
  });

  if (!check.viewerCanManage || check.attributionLockSnapshotId || check.sealed || check.isHistoricalDeclaration) return null;
  const records = workContributionRecords ?? [];
  const pendingCount = records.filter(record => !record.linked).length;
  const dateFormat = new Intl.DateTimeFormat(vi ? "vi-VN" : "en", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
  const reviewStatus = {
    CONFIRMED: t("Contribution confirmed"),
    SELF_RECORDED: t("Self-recorded"),
    PENDING: t("Contribution review pending"),
  };

  return <details className="min-w-0 rounded-lg border border-border bg-background text-sm">
    <summary className="cursor-pointer px-3.5 py-3 font-medium text-foreground">
      {t("Research contribution records")}
      {pendingCount > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">
        {t("{{count}} possible matches", { count: pendingCount })}
      </span>}
    </summary>
    <div className="space-y-2.5 border-t border-border px-3.5 py-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t("Link work used in this paper to bring its participants into the review list. Then choose how to credit each person.")}
      </p>
      {records.length > 0 ? <ul className="max-h-64 divide-y overflow-y-auto">
        {records.map(record => <li key={record.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-2.5">
          <div className="min-w-0 flex-1 basis-40 space-y-1 break-words">
            <Link className="text-sm font-medium text-foreground hover:underline" target="_blank" rel="noreferrer"
              to={`/projects/${encodeURIComponent(projectId)}/contribution-review?record=${encodeURIComponent(record.id)}`}>
              {record.title}
            </Link>
            <p className="text-xs text-muted-foreground">{dateFormat.format(new Date(record.workDate))} · {reviewStatus[record.reviewStatus]}</p>
            <ul className="space-y-0.5 text-xs text-muted-foreground">
              {record.participants.map(person => <li key={person.userId}>
                <span className="font-medium text-foreground">{person.name}</span>
                {person.creditRoles.length > 0 && <> · {person.creditRoles.map(role => vi ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name).join(", ")}</>}
              </li>)}
            </ul>
          </div>
          {record.linked
            ? <span className="inline-flex items-center gap-1 py-1 text-xs text-muted-foreground"><Check className="size-3.5" aria-hidden="true" />{t("Linked to this manuscript")}</span>
            : <Button type="button" variant="outline" size="sm" disabled={linkWork.isPending} onClick={() => linkWork.mutate(record)}>
              <Link2 className="size-3.5" aria-hidden="true" />{t("Link to manuscript")}
            </Button>}
        </li>)}
      </ul> : <p className="text-xs text-muted-foreground">
        {t("No submitted contribution records to link yet.")}
      </p>}
      {linkWork.isSuccess && <p role="status" className="text-xs text-muted-foreground">
        {t("The list of contributors in scope has been updated.")}
      </p>}
      {linkWork.isError && <p role="alert" className="text-xs text-destructive">
        {t(isAxiosError(linkWork.error) && linkWork.error.response?.status === 409
          ? "The contribution or manuscript version changed. Reload before linking."
          : "Could not link this record. Please try again.")}
      </p>}
      <Link className="inline-block text-xs font-medium text-primary hover:underline" target="_blank" rel="noreferrer"
        to={`/projects/${encodeURIComponent(projectId)}?tab=contributions`}>
        {t("Open Research Contributions")}
      </Link>
    </div>
  </details>;
}
