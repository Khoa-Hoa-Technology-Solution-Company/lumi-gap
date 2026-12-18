import type { ReactNode } from "react";
import { cn } from "@/utils/cn";

export type StatTone = "primary" | "teal" | "sage" | "apricot" | "neutral" | "plain";

const TONE: Record<StatTone, string> = {
  primary: "bg-primary-soft",
  teal: "bg-teal-soft",
  sage: "bg-sage-soft",
  apricot: "bg-apricot-soft",
  neutral: "bg-surface-3",
  plain: "border border-border bg-card shadow-[0_1px_2px_rgb(15_23_32/0.04)]",
};

interface StatTileProps {
  label: ReactNode;
  value: ReactNode;
  /** Small line under the value (delta, unit, context). */
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: StatTone;
  className?: string;
}

/** Colour-blocked metric tile: label, large mono value, optional hint. Place inside <StatGrid>. */
export function StatTile({ label, value, hint, icon, tone = "plain", className }: StatTileProps) {
  return (
    <div className={cn("min-w-0 rounded-xl px-4 py-3", TONE[tone], className)}>
      <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&_svg]:size-3.5">{icon}{label}</dt>
      <dd className="mt-1 truncate font-mono text-[1.375rem] font-medium leading-tight tracking-[-0.02em] text-foreground">{value}</dd>
      {hint ? <dd className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

/** Grid wrapper (a <dl>) for StatTiles. */
export function StatGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-2 gap-2.5 lg:grid-cols-4", className)}>{children}</dl>;
}
