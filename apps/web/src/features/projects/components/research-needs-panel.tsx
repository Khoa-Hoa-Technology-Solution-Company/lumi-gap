import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MENTOR_SUPPORT_AREAS, RESEARCH_CHALLENGE_STAGES, STUDENT_RESEARCH_CHALLENGES, mergeResearchNeedSuggestions,
  type ResearchSupportNeed, type ResearchSupportNeedCategory, type ResearchSupportNeedPriority, type StudentResearchChallengeId,
} from "@trend/shared-types";
import { Check, Compass, Edit3, Loader2, Plus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import { formatNeedOrigin, formatSupportType, NEED_CATEGORY_LABELS, NEED_PRIORITY_LABELS } from "./mentor-recommendation-helpers";

interface ResearchNeedsPanelProps {
  projectId: string; canManage: boolean; isSeeking: boolean; discoveryMode: string;
  profileSummary?: ReactNode;
  onOpenSettings?: () => void; onOpenDossier?: () => void; onNeedsSaved?: () => void;
}

function sharedOrigin(needs: ResearchSupportNeed[], isVi: boolean) {
  if (!needs.length) return undefined;
  const first = formatNeedOrigin(needs[0]!.source, needs[0]!.status, isVi).label;
  return needs.every(need => formatNeedOrigin(need.source, need.status, isVi).label === first) ? first : undefined;
}

function NeedTermsInput({ terms, onChange }: { terms: string[]; onChange: (terms: string[]) => void }) {
  const [value, setValue] = useState(terms.join(", "));
  return <input maxLength={1000} value={value} onChange={event => {
    setValue(event.target.value);
    onChange(event.target.value.split(",").map(term => term.trim().slice(0, 100)).filter(Boolean).slice(0, 16));
  }} />;
}

export function ResearchNeedsPanel(props: ResearchNeedsPanelProps) {
  const actor = useAuthStore(state => state.user?.id);
  const { language } = useI18n();
  return <ResearchNeedsEditor key={`${actor}:${props.projectId}:${language}`} {...props} />;
}

function ResearchNeedsEditor({ projectId, canManage, isSeeking, discoveryMode, onNeedsSaved, profileSummary }: ResearchNeedsPanelProps) {
  const { t, language } = useI18n(), isVi = language === "vi", locale = isVi ? "vi" : "en";
  const userId = useAuthStore(state => state.user?.id), cache = useQueryClient();
  const [open, setOpen] = useState(false), [draftNeeds, setDraftNeeds] = useState<ResearchSupportNeed[]>([]);
  const [selectedChallenges, setSelectedChallenges] = useState<StudentResearchChallengeId[]>([]);
  const [extraContext, setExtraContext] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null), [adding, setAdding] = useState(false);
  const [customTitle, setCustomTitle] = useState(""), [customDescription, setCustomDescription] = useState("");
  const [customCategory, setCustomCategory] = useState<ResearchSupportNeedCategory>("RESEARCH_STAGE");
  const [note, setNote] = useState<string | null>(null), [discard, setDiscard] = useState(false);
  const [baseVersion, setBaseVersion] = useState<number | undefined>();
  const baseDraft = useRef("");
  const needsQuery = useQuery({
    queryKey: ["academic-support", userId, "research-needs", projectId, locale],
    queryFn: () => academicSupportApi.researchNeeds(projectId, locale),
    enabled: Boolean(userId && projectId && typeof academicSupportApi.researchNeeds === "function"), staleTime: 30_000,
  });
  const currentDraft = JSON.stringify({ needs: draftNeeds, challenges: selectedChallenges });
  const dirty = currentDraft !== baseDraft.current || Boolean(extraContext.trim() || customTitle.trim() || customDescription.trim());
  const visible = (needsQuery.data?.needs ?? []).filter(need => need.status !== "DISMISSED");
  const visibleDraft = draftNeeds.filter(need => need.status !== "DISMISSED");
  const ignored = draftNeeds.filter(need => need.status === "DISMISSED");
  const confirmed = visible.filter(need => need.status === "CONFIRMED").length;
  const draftConfirmed = visibleDraft.filter(need => need.status === "CONFIRMED").length;
  const origin = sharedOrigin(visible, isVi), draftOrigin = sharedOrigin(visibleDraft, isVi);
  useEffect(() => {
    if (open || !needsQuery.data) return;
    setDraftNeeds(needsQuery.data.needs);
    setSelectedChallenges(needsQuery.data.selectedChallenges);
  }, [open, needsQuery.data]);
  const openEditor = () => {
    const needs = needsQuery.data?.needs ?? [], challenges = needsQuery.data?.selectedChallenges ?? [];
    setDraftNeeds(needs); setSelectedChallenges(challenges); setBaseVersion(needsQuery.data?.projectVersion);
    baseDraft.current = JSON.stringify({ needs, challenges });
    setExtraContext(""); setCustomTitle(""); setCustomDescription(""); setAdding(false); setEditingId(null); setDiscard(false); setNote(null); setOpen(true);
  };
  const analyze = useMutation({
    mutationFn: (preferAi: boolean) => academicSupportApi.analyzeResearchNeeds(projectId, { challenges: selectedChallenges, ...(extraContext.trim() ? { extraContext: extraContext.trim() } : {}), preferAi, locale }),
    onSuccess: result => {
      setDraftNeeds(current => mergeResearchNeedSuggestions(current, result.needs));
      setNote(result.fallbackReason ?? (isVi ? "Đã bổ sung gợi ý. Các mục đã sửa, xác nhận hoặc bỏ qua được giữ nguyên; hãy rà soát trước khi lưu." : "Suggestions added. Your edits, confirmations and dismissals are preserved; review before saving."));
    },
  });
  const save = useMutation({
    mutationFn: () => academicSupportApi.saveResearchNeeds(projectId, { needs: draftNeeds, selectedChallenges, ...(baseVersion !== undefined ? { expectedVersion: baseVersion } : {}) }),
    onSuccess: async result => {
      cache.setQueryData(["academic-support", userId, "research-needs", projectId, locale], (old: typeof needsQuery.data) => old ? { ...old, needs: result.needs, selectedChallenges: result.selectedChallenges, projectVersion: result.version } : old);
      await Promise.all([cache.invalidateQueries({ queryKey: ["academic-support"] }), cache.invalidateQueries({ queryKey: ["project", projectId] })]);
      toast.success(isVi ? "Đã lưu nhu cầu và cập nhật đề xuất giảng viên." : "Needs saved and lecturer recommendations updated.");
      onNeedsSaved?.(); setOpen(false); setExtraContext("");
    },
  });
  const busy = analyze.isPending || save.isPending;
  const analysisErrorMessage = (analyze.error as { response?: { data?: { error?: { message?: string } } } } | null)?.response?.data?.error?.message;
  const close = () => { if (busy) return; if (canManage && dirty) setDiscard(true); else setOpen(false); };
  const update = (id: string, patch: Partial<ResearchSupportNeed>, contentEdit = false) => {
    setDraftNeeds(current => current.map(need => need.id === id ? { ...need, ...patch, ...(need.source === "LECTURER_CONFIRMED" && patch.status === "SUGGESTED" ? { source: "GROUP_DECLARED" as const } : {}), ...((contentEdit || patch.priority !== undefined) ? { analysisContextKey: undefined } : {}), ...(contentEdit ? { source: "GROUP_DECLARED", status: "SUGGESTED", sharedWithMentors: false, taxonomyNodeIds: [], keywordIds: [] } as const : {}), updatedAt: new Date().toISOString() } : need));
  };
  const addCustom = () => {
    if (customTitle.trim().length < 3 || customDescription.trim().length < 8 || draftNeeds.length >= 16) return;
    setDraftNeeds(current => [...current, {
      id: `custom-${crypto.randomUUID().slice(0, 12)}`, title: customTitle.trim(), description: customDescription.trim(), category: customCategory, priority: "IMPORTANT",
      taxonomyNodeIds: [], relatedTerms: [], rationale: isVi ? "Nhóm tự bổ sung nhiệm vụ cần hỗ trợ." : "Task added by the research team.", source: "GROUP_DECLARED", status: "SUGGESTED",
    }]);
    setAdding(false); setCustomTitle(""); setCustomDescription("");
  };
  const context = needsQuery.data?.contextSummary;
  const usedContext = context ? [context.hasTitle && (isVi ? "tên đề tài" : "topic"), context.hasDescription && (isVi ? "mô tả vấn đề" : "problem description"), context.hasClassification && (isVi ? "lĩnh vực" : "discipline"), context.hasKeywords && (isVi ? "từ khóa" : "keywords"), context.hasResearchPlan && (isVi ? "kế hoạch nghiên cứu" : "research plan"), context.hasMethodology && (isVi ? "phương pháp đã khai báo" : "declared methodology")].filter(Boolean).join(", ") : "";
  const invalid = draftNeeds.some(need => need.status !== "DISMISSED" && (need.title.trim().length < 2 || need.description.trim().length < 2));
  return <>
    {profileSummary ? <div className="space-y-3">
      {profileSummary}
      {canManage && <Button type="button" size="sm" variant="ghost" className="h-auto whitespace-normal px-0 text-left text-muted-foreground"
        disabled={needsQuery.isLoading} onClick={openEditor}>
        {visible.length ? (isVi ? "Gợi ý nhu cầu bổ sung" : "Additional needs suggestions") : (isVi ? "Thêm nhu cầu bổ sung" : "Add specific needs")}
      </Button>}
    </div> : <section className="mentor-needs-section" aria-label={isVi ? "Nhu cầu hướng dẫn của nhóm" : "Group Research Needs"} data-no-i18n>
      <div className="mentor-needs-header">
        <div className="mentor-needs-title-row"><Compass size={17} aria-hidden="true" /><h3 className="mentor-needs-title">{isVi ? "Nhu cầu hướng dẫn của nhóm" : "Group Research Needs"}</h3></div>
        <p className="text-xs text-muted-foreground" data-mode={discoveryMode}>{isSeeking ? (isVi ? "Đang mở tìm cố vấn" : "Open to lecturer proposals") : (isVi ? "Chỉ mời trực tiếp" : "Direct invitations only")}</p>
        <p className="mentor-needs-summary">{origin ?? (isVi ? `${confirmed} đã xác nhận · ${visible.length - confirmed} gợi ý chưa xác nhận` : `${confirmed} confirmed · ${visible.length - confirmed} unconfirmed suggestions`)}</p>
      </div>
      {needsQuery.isLoading ? <p role="status">{t("Loading…")}</p> : needsQuery.isError ? <div role="alert"><p>{isVi ? "Chưa tải được nhu cầu hướng dẫn." : "Research needs could not load."}</p><Button size="sm" variant="outline" onClick={() => void needsQuery.refetch()}>{t("Try again")}</Button></div> : visible.length ? <ul className="mentor-needs-list" aria-label={isVi ? "Danh sách nhu cầu nghiên cứu" : "Research needs list"}>
        {visible.map(need => <li key={need.id} className="mentor-need-row"><div className="space-y-1"><p className="mentor-need-title">{need.title}</p>{need.description !== need.title && <p className="mentor-needs-support">{need.description}</p>}<p className="mentor-need-meta">{NEED_PRIORITY_LABELS[need.priority][isVi ? "vi" : "en"]}{!origin && ` · ${formatNeedOrigin(need.source, need.status, isVi).label}`}</p></div></li>)}
      </ul> : <p className="text-sm text-muted-foreground">{isVi ? "Chọn việc nhóm đang vướng để xác định nhiệm vụ cần cố vấn góp ý." : "Choose where your team is stuck to identify a task for mentor feedback."}</p>}
      <div className="mentor-needs-footer"><Button size="sm" variant="outline" disabled={needsQuery.isLoading || needsQuery.isError} onClick={openEditor}><Edit3 size={14} aria-hidden="true" />{!canManage ? (isVi ? "Xem nhu cầu" : "View needs") : confirmed ? (isVi ? "Chỉnh sửa nhu cầu" : "Edit needs") : visible.length ? (isVi ? "Xác nhận nhu cầu" : "Confirm needs") : (isVi ? "Phân tích nhu cầu" : "Analyze needs")}</Button></div>
    </section>}
    <Dialog open={open} onOpenChange={next => { if (!next) close(); }}>
      <DialogContent className="research-needs-dialog" data-no-i18n>
        <DialogHeader className="research-needs-dialog-header text-left"><DialogTitle>{isVi ? "Phân tích & xác nhận nhu cầu hướng dẫn" : "Analyze and confirm research needs"}</DialogTitle><DialogDescription>{isVi ? "Chọn khó khăn, rà soát việc cần hỗ trợ, rồi lưu để cập nhật đề xuất cố vấn." : "Choose difficulties, review support tasks, then save to update mentor recommendations."}</DialogDescription></DialogHeader>
        <div className="research-needs-dialog-body" tabIndex={0} role="region" aria-label={isVi ? "Nội dung phân tích nhu cầu" : "Research needs analysis content"}>
          {canManage && <section className="research-needs-challenges" aria-labelledby="research-challenges-heading">
            <h3 id="research-challenges-heading">{isVi ? "1. Nhóm đang vướng ở đâu?" : "1. Where is your team stuck?"}</h3>
            <p className="text-sm text-muted-foreground">{usedContext ? (isVi ? `Đã dùng ${usedContext}. Chỉ bổ sung điều còn thiếu.` : `Already using ${usedContext}. Add only missing information.`) : (isVi ? "Chưa có đủ bối cảnh. Bạn có thể bắt đầu bằng khó khăn hiện tại, không cần biết tên phương pháp." : "Context is limited. Start with a current difficulty; you do not need to know a method name.")}</p>
            <fieldset disabled={busy} className="research-needs-difficulty-groups">
              <label className="research-needs-unsure"><input type="checkbox" checked={selectedChallenges.includes("UNSURE_SUPPORT")} onChange={e => setSelectedChallenges(current => e.target.checked ? [...current, "UNSURE_SUPPORT"] : current.filter(id => id !== "UNSURE_SUPPORT"))} /><span>{isVi ? "Nhóm chưa biết mình cần hỗ trợ gì" : "We are not sure what support we need"}</span></label>
              <div className="research-needs-stage-grid">{RESEARCH_CHALLENGE_STAGES.map(stage => <fieldset key={stage.id}><legend>{isVi ? stage.labelVi : stage.labelEn}</legend>{STUDENT_RESEARCH_CHALLENGES.filter(item => item.stage === stage.id && item.id !== "UNSURE_SUPPORT").map(item => <label key={item.id}><input type="checkbox" checked={selectedChallenges.includes(item.id)} onChange={event => setSelectedChallenges(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))} /><span>{isVi ? item.labelVi : item.labelEn}</span></label>)}</fieldset>)}</div>
            </fieldset>
            <label className="research-needs-field"><span>{isVi ? "Điều cần bổ sung (tùy chọn)" : "Anything missing? (optional)"}</span><textarea rows={2} maxLength={1000} value={extraContext} disabled={busy} placeholder={isVi ? "Ví dụ: nhóm chưa tiếp cận được dữ liệu để kiểm tra câu hỏi này." : "For example: our team does not yet have access to data for this question."} onChange={event => setExtraContext(event.target.value)} /></label>
            <div className="research-needs-analysis-actions"><Button size="sm" variant="outline" disabled={busy} onClick={() => analyze.mutate(false)}>{analyze.isPending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{isVi ? "Gợi ý từ dữ liệu dự án" : "Suggest from project data"}</Button>{needsQuery.data?.aiPolicyAllowed && <Button size="sm" variant="secondary" disabled={busy} onClick={() => analyze.mutate(true)}><Sparkles size={14} aria-hidden="true" />{isVi ? "Nhờ AI phân tích" : "Analyze with AI"}</Button>}</div>
            <p className="text-xs text-muted-foreground">{isVi ? "Phân tích chỉ bổ sung gợi ý. Các mục đã chỉnh, xác nhận hoặc bỏ qua được giữ lại." : "Analysis only adds suggestions. Edited, confirmed and dismissed items stay intact."}</p>
          </section>}
          {analyze.isPending && <p role="status" className="research-needs-notice">{isVi ? "Đang phân tích bối cảnh và nhiệm vụ cần hỗ trợ…" : "Analyzing context and support tasks…"}</p>}
          {note && <p role="status" className="research-needs-notice">{note}</p>}
          {analyze.isError && <div role="alert" className="text-sm text-destructive"><p>{isVi ? "Chưa phân tích được. Bản nháp vẫn được giữ; bạn có thể sửa trực tiếp hoặc thử lại." : "Analysis failed. Your draft is preserved; edit it directly or try again."}</p>{analysisErrorMessage && <p>{t(analysisErrorMessage)}</p>}</div>}
          {needsQuery.data?.missingContextHints.length ? <div className="research-needs-missing"><h4>{isVi ? "Thông tin còn thiếu" : "Missing context"}</h4><ul>{needsQuery.data.missingContextHints.map(hint => <li key={hint}>{hint}</li>)}</ul></div> : null}
          <section className="research-needs-review" aria-labelledby="research-needs-review-heading">
            <div className="research-needs-review-heading"><h3 id="research-needs-review-heading">{isVi ? "2. Rà soát nhiệm vụ cần cố vấn hỗ trợ" : "2. Review tasks needing mentor support"}</h3>{canManage && <Button size="sm" variant="ghost" disabled={busy || draftNeeds.length >= 16} onClick={() => setAdding(current => !current)}><Plus size={14} aria-hidden="true" />{isVi ? "Thêm nhu cầu khác" : "Add a task"}</Button>}</div>
            <p role="status" className="research-needs-progress">{isVi ? `${draftConfirmed} đã xác nhận · ${visibleDraft.length - draftConfirmed} chờ rà soát · ${ignored.length} bỏ qua` : `${draftConfirmed} confirmed · ${visibleDraft.length - draftConfirmed} to review · ${ignored.length} dismissed`}</p>
            {draftOrigin && <p className="text-xs text-muted-foreground">{draftOrigin}</p>}
            {adding && <fieldset disabled={busy} className="research-needs-custom"><legend>{isVi ? "Nhiệm vụ bổ sung" : "Additional task"}</legend><label className="research-needs-field"><span>{isVi ? "Tên nhu cầu" : "Need title"}</span><input maxLength={160} value={customTitle} onChange={event => setCustomTitle(event.target.value)} /></label><label className="research-needs-field"><span>{isVi ? "Cần góp ý việc gì và đầu ra mong đợi?" : "What feedback and deliverable do you need?"}</span><textarea rows={2} maxLength={600} value={customDescription} onChange={event => setCustomDescription(event.target.value)} /></label><label className="research-needs-field"><span>{isVi ? "Loại hỗ trợ" : "Support category"}</span><select value={customCategory} onChange={event => setCustomCategory(event.target.value as ResearchSupportNeedCategory)}>{(Object.keys(NEED_CATEGORY_LABELS) as ResearchSupportNeedCategory[]).map(category => <option key={category} value={category}>{NEED_CATEGORY_LABELS[category][isVi ? "vi" : "en"]}</option>)}</select></label><Button size="sm" variant="outline" disabled={customTitle.trim().length < 3 || customDescription.trim().length < 8} onClick={addCustom}>{isVi ? "Thêm để rà soát" : "Add for review"}</Button></fieldset>}
            {draftNeeds.length >= 16 && <p className="text-xs text-muted-foreground">{isVi ? "Đã đạt giới hạn 16 mục, gồm cả mục bỏ qua. Các quyết định cũ được giữ nguyên." : "The 16-item limit includes dismissed items. Existing decisions are retained."}</p>}
            {!visibleDraft.length && <p className="text-sm text-muted-foreground">{isVi ? "Chưa có nhiệm vụ để rà soát. Chọn khó khăn và tạo gợi ý, hoặc thêm nhiệm vụ riêng." : "No tasks to review. Choose difficulties and generate suggestions, or add your own task."}</p>}
            <ol className="research-needs-review-list">{visibleDraft.map(need => <li key={need.id} data-research-need={need.id}>
              <div className="research-needs-task-heading"><h4>{need.title}</h4><label><span className="sr-only">{isVi ? `Ưu tiên: ${need.title}` : `Priority: ${need.title}`}</span><select disabled={!canManage || busy} value={need.priority} onChange={event => update(need.id, { priority: event.target.value as ResearchSupportNeedPriority })}>{(Object.keys(NEED_PRIORITY_LABELS) as ResearchSupportNeedPriority[]).map(priority => <option key={priority} value={priority}>{NEED_PRIORITY_LABELS[priority][isVi ? "vi" : "en"]}</option>)}</select></label></div>
              {!draftOrigin && <p className="research-needs-task-origin">{formatNeedOrigin(need.source, need.status, isVi).label}</p>}
              {need.status === "CONFIRMED" && <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={need.sharedWithMentors === true} disabled={!canManage || busy}
                  onChange={event => update(need.id, { sharedWithMentors: event.target.checked })} />
                {isVi ? "Chia sẻ nhu cầu này với giảng viên" : "Share this need with lecturers"}
              </label>}
              {editingId === need.id ? <fieldset disabled={busy} className="research-needs-edit-fields">
                <label className="research-needs-field"><span>{isVi ? "Tên nhu cầu" : "Need title"}</span><input maxLength={160} value={need.title} onChange={event => update(need.id, { title: event.target.value }, true)} /></label>
                <label className="research-needs-field"><span>{isVi ? "Hỗ trợ cần thiết và đầu ra" : "Required support and deliverable"}</span><textarea rows={3} maxLength={600} value={need.description} onChange={event => update(need.id, { description: event.target.value }, true)} /></label>
                <div className="research-needs-edit-grid"><label className="research-needs-field"><span>{isVi ? "Loại hỗ trợ" : "Support category"}</span><select value={need.category} onChange={event => update(need.id, { category: event.target.value as ResearchSupportNeedCategory, supportType: undefined }, true)}>{(Object.keys(NEED_CATEGORY_LABELS) as ResearchSupportNeedCategory[]).map(category => <option key={category} value={category}>{NEED_CATEGORY_LABELS[category][isVi ? "vi" : "en"]}</option>)}</select></label><label className="research-needs-field"><span>{isVi ? "Phạm vi đối chiếu cố vấn" : "Mentor support area"}</span><select value={need.supportType ?? ""} onChange={event => update(need.id, { supportType: event.target.value as ResearchSupportNeed["supportType"] || undefined }, true)}><option value="">{isVi ? "Chưa xác định" : "Not specified"}</option>{MENTOR_SUPPORT_AREAS.map(area => <option key={area.id} value={area.id}>{formatSupportType(area.id, isVi)}</option>)}</select></label></div>
                <label className="research-needs-field"><span>{isVi ? "Chuyên môn/phương pháp cần tìm (cách nhau bằng dấu phẩy)" : "Expertise/methods to look for (comma-separated)"}</span><NeedTermsInput terms={need.relatedTerms} onChange={terms => update(need.id, { relatedTerms: terms }, true)} /></label>
                <p className="text-xs text-muted-foreground">{isVi ? "Đã chỉnh nội dung thì cần xác nhận lại trước khi coi là yêu cầu của nhóm." : "Content edits require confirmation again before becoming a team requirement."}</p>
              </fieldset> : <><p className="research-needs-task-support">{need.description}</p>{need.relatedTerms.length > 0 && <p className="research-needs-task-terms"><strong>{isVi ? "Chuyên môn cần tìm: " : "Expertise to seek: "}</strong>{need.relatedTerms.join(" · ")}</p>}<p className="research-needs-task-reason">{need.rationale}</p>{need.uncertainty && <p className="research-needs-task-uncertainty"><strong>{isVi ? "Cần làm rõ: " : "Clarify: "}</strong>{need.uncertainty}</p>}</>}
              {canManage && <div className="research-needs-task-actions"><Button size="sm" variant={need.status === "CONFIRMED" ? "outline" : "secondary"} disabled={busy || need.title.trim().length < 2 || need.description.trim().length < 2} onClick={() => { update(need.id, { status: need.status === "CONFIRMED" ? "SUGGESTED" : "CONFIRMED" }); setEditingId(null); }}><Check size={14} aria-hidden="true" />{need.status === "CONFIRMED" ? (isVi ? "Hủy xác nhận" : "Unconfirm") : (isVi ? "Xác nhận" : "Confirm")}</Button><Button size="sm" variant="ghost" disabled={busy} aria-label={isVi ? `Chỉnh sửa nhu cầu: ${need.title}` : `Edit need: ${need.title}`} onClick={() => setEditingId(editingId === need.id ? null : need.id)}><Edit3 size={14} aria-hidden="true" />{editingId === need.id ? (isVi ? "Xong chỉnh sửa" : "Done editing") : (isVi ? "Sửa" : "Edit")}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => update(need.id, { status: "DISMISSED" })}><X size={14} aria-hidden="true" />{isVi ? "Bỏ qua" : "Ignore"}</Button></div>}
            </li>)}</ol>
            {ignored.length > 0 && <div className="research-needs-ignored"><h4>{isVi ? "Đã bỏ qua" : "Dismissed"}</h4><ul>{ignored.map(need => <li key={need.id}><span>{need.title}</span>{canManage && <Button size="sm" variant="ghost" disabled={busy} onClick={() => update(need.id, { status: "SUGGESTED" })}>{isVi ? "Khôi phục" : "Restore"}</Button>}</li>)}</ul></div>}
          </section>
        </div>
        <footer className="research-needs-dialog-footer">
          {save.isError && <p role="alert">{isVi ? "Chưa lưu được. Bản nháp vẫn giữ nguyên. Nếu dữ liệu dự án đã thay đổi, hãy đối chiếu bản lưu mới trước khi thử lại." : "Save failed; your draft is intact. If project settings changed, review the latest saved version before retrying."}</p>}
          {discard ? <div className="research-needs-discard" role="alert"><p>{isVi ? "Bạn có thay đổi chưa lưu. Bỏ bản nháp này?" : "Discard these unsaved changes?"}</p><Button size="sm" variant="outline" onClick={() => setDiscard(false)}>{isVi ? "Tiếp tục chỉnh sửa" : "Keep editing"}</Button><Button size="sm" variant="outline" onClick={() => setOpen(false)}>{isVi ? "Bỏ thay đổi" : "Discard changes"}</Button></div> : <><p>{isVi ? `3. Lưu ${draftConfirmed} nhu cầu đã xác nhận và ${visibleDraft.length - draftConfirmed} gợi ý chưa xác nhận. Chỉ bản đã lưu mới cập nhật đối chiếu; kế hoạch và lời mời giữ nguyên.` : `3. Save ${draftConfirmed} confirmed needs and ${visibleDraft.length - draftConfirmed} unconfirmed suggestions. Only saved changes update matching; the plan and invitations stay unchanged.`}</p><div><Button size="sm" variant="outline" disabled={busy} onClick={close}>{t("Close")}</Button>{canManage && <Button size="sm" disabled={busy || invalid || Boolean(customTitle.trim() || customDescription.trim())} onClick={() => save.mutate()}>{save.isPending && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{isVi ? "Lưu nhu cầu & cập nhật đề xuất" : "Save needs & update recommendations"}</Button>}</div></>}
        </footer>
      </DialogContent>
    </Dialog>
  </>;
}
