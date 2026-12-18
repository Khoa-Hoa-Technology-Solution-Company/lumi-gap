import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";

interface PillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Pressed / active state (filter toggles). Sets aria-pressed. */
  active?: boolean;
  icon?: ReactNode;
  /** Count shown after the label. */
  count?: number | string;
  /** Dot colour (any CSS colour) shown before the label, e.g. a verdict. */
  dot?: string;
}

/** Toggle pill for filter rows: white on the page, solid ink when active. */
export const Pill = forwardRef<HTMLButtonElement, PillProps>(
  ({ active, icon, count, dot, className, children, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-pressed={active === undefined ? undefined : active}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border px-3 text-[13px] font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0",
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-card text-foreground-2 hover:border-border-strong hover:text-foreground",
        className,
      )}
      {...props}
    >
      {dot ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: dot }} /> : null}
      {icon}
      {children}
      {count !== undefined ? (
        <span className={cn("rounded-pill px-1.5 font-mono text-[11px] leading-5", active ? "bg-background/20" : "bg-surface-3 text-muted-foreground")}>{count}</span>
      ) : null}
    </button>
  ),
);
Pill.displayName = "Pill";

interface FacetChipProps {
  /** Facet name, e.g. "Field". */
  label?: ReactNode;
  children: ReactNode;
  /** Shows a remove button when given. */
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}

/** Applied facet ("Field: Computer Science x"). */
export function FacetChip({ label, children, onRemove, removeLabel = "Remove filter", className }: FacetChipProps) {
  return (
    <span className={cn("inline-flex h-8 max-w-full items-center gap-1.5 rounded-pill border border-border bg-card pl-3 text-[13px] text-foreground", onRemove ? "pr-1" : "pr-3", className)}>
      {label ? <span className="shrink-0 text-muted-foreground">{label}</span> : null}
      <span className="min-w-0 truncate font-medium">{children}</span>
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label={removeLabel} className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
