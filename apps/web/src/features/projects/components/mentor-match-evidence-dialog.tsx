import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { AvailableMentor, MentorEvidenceItem, ValidatedMentorAiExplanation } from "@trend/shared-types";
import { ArrowUpRight, BadgeCheck, Check, Copy, ExternalLink, Loader2, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { buildMentorAssessment } from "./mentor-assessment-model";
import { comparisonAvailability, comparisonAvailabilityLabel, comparisonCanInvite, comparisonCondition, comparisonSafeHref } from "./mentor-comparison-model";
import { comparisonTermKey, uniqueComparisonTerms } from "./mentor-comparison-relevance";
import { deduplicateStrings, extractOrcidId, formatConciseEvidenceSource, formatIdentityProvider, formatPublicationAttribution, formatPublicationProvider, formatPublicationScope, formatSupportType, getAvatarThemeClass, getLecturerInitials, isDemoLecturer, NEED_PRIORITY_LABELS, resolveNeedEvidence } from "./mentor-recommendation-helpers";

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
  const [copiedBrief, setCopiedBrief] = useState(false);
  const evidence = useQuery({
    queryKey: ["academic-support", userId, "mentor-evidence", projectId, mentor._id, locale],
    queryFn: () => academicSupportApi.mentorEvidence(projectId, mentor._id, locale),
  });
  const detailStatus = (evidence.error as { response?: { status?: number } } | null)?.response?.status;
  const detailUnavailable = evidence.isError && [401, 403, 404].includes(detailStatus ?? 0);
  const assessment = useMemo(() => buildMentorAssessment(mentor, evidence.data, isVi), [mentor, evidence.data, isVi]);
  const { rec, opportunities, unresolved } = assessment;
  const bindingKey = JSON.stringify([userId, projectId, mentor._id, locale, rec, evidence.data?.evidenceItems]);
  const currentBinding = useRef(bindingKey);
  currentBinding.current = bindingKey;
  useEffect(() => { setAiState(null); setCopiedBrief(false); }, [bindingKey]);
  const explainMutation = useMutation({
    mutationFn: async () => {
      const targetKey = bindingKey;
      const result = await academicSupportApi.explainMentor(projectId, mentor._id, locale);
      return { targetKey, result };
    },
    onSuccess: ({ targetKey, result }) => {
      if (targetKey === currentBinding.current) setAiState({ bindingKey: targetKey, data: result });
    },
  });
  const aiPlan = aiState?.bindingKey === bindingKey ? aiState.data : null;
  const effectiveMentor = { ...mentor, recommendation: rec };
  const availability = comparisonAvailability(effectiveMentor);
  const canDirectlyInvite = Boolean(!detailUnavailable && onInvite && comparisonCanInvite(effectiveMentor, canInvite));
  const publications = evidence.data?.publications ?? [];
  const needTitles = new Map(assessment.rows.map(row => [row.need.needId, row.need.needTitle]));
  const sources = assessment.evidence.filter(ev => assessment.rows.some(row => row.linked.some(link => link.id === ev.id)));
  const definitions = deduplicateStrings(assessment.rows.flatMap(row => row.definitions));
  const displayById = new Map(assessment.rows.flatMap(row => resolveNeedEvidence(row.need, assessment.evidence, publications, isVi)).map(ev => [ev.id, ev]));
  // Group declarations by source, keeping individual evidence IDs for every citation.
  // Publications and linked declarations remain separate to preserve provenance.
  const sourceGroups = new Map<string, { evidence: MentorEvidenceItem; items: MentorEvidenceItem[]; labels: string[]; details: string[] }>();
  for (const ev of sources) {
    const canGroup = ["PROFILE_DECLARATION", "APPLICATION_DECLARATION", "MENTORING_PREFERENCE", "LECTURER_CONFIRMED_SCOPE"].includes(ev.source) && !ev.href;
    const key = canGroup ? `${ev.source}:${ev.scope ?? ""}:${ev.attribution ?? ""}` : ev.id;
    const display = displayById.get(ev.id);
    const group = sourceGroups.get(key) ?? { evidence: ev, items: [], labels: [], details: [] };
    group.items.push(ev);
    group.labels = uniqueComparisonTerms([...group.labels, ...(ev.source.startsWith("PUBLICATION_") ? [ev.label] : (display?.label ?? ev.label).split(/[,;·|\n]/))]);
    if (display?.detail) group.details = deduplicateStrings([...group.details, display.detail]);
    sourceGroups.set(key, group);
  }
  const groupedSources = [...sourceGroups.values()];
  const sourceNumber = new Map(groupedSources.flatMap((group, index) => group.items.map(ev => [ev.id, index + 1] as const)));
  const declaredScope = deduplicateStrings([...(evidence.data?.mentoringNeeds ?? []), ...(mentor.supportTypes ?? [])].map(type => formatSupportType(type, isVi)));
  const questions = deduplicateStrings(assessment.rows.slice(0, 3).map(row => row.question));
  if (!questions.length) questions.push(isVi ? "Với tóm tắt đề tài của nhóm, thầy/cô có thể góp ý sản phẩm nào và cần nhóm chuẩn bị gì trước?" : "Given our project brief, which deliverable could you advise on and what should we prepare first?");
  const copyBrief = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopiedBrief(true); toast.success(isVi ? "Đã sao chép phạm vi đề xuất." : "Suggested scope copied."); }
    catch { toast.error(isVi ? "Không thể sao chép tự động, hãy chọn và sao chép thủ công." : "Could not copy automatically; select and copy the text."); }
  };
  const sourceRefs = (items: MentorEvidenceItem[]) => <span className="mentor-assessment-refs">{[...new Set(items.map(ev => sourceNumber.get(ev.id)))].filter((number): number is number => number !== undefined).map(number => <a key={number} href={`#assessment-source-${number}`} aria-label={`${isVi ? "Xem căn cứ" : "View evidence"} ${number}`}>[{number}]</a>)}</span>;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="mentor-assessment-dialog max-h-[90dvh] p-0" data-no-i18n>
      <DialogHeader className="mentor-assessment-header text-left">
        <div className="mentor-assessment-identity">
          <div className={`mentor-avatar ${getAvatarThemeClass(mentor._id)}`} aria-hidden="true">{mentor.avatarUrl ? <img src={mentor.avatarUrl} alt="" referrerPolicy="no-referrer" /> : getLecturerInitials(mentor.fullName)}</div>
          <div className="min-w-0 flex-1 space-y-1">
            <DialogTitle className="text-lg font-bold leading-snug">{mentor.fullName}</DialogTitle>
            <DialogDescription className="text-sm">{[mentor.positionTitle, mentor.institutionName].filter(Boolean).join(" · ") || (isVi ? "Đánh giá và chuẩn bị liên hệ" : "Assess and prepare to contact")}</DialogDescription>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {mentor.verifiedLecturer && !isDemoLecturer(mentor) && <span className="inline-flex items-center gap-1"><BadgeCheck size={14} aria-hidden="true" />{t("Verified Lecturer")}</span>}
              <span className={`mentor-assessment-availability ${availability === "ACCEPTING" ? "is-open" : ""}`}>{comparisonAvailabilityLabel(availability, isVi)}</span>
              <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(mentor._id)}`} className="inline-flex items-center gap-1 text-primary underline underline-offset-4">{isVi ? "Xem hồ sơ học thuật" : "View academic profile"}<ArrowUpRight size={13} aria-hidden="true" /></Link>
            </div>
          </div>
        </div>
      </DialogHeader>
      <div className="mentor-assessment-body" tabIndex={0} role="region" aria-label={isVi ? "Đánh giá và chuẩn bị liên hệ cố vấn" : "Mentor assessment and contact preparation"}>
        {evidence.isLoading ? <div role="status" aria-label={t("Loading…")} className="space-y-4"><Skeleton className="h-20 w-full" /><Skeleton className="h-40 w-full" /></div> : <>
          {evidence.isError && <div role="alert" className="mentor-assessment-load-error"><p>{isVi ? "Chưa tải được căn cứ chi tiết. Hãy tải lại hoặc xem hồ sơ công khai trước khi chốt phạm vi." : "Detailed evidence could not load. Reload or inspect the public profile before agreeing scope."}</p><Button size="sm" variant="outline" onClick={() => void evidence.refetch()}>{t("Try again")}</Button></div>}
          {!detailUnavailable && <><section className="mentor-assessment-intro" aria-labelledby="assessment-summary-heading">
            <h3 id="assessment-summary-heading">{isVi ? "Có nên liên hệ giảng viên này?" : "Why consider contacting this lecturer?"}</h3>
            <p>{assessment.headline}</p>
            <p className="text-muted-foreground text-sm">{isVi ? "Chuyên môn tự khai và công trình liên quan là cơ sở để đặt câu hỏi, chưa phải cam kết hướng dẫn." : "Declared expertise and related publications provide a basis for questions, not a mentoring commitment."}</p>
          </section>
          <section className="mentor-decision-section" aria-labelledby="assessment-opportunities-heading">
            <h3 id="assessment-opportunities-heading" className="mentor-decision-section-title">{isVi ? "Nhóm có thể nhờ góp ý việc gì?" : "Which research tasks could you ask about?"}</h3>
            {opportunities.length ? <ul className="mentor-decision-needs-list">{opportunities.map(row => <li key={row.need.needId} data-assessment-need={row.need.needId} className="mentor-decision-need-row">
              <div className="mentor-assessment-need-heading"><h4>{row.need.needTitle}</h4><span>{NEED_PRIORITY_LABELS[row.need.priority][isVi ? "vi" : "en"]}</span></div>
              <p className="mentor-assessment-basis" data-relationship={row.need.relationship}>{row.basis.join(" · ")}{sourceRefs(row.linked)}</p>
              <ul className="mentor-assessment-tasks">{row.tasks.map(task => <li key={`${task.stage}:${task.text}`}><strong>{task.stage}: </strong>{task.text}</li>)}</ul>
              {row.terms.length > 0 && <p className="text-sm"><span className="text-muted-foreground">{isVi ? "Thuật ngữ liên quan: " : "Related terms: "}</span>{row.terms.map((term, i) => <span key={comparisonTermKey(term)}>{i > 0 && "; "}{row.need.priority === "ESSENTIAL" ? <mark className="mentor-assessment-relevant-term" data-essential-relevance>{term}</mark> : term}</span>)}</p>}
            </li>)}</ul> : <p className="text-sm text-muted-foreground">{isVi ? "Chưa có liên kết căn cứ đủ rõ cho từng nhu cầu. Hãy hỏi về phạm vi trước khi đề nghị một nhiệm vụ cụ thể." : "Direct evidence links are not clear enough for individual needs. Ask about scope before proposing a specific task."}</p>}
            {definitions.length > 0 && <div className="mentor-assessment-definitions" aria-label={isVi ? "Hiểu thuật ngữ để chuẩn bị trao đổi" : "Terminology for the discussion"}><h4>{isVi ? "Hiểu nhanh để trao đổi" : "Terms in plain language"}</h4><ul>{definitions.map(definition => <li key={definition}>{definition}</li>)}</ul></div>}
          </section>
          <section className="mentor-decision-section" aria-labelledby="assessment-unresolved-heading">
            <h3 id="assessment-unresolved-heading" className="mentor-decision-section-title">{isVi ? "Điều cần làm rõ trước khi mời" : "What remains uncertain before inviting"}</h3>
            {unresolved.length > 0 && <ul className="mentor-assessment-open-needs">{unresolved.map(row => <li key={row.need.needId}><strong>{row.need.needTitle}</strong><span>{NEED_PRIORITY_LABELS[row.need.priority][isVi ? "vi" : "en"]} · {isVi ? "Chưa có căn cứ trực tiếp đủ rõ; cần hỏi giảng viên, không thể kết luận nằm ngoài chuyên môn." : "Direct evidence is unclear; ask the lecturer rather than assuming it is outside their expertise."}</span></li>)}</ul>}
            {unresolved.length === 0 && <p className="text-sm text-muted-foreground">{isVi ? "Các nhu cầu có căn cứ liên quan; phạm vi nào chưa được giảng viên xác nhận vẫn cần trao đổi riêng." : "Needs have related evidence; any scope not confirmed by the lecturer still needs discussion."}</p>}
            {assessment.clarify.length > 0 && <div><h4 className="mentor-prep-heading">{isVi ? "Nhóm cần tự làm rõ" : "What your team needs to clarify"}</h4><ul className="mentor-assessment-text-list">{assessment.clarify.map(item => <li key={item}>{item}</li>)}</ul></div>}
            {assessment.uncertainties.length > 0 && <ul className="mentor-assessment-text-list">{assessment.uncertainties.map(item => <li key={item}>{item}</li>)}</ul>}
          </section>
          <section className="mentor-decision-section" aria-labelledby="assessment-evidence-heading">
            <h3 id="assessment-evidence-heading" className="mentor-decision-section-title">{isVi ? "Căn cứ học thuật và điều kiện hướng dẫn" : "Academic evidence and mentoring conditions"}</h3>
            <ol className="mentor-assessment-sources">{groupedSources.map(group => {
              const ev = group.evidence;
              const publication = publications.find(pub => pub.title === ev.label && pub.relatedNeedIds?.some(id => ev.relatedNeedIds.includes(id)));
              const href = comparisonSafeHref(ev.href ?? publication?.href);
              return <li key={ev.id} id={`assessment-source-${sourceNumber.get(ev.id)}`} title={group.items.map(item => `${item.label}: ${item.detail}`).join("\n")}>
                <p className="mentor-assessment-source-kind">{formatConciseEvidenceSource(ev.source, isVi)}{ev.source === "PUBLICATION_TOPIC" && ev.scope && ` · ${formatPublicationScope(ev.scope, isVi)}`}</p>
                <p>{href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{group.labels.join(", ")}<ExternalLink className="inline ml-1 h-3 w-3" aria-hidden="true" /></a> : (group.labels.join(", "))}</p>
                {!ev.source.startsWith("PUBLICATION_") && group.details.filter(detail => comparisonTermKey(detail) !== comparisonTermKey(group.labels.join(", "))).length > 0 && <p className="text-sm text-muted-foreground">{group.details.join(" · ")}</p>}
                {ev.source.startsWith("PUBLICATION_") && <p className="text-xs text-muted-foreground">{[publication ? formatPublicationProvider(publication.source, isVi) : undefined, ev.year ?? publication?.year, ev.venue ?? publication?.venue, (ev.authors ?? publication?.authors)?.slice(0, 4).join(", "), formatPublicationAttribution(ev.attribution ?? publication?.attribution, isVi)].filter(Boolean).join(" · ")}</p>}
                {ev.excerpt && ["ABSTRACT", "FULLTEXT_EXCERPT"].includes(ev.scope ?? "") && <p className="mentor-assessment-excerpt">{ev.excerpt}</p>}
              </li>;
            })}</ol>
            {publications.filter(pub => !sources.some(ev => ev.source.startsWith("PUBLICATION_") && ev.label === pub.title)).map(pub => <div key={`${pub.paperId}:${pub.title}`} className="mentor-assessment-extra-publication"><p>{comparisonSafeHref(pub.href) ? <a href={comparisonSafeHref(pub.href)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{pub.title}</a> : pub.title}</p><p className="text-xs text-muted-foreground">{[pub.year, formatPublicationProvider(pub.source, isVi), formatPublicationScope(pub.evidenceScope, isVi), formatPublicationAttribution(pub.attribution, isVi)].filter(Boolean).join(" · ")}</p></div>)}
            {!publications.length && !sources.some(ev => ev.source.startsWith("PUBLICATION_")) && <p className="text-sm text-muted-foreground">{isVi ? "Chưa có công trình liên kết trong dữ liệu hiện có. Thiếu dữ liệu công bố không phản ánh năng lực chuyên môn hoặc chất lượng hướng dẫn." : "No linked publications in available records. Missing publication data does not indicate insufficient expertise or mentoring quality."}</p>}
            <dl className="mentor-decision-kv-list">
              {declaredScope.length > 0 && <div><dt>{isVi ? "Phạm vi tự khai" : "Declared scope"}</dt><dd>{declaredScope.join(" · ")}</dd></div>}
              <div><dt>{isVi ? "Lịch làm việc" : "Working arrangements"}</dt><dd>{[
                `${isVi ? "Tần suất" : "Cadence"}: ${comparisonCondition(mentor.expectedFrequency, isVi) ?? (isVi ? "chưa chia sẻ" : "not shared")}`,
                `${isVi ? "Thời gian đồng hành" : "Duration"}: ${comparisonCondition(mentor.expectedDuration, isVi) ?? (isVi ? "chưa chia sẻ" : "not shared")}`,
                `${isVi ? "Hình thức" : "Mode"}: ${comparisonCondition(mentor.communicationMode, isVi) ?? (isVi ? "chưa chia sẻ" : "not shared")}`,
              ].join(" · ")}</dd></div>
            </dl>
            {Boolean(evidence.data?.identities.length) && <p className="text-xs text-muted-foreground">{evidence.data!.identities.map((id, index) => <span key={id.href}>{index > 0 && " · "}{comparisonSafeHref(id.href) ? <a href={comparisonSafeHref(id.href)} target="_blank" rel="noopener noreferrer" className="underline">{formatIdentityProvider(id.provider)}{id.provider === "ORCID" && `: ${extractOrcidId(id.href) ?? ""}`}</a> : formatIdentityProvider(id.provider)}</span>)}</p>}
          </section>
          <section className="mentor-decision-section" aria-labelledby="assessment-contact-heading">
            <h3 id="assessment-contact-heading" className="mentor-decision-section-title">{isVi ? "Câu hỏi gợi ý trao đổi trước khi mời" : "Questions to confirm before inviting"}</h3>
            <ol className="mentor-assessment-text-list">{questions.map(question => <li key={question}>{question}</li>)}</ol>
            <p className="text-xs text-muted-foreground">{isVi ? "Trong lời mời hiện có, giảng viên có thể xác nhận “Có thể hỗ trợ”, “Cần trao đổi thêm” hoặc “Ngoài phạm vi” cho các nội dung hỗ trợ được chia sẻ. Hai bên có thể trao đổi riêng để làm rõ trước khi chấp nhận." : "In the existing invitation, lecturers can mark shared support areas as “Can support”, “Needs discussion” or “Outside scope”. Both parties can clarify privately before acceptance."}</p>
          </section>
          <section className="mentor-decision-section mentor-assessment-ai" aria-labelledby="assessment-ai-heading">
            <div className="flex flex-wrap items-center justify-between gap-3"><h3 id="assessment-ai-heading" className="mentor-decision-section-title">{isVi ? "AI hỗ trợ chuẩn bị liên hệ" : "AI assistance for contacting this lecturer"}</h3>
              {evidence.data?.canGenerateAiExplanation !== false && !evidence.isError && <Button size="sm" variant="secondary" disabled={explainMutation.isPending} onClick={() => explainMutation.mutate()}>{explainMutation.isPending ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}{explainMutation.isPending ? (isVi ? "Đang chuẩn bị…" : "Preparing…") : aiPlan ? (isVi ? "Cập nhật kế hoạch trao đổi với AI" : "Refresh AI discussion plan") : (isVi ? "Chuẩn bị trao đổi với AI" : "Plan discussion with AI")}</Button>}
            </div>
            <p className="text-xs text-muted-foreground">{evidence.data?.canGenerateAiExplanation === false ? evidence.data.aiExplanationDisabledReason : (isVi ? "Chỉ tạo khi bạn yêu cầu. AI giải thích căn cứ và đề xuất việc cần hỏi; không quyết định thay nhóm hoặc cam kết thay giảng viên." : "Generated only on request. AI explains evidence and suggests questions; it does not choose for your team or commit the lecturer.")}</p>
            {explainMutation.isError && <p role="alert" className="text-sm text-destructive">{isVi ? "Không thể tạo kế hoạch chuẩn bị bằng AI lúc này. Các gợi ý và căn cứ ở trên vẫn dùng được." : "AI preparation is unavailable. The guidance and evidence above remain usable."}</p>}
            {aiPlan && <div className="mentor-assessment-ai-output">
              <p className="text-xs text-muted-foreground">{aiPlan.source === "AI_VALIDATED" ? (isVi ? "Gợi ý AI, đã kiểm tra liên kết căn cứ; nhóm vẫn cần xác nhận nội dung." : "AI suggestions with checked evidence links; verify the content with the lecturer.") : (isVi ? "Kế hoạch chuẩn bị từ dữ liệu hệ thống" : "Preparation plan from system records")}</p>
              {aiPlan.fallbackReason && <p role="status" className="text-xs text-muted-foreground">{aiPlan.fallbackReason}</p>}
              <div><h4>{isVi ? "1. Vì sao có thể liên hệ" : "1. Why consider contacting"}</h4><p>{aiPlan.collaborationApproach?.text ?? aiPlan.summary}</p></div>
              <div><h4>{isVi ? "2. Việc cụ thể có thể đề nghị" : "2. Specific tasks to request"}</h4><ul>{(aiPlan.proposedSupportRequests ?? aiPlan.needNotes.map(note => ({ needId: note.needId, requestedSupport: note.note, evidenceIds: note.evidenceIds, requiresConfirmation: true }))).map((item, index) => <li key={`${item.needId}:${index}`}><p>{item.requestedSupport}</p><small>{needTitles.get(item.needId)} · {isVi ? "Đề xuất, cần xác nhận" : "Proposal, confirm scope"}{sourceRefs(assessment.evidence.filter(ev => item.evidenceIds.includes(ev.id) && sourceNumber.has(ev.id)))}</small></li>)}</ul></div>
              <div><h4>{isVi ? "3. Yêu cầu chưa có căn cứ rõ" : "3. Requirements without clear evidence"}</h4><p>{unresolved.length ? unresolved.map(row => row.need.needTitle).join("; ") : (isVi ? "Xem các giới hạn và phạm vi chưa xác nhận ở trên; không suy rộng từ công trình sang cam kết hỗ trợ." : "Review the uncertainties and unconfirmed scope above; publications do not establish mentoring commitments.")}</p></div>
              <div><h4>{isVi ? "4. Nhóm cần làm rõ và chuẩn bị" : "4. Clarify and prepare as a team"}</h4><ul>{assessment.clarify.map(item => <li key={item}>{item}</li>)}{aiPlan.preparationItems?.map((item, index) => <li key={index}><strong>{item.artifact}</strong><p>{item.purpose}</p></li>)}</ul></div>
              <div><h4>{isVi ? "5. Hỏi giảng viên trước khi mời" : "5. Ask before inviting"}</h4><ol>{aiPlan.criticalQuestions?.length ? aiPlan.criticalQuestions.map((q, index) => <li key={index}>{q.question}<small>{q.reason}</small></li>) : aiPlan.discussionQuestions.map(q => <li key={q}>{q}</li>)}</ol></div>
              {aiPlan.invitationBrief && <div><h4>{isVi ? "6. Phạm vi hướng dẫn đề xuất" : "6. Suggested mentoring scope"}</h4><p>{aiPlan.invitationBrief.text}</p><div className="flex flex-wrap gap-2 mt-3"><Button size="sm" variant="outline" onClick={() => void copyBrief(aiPlan.invitationBrief!.text)}>{copiedBrief ? <Check size={14} /> : <Copy size={14} />}{isVi ? "Sao chép" : "Copy"}</Button>{canDirectlyInvite && <Button size="sm" onClick={() => { onClose(); onInvite?.(mentor, aiPlan.invitationBrief!.text); }}><Send size={14} />{isVi ? "Dùng làm nháp lời mời" : "Use in invitation draft"}</Button>}</div><small>{isVi ? "Có thể chỉnh sửa trong lời mời; chỉ gửi sau khi bạn kiểm tra và đồng ý chia sẻ." : "Editable in the invitation; sent only after your review and sharing consent."}</small></div>}
            </div>}
          </section></>}
        </>}
      </div>
      <footer className="mentor-assessment-footer"><Button variant="outline" size="sm" onClick={onClose}>{t("Close")}</Button>{canDirectlyInvite && <Button size="sm" onClick={() => { onClose(); onInvite?.(mentor); }}><Send size={15} aria-hidden="true" />{isVi ? "Mời giảng viên hướng dẫn" : t("supervisor.invite")}</Button>}</footer>
    </DialogContent>
  </Dialog>;
}
