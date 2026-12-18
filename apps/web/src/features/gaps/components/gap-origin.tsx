import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Search, FileText, ArrowUpRight } from "lucide-react";
import type { GapSource } from "@trend/shared-types";
import { useI18n } from "@/i18n";

interface GapOriginProps {
  source: GapSource;
  sourceReportId?: string;
  topic: string;
  analysisId?: string;
}

export function GapOrigin({ source, sourceReportId, topic, analysisId }: GapOriginProps) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-2.5 text-xs font-medium text-slate-500 dark:text-slate-400">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
        <span className="flex max-w-full min-w-0 items-start gap-1.5 rounded bg-slate-100 px-2 py-1 font-bold uppercase leading-relaxed tracking-wider whitespace-normal break-words text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <Search className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="min-w-0 break-words">{topic}</span>
        </span>
        {analysisId && (
          <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
            ID: {analysisId.slice(-6)}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {sourceReportId && (
          <Link
            to={`/reports/${sourceReportId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline hover:text-blue-800 dark:hover:text-blue-300"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t("View source report")}</span>
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        )}
        <Badge
          variant="outline"
          className={
            source === "report"
              ? "border-transparent bg-apricot-soft text-[hsl(24_70%_38%)] dark:text-apricot text-[10px] uppercase font-bold px-2 py-0.5"
              : "border-transparent bg-teal-soft text-teal text-[10px] uppercase font-bold px-2 py-0.5"
          }
        >
          {source === "report" ? t("Report-derived") : t("Standalone Analysis")}
        </Badge>
      </div>
    </div>
  );
}
