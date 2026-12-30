import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import type { ResearchBriefStatus } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { TabPanel, Tabs } from "@/components/ui/tabs";
import { useI18n } from "@/i18n";
import { formatForecastProbability } from "@/features/trends/components/forecast-tab";
import { useResearchBriefs } from "../hooks/use-research-briefs";

const STATUSES: ResearchBriefStatus[] = ["DRAFT", "CONVERTED", "ARCHIVED"];
const PAGE_SIZE = 10;

export function ResearchBriefList() {
  const { t, language } = useI18n();
  const [status, setStatus] = useState<ResearchBriefStatus>("DRAFT");
  const [page, setPage] = useState(1);
  const query = useResearchBriefs({ status, page, pageSize: PAGE_SIZE });
  const statusLabel: Record<ResearchBriefStatus, string> = { DRAFT: t("Brief status draft"), CONVERTED: t("Brief status converted"), ARCHIVED: t("Brief status archived") };
  const rows = query.data?.data ?? [];
  const totalPages = query.data?.meta.totalPages ?? 1;

  return (
    <div className="space-y-4">
      <Tabs
        items={STATUSES.map((value) => ({ value, label: statusLabel[value] }))}
        value={status}
        onValueChange={(value) => { setStatus(value); setPage(1); }}
        label={t("Research directions status")}
        idBase="research-briefs"
      />
      <TabPanel idBase="research-briefs" value={status}>
        {query.isError ? (
          <div role="alert" className="space-y-2 rounded-xl border border-border bg-destructive/10 p-4 text-sm">
            <p>{t("Could not load research directions.")}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>{t("Retry")}</Button>
          </div>
        ) : query.isLoading ? (
          <div role="status" aria-busy="true" className="flex items-center gap-3 p-6 text-sm text-foreground-2"><Loader2 className="size-4 animate-spin" aria-hidden="true" />…</div>
        ) : rows.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-border bg-surface-2 p-6 text-sm text-foreground-2">
            <p>{t("No saved research directions here yet.")}</p>
            <Button asChild size="sm"><Link to="/trends?tab=forecast">{t("Open the forecast tab")}</Link></Button>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {rows.map((brief) => (
              <li key={brief.id}>
                <Link to={`/research-briefs/${brief.id}`} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-foreground">{brief.topicName}</p>
                    <p className="mt-0.5 break-words text-sm text-foreground-2">{brief.selectedQuestion ?? t("No direction selected yet")}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("Updated {{date}}", { date: new Date(brief.updatedAt).toLocaleDateString(language) })} · {formatForecastProbability(brief.probability)}
                    </p>
                  </div>
                  <span className="rounded-pill bg-surface-3 px-2.5 py-0.5 text-xs font-medium text-foreground-2">{statusLabel[brief.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </TabPanel>
      {totalPages > 1 && (
        <nav className="flex items-center justify-between text-sm" aria-label={t("Research briefs")}>
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("Previous")}</Button>
          <span className="text-muted-foreground">{t("Page {{page}} of {{total}}", { page, total: totalPages })}</span>
          <Button type="button" size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>{t("Next")}</Button>
        </nav>
      )}
    </div>
  );
}
