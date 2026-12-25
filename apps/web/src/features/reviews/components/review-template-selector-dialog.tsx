import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Eye, Lock, Search, Shapes } from "lucide-react";
import { toast } from "sonner";
import type { ReviewTemplateSource, ReviewTemplateSummary, ReviewTemplateVersionDetail } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useChangeReviewTemplate, useEligibleReviewTemplates } from "../hooks/use-reviews";
import {
  isLumiGapSystemRubric,
  isSystemRubricV2,
  localizeSystemCriterion,
  localizeSystemLevelDescription,
} from "../system-rubric-i18n";
import { useReviewPageNavigation } from "../hooks/use-review-page-navigation";
import { useI18n } from "@/i18n";

const KNOWN_ARTIFACTS = new Set([
  "RESEARCH_PAPER",
  "LITERATURE_REVIEW",
  "RESEARCH_PROPOSAL",
  "METHODOLOGY",
  "SOFTWARE_RESEARCH_PROJECT",
  "MANUSCRIPT",
  "THESIS_CHAPTER",
  "THESIS_DRAFT",
  "GAP_ANALYSIS",
  "EVIDENCE_SYNTHESIS",
  "RESEARCH_PLAN",
  "GENERAL_REPORT",
]);

const GENERIC_ARTIFACTS = new Set(["MANUSCRIPT", "GENERAL_REPORT"]);

function isTemplateArtifactMatch(templateType: string | null | undefined, submissionType: string | null | undefined): boolean {
  if (!templateType || GENERIC_ARTIFACTS.has(templateType)) return true;
  if (!submissionType) return true;
  return templateType === submissionType;
}

export function formatFriendlyTemplateName(
  name: string | undefined,
  artifactType: string | null | undefined,
  t: (key: string) => string,
  versionNumber?: number,
): string {
  if (!name) return t("reviewTemplates.title");
  const systemMatch = /^LumiGap Scientific Manuscript Review Rubric (v[\d.]+)\s*·\s*([A-Z_]+)$/i.exec(name.trim());
  if (systemMatch) {
    const rawVersion = systemMatch[1];
    const displayVersion =
      typeof versionNumber === "number" && versionNumber >= 2 ? `v${versionNumber}.0` : rawVersion;
    const typeKey = systemMatch[2]?.toUpperCase();
    const label = typeKey && KNOWN_ARTIFACTS.has(typeKey)
      ? t(`reviewTemplates.artifact.${typeKey}`)
      : typeKey?.replaceAll("_", " ") ?? t("reviewTemplates.anyArtifact");
    return `${label} (LumiGap ${displayVersion})`;
  }
  if (name === "Literature Review" && artifactType === "LITERATURE_REVIEW") {
    return t("reviewTemplates.artifact.LITERATURE_REVIEW");
  }
  return name;
}

function cleanLevelLabel(rawLabel: string, isVi: boolean): string {
  const parts = rawLabel.split(/\s*\/\s*/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 2) {
    return isVi ? parts[1]! : parts[0]!;
  }
  return rawLabel.trim();
}

function localizeTemplateDescription(description: string | undefined, isVi: boolean, isSystem: boolean): string | undefined {
  if (!description?.trim()) return undefined;
  if (!isVi || !isSystem) return description;
  if (/^LumiGap internal academic rubric v2\.0/i.test(description.trim())) {
    return "Thang chấm học thuật nội bộ LumiGap v2.0 kèm mô tả chi tiết cho từng tiêu chí (không phải chuẩn bắt buộc của nhà xuất bản).";
  }
  if (/^LumiGap internal academic rubric/i.test(description.trim())) {
    return "Thang chấm học thuật nội bộ LumiGap dùng để góp ý có cấu trúc (không phải chuẩn bắt buộc của nhà xuất bản).";
  }
  return description;
}

const SCORE_TONE_CLASSES: Record<number, string> = {
  1: "border-rose-500/25 bg-rose-500/[0.07] text-rose-700 dark:text-rose-300",
  2: "border-amber-500/25 bg-amber-500/[0.08] text-amber-800 dark:text-amber-300",
  3: "border-border bg-muted/60 text-foreground/85",
  4: "border-primary/25 bg-primary/[0.08] text-primary",
  5: "border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300",
};

function formatMode(mode: string | undefined, t: (key: string) => string): string {
  if (mode && ["RUBRIC_ASSESSMENT", "STRUCTURED_REVIEW", "GUIDED_FEEDBACK"].includes(mode)) {
    return t(`reviewTemplates.mode.${mode}`);
  }
  return mode?.replaceAll("_", " ") ?? "";
}

function formatArtifact(type: string | null | undefined, t: (key: string) => string): string {
  if (!type) return t("reviewTemplates.anyArtifact");
  return KNOWN_ARTIFACTS.has(type) ? t(`reviewTemplates.artifact.${type}`) : type.replaceAll("_", " ");
}

function CriteriaPreviewList({
  version,
  artifactType,
  language,
  t,
  expandAll = false,
}: {
  version?: ReviewTemplateVersionDetail;
  artifactType?: string | null;
  language: string;
  t: (key: string, values?: Record<string, string | number>) => string;
  expandAll?: boolean;
}) {
  const isVi = language === "vi";
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  if (!version || version.criteria.length === 0) {
    return <p className="text-xs text-muted-foreground">{t("reviewTemplates.noCriteria")}</p>;
  }

  const sys = isLumiGapSystemRubric(version.guidelines, version.templateSource);
  const ctx = { artifactType, versionNumber: version.versionNumber, guidelines: version.guidelines };
  const isRubric = version.reviewMode === "RUBRIC_ASSESSMENT";
  const totalWeight = version.criteria.reduce((sum, c) => sum + (c.weight ?? 0), 0);
  const allRequired = version.criteria.every((c) => c.required);
  const sharedLevels = isRubric
    ? [...(version.criteria.find((c) => c.levels.length > 0)?.levels ?? [])].sort((a, b) => a.score - b.score)
    : [];

  return (
    <div className="space-y-3.5">
      {/* Shared 1–5 Scale Legend (shown once instead of repeating on every criterion) */}
      {sharedLevels.length > 0 && (
        <div className="rounded-lg border border-border bg-muted/25 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-foreground">
              {isVi ? "Thang điểm đánh giá (1 – 5)" : "Scoring scale (1 – 5)"}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {totalWeight > 0
                ? (isVi
                    ? `Tổng trọng số: ${totalWeight}${allRequired ? " · Tất cả tiêu chí đều bắt buộc" : ""}`
                    : `Total weight: ${totalWeight}${allRequired ? " · All criteria required" : ""}`)
                : allRequired
                  ? (isVi ? "Tất cả tiêu chí đều bắt buộc" : "All criteria required")
                  : null}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            {sharedLevels.map((level) => (
              <div
                key={level.id ?? level.score}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium ${
                  SCORE_TONE_CLASSES[level.score] ?? "border-border bg-background text-foreground"
                }`}
              >
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-background/80 font-mono text-[10px] font-bold tabular-nums">
                  {level.score}
                </span>
                <span className="truncate">{cleanLevelLabel(level.label, isVi)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Unified Criteria List */}
      <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {version.criteria.map((criterion, idx) => {
          const itemKey = criterion.id ?? criterion.key ?? String(idx);
          const loc = localizeSystemCriterion(criterion, language, sys, ctx);
          const sortedLevels = [...criterion.levels].sort((a, b) => a.score - b.score);
          const levelDescriptions = sortedLevels
            .map((lvl) => ({
              score: lvl.score,
              label: cleanLevelLabel(lvl.label, isVi),
              description: localizeSystemLevelDescription(lvl, language, sys, {
                criterionKey: criterion.key,
                criterionTitle: criterion.title,
                artifactType,
                versionNumber: version.versionNumber,
                guidelines: version.guidelines,
              }),
            }))
            .filter((lvl) => Boolean(lvl.description));
          const hasDetails = isRubric && levelDescriptions.length > 0;
          const isOpen = expandAll || Boolean(expandedKeys[itemKey]);
          const weightVal = criterion.weight ?? 0;
          const weightDisplay =
            totalWeight === 100 && weightVal > 0
              ? `${weightVal}%`
              : weightVal > 0
                ? t("reviewTemplates.weightLabel", { weight: weightVal })
                : null;
          const isHighWeight = totalWeight > 0 && weightVal / totalWeight >= 0.18;

          return (
            <li key={itemKey} className="px-4 py-3.5 transition-colors hover:bg-muted/15">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {String(idx + 1).padStart(2, "0")}
                </span>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h4 className="text-[13.5px] font-semibold leading-snug text-foreground">
                      {loc.title}
                    </h4>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {isRubric && weightDisplay && (
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                            isHighWeight
                              ? "border-primary/25 bg-primary/10 text-primary"
                              : "border-border bg-muted/50 text-muted-foreground"
                          }`}
                        >
                          {isVi && totalWeight !== 100 ? weightDisplay : (isVi ? `Trọng số ${weightDisplay}` : `Weight ${weightDisplay}`)}
                        </span>
                      )}
                      {!allRequired && (
                        <Badge variant="secondary" className="h-5 px-2 text-[10px] font-medium">
                          {criterion.required ? t("reviewTemplates.required") : t("reviewTemplates.optional")}
                        </Badge>
                      )}
                      {criterion.allowNotApplicable && (
                        <Badge variant="outline" className="h-5 px-2 text-[10px] font-medium text-muted-foreground">
                          {t("reviewTemplates.allowNa")}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {loc.description && (
                    <p className="max-w-[65ch] text-xs leading-5 text-muted-foreground">
                      {loc.description}
                    </p>
                  )}

                  {hasDetails && (
                    <div className="pt-1">
                      {!expandAll && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedKeys((prev) => ({ ...prev, [itemKey]: !prev[itemKey] }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                        >
                          {isOpen ? (
                            <>
                              <ChevronUp className="h-3 w-3" aria-hidden="true" />
                              {isVi ? "Ẩn mô tả mức điểm" : "Hide score descriptors"}
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-3 w-3" aria-hidden="true" />
                              {isVi ? "Xem mô tả thang điểm 1–5" : "View 1–5 score descriptors"}
                            </>
                          )}
                        </button>
                      )}

                      {isOpen && (
                        <dl className="mt-2 space-y-1.5 rounded-lg border border-border/75 bg-muted/25 p-2.5 text-[11px]">
                          {levelDescriptions.map((lvl) => (
                            <div key={lvl.score} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-2.5 leading-5">
                              <dt className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-foreground tabular-nums">
                                <span
                                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full border font-mono text-[10px] ${
                                    SCORE_TONE_CLASSES[lvl.score] ?? "border-border bg-background"
                                  }`}
                                >
                                  {lvl.score}
                                </span>
                                <span>{lvl.label}</span>
                              </dt>
                              <dd className="text-muted-foreground">{lvl.description}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ReviewTemplatePreviewDialog({
  open,
  onOpenChange,
  templateVersion,
  artifactType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateVersion?: ReviewTemplateVersionDetail;
  artifactType?: string | null;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [expandAll, setExpandAll] = useState(false);
  const sys = isLumiGapSystemRubric(templateVersion?.guidelines, templateVersion?.templateSource);
  const effectiveVersion =
    isSystemRubricV2({ versionNumber: templateVersion?.versionNumber, guidelines: templateVersion?.guidelines })
      ? Math.max(2, templateVersion?.versionNumber ?? 2)
      : templateVersion?.versionNumber;
  const title = formatFriendlyTemplateName(templateVersion?.templateName, artifactType, t, effectiveVersion);
  const localizedDesc = localizeTemplateDescription(templateVersion?.description, isVi, sys);
  const hasScoreDescriptors = Boolean(
    templateVersion?.reviewMode === "RUBRIC_ASSESSMENT" &&
    templateVersion.criteria.some((c) => c.levels.length > 0),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setExpandAll(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:p-0" data-no-i18n>
        <DialogHeader className="gap-1.5 border-b border-border px-6 py-4 pr-12 text-left">
          <DialogTitle className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold leading-snug text-foreground">
            <span>{title}</span>
            {templateVersion?.templateSource ? (
              <Badge variant="outline" className="h-5 px-2 text-[11px] font-medium">
                {t(`reviewTemplates.source.${templateVersion.templateSource}`)}
              </Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {[
              formatMode(templateVersion?.reviewMode, t),
              templateVersion ? `v${templateVersion.versionNumber}` : "",
              templateVersion ? t("reviewTemplates.criteriaCount", { count: templateVersion.criteria.length }) : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {localizedDesc ? (
            <p className="text-xs leading-5 text-muted-foreground">{localizedDesc}</p>
          ) : null}
          <CriteriaPreviewList
            version={templateVersion}
            artifactType={artifactType}
            language={language}
            t={t}
            expandAll={expandAll}
          />
        </div>

        <DialogFooter className="flex flex-row items-center justify-between gap-2 border-t border-border bg-muted/20 px-6 py-3 sm:justify-between">
          {hasScoreDescriptors ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setExpandAll((v) => !v)}
            >
              {expandAll ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
              {expandAll
                ? (isVi ? "Thu gọn mô tả điểm" : "Collapse score details")
                : (isVi ? "Hiện mô tả chi tiết 1–5" : "Expand all 1–5 details")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" size="sm" variant="outline" className="h-8 px-4 text-xs" onClick={() => onOpenChange(false)}>
            {isVi ? "Đóng" : "Close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewTemplateSelectorDialog({
  open,
  onOpenChange,
  requestId,
  artifactType,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestId: string;
  artifactType?: string | null;
  onChanged?: () => void;
}) {
  const { t, language } = useI18n();
  const { href } = useReviewPageNavigation();
  const eligible = useEligibleReviewTemplates(requestId, open);
  const changeTemplate = useChangeReviewTemplate();

  const [scope, setScope] = useState<"ALL" | ReviewTemplateSource>("ALL");
  const [search, setSearch] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [confirmDraftReset, setConfirmDraftReset] = useState(false);
  const [reason, setReason] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !eligible.data) return;
    setSelectedVersionId(eligible.data.currentTemplateVersionId ?? "");
    setConfirmDraftReset(false);
    setReason("");
    setServerError(null);
    setPreviewId(null);
  }, [open, eligible.data]);

  const templates = useMemo(() => eligible.data?.templates ?? [], [eligible.data?.templates]);
  const counts = useMemo(() => {
    const out = { ALL: templates.length, SYSTEM: 0, PERSONAL: 0, PROJECT: 0 };
    for (const item of templates) out[item.source] += 1;
    return out;
  }, [templates]);

  const effectiveArtifactType = eligible.data?.artifactType ?? artifactType;
  const visibleTemplates = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return templates
      .filter(item => {
        if (scope !== "ALL" && item.source !== scope) return false;
        if (!term) return true;
        const friendly = formatFriendlyTemplateName(item.name, item.artifactType, t);
        const hay = `${item.name} ${friendly} ${formatArtifact(item.artifactType, t)} ${item.description ?? ""} ${formatMode(item.activeVersion?.reviewMode, t)}`.toLocaleLowerCase();
        return hay.includes(term);
      })
      .sort((a, b) => {
        const aCurrent = a.activeVersion?.id === eligible.data?.currentTemplateVersionId ? 0 : 1;
        const bCurrent = b.activeVersion?.id === eligible.data?.currentTemplateVersionId ? 0 : 1;
        if (aCurrent !== bCurrent) return aCurrent - bCurrent;
        const aSuggested = a.activeVersion?.id === eligible.data?.suggestedTemplateVersionId ? 0 : 1;
        const bSuggested = b.activeVersion?.id === eligible.data?.suggestedTemplateVersionId ? 0 : 1;
        if (aSuggested !== bSuggested) return aSuggested - bSuggested;
        const aMatch = isTemplateArtifactMatch(a.artifactType, effectiveArtifactType) ? 0 : 1;
        const bMatch = isTemplateArtifactMatch(b.artifactType, effectiveArtifactType) ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return 0;
      });
  }, [templates, scope, search, t, eligible.data?.currentTemplateVersionId, eligible.data?.suggestedTemplateVersionId, effectiveArtifactType]);

  const data = eligible.data;
  const isChanging = Boolean(data && selectedVersionId && selectedVersionId !== data.currentTemplateVersionId);
  const needsDraftConfirm = Boolean(isChanging && data?.hasDraftResponses);
  const needsRoundReason = Boolean(isChanging && (data?.submittedRoundCount ?? 0) > 0);
  const canApply =
    Boolean(data?.canChangeTemplate) &&
    isChanging &&
    (!needsDraftConfirm || confirmDraftReset) &&
    (!needsRoundReason || reason.trim().length >= 5) &&
    !changeTemplate.isPending;

  async function handleApply() {
    if (!canApply || !selectedVersionId) return;
    setServerError(null);
    try {
      await changeTemplate.mutateAsync({
        requestId,
        input: {
          templateVersionId: selectedVersionId,
          expectedTemplateVersionId: data?.assignedTemplateVersionId === undefined ? data?.currentTemplateVersionId : data.assignedTemplateVersionId,
          expectedRevisionId: data?.artifactRevisionId,
          expectedDraftUpdatedAt: data?.draftUpdatedAt,
          ...(needsDraftConfirm ? { confirmDraftReset: true } : {}),
          ...(needsRoundReason ? { reason: reason.trim() } : {}),
        },
      });
      toast.success(t("reviewTemplates.selector.changed"));
      onOpenChange(false);
      onChanged?.();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
      setServerError(msg || t("reviewTemplates.selector.changeError"));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col" data-no-i18n>
        <DialogHeader>
          <DialogTitle className="text-base">{t("reviewTemplates.selector.dialogTitle")}</DialogTitle>
          <DialogDescription className="text-xs">
            {t("reviewTemplates.selector.dialogSubtitle")}
          </DialogDescription>
        </DialogHeader>

        {eligible.isLoading ? (
          <div className="space-y-2 py-6">
            <div className="h-12 animate-pulse rounded-lg bg-muted" />
            <div className="h-24 animate-pulse rounded-lg bg-muted" />
          </div>
        ) : eligible.isError || !data ? (
          <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive">
            {t("reviewTemplates.loadError")}
          </div>
        ) : (
          <div className="min-h-0 flex-1 flex flex-col gap-3 overflow-hidden">
            {data.mandatoryProjectTemplate && !data.canChangeTemplate ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t("reviewTemplates.selector.mandatoryHint")}</span>
              </div>
            ) : null}

            {/* Scope tabs + Search */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("reviewTemplates.selector.dialogTitle")}>
                  {(["ALL", "SYSTEM", "PERSONAL", "PROJECT"] as const).map(itemScope => {
                    const active = scope === itemScope;
                    const label =
                      itemScope === "ALL"
                        ? t("reviewTemplates.allScopes")
                        : t(`reviewTemplates.source.${itemScope}`);
                    return (
                      <button
                        key={itemScope}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setScope(itemScope)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <span>{label}</span>
                        <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums">{counts[itemScope]}</span>
                      </button>
                    );
                  })}
                </div>

                <Link
                  to={href("/review-templates")}
                  onClick={() => onOpenChange(false)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <Shapes className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("reviewTemplates.selector.manageLink")}</span>
                </Link>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  className="h-8 pl-8 text-xs"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder={t("reviewTemplates.selector.searchPlaceholder")}
                  aria-label={t("reviewTemplates.selector.searchPlaceholder")}
                />
              </div>
            </div>

            {/* Eligible template list */}
            <div className="min-h-0 flex-1 overflow-y-auto space-y-2 pr-1">
              {visibleTemplates.length === 0 ? (
                <p className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                  {t("reviewTemplates.selector.noEligible")}
                </p>
              ) : (
                visibleTemplates.map((tpl: ReviewTemplateSummary) => {
                  const version = tpl.activeVersion;
                  if (!version) return null;
                  const isSelected = selectedVersionId === version.id;
                  const isCurrent = data.currentTemplateVersionId === version.id;
                  const isSuggested = data.suggestedTemplateVersionId === version.id;
                  const isMatchingType = Boolean(tpl.artifactType && effectiveArtifactType && tpl.artifactType === effectiveArtifactType);
                  const isPreviewOpen = previewId === tpl.id;
                  const title = formatFriendlyTemplateName(tpl.name, tpl.artifactType, t);
                  return (
                    <div
                      key={tpl.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        isSelected
                          ? "border-primary bg-primary/[0.04]"
                          : "border-border bg-card hover:border-border/90"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                          <input
                            type="radio"
                            name="selected-review-template"
                            className="mt-1 h-4 w-4 accent-primary"
                            disabled={!data.canChangeTemplate}
                            checked={isSelected}
                            onChange={() => {
                              setSelectedVersionId(version.id);
                              setServerError(null);
                            }}
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-foreground">{title}</span>
                              <Badge variant="outline" className="text-[10px]">
                                {t(`reviewTemplates.source.${tpl.source}`)}
                              </Badge>
                              {isSuggested ? (
                                <Badge variant="secondary" className="gap-0.5 text-[10px]">
                                  {t("reviewTemplates.selector.suggestedBadge")}
                                </Badge>
                              ) : isMatchingType && !isCurrent ? (
                                <Badge variant="secondary" className="gap-0.5 text-[10px]">
                                  {language === "vi" ? "Phù hợp" : "Matched"}
                                </Badge>
                              ) : null}
                              {isCurrent ? (
                                <Badge variant="secondary" className="gap-0.5 text-[10px] text-primary">
                                  <Check className="h-2.5 w-2.5" aria-hidden="true" />
                                  {t("reviewTemplates.selector.currentBadge")}
                                </Badge>
                              ) : null}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {formatMode(version.reviewMode, t)} · {formatArtifact(tpl.artifactType, t)} · v{version.versionNumber} ·{" "}
                              {t("reviewTemplates.criteriaCount", { count: version.criteria.length })}
                            </p>
                            {tpl.description ? (
                              <p className="text-xs leading-5 text-muted-foreground line-clamp-2">{tpl.description}</p>
                            ) : null}
                          </div>
                        </label>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 shrink-0 gap-1 px-2 text-xs"
                          aria-expanded={isPreviewOpen}
                          onClick={() => setPreviewId(curr => (curr === tpl.id ? null : tpl.id))}
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t(isPreviewOpen ? "reviewTemplates.hidePreview" : "reviewTemplates.preview")}</span>
                          {isPreviewOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </Button>
                      </div>

                      {isPreviewOpen ? (
                        <div className="mt-3 rounded-lg border border-border/75 bg-muted/25 p-3">
                          <CriteriaPreviewList
                            version={version}
                            artifactType={tpl.artifactType ?? artifactType}
                            language={language}
                            t={t}
                          />
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>

            {/* Draft protection warning & Round 2+ reason */}
            {needsDraftConfirm ? (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/[0.06] p-3 space-y-2 text-xs">
                <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">{t("reviewTemplates.selector.draftWarningTitle")}</p>
                    <p className="leading-5">
                      {t("reviewTemplates.selector.draftWarningBody", { count: data.draftResponseCount })}
                    </p>
                  </div>
                </div>
                <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-primary"
                    checked={confirmDraftReset}
                    onChange={e => setConfirmDraftReset(e.target.checked)}
                  />
                  <span>{t("reviewTemplates.selector.confirmDraftCheck")}</span>
                </label>
              </div>
            ) : null}

            {needsRoundReason ? (
              <label className="block space-y-1 text-xs font-medium text-foreground">
                <span>{t("reviewTemplates.selector.roundReasonLabel", { round: data.submittedRoundCount + 1 })}</span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder={t("reviewTemplates.selector.roundReasonPlaceholder")}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            ) : null}

            {serverError ? (
              <p role="alert" className="text-xs font-medium text-destructive">
                {serverError}
              </p>
            ) : null}
          </div>
        )}

        <DialogFooter className="pt-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t("reviewTemplates.selector.cancel")}
          </Button>
          {data?.canChangeTemplate ? (
            <Button type="button" size="sm" disabled={!canApply} onClick={() => void handleApply()}>
              {t("reviewTemplates.selector.apply")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
