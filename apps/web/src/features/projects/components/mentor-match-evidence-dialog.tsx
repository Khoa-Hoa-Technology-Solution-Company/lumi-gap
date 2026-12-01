import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { AvailableMentor, ValidatedMentorAiExplanation } from "@trend/shared-types";
import { ArrowUpRight, BadgeCheck, BookOpen, CalendarDays, CircleHelp, ExternalLink, Loader2, Send, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { buildMentorAssessment } from "./mentor-assessment-model";
import { comparisonAvailability, comparisonAvailabilityLabel, comparisonCanInvite, comparisonCondition, comparisonSafeHref } from "./mentor-comparison-model";
import { comparisonTermKey } from "./mentor-comparison-relevance";
import { deduplicateStrings, extractOrcidId, formatIdentityProvider, formatPublicationAttribution, formatPublicationProvider, formatPublicationScope, formatSupportType, getAvatarThemeClass, getLecturerInitials, isDemoLecturer, NEED_PRIORITY_LABELS } from "./mentor-recommendation-helpers";
import { AssessmentAiNote, AssessmentEvidenceItem, groupAssessmentEvidence } from "./mentor-assessment-evidence";
import { useAssessmentSidebar } from "./use-assessment-sidebar";

interface MentorMatchEvidenceDialogProps {
  projectId: string;
  mentor: AvailableMentor;
  canInvite?: boolean;
  onInvite?: (mentor: AvailableMentor, initialDraftMessage?: string) => void;
  onClose: () => void;
}

export function MentorMatchEvidenceDialog(props: MentorMatchEvidenceDialogProps) {
  const actor = useAuthStore(s => s.user?.id);
  return <MentorAssessment key={`${actor}:${props.projectId}:${props.mentor._id}`} {...props} />;
}

function MentorAssessment({ projectId, mentor, canInvite = false, onInvite, onClose }: MentorMatchEvidenceDialogProps) {
  const { t, language } = useI18n(), isVi = language === "vi", locale = isVi ? "vi" : "en";
  const userId = useAuthStore(s => s.user?.id);
  const [aiState, setAiState] = useState<{ bindingKey: string; data: ValidatedMentorAiExplanation } | null>(null);
  const [aiStale, setAiStale] = useState(false);
  const evidence = useQuery({
    queryKey: ["academic-support", userId, "mentor-evidence", projectId, mentor._id, locale],
    queryFn: () => academicSupportApi.mentorEvidence(projectId, mentor._id, locale),
  });
  const detailStatus = (evidence.error as { response?: { status?: number } } | null)?.response?.status;
  const detailUnavailable = evidence.isError && [401, 403, 404, 409].includes(detailStatus ?? 0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const stickySidebar = useAssessmentSidebar(scrollRef, sidebarRef, !evidence.isLoading && !detailUnavailable);
  const assessment = useMemo(() => buildMentorAssessment(mentor, evidence.data, isVi), [mentor, evidence.data, isVi]);
  const { rec } = assessment;
  const bindingKey = JSON.stringify([userId, projectId, mentor._id, locale,
    evidence.data?.assessmentContextHash ?? [rec, evidence.data], evidence.data?.canGenerateAiExplanation]);
  const currentBinding = useRef(bindingKey);
  currentBinding.current = bindingKey;
  useEffect(() => { setAiState(null); }, [bindingKey]);
  const explainMutation = useMutation({
    mutationFn: async () => {
      const targetKey = bindingKey;
      const result = await academicSupportApi.explainMentor(projectId, mentor._id, locale);
      return { targetKey, result };
    },
    onSuccess: ({ targetKey, result }) => {
      if (targetKey !== currentBinding.current) return;
      if (evidence.data?.assessmentContextHash && result.contextHash !== evidence.data.assessmentContextHash) {
        setAiState(null); setAiStale(true); void evidence.refetch();
        return;
      }
      setAiState({ bindingKey: targetKey, data: result });
    },
  });
  const aiPlan = aiState?.bindingKey === bindingKey ? aiState.data : null;
  const inlineAi = !detailUnavailable && !evidence.isError && evidence.data?.canGenerateAiExplanation !== false && aiPlan?.source === "AI_VALIDATED" && aiPlan.kind === "NEED_EVIDENCE_ASSESSMENT" ? aiPlan : null;
  const effectiveMentor = { ...mentor, recommendation: rec };
  const availability = comparisonAvailability(effectiveMentor);
  const canDirectlyInvite = Boolean(!detailUnavailable && onInvite && comparisonCanInvite(effectiveMentor, canInvite));
  const publications = evidence.data?.publications ?? [];
  const publicationGroups = groupAssessmentEvidence(assessment.evidence.filter(ev => ev.source.startsWith("PUBLICATION_")), publications, isVi);
  const recordedActivity = groupAssessmentEvidence(assessment.evidence.filter(ev => ev.source === "PLATFORM_RECORDED_ACTIVITY"), publications, isVi);
  const extraPublications = publications.filter(pub => !publicationGroups.some(group => group.publication === pub || group.items.some(ev => ev.label === pub.title)));
  const declaredScope = deduplicateStrings([...(evidence.data?.mentoringNeeds ?? []), ...(mentor.supportTypes ?? [])].map(type => formatSupportType(type, isVi)));
  const questions = inlineAi?.discussionQuestions.length ? inlineAi.discussionQuestions : deduplicateStrings(assessment.rows.slice(0, 3).map(row => row.question));
  const activeCount = rec?.eligibility.activeProjectCount ?? mentor.activeProjectCount;
  const remainingSlots = rec?.eligibility.remainingSlots ?? mentor.remainingSlots;
  const unknown = isVi ? "Chưa chia sẻ" : "Not shared";
  const scheduling = [
    { label: isVi ? "Tần suất" : "Cadence", value: comparisonCondition(mentor.expectedFrequency, isVi) },
    { label: isVi ? "Thời gian đồng hành" : "Duration", value: comparisonCondition(mentor.expectedDuration, isVi) },
    { label: isVi ? "Hình thức" : "Mode", value: comparisonCondition(mentor.communicationMode, isVi) },
  ];
  const missingSchedule = scheduling.filter(item => !item.value);
  const needInterpretation = (needId: string) => {
    const note = inlineAi?.needNotes.find(item => item.needId === needId);
    return note ? <AssessmentAiNote isVi={isVi} note={note.note} uncertainty={note.uncertainty}
      data-ai-need={needId} data-ai-cites={JSON.stringify(note.evidenceIds)} /> : null;
  };
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="mentor-assessment-dialog max-h-[92dvh] p-0" data-no-i18n>
      <DialogHeader className="mentor-assessment-header text-left">
        <div className="mentor-assessment-identity">
          <div className={`mentor-avatar ${getAvatarThemeClass(mentor._id)}`} aria-hidden="true">{mentor.avatarUrl ? <img src={mentor.avatarUrl} alt="" referrerPolicy="no-referrer" /> : getLecturerInitials(mentor.fullName)}</div>
          <div className="min-w-0 flex-1">
            <DialogTitle className="mentor-assessment-name">{mentor.fullName}</DialogTitle>
            <DialogDescription className="mentor-assessment-affiliation">{[mentor.positionTitle, mentor.institutionName].filter(Boolean).join(" · ") || unknown}</DialogDescription>
            <div className="mentor-assessment-identity-meta">
              {mentor.verifiedLecturer && !isDemoLecturer(mentor) && <span className="mentor-assessment-verified"><BadgeCheck size={14} aria-hidden="true" />{t("Verified Lecturer")}</span>}
              <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(mentor._id)}`}>{isVi ? "Xem hồ sơ học thuật" : "View academic profile"}<ArrowUpRight size={13} aria-hidden="true" /></Link>
            </div>
          </div>
        </div>
      </DialogHeader>
      <div ref={scrollRef} className="mentor-assessment-body" tabIndex={0} role="region" aria-label={isVi ? "Đối chiếu nhu cầu và minh chứng cố vấn" : "Mentor needs and evidence assessment"}>
        {evidence.isLoading ? <div role="status" aria-label={t("Loading…")} className="mentor-assessment-loading"><Skeleton className="h-60 w-full" /><Skeleton className="h-60 w-full" /></div> : <>
          {evidence.isError && (
            <div role="alert" className="mentor-assessment-load-error">
              <p>
                {detailStatus === 409 || detailStatus === 403
                  ? (isVi ? "Giảng viên này hiện không còn mở tiếp nhận hướng dẫn hoặc không đủ điều kiện xác minh." : "This lecturer is no longer open to mentoring or no longer meets verification requirements.")
                  : (isVi ? "Chưa tải được căn cứ chi tiết. Hãy thử lại để kiểm tra thông tin mới nhất." : "Detailed evidence could not load. Retry to check the latest information.")}
              </p>
              {!detailUnavailable && <Button size="sm" variant="outline" onClick={() => void evidence.refetch()}>{t("Try again")}</Button>}
            </div>
          )}
          {!detailUnavailable && <>
          <div className="mentor-assessment-grid">
            <div className="mentor-assessment-main">
              <section aria-labelledby="assessment-alignment-heading">
                <div className="mentor-assessment-section-head">
                  <h3 id="assessment-alignment-heading">{isVi ? "Phân tích sự phù hợp với dự án" : "Project relevance assessment"}</h3>
                  {evidence.data?.canGenerateAiExplanation !== false && !evidence.isError && <Button size="sm" variant="outline" aria-busy={explainMutation.isPending} disabled={explainMutation.isPending} onClick={() => { setAiStale(false); explainMutation.mutate(); }}>{explainMutation.isPending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Sparkles size={14} aria-hidden="true" />}{isVi ? "Phân tích bằng AI" : "Analyze with AI"}</Button>}
                </div>
                {evidence.data?.assessmentContext?.title && <p className="mentor-assessment-project-name">{evidence.data.assessmentContext.title}</p>}
                <p className="mentor-assessment-overview">{inlineAi?.summary || assessment.headline}</p>
                {rec?.complementaryNote && <p className="mentor-assessment-complementary">{rec.complementaryNote}</p>}
                <p className="mentor-assessment-footnote">{isVi ? "Chuyên môn và phạm vi tự khai chưa phải cam kết hướng dẫn; công trình liên quan không chứng minh năng lực hướng dẫn. Thiếu dữ liệu không có nghĩa thiếu chuyên môn." : "Declared expertise and scope are not mentoring commitments; related publications do not establish mentoring ability. Missing data does not imply missing expertise."}</p>
                {inlineAi && <p className="mentor-assessment-ai-label">{isVi ? "Có diễn giải AI, đối chiếu với căn cứ gốc bên dưới" : "Includes AI interpretation; check the original sources below"}</p>}
                <div aria-live="polite" className="mentor-assessment-ai-status">
                  {evidence.data?.canGenerateAiExplanation === false && <p>{evidence.data.aiExplanationDisabledReason}</p>}
                  {explainMutation.isPending && <p role="status">{isVi ? "Đang phân tích nhu cầu và minh chứng…" : "Analyzing needs and evidence…"}</p>}
                  {(explainMutation.isError || aiPlan?.source === "DETERMINISTIC_TEMPLATE") && <p role="status">{isVi ? "Chưa thể hiển thị diễn giải AI. Minh chứng gốc vẫn có thể xem bên dưới." : "AI interpretation is unavailable. Original evidence remains available below."}</p>}
                  {aiStale && <p role="status">{isVi ? "Dữ liệu đã thay đổi. Hãy phân tích lại với căn cứ mới." : "The context changed. Analyze again using the updated evidence."}</p>}
                </div>
                {assessment.rows.length ? <ul className="mentor-assessment-needs">{assessment.rows.map(row => {
                  const confirmed = row.need.relationship === "LECTURER_CONFIRMED";
                  const groups = groupAssessmentEvidence(row.linked, publications, isVi);
                  const namedTerms = new Set(groups.filter(group => !group.items[0]!.source.startsWith("PUBLICATION_")).flatMap(group => group.name.split(/[,;·|\n]/).map(comparisonTermKey)));
                  const distinctTerms = row.terms.filter(term => !namedTerms.has(comparisonTermKey(term)));
                  return <li key={row.need.needId} className="mentor-assessment-need" data-assessment-need={row.need.needId} data-relationship={row.need.relationship} data-status={confirmed ? "confirmed" : row.supported ? "related" : "unresolved"}>
                    <div className="mentor-assessment-need-topline">
                      <span>{NEED_PRIORITY_LABELS[row.need.priority][isVi ? "vi" : "en"]}</span>
                      {row.need.status === "SUGGESTED" && <span>{isVi ? "Gợi ý chưa xác nhận" : "Unconfirmed suggestion"}</span>}
                      {row.need.alreadyCovered && <span>{isVi ? "Đã có cố vấn xác nhận" : "Covered by an active mentor"}</span>}
                      <span className="mentor-assessment-need-state">{confirmed ? <BadgeCheck size={14} aria-hidden="true" /> : !row.supported ? <CircleHelp size={14} aria-hidden="true" /> : null}{confirmed ? (isVi ? "Giảng viên đã xác nhận" : "Lecturer confirmed") : row.supported ? (isVi ? "Có căn cứ liên quan" : "Related evidence") : (isVi ? "Cần làm rõ" : "Needs clarification")}</span>
                    </div>
                    <h4>{row.need.needTitle}</h4>
                    {distinctTerms.length > 0 && <p className="mentor-assessment-expertise">{distinctTerms.map((term, index) => <span key={comparisonTermKey(term)}>{index > 0 && <span aria-hidden="true"> · </span>}<mark data-essential-relevance={row.need.priority === "ESSENTIAL" ? true : undefined}>{term}</mark></span>)}</p>}
                    {needInterpretation(row.need.needId) ?? <p className="mentor-assessment-relevance">{row.relevance}</p>}
                    <div className="mentor-assessment-request"><strong>{isVi ? "Việc nhóm có thể đề nghị" : "Task to discuss"}</strong>
                      <p>{inlineAi?.needNotes.find(note => note.needId === row.need.needId)?.supportRequest || row.supportRequest || `${row.tasks[0]?.stage}: ${row.tasks[0]?.text}`}</p>
                    </div>
                    {!inlineAi?.needNotes.some(note => note.needId === row.need.needId) && <p className="mentor-assessment-missing"><strong>{isVi ? "Cần xác nhận: " : "Confirm: "}</strong>{row.question}</p>}
                    {groups.length > 0 && <ul className="mentor-assessment-need-evidence" aria-label={isVi ? "Minh chứng liên quan" : "Related evidence"}>{groups.map(group => <AssessmentEvidenceItem key={group.items[0]!.id} group={group} isVi={isVi} highlightTerms={row.terms} />)}</ul>}
                  </li>;
                })}</ul> : <p className="mentor-assessment-empty">{isVi ? "Chưa có nhu cầu nghiên cứu để đối chiếu. Hãy xác định nội dung nhóm cần được hỗ trợ." : "No research needs are available to assess. Define the support your team needs."}</p>}
              </section>
            </div>
            <aside ref={sidebarRef} className="mentor-assessment-side" data-sticky={stickySidebar} aria-label={isVi ? "Công trình và điều kiện hướng dẫn" : "Publications and mentoring conditions"}>
              <section aria-labelledby="assessment-conditions-heading">
                <h3 id="assessment-conditions-heading"><CalendarDays size={18} aria-hidden="true" />{isVi ? "Điều kiện hướng dẫn" : "Mentoring conditions"}</h3>
                <dl className="mentor-assessment-conditions">
                  <div><dt>{isVi ? "Nhận hướng dẫn" : "Availability"}</dt><dd className="mentor-assessment-availability" data-state={availability}>{comparisonAvailabilityLabel(availability, isVi)}</dd></div>
                  {activeCount != null && <div><dt>{isVi ? "Dự án đang hướng dẫn" : "Active projects"}</dt><dd className="mentor-assessment-capacity">{activeCount}</dd></div>}
                  {remainingSlots != null && <div><dt>{isVi ? "Số nhóm còn có thể nhận" : "Remaining capacity"}</dt><dd className="mentor-assessment-capacity" data-state={availability}>{remainingSlots}</dd></div>}
                  {scheduling.filter(item => item.value).map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
                  {missingSchedule.length > 0 && <div data-missing-schedule><dt>{missingSchedule.length === scheduling.length ? (isVi ? "Lịch trao đổi" : "Meeting schedule") : unknown}</dt><dd>{missingSchedule.length === scheduling.length ? unknown : missingSchedule.map(item => item.label).join(" · ")}</dd></div>}
                  <div className="mentor-assessment-scope"><dt>{isVi ? "Phạm vi tự khai" : "Declared scope"}</dt><dd>{declaredScope.length ? declaredScope.join(" · ") : unknown}</dd></div>
                </dl>
              </section>
              <section aria-labelledby="assessment-publications-heading">
                <h3 id="assessment-publications-heading"><BookOpen size={18} aria-hidden="true" />{isVi ? "Công trình nghiên cứu" : "Research publications"}</h3>
                {publicationGroups.length + extraPublications.length > 0 ? <ul className="mentor-assessment-publications">
                  {publicationGroups.map(group => <AssessmentEvidenceItem key={group.items[0]!.id} group={group} isVi={isVi} expanded ai={inlineAi} />)}
                  {extraPublications.map(pub => <li key={`${pub.paperId}:${pub.title}`} data-publication-id={pub.paperId} className="mentor-assessment-evidence-item">
                    <p className="mentor-assessment-source-kind">{formatPublicationProvider(pub.source, isVi)}</p>
                    <p className="mentor-assessment-evidence-name">{comparisonSafeHref(pub.href) ? <a href={comparisonSafeHref(pub.href)} target="_blank" rel="noopener noreferrer">{pub.title}<ExternalLink size={13} aria-hidden="true" /></a> : pub.title}</p>
                    <p className="mentor-assessment-evidence-meta">{[pub.year, pub.venue, formatPublicationScope(pub.evidenceScope, isVi), formatPublicationAttribution(pub.attribution, isVi)].filter(Boolean).join(" · ")}</p>
                  </li>)}
                </ul> : <p className="mentor-assessment-empty">{isVi ? "Chưa có công trình liên kết trong dữ liệu hiện có. Thiếu dữ liệu công bố không phản ánh năng lực chuyên môn hoặc chất lượng hướng dẫn." : "No linked publications in available records. Missing publication data does not indicate insufficient expertise or mentoring quality."}</p>}
                {Boolean(evidence.data?.identities.length) && <div className="mentor-assessment-identities">{evidence.data!.identities.map(identity => comparisonSafeHref(identity.href) ? <a key={identity.href} href={comparisonSafeHref(identity.href)} target="_blank" rel="noopener noreferrer">{formatIdentityProvider(identity.provider)}{identity.provider === "ORCID" && `: ${extractOrcidId(identity.href) ?? ""}`}<ExternalLink size={12} aria-hidden="true" /></a> : <span key={identity.href}>{formatIdentityProvider(identity.provider)}</span>)}</div>}
              </section>
              <section aria-labelledby="assessment-experience-heading">
                <h3 id="assessment-experience-heading"><Users size={18} aria-hidden="true" />{isVi ? "Kinh nghiệm hướng dẫn" : "Mentoring experience"}</h3>
                {recordedActivity.length ? <ul className="mentor-assessment-activity">{recordedActivity.map(group => <AssessmentEvidenceItem key={group.items[0]!.id} group={group} isVi={isVi} expanded ai={inlineAi} />)}</ul> : <p className="mentor-assessment-empty">{isVi ? "Chưa có lịch sử hướng dẫn được chia sẻ trong dữ liệu này." : "No mentoring history is shared in these records."}</p>}
              </section>

            </aside>
          </div>
          {(assessment.clarify.length > 0 || assessment.uncertainties.length > 0 || questions.length > 0) && <div className="mentor-assessment-followup">
              {assessment.unresolved.some(row => row.need.priority === "ESSENTIAL") && <section aria-labelledby="assessment-unresolved-heading">
                <h3 id="assessment-unresolved-heading">{isVi ? "Nhu cầu thiết yếu chưa đủ căn cứ" : "Essential needs without sufficient evidence"}</h3>
                <ul>{assessment.unresolved.filter(row => row.need.priority === "ESSENTIAL").map(row => <li key={row.need.needId}>{row.need.needTitle}</li>)}</ul>
              </section>}
              {inlineAi?.provisionalScope && <section aria-labelledby="assessment-provisional-heading"><h3 id="assessment-provisional-heading">{isVi ? "Phạm vi dự kiến để trao đổi" : "Provisional scope to discuss"}</h3><p>{inlineAi.provisionalScope}</p></section>}
              {(assessment.clarify.length > 0 || assessment.uncertainties.length > 0) && <section className="mentor-assessment-clarifications" aria-labelledby="assessment-clarify-heading">
                <h3 id="assessment-clarify-heading"><CircleHelp size={17} aria-hidden="true" />{isVi ? "Nhóm cần làm rõ" : "Clarify as a team"}</h3>
                <ul>{deduplicateStrings([...assessment.clarify, ...assessment.uncertainties]).map(item => <li key={item}>{item}</li>)}</ul>
              </section>}
              {questions.length > 0 && <section className="mentor-assessment-questions" aria-labelledby="assessment-contact-heading">
                <h3 id="assessment-contact-heading">{isVi ? "Câu hỏi gợi ý trao đổi trước khi mời" : "Questions to confirm before inviting"}</h3>
                <ul>{questions.map(question => <li key={question}>{question}</li>)}</ul>
                <p className="mentor-assessment-footnote">{isVi ? "Giảng viên có thể xác nhận phạm vi hỗ trợ khi phản hồi lời mời." : "The lecturer can confirm support scope when responding to the invitation."}</p>
              </section>}
          </div>}
          </>}
        </>}
      </div>
      <footer className="mentor-assessment-footer">
        {canInvite && !canDirectlyInvite && !detailUnavailable && availability !== "ACCEPTING" && (
          <p className="mr-auto text-xs text-muted-foreground">{comparisonAvailabilityLabel(availability, isVi)}</p>
        )}
        <Button variant="outline" size="sm" onClick={onClose}>{t("Close")}</Button>
        {canDirectlyInvite && <Button size="sm" onClick={() => { onClose(); onInvite?.(mentor); }}><Send size={15} aria-hidden="true" />{isVi ? "Mời giảng viên hướng dẫn" : t("supervisor.invite")}</Button>}
      </footer>
    </DialogContent>
  </Dialog>;
}
