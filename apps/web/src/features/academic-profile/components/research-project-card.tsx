import { ArrowRight, CalendarDays, ChevronDown, CircleCheck, EyeOff, Folder, Globe2, GraduationCap, Lock, Users } from "lucide-react";
import { Link, useLocation, type LinkProps } from "react-router-dom";
import { toast } from "sonner";
import type { AcademicProfileVisibility, CreditRole, ProfilePortfolioProject, ProjectStatus } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { mentorshipHistoryLabel, ResearchTeamCounts, researchRoleLabel } from "@/features/projects/components/public-research-presentation";
import { formatCreditRole } from "@/features/projects/components/personal-contribution-helpers";
import { useSetPublicParticipation } from "@/features/projects/hooks/use-projects";
import { PROJECT_STATUS_LABELS } from "@/features/projects/utils/project-directory";
import { cn } from "@/utils/cn";

function PortfolioProjectLink(props: LinkProps) {
  const { pathname, search, hash } = useLocation();
  return <Link {...props} state={{ fromPortfolio: pathname + search + hash }} />;
}

function ResultCount({ value, label, href, titles }: { value: number; label: string; href?: string; titles?: string[] }) {
  const content = <><strong className="text-lg font-semibold tabular-nums leading-6">{value}</strong> {label}</>;
  return <div className="min-w-0">
    {value > 0 && href
      ? <PortfolioProjectLink className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring" to={href}>{content}</PortfolioProjectLink>
      : <span className="text-foreground-2">{content}</span>}
    {!!titles?.length && <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
      {titles.map((title, index) => <li key={index} className="line-clamp-2 break-words" title={title}>{title}</li>)}
    </ul>}
  </div>;
}

function TeamLine({ people, label, mentor }: {
  people: ProfilePortfolioProject["members"]; label: string; mentor?: boolean;
}) {
  if (!people?.length) return null;
  const Icon = mentor ? GraduationCap : Users;
  return <div className="text-[13px] leading-5 sm:flex sm:items-start sm:gap-2">
    <Icon className="mt-0.5 hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden />
    <span className="mr-2 text-muted-foreground sm:mr-0 sm:w-20 sm:shrink-0">{label}</span>
    <p className="inline min-w-0 text-foreground-2 sm:block">
      {people.map((person, index) => <span key={index}>
        {index > 0 && ", "}
        {person.href ? <Link to={person.href} className="font-medium underline-offset-2 hover:text-primary hover:underline">{person.name}</Link> : person.name}
      </span>)}
    </p>
  </div>;
}

function ParticipationSettings({ project, profileVisibility }: {
  project: ProfilePortfolioProject; profileVisibility?: AcademicProfileVisibility;
}) {
  const vi = useI18n().language === "vi";
  const mutation = useSetPublicParticipation();
  const shared = !!project.sharingParticipation;
  const privateProfile = profileVisibility === "PRIVATE";
  const Icon = !shared || privateProfile ? EyeOff : CircleCheck;
  const status = !shared
    ? (vi ? "Đang ẩn trên hồ sơ công khai" : "Hidden from public profile")
    : privateProfile
      ? (vi ? "Đã cho phép chia sẻ · Hồ sơ riêng tư" : "Sharing enabled · Private profile")
      : (vi ? "Đã cho phép chia sẻ" : "Sharing enabled");

  function updateParticipation() {
    mutation.mutate({ id: project.projectId, allowed: !shared }, {
      onSuccess: () => toast.success(shared
        ? (vi ? "Đã thu hồi quyền chia sẻ trên hồ sơ." : "Profile sharing revoked.")
        : (vi ? "Đã cho phép chia sẻ trên hồ sơ." : "Profile sharing enabled.")),
      onError: () => toast.error(vi ? "Không thể cập nhật trạng thái hiển thị." : "Could not update sharing setting."),
    });
  }

  if (!project.canShareParticipation) return <p className="border-t border-border px-4 py-3 text-[13px] text-foreground-2 sm:px-5">{status}</p>;

  return <div className="border-t border-border bg-surface-2 px-4 sm:px-5">
    <details className="group">
      <summary className="flex min-h-11 list-none flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-[13px] [&::-webkit-details-marker]:hidden cursor-pointer rounded-sm focus-visible:ring-2 focus-visible:ring-ring">
        <span className="inline-flex items-center gap-2 text-foreground-2">
          <Icon aria-hidden className={cn("size-4 shrink-0", shared && !privateProfile && "text-success")} />
          {status}
        </span>
        <span className="inline-flex min-h-8 items-center gap-1 font-medium text-primary">
          {vi ? "Cài đặt chia sẻ" : "Sharing settings"}
          <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
        </span>
      </summary>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <p className="max-w-prose text-[13px] leading-5 text-foreground-2">
          {vi ? "Khi hồ sơ công khai, khách có thể xem vai trò và đóng góp đã xác nhận của bạn trong phạm vi dự án cho phép."
            : "When your profile is public, visitors can see your role and confirmed contributions within the project’s public scope."}
          {privateProfile && (vi ? " Hồ sơ của bạn hiện đang riêng tư." : " Your profile is currently private.")}
        </p>
        <Button type="button" size="sm" variant={shared ? "outline" : "default"} loading={mutation.isPending}
          className="h-auto min-h-10 whitespace-normal py-2 sm:min-h-8" onClick={updateParticipation}>
          {shared ? (vi ? "Thu hồi chia sẻ trên hồ sơ" : "Revoke profile sharing") : (vi ? "Cho phép chia sẻ trên hồ sơ" : "Allow profile sharing")}
        </Button>
      </div>
    </details>
  </div>;
}

export function ResearchProjectCard({ project, owner, profileVisibility }: {
  project: ProfilePortfolioProject;
  owner: boolean;
  profileVisibility?: AcademicProfileVisibility;
}) {
  const { language, t } = useI18n();
  const vi = language === "vi";

  const date = new Intl.DateTimeFormat(language, { month: "2-digit", year: "numeric" });
  const month = (value?: string) => value && Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : undefined;
  const range = (from?: string, to?: string, ongoing = false) => {
    const start = month(from);
    const end = month(to) ?? (ongoing ? (vi ? "nay" : "present") : undefined);
    return [start, end].filter(Boolean).join(" – ");
  };
  const status = t(PROJECT_STATUS_LABELS[project.status as ProjectStatus] ?? project.status);
  const role = researchRoleLabel(project.role, language);
  const visibility = project.visibility === "PRIVATE" ? (vi ? "Riêng tư" : "Private")
    : project.visibility === "PUBLIC_SUMMARY" ? (vi ? "Công khai tóm tắt" : "Public summary") : (vi ? "Công khai" : "Public");
  const VisibilityIcon = project.visibility === "PRIVATE" ? Lock : Globe2;
  const publications = project.workspaceResults?.publications ?? project.projectPublicationCount;
  const outputs = project.workspaceResults?.outputs ?? project.projectOutputCount;
  const outcomesHref = project.workspaceResults && project.href ? project.href + "?tab=outcomes" : undefined;
  const publicationsHref = outcomesHref ? outcomesHref + "&outcomeTab=publications" : project.publicProjectHref && project.publicProjectHref + "#research-publications";
  const outputsHref = outcomesHref ?? (project.publicProjectHref && project.publicProjectHref + "#research-outputs");
  const hasPersonalWork = !!(project.personalContributionCount || project.personalOutputCount || project.creditRoles?.length);
  const hasResults = !!(publications || outputs || hasPersonalWork);
  const compact = !hasResults && ["PLANNING", "ACTIVE", "ON_HOLD"].includes(project.status);
  const projectDates = range(project.createdAt, project.completedAt, !!month(project.createdAt) && !["COMPLETED", "ARCHIVED"].includes(project.status));
  const participationDates = range(project.joinedAt, project.leftAt);

  const privateProject = project.visibility === "PRIVATE";
  const active = project.status === "ACTIVE" || project.status === "COMPLETED";
  return <article className="rounded-xl border border-border bg-card text-card-foreground shadow-xs [overflow-wrap:anywhere]">
    <div className="grid min-w-0 gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(16rem,1fr)] lg:gap-6">
      <div className="min-w-0 space-y-3.5">
        <header className="flex items-start gap-3">
          <span className="hidden size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary sm:grid">
            <Folder className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="min-w-0 text-base font-semibold leading-snug tracking-tight sm:text-[17px]">
                {project.href ? <PortfolioProjectLink className="underline-offset-4 hover:text-primary hover:underline" to={project.href}>{project.title}</PortfolioProjectLink> : project.title}
              </h3>
              {owner && <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium",
                privateProject ? "bg-muted text-foreground-2" : "bg-primary-soft text-primary")}>
                <VisibilityIcon className="size-3" aria-hidden />{visibility}
              </span>}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground sm:text-[13px]">
              <span className="inline-flex items-center gap-1.5 text-foreground-2">
                <span aria-hidden className={cn("size-1.5 rounded-full", active ? "bg-success" : project.status === "PLANNING" ? "bg-primary" : "bg-muted-foreground")} />
                {status}
              </span>
              {project.researchField && <span>{t(project.researchField)}</span>}
              {projectDates && <span className="inline-flex items-center gap-1.5 tabular-nums">
                <CalendarDays className="size-3.5 shrink-0" aria-hidden />{projectDates}
              </span>}
            </div>
          </div>
        </header>
        {project.description && <p className={cn("whitespace-pre-wrap text-sm leading-relaxed text-foreground-2", compact && "line-clamp-3 sm:line-clamp-2")}>{project.description}</p>}
        {!compact && !!project.topics?.length && <p className="text-[13px] text-muted-foreground">{project.topics.join(" · ")}</p>}
        {(project.members?.length || project.mentors?.length || (!compact && project.teamCounts)) ? <div className="space-y-1.5">
          <TeamLine people={project.members} label={vi ? "Thành viên" : "Members"} />
          <TeamLine people={project.mentors} label={vi ? "Cố vấn" : "Mentors"} mentor />
          {!compact && project.teamCounts && <ResearchTeamCounts value={project.teamCounts} />}
        </div> : null}
      </div>

      <div className="min-w-0 space-y-3 border-t border-border pt-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 lg:block lg:space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{owner ? (vi ? "Vai trò của bạn" : "Your role") : (vi ? "Vai trò trong dự án" : "Project role")}</p>
            <p className="text-sm font-semibold">{role}</p>
          </div>
          {(participationDates || project.mentorshipStatus) && <p className="text-xs text-muted-foreground">
            {[participationDates, project.mentorshipStatus && mentorshipHistoryLabel(project.mentorshipStatus, language)].filter(Boolean).join(" · ")}
          </p>}
          {!!project.creditRoles?.length && <p className="text-[13px] leading-5 text-foreground-2">
            <span className="font-medium">{vi ? "CRediT đã xác nhận" : "Confirmed CRediT roles"}</span>
            {" · "}{project.creditRoles.map(value => formatCreditRole(value as CreditRole, language)).join(" · ")}
          </p>}
        </div>
        {compact ? <p className="text-[13px] text-muted-foreground">
          {project.workspaceResults ? (vi ? "Chưa ghi nhận kết quả nghiên cứu." : "No research results recorded yet.")
            : (vi ? "Chưa có kết quả trong phạm vi hiển thị." : "No research results in this view.")}
        </p> : <dl className="space-y-3">
          {(publications !== undefined || outputs !== undefined) && <div className="space-y-1">
            <dt className="text-xs font-medium text-muted-foreground">{project.workspaceResults
              ? (vi ? "Kết quả dự án · Nội bộ" : "Project results · Workspace")
              : (vi ? "Kết quả công khai của dự án" : "Public project results")}</dt>
            <dd className="grid grid-cols-2 gap-3 text-[13px]">
              {publications !== undefined && <ResultCount value={publications} label={vi ? "Công bố" : "Publications"} href={publicationsHref} titles={project.projectResultsPreview?.publications} />}
              {outputs !== undefined && <ResultCount value={outputs} label={vi ? "Sản phẩm" : "Outputs"} href={outputsHref} titles={project.projectResultsPreview?.outputs} />}
            </dd>
            {owner && project.workspaceResults && project.publicProjectHref && (
              <dd className="text-xs text-muted-foreground">
                {vi ? `Khách thấy ${project.projectPublicationCount ?? 0} công bố · ${project.projectOutputCount ?? 0} sản phẩm` : `Visitors see ${project.projectPublicationCount ?? 0} publications · ${project.projectOutputCount ?? 0} outputs`}
              </dd>
            )}
          </div>}
          {project.personalContributionCount !== undefined && <div className="space-y-1 border-t border-border pt-3">
            <dt className="text-xs font-medium text-muted-foreground">{vi ? "Đóng góp cá nhân" : "Personal contributions"}</dt>
            <dd className="text-[13px] text-foreground-2">
              <strong className="text-lg font-semibold tabular-nums leading-6">{project.personalContributionCount}</strong>{" "}
              {vi ? "hồ sơ đã xác nhận" : project.personalContributionCount === 1 ? "confirmed record" : "confirmed records"}
              {!!project.personalOutputCount && <span className="block">{project.personalOutputCount} {vi ? "sản phẩm liên quan" : project.personalOutputCount === 1 ? "linked output" : "linked outputs"}</span>}
            </dd>
          </div>}
        </dl>}
      </div>
    </div>

    {owner && !privateProject && <ParticipationSettings project={project} profileVisibility={profileVisibility} />}
    {(owner || project.href) && <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-[13px] font-medium sm:px-5">
      {owner && <Link to={`/profile?tab=contributions&contributionProjectId=${encodeURIComponent(project.projectId)}`} className="inline-flex min-h-10 items-center text-foreground-2 hover:text-primary hover:underline sm:min-h-8">
        {vi ? "Hồ sơ đóng góp riêng" : "Private contribution record"}
      </Link>}
      {owner && project.workspaceResults && project.publicProjectHref && <PortfolioProjectLink to={project.publicProjectHref} className="inline-flex min-h-10 items-center text-foreground-2 hover:text-primary hover:underline sm:min-h-8">
        {vi ? "Xem như khách" : "View as visitor"}
      </PortfolioProjectLink>}
      {project.href && <PortfolioProjectLink to={project.href} className="ml-auto inline-flex min-h-10 items-center gap-1.5 text-primary hover:underline sm:min-h-8">
        {project.workspaceResults ? (vi ? "Mở dự án" : "Open project") : (vi ? "Xem trang dự án" : "View project page")}
        <ArrowRight className="size-4" aria-hidden />
      </PortfolioProjectLink>}
    </footer>}
  </article>;
}
