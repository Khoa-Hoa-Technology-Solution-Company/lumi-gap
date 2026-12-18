import type { KeyboardEvent } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { formatSigned } from "../../../pages/trends.insights";
import type { TrendTopicRow } from "../trend-workspace";
import { TrendSparkline } from "./trend-sparkline";
import { TrendVerdictBadge } from "./trend-verdict-badge";

interface TrendTopicTableProps {
  rows: readonly TrendTopicRow[];
  selectedTopic: string | null;
  onSelect: (topic: string) => void;
  /** First and last year of the sparkline column header (complete years). */
  yearRange: string;
  /** Years the Papers column counts: the whole window, the running year included. */
  papersRange?: { from: number; to: number };
}

/** Topic list of the overview workspace: a row selects the topic shown in the detail panel. */
export function TrendTopicTable({ rows, selectedTopic, onSelect, yearRange, papersRange }: TrendTopicTableProps) {
  const { t } = useI18n();

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, topic: string) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect(topic);
  };

  return (
    <Table className="min-w-[620px]">
      <TableHeader>
        <TableRow>
          <TableHead className="pl-5">{t("Topic")}</TableHead>
          <TableHead>{yearRange}</TableHead>
          <TableHead>{t("Verdict")}</TableHead>
          <TableHead className="text-right">{t("Sen, pp/yr")}</TableHead>
          <TableHead className="pr-5 text-right">{papersRange ? t("Papers, {{from}}–{{to}}", { from: papersRange.from, to: papersRange.to }) : t("Papers")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const selected = row.topic === selectedTopic;
          const slope = row.verdict === "insufficient" || row.slope === null ? null : row.slope;
          return (
            <TableRow
              key={row.topic}
              tabIndex={0}
              aria-selected={selected}
              data-state={selected ? "selected" : undefined}
              onClick={() => onSelect(row.topic)}
              onKeyDown={(event) => onRowKeyDown(event, row.topic)}
              className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50"
            >
              <TableCell className="max-w-[16rem] pl-5">
                <div className="truncate font-medium text-foreground">{row.topic}</div>
                {row.path ? <div className="truncate text-xs text-muted-foreground">{row.path}</div> : null}
              </TableCell>
              <TableCell><TrendSparkline values={row.shares} verdict={row.verdict} /></TableCell>
              <TableCell><TrendVerdictBadge classification={row.classification} size="sm" /></TableCell>
              <TableCell
                className={`text-right font-mono ${slope === null ? "text-muted-foreground" : slope > 0.005 ? "text-verdict-rising" : slope < -0.005 ? "text-verdict-declining" : ""}`}
              >
                {slope === null ? "—" : formatSigned(slope, 2)}
              </TableCell>
              <TableCell className="pr-5 text-right font-mono">{formatNumber(row.totalPapers)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
