import { Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, Coins, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import logoImage from "@/assets/logo.png";
import logoDarkImage from "@/assets/logo-dark.png";
import iconImage from "@/assets/icon.png";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ThemeToggle } from "@/components/theme-toggle";
import { prefetchRouteChunk } from "@/routes/route-prefetch";
import { APP_NAV_GROUPS, resolveCrumbs, type Crumb } from "@/components/layout/app-shell/nav-config";
import { Button } from "@/components/ui/button";
import { publicPortfolioPath } from "@/features/projects/utils/project-workspace-navigation";
import { SidebarBrand, SidebarLink, SidebarSection } from "@/components/layout/app-shell/sidebar";
import { LanguageSwitcher, useI18n } from "@/i18n";
import { formatNumber } from "@/utils";
import { avatars, getLevel } from "@/utils/level";
import { AvatarImage } from "@/components/ui/user-avatar";

/** Grouped app navigation used by the desktop sidebar and the mobile drawer. */
export function AppNav({ isItemActive, onNavigate, withDescriptions = false }: { isItemActive: (to: string) => boolean; onNavigate?: () => void; withDescriptions?: boolean }) {
  const { t } = useI18n();
  return (
    <nav aria-label={t("Primary navigation")} className="min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden px-3 pb-4 [scrollbar-width:thin]">
      {APP_NAV_GROUPS.map((group) => (
        <SidebarSection key={group.label ?? "top"} title={group.label ? t(group.label) : undefined}>
          {group.items.map((item) => (
            <SidebarLink
              key={item.to}
              to={item.to}
              icon={item.icon}
              active={isItemActive(item.to)}
              description={withDescriptions && item.description ? t(item.description) : undefined}
              onNavigate={onNavigate}
              onPrefetch={() => prefetchRouteChunk(item.to)}
            >
              {t(item.label)}
            </SidebarLink>
          ))}
        </SidebarSection>
      ))}
    </nav>
  );
}

/** Sidebar footer: user avatar (falling back to level badge) and credit balance, linking to the wallet. */
export function SidebarAccountCard({ points, credits, avatarUrl, onNavigate }: { points?: number; credits?: number; avatarUrl?: string | null; onNavigate?: () => void }) {
  const { t } = useI18n();
  const level = getLevel(points ?? 0);
  return (
    <Link
      to="/settings/credits"
      onClick={onNavigate}
      title={t("Wallet & credit history")}
      className="lumi-sidebar-account mx-3 mb-3 flex items-center gap-2.5 overflow-hidden rounded-lg border border-border bg-card/80 p-2.5 hover:border-border-strong hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-card">
        <AvatarImage
          src={avatarUrl}
          alt=""
          loading="eager"
          className="h-full w-full rounded-full object-cover"
          fallback={<img src={avatars[level]} alt="" className="h-full w-full object-contain p-0.5" />}
        />
      </span>
      <span className="lumi-sidebar-fade flex min-w-0 flex-1 flex-col whitespace-nowrap">
        <span className="truncate text-[13px] font-medium text-foreground">{t("Level")} {level}</span>
        <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
          <Coins className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="font-mono">{credits === undefined ? "—" : formatNumber(credits)}</span> {t("credits")}
        </span>
      </span>
    </Link>
  );
}

/**
 * Desktop sidebar head: the wordmark and the collapse button. On the icon rail
 * the LumiGap mark takes the wordmark's place and turns into the expand button
 * on hover or keyboard focus (styles in layouts/app-header.css).
 */
export function AppSidebarHeader({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  const label = t(collapsed ? "Expand sidebar" : "Collapse sidebar");
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="lumi-sidebar-head relative flex h-[var(--app-header-height)] shrink-0 items-center px-4">
      <Link
        to="/"
        tabIndex={collapsed ? -1 : undefined}
        aria-hidden={collapsed || undefined}
        className="lumi-sidebar-fade forum-app-brand flex min-w-0 select-none items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <img src={logoImage} alt="LumiGap" className="h-8 w-auto max-w-[8.5rem] object-contain dark:hidden" />
        <img src={logoDarkImage} alt="LumiGap" className="hidden h-8 w-auto max-w-[8.5rem] object-contain dark:block" />
      </Link>
      <img src={iconImage} alt="" aria-hidden="true" className="lumi-sidebar-mark pointer-events-none absolute left-[14px] top-1/2 h-8 w-8 -translate-y-1/2 object-contain" />
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onToggle}
            aria-label={label}
            aria-expanded={!collapsed}
            aria-controls="app-sidebar"
            className="lumi-sidebar-toggle absolute right-[14px] top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 dark:hover:bg-white/[0.06]"
          >
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={10} className="flex items-center gap-2">
          {label}
          <kbd className="rounded border border-white/20 px-1 font-mono text-[10.5px] opacity-80 dark:border-black/20">{t("Ctrl B")}</kbd>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

/** Mobile drawer (below 900px): brand, preferences, the same navigation. */
export function MobileNavDrawer({ isItemActive, onClose, footer }: { isItemActive: (to: string) => boolean; onClose: () => void; footer?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      <div aria-hidden="true" className="lumi-menu-scrim fixed inset-0 z-40 bg-slate-950/25 animate-in fade-in-0 duration-fast dark:bg-black/50 min-[900px]:hidden" onClick={onClose} />
      <div
        id="primary-navigation-menu"
        className="lumi-mobile-menu fixed inset-y-0 left-0 z-50 flex w-[min(18rem,86vw)] flex-col border-r border-border bg-background pb-[env(safe-area-inset-bottom)] shadow-float animate-in slide-in-from-left-4 fade-in-0 duration-base motion-reduce:animate-none min-[900px]:hidden"
      >
        <div className="flex items-center justify-between pr-2">
          <SidebarBrand onNavigate={onClose} />
          <button type="button" onClick={onClose} aria-label={t("Close navigation")} className="flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-3 hover:text-foreground">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="mx-3 mb-2 flex min-h-11 items-center justify-between gap-3 rounded-lg bg-surface-3 px-3">
          <span className="text-[13px] font-medium text-muted-foreground">{t("Preferences")}</span>
          <div className="flex items-center gap-1">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>
        <AppNav isItemActive={isItemActive} onNavigate={onClose} withDescriptions />
        {footer}
      </div>
    </>
  );
}

export function GuestProjectHeader() {
  const { state } = useLocation();
  const source = publicPortfolioPath(state?.fromPortfolio);
  const { t, language } = useI18n();
  return (
    <header className="shrink-0 border-b border-border px-2 min-[360px]:px-4 sm:px-6">
      <div className="project-content-frame flex h-14 items-center gap-1 min-[360px]:gap-2 sm:gap-5" data-content-layout="contained">
        <Link to="/" aria-label="LumiGap" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <img src={iconImage} alt="" className="size-8 sm:hidden" />
          <img src={logoImage} alt="" className="hidden h-7 sm:block dark:sm:hidden" />
          <img src={logoDarkImage} alt="" className="hidden h-7 dark:sm:block" />
        </Link>
        {source && (
          <Link to={source} data-no-i18n className="inline-flex min-h-10 items-center gap-1.5 rounded-md text-[13px] font-medium text-foreground-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {language === "vi" ? "Quay lại hồ sơ" : "Back to profile"}
          </Link>
        )}
        <div className="ml-auto flex shrink-0 items-center sm:gap-1">
          <div className="hidden sm:block"><LanguageSwitcher /></div>
          <ThemeToggle />
          <Button variant="ghost" size="sm" className="px-2 sm:px-3" asChild><Link to="/login">{t("Sign in")}</Link></Button>
          <Button size="sm" className="hidden sm:inline-flex" asChild><Link to="/register">{t("Sign up")}</Link></Button>
        </div>
      </div>
    </header>
  );
}

/** "Group / Page" trail for the top bar. */
export function TopbarBreadcrumb({ isItemActive }: { isItemActive: (to: string) => boolean }) {
  const { pathname } = useLocation();
  return <BreadcrumbTrail crumbs={resolveCrumbs(pathname, isItemActive)} />;
}

function BreadcrumbTrail({ crumbs }: { crumbs: Crumb[] }) {
  const { t } = useI18n();
  if (crumbs.length === 0) return null;
  return (
    <nav aria-label={t("Breadcrumb")} className="hidden min-w-0 items-center gap-1.5 text-[13px] sm:flex">
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        return (
          <Fragment key={`${crumb.label}-${index}`}>
            {index > 0 ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true" /> : null}
            {crumb.to ? (
              <Link to={crumb.to} className="truncate text-muted-foreground hover:text-foreground">{t(crumb.label)}</Link>
            ) : (
              <span className={last ? "truncate font-medium text-foreground" : "truncate text-muted-foreground"} aria-current={last ? "page" : undefined}>{t(crumb.label)}</span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}

/**
 * Quick paper search in the top bar. Enter opens Search papers with the query;
 * Ctrl/Cmd + K focuses it (or the page's own search box where this is hidden).
 */
export function TopbarSearch({ hidden }: { hidden: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      const target = hidden ? document.querySelector<HTMLInputElement>('form[role="search"] input') : input.current;
      if (!target) return;
      event.preventDefault();
      target.focus();
      target.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hidden]);

  if (hidden) return null;
  return (
    <form
      className="hidden min-w-0 flex-1 max-w-[15rem] md:block min-[900px]:flex-initial min-[900px]:w-full min-[900px]:max-w-[22rem]"
      onSubmit={(event) => {
        event.preventDefault();
        const value = query.trim();
        navigate(value ? `/literature?q=${encodeURIComponent(value)}` : "/literature");
        setQuery("");
        input.current?.blur();
      }}
    >
      <label className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <input
          ref={input}
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t("Search papers")}
          placeholder={t("Search papers, topics, authors…")}
          className="h-8 w-full rounded-md border border-border bg-card/85 pl-8 pr-14 text-[13px] text-foreground placeholder:text-muted-foreground transition-[border-color,box-shadow] hover:border-border-strong focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/15"
        />
        <kbd className="pointer-events-none absolute right-2 rounded border border-border bg-surface-2 px-1.5 font-mono text-[10.5px] leading-[18px] text-muted-foreground" aria-hidden="true">{t("Ctrl K")}</kbd>
      </label>
    </form>
  );
}
