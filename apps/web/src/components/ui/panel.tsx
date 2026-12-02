import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/utils/cn";

type PanelProps = HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "aside" | "article" };

/** White block on the page ground: hairline border, 12px radius, faint shadow. */
export const Panel = forwardRef<HTMLElement, PanelProps>(({ as: Tag = "section", className, ...props }, ref) => (
  <Tag
    ref={ref as never}
    className={cn("min-w-0 rounded-xl border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgb(15_23_32/0.04)]", className)}
    {...props}
  />
));
Panel.displayName = "Panel";

interface PanelHeaderProps {
  title: ReactNode;
  /** Muted line under the title. */
  description?: ReactNode;
  /** Right side: actions, segmented control, link. */
  actions?: ReactNode;
  icon?: ReactNode;
  className?: string;
  /** Heading level for the title (default h2). */
  level?: 2 | 3;
}

export function PanelHeader({ title, description, actions, icon, className, level = 2 }: PanelHeaderProps) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className={cn("flex min-w-0 flex-wrap items-start justify-between gap-3 px-5 pb-3 pt-4", className)}>
      <div className="min-w-0">
        <Heading className="flex items-center gap-2 font-display text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground">
          {icon}
          {title}
        </Heading>
        {description ? <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function PanelBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-w-0 px-5 pb-5", className)} {...props} />;
}

/** Small muted section label used inside panels and rails. */
export function SectionLabel({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-xs font-medium text-muted-foreground", className)} {...props} />;
}
