import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { AvailableMentor } from "@trend/shared-types";
import { ArrowUpRight, BadgeCheck, Bookmark, BookmarkCheck, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { comparisonAvailability, comparisonAvailabilityLabel, comparisonCanInvite } from "./mentor-comparison-model";
import { getAvatarThemeClass, getLecturerInitials, isDemoLecturer } from "./mentor-recommendation-helpers";
import { assessmentMentor } from "./mentor-assessment-profile";
import { MentorAssessmentOverview } from "./mentor-assessment-overview";
import { MentorAssessmentAlignment } from "./mentor-assessment-alignment";
import { MentorAssessmentPaidPanel, usePaidMentorAssessment } from "./mentor-assessment-paid";
import "../mentor-assessment-workspace.css";

interface MentorMatchEvidenceDialogProps {
  projectId: string;
  mentor: AvailableMentor;
  canInvite?: boolean;
  isShortlisted?: boolean;
  shortlistFull?: boolean;
  shortlistBusy?: boolean;
  onToggleShortlist?: (mentor: AvailableMentor) => void;
  onInvite?: (mentor: AvailableMentor, initialDraftMessage?: string) => void;
  onClose: () => void;
}
const tabs = ["profile", "alignment", "ai"] as const;
type Tab = typeof tabs[number];

export function MentorMatchEvidenceDialog(props: MentorMatchEvidenceDialogProps) {
  const actor = useAuthStore(state => state.user?.id);
  return <MentorAssessment key={`${actor}:${props.projectId}:${props.mentor._id}`} {...props} />;
}

function MentorAssessment({ projectId, mentor, canInvite = false, isShortlisted = false, shortlistFull = false, shortlistBusy = false, onToggleShortlist, onInvite, onClose }: MentorMatchEvidenceDialogProps) {
  const { t, language } = useI18n(), isVi = language === "vi", locale = isVi ? "vi" : "en";
  const actor = useAuthStore(state => state.user?.id);
  const [tab, setTab] = useState<Tab>("profile"), scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [tab]);
  const evidence = useQuery({ queryKey: ["academic-support", actor, "mentor-evidence", projectId, mentor._id, locale], queryFn: () => academicSupportApi.mentorEvidence(projectId, mentor._id, locale) });
  const status = (evidence.error as { response?: { status?: number } } | null)?.response?.status;
  const inaccessible = evidence.isError && [401, 403, 404, 409].includes(status ?? 0);
  const profile = useMemo(() => assessmentMentor(mentor, evidence.data), [mentor, evidence.data]);
  const paid = usePaidMentorAssessment(projectId, mentor._id, locale, evidence.data, evidence.isError);
  const availability = comparisonAvailability(profile);
  const inviteAllowed = !evidence.isError && !evidence.isLoading && Boolean(onInvite) && comparisonCanInvite(profile, canInvite);
  const verified = evidence.data?.verifiedLecturer === true && !isDemoLecturer(profile);
  const tabLabel = (value: Tab) => value === "profile" ? (isVi ? "Tổng quan" : "Overview") : value === "alignment" ? (isVi ? "Phù hợp với đề tài" : "Project alignment") : (isVi ? "Phân tích AI" : "AI analysis");
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="mentor-first-dialog" data-no-i18n>
      <DialogHeader className="mentor-first-header">
        <div className={`mentor-first-avatar ${getAvatarThemeClass(mentor._id)}`} aria-hidden="true"><AvatarImage src={mentor.avatarUrl} fallback={getLecturerInitials(mentor.fullName)} /></div>
        <div className="mentor-first-identity"><div className="mentor-first-name-row"><DialogTitle>{mentor.fullName}</DialogTitle>{verified && <span className="mentor-first-verified"><BadgeCheck size={15} aria-hidden="true" />{t("Verified Lecturer")}</span>}</div>
          <DialogDescription>{[mentor.positionTitle, mentor.institutionName].filter(Boolean).join(" · ") || (isVi ? "Chưa có thông tin vị trí và đơn vị" : "Position and institution not shared")}</DialogDescription>
          <div className="mentor-first-identity-meta">{!evidence.isLoading && !inaccessible && <span className="mentor-first-availability" data-state={availability}><span aria-hidden="true" />{comparisonAvailabilityLabel(availability, isVi)}</span>}{isDemoLecturer(profile) && <span>{isVi ? "Dữ liệu mẫu" : "Demo profile"}</span>}
            <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(mentor._id)}`}>{isVi ? "Xem hồ sơ học thuật" : "View academic profile"}<ArrowUpRight size={13} aria-hidden="true" /></Link>
          </div>
        </div>
      </DialogHeader>
      <div className="mentor-first-tabs" role="tablist" aria-label={isVi ? "Tìm hiểu giảng viên" : "Explore lecturer profile"}>{tabs.map(value => <button key={value} type="button" id={`mentor-assessment-tab-${value}`} role="tab" aria-selected={tab === value} aria-controls={`mentor-assessment-panel-${value}`} tabIndex={tab === value ? 0 : -1} onClick={() => setTab(value)} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[2] : tabs[(tabs.indexOf(value) + (event.key === "ArrowRight" ? 1 : 2)) % 3]!;
        setTab(next); document.getElementById(`mentor-assessment-tab-${next}`)?.focus();
      }}>{tabLabel(value)}</button>)}</div>
      <div ref={scroll} className="mentor-first-body mentor-assessment-body" tabIndex={0} role="region" aria-label={isVi ? "Thông tin và đánh giá giảng viên" : "Lecturer profile and assessment"}>
        {evidence.isLoading ? <div role="status" aria-label={t("Loading…")} className="mentor-first-loading"><Skeleton className="h-28 w-full" /><Skeleton className="h-40 w-full" /></div> : <>
          {evidence.isError && <div role="alert" className="mentor-first-load-error"><p>{inaccessible ? (isVi ? "Hồ sơ này hiện không còn khả dụng hoặc bạn không còn quyền xem. Hãy quay lại danh sách để kiểm tra." : "This profile is unavailable or access has changed. Return to discovery to check.") : (isVi ? "Chưa tải được thông tin mới nhất. Vui lòng thử lại." : "Could not load the latest information. Please retry.")}</p>{!inaccessible && <Button variant="outline" onClick={() => void evidence.refetch()}>{t("Try again")}</Button>}</div>}
          {!evidence.isError && <>
            {tab === "profile" && <div role="tabpanel" id="mentor-assessment-panel-profile" aria-labelledby="mentor-assessment-tab-profile"><MentorAssessmentOverview mentor={profile} detail={evidence.data} isVi={isVi} onAlignment={() => setTab("alignment")} /></div>}
            {tab === "alignment" && <div role="tabpanel" id="mentor-assessment-panel-alignment" aria-labelledby="mentor-assessment-tab-alignment"><MentorAssessmentAlignment mentor={profile} detail={evidence.data} isVi={isVi} onAi={() => setTab("ai")} /></div>}
            {tab === "ai" && <MentorAssessmentPaidPanel state={paid} detail={evidence.data} isVi={isVi} />}
          </>}
        </>}
      </div>
      <footer className="mentor-first-footer">
        {onToggleShortlist && !inaccessible && <Button variant="ghost" size="sm" className="mentor-first-shortlist" disabled={shortlistBusy || (!isShortlisted && shortlistFull)} onClick={() => onToggleShortlist(mentor)}>{isShortlisted ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}{isVi ? (isShortlisted ? "Đã lưu cân nhắc" : "Lưu cân nhắc") : (isShortlisted ? "Saved" : "Save to shortlist")}</Button>}
        <Button variant="outline" onClick={onClose}>{t("Close")}</Button>
        {inviteAllowed && <Button onClick={() => { onClose(); onInvite?.(mentor, paid.analysis?.invitationDraft?.text); }}><Send size={15} aria-hidden="true" />{paid.analysis?.invitationDraft ? (isVi ? "Chuẩn bị lời mời" : "Prepare invitation") : (isVi ? "Mời hướng dẫn" : "Invite mentor")}</Button>}
      </footer>
    </DialogContent>
  </Dialog>;
}
