import {
  Bookmark,
  BookOpen,
  CalendarDays,
  Compass,
  FileCheck2,
  FileText,
  FolderKanban,
  House,
  Lightbulb,
  MessagesSquare,
  Search,
  Sparkles,
  Telescope,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface AppNavItem {
  to: string;
  /** English source string, translated with t(). */
  label: string;
  description?: string;
  icon: LucideIcon;
}

export interface AppNavGroup {
  /** English source string; `null` = untitled top group. */
  label: string | null;
  items: readonly AppNavItem[];
}

/** Main app navigation shown in the sidebar and the mobile drawer. */
export const APP_NAV_GROUPS: readonly AppNavGroup[] = [
  {
    label: null,
    items: [
      { to: "/home", label: "Home", icon: House },
      { to: "/literature", label: "Search papers", icon: Search },
    ],
  },
  {
    label: "Explore",
    items: [
      { to: "/trends", label: "Trends", icon: TrendingUp },
      { to: "/research-gaps", label: "Research Gaps", icon: Telescope },
      { to: "/research-briefs", label: "Saved research directions", icon: Lightbulb },
      { to: "/research-gap/discover", label: "Gap Discovery", icon: Compass },
      { to: "/conferences", label: "Conferences", icon: CalendarDays },
      { to: "/docs", label: "Docs", icon: BookOpen },
    ],
  },
  {
    label: "Workspace",
    items: [
      { to: "/reports", label: "Reports", icon: FileText },
      { to: "/projects", label: "Projects", icon: FolderKanban },
      { to: "/bookmarks", label: "Library", icon: Bookmark },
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

export function pathMatches(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

/** Extra breadcrumb labels for routes that are not in the sidebar. */
const EXTRA_CRUMBS: ReadonlyArray<{ prefix: string; label: string; group?: string }> = [
  { prefix: "/papers", label: "Paper", group: "Search papers" },
  { prefix: "/dashboard", label: "Dashboard" },
  { prefix: "/rankings", label: "Rankings" },
  { prefix: "/notifications", label: "Notifications" },
  { prefix: "/profile", label: "Profile" },
  { prefix: "/u", label: "Profile" },
  { prefix: "/academics/contributions", label: "Contributions" },
  { prefix: "/academics", label: "Profile" },
  { prefix: "/settings", label: "Settings" },
  { prefix: "/mentor-workspace", label: "mentorWorkspace.title" },
];

export interface Crumb {
  label: string;
  to?: string;
}

/**
 * Breadcrumb for the top bar: "Group / Page" from the sidebar config, with a
 * trailing "Detail" crumb for nested routes. Labels are English source strings.
 */
export function resolveCrumbs(pathname: string, isItemActive: (to: string) => boolean): Crumb[] {
  for (const group of APP_NAV_GROUPS) {
    const item = group.items.find((candidate) => isItemActive(candidate.to));
    if (!item) continue;
    const crumbs: Crumb[] = [];
    if (group.label) crumbs.push({ label: group.label });
    const nested = pathname !== item.to && pathname.startsWith(`${item.to}/`);
    const parent = item.to === "/projects" ? "/projects?view=directory" : item.to;
    crumbs.push(nested ? { label: item.label, to: parent } : { label: item.label });
    return crumbs;
  }
  const extra = EXTRA_CRUMBS.find((entry) => pathMatches(pathname, entry.prefix));
  if (extra) return extra.group ? [{ label: extra.group, to: "/literature" }, { label: extra.label }] : [{ label: extra.label }];
  return [];
}

/**
 * Pages that bring their own section sidebar (project library, forum
 * categories, settings sections, docs contents). There the app sidebar folds
 * to its icon rail so the two columns do not compete for width.
 */
export function hasSectionSidebar(pathname: string) {
  return /^\/(?:projects|forum|settings|docs)(?:\/|$)/.test(pathname);
}
