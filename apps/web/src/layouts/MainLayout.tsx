import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useMatch, useNavigate } from "react-router-dom";
import { LogOut, User, Bookmark, Coins, GraduationCap, KeyRound, Menu, Trophy } from "lucide-react";

import logoImage from "@/assets/logo.png";
import logoDarkImage from "@/assets/logo-dark.png";
import { Button } from "@/components/ui/button";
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
import { SidebarRailContext } from "@/components/layout/app-shell/sidebar";
import { useAppSidebar } from "@/components/layout/app-shell/use-app-sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { pathMatches } from "@/components/layout/app-shell/nav-config";
import { resolvePostAuthPath, useCurrentUser, useLogout } from "@/features/auth";
import { useCreditBalance } from "@/features/credits";
import { useAuthStore } from "@/stores/auth-store";
import { useBookmarks } from "@/features/bookmarks";
import { useNotifications } from "@/features/notifications";
import { cn } from "@/utils/cn";
import { avatars, getLevel } from "@/utils/level";
import { AvatarImage } from "@/components/ui/user-avatar";
import { formatCompactNumber, formatNumber } from "@/utils";
import { LanguageSwitcher, useI18n } from "@/i18n";
import { isAdminSystemRole } from "@trend/shared-types";
import { isLecturerWorkspaceEligible } from "@/features/auth/utils/lecturer-eligibility";
import { lecturerWorkspaceEntry } from "@/features/auth/utils/lecturer-workspace-entry";
import { storePostLogoutProjectPath } from "@/features/projects/utils/project-workspace-navigation";
import { mentorWorkspaceDestination } from "@/features/projects/utils/mentor-workspace-navigation";
import { AppNav, AppSidebarHeader, GuestProjectHeader, MobileNavDrawer, SidebarAccountCard, TopbarBreadcrumb, TopbarSearch } from "./main-layout-shell";
import "./app-header.css";

const NotificationMenu = lazy(() => import("@/features/notifications/components/notification-menu"));

function PageLoadingFallback() {
  return <RouteAwarePageSkeleton />;
}

/**
 * App shell: a 240px sidebar on the misted page ground, a thin top bar
 * (breadcrumb, quick search, notifications, preferences, account) and the
 * page workspace. The sidebar folds to a 60px icon rail (button or Ctrl/Cmd+B,
 * automatically on pages with their own section sidebar: use-app-sidebar.ts).
 * Below 900px it becomes a drawer behind "Toggle Menu".
 */
export function MainLayout() {
  const project = useMatch("/projects/:id");
  const signedIn = useAuthStore(s => !!s.tokens?.accessToken);
  if (project && !signedIn) {
    return (
      <div className="project-workspace flex h-dvh flex-col bg-card">
        <GuestProjectHeader />
        <main key={project.params.id} className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<PageLoadingFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    );
  }
  return <AppLayout />;
}

function AppLayout() {
  const location = useLocation();
  const publicProjectPreview = Boolean(useMatch("/projects/:id")) && new URLSearchParams(location.search).get("preview") === "public";
  const isHomeSurface = location.pathname === "/home" || location.pathname === "/" || location.pathname === "/literature";
  const isProjectsSurface = location.pathname === "/projects" || location.pathname.startsWith("/projects/");
  const isForumSurface = location.pathname === "/forum" || location.pathname.startsWith("/forum/") || /^\/(?:u|academics)\/[^/]+\/(?:activity|summary)\/?$/.test(location.pathname);
  const isCommunitySurface = /^\/communities(\/|$)/.test(location.pathname);
  // Forum and Communities have their own surface rules; Home also owns "/"; the rest match by path prefix.
  const isNavItemActive = (to: string) => to === "/forum"
    ? isForumSurface
    : to === "/communities"
      ? isCommunitySurface
      : to === "/home"
        ? location.pathname === "/home" || location.pathname === "/"
        : pathMatches(location.pathname, to);
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const closeMobileMenu = useCallback(() => setIsMobileMenuOpen(false), []);
  const sidebar = useAppSidebar(location.pathname);
  const sidebarRef = useRef<HTMLElement>(null);
  const { t } = useI18n();

  // A peeking sidebar (over a page with its own sidebar) closes on Escape or a click outside it.
  const { overlay: isSidebarPeeking, closePeek } = sidebar;
  useEffect(() => {
    if (!isSidebarPeeking) return;
    const onPointerDown = (event: PointerEvent) => { if (!sidebarRef.current?.contains(event.target as Node)) closePeek(); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") closePeek(); };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isSidebarPeeking, closePeek]);

  useEffect(() => {
    const updateHeader = () => setIsHeaderScrolled(window.scrollY > 8);
    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });
    return () => window.removeEventListener("scroll", updateHeader);
  }, []);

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
  }, [location.pathname]);

  const isAuthed = useAuthStore((s) => !!s.tokens?.accessToken);
  const user = useAuthStore((s) => s.user);
  const currentUserQuery = useCurrentUser();
  const notificationsEnabled = isAuthed && !currentUserQuery.isFetching && !!currentUserQuery.data?.user;
  const { data: notifications, isLoading: notificationsLoading, refetch: refreshNotifications } = useNotifications({ enabled: notificationsEnabled });
  const currentUserData = currentUserQuery.data;
  const activeUser = currentUserData?.user ?? user;
  const { data: balanceData } = useCreditBalance({ enabled: isAuthed && !currentUserQuery.isFetching && !!currentUserData?.user });
  const credits = balanceData?.credits ?? activeUser?.credits;
  const creditBalanceLabel = `${t("Balance:")} ${credits === undefined ? "—" : formatNumber(credits)} ${t("credits")}`;

  const unreadCount = notifications?.filter((n) => !n.isRead).length || 0;

  if (!publicProjectPreview && isAuthed && (currentUserQuery.isLoading || currentUserQuery.isPlaceholderData)) {
    return <AppLoading />;
  }

  if (!publicProjectPreview && isAuthed && !currentUserQuery.isFetching && currentUserData?.user) {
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
    return <main className="h-dvh min-w-0 overflow-hidden"><Suspense fallback={<PageSkeleton variant="manuscript-editor" />}><Outlet /></Suspense></main>;
  }

  const accountCard = isAuthed && !isAdminSystemRole(activeUser?.systemRole)
    ? <SidebarAccountCard points={currentUserData?.user?.points ?? activeUser?.points} credits={credits} avatarUrl={currentUserData?.user?.avatarUrl ?? activeUser?.avatarUrl} onNavigate={closeMobileMenu} />
    : null;

  return (
    <div
      className={cn("lumi-app-shell min-h-screen", (sidebar.collapsed || sidebar.overlay) && "lumi-app-shell--rail", isForumSurface || isCommunitySurface ? "lumi-surface" : "lumi-glass-canvas", isForumSurface && "forum-app-shell", isForumSurface && isHeaderScrolled && "forum-app-shell--scrolled", isHomeSurface && "home-app-shell", isProjectsSurface && "projects-app-shell")}
    >
      <aside
        ref={sidebarRef}
        id="app-sidebar"
        data-collapsed={sidebar.collapsed ? "true" : undefined}
        data-overlay={sidebar.overlay ? "true" : undefined}
        className="lumi-app-sidebar fixed inset-y-0 left-0 z-40 hidden flex-col overflow-hidden border-r border-border/80 min-[900px]:flex"
      >
        <TooltipProvider delayDuration={150} skipDelayDuration={300}>
          <SidebarRailContext.Provider value={sidebar.collapsed}>
            <AppSidebarHeader collapsed={sidebar.collapsed} onToggle={sidebar.toggle} />
            <AppNav isItemActive={isNavItemActive} />
            {accountCard}
          </SidebarRailContext.Provider>
        </TooltipProvider>
      </aside>

      {isMobileMenuOpen ? <MobileNavDrawer isItemActive={isNavItemActive} onClose={closeMobileMenu} footer={accountCard} /> : null}

      <div className="lumi-app-column flex min-h-screen min-w-0 flex-col">
        <header className={cn("lumi-app-header sticky top-0 z-30 h-[var(--app-header-height)] shrink-0", isAuthed && "lumi-app-header--authed", isForumSurface && "forum-app-header", isHeaderScrolled && "lumi-app-header--scrolled")}>
          <div className="lumi-app-nav-inner flex h-full min-w-0 items-center gap-2 px-3 sm:gap-3 sm:px-6">
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 min-[900px]:hidden"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              aria-label={t("Toggle Menu")}
              aria-expanded={isMobileMenuOpen}
              aria-controls="primary-navigation-menu"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <Link to="/" className="flex shrink-0 select-none items-center min-[900px]:hidden">
              <img src={logoImage} alt="LumiGap" className="h-7 w-auto max-w-[7.5rem] object-contain dark:hidden" />
              <img src={logoDarkImage} alt="LumiGap" className="hidden h-7 w-auto max-w-[7.5rem] object-contain dark:block" />
            </Link>
            <div className="hidden min-w-0 flex-1 min-[900px]:block"><TopbarBreadcrumb isItemActive={isNavItemActive} /></div>
            <div className="flex-1 md:hidden min-[900px]:hidden" />
            <TopbarSearch hidden={isHomeSurface} />

            <div className="forum-app-controls flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-1">
              {isAuthed && <Link to="/settings/credits" className="header-credit-balance min-[900px]:hidden" aria-label={creditBalanceLabel} title={`${creditBalanceLabel} · ${t("Wallet & credit history")}`}>
                <Coins aria-hidden="true" />
                <span className="header-credit-full">{credits === undefined ? "—" : formatNumber(credits)}</span>
                <span className="header-credit-compact" aria-hidden="true">{credits === undefined ? "—" : formatCompactNumber(credits)}</span>
                <span className="header-credit-label">{t("credits")}</span>
              </Link>}
              {isAuthed && (
                <Suspense fallback={<span className="h-9 w-9" aria-hidden="true" />}>
                  <NotificationMenu notifications={notifications} isLoading={notificationsLoading} unreadCount={unreadCount} isAdmin={isAdminSystemRole(activeUser?.systemRole)}
                    onOpen={notificationsEnabled ? () => void refreshNotifications({ cancelRefetch: false }) : undefined} />
                </Suspense>
              )}
              <div className="hidden sm:block"><LanguageSwitcher /></div>
              <div className="hidden sm:block"><ThemeToggle /></div>
              <UserMenu credits={credits} />
            </div>
          </div>
        </header>
        <main className={cn("relative min-w-0 flex-1", isForumSurface || isHomeSurface || isProjectsSurface ? "w-full p-0" : "lumi-app-content mx-auto w-full max-w-[1320px] px-4 py-5 sm:px-7 sm:py-7")}>
          <Suspense fallback={<PageLoadingFallback />}>
            <RouteTransition><Outlet /></RouteTransition>
          </Suspense>
        </main>
        {!isForumSurface && !isProjectsSurface ? <footer className={isCommunitySurface ? "mt-auto border-t py-5 font-sans dark:bg-[var(--lumi-surface)]" : "lumi-app-footer mt-auto border-t border-border/70 py-5"}>
          <div className="mx-auto flex w-full max-w-[1320px] flex-col items-center justify-between gap-3 px-4 text-center text-xs text-muted-foreground sm:px-7 md:flex-row md:text-left">
            <p className="max-w-full break-words">&copy; {new Date().getFullYear()} {t("Tori Team. All rights reserved.")}</p>
            <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 md:justify-end">
              {/* Only pages that exist: there is no privacy, terms or support page yet. */}
              <Link to="/docs" className="transition-colors hover:text-foreground">{t("Docs")}</Link>
            </div>
          </div>
        </footer> : null}
      </div>
    </div>
  );
}

function UserMenu({ credits }: { credits?: number }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const isAuthed = useAuthStore((s) => !!s.tokens?.accessToken);
  const currentUserQuery = useCurrentUser();
  const data = currentUserQuery.data;
  const logout = useLogout();
  // Defer fetching full bookmarks until the user actually opens the account menu.
  const { data: bookmarks } = useBookmarks({ enabled: isAuthed && menuOpen && !currentUserQuery.isFetching && !!data?.user });
  const bookmarkCount = bookmarks?.filter((b) => {
    if (b.targetKind === "paper") return !!b.paperDetail;
    if (b.targetKind === "report") return !!b.reportDetail;
    return false;
  }).length || 0;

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
  const avatarUrl = data?.user?.avatarUrl;
  const systemRole = data?.user?.systemRole;
  const points = data?.user?.points ?? 0;
  const currentLevel = getLevel(points);
  const levelAvatar = avatars[currentLevel];
  const mentorEntry = lecturerWorkspaceEntry({ academicRole: data?.user.academicRole, positionVerificationStatus: data?.user.positionVerificationStatus,
    requiresEmailReverification: data?.user.requiresEmailReverification, eligible: isLecturerWorkspaceEligible(data?.user) });

  return (
    <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-10 w-10 rounded-full sm:h-9 sm:w-9"
          aria-label={t("Account")}
        >
          {!isAdminSystemRole(systemRole) ? (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-card">
              <AvatarImage
                src={avatarUrl}
                alt={fullName}
                loading="eager"
                className="h-full w-full rounded-full object-cover"
                fallback={<img src={levelAvatar} alt={`Level ${currentLevel}`} className="h-full w-full rounded-full object-contain p-0.5" />}
              />
            </div>
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-surface-3">
              <AvatarImage
                src={avatarUrl}
                alt={fullName}
                loading="eager"
                className="h-full w-full rounded-full object-cover"
                fallback={<User className="h-4 w-4 text-muted-foreground" />}
              />
            </div>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="z-[9999] w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="truncate text-sm font-medium leading-none text-foreground">{fullName}</p>
            <p className="truncate text-xs leading-none text-muted-foreground">{email}</p>
          </div>
        </DropdownMenuLabel>
        {!isAdminSystemRole(systemRole) && (
          <>
            <DropdownMenuSeparator />
            <button type="button" onClick={() => navigate("/settings/credits")} className="w-full space-y-0.5 rounded-md bg-surface-2 px-3 py-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-primary-soft">
              <div className="flex items-center justify-between">
                <span>{t("Level")}</span>
                <span className="font-mono font-medium text-foreground">{currentLevel}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>{t("Balance:")}</span>
                <span className="font-mono font-medium text-primary">{credits === undefined ? "—" : formatNumber(credits)} {t("credits")}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>{t("Points:")}</span>
                <span className="font-mono font-medium text-[hsl(24_70%_42%)] dark:text-apricot">{formatNumber(points)} {t("pts")}</span>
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
        {mentorEntry && (
          <DropdownMenuItem
            onMouseEnter={() => prefetchRouteChunk(mentorEntry.to)}
            onFocus={() => prefetchRouteChunk(mentorEntry.to)}
            onSelect={() => navigate(mentorEntry.to)}
          >
            <GraduationCap className="mr-2 h-4 w-4" />{t(mentorEntry.label)}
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
            <span className="ml-3 rounded-full bg-surface-3 px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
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
            void logout.mutateAsync().catch(() => undefined).finally(() => {
              navigate("/login", { replace: true });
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
