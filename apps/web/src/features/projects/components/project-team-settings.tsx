import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { IProject } from "@trend/shared-types";
import { FileText, FolderCog, History, ListChecks, Lock, RotateCcw, Shield, ShieldCheck, SlidersHorizontal, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { cn } from "@/utils/cn";
import { useAuthStore } from "@/stores/auth-store";
import { useProjectTeam } from "../hooks/use-projects";
import { ProjectMembersTab } from "./project-members-tab";
import { ProjectMentorSummary } from "./project-mentor-summary";
import { ProjectGeneralSettings, ProjectPrivacySettings } from "./project-settings-form";
import { ProjectSecurityPanel } from "./project-security-panel";
import { ScreeningWorkspace } from "./screening-workspace";
import { canLeaveWorkspace } from "./workspace-common";
import { ProjectLifecycleSection } from "./project-lifecycle-section";

type TeamTab = "people" | "settings" | "screening";
type SettingsSection = "general" | "privacy" | "security" | "audit" | "lifecycle";

const TEAM_TABS: Array<{ id: TeamTab; tabId: string; panelId: string; icon: typeof Users }> = [
  { id: "people", tabId: "project-people-tab", panelId: "project-people-panel", icon: Users },
  { id: "settings", tabId: "project-settings-tab", panelId: "project-settings-panel", icon: SlidersHorizontal },
  { id: "screening", tabId: "project-screening-tab", panelId: "project-screening-panel", icon: ListChecks },
];

const SETTINGS_SECTIONS: Array<{ id: SettingsSection; label: string; icon: typeof FileText }> = [
  { id: "general", label: "General information", icon: FileText },
  { id: "privacy", label: "Privacy", icon: Lock },
  { id: "security", label: "Security & AI", icon: ShieldCheck },
  { id: "audit", label: "Activity log", icon: History },
  { id: "lifecycle", label: "Project management", icon: FolderCog },
];

const VALID_SECTIONS = new Set<SettingsSection>(SETTINGS_SECTIONS.map(item => item.id));

function resolveSettingsSection(raw: string | null): SettingsSection {
  return raw && VALID_SECTIONS.has(raw as SettingsSection) ? (raw as SettingsSection) : "general";
}

function resolveTeamTab(raw: string | null): TeamTab {
  if (raw === "settings") return "settings";
  if (raw === "screening") return "screening";
  return "people";
}

function Pagination({ page, totalPages, onChange, label }: { page: number; totalPages: number; onChange: (page: number) => void; label: string }) {
  const { t } = useI18n();
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-end gap-3 py-3 text-sm">
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        {t("Previous")}
      </Button>
      <span className="text-xs text-muted-foreground">{t("Page {{page}} of {{total}}", { page, total: totalPages })}</span>
      <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => onChange(page + 1)}>
        {t("Next")}
      </Button>
    </nav>
  );
}

export function ProjectTeamSettings({ project }: { project: IProject }) {
  const { t } = useI18n();
  const userId = useAuthStore(state => state.user?.id);
  const [params, setParams] = useSearchParams();
  const activeTab = resolveTeamTab(params.get("team"));
  const activeSection = resolveSettingsSection(params.get("section"));
  const [page, setPage] = useState(1);
  const [invitationPage, setInvitationPage] = useState(1);
  const team = useProjectTeam(project._id, page, invitationPage);
  useEffect(() => {
    if (!team.data) return;
    setPage(current => Math.min(current, Math.max(1, team.data.memberMeta.totalPages)));
    setInvitationPage(current => Math.min(current, Math.max(1, team.data.invitationMeta.totalPages)));
  }, [team.data]);

  const selectTeamTab = async (nextTab: TeamTab) => {
    if (nextTab === activeTab) return;
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    if (nextTab === "people") {
      next.delete("team");
      next.delete("section");
    } else {
      next.set("team", nextTab);
      if (nextTab !== "settings") next.delete("section");
    }
    if (nextTab !== "screening") {
      next.delete("focus");
      next.delete("returnPaper");
      next.delete("returnView");
    }
    setParams(next, { replace: true });
  };

  const selectSection = async (nextSection: SettingsSection) => {
    if (nextSection === activeSection) return;
    if (!(await canLeaveWorkspace())) return;
    const next = new URLSearchParams(params);
    next.set("team", "settings");
    if (nextSection === "general") next.delete("section");
    else next.set("section", nextSection);
    setParams(next, { replace: true });
  };

  const tabLabel = (id: TeamTab) => {
    if (id === "people") return t("People");
    if (id === "settings") return t("Project settings");
    return "Quy trình sàng lọc";
  };

  return (
    <div className="project-team-settings space-y-5" data-no-i18n>
      <header className="project-team-hero border-b border-border pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-foreground truncate">{t("Team & settings")}</h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">{t("Manage members, project details, and access permissions.")}</p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-center flex-wrap shrink-0">
          <Badge variant="outline" className="gap-1.5 font-medium py-0.5 px-2.5 bg-card border-border text-xs">
            <Shield className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>{project.accessRole === "OWNER" ? t("Project owner") : t("Member")}</span>
          </Badge>
          <Badge variant="secondary" className="gap-1.5 font-medium py-0.5 px-2.5 border border-border/60 text-xs">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                project.status === "ACTIVE"
                  ? "bg-emerald-500"
                  : project.status === "COMPLETED"
                  ? "bg-blue-500"
                  : project.status === "ARCHIVED"
                  ? "bg-slate-400"
                  : project.status === "ON_HOLD"
                  ? "bg-amber-400"
                  : "bg-amber-500"
              )}
            />
            <span>{t({ PLANNING: "Planning", ACTIVE: "Active", ON_HOLD: "On hold", COMPLETED: "Completed", ARCHIVED: "Archived" }[project.status] ?? project.status)}</span>
          </Badge>
        </div>
      </header>

      <div className="project-team-subnav" role="tablist" aria-label={t("Team & settings")}>
        {TEAM_TABS.map((item, index) => {
          const Icon = item.icon;
          const selected = activeTab === item.id;
          return (
            <button
              type="button"
              role="tab"
              key={item.id}
              tabIndex={selected ? 0 : -1}
              id={item.tabId}
              aria-selected={selected}
              aria-controls={item.panelId}
              onKeyDown={event => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const nextIndex =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                    ? TEAM_TABS.length - 1
                    : (index + (event.key === "ArrowRight" ? 1 : -1) + TEAM_TABS.length) % TEAM_TABS.length;
                const target = TEAM_TABS[nextIndex]!;
                document.getElementById(target.tabId)?.click();
                document.getElementById(target.tabId)?.focus();
              }}
              onClick={() => void selectTeamTab(item.id)}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tabLabel(item.id)}</span>
              {item.id === "people" && team.data?.members?.length ? (
                <span className="ml-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-muted text-muted-foreground tabular-nums">
                  {team.data.memberMeta.total || team.data.members.length}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {activeTab === "settings" ? (
        <section id="project-settings-panel" role="tabpanel" aria-labelledby="project-settings-tab" className="min-w-0">
          <div className="grid grid-cols-1 lg:grid-cols-[216px_minmax(0,1fr)] gap-6 items-start">
            <nav
              aria-label={t("Project settings sections")}
              className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0 lg:sticky lg:top-20"
            >
              {SETTINGS_SECTIONS.map(item => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => void selectSection(item.id)}
                    className={cn(
                      "flex shrink-0 items-center gap-2.5 rounded-[7px] px-3 py-1.5 text-[13.5px] font-medium transition-colors whitespace-nowrap text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active
                        ? "bg-muted text-foreground font-semibold"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t(item.label)}</span>
                  </button>
                );
              })}
            </nav>

            <div className="min-w-0 space-y-5">
              {project.accessRole !== "OWNER" ? (
                <div role="status" className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                  {t("Only the owner can change project settings.")}
                </div>
              ) : null}

              {activeSection === "general" ? (
                <ProjectGeneralSettings key={`general:${project._id}`} project={project} />
              ) : null}
              {activeSection === "privacy" ? (
                <ProjectPrivacySettings key={`privacy:${project._id}`} project={project} />
              ) : null}
              {activeSection === "security" ? (
                <ProjectSecurityPanel key={`security:${project._id}`} project={project} section="security" />
              ) : null}
              {activeSection === "audit" ? (
                <ProjectSecurityPanel key={`audit:${project._id}`} project={project} section="audit" />
              ) : null}
              {activeSection === "lifecycle" ? (
                <ProjectLifecycleSection key={`lifecycle:${project._id}`} project={project} />
              ) : null}
            </div>
          </div>
        </section>
      ) : activeTab === "screening" ? (
        <section id="project-screening-panel" role="tabpanel" aria-labelledby="project-screening-tab" className="min-w-0">
          <ScreeningWorkspace
            key={`screening:${project._id}`}
            projectId={project._id}
            readOnly={project.status === "ARCHIVED" || project.status === "COMPLETED"}
            embedded
          />
        </section>
      ) : (
        <section id="project-people-panel" role="tabpanel" aria-labelledby="project-people-tab">
          {team.isLoading ? (
            <div role="status" aria-label={t("Loading team…")} className="space-y-4">
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
          ) : team.isError || !team.data ? (
            <div role="alert" className="rounded-[10px] border border-border bg-[hsl(var(--content-bg))] p-8 text-center">
              <p className="text-sm text-muted-foreground">{t("Could not load the team. Try again.")}</p>
              <Button type="button" variant="outline" className="mt-4 gap-2" onClick={() => void team.refetch()}>
                <RotateCcw className="h-4 w-4" />
                {t("Try again")}
              </Button>
            </div>
          ) : (
            <>
              <div className="mb-6">
                <ProjectMentorSummary projectId={project._id} />
              </div>
              <ProjectMembersTab
                projectId={project._id}
                projectTitle={project.title}
                members={team.data.members}
                pendingInvitations={team.data.invitations}
                ownerId={project.ownerId}
                currentUserId={userId}
                readOnly={project.status === "ARCHIVED"}
                showInviteAction={project.status !== "COMPLETED"}
              />
              <Pagination label={t("Member pages")} page={page} totalPages={team.data.memberMeta.totalPages} onChange={setPage} />
              <Pagination label={t("Invitation pages")} page={invitationPage} totalPages={team.data.invitationMeta.totalPages} onChange={setInvitationPage} />
            </>
          )}

        </section>
      )}
    </div>
  );
}
