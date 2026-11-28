import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AdminAuditLogItem, AdminStats } from "@trend/shared-types";
import { Skeleton } from "@/components/ui/skeleton";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { formatNumber } from "@/utils";
import { cn } from "@/utils/cn";

export interface AttentionDatum {
  key: string;
  label: string;
  count: number | null | undefined;
  to: string;
}

interface Palette {
  series: string[];
  primary: string;
  warning: string;
  muted: string;
  grid: string;
  text: string;
}

const FALLBACK: Palette = {
  series: ["#0066db", "#7c5cd6", "#159a80", "#ef8a07", "#d63a72", "#8a95a8"],
  primary: "#0066db",
  warning: "#ef8a07",
  muted: "#8a95a8",
  grid: "#dfe3ea",
  text: "#59606e",
};

/** Read the theme's chart tokens; SVG fill attributes cannot resolve CSS variables themselves. */
function useChartPalette(): Palette {
  const { resolvedTheme } = useTheme();
  const [palette, setPalette] = useState<Palette>(FALLBACK);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => {
      const value = style.getPropertyValue(name).trim();
      return value ? `hsl(${value})` : fallback;
    };
    const series = [1, 2, 3, 4, 5, 6].map((index) => read(`--chart-${index}`, FALLBACK.series[index - 1]!));
    setPalette({
      series,
      primary: read("--primary", FALLBACK.primary),
      warning: series[3]!,
      muted: series[5]!,
      grid: read("--border", FALLBACK.grid),
      text: read("--muted-foreground", FALLBACK.text),
    });
  }, [resolvedTheme]);
  return palette;
}

const tooltipStyle = {
  contentStyle: {
    borderRadius: 14,
    border: "1px solid hsl(var(--glass-border))",
    background: "hsl(var(--glass-bg-strong))",
    backdropFilter: "blur(16px)",
    boxShadow: "var(--shadow-float)",
    color: "hsl(var(--foreground))",
    fontSize: 12,
    fontWeight: 600,
  },
  itemStyle: { color: "hsl(var(--foreground))" },
  labelStyle: { color: "hsl(var(--muted-foreground))", fontWeight: 600 },
  cursor: { fill: "hsl(var(--foreground) / 0.05)" },
};

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
}

function ChartCard({ title, subtitle, children, className, summary }: { title: string; subtitle?: string; children: ReactNode; className?: string; summary: string }) {
  return (
    <section className={cn("glass-content flex min-w-0 flex-col gap-4 rounded-2xl p-5", className)} aria-label={title}>
      <header className="space-y-0.5">
        <h3 className="text-sm font-bold tracking-tight text-foreground">{title}</h3>
        {subtitle ? <p className="text-xs font-medium text-muted-foreground">{subtitle}</p> : null}
      </header>
      <div role="img" aria-label={summary} className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

function Unavailable({ isVi }: { isVi: boolean }) {
  return (
    <div className="flex h-full min-h-40 items-center justify-center rounded-xl border border-dashed text-xs font-semibold text-muted-foreground">
      {isVi ? "Không khả dụng — nguồn dữ liệu chưa trả về" : "Unavailable — this source did not respond"}
    </div>
  );
}

function Legend({ items }: { items: { label: string; value: number; color: string; share?: number }[] }) {
  return (
    <ul className="grid gap-1.5 text-xs">
      {items.map((item) => (
        <li key={item.label} className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 font-medium text-muted-foreground">
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
            <span className="truncate">{item.label}</span>
          </span>
          <span className="shrink-0 font-bold tabular-nums text-foreground">
            {formatNumber(item.value)}
            {item.share !== undefined ? <span className="ml-1 font-semibold text-muted-foreground">({item.share}%)</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Bucket recent audit events over their own time span (hourly within two days, daily beyond). */
export function bucketActivity(items: AdminAuditLogItem[], isVi: boolean): { label: string; count: number }[] {
  const times = items.map((item) => new Date(item.createdAt).getTime()).filter((time) => Number.isFinite(time)).sort((a, b) => a - b);
  if (!times.length) return [];
  const first = times[0]!;
  const last = times[times.length - 1]!;
  const hourly = last - first <= 48 * 3_600_000;
  const step = hourly ? 3_600_000 : 86_400_000;
  const start = Math.floor(first / step) * step;
  const buckets = Math.min(Math.floor((last - start) / step) + 1, 48);
  const counts = new Array<number>(buckets).fill(0);
  for (const time of times) {
    const index = Math.min(Math.floor((time - start) / step), buckets - 1);
    counts[index] = (counts[index] ?? 0) + 1;
  }
  const locale = isVi ? "vi-VN" : "en-US";
  return counts.map((count, index) => {
    const at = new Date(start + index * step);
    const label = hourly
      ? at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false })
      : at.toLocaleDateString(locale, { day: "2-digit", month: "2-digit" });
    return { label, count };
  });
}

export function AdminOverviewCharts({ stats, loading, isVi, attention }: { stats?: AdminStats; loading: boolean; isVi: boolean; attention: AttentionDatum[] }) {
  const palette = useChartPalette();
  const reduced = useReducedMotion();
  const navigate = useNavigate();
  const animate = !reduced;

  const attentionData = useMemo(
    () => attention.filter((item) => typeof item.count === "number").map((item) => ({ ...item, count: item.count as number })).sort((a, b) => b.count - a.count),
    [attention],
  );

  const roleData = useMemo(() => {
    if (!stats) return [];
    const roles = stats.users.byAcademicRole;
    return [
      { label: isVi ? "Sinh viên" : "Students", value: roles.STUDENT ?? 0 },
      { label: isVi ? "Giảng viên" : "Lecturers", value: roles.LECTURER ?? 0 },
      { label: isVi ? "Nghiên cứu viên" : "Researchers", value: roles.RESEARCHER ?? 0 },
      { label: isVi ? "Chưa khai báo" : "Unspecified", value: roles.UNSPECIFIED ?? 0 },
    ];
  }, [stats, isVi]);

  const statusData = useMemo(() => {
    if (!stats) return [];
    const status = stats.users.byStatus;
    return [
      { label: isVi ? "Hoạt động" : "Active", value: status.ACTIVE ?? 0, color: palette.series[2]! },
      { label: isVi ? "Tạm khóa" : "Suspended", value: status.SUSPENDED ?? 0, color: palette.warning },
      { label: isVi ? "Vô hiệu" : "Disabled", value: status.DISABLED ?? 0, color: palette.series[4]! },
    ];
  }, [stats, isVi, palette]);

  const projectData = useMemo(() => {
    const projects = stats?.projects;
    if (!projects) return null;
    return [
      { label: isVi ? "Đang chạy" : "Active", value: projects.active },
      { label: isVi ? "Lập kế hoạch" : "Planning", value: projects.planning },
      { label: isVi ? "Tạm dừng" : "On hold", value: projects.onHold },
      { label: isVi ? "Hoàn tất" : "Completed", value: projects.completed },
      { label: isVi ? "Lưu trữ" : "Archived", value: projects.archived },
    ];
  }, [stats, isVi]);

  const aiRates = useMemo(() => {
    const ai = stats?.aiOperations;
    if (!ai) return null;
    return [
      { label: isVi ? "AI run thành công" : "AI runs succeeded", value: pct(ai.totalAiRuns - ai.failedAiRuns, ai.totalAiRuns), detail: `${formatNumber(ai.totalAiRuns - ai.failedAiRuns)}/${formatNumber(ai.totalAiRuns)}` },
      { label: isVi ? "Báo cáo sẵn sàng" : "Reports ready", value: pct(ai.readyReports, ai.totalReports), detail: `${formatNumber(ai.readyReports)}/${formatNumber(ai.totalReports)}` },
      { label: isVi ? "Khoảng trống đã kiểm chứng" : "Gaps validated", value: pct(ai.validatedResearchGaps, ai.totalResearchGaps), detail: `${formatNumber(ai.validatedResearchGaps)}/${formatNumber(ai.totalResearchGaps)}` },
    ].map((row, index) => ({ ...row, fill: palette.series[index]! }));
  }, [stats, isVi, palette]);

  const activity = useMemo(() => bucketActivity(stats?.recentActivity ?? [], isVi), [stats, isVi]);
  const topActions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of stats?.recentActivity ?? []) counts.set(item.actionName, (counts.get(item.actionName) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [stats]);

  if (loading && !stats) {
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-72 rounded-2xl" />)}
      </div>
    );
  }
  if (!stats) return null;

  const totalUsers = roleData.reduce((sum, row) => sum + row.value, 0);
  const statusTotal = statusData.reduce((sum, row) => sum + row.value, 0);
  const corpus = stats.corpus;
  const funnel = corpus
    ? [
      { label: isVi ? "Tổng bài báo" : "All papers", value: corpus.totalPapers },
      { label: isVi ? "Phân tích được" : "Analyzable", value: corpus.analyzablePapers },
      { label: isVi ? "Đã embedding" : "Embedded", value: corpus.embeddedPapers },
      { label: isVi ? "Đã phân tích AI" : "AI analyzed", value: corpus.aiAnalyzedPapers },
    ]
    : null;
  const axisTick = { fill: palette.text, fontSize: 11, fontWeight: 600 };

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {/* 1. Attention queues */}
      <ChartCard
        title={isVi ? "Hàng đợi cần xử lý" : "Work queues"}
        subtitle={isVi ? "Bấm vào cột để mở hàng đợi" : "Click a bar to open the queue"}
        summary={attentionData.map((item) => `${item.label}: ${item.count}`).join(", ")}
      >
        {attentionData.length ? (
          <ResponsiveContainer width="100%" height={Math.max(180, attentionData.length * 34)}>
            <BarChart data={attentionData} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 0 }}>
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="label" width={150} tick={axisTick} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(value: number) => [formatNumber(value), isVi ? "Mục" : "Items"]} />
              <Bar dataKey="count" radius={[0, 10, 10, 0]} barSize={18} isAnimationActive={animate} animationDuration={900} cursor="pointer" onClick={(entry: { to?: string }) => entry.to && navigate(entry.to)}>
                {attentionData.map((item) => <Cell key={item.key} fill={item.count > 0 ? palette.warning : palette.muted} fillOpacity={item.count > 0 ? 1 : 0.45} />)}
                <LabelList dataKey="count" position="right" style={{ fill: "hsl(var(--foreground))", fontSize: 12, fontWeight: 800 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : <Unavailable isVi={isVi} />}
      </ChartCard>

      {/* 2. Users */}
      <ChartCard
        title={isVi ? "Người dùng" : "Users"}
        subtitle={isVi ? "Theo vai trò học thuật và trạng thái tài khoản" : "By academic role and account status"}
        summary={`${formatNumber(stats.users.total)} ${isVi ? "người dùng" : "users"}; ${roleData.map((row) => `${row.label} ${row.value}`).join(", ")}`}
      >
        <div className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)] items-center gap-4">
          <div className="relative h-[140px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={roleData} dataKey="value" nameKey="label" innerRadius="64%" outerRadius="100%" paddingAngle={totalUsers ? 2 : 0} stroke="none" isAnimationActive={animate} animationDuration={900} cornerRadius={6}>
                  {roleData.map((row, index) => <Cell key={row.label} fill={palette.series[index]!} />)}
                </Pie>
                <Tooltip {...tooltipStyle} formatter={(value: number) => formatNumber(value)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-extrabold tabular-nums tracking-tight text-foreground">{formatNumber(stats.users.total)}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{isVi ? "tài khoản" : "accounts"}</span>
            </div>
          </div>
          <Legend items={roleData.map((row, index) => ({ ...row, color: palette.series[index]!, share: pct(row.value, totalUsers) }))} />
        </div>
        <div className="mt-4 space-y-2">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-foreground/[0.06]" aria-hidden="true">
            {statusData.map((row) => (
              <span key={row.label} className="h-full transition-[width] duration-slow ease-spring" style={{ width: `${pct(row.value, statusTotal)}%`, background: row.color }} />
            ))}
          </div>
          <Legend items={statusData.map((row) => ({ ...row, share: pct(row.value, statusTotal) }))} />
        </div>
      </ChartCard>

      {/* 3. Projects */}
      <ChartCard
        title={isVi ? "Dự án nghiên cứu" : "Research projects"}
        subtitle={projectData ? `${formatNumber(stats.projects?.total ?? 0)} ${isVi ? "dự án chưa xóa" : "non-deleted projects"}` : undefined}
        summary={projectData ? projectData.map((row) => `${row.label} ${row.value}`).join(", ") : "unavailable"}
      >
        {projectData ? (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={projectData} margin={{ top: 18, right: 4, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="4 4" />
              <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} interval={0} />
              <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
              <Tooltip {...tooltipStyle} formatter={(value: number) => [formatNumber(value), isVi ? "Dự án" : "Projects"]} />
              <Bar dataKey="value" radius={[10, 10, 4, 4]} barSize={28} isAnimationActive={animate} animationDuration={900}>
                {projectData.map((row, index) => <Cell key={row.label} fill={palette.series[index % 5]!} />)}
                <LabelList dataKey="value" position="top" style={{ fill: "hsl(var(--foreground))", fontSize: 12, fontWeight: 800 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        ) : <Unavailable isVi={isVi} />}
      </ChartCard>

      {/* 4. Corpus pipeline */}
      <ChartCard
        title={isVi ? "Phễu xử lý corpus" : "Corpus pipeline"}
        subtitle={isVi ? "Tỷ lệ tính trên số bài phân tích được" : "Percentages of analyzable papers"}
        summary={funnel ? funnel.map((row) => `${row.label} ${row.value}`).join(", ") : "unavailable"}
      >
        {funnel && corpus ? (
          <ol className="space-y-3">
            {funnel.map((row, index) => {
              const width = pct(row.value, corpus.totalPapers);
              const share = index >= 2 ? pct(row.value, corpus.analyzablePapers) : null;
              return (
                <li key={row.label} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="font-semibold text-muted-foreground">{row.label}</span>
                    <span className="font-extrabold tabular-nums text-foreground">
                      {formatNumber(row.value)}
                      {share !== null ? <span className="ml-1.5 font-bold text-primary">{share}%</span> : null}
                    </span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-foreground/[0.06]">
                    <span
                      className="block h-full rounded-full transition-[width] duration-page ease-spring"
                      style={{ width: `${Math.max(width, row.value ? 2 : 0)}%`, background: `linear-gradient(90deg, ${palette.series[index]!}, ${palette.series[(index + 1) % 5]!})` }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        ) : <Unavailable isVi={isVi} />}
      </ChartCard>

      {/* 5. AI quality */}
      <ChartCard
        title={isVi ? "Chất lượng xử lý AI" : "AI processing quality"}
        subtitle={isVi ? "Tỷ lệ hoàn thành trên tổng số" : "Completion rate against totals"}
        summary={aiRates ? aiRates.map((row) => `${row.label} ${row.value}%`).join(", ") : "unavailable"}
      >
        {aiRates ? (
          <div className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)] items-center gap-4">
            <div className="h-[150px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadialBarChart data={aiRates} innerRadius="34%" outerRadius="100%" startAngle={90} endAngle={-270} barSize={12}>
                  <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                  <RadialBar dataKey="value" background={{ fill: "hsl(var(--foreground) / 0.07)" }} cornerRadius={8} isAnimationActive={animate} animationDuration={1100} />
                  <Tooltip {...tooltipStyle} formatter={(value: number) => `${value}%`} />
                </RadialBarChart>
              </ResponsiveContainer>
            </div>
            <ul className="grid gap-2.5 text-xs">
              {aiRates.map((row) => (
                <li key={row.label} className="space-y-0.5">
                  <div className="flex items-center gap-2 font-semibold text-muted-foreground">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: row.fill }} />
                    {row.label}
                  </div>
                  <div className="pl-[18px]">
                    <span className="text-base font-extrabold tabular-nums text-foreground">{row.value}%</span>
                    <span className="ml-1.5 font-semibold tabular-nums text-muted-foreground">{row.detail}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : <Unavailable isVi={isVi} />}
      </ChartCard>

      {/* 6. Activity */}
      <ChartCard
        title={isVi ? "Hoạt động gần đây" : "Recent activity"}
        subtitle={`${formatNumber(stats.recentActivity.length)} ${isVi ? "sự kiện kiểm toán mới nhất" : "latest audit events"}`}
        summary={activity.map((row) => `${row.label}: ${row.count}`).join(", ")}
      >
        {activity.length ? (
          <div className="space-y-3">
            <ResponsiveContainer width="100%" height={140}>
              <AreaChart data={activity} margin={{ top: 6, right: 4, bottom: 0, left: -24 }}>
                <defs>
                  <linearGradient id="admin-activity-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={palette.primary} stopOpacity={0.45} />
                    <stop offset="100%" stopColor={palette.primary} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke={palette.grid} strokeDasharray="4 4" />
                <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={false} minTickGap={18} />
                <YAxis allowDecimals={false} tick={axisTick} tickLine={false} axisLine={false} />
                <Tooltip {...tooltipStyle} formatter={(value: number) => [formatNumber(value), isVi ? "Sự kiện" : "Events"]} />
                <Area type="monotone" dataKey="count" stroke={palette.primary} strokeWidth={2.5} fill="url(#admin-activity-fill)" isAnimationActive={animate} animationDuration={1100} />
              </AreaChart>
            </ResponsiveContainer>
            <Legend items={topActions.map(([label, value], index) => ({ label, value, color: palette.series[index]! }))} />
          </div>
        ) : (
          <div className="flex min-h-40 items-center justify-center text-xs font-semibold text-muted-foreground">
            {isVi ? "Chưa có hoạt động nào được ghi nhận" : "No activity recorded yet"}
          </div>
        )}
      </ChartCard>
    </div>
  );
}
