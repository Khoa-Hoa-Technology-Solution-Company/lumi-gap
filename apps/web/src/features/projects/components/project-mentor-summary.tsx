import { MentoringScopeSummary } from "./mentoring-scope";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { GraduationCap, ArrowUpRight, Award} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AvatarImage, getUserInitials } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { academicSupportApi } from "../api/academic-support.api";

/** Read-only team display; all relationship management stays in Academic Support. */
export function ProjectMentorSummary({ projectId }: { projectId: string }) {
  const { t, language } = useI18n();
  const mentorships = useQuery({ queryKey: ["academic-support", "project", projectId, 1], queryFn: () => academicSupportApi.list(projectId) });
  if (!mentorships.data) return null;
  const activeRelationships = mentorships.data.relationships.filter(r => r.status === "ACTIVE");
  const pendingRequests = mentorships.data.requests.filter(r => r.status === "PENDING");
  const pendingOutgoingCount = mentorships.data.capacity?.pendingOutgoing
    ?? pendingRequests.filter(r => r.direction === "PROJECT_TO_LECTURER").length;
  const remainingSlots = mentorships.data.capacity?.remaining
    ?? Math.max(0, 2 - (activeRelationships.length + pendingOutgoingCount));

  return (
    <section className="project-mentor-showcase rounded-[10px] border border-border bg-[hsl(var(--content-bg))] p-5 relative overflow-hidden" data-no-i18n>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground border border-border mt-0.5">
            <GraduationCap className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-semibold text-foreground">{t("Academic Mentor")}</h3>
              {activeRelationships.length > 0 && (
                <Badge variant="outline" className="border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-medium py-0 px-2 flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <span>{t("Active")}</span>
                </Badge>
              )}
              {pendingRequests.length > 0 && (
                <Badge variant="outline" className="border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs font-medium py-0 px-2">
                  {pendingRequests.length} {t("Pending")}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">{t("Expert guidance and academic critique for your research.")}</p>
          </div>
        </div>
        <Button asChild variant="outline" size="sm" className="font-medium gap-1.5 self-start sm:self-center">
          <Link to={`/projects/${encodeURIComponent(projectId)}?tab=support`}>
            <span>{t(mentorships.data.counts.active ? "Academic Support" : pendingRequests.length ? "Manage invitations" : "Find Mentors")}</span>
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </Button>
      </div>

      {(activeRelationships.length > 0 || pendingOutgoingCount > 0) && (
        <p className="mt-4 text-sm text-muted-foreground">
          {activeRelationships.length >= 2
            ? (language === "vi"
                ? "Đã đủ 2 người hướng dẫn đang hoạt động."
                : "Two mentors are active.")
            : remainingSlots <= 0
              ? (language === "vi"
                  ? `Đã dùng hết 2/2 suất (${activeRelationships.length} đang hướng dẫn, ${pendingOutgoingCount} chờ phản hồi).`
                  : `All 2/2 slots used (${activeRelationships.length} active, ${pendingOutgoingCount} pending).`)
              : (language === "vi"
                  ? `${activeRelationships.length}/2 người hướng dẫn${pendingOutgoingCount > 0 ? ` · ${pendingOutgoingCount} chờ phản hồi` : ""}. Nhóm có thể mời thêm ${remainingSlots} người.`
                  : `${activeRelationships.length}/2 mentors${pendingOutgoingCount > 0 ? ` · ${pendingOutgoingCount} pending` : ""}. Your team can invite ${remainingSlots} more.`)}
        </p>
      )}
      {activeRelationships.length > 0 ? (
        <ul className="mt-4 space-y-2" role="list">
          {activeRelationships.map(r => {
            const initial = getUserInitials(r.mentorUser.fullName);
            return (
              <li key={r.id} className="group flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg border border-border/80 bg-muted/20 hover:bg-muted/40 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-foreground border border-border font-semibold text-sm" aria-hidden="true">
                    <AvatarImage src={r.mentorUser.avatarUrl} fallback={initial} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link to={`/academics/${r.mentorUser._id}`} className="text-sm font-bold text-foreground hover:text-primary transition-colors hover:underline truncate">
                        {r.mentorUser.fullName}
                      </Link>
                      <Badge variant="secondary" className="font-semibold text-xs py-0 px-2 bg-primary/10 text-primary border-primary/20">
                        {t("Mentor")}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 truncate">
                      {r.mentorUser.positionTitle ? `${r.mentorUser.positionTitle} · ` : ""}{r.mentorUser.institutionName || ""}
                    </p>
                    {r.initialAgreement && <MentoringScopeSummary agreedSupportAreas={r.initialAgreement.agreedSupportAreas}
                      sharedSupportAreas={r.initialAgreement.sharedSupportAreas} sharedNeeds={r.initialAgreement.sharedNeeds}
                      answers={r.initialAgreement.needConfirmations} />}
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-center">
                  <Button asChild variant="ghost" size="sm" className="h-8 text-xs font-medium text-muted-foreground hover:text-foreground">
                    <Link to={`/academics/${r.mentorUser._id}`}>
                      {t("View profile")}
                    </Link>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {pendingRequests.length > 0 ? (
        <div className="mt-5 space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Pending supervisor invitations")}</p>
          <ul className="space-y-2" role="list">
            {pendingRequests.map(req => (
              <li key={req.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-amber-500/25 bg-amber-500/5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link to={`/academics/${req.mentorUser._id}`} className="text-sm font-semibold text-foreground hover:underline truncate">
                      {req.mentorUser.fullName}
                    </Link>
                    <Badge variant="outline" className="text-xs border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                      {t("Pending")}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    {req.mentorUser.positionTitle ? `${req.mentorUser.positionTitle} · ` : ""}{req.mentorUser.institutionName || ""}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm" className="h-8 text-xs self-start sm:self-center">
                  <Link to={`/projects/${encodeURIComponent(projectId)}?tab=support`}>
                    {t("Manage invitations")}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : activeRelationships.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-border/80 p-6 text-center bg-muted/10">
          <Award className="mx-auto h-7 w-7 text-muted-foreground/50 mb-2" />
          <p className="text-sm font-medium text-foreground">{t("Your project has no active mentor yet.")}</p>
          <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
            {t("Connect with verified lecturers and research experts to receive guidance and academic critique.")}
          </p>
          <Button asChild size="sm" className="mt-4 font-semibold shadow-xs">
            <Link to={`/projects/${encodeURIComponent(projectId)}?tab=support`}>
              <GraduationCap className="mr-1.5 h-3.5 w-3.5" />
              {t("Find Mentors")}
            </Link>
          </Button>
        </div>
      ) : null}
    </section>
  );
}
