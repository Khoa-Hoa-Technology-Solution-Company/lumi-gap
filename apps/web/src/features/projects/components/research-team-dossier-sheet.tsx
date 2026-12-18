import { useQuery } from "@tanstack/react-query";
import { MENTOR_SUPPORT_AREAS, type MentorPermission, type ResearchTeamDossier } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { discoveryProfileFromDossier, DiscoveryProfilePrivacyHint, MentorDiscoveryProfile } from "./mentor-discovery-profile";
import "../research-team-dossier.css";

const PERMISSION_LABELS: Record<MentorPermission, { vi: string; en: string }> = {
  OVERVIEW_VIEW: { vi: "Xem tổng quan dự án", en: "View project overview" },
  PAPERS_VIEW: { vi: "Xem bài báo được chia sẻ", en: "View shared papers" },
  PAPERS_COMMENT: { vi: "Nhận xét bài báo", en: "Comment on papers" },
  PAPERS_SUGGEST: { vi: "Đề xuất bài báo tham khảo", en: "Suggest reference papers" },
  GAPS_VIEW: { vi: "Xem khoảng trống nghiên cứu", en: "View research gaps" },
  GAPS_COMMENT: { vi: "Nhận xét khoảng trống", en: "Comment on gaps" },
  GAPS_RECOMMEND: { vi: "Gợi ý hướng nghiên cứu", en: "Recommend research directions" },
  TASKS_VIEW: { vi: "Xem kế hoạch & công việc chia sẻ", en: "View shared tasks" },
  TASKS_ASSIGN: { vi: "Giao việc trực tiếp cho thành viên", en: "Assign tasks directly to project members" },
  TASKS_SUGGEST: { vi: "Đề xuất công việc", en: "Suggest tasks" },
  MANUSCRIPTS_VIEW: { vi: "Xem bản thảo được chia sẻ", en: "View shared manuscripts" },
  MANUSCRIPTS_COMMENT: { vi: "Nhận xét bản thảo", en: "Comment on manuscripts" },
  MANUSCRIPTS_SUGGEST: { vi: "Đề xuất chỉnh sửa bản thảo", en: "Suggest manuscript edits" },
  MANUSCRIPTS_REVIEW: { vi: "Phản biện học thuật bản thảo", en: "Review assigned manuscripts" },
  MENTOR_CHAT: { vi: "Trao đổi kênh cố vấn", en: "Mentor communication channel" },
  SUBMISSIONS_VIEW: { vi: "Xem bản nộp nghiên cứu", en: "View research submissions" },
  CONTRIBUTIONS_VIEW: { vi: "Xem ghi nhận đóng góp", en: "View contribution records" },
};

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

export function ResearchTeamDossierSheet({ projectId, mode, onClose, onPropose, onOpenExistingRequest }: {
  projectId: string; mode: "lecturer" | "owner-preview"; onClose: () => void;
  onPropose?: (dossier: ResearchTeamDossier) => void;
  onOpenExistingRequest?: (projectId: string, requestId: string) => void;
}) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const text = (vn: string, en: string) => vi ? vn : en;
  const userId = useAuthStore(s => s.user?.id);
  const query = useQuery({
    queryKey: ["academic-support", userId, "team-dossier", mode, projectId],
    queryFn: () => mode === "owner-preview" ? academicSupportApi.previewTeamDossier(projectId) : academicSupportApi.opportunityDossier(projectId),
    enabled: Boolean(userId && projectId), retry: false, staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: true, refetchInterval: 30_000,
  });
  // Do not retain previously authorized profiles on a failed authorization refresh.
  const d = query.isError ? undefined : query.data;
  const ownSharing = useQuery({
    queryKey: ["academic-support", userId, "my-profile-consent", projectId],
    queryFn: () => academicSupportApi.myProfileConsent(projectId),
    enabled: mode === "owner-preview" && Boolean(userId && d) && !d?.team.consentedMembers.some(member => member.userId === userId),
    retry: false, refetchOnWindowFocus: "always",
  });
  const ownProfilePrivate = mode === "owner-preview" && !ownSharing.isError && ownSharing.data?.profileVisibility === "PRIVATE"
    && !d?.team.consentedMembers.some(member => member.userId === userId);
  const vs = d?.viewerState;
  const blocked = vs?.blockedReason ?? d?.collaborationTerms.directProposeBlockedReason;
  const blockedMessages: Record<string, string> = {
    INCOMING_INVITATION_EXISTS: text("Nhóm này đã gửi lời mời hướng dẫn cho bạn.", "This team has already invited you."),
    PROPOSAL_ALREADY_PENDING: text("Bạn đã gửi đề nghị và đang chờ phản hồi.", "Your proposal is awaiting a response."),
    ALREADY_ACTIVE_MENTOR: text("Bạn đang hướng dẫn nhóm này.", "You already mentor this team."),
    NO_OPEN_ROLE: text("Nhóm đã đủ người hướng dẫn.", "The team has no open mentor places."),
    MENTOR_CAPACITY_REACHED: text("Bạn đã đạt giới hạn nhóm hướng dẫn.", "You have reached your mentoring capacity."),
    MENTOR_NOT_ACCEPTING: text("Bạn đang tạm ngừng nhận nhóm mới.", "You are not accepting new teams."),
  };
  const canPropose = Boolean(d && vs?.canPropose && !query.isFetching && onPropose && mode === "lecturer");
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="research-team-dossier" closeLabel={text("Đóng hồ sơ", "Close dossier")} data-no-i18n>
      <DialogTitle className="sr-only">{d?.overview.discoveryTitle || d?.overview.title || text("Hồ sơ nhóm nghiên cứu", "Research team profile")}</DialogTitle>
      <DialogDescription className="sr-only">{text("Thông tin nhóm cho giảng viên cân nhắc hướng dẫn", "Team information for mentorship consideration")}</DialogDescription>
      <div className="rtd-scroll">
        {query.isLoading && <div role="status" aria-label={text("Đang tải", "Loading")} className="space-y-5"><Skeleton className="h-20"/><Skeleton className="h-40"/></div>}
        {query.isError && <div role="alert"><p>{t(mentorshipError(query.error))}</p><Button variant="outline" onClick={() => void query.refetch()}>{text("Thử lại", "Retry")}</Button></div>}
        {d && <MentorDiscoveryProfile profile={discoveryProfileFromDossier(d)} showMemberAvailability={mode === "lecturer"} />}
        {d && ownProfilePrivate && <DiscoveryProfilePrivacyHint />}
      </div>
      <footer className="rtd-footer">
        {mode === "lecturer" && blocked && <div role="status" className="rtd-blocked"><span>{blockedMessages[blocked] ?? text("Dự án hiện không nhận đề nghị hướng dẫn.","The project is not accepting proposals.")}</span>{vs?.existingRequestId && onOpenExistingRequest && <Button size="sm" variant="link" onClick={() => onOpenExistingRequest(d!.projectId,vs.existingRequestId!)}>{text("Xem lời mời hiện tại","View existing invitation")}</Button>}</div>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>{text("Đóng","Close")}</Button>{mode === "lecturer" && <Button disabled={!canPropose} onClick={() => { if (d && canPropose) onPropose?.(d); }}>{text("Đề nghị hướng dẫn","Offer mentorship")}</Button>}</div>
      </footer>
    </DialogContent>
  </Dialog>;
}
