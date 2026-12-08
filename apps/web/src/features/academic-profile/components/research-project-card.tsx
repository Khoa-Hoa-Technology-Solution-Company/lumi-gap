import { ArrowRight, CalendarDays, Folder, Globe2, Lock } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type { AcademicProfileVisibility, CreditRole, ProfilePortfolioProject, ProjectStatus } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useSetPublicParticipation } from "@/features/projects/hooks/use-projects";
import { mentorshipHistoryLabel, ResearchTeamCounts, researchRoleLabel } from "@/features/projects/components/public-research-presentation";
import { formatCreditRole } from "@/features/projects/components/personal-contribution-helpers";
import { PROJECT_STATUS_LABELS } from "@/features/projects/utils/project-directory";

function ProjectSharingSettings({ project, profileVisibility }: {
  project: ProfilePortfolioProject;
  profileVisibility?: AcademicProfileVisibility;
}) {
  const { language } = useI18n();
  const vi = language === "vi";
  const change = useSetPublicParticipation();
  const open = project.visibility !== "PRIVATE";
  const summary = project.visibility === "PUBLIC_SUMMARY";
  const profilePrivate = profileVisibility === "PRIVATE";
  const publicProfile = profileVisibility === "PUBLIC";
  const audience = profileVisibility === "MEMBERS_ONLY"
    ? (vi ? "Người đã đăng nhập LumiGap" : "Signed-in LumiGap members")
    : (vi ? "Khách truy cập hồ sơ" : "Profile visitors");

  return <details className="text-sm">
    <summary className="cursor-pointer rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      {vi ? "Cài đặt chia sẻ" : "Sharing settings"}
    </summary>
    <div className="mt-2 space-y-2 border-t border-border/70 pt-2.5 text-xs leading-relaxed">
      {!open ? <p>{vi ? "Chỉ bạn thấy dự án này trên hồ sơ của mình. Chủ dự án quản lý quyền công khai." : "Only you see this project in your portfolio. The project owner manages public visibility."}</p>
        : <>
          <p>{summary
            ? (vi ? "Hồ sơ có thể hiển thị tên dự án, tóm tắt công khai, vai trò và thời gian tham gia." : "Your profile can show the project title, public summary, role and participation dates.")
            : (vi ? "Hồ sơ có thể hiển thị vai trò, thời gian tham gia và CRediT đã xác nhận." : "Your profile can show your role, dates and confirmed CRediT roles.")}</p>
          {!summary && <p className="text-muted-foreground">{publicProfile
            ? (vi ? "Trang dự án có thể hiện tên và liên kết hồ sơ của bạn. Portfolio có thể hiện sản phẩm đã được dự án duyệt và gắn với đóng góp đã xác nhận của bạn."
              : "The project page can show your name and profile link. Your portfolio can show approved outputs tied to your confirmed work.")
            : (vi ? "Tên, liên kết hồ sơ và tên người đóng góp trên trang dự án công khai cần hồ sơ ở chế độ Công khai."
              : "Names, profile links and contributor credits on the project page require a public profile.")}</p>}
          <p className="text-muted-foreground">{profilePrivate
            ? (vi ? "Hồ sơ đang riêng tư. Lựa chọn chia sẻ chỉ có hiệu lực khi hồ sơ mở cho người xem phù hợp." : "Your profile is private. Sharing takes effect when the profile is open to eligible visitors.")
            : (vi ? `${audience} xem trong phạm vi dự án và tài nguyên đã duyệt.` : `${audience} can see details within the project and resource sharing policy.`)}</p>
        </>}
      <p className="text-muted-foreground">{vi
        ? "Minh chứng, nội dung góp ý riêng, tập tin và dữ liệu của người khác giữ quyền truy cập riêng."
        : "Evidence, private feedback, files and other participants’ data keep their own access rules."}</p>
      {(open || project.sharingParticipation) && project.canShareParticipation && <Button type="button" size="sm" variant="outline"
        disabled={change.isPending} onClick={() => change.mutate({ id: project.projectId, allowed: !project.sharingParticipation })}>
        {project.sharingParticipation ? (vi ? "Thu hồi chia sẻ trên hồ sơ" : "Revoke portfolio sharing")
          : (vi ? "Cho phép hiển thị trên hồ sơ" : "Allow portfolio sharing")}
      </Button>}
      {change.isSuccess && <p role="status">{vi ? "Đã lưu quyền chia sẻ." : "Sharing preference saved."}</p>}
      {change.isError && <p role="alert" className="text-destructive">{vi ? "Không lưu được quyền chia sẻ." : "Could not save sharing preferences."}</p>}
    </div>
  </details>;
}

function ResultCount({ value, label, href, titles }: { value: number; label: string; href?: string; titles?: string[] }) {
  const content = <><strong className="block text-base tabular-nums text-foreground">{value}</strong>{label}</>;
  return <div className="min-w-0">
    {value > 0 && href
      ? <Link className="rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring" to={href}>{content}</Link>
      : <span>{content}</span>}
    {!!titles?.length && <ul className="mt-1 space-y-0.5">
      {titles.map((title, index) => <li key={index} className="line-clamp-2 break-words">{title}</li>)}
    </ul>}
  </div>;
}

export function ResearchProjectCard({ project, owner, profileVisibility }: {
  project: ProfilePortfolioProject;
  owner: boolean;
  profileVisibility?: AcademicProfileVisibility;
}) {
  const { language, t } = useI18n();
  const vi = language === "vi";
  const setParticipation = useSetPublicParticipation();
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
  const privacyText = project.visibility === "PRIVATE"
    ? (vi ? "Dự án này chỉ hiển thị trong hồ sơ riêng của bạn." : "This project appears only in your private portfolio.")
    : !project.sharingParticipation ? (vi ? "Mối liên hệ của bạn với dự án đang được giữ riêng tư." : "Your connection to this project is private.")
      : profileVisibility === "PRIVATE" ? (vi ? "Đã cho phép theo dự án. Hồ sơ hiện đang riêng tư." : "Project sharing is enabled. Your profile is private.")
        : (vi ? "Đã cho phép hiển thị trong phạm vi công khai của dự án." : "Sharing is enabled within this project’s public scope.");
  const projectDates = range(project.createdAt, project.completedAt, !["COMPLETED", "ARCHIVED"].includes(project.status));
  const participationDates = range(project.joinedAt, project.leftAt);

  return <article className="rounded-xl border border-border/80 bg-card px-4 py-3.5 sm:px-5 sm:py-4">
    <header className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="flex min-w-0 items-baseline gap-2 text-base font-semibold tracking-tight">
          <Folder className="relative top-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          {project.href ? <Link className="underline-offset-4 hover:underline" to={project.href}>{project.title}</Link> : project.title}
        </h3>
        {owner && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          <VisibilityIcon className="size-3" aria-hidden />{visibility}
        </span>}
      </div>
      <p className="text-xs text-muted-foreground">
        {[project.researchField && t(project.researchField), status, compact && role, compact && (participationDates || projectDates)].filter(Boolean).join(" · ")}
      </p>
    </header>

    {project.description && <p className={compact ? "mt-2 line-clamp-2 text-sm text-muted-foreground" : "mt-2 whitespace-pre-wrap text-sm leading-relaxed"}>{project.description}</p>}
    {!!project.mentors?.length && <p className="mt-2 break-words text-xs text-muted-foreground">
      <span className="font-medium">{vi ? "Cố vấn" : "Mentors"}</span>
      {project.mentors.map((person, index) => <span key={index}>
        {" · "}{person.href ? <Link to={person.href} className="hover:underline">{person.name}</Link> : person.name}
      </span>)}
    </p>}
    {compact ? <p className="mt-2 text-xs text-muted-foreground">
      {project.workspaceResults ? (vi ? "Chưa có thành quả nghiên cứu được ghi nhận." : "No research results have been recorded.")
        : (vi ? "Chưa có thành quả trong phạm vi hiển thị." : "No research results in this view.")}
    </p> : <>
      {!!project.topics?.length && <p className="mt-2 text-xs text-muted-foreground">{project.topics.join(" · ")}</p>}
      {(projectDates || project.teamCounts) && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        {project.teamCounts && <ResearchTeamCounts value={project.teamCounts} />}
        {projectDates && <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarDays className="size-3.5" aria-hidden />{projectDates}</span>}
      </div>}
      <div className="mt-3 space-y-1 border-t border-border/70 pt-3">
        <p className="text-xs text-muted-foreground">{owner ? (vi ? "Vai trò của bạn" : "Your role") : (vi ? "Vai trò trong dự án" : "Project role")}</p>
        <p className="text-sm font-medium">{role}</p>
        {(participationDates || project.mentorshipStatus) && <p className="text-xs text-muted-foreground">
          {[participationDates, project.mentorshipStatus && mentorshipHistoryLabel(project.mentorshipStatus, language)].filter(Boolean).join(" · ")}
        </p>}
        {!!project.creditRoles?.length && <p className="text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium">{vi ? "CRediT đã xác nhận" : "Confirmed CRediT roles"}</span>
          {" · "}{project.creditRoles.map(value => formatCreditRole(value as CreditRole, language)).join(" · ")}
        </p>}
      </div>
      {(publications !== undefined || outputs !== undefined || project.personalContributionCount !== undefined) &&
        <dl className="mt-3.5 grid gap-3 border-t border-border/70 pt-3 sm:grid-cols-[2fr_1fr]">
          {(publications !== undefined || outputs !== undefined) && <div className="space-y-2">
            <dt className="text-xs font-medium text-muted-foreground">{project.workspaceResults
              ? (vi ? "Kết quả dự án · Nội bộ" : "Project results · Workspace")
              : (vi ? "Kết quả công khai của dự án" : "Public project results")}</dt>
            <dd className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              {publications !== undefined && <ResultCount value={publications} label={vi ? "Công bố" : "Publications"} href={publicationsHref} titles={project.projectResultsPreview?.publications} />}
              {outputs !== undefined && <ResultCount value={outputs} label={vi ? "Sản phẩm" : "Outputs"} href={outputsHref} titles={project.projectResultsPreview?.outputs} />}
            </dd>
          </div>}
          {project.personalContributionCount !== undefined && <div className="space-y-2 sm:border-l sm:border-border/70 sm:pl-4">
            <dt className="text-xs font-medium text-muted-foreground">{vi ? "Đóng góp cá nhân" : "Personal contributions"}</dt>
            <dd className="text-xs text-muted-foreground">
              <strong className="block text-base tabular-nums text-foreground">{project.personalContributionCount}</strong>
              {vi ? "Hồ sơ đã xác nhận" : project.personalContributionCount === 1 ? "Confirmed record" : "Confirmed records"}
              {!!project.personalOutputCount && <span className="block">{project.personalOutputCount} {vi ? "sản phẩm liên quan" : project.personalOutputCount === 1 ? "linked output" : "linked outputs"}</span>}
            </dd>
          </div>}
        </dl>}
    </>}
    {owner && (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-start gap-1.5">
          <VisibilityIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{privacyText}</span>
        </span>
        {project.visibility !== "PRIVATE" && project.canShareParticipation ? (
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 font-medium text-foreground">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 rounded border-border accent-primary"
              checked={Boolean(project.sharingParticipation)}
              disabled={setParticipation.isPending}
              onChange={event => {
                const allowed = event.target.checked;
                setParticipation.mutate(
                  { id: project.projectId, allowed },
                  {
                    onSuccess: () => {
                      toast.success(
                        allowed
                          ? (vi ? "Đã bật hiển thị dự án trên hồ sơ công khai." : "Project is now shown on your public profile.")
                          : (vi ? "Đã ẩn dự án khỏi hồ sơ công khai." : "Project hidden from your public profile."),
                      );
                    },
                    onError: () => {
                      toast.error(vi ? "Không thể cập nhật trạng thái hiển thị." : "Could not update sharing setting.");
                    },
                  },
                );
              }}
            />
            <span>{vi ? "Hiển thị trên hồ sơ công khai" : "Show on public profile"}</span>
          </label>
        ) : null}
      </div>
    )}
    {owner || project.href ? <footer className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      {owner && <div className="min-w-0 space-y-2 sm:min-w-44 sm:flex-1">
        <ProjectSharingSettings project={project} profileVisibility={profileVisibility} />
        {project.canManageProjectVisibility && <Link to={`/projects/${project.projectId}?tab=members&team=settings&section=privacy`} className="text-xs text-muted-foreground hover:underline">
          {vi ? "Quyền riêng tư dự án" : "Project privacy"}
        </Link>}
      </div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:max-w-[55%] sm:justify-end">
        {owner && <Link to={`/profile?tab=contributions&contributionProjectId=${encodeURIComponent(project.projectId)}`} className="text-muted-foreground hover:underline">
          {vi ? "Hồ sơ đóng góp riêng" : "Private contribution record"}
        </Link>}
        {owner && project.workspaceResults && project.publicProjectHref && <Link to={project.publicProjectHref} className="text-muted-foreground hover:underline">
          {vi ? "Trang công khai" : "Public page"}
        </Link>}
        {project.href && <Link to={project.href} className="inline-flex items-center gap-1 font-medium hover:underline">
          {project.workspaceResults ? (vi ? "Mở dự án" : "Open project") : (vi ? "Xem trang dự án" : "View project page")}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>}
      </div>
    </footer> : null}
  </article>;
}
