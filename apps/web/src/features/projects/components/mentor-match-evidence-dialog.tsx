import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { AvailableMentor } from "@trend/shared-types";
import { ArrowUpRight, BadgeCheck, Bookmark, BookmarkCheck, ExternalLink, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { comparisonAvailability, comparisonAvailabilityLabel, comparisonCanInvite, comparisonCondition, comparisonSafeHref } from "./mentor-comparison-model";
import { comparisonOriginLabel } from "./mentor-comparison-relevance";
import { deduplicateStrings, formatPublicationAttribution, formatPublicationProvider, formatPublicationScope, formatSupportType, getAvatarThemeClass, getLecturerInitials, isDemoLecturer } from "./mentor-recommendation-helpers";
import { assessmentMentor, assessmentProfileSections, assessmentPublications } from "./mentor-assessment-profile";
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
  const dialogKey = `${actor}:${props.projectId}:${props.mentor._id}`;
  if (props.mentor.academicRelevance) return <RuleBasedMentorDetails key={dialogKey} {...props} />;
  return <MentorAssessment key={dialogKey} {...props} />;
}

function RuleBasedMentorDetails({ mentor, canInvite = false, isShortlisted = false, shortlistFull = false, shortlistBusy = false, onToggleShortlist, onInvite, onClose }: MentorMatchEvidenceDialogProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const unknown = isVi ? "Chưa chia sẻ" : "Not shared";
  const relevance = mentor.academicRelevance!;
  const availability = comparisonAvailability(mentor);
  const inviteAllowed = Boolean(onInvite) && comparisonCanInvite(mentor, canInvite);
  const relevanceTitle = relevance.relevanceClass === "DIRECTLY_RELATED"
    ? (isVi ? "Khớp chủ đề nghiên cứu" : "Research topic match")
    : relevance.relevanceClass === "CLOSELY_RELATED"
      ? (isVi ? "Chung chuyên ngành" : "Shared subfield")
      : relevance.relevanceClass === "SAME_FIELD"
        ? (isVi ? "Cùng lĩnh vực" : "Same field")
        : (isVi ? "Chưa đủ căn cứ đối chiếu" : "No clear taxonomy match");
  const linkedWorkSource = isVi ? "Chủ đề trong công trình gắn với danh tính xác minh" : "Topic in identity-linked work";
  const profileSource = isVi ? "Giảng viên khai báo" : "Lecturer-declared profile";

  const enrichedMentor = useMemo<AvailableMentor>(() => ({
    ...mentor,
    researchInterests: deduplicateStrings([...(mentor.researchInterests ?? []), ...(mentor.preferredSupervisionTopics ?? [])]),
  }), [mentor]);
  const profileSections = useMemo(() => assessmentProfileSections(enrichedMentor), [enrichedMentor]);
  const ruleMatchedTermKeys = useMemo(() => {
    const raw = [
      ...relevance.matchedTopics.map(item => item.name),
      ...relevance.matchedSubfields.map(item => item.name),
      ...relevance.matchedFields.map(item => item.name),
      ...(mentor.matchedTerms ?? []),
    ];
    return new Set(raw.map(item => item.trim().toLowerCase()).filter(Boolean));
  }, [mentor.matchedTerms, relevance.matchedFields, relevance.matchedSubfields, relevance.matchedTopics]);
  const hasAnyExpertise = profileSections.some(section => section.terms.length > 0);
  const supportTypes = deduplicateStrings((mentor.supportTypes ?? []).map(value => formatSupportType(value, isVi)));
  const supervisionTopics = deduplicateStrings(mentor.preferredSupervisionTopics ?? []);
  const publications = assessmentPublications(mentor);

  const conditions: Array<[string, string | number | null | undefined]> = [
    [isVi ? "Nhận hướng dẫn" : "Availability", comparisonAvailabilityLabel(availability, isVi)],
    [isVi ? "Nhóm đang hướng dẫn" : "Active teams", mentor.activeProjectCount],
    [isVi ? "Giới hạn nhận nhóm" : "Team capacity", mentor.maxActiveProjects],
    [isVi ? "Có thể nhận thêm" : "Remaining capacity", mentor.remainingSlots],
    [isVi ? "Tần suất trao đổi" : "Meeting cadence", comparisonCondition(mentor.expectedFrequency, isVi)],
    [isVi ? "Thời gian đồng hành" : "Duration", comparisonCondition(mentor.expectedDuration, isVi)],
    [isVi ? "Hình thức trao đổi" : "Communication mode", comparisonCondition(mentor.communicationMode, isVi)],
  ];
  const populatedConditions = conditions.filter(([, value]) => value != null);
  const missingConditions = conditions.filter(([, value]) => value == null);
  const identityLine = [mentor.positionTitle, mentor.department, mentor.institutionName].filter(Boolean).join(" · ")
    || (isVi ? "Chưa chia sẻ vị trí và đơn vị" : "Position and institution not shared");

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="mentor-first-dialog is-rule-details" data-no-i18n>
      <DialogHeader className="mentor-first-header">
        <div className={`mentor-first-avatar ${getAvatarThemeClass(mentor._id)}`} aria-hidden="true"><AvatarImage src={mentor.avatarUrl} fallback={getLecturerInitials(mentor.fullName)} /></div>
        <div className="mentor-first-identity">
          <div className="mentor-first-name-row">
            <DialogTitle>{mentor.fullName}</DialogTitle>
            {mentor.verifiedLecturer && !isDemoLecturer(mentor) && <span className="mentor-first-verified"><BadgeCheck size={15} aria-hidden="true" />{t("Verified Lecturer")}</span>}
          </div>
          <DialogDescription>{identityLine}</DialogDescription>
          <div className="mentor-first-identity-meta">
            <span className="mentor-first-availability" data-state={availability}><span aria-hidden="true" />{comparisonAvailabilityLabel(availability, isVi)}</span>
            {mentor.sameInstitution && <span>{isVi ? "Cùng đơn vị" : "Same institution"}</span>}
            {isDemoLecturer(mentor) && <span>{isVi ? "Dữ liệu mẫu" : "Demo profile"}</span>}
            <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(mentor._id)}`}>{isVi ? "Xem hồ sơ học thuật" : "View academic profile"}<ArrowUpRight size={13} aria-hidden="true" /></Link>
          </div>
        </div>
      </DialogHeader>

      <div className="mentor-first-body" aria-label={isVi ? "Thông tin đánh giá mức độ phù hợp của giảng viên" : "Lecturer fit and academic match details"}>
        <div className="mentor-first-overview">
          {/* 1. Taxonomy match card */}
          <section className="mentor-first-card mb-4 space-y-3" aria-labelledby="rule-taxonomy-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="rule-taxonomy-heading" className="!mb-0">{isVi ? "Đối chiếu taxonomy" : "Taxonomy match"}</h3>
              <span className="mentor-first-relevance" data-relevance={relevance.relevanceClass === "DIRECTLY_RELATED" ? "direct" : relevance.relevanceClass === "INSUFFICIENT_EVIDENCE" ? "unknown" : "partial"}>
                {relevanceTitle}
              </span>
            </div>
            {relevance.relevanceClass === "INSUFFICIENT_EVIDENCE" && (
              <p className="mentor-first-note">{isVi ? "Chưa tìm thấy chủ đề, chuyên ngành hoặc lĩnh vực taxonomy khớp với dữ liệu chuyên môn hiện có. Bạn vẫn có thể xem chuyên môn và công trình bên dưới để đánh giá thủ công." : "No matching taxonomy topic, subfield, or field was found in the available expertise data. Review the expertise and publications below to evaluate fit manually."}</p>
            )}
            {relevance.matchedTopics.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground">{isVi ? "Chủ đề khớp" : "Matched topics"}</h4>
                <ul className="space-y-1.5">
                  {relevance.matchedTopics.map(topic => (
                    <li key={topic.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                      <span className="font-medium text-foreground">{topic.name}</span>
                      <span className="text-xs text-muted-foreground">{[
                        ...(topic.sources.includes("PROFILE_DECLARATION") ? [profileSource] : []),
                        ...(topic.sources.includes("LINKED_PUBLICATION") ? [linkedWorkSource] : []),
                      ].join(" · ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {relevance.matchedSubfields.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground">{isVi ? "Chuyên ngành khớp" : "Matched subfields"}</h4>
                <ul className="mentor-first-terms">
                  {relevance.matchedSubfields.map(item => (
                    <li key={item.id} className="is-relevant">
                      <span className="mentor-first-relevant-term">{item.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {relevance.matchedFields.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-medium text-muted-foreground">{isVi ? "Lĩnh vực khớp" : "Matched fields"}</h4>
                <ul className="space-y-1.5">
                  {relevance.matchedFields.map(field => (
                    <li key={field.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                      <span>{field.name}</span>
                      <span className="text-xs text-muted-foreground">{field.matchType === "PRIMARY_FIELD_MATCH" ? (isVi ? "Lĩnh vực chính của dự án" : "Project primary field") : (isVi ? "Lĩnh vực liên quan của dự án" : "Related project field")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* 2. Biography & mentoring note */}
          {(mentor.biography || mentor.mentoringNote) && (
            <section className="mentor-first-section" aria-labelledby="rule-bio-heading">
              <h3 id="rule-bio-heading">{isVi ? "Giới thiệu & định hướng hướng dẫn" : "About & mentoring focus"}</h3>
              {mentor.biography && <p className="text-foreground/90">{mentor.biography}</p>}
              {mentor.mentoringNote && mentor.mentoringNote !== mentor.biography && (
                <p className="mentor-first-note mt-2">{isVi ? "Ghi chú nhận hướng dẫn: " : "Mentoring note: "}{mentor.mentoringNote}</p>
              )}
            </section>
          )}

          {/* 3. Full expertise, directions & methods (with matched terms highlighted) */}
          <section className="mentor-first-section" aria-labelledby="rule-expertise-heading">
            <h3 id="rule-expertise-heading">{isVi ? "Chuyên môn và hướng nghiên cứu" : "Expertise and research directions"}</h3>
            {hasAnyExpertise ? (
              <div className="mentor-first-expertise-grid">
                {profileSections.map(section => (
                  <section key={section.id} data-profile-section={section.id} className="mentor-first-expertise-group">
                    <h4>{section.title[isVi ? 0 : 1]}</h4>
                    {section.terms.length ? (
                      <ul className="mentor-first-terms">
                        {section.terms.map(term => {
                          const isMatched = Boolean(term.relevance) || ruleMatchedTermKeys.has(term.text.trim().toLowerCase());
                          return (
                            <li key={term.text} className={isMatched ? "is-relevant" : undefined}>
                              <span className={isMatched ? "mentor-first-relevant-term" : undefined}>{term.text}</span>
                              <span className="sr-only">{`: ${term.origins.map(origin => origin === "researchKeywords" ? (isVi ? "Từ khóa trên hồ sơ" : "Profile keywords") : comparisonOriginLabel(origin, isVi)).join(", ")}`}</span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="mentor-first-empty">{unknown}</p>
                    )}
                  </section>
                ))}
              </div>
            ) : (
              <p className="mentor-first-empty">{isVi ? "Giảng viên chưa chia sẻ công khai danh sách chuyên môn." : "The lecturer has not shared public expertise terms."}</p>
            )}
          </section>

          {/* 4. Mentoring scope + Working conditions */}
          <div className="mentor-first-conditions-grid">
            <section className="mentor-first-section">
              <h3>{isVi ? "Phạm vi nhận hướng dẫn" : "Declared mentoring scope"}</h3>
              {supportTypes.length > 0 ? (
                <ul className="mentor-first-terms">
                  {supportTypes.map(item => <li key={item}><span>{item}</span></li>)}
                </ul>
              ) : (
                <p className="mentor-first-empty">{isVi ? "Chưa chọn nội dung hỗ trợ cụ thể" : "No specific support areas listed"}</p>
              )}
              {supervisionTopics.length > 0 && (
                <div className="mt-3 space-y-1.5">
                  <h4 className="text-xs font-medium text-muted-foreground">{isVi ? "Chủ đề ưu tiên hướng dẫn" : "Preferred supervision topics"}</h4>
                  <ul className="mentor-first-terms">
                    {supervisionTopics.map(topic => <li key={topic}><span>{topic}</span></li>)}
                  </ul>
                </div>
              )}
              <p className="mentor-first-note">{isVi ? "Phạm vi tự khai, chưa phải cam kết với dự án này." : "Declared scope, not a commitment to this project."}</p>
            </section>

            <section className="mentor-first-section">
              <h3>{isVi ? "Sức chứa & điều kiện đồng hành" : "Capacity & working conditions"}</h3>
              <dl className="mentor-first-conditions">
                {populatedConditions.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {missingConditions.length > 0 && (
                <p className="mentor-first-note">
                  {isVi ? "Chưa chia sẻ: " : "Not shared: "}
                  {missingConditions.map(([label]) => label).join(" · ")}
                </p>
              )}
            </section>
          </div>

          {/* 5. Representative publications */}
          <section className="mentor-first-section" aria-labelledby="rule-publications-heading">
            <h3 id="rule-publications-heading">{isVi ? "Công trình nghiên cứu tiêu biểu" : "Selected research publications"}</h3>
            {publications.length > 0 ? (
              <ol className="mentor-first-publications">
                {publications.map((pub, index) => (
                  <li key={`${pub.paperId ?? pub.title}:${index}`}>
                    <h4>
                      {comparisonSafeHref(pub.href) ? (
                        <a href={comparisonSafeHref(pub.href)} target="_blank" rel="noopener noreferrer">
                          {pub.title}
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                      ) : pub.title}
                    </h4>
                    <p className="mentor-first-note">
                      {[pub.year, pub.venue, formatPublicationProvider(pub.source, isVi), pub.evidenceScope ? formatPublicationScope(pub.evidenceScope, isVi) : null, formatPublicationAttribution(pub.attribution, isVi)].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mentor-first-empty">
                {isVi
                  ? "Chưa có công trình liên kết công khai. Bạn có thể mở hồ sơ học thuật để xem thêm thông tin."
                  : "No public linked publications yet. Open the academic profile for more details."}
              </p>
            )}
          </section>

          <p className="pt-3 text-xs leading-5 text-muted-foreground">
            {isVi
              ? "Đây là đối chiếu giữa các mục taxonomy đã khai báo và chủ đề PaperTopic có gắn danh tính xác minh. Kết quả không đánh giá năng lực giảng dạy."
              : "This compares declared taxonomy entries and structured PaperTopic records with verified identity attribution. It does not rate teaching ability."}
          </p>
        </div>
      </div>

      <footer className="mentor-first-footer">
        {onToggleShortlist && <Button variant="ghost" size="sm" className="mentor-first-shortlist" disabled={shortlistBusy || (!isShortlisted && (shortlistFull || !comparisonCanInvite(mentor, true)))} onClick={() => onToggleShortlist(mentor)}>{isShortlisted ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}{isVi ? (isShortlisted ? "Đã lưu cân nhắc" : "Lưu cân nhắc") : (isShortlisted ? "Saved" : "Save to shortlist")}</Button>}
        <Button variant="outline" onClick={onClose}>{t("Close")}</Button>
        {inviteAllowed && <Button onClick={() => { onClose(); onInvite?.(mentor); }}><Send size={15} aria-hidden="true" />{isVi ? "Mời hướng dẫn" : "Invite mentor"}</Button>}
      </footer>
    </DialogContent>
  </Dialog>;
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
