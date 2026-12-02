import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import logoImage from "@/assets/logo.png";
import logoDarkImage from "@/assets/logo-dark.png";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/utils/cn";

/**
 * True while the desktop app sidebar shows only icons (MainLayout). Links then
 * name themselves in a tooltip; the fading of labels is CSS (layouts/app-header.css).
 */
export const SidebarRailContext = createContext(false);

/**
 * Building blocks of the app sidebar (MainLayout and AdminLayout): a 240px
 * column on the misted page ground with the brand, titled link groups and a
 * footer slot. Active links sit on a white chip with a hairline ring.
 */
export function SidebarFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex h-full min-h-0 w-full flex-col", className)}>
      {children}
    </div>
  );
}

export function SidebarBrand({ to = "/", badge, className, onNavigate }: { to?: string; badge?: ReactNode; className?: string; onNavigate?: () => void }) {
  return (
    <div className={cn("flex h-[var(--app-header-height)] shrink-0 items-center gap-2 px-4", className)}>
      <Link to={to} onClick={onNavigate} className="forum-app-brand flex min-w-0 select-none items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <img src={logoImage} alt="LumiGap" className="h-8 w-auto max-w-[8.5rem] object-contain dark:hidden" />
        <img src={logoDarkImage} alt="LumiGap" className="hidden h-8 w-auto max-w-[8.5rem] object-contain dark:block" />
      </Link>
      {badge}
    </div>
  );
}

export function SidebarSection({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      {title ? (
        <div className="relative">
          <p className="lumi-sidebar-fade truncate whitespace-nowrap px-2.5 pb-1 pt-3 text-[11px] font-medium text-muted-foreground">{title}</p>
          <span aria-hidden="true" className="lumi-sidebar-divider absolute inset-x-2 top-[calc(50%+4px)] h-px bg-border" />
        </div>
      ) : null}
      {children}
    </div>
  );
}

interface SidebarLinkProps {
  to: string;
  icon: LucideIcon;
  active: boolean;
  children: ReactNode;
  /** Second line under the label (mobile drawer). */
  description?: ReactNode;
  /** Right side: count or status badge. */
  trailing?: ReactNode;
  onNavigate?: () => void;
  onPrefetch?: () => void;
}

export function sidebarLinkClass(active: boolean) {
  return cn(
    "group/nav flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13.5px] font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    active
      ? "bg-card text-foreground shadow-[0_1px_2px_rgb(15_23_32/0.06),0_0_0_1px_hsl(var(--border))] dark:bg-white/[0.07]"
      : "text-foreground-2 hover:bg-card/80 hover:text-foreground dark:hover:bg-white/[0.04]",
  );
}

export function SidebarIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return <Icon aria-hidden="true" className={cn("lumi-sidebar-icon h-4 w-4 min-w-4 shrink-0", active ? "text-primary" : "text-muted-foreground group-hover/nav:text-foreground")} strokeWidth={1.9} />;
}

export function SidebarLink({ to, icon, active, children, description, trailing, onNavigate, onPrefetch }: SidebarLinkProps) {
  const rail = useContext(SidebarRailContext);
  const link = (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      className={sidebarLinkClass(active)}
    >
      <SidebarIcon icon={icon} active={active} />
      <span className="lumi-sidebar-fade flex min-w-0 flex-1 flex-col whitespace-nowrap">
        <span className="truncate">{children}</span>
        {description ? <span className="truncate text-xs font-normal text-muted-foreground">{description}</span> : null}
      </span>
      {trailing}
    </Link>
  );
  if (!rail) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10}>{children}</TooltipContent>
    </Tooltip>
  );
}
