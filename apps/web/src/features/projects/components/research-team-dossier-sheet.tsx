import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Users } from "lucide-react";
import { MENTOR_SUPPORT_AREAS, type MentorPermission, type MentorshipAttachment, type ResearchTeamDossier } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Tabs, TabPanel } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { MemberProfileRow } from "./mentorship-invitation-team-tab";
import "../research-team-dossier.css";

const STAGE_LABELS: Record<string, { vi: string; en: string }> = {
  PLANNING: { vi: "Đang lập kế hoạch", en: "Planning" },
  ACTIVE: { vi: "Đang triển khai", en: "Active" },
  ON_HOLD: { vi: "Tạm dừng", en: "On hold" },
  COMPLETED: { vi: "Đã hoàn thành", en: "Completed" },
  ARCHIVED: { vi: "Đã lưu trữ", en: "Archived" },
};

const FREQUENCY_LABELS: Record<string, { vi: string; en: string }> = {
  FLEXIBLE: { vi: "Thống nhất lịch sau", en: "To be agreed" },
  WEEKLY: { vi: "Hàng tuần", en: "Weekly" },
  BIWEEKLY: { vi: "Hai tuần một lần", en: "Biweekly" },
  MONTHLY: { vi: "Hàng tháng", en: "Monthly" },
  MILESTONE_BASED: { vi: "Theo từng mốc nghiên cứu", en: "By research milestone" },
};

const DURATION_LABELS: Record<string, { vi: string; en: string }> = {
  FLEXIBLE: { vi: "Trao đổi thêm", en: "To be discussed" },
  "1_SEMESTER": { vi: "1 học kỳ", en: "1 semester" },
  "2_SEMESTERS": { vi: "2 học kỳ", en: "2 semesters" },
  FULL_PROJECT: { vi: "Toàn bộ dự án", en: "Full project" },
};

const MODE_LABELS: Record<string, { vi: string; en: string }> = {
  FLEXIBLE: { vi: "Linh hoạt", en: "Flexible" },
  ONLINE: { vi: "Trực tuyến", en: "Online" },
  HYBRID: { vi: "Kết hợp trực tuyến và trực tiếp", en: "Hybrid" },
  IN_PERSON: { vi: "Trực tiếp", en: "In person" },
};

const PERMISSION_LABELS: Record<MentorPermission, { vi: string; en: string }> = {
  OVERVIEW_VIEW: { vi: "Xem tổng quan dự án", en: "View project overview" },
  PAPERS_VIEW: { vi: "Xem bài báo được chia sẻ", en: "View shared papers" },
  PAPERS_COMMENT: { vi: "Nhận xét bài báo", en: "Comment on papers" },
  PAPERS_SUGGEST: { vi: "Đề xuất bài báo tham khảo", en: "Suggest reference papers" },
  GAPS_VIEW: { vi: "Xem khoảng trống nghiên cứu", en: "View research gaps" },
  GAPS_COMMENT: { vi: "Nhận xét khoảng trống", en: "Comment on gaps" },
  GAPS_RECOMMEND: { vi: "Gợi ý hướng nghiên cứu", en: "Recommend research directions" },
  TASKS_VIEW: { vi: "Xem kế hoạch & công việc chia sẻ", en: "View shared tasks" },
  TASKS_SUGGEST: { vi: "Đề xuất công việc", en: "Suggest tasks" },
  MANUSCRIPTS_VIEW: { vi: "Xem bản thảo được chia sẻ", en: "View shared manuscripts" },
  MANUSCRIPTS_COMMENT: { vi: "Nhận xét bản thảo", en: "Comment on manuscripts" },
  MANUSCRIPTS_SUGGEST: { vi: "Đề xuất chỉnh sửa bản thảo", en: "Suggest manuscript edits" },
  MANUSCRIPTS_REVIEW: { vi: "Phản biện học thuật bản thảo", en: "Review assigned manuscripts" },
  MENTOR_CHAT: { vi: "Trao đổi kênh cố vấn", en: "Mentor communication channel" },
  SUBMISSIONS_VIEW: { vi: "Xem bản nộp nghiên cứu", en: "View research submissions" },
  CONTRIBUTIONS_VIEW: { vi: "Xem ghi nhận đóng góp", en: "View contribution records" },
};

export function formatOptionLabel(map: Record<string, { vi: string; en: string }>, value: string | undefined, language: string): string | undefined {
  if (!value) return undefined;
  const entry = map[value];
  if (!entry) return value;
  return language === "vi" ? entry.vi : entry.en;
}

export function formatSupportLabel(id: string, language: string, t: (key: string) => string): string {
  const found = MENTOR_SUPPORT_AREAS.find(item => item.id === id);
  if (!found) return t(id);
  const translated = t(`supervisor.support.${id}`);
  if (translated !== `supervisor.support.${id}`) return translated;
  return language === "vi" ? t(found.label) : found.label;
}

export function formatPermissionLabel(permission: MentorPermission, language: string): string {
  const entry = PERMISSION_LABELS[permission];
  return entry ? (language === "vi" ? entry.vi : entry.en) : permission;
}

type DossierTab = "overview" | "team" | "needs" | "documents";
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rtd-section"><h3>{title}</h3>{children}</section>;
}
function Paragraph({ value }: { value?: string }) {
  return value ? <p className="whitespace-pre-wrap">{value}</p> : null;
}
function Lines({ values }: { values: string[] }) {
  return <ul className="list-disc space-y-1 pl-5">{values.map((v, i) => <li key={`${i}-${v}`}>{v}</li>)}</ul>;
}

export function ResearchTeamDossierSheet({ projectId, mode, onClose, onPropose, onOpenExistingRequest }: {
  projectId: string; mode: "lecturer" | "owner-preview"; onClose: () => void;
  onPropose?: (dossier: ResearchTeamDossier) => void;
  onOpenExistingRequest?: (projectId: string, requestId: string) => void;
}) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const text = (vn: string, en: string) => vi ? vn : en;
  const userId = useAuthStore(s => s.user?.id);
  const [tab, setTab] = useState<DossierTab>("overview");
  const scroll = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState(false);
  const query = useQuery({
    queryKey: ["academic-support", userId, "team-dossier", mode, projectId],
    queryFn: () => mode === "owner-preview" ? academicSupportApi.previewTeamDossier(projectId) : academicSupportApi.opportunityDossier(projectId),
    enabled: Boolean(userId && projectId), retry: false, staleTime: 0, gcTime: 0,
    refetchInterval: 30_000,
  });
  // Do not retain previously authorized profiles on a failed authorization refresh.
  const d = query.isError ? undefined : query.data;
  const selectTab = (next: DossierTab) => { setTab(next); if (scroll.current) scroll.current.scrollTop = 0; };
  const download = async (file: MentorshipAttachment) => {
    setDownloading(file.id); setDownloadError(false);
    try {
      const blob = await academicSupportApi.attachment(file.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = file.fileName; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setDownloadError(true); } finally { setDownloading(null); }
  };
  const vs = d?.viewerState;
  const blocked = vs?.blockedReason ?? d?.collaborationTerms.directProposeBlockedReason;
  const blockedMessages: Record<string, string> = {
    INCOMING_INVITATION_EXISTS: text("Nhóm này đã gửi lời mời hướng dẫn cho bạn.", "This team has already invited you."),
    PROPOSAL_ALREADY_PENDING: text("Bạn đã gửi đề nghị và đang chờ phản hồi.", "Your proposal is awaiting a response."),
    ALREADY_ACTIVE_MENTOR: text("Bạn đang hướng dẫn nhóm này.", "You already mentor this team."),
    PROSPECTIVE_ACCESS_NOT_CONFIGURED: text("Nhóm chưa thiết lập quyền truy cập dự kiến.", "The team has not configured prospective access."),
    PROSPECTIVE_ACCESS_EXPIRED: text("Chính sách quyền truy cập dự kiến đã hết hạn.", "The prospective access policy has expired."),
    NO_OPEN_ROLE: text("Nhóm đã đủ người hướng dẫn.", "The team has no open mentor places."),
    MENTOR_CAPACITY_REACHED: text("Bạn đã đạt giới hạn nhóm hướng dẫn.", "You have reached your mentoring capacity."),
    MENTOR_NOT_ACCEPTING: text("Bạn đang tạm ngừng nhận nhóm mới.", "You are not accepting new teams."),
  };
  const canPropose = Boolean(d && vs?.canPropose && !query.isFetching && onPropose && mode === "lecturer");
  const members = [...(d?.team.consentedMembers ?? [])].sort((a,b) => Number(b.projectRole === "OWNER") - Number(a.projectRole === "OWNER"));
  const skills = [...new Map(members.flatMap(m => [...(m.expertiseAreas ?? []), ...m.skills]).map(v => [v.trim().normalize("NFC").toLocaleLowerCase(), v.trim()])).values()].filter(Boolean);
  const progressItems = d ? [
    [text("Đã thực hiện", "Completed"), d.progress.completed], [text("Đang thực hiện", "In progress"), d.progress.inProgress],
    [text("Chưa bắt đầu", "Not started"), d.progress.notStarted], [text("Khó khăn", "Challenges"), d.progress.challenges],
    [text("Cần góp ý", "Feedback needed"), d.progress.feedbackNeeded], [text("Mốc tiếp theo", "Next milestone"), d.progress.upcomingMilestone],
  ].filter(([,value]) => Boolean(value)) : [];
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="research-team-dossier" closeLabel={text("Đóng hồ sơ", "Close dossier")} data-no-i18n>
      <header className="rtd-header">
        <p className="rtd-eyebrow">{text("Hồ sơ dự án nghiên cứu", "Research project dossier")}</p>
        <DialogTitle>{d?.overview.title ?? text("Hồ sơ nhóm nghiên cứu", "Research team profile")}</DialogTitle>
        <DialogDescription className="sr-only">{text("Thông tin nhóm cho giảng viên cân nhắc hướng dẫn", "Team information for mentorship consideration")}</DialogDescription>
        {d && <div className="rtd-meta"><span>{d.overview.researchAreas.join(" · ") || d.overview.researchField}</span><span>{formatOptionLabel(STAGE_LABELS, d.overview.stage, language)}</span><span>{d.team.teamMemberCount} {text("thành viên", "members")}</span><span className={d.discovery === "SEEKING_MENTOR" ? "rtd-seeking" : ""}>{d.discovery === "SEEKING_MENTOR" ? text("Đang tìm người hướng dẫn", "Seeking a mentor") : text("Đã đóng tìm kiếm", "Discovery closed")}</span></div>}
        {mode === "owner-preview" && <p className="rtd-preview" role="status">{text("Xem trước đúng dữ liệu giảng viên được phép xem. Thay đổi chưa lưu chưa xuất hiện tại đây.", "Exact authorized lecturer view. Unsaved changes are not shown.")}</p>}
      </header>
      <Tabs idBase="research-team-dossier" value={tab} onValueChange={selectTab} label={text("Hồ sơ dự án", "Project dossier")} className="rtd-tabs" items={[
        {value:"overview",label:text("Tổng quan","Overview")}, {value:"team",label:text("Hồ sơ nhóm","Team profiles")},
        {value:"needs",label:text("Nhu cầu hướng dẫn","Mentoring needs")}, {value:"documents",label:text("Tài liệu","Documents")},
      ]} />
      <div className="rtd-scroll" ref={scroll}>
        {query.isLoading && <div role="status" aria-label={text("Đang tải", "Loading")} className="space-y-5"><Skeleton className="h-20"/><Skeleton className="h-40"/></div>}
        {query.isError && <div role="alert"><p>{t(mentorshipError(query.error))}</p><Button variant="outline" onClick={() => void query.refetch()}>{text("Thử lại", "Retry")}</Button></div>}
        {d && <>
          {tab === "overview" && <TabPanel idBase="research-team-dossier" value="overview">
            <Section title={text("Tóm tắt nghiên cứu", "Research summary")}><Paragraph value={d.overview.summary || text("Nhóm chưa chia sẻ tóm tắt nghiên cứu.","No research summary has been shared.")}/></Section>
            {d.overview.researchProblem && <Section title={text("Vấn đề nghiên cứu", "Research problem")}><Paragraph value={d.overview.researchProblem}/></Section>}
            {d.overview.researchObjectives.length > 0 && <Section title={text("Mục tiêu", "Objectives")}><Lines values={d.overview.researchObjectives}/></Section>}
            {d.overview.researchQuestions.length > 0 && <Section title={text("Câu hỏi nghiên cứu", "Research questions")}><Lines values={d.overview.researchQuestions}/></Section>}
            {d.overview.methodologies.length > 0 && <Section title={text("Phương pháp dự kiến", "Proposed methods")}><p>{d.overview.methodologies.join(" · ")}</p></Section>}
            {progressItems.length > 0 && <Section title={text("Tiến độ hiện tại", "Current progress")}><dl className="rtd-facts">{progressItems.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></Section>}
            {d.overview.expectedOutcomes && <Section title={text("Kết quả kỳ vọng", "Expected outcomes")}><Paragraph value={d.overview.expectedOutcomes}/></Section>}
            <Section title={text("Nhóm nghiên cứu", "Research team")}><div className="flex flex-wrap items-center justify-between gap-3"><p><Users className="mr-2 inline h-4 w-4"/>{d.team.teamMemberCount} {text("thành viên", "members")} · {members.length}/{d.team.teamMemberCount} {text("hồ sơ được chia sẻ", "profiles shared")}</p><Button variant="outline" onClick={() => selectTab("team")}>{text("Xem hồ sơ nhóm","View team profiles")}</Button></div></Section>
          </TabPanel>}
          {tab === "team" && <TabPanel idBase="research-team-dossier" value="team">
            <Section title={text("Hồ sơ nhóm", "Team profiles")}><p className="text-muted-foreground">{members.length}/{d.team.teamMemberCount} {text("thành viên chia sẻ hồ sơ học thuật", "members share academic profiles")}</p></Section>
            <div className="divide-y divide-border">{members.map(m => <MemberProfileRow key={m.userId} fullName={m.fullName} avatarUrl={m.avatarUrl} roleLabel={text(m.projectRole === "OWNER" ? "Đại diện nhóm" : "Thành viên",m.projectRole === "OWNER" ? "Team representative" : "Member")} roleNote={m.researchResponsibility} institutionLine={[m.institutionName,m.department,m.programName,m.academicYearLabel].filter(Boolean).join(" · ")} profileUrl={m.profileUrl} affiliationVerified={m.affiliationVerified} headline={m.headline} shortBio={m.shortBio} skills={m.skills} expertiseAreas={m.expertiseAreas} researchInterests={m.researchInterests} researchMethods={m.researchMethods} featuredWorks={m.featuredWorks} publicLinks={[]}/>)}</div>
            {d.team.unsharedMemberCount > 0 && <p className="rtd-empty">{d.team.unsharedMemberCount} {text("thành viên chưa chia sẻ hồ sơ. Danh tính và thông tin cá nhân được ẩn.", "members have not shared a profile. Their identity and personal details are hidden.")}</p>}
            {skills.length > 0 && <Section title={text("Chuyên môn và kỹ năng nhóm tự khai", "Team's declared expertise and skills")}><p>{skills.join(" · ")}</p></Section>}
          </TabPanel>}
          {tab === "needs" && <TabPanel idBase="research-team-dossier" value="needs">
            <Section title={text("Nội dung cần hỗ trợ", "Requested support")}><Paragraph value={d.needs.mentoringNeeds}/>{d.needs.supportTypes.length > 0 && <p className="mt-2 text-muted-foreground">{d.needs.supportTypes.map(v => formatSupportLabel(v,language,t)).join(" · ")}</p>}{d.needs.researchSupportNeeds?.map(n => <div className="mt-4" key={n.id}><h4 className="font-medium">{n.title}</h4><p>{n.description}</p></div>)}</Section>
            {d.needs.expertise.length > 0 && <Section title={text("Chuyên môn đang tìm", "Requested expertise")}><p>{d.needs.expertise.join(" · ")}</p></Section>}
            {d.needs.mentoringGoals && <Section title={text("Kỳ vọng hợp tác", "Collaboration expectations")}><Paragraph value={d.needs.mentoringGoals}/></Section>}
            <Section title={text("Điều kiện hướng dẫn", "Mentoring conditions")}><dl className="rtd-facts">
              {[[text("Phương pháp", "Methods"),d.needs.methodologies.join(" · ")], [text("Tần suất", "Frequency"),formatOptionLabel(FREQUENCY_LABELS,d.needs.expectedFrequency,language)], [text("Thời gian", "Duration"),formatOptionLabel(DURATION_LABELS,d.needs.expectedDuration,language)], [text("Hình thức", "Working mode"),formatOptionLabel(MODE_LABELS,d.needs.workingMode,language)]].filter(([,v]) => v).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              <div><dt>{text("Vai trò đang mở", "Open role")}</dt><dd>{d.needs.availableRoles.length ? text("Người hướng dẫn", "Mentor") : text("Đã đủ người hướng dẫn", "No open mentor places")}</dd></div>
            </dl>{!d.needs.expectedFrequency && !d.needs.expectedDuration && !d.needs.workingMode && <p className="text-muted-foreground">{text("Lịch và hình thức trao đổi chưa được xác định.","Schedule and working mode are not yet specified.")}</p>}</Section>
          </TabPanel>}
          {tab === "documents" && <TabPanel idBase="research-team-dossier" value="documents">
            <Section title={text("Tài liệu giới thiệu được chia sẻ", "Shared introductory documents")}>
              {d.collaborationTerms.sharedAttachments.length ? <ul className="divide-y divide-border">{d.collaborationTerms.sharedAttachments.map(file => <li className="flex items-center justify-between gap-3 py-3" key={file.id}><span className="min-w-0 break-words"><FileText className="mr-2 inline h-4 w-4"/>{file.fileName}</span><Button variant="outline" size="sm" disabled={downloading !== null} onClick={() => void download(file)} aria-label={`${text("Tải", "Download")} ${file.fileName}`}><Download className="mr-1 h-4 w-4"/>{downloading === file.id ? text("Đang tải…","Downloading…") : text("Tải xuống","Download")}</Button></li>)}</ul> : <p className="text-muted-foreground">{text("Nhóm chưa chia sẻ tài liệu giới thiệu.","No introductory documents have been shared.")}</p>}
              {downloadError && <p role="alert" className="text-destructive">{text("Chưa tải được tệp. Vui lòng thử lại.","Download failed. Please retry.")}</p>}
            </Section>
            {progressItems.length > 0 && <Section title={text("Tiến độ được chia sẻ", "Shared progress")}><dl className="rtd-facts">{progressItems.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></Section>}
            <Section title={text("Quyền truy cập sau khi đồng thuận", "Access after mutual acceptance")}>
              {d.collaborationTerms.prospectiveAccess ? <><Lines values={d.collaborationTerms.prospectiveAccess.permissions.map(p => formatPermissionLabel(p,language))}/><Paragraph value={d.collaborationTerms.prospectiveAccess.scopeNote}/></> : <p>{text("Chủ dự án chưa thiết lập quyền truy cập dự kiến.","The project owner has not configured prospective access.")}</p>}
              <p className="mt-3 text-muted-foreground">{text("Hiện tại chỉ chia sẻ hồ sơ và tệp giới thiệu tại đây; quyền truy cập nội bộ chỉ có sau khi hai bên chấp nhận.","Only this dossier and its introductory files are shared now. Internal access requires mutual acceptance.")}</p>
            </Section>
          </TabPanel>}
        </>}
      </div>
      <footer className="rtd-footer">
        {mode === "lecturer" && blocked && <div role="status" className="rtd-blocked"><span>{blockedMessages[blocked] ?? text("Dự án hiện không nhận đề nghị hướng dẫn.","The project is not accepting proposals.")}</span>{vs?.existingRequestId && onOpenExistingRequest && <Button size="sm" variant="link" onClick={() => onOpenExistingRequest(d!.projectId,vs.existingRequestId!)}>{text("Xem lời mời hiện tại","View existing invitation")}</Button>}</div>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{text("Đóng","Close")}</Button>{mode === "lecturer" && <Button disabled={!canPropose} onClick={() => { if (d && canPropose) onPropose?.(d); }}>{text("Đề nghị hướng dẫn","Offer mentorship")}</Button>}</div>
      </footer>
    </DialogContent>
  </Dialog>;
}
