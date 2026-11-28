import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  STUDENT_RESEARCH_CHALLENGES,
  type ResearchSupportNeed,
  type ResearchSupportNeedCategory,
  type ResearchSupportNeedPriority,
  type StudentResearchChallengeId,
} from "@trend/shared-types";
import {
  Check,
  Compass,
  Edit3,
  Globe,
  Info,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import {
  formatNeedOrigin,
  NEED_CATEGORY_LABELS,
  NEED_PRIORITY_LABELS,
} from "./mentor-recommendation-helpers";

interface ResearchNeedsPanelProps {
  projectId: string;
  canManage: boolean;
  isSeeking: boolean;
  discoveryMode: string;
  onOpenSettings?: () => void;
  onOpenDossier?: () => void;
}

export function ResearchNeedsPanel({
  projectId,
  canManage,
  isSeeking,
  discoveryMode,
}: ResearchNeedsPanelProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const locale = isVi ? "vi" : "en";
  const userId = useAuthStore(s => s.user?.id);
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [draftNeeds, setDraftNeeds] = useState<ResearchSupportNeed[]>([]);
  const [selectedChallenges, setSelectedChallenges] = useState<StudentResearchChallengeId[]>([]);
  const [extraContext, setExtraContext] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);
  const [customTitle, setCustomTitle] = useState("");
  const [customDesc, setCustomDesc] = useState("");
  const [customCategory, setCustomCategory] = useState<ResearchSupportNeedCategory>("DOMAIN_EXPERTISE");
  const [customPriority, setCustomPriority] = useState<ResearchSupportNeedPriority>("IMPORTANT");
  const [analysisNote, setAnalysisNote] = useState<string | null>(null);

  const needsQuery = useQuery({
    queryKey: ["academic-support", userId, "research-needs", projectId, locale],
    queryFn: () => academicSupportApi.researchNeeds(projectId, locale),
    enabled: Boolean(userId && projectId && typeof academicSupportApi.researchNeeds === "function"),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!needsQuery.data || dialogOpen) return;
    setDraftNeeds(needsQuery.data.needs ?? []);
    setSelectedChallenges(needsQuery.data.selectedChallenges ?? []);
  }, [needsQuery.data, dialogOpen]);

  const openAnalysisDialog = () => {
    if (needsQuery.data) {
      setDraftNeeds(needsQuery.data.needs ?? []);
      setSelectedChallenges(needsQuery.data.selectedChallenges ?? []);
    }
    setAnalysisNote(null);
    setEditingId(null);
    setAddingCustom(false);
    setDialogOpen(true);
  };

  const analyzeMutation = useMutation({
    mutationFn: (preferAi: boolean) =>
      academicSupportApi.analyzeResearchNeeds(projectId, {
        challenges: selectedChallenges,
        ...(extraContext.trim() ? { extraContext: extraContext.trim() } : {}),
        preferAi,
        locale,
      }),
    onSuccess: result => {
      setDraftNeeds(result.needs ?? []);
      setSelectedChallenges(result.selectedChallenges ?? []);
      setAnalysisNote(
        result.fallbackReason
          ?? (result.mode === "AI_ASSISTED"
            ? (isVi
                ? "Đã gợi ý nhu cầu bằng AI từ ngữ cảnh dự án. Hãy xác nhận, chỉnh sửa hoặc bỏ qua từng mục."
                : "AI suggested needs from your project context. Confirm, edit, or dismiss each item.")
            : (isVi
                ? "Đã phân tích nhu cầu dựa trên thông tin đề tài và giai đoạn nghiên cứu hiện có."
                : "Analyzed support needs from your current project metadata and stage.")),
      );
    },
    onError: () => {
      toast.error(isVi ? "Không thể phân tích nhu cầu lúc này. Vui lòng thử lại." : "Could not analyze research needs right now.");
    },
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      academicSupportApi.saveResearchNeeds(projectId, {
        needs: draftNeeds,
        selectedChallenges,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["academic-support"] }),
        queryClient.invalidateQueries({ queryKey: ["project", projectId] }),
      ]);
      toast.success(isVi ? "Đã lưu nhu cầu hướng dẫn và cập nhật danh sách đề xuất giảng viên." : "Saved confirmed research needs and refreshed lecturer recommendations.");
      setDialogOpen(false);
    },
    onError: () => {
      toast.error(isVi ? "Không thể lưu nhu cầu hướng dẫn. Vui lòng thử lại." : "Could not save research needs. Please try again.");
    },
  });

  const visibleNeeds = (needsQuery.data?.needs ?? []).filter(n => n.status !== "DISMISSED");
  const confirmedCount = visibleNeeds.filter(n => n.status === "CONFIRMED").length;
  const suggestedCount = visibleNeeds.filter(n => n.status === "SUGGESTED").length;
  const allSharedAiUnconfirmed =
    visibleNeeds.length > 0 &&
    visibleNeeds.every(n => n.source === "AI_SUGGESTED" && n.status === "SUGGESTED");
  const allSharedTeamConfirmed =
    visibleNeeds.length > 0 &&
    visibleNeeds.every(n => n.status === "CONFIRMED" && n.source !== "RESEARCH_PLAN" && n.source !== "LECTURER_CONFIRMED");
  const hidePerRowOrigin = allSharedAiUnconfirmed || allSharedTeamConfirmed;
  const missingContextHints = needsQuery.data?.missingContextHints ?? [];

  const toggleChallenge = (id: StudentResearchChallengeId) => {
    setSelectedChallenges(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  const setNeedStatus = (id: string, status: ResearchSupportNeed["status"]) => {
    setDraftNeeds(prev => prev.map(n => (n.id === id ? { ...n, status } : n)));
  };

  const updateNeedField = (id: string, patch: Partial<ResearchSupportNeed>) => {
    setDraftNeeds(prev => prev.map(n => (n.id === id ? { ...n, ...patch } : n)));
  };

  const addCustomNeed = () => {
    const title = customTitle.trim();
    if (title.length < 2) return;
    const newNeed: ResearchSupportNeed = {
      id: `custom-${crypto.randomUUID().slice(0, 8)}`,
      title,
      description: customDesc.trim() || title,
      category: customCategory,
      priority: customPriority,
      taxonomyNodeIds: [],
      relatedTerms: [title],
      rationale: isVi ? "Nhu cầu do nhóm nghiên cứu tự bổ sung." : "Added directly by the research team.",
      source: "GROUP_DECLARED",
      status: "CONFIRMED",
      updatedAt: new Date().toISOString(),
    };
    setDraftNeeds(prev => [newNeed, ...prev]);
    setCustomTitle("");
    setCustomDesc("");
    setAddingCustom(false);
  };

  // Single contextual primary action label
  const primaryActionLabel = !canManage
    ? (isVi ? "Xem phân tích nhu cầu" : "View needs analysis")
    : visibleNeeds.length === 0
      ? (isVi ? "Phân tích nhu cầu" : "Analyze needs")
      : confirmedCount === 0 && suggestedCount > 0
        ? (isVi ? "Xác nhận nhu cầu" : "Confirm needs")
        : (isVi ? "Chỉnh sửa nhu cầu" : "Edit needs");

  const statusSummaryText = allSharedAiUnconfirmed
    ? (isVi
        ? `Gợi ý từ AI (chưa xác nhận) · ${suggestedCount} nhu cầu đang chờ nhóm rà soát`
        : `AI-suggested (unconfirmed) · ${suggestedCount} needs awaiting team review`)
    : confirmedCount > 0 && suggestedCount > 0
      ? (isVi
          ? `${confirmedCount} nhu cầu nhóm đã xác nhận · ${suggestedCount} gợi ý chưa xác nhận`
          : `${confirmedCount} confirmed by team · ${suggestedCount} unconfirmed suggestions`)
      : confirmedCount > 0
        ? (isVi
            ? `Nhóm đã xác nhận ${confirmedCount} nhu cầu hướng dẫn`
            : `${confirmedCount} research needs confirmed by team`)
        : suggestedCount > 0
          ? (isVi
              ? `${suggestedCount} nhu cầu gợi ý từ ngữ cảnh đề tài (chưa xác nhận)`
              : `${suggestedCount} needs suggested from project context (unconfirmed)`)
          : (isVi
              ? "Chưa xác định nhu cầu hướng dẫn cụ thể"
              : "No specific research support needs defined yet");

  return (
    <>
      <section
        className="mentor-needs-section"
        aria-label={isVi ? "Nhu cầu hướng dẫn của nhóm" : "Group Research Needs"}
      >
        <div className="mentor-needs-header">
          <div className="mentor-needs-title-row">
            <span className="mentor-needs-icon" aria-hidden="true">
              <Compass className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="mentor-needs-title">
                {isVi ? "Nhu cầu hướng dẫn của nhóm" : "Group Research Needs"}
              </h3>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex cursor-help mt-1" tabIndex={0}>
                    <span
                      className={`mentor-discovery-mode-pill ${isSeeking ? "is-seeking" : "is-direct"}`}
                      data-mode={discoveryMode}
                    >
                      {isSeeking ? (
                        <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span>
                        {isSeeking
                          ? (isVi ? "Đang mở tìm cố vấn" : "Open to lecturer proposals")
                          : (isVi ? "Chỉ mời trực tiếp" : "Direct invitations only")}
                      </span>
                    </span>
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs leading-relaxed">
                  {isSeeking
                    ? t("Verified lecturers can discover your shared project preview.")
                    : t("Only lecturers you invite will see this preview. Project discovery is off.")}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>

          <p className={`mentor-needs-summary ${confirmedCount === 0 && suggestedCount > 0 ? "is-pending" : ""}`}>
            {statusSummaryText}
          </p>
        </div>

        {visibleNeeds.length > 0 ? (
          <ul className="mentor-needs-list" aria-label={isVi ? "Danh sách nhu cầu nghiên cứu" : "Research needs list"}>
            {visibleNeeds.map(need => {
              const origin = formatNeedOrigin(need.source, need.status, isVi);
              const priorityLabel = isVi
                ? NEED_PRIORITY_LABELS[need.priority].vi
                : NEED_PRIORITY_LABELS[need.priority].en;
              return (
                <li
                  key={need.id}
                  className={`mentor-need-row ${origin.isConfirmed ? "is-confirmed" : "is-suggested"}`}
                >
                  <div className="mentor-need-row-main">
                    <span
                      className={`mentor-need-dot ${origin.isConfirmed ? "is-confirmed" : "is-suggested"}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="mentor-need-title">{need.title}</p>
                      <div className="mentor-need-meta">
                        <span
                          className={`mentor-need-priority ${
                            need.priority === "ESSENTIAL" ? "is-essential" : ""
                          }`}
                        >
                          {priorityLabel}
                        </span>
                        {!hidePerRowOrigin && (
                          <>
                            <span className="mentor-meta-sep" aria-hidden="true">·</span>
                            <span
                              className={`mentor-need-origin ${origin.isConfirmed ? "is-confirmed" : ""}`}
                            >
                              {origin.label}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[13px] leading-5 text-muted-foreground">
            {isVi
              ? "Phân tích nhu cầu giúp xác định rõ chuyên môn và phương pháp cần giảng viên hỗ trợ trước khi đối chiếu hồ sơ."
              : "Analyze your research context to identify the expertise and methodology guidance your team needs."}
          </p>
        )}

        <div className="mentor-needs-footer">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={`mentor-needs-cta ${confirmedCount === 0 && suggestedCount > 0 ? "is-tonal-accent" : ""}`}
            onClick={openAnalysisDialog}
          >
            {confirmedCount > 0 ? (
              <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{primaryActionLabel}</span>
          </Button>
        </div>
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-3xl" data-no-i18n>
          <DialogHeader className="text-left space-y-1.5">
            <DialogTitle className="text-lg font-semibold">
              {isVi ? "Phân tích & xác nhận nhu cầu hướng dẫn" : "Research Needs Analysis"}
            </DialogTitle>
            <DialogDescription className="text-sm leading-6">
              {isVi
                ? "Hệ thống gợi ý các nội dung chuyên môn và phương pháp có thể cần cố vấn hỗ trợ. Nhóm toàn quyền xác nhận, chỉnh sửa hoặc bỏ qua trước khi áp dụng."
                : "Suggested expertise and methodological support needs based on your project context. Confirm, edit, or dismiss items before applying."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 pt-1">
            {/* Beginner-friendly challenge helper */}
            <section className="rounded-xl border border-border/80 bg-muted/20 p-4 space-y-3">
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-foreground">
                  {isVi ? "Nhóm đang gặp khó khăn ở đâu? (không bắt buộc)" : "Where is your team stuck right now? (optional)"}
                </h4>
                <p className="text-[13px] leading-5 text-muted-foreground">
                  {isVi
                    ? "Chọn một hoặc nhiều tình huống gần nhất để hệ thống đề xuất nhu cầu hướng dẫn rõ ràng hơn."
                    : "Select any challenges that apply so recommendations reflect your current stage."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {STUDENT_RESEARCH_CHALLENGES.map(item => {
                  const active = selectedChallenges.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleChallenge(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-left text-[13px] font-medium transition-colors ${
                        active
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border/80 bg-background text-foreground/85 hover:bg-muted/50"
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      <span>{isVi ? item.labelVi : item.labelEn}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <Input
                  value={extraContext}
                  onChange={e => setExtraContext(e.target.value)}
                  maxLength={500}
                  placeholder={isVi ? "Mô tả thêm ngắn gọn (tùy chọn): VD: nhóm làm hệ thống tìm research gap bằng LLM..." : "Optional short note about your research topic or question..."}
                  className="h-9 text-sm bg-background"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-9 shrink-0 gap-1.5 px-3.5 text-[13px]"
                  disabled={analyzeMutation.isPending}
                  onClick={() => analyzeMutation.mutate(true)}
                >
                  {analyzeMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>{isVi ? "Phân tích lại nhu cầu" : "Analyze needs"}</span>
                </Button>
              </div>
            </section>

            {analysisNote && (
              <div role="status" className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/[0.05] px-3.5 py-2.5 text-[13px] leading-5 text-foreground">
                <Info className="h-4 w-4 shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                <span>{analysisNote}</span>
              </div>
            )}

            {missingContextHints.length > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-[13px] leading-5 text-amber-900 dark:text-amber-200 space-y-1">
                {missingContextHints.map((hint, idx) => (
                  <p key={idx}>• {hint}</p>
                ))}
              </div>
            )}

            {/* Structured Research Needs List with Confirm / Edit / Dismiss */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-foreground">
                  {isVi ? `Danh sách nhu cầu (${draftNeeds.filter(n => n.status !== "DISMISSED").length})` : `Support Needs (${draftNeeds.filter(n => n.status !== "DISMISSED").length})`}
                </h4>
                {canManage && (
                  <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-[13px]" onClick={() => setAddingCustom(v => !v)}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isVi ? "Thêm nhu cầu khác" : "Add custom need"}</span>
                  </Button>
                )}
              </div>

              {addingCustom && (
                <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-[13px]">{isVi ? "Tên nhu cầu" : "Need title"}</Label>
                      <Input value={customTitle} onChange={e => setCustomTitle(e.target.value)} maxLength={140} className="h-9 text-sm bg-background" placeholder={isVi ? "VD: Phân tích thống kê định lượng" : "e.g. Quantitative statistical analysis"} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[13px]">{isVi ? "Nhóm" : "Category"}</Label>
                        <select value={customCategory} onChange={e => setCustomCategory(e.target.value as ResearchSupportNeedCategory)} className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]">
                          {(Object.keys(NEED_CATEGORY_LABELS) as ResearchSupportNeedCategory[]).map(cat => (
                            <option key={cat} value={cat}>{isVi ? NEED_CATEGORY_LABELS[cat].vi : NEED_CATEGORY_LABELS[cat].en}</option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[13px]">{isVi ? "Mức ưu tiên" : "Priority"}</Label>
                        <select value={customPriority} onChange={e => setCustomPriority(e.target.value as ResearchSupportNeedPriority)} className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px]">
                          {(Object.keys(NEED_PRIORITY_LABELS) as ResearchSupportNeedPriority[]).map(pr => (
                            <option key={pr} value={pr}>{isVi ? NEED_PRIORITY_LABELS[pr].vi : NEED_PRIORITY_LABELS[pr].en}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                  <Input value={customDesc} onChange={e => setCustomDesc(e.target.value)} maxLength={400} className="h-9 text-sm bg-background" placeholder={isVi ? "Mô tả ngắn nội dung mong muốn cố vấn hỗ trợ" : "Short description of what guidance you need"} />
                  <div className="flex justify-end gap-2">
                    <Button type="button" size="sm" variant="ghost" className="h-8 text-[13px]" onClick={() => setAddingCustom(false)}>{t("Cancel")}</Button>
                    <Button type="button" size="sm" className="h-8 text-[13px]" disabled={customTitle.trim().length < 2} onClick={addCustomNeed}>{isVi ? "Thêm vào danh sách" : "Add need"}</Button>
                  </div>
                </div>
              )}

              <div className="space-y-2.5">
                {draftNeeds.filter(n => n.status !== "DISMISSED").map(need => {
                  const isEditing = editingId === need.id;
                  const origin = formatNeedOrigin(need.source, need.status, isVi);
                  return (
                    <article
                      key={need.id}
                      className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                        need.status === "CONFIRMED"
                          ? "border-emerald-300/80 bg-emerald-50/30 dark:border-emerald-800/70 dark:bg-emerald-950/20"
                          : "border-border/80 bg-card"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {isEditing ? (
                            <div className="space-y-2">
                              <Input
                                value={need.title}
                                onChange={e => updateNeedField(need.id, { title: e.target.value })}
                                className="h-9 text-sm font-semibold"
                              />
                              <textarea
                                rows={2}
                                value={need.description}
                                onChange={e => updateNeedField(need.id, { description: e.target.value })}
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                              />
                            </div>
                          ) : (
                            <>
                              <h5 className="text-sm font-semibold leading-5 text-foreground">{need.title}</h5>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="outline" className="text-xs font-medium whitespace-nowrap">
                                  {isVi ? NEED_CATEGORY_LABELS[need.category].vi : NEED_CATEGORY_LABELS[need.category].en}
                                </Badge>
                                <Badge variant="secondary" className="text-xs font-medium whitespace-nowrap">
                                  {isVi ? NEED_PRIORITY_LABELS[need.priority].vi : NEED_PRIORITY_LABELS[need.priority].en}
                                </Badge>
                                <span
                                  className={`text-xs font-medium ${
                                    need.status === "CONFIRMED"
                                      ? "text-emerald-700 dark:text-emerald-400"
                                      : "text-muted-foreground"
                                  }`}
                                >
                                  {origin.label}
                                </span>
                              </div>
                              <p className="text-sm leading-6 text-foreground/85">{need.description}</p>
                              <p className="text-[13px] leading-5 text-muted-foreground">
                                <strong className="font-medium text-foreground/80">{isVi ? "Lý do gợi ý:" : "Why suggested:"}</strong>{" "}
                                {need.rationale}
                              </p>
                              {need.plainExplanation && need.plainExplanation !== need.description && (
                                <p className="text-[13px] leading-5 text-muted-foreground">{need.plainExplanation}</p>
                              )}
                            </>
                          )}
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {need.status !== "CONFIRMED" ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="default"
                                className="h-8 gap-1 px-2.5 text-xs"
                                onClick={() => setNeedStatus(need.id, "CONFIRMED")}
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{isVi ? "Xác nhận" : "Confirm"}</span>
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 px-2.5 text-xs text-emerald-700 dark:text-emerald-400"
                                onClick={() => setNeedStatus(need.id, "SUGGESTED")}
                              >
                                {isVi ? "Đã xác nhận" : "Confirmed"}
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground"
                              aria-label={isVi ? "Chỉnh sửa nhu cầu" : "Edit need"}
                              onClick={() => setEditingId(isEditing ? null : need.id)}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              aria-label={isVi ? "Bỏ qua nhu cầu" : "Dismiss need"}
                              onClick={() => setNeedStatus(need.id, "DISMISSED")}
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>

            <p className="flex items-start gap-2 text-[13px] leading-5 text-muted-foreground border-t border-border/70 pt-3">
              <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {isVi
                  ? "Xác nhận nhu cầu chỉ giúp cải thiện việc đối chiếu và đề xuất giảng viên. Hệ thống không tự ý thay đổi Kế hoạch nghiên cứu hay gửi lời mời."
                  : "Confirming support needs only guides mentor comparison. It never modifies your official Research Plan or sends invitations."}
              </span>
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" className="h-9 px-4" onClick={() => setDialogOpen(false)}>
                {t("Close")}
              </Button>
              {canManage && (
                <Button
                  type="button"
                  size="sm"
                  className="h-9 px-4"
                  disabled={saveMutation.isPending}
                  onClick={() => saveMutation.mutate()}
                >
                  {saveMutation.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                  <span>{isVi ? "Lưu nhu cầu & cập nhật đề xuất" : "Save needs & update recommendations"}</span>
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
