import { useRef, type ComponentType, type KeyboardEvent } from "react";
import { BookOpen, Compass, FileText, Send, MessageSquare, Users, Award, GraduationCap, LayoutDashboard, ListChecks, NotebookPen, PackageCheck } from "lucide-react";
import { useI18n } from "@/i18n";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type ProjectTab = "overview" | "plan" | "tasks" | "papers" | "members" | "contributions" | "gaps" | "chat" | "support" | "submissions" | "manuscripts" | "outcomes";

export const projectSections: Array<{
  key: ProjectTab;
  label: string;
  group: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { key: "overview", label: "Overview", group: "Workspace", icon: LayoutDashboard },
  { key: "papers", label: "Literature", group: "Research", icon: BookOpen },
  { key: "gaps", label: "Research Gaps", group: "Research", icon: Compass },
  { key: "tasks", label: "Tasks", group: "Collaboration", icon: ListChecks },
  { key: "chat", label: "Research Conversations", group: "Collaboration", icon: MessageSquare },
  { key: "support", label: "Research Mentoring", group: "Collaboration", icon: GraduationCap },
  { key: "manuscripts", label: "Manuscripts", group: "Writing & review", icon: FileText },
  { key: "submissions", label: "Submissions", group: "Writing & review", icon: Send },
  { key: "outcomes", label: "Outputs & publications", group: "Writing & review", icon: PackageCheck },
  { key: "members", label: "Team & settings", group: "Management", icon: Users },
  { key: "contributions", label: "Research Integrity & Contributions", group: "Management", icon: Award },
  { key: "plan", label: "About project", group: "Management", icon: NotebookPen },
];

export function resolveProjectTab(value: string | null): ProjectTab {
  if (value === "reports") return "manuscripts";
  return projectSections.find(section => section.key === value)?.key ?? "overview";
}

const groups = ["Workspace", "Research", "Collaboration", "Writing & review", "Management"];

const prefetchedTabs = new Set<ProjectTab>();
const tabChunkLoaders: Partial<Record<ProjectTab, () => Promise<unknown>>> = {
  papers: () => Promise.all([
    import("./research-literature"),
    import("./project-literature-workspace"),
  ]),
  gaps: () => Promise.all([
    import("./project-research-workspace"),
    import("./project-gap-discovery"),
  ]),
  tasks: () => import("./workspace-tasks"),
  chat: () => Promise.all([
    import("./workspace-discussions"),
    import("./project-discussion-panel"),
  ]),
  support: () => import("@/pages/academics/academic-support"),
  manuscripts: () => import("@/features/manuscripts/manuscripts-panel"),
  submissions: () => import("./project-submissions-panel"),
  outcomes: () => import("./project-outcomes-workspace"),
  members: () => import("./project-team-settings"),
  contributions: () => import("./project-contributions-workspace"),
  plan: () => import("./workspace-plan"),
};

function prefetchProjectTab(tab: ProjectTab) {
  if (prefetchedTabs.has(tab)) return;
  const loader = tabChunkLoaders[tab];
  if (!loader) return;
  prefetchedTabs.add(tab);
  void loader().catch(() => {
    prefetchedTabs.delete(tab);
  });
}

export function ProjectSectionNav({ activeTab, onChange, paperCount, memberCount, chatUnreadCount = 0, supportAttentionCount = 0, loading = false, allowedTabs, collapsed = false, showCounts = true, labelOverrides }:  {
  activeTab: ProjectTab; onChange: (tab: ProjectTab) => void; paperCount: number; memberCount: number; chatUnreadCount?: number; supportAttentionCount?: number; loading?: boolean; allowedTabs?: readonly ProjectTab[]; collapsed?: boolean; showCounts?: boolean; labelOverrides?: Partial<Record<ProjectTab, string>>;
}) {
  const { t } = useI18n();
  const nav = useRef<HTMLElement>(null);
  const sections = projectSections.filter(section => !allowedTabs || allowedTabs.includes(section.key));

  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = sections.length - 1;
    const next = event.key === "ArrowDown" || event.key === "ArrowRight" ? (index + 1) % sections.length : event.key === "ArrowUp" || event.key === "ArrowLeft" ? (index + last) % sections.length : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    const section = sections[next]!;
    onChange(section.key);
    const selected = nav.current?.querySelector<HTMLButtonElement>(`#project-tab-${section.key}`);
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
  };

  return (
    <nav className="coord-workspace-nav" ref={nav} data-no-i18n aria-busy={loading} aria-label={t("Project sections")}>
      <div className="coord-nav-mobile">
        <label htmlFor="project-section-select" className="sr-only">{t("Project sections")}</label>
        <select
          id="project-section-select"
          aria-controls={`project-panel-${activeTab}`}
          value={activeTab}
          disabled={loading}
          onChange={e => onChange(e.target.value as ProjectTab)}
        >
          {groups.filter(group => sections.some(section => section.group === group)).map(group => (
            <optgroup key={group} label={t(group)}>
              {sections.filter(section => section.group === group).map(section => (
                <option key={section.key} value={section.key}>{t(labelOverrides?.[section.key] ?? section.label)}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="coord-nav-tabs" role="tablist" aria-label={t("Project sections")} aria-orientation="vertical">
        {groups.filter(group => sections.some(section => section.group === group)).map(group => (
          <div className="coord-nav-group" role="presentation" key={group}>
            {group !== "Workspace" && <span className="coord-nav-label" aria-hidden="true">{t(group)}</span>}
            {sections.filter(section => section.group === group).map(section => {
              const count = !showCounts ? undefined : section.key === "papers" ? paperCount : section.key === "members" ? memberCount : undefined;
              const unread = section.key === "chat" && chatUnreadCount > 0 ? chatUnreadCount : 0;
              const attention = section.key === "support" && supportAttentionCount > 0 ? supportAttentionCount : 0;
              const badgeCount = unread || attention;
              const badgeText = badgeCount > 99 ? "99+" : String(badgeCount);
              const Icon = section.icon;
              const isSelected = activeTab === section.key;
              const label = t(labelOverrides?.[section.key] ?? section.label);
              const button = (
                <button
                  key={section.key}
                  type="button"
                  disabled={loading}
                  id={`project-tab-${section.key}`}
                  role="tab"
                  aria-selected={isSelected}
                  aria-current={isSelected ? "page" : undefined}
                  aria-controls={`project-panel-${section.key}`}
                  aria-label={badgeCount > 0 ? `${label} (${badgeText})` : label}
                  tabIndex={isSelected ? 0 : -1}
                  onKeyDown={e => keyDown(e, sections.indexOf(section))}
                  onMouseEnter={() => prefetchProjectTab(section.key)}
                  onFocus={() => prefetchProjectTab(section.key)}
                  onClick={() => onChange(section.key)}
                >
                  <span className="relative inline-flex shrink-0">
                    <Icon className={`h-4 w-4 shrink-0 transition-colors ${isSelected ? "text-primary" : "text-muted-foreground"}`} />
                    {collapsed && badgeCount > 0 && (
                      <span
                        className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-card ${unread > 0 ? "bg-primary" : "bg-muted-foreground/75"}`}
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="coord-section-name">{label}</span>
                  {unread > 0 ? (
                    <span
                      className="ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[10.5px] font-semibold leading-none tabular-nums text-primary-foreground"
                      data-testid="project-nav-chat-unread"
                      aria-hidden="true"
                    >
                      {badgeText}
                    </span>
                  ) : attention > 0 ? (
                    <small
                      className="ml-auto inline-flex shrink-0 items-center justify-center whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums"
                      data-testid="project-nav-support-attention"
                      aria-hidden="true"
                    >
                      {badgeText}
                    </small>
                  ) : count !== undefined ? (
                    <small className="ml-auto inline-flex shrink-0 items-center justify-center whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums">
                      {count}
                    </small>
                  ) : null}
                </button>
              );
              return collapsed ? <Tooltip key={section.key}><TooltipTrigger asChild>{button}</TooltipTrigger><TooltipContent side="right">{label}{badgeCount > 0 ? ` (${badgeText})` : count !== undefined ? ` (${count})` : ""}</TooltipContent></Tooltip> : button;
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
