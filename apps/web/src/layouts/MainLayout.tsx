import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogOut, User, Bookmark, BookOpen, CalendarDays, ChevronDown, ChevronRight, Coins, Compass, FileCheck2, FileText, FolderKanban, GraduationCap, KeyRound, Menu, MessagesSquare, Sparkles, Telescope, TrendingUp, Trophy, Users, X, type LucideIcon } from "lucide-react";

import logoImage from "@/assets/logo.png";
import logoDarkImage from "@/assets/logo-dark.png";
import { Button } from "@/components/ui/button";
import { HoverLens } from "@/components/ui/hover-lens";
import { RouteTransition } from "@/components/route-transition";
import { AppLoading, PageSkeleton, RouteAwarePageSkeleton } from "@/components/loading";
import { prefetchRouteChunk } from "@/routes/route-prefetch";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { resolvePostAuthPath, useCurrentUser, useLogout } from "@/features/auth";
import { useCreditBalance } from "@/features/credits";
import { useAuthStore } from "@/stores/auth-store";
import { useBookmarks } from "@/features/bookmarks";
import { useNotifications } from "@/features/notifications";
import { cn } from "@/utils/cn";
import { avatars, getLevel } from "@/utils/level";
import { formatCompactNumber, formatNumber } from "@/utils";
import { LanguageSwitcher, useI18n } from "@/i18n";
import { isAdminSystemRole } from "@trend/shared-types";
import { isLecturerWorkspaceEligible } from "@/features/auth/utils/lecturer-eligibility";
import { storePostLogoutProjectPath } from "@/features/projects/utils/project-workspace-navigation";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import "./app-header.css";

const NotificationMenu = lazy(() => import("@/features/notifications/components/notification-menu"));

interface NavItem { to: string; label: string; description?: string; icon: LucideIcon }
interface NavGroup { label: string; items: readonly NavItem[] }

const navGroups: readonly NavGroup[] = [
  {
    label: "Explore",
    items: [
      { to: "/trends", label: "Trends", icon: TrendingUp },
      { to: "/docs", label: "Docs", icon: BookOpen },
      { to: "/research-gaps", label: "Research Gaps", icon: Telescope },
      { to: "/research-gap/discover", label: "Gap Discovery", icon: Compass },
      { to: "/conferences", label: "Conferences", icon: CalendarDays },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/reports", label: "Reports", icon: FileText },
      { to: "/projects", label: "Projects", icon: FolderKanban },
    ],
  },
  {
    label: "Community",
    items: [
      { to: "/forum", label: "Research Forum", description: "Discussions across the platform", icon: MessagesSquare },
      { to: "/communities", label: "Research Communities", description: "Groups by research direction", icon: Users },
    ],
  },
  {
    label: "Paper Tools",
    items: [
      { to: "/papers/review", label: "AI Review", icon: Sparkles },
      { to: "/papers/format-check", label: "Format Check", icon: FileCheck2 },
    ],
  },
];

function NavItemIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] transition-[background-color,color,transform] duration-base ease-spring group-hover/nav:scale-105",
        active ? "bg-primary text-primary-foreground shadow-sm" : "bg-foreground/[0.06] text-foreground/70 group-hover/nav:bg-primary/10 group-hover/nav:text-primary dark:bg-white/[0.08]",
      )}
    >
      <Icon className="h-4 w-4" strokeWidth={2.1} />
    </span>
  );
}

function pathMatches(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function DesktopNavDropdown({
  label,
  items,
  isItemActive,
  open,
  onOpen,
  onClose,
  onDismiss,
}: {
  label: string;
  items: ReadonlyArray<NavItem>;
  isItemActive: (to: string) => boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onDismiss: () => void;
}) {
  const active = items.some((item) => isItemActive(item.to));
  const hasDescriptions = items.some((item) => item.description);

  return (
    <div
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") onOpen();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") onClose();
      }}
    >
      <DropdownMenu
        modal={false}
        open={open}
        onOpenChange={(nextOpen) => (nextOpen ? onOpen() : onDismiss())}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            data-active={active || undefined}
            className={cn(
              "h-10 shrink-0 gap-1.5 rounded-pill px-3.5 text-[15px] font-semibold [&[data-state=open]>svg]:rotate-180",
              active
                ? "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary dark:bg-primary/20"
                : "text-foreground/75 hover:text-foreground data-[state=open]:bg-foreground/[0.06] data-[state=open]:text-foreground dark:data-[state=open]:bg-white/[0.08]",
            )}
          >
            {label}
            <ChevronDown className="h-3.5 w-3.5 opacity-60 transition-transform duration-base ease-spring" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={8}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") onOpen();
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") onClose();
          }}
          className={cn(hasDescriptions ? "w-80" : "w-56")}
        >
          {items.map((item) => {
            const itemActive = isItemActive(item.to);
            return (
              <DropdownMenuItem key={item.to} asChild>
                <Link
                  to={item.to}
                  aria-current={itemActive ? "page" : undefined}
                  onMouseEnter={() => prefetchRouteChunk(item.to)}
                  onFocus={() => prefetchRouteChunk(item.to)}
                  className={cn(
                    "group/nav flex w-full items-center gap-3 rounded-xl px-2.5 py-2 font-medium",
                    itemActive && "bg-primary/10 font-semibold text-primary dark:bg-primary/20",
                  )}
                >
                  <NavItemIcon icon={item.icon} active={itemActive} />
                  <span className="flex min-w-0 flex-col">
                    <span>{item.label}</span>
                    {item.description ? <span className="block text-xs font-normal leading-4 text-muted-foreground">{item.description}</span> : null}
                  </span>
                </Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function PageLoadingFallback() {
  return <RouteAwarePageSkeleton />;
}

export function MainLayout() {
  const location = useLocation();
  const isHomeSurface = location.pathname === "/home" || location.pathname === "/" || location.pathname === "/literature";
  const isProjectsSurface = location.pathname === "/projects" || location.pathname.startsWith("/projects/");
  const isForumSurface = location.pathname === "/forum" || location.pathname.startsWith("/forum/") || /^\/(?:u|academics)\/[^/]+\/(?:activity|summary)\/?$/.test(location.pathname);
  const isCommunitySurface = /^\/communities(\/|$)/.test(location.pathname);
  // The Community group holds two surfaces; every other group matches by path prefix.
  const isNavItemActive = (to: string) => to === "/forum" ? isForumSurface : to === "/communities" ? isCommunitySurface : pathMatches(location.pathname, to);
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeDesktopMenu, setActiveDesktopMenu] = useState<string | null>(null);
  const desktopMenuCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { t, language } = useI18n();
  const [lecturerPromptDismissed, setLecturerPromptDismissed] = useState(false);

  useEffect(() => {
    if (!isForumSurface) return;
    const updateHeader = () => setIsHeaderScrolled(window.scrollY > 24);
    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });
    return () => window.removeEventListener("scroll", updateHeader);
  }, [isForumSurface]);

  const cancelDesktopMenuClose = useCallback(() => {
    if (desktopMenuCloseTimer.current) {
      clearTimeout(desktopMenuCloseTimer.current);
      desktopMenuCloseTimer.current = null;
    }
  }, []);

  const openDesktopMenu = useCallback((label: string) => {
    cancelDesktopMenuClose();
    setActiveDesktopMenu(label);
  }, [cancelDesktopMenuClose]);

  const scheduleDesktopMenuClose = useCallback(() => {
    cancelDesktopMenuClose();
    desktopMenuCloseTimer.current = setTimeout(() => setActiveDesktopMenu(null), 140);
  }, [cancelDesktopMenuClose]);

  const dismissDesktopMenu = useCallback(() => {
    cancelDesktopMenuClose();
    setActiveDesktopMenu(null);
  }, [cancelDesktopMenuClose]);

  useEffect(() => cancelDesktopMenuClose, [cancelDesktopMenuClose]);
  // While the phone menu is open: Escape closes it and the page behind stops scrolling.
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setIsMobileMenuOpen(false); };
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobileMenuOpen]);
  useEffect(() => {
    setIsMobileMenuOpen(false);
    dismissDesktopMenu();
  }, [dismissDesktopMenu, location.pathname]);

  const isAuthed = useAuthStore((s) => !!s.tokens?.accessToken);
  const user = useAuthStore((s) => s.user);
  const currentUserQuery = useCurrentUser();
  const { data: bookmarks } = useBookmarks({ enabled: isAuthed && !currentUserQuery.isFetching && !!currentUserQuery.data?.user });
  const { data: notifications, isLoading: notificationsLoading } = useNotifications({ enabled: isAuthed && !currentUserQuery.isFetching && !!currentUserQuery.data?.user });
  const currentUserData = currentUserQuery.data;
  const activeUser = currentUserData?.user ?? user;
  const canAccessLecturerWorkspace = isLecturerWorkspaceEligible(activeUser);
  const { data: balanceData } = useCreditBalance({ enabled: isAuthed && !currentUserQuery.isFetching && !!currentUserData?.user });
  const credits = balanceData?.credits ?? activeUser?.credits;
  const creditBalanceLabel = `${t("Balance:")} ${credits === undefined ? "—" : formatNumber(credits)} ${t("credits")}`;

  const unreadCount = notifications?.filter((n) => !n.isRead).length || 0;

  const validBookmarksCount = bookmarks?.filter((b) => {
    if (b.targetKind === "paper") return !!b.paperDetail;
    if (b.targetKind === "report") return !!b.reportDetail;
    return false;
  }).length || 0;

  if (isAuthed && (currentUserQuery.isLoading || currentUserQuery.isPlaceholderData)) {
    return <AppLoading />;
  }

  if (isAuthed && !currentUserQuery.isFetching && currentUserData?.user) {
    const currentPath = `${location.pathname}${location.search}${location.hash}`;
    const destination = resolvePostAuthPath(currentUserData.user, currentPath);
    if (destination !== currentPath) {
      return <Navigate to={destination} state={{ from: currentPath }} replace />;
    }
    // Existing bookmarks and notification URLs enter the Lecturer Workspace shell ONLY
    // when the user is an eligible verified lecturer.
    if (isLecturerWorkspaceEligible(currentUserData.user) && /^\/(reviews|review-requests|review-templates)(\/|$)/.test(location.pathname)) {
      const mentorPath = mentorWorkspaceDestination(location.pathname.replace(/\/$/, ""));
      if (mentorPath.startsWith("/mentor-workspace?")) {
        const search = new URLSearchParams(location.search);
        new URLSearchParams(mentorPath.split("?")[1]).forEach((value, key) => search.set(key, value));
        return <Navigate to={`/mentor-workspace?${search}${location.hash}`} replace />;
      }
    }
  }

  if (/^\/projects\/[^/]+\/manuscripts\/[^/]+\/?$/.test(location.pathname)) {
    return <main className="min-w-0"><Suspense fallback={<PageSkeleton variant="manuscript-editor" />}><Outlet /></Suspense></main>;
  }

  const showOnboardingLecturerPrompt = Boolean(
    isAuthed
    && activeUser?.id
    && activeUser.academicRole === "LECTURER"
    && !canAccessLecturerWorkspace
    && !lecturerPromptDismissed
    && !location.pathname.startsWith("/settings/verification/lecturer")
    && typeof window !== "undefined"
    && (() => {
      try {
        return sessionStorage.getItem(`lumigap.lecturerVerifyPrompt.${activeUser.id}`) === "1";
      } catch {
        return false;
      }
    })(),
  );

  const dismissOnboardingLecturerPrompt = () => {
    setLecturerPromptDismissed(true);
    if (activeUser?.id) {
      try {
        sessionStorage.removeItem(`lumigap.lecturerVerifyPrompt.${activeUser.id}`);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div
      className={cn("lumi-app-shell flex min-h-screen flex-col", isForumSurface || isCommunitySurface ? "lumi-surface" : "lumi-glass-canvas", isForumSurface && "forum-app-shell", isForumSurface && isHeaderScrolled && "forum-app-shell--scrolled", isHomeSurface && "home-app-shell", isProjectsSurface && "projects-app-shell")}
    >
      {isMobileMenuOpen ? (
        <div
          aria-hidden="true"
          className="lumi-menu-scrim fixed inset-0 z-40 bg-slate-950/30 animate-in fade-in-0 duration-base dark:bg-black/50 min-[1180px]:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      ) : null}
      <header className={cn("lumi-app-header sticky z-50 h-[var(--app-header-height)] shrink-0", isAuthed && "lumi-app-header--authed", isForumSurface && "forum-app-header")}>
        <div className="lumi-app-nav-inner mx-auto grid h-full w-full min-w-0 grid-cols-[minmax(0,auto)_1fr_auto] items-center gap-1 sm:gap-4">
          <Link to="/" className="forum-app-brand flex h-full min-w-0 shrink select-none items-center">
            <img
              src={logoImage}
              alt="LumiGap"
              className="h-9 w-auto max-w-[7rem] object-contain dark:hidden min-[420px]:max-w-[9rem] sm:h-10 sm:max-w-none"
            />
            <img
              src={logoDarkImage}
              alt="LumiGap"
              className="hidden h-9 w-auto max-w-[7rem] object-contain dark:block min-[420px]:max-w-[9rem] sm:h-10 sm:max-w-none"
            />
          </Link>

          <nav
            aria-label={t("Primary navigation")}
            className="hidden items-center justify-self-center gap-0.5 whitespace-nowrap min-[1180px]:flex"
          >
            <HoverLens className="flex items-center gap-0.5">
            {navGroups.map((group) => (
              <DesktopNavDropdown
                key={group.label}
                label={t(group.label)}
                isItemActive={isNavItemActive}
                items={group.items.map((item) => ({ ...item, label: t(item.label), description: item.description ? t(item.description) : undefined }))}
                open={activeDesktopMenu === group.label}
                onOpen={() => openDesktopMenu(group.label)}
                onClose={scheduleDesktopMenuClose}
                onDismiss={dismissDesktopMenu}
              />
            ))}
            </HoverLens>
          </nav>

          <div className="forum-app-controls flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-2">
            {isAuthed && <Link to="/settings/credits" className="header-credit-balance" aria-label={creditBalanceLabel} title={`${creditBalanceLabel} · ${t("Wallet & credit history")}`}>
              <Coins aria-hidden="true" />
              <span className="header-credit-full">{credits === undefined ? "—" : formatNumber(credits)}</span>
              <span className="header-credit-compact" aria-hidden="true">{credits === undefined ? "—" : formatCompactNumber(credits)}</span>
              <span className="header-credit-label">{t("credits")}</span>
            </Link>}
            <div className="hidden sm:block"><ThemeToggle /></div>
            <div className="hidden sm:block"><LanguageSwitcher /></div>
            {isAuthed && (
              <Suspense fallback={<span className="h-10 w-10" aria-hidden="true" />}>
                <NotificationMenu notifications={notifications} isLoading={notificationsLoading} unreadCount={unreadCount} isAdmin={isAdminSystemRole(activeUser?.systemRole)} />
              </Suspense>
            )}
            <UserMenu bookmarkCount={validBookmarksCount} credits={credits} />

            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 min-[1180px]:hidden"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              aria-label={t("Toggle Menu")}
              aria-expanded={isMobileMenuOpen}
              aria-controls="primary-navigation-menu"
            >
              {isMobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
          </div>
        </div>

        {isMobileMenuOpen && (
          <div
            id="primary-navigation-menu"
            className="glass-overlay lumi-mobile-menu bg-popover absolute left-0 right-0 top-[var(--app-header-height)] z-40 max-h-[calc(100dvh-var(--app-header-offset)-12px)] origin-top animate-glass-pop overflow-y-auto overscroll-y-contain pb-[env(safe-area-inset-bottom)] shadow-float motion-reduce:animate-none min-[1180px]:hidden"
          >
            <nav aria-label={t("Primary navigation")} className="mx-auto grid max-w-5xl gap-4 px-4 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-foreground/[0.05] px-3 sm:hidden dark:bg-white/[0.06]">
                <span className="text-sm font-semibold text-muted-foreground">{t("Preferences")}</span>
                <div className="flex items-center gap-2">
                  <LanguageSwitcher />
                  <ThemeToggle />
                </div>
              </div>
              {navGroups.map((group, index) => (
                <div key={group.label} className="lumi-stagger-item space-y-1" style={{ "--stagger-index": index + 1 } as CSSProperties}>
                  <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{t(group.label)}</p>
                  {group.items.map((item) => (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setIsMobileMenuOpen(false)}
                      aria-current={isNavItemActive(item.to) ? "page" : undefined}
                      className={cn(
                        "group/nav flex min-h-12 items-center gap-3 rounded-2xl px-2.5 py-2 text-sm font-semibold transition-[background-color,color,transform] duration-base ease-spring active:scale-[0.98]",
                        isNavItemActive(item.to)
                          ? "bg-primary/10 text-primary dark:bg-primary/20"
                          : "text-foreground hover:bg-foreground/[0.05] dark:hover:bg-white/[0.06]",
                      )}
                    >
                      <NavItemIcon icon={item.icon} active={isNavItemActive(item.to)} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        {t(item.label)}
                        {item.description ? <span className="mt-0.5 block text-xs font-normal leading-4 text-muted-foreground">{t(item.description)}</span> : null}
                      </span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground/60" />
                    </Link>
                  ))}
                </div>
              ))}
            </nav>
          </div>
        )}
      </header>
      <main className={cn("relative min-w-0 flex-1", isForumSurface || isHomeSurface || isProjectsSurface ? "w-full p-0" : "container mx-auto w-full px-4 py-5 sm:px-6 sm:py-8 lg:px-8")}>
        {showOnboardingLecturerPrompt ? (
          <div
            role="status"
            className="mx-auto mb-4 flex max-w-5xl flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-sm text-slate-900 shadow-2xs sm:flex-row sm:items-center sm:justify-between dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-slate-100"
          >
            <div className="flex items-start gap-2.5">
              <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <p className="text-xs leading-5 sm:text-sm">
                {language === "vi"
                  ? "Xác minh vị trí giảng viên để sử dụng các chức năng hướng dẫn và phản biện học thuật."
                  : "Verify your Lecturer position to access mentoring and academic review features."}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button size="sm" asChild onClick={dismissOnboardingLecturerPrompt}>
                <Link to="/settings/verification/lecturer">
                  {language === "vi" ? "Bắt đầu xác minh" : "Start verification"}
                </Link>
              </Button>
              <Button size="sm" variant="ghost" onClick={dismissOnboardingLecturerPrompt}>
                {language === "vi" ? "Để sau" : "Later"}
              </Button>
            </div>
          </div>
        ) : null}
        <Suspense fallback={<PageLoadingFallback />}>
          <RouteTransition><Outlet /></RouteTransition>
        </Suspense>
      </main>
      {!isForumSurface && !isProjectsSurface ? <footer className={isCommunitySurface ? "border-t bg-white py-6 mt-auto font-sans dark:bg-[var(--lumi-surface)]" : "lumi-app-footer mt-auto border-t border-[hsl(var(--glass-border))] bg-[hsl(var(--glass-bg))] py-6 backdrop-blur-xl"}>
        <div className="container mx-auto flex flex-col items-center justify-between px-4 text-center text-xs font-medium text-muted-foreground sm:px-6 md:flex-row md:text-left lg:px-8">
          <p className="max-w-full break-words">&copy; {new Date().getFullYear()} {t("Tori Team. All rights reserved.")}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2 md:mt-0 md:justify-end">
            <Link to="#" className="transition-colors hover:text-foreground">{t("Privacy Policy")}</Link>
            <Link to="#" className="transition-colors hover:text-foreground">{t("Terms of Service")}</Link>
            <Link to="#" className="transition-colors hover:text-foreground">{t("Contact Support")}</Link>
          </div>
        </div>
      </footer> : null}
    </div>
  );
}

function UserMenu({ bookmarkCount, credits }: { bookmarkCount: number; credits?: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const isAuthed = useAuthStore((s) => !!s.tokens?.accessToken);
  const currentUserQuery = useCurrentUser();
  const data = currentUserQuery.data;
  const logout = useLogout();

  if (!isAuthed) {
    return (
      <>
        <Button variant="ghost" size="sm" className="hidden sm:inline-flex" asChild>
          <Link to="/login">{t("Sign in")}</Link>
        </Button>
        <Button size="sm" asChild>
          <Link to="/register">{t("Sign up")}</Link>
        </Button>
      </>
    );
  }

  const email = data?.user?.email ?? t("Account");
  const fullName = data?.user?.fullName || email;
  const systemRole = data?.user?.systemRole;
  const points = data?.user?.points ?? 0;
  const currentLevel = getLevel(points);
  const levelAvatar = avatars[currentLevel];

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-10 w-10 rounded-full hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          aria-label={t("Account")}
        >
          {!isAdminSystemRole(systemRole) ? (
            <div className="w-9 h-9 rounded-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center p-0.5 overflow-hidden shrink-0 shadow-sm">
              <img src={levelAvatar} alt={`Level ${currentLevel}`} className="w-full h-full object-contain rounded-full" />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0 shadow-sm">
              <User className="h-4 w-4 text-slate-500" />
            </div>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 z-[9999] bg-white dark:bg-zinc-950 shadow-xl border border-slate-200 dark:border-slate-800">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none text-slate-900 dark:text-white truncate">{fullName}</p>
            <p className="text-xs leading-none text-slate-500 truncate">{email}</p>
          </div>
        </DropdownMenuLabel>
        {!isAdminSystemRole(systemRole) && (
          <>
            <DropdownMenuSeparator />
            <button type="button" onClick={() => navigate("/settings/credits")} className="w-full rounded-md bg-slate-50/50 px-3 py-2 text-left text-xs font-semibold text-slate-500 transition-colors hover:bg-primary/15 dark:bg-zinc-900/30 dark:hover:bg-primary/15">
              <div className="flex justify-between items-center">
                <span>{t("Level")}</span>
                <span className="font-bold text-slate-700 dark:text-slate-200">{currentLevel}</span>
              </div>
              <div className="flex justify-between items-center">
                <span>{t("Balance:")}</span>
                <span className="text-indigo-600 dark:text-indigo-400 font-bold">{credits === undefined ? "—" : formatNumber(credits)} {t("credits")}</span>
              </div>
              <div className="flex justify-between items-center">
                <span>{t("Points:")}</span>
                <span className="text-amber-600 dark:text-amber-500 font-bold">{formatNumber(points)} {t("pts")}</span>
              </div>
            </button>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onMouseEnter={() => prefetchRouteChunk("/profile")}
          onFocus={() => prefetchRouteChunk("/profile")}
          onSelect={() => navigate("/profile")}
        >
          <User className="mr-2 h-4 w-4" />
          {t("Profile")}
        </DropdownMenuItem>
        {isLecturerWorkspaceEligible(data?.user) && (
          <DropdownMenuItem
            onMouseEnter={() => prefetchRouteChunk("/mentor-workspace")}
            onFocus={() => prefetchRouteChunk("/mentor-workspace")}
            onSelect={() => navigate("/mentor-workspace")}
          >
            <GraduationCap className="mr-2 h-4 w-4" />{t("mentorWorkspace.title")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => navigate("/settings/security")}>
          <KeyRound className="mr-2 h-4 w-4" />
          {t("Security & password")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/bookmarks")}>
          <Bookmark className="mr-2 h-4 w-4" />
          <span className="flex-1">{t("Bookmarks")}</span>
          {bookmarkCount > 0 && (
            <span className="ml-3 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-slate-300">
              {bookmarkCount}
            </span>
          )}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate("/rankings")}>
          <Trophy className="mr-2 h-4 w-4" />
          {t("Rankings")}
        </DropdownMenuItem>
        {isAdminSystemRole(systemRole) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/admin")}>
              {t("Admin")}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            const userId = useAuthStore.getState().user?.id ?? data?.user?.id;
            storePostLogoutProjectPath(userId, `${location.pathname}${location.search}${location.hash}`);
            logout.mutate(undefined, {
              onSettled: () => navigate("/login", { replace: true }),
            });
          }}
        >
          <LogOut className="mr-2 h-4 w-4" />
          {t("Sign out")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

