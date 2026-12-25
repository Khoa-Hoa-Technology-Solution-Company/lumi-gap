import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "@/i18n";
import { projectSectionHref } from "./workspace-common";

/** Stacked Recharts visualization summarizing literature screening progress across library items. */
export function LiteratureScreeningFunnel({
  projectId,
  papers,
  pendingScreening,
  included,
}: {
  projectId: string;
  papers: number;
  pendingScreening: number;
  included: number;
}) {
  const { t } = useI18n();
  if (papers <= 0) return null;

  const processed = Math.max(0, papers - pendingScreening);
  const resolvedOther = Math.max(0, papers - included - pendingScreening);
  const pct = Math.min(100, Math.round((processed / papers) * 100));

  const includedLabel = t("Included papers");
  const pendingLabel = t("Awaiting screening");
  const otherLabel = t("Other / Excluded");

  const chartData = [
    {
      name: t("Literature screening funnel"),
      [includedLabel]: included,
      [pendingLabel]: pendingScreening,
      [otherLabel]: resolvedOther,
    },
  ];

  return (
    <div className="mb-4 rounded-lg border border-border bg-[hsl(var(--surface-2)/0.5)] p-3.5" data-no-i18n>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[13px] font-semibold text-foreground">{t("Literature screening funnel")}</span>
          <span className="text-xs font-medium text-muted-foreground bg-background border border-border rounded-md px-2 py-0.5 tabular-nums">
            {t("Processed {{count}} of {{total}}", { count: processed, total: papers })} ({pct}%)
          </span>
        </div>
        {pendingScreening > 0 ? (
          <Link
            to={projectSectionHref(projectId, "papers", { view: "screening" })}
            className="text-xs font-medium text-foreground hover:text-primary hover:underline inline-flex items-center gap-1"
          >
            {t("Screen now")}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      <div className="h-7 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: 0, bottom: 4, left: 0 }} barSize={10}>
            <XAxis type="number" domain={[0, papers]} hide />
            <YAxis type="category" dataKey="name" hide />
            <RechartsTooltip
              cursor={{ fill: "transparent" }}
              contentStyle={{
                borderRadius: "8px",
                border: "1px solid hsl(var(--border))",
                backgroundColor: "hsl(var(--popover))",
                color: "hsl(var(--popover-foreground))",
                fontSize: "12px",
                boxShadow: "0 4px 12px rgba(0, 0, 0, 0.08)",
              }}
            />
            <Bar
              dataKey={includedLabel}
              stackId="funnel"
              fill="hsl(var(--success, 142 64% 38%))"
              radius={pendingScreening === 0 && resolvedOther === 0 ? [5, 5, 5, 5] : [5, 0, 0, 5]}
            />
            <Bar
              dataKey={pendingLabel}
              stackId="funnel"
              fill="hsl(var(--warning, 38 90% 48%))"
              radius={
                included === 0 && resolvedOther === 0
                  ? [5, 5, 5, 5]
                  : included === 0
                    ? [5, 0, 0, 5]
                    : resolvedOther === 0
                      ? [0, 5, 5, 0]
                      : [0, 0, 0, 0]
              }
            />
            <Bar
              dataKey={otherLabel}
              stackId="funnel"
              fill="hsl(var(--muted-foreground) / 0.35)"
              radius={included === 0 && pendingScreening === 0 ? [5, 5, 5, 5] : [0, 5, 5, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
          <strong className="text-foreground tabular-nums">{included}</strong>
          <span>{includedLabel}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" aria-hidden="true" />
          <strong className="text-foreground tabular-nums">{pendingScreening}</strong>
          <span>{pendingLabel}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-400" aria-hidden="true" />
          <strong className="text-foreground tabular-nums">{resolvedOther}</strong>
          <span>{otherLabel}</span>
        </span>
      </div>
    </div>
  );
}

/** Extract two-character uppercase initials for contributor avatar badges. */
export function getContributorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}
