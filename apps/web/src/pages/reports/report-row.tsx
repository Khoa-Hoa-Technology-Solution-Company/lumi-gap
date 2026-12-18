import { Link } from "react-router-dom";
import type { MouseEvent } from "react";
import { CheckCircle2, Loader2, Trash2, XCircle } from "lucide-react";
import type { ReportListItem } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";

export type ReportStatusGroup = "ready" | "progress" | "failed";

export function reportStatusGroup(status: string): ReportStatusGroup {
  if (status === "failed") return "failed";
  if (status === "queued" || status === "generating") return "progress";
  return "ready";
}

const STATUS_LABEL: Record<string, string> = {
  generating: "Generating",
  queued: "Queued",
  failed: "Failed",
};

function StatusPill({ status }: { status: string }) {
  const { t } = useI18n();
  const group = reportStatusGroup(status);
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-pill px-2.5 text-xs font-medium [&_svg]:size-3.5",
        group === "progress" && "bg-primary-soft text-primary",
        group === "failed" && "bg-destructive/10 text-destructive",
        group === "ready" && "bg-sage-soft text-success",
      )}
    >
      {group === "progress" ? <Loader2 className="animate-spin" /> : group === "failed" ? <XCircle /> : <CheckCircle2 />}
      {t(STATUS_LABEL[status] ?? "Ready")}
    </span>
  );
}

function yearRangeLabel(report: ReportListItem, allYears: string): string {
  if (report.yearFrom && report.yearTo) return `${report.yearFrom} - ${report.yearTo}`;
  if (report.yearFrom) return `>= ${report.yearFrom}`;
  if (report.yearTo) return `<= ${report.yearTo}`;
  return allYears;
}

interface ReportRowProps {
  report: ReportListItem;
  onDelete: (id: string, event: MouseEvent) => void;
  deleting: boolean;
}

/** One report in the list: title, scope pills, status pill, mono created date. */
export function ReportRow({ report, onDelete, deleting }: ReportRowProps) {
  const { t } = useI18n();
  const sources = report.selectedPaperIds?.length ?? 0;
  const mode = report.deepAnalysis ? "Deep RAG" : report.fast ? "Flash Mode" : "Standard";

  return (
    <li className="group relative">
      <Link
        to={`/reports/${report.id}`}
        className="flex min-w-0 flex-col gap-2 px-4 py-3.5 pr-14 transition-colors duration-fast hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:px-5"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="min-w-0 flex-1 basis-64 font-display text-[15.5px] font-semibold leading-snug tracking-[-0.02em] text-foreground line-clamp-2">
            {report.query}
          </h3>
          <StatusPill status={report.status} />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="soft" className="max-w-full truncate"># {report.topic || t("General Inquiry")}</Badge>
          <Badge variant="outline">{yearRangeLabel(report, t("All Years"))}</Badge>
          <Badge variant={report.deepAnalysis ? "apricot" : "outline"}>{t(mode)}</Badge>
          {sources > 0 ? <Badge variant="teal">{t("Grounded")} ({sources})</Badge> : null}
          {report.creditCost !== undefined ? (
            <Badge variant={report.creditRefundedAt ? "sage" : "outline"}>
              {report.creditRefundedAt ? t("Refunded {{n}}", { n: report.creditCost }) : t("{{n}} credits", { n: report.creditCost })}
            </Badge>
          ) : null}
          <span className="font-mono text-[11.5px]">
            {new Date(report.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
          </span>
        </div>
      </Link>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-3 top-3 size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        onClick={(event) => onDelete(report.id, event)}
        disabled={deleting}
        title={t("Delete report")}
        aria-label={t("Delete report")}
      >
        <Trash2 className="size-4" />
      </Button>
    </li>
  );
}
