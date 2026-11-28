import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { AvailableMentor, ValidatedMentorAiExplanation } from "@trend/shared-types";
import {
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  BookOpen,
  Check,
  ClipboardCheck,
  Copy,
  ExternalLink,
  HelpCircle,
  Info,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { academicSupportApi } from "../api/academic-support.api";
import {
  deduplicateStrings,
  extractOrcidId,
  formatIdentityProvider,
  formatNeedRelationship,
  formatPublicationAttribution,
  formatPublicationProvider,
  formatPublicationScope,
  formatSupportType,
  getAvatarThemeClass,
  getLecturerInitials,
  isDemoLecturer,
  NEED_PRIORITY_LABELS,
  resolveNeedEvidence,
} from "./mentor-recommendation-helpers";

interface MentorMatchEvidenceDialogProps {
  projectId: string;
  mentor: AvailableMentor;
  canInvite?: boolean;
  onInvite?: (mentor: AvailableMentor, initialDraftMessage?: string) => void;
  onClose: () => void;
}

export function MentorMatchEvidenceDialog({
  projectId,
  mentor,
  canInvite = false,
  onInvite,
  onClose,
}: MentorMatchEvidenceDialogProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const locale = isVi ? "vi" : "en";
  const userId = useAuthStore(s => s.user?.id);
  const [aiState, setAiState] = useState<{
    bindingKey: string;
    data: ValidatedMentorAiExplanation;
  } | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  const evidence = useQuery({
    queryKey: ["academic-support", userId, "mentor-evidence", projectId, mentor._id, locale],
    queryFn: () => academicSupportApi.mentorEvidence(projectId, mentor._id, locale),
  });

  const rec = evidence.data?.recommendation ?? mentor.recommendation;
  const needsSignature = (rec?.needs ?? [])
    .map(n => `${n.needId}:${n.relationship}:${n.evidenceIds.join(",")}`)
    .join("|");
  const bindingKey = `${userId ?? "anon"}:${projectId}:${mentor._id}:${rec?.recommendationVersion ?? "legacy"}:${needsSignature}:${locale}`;

  useEffect(() => {
    setAiState(prev => (prev && prev.bindingKey === bindingKey ? prev : null));
    setCopiedBrief(false);
  }, [bindingKey]);

  const explainMutation = useMutation({
    mutationFn: async () => {
      const targetKey = bindingKey;
      const result = await academicSupportApi.explainMentor(projectId, mentor._id, locale);
      return { targetKey, result };
    },
    onSuccess: ({ targetKey, result }) => {
      if (targetKey === bindingKey) {
        setAiState({ bindingKey: targetKey, data: result });
      }
    },
  });

  const aiPlan = aiState?.bindingKey === bindingKey ? aiState.data : null;

  const initials = getLecturerInitials(mentor.fullName);
  const avatarThemeClass = getAvatarThemeClass(mentor._id || mentor.fullName || "");
  const isDemo = isDemoLecturer(mentor);
  const eligibility = rec?.eligibility;
  const isCapacityReached = Boolean(
    mentor.capacityReached || eligibility?.currentAvailability === "CAPACITY_REACHED",
  );
  const canDirectlyInvite = Boolean(
    canInvite &&
    onInvite &&
    !mentor.mentorshipStatus &&
    !isCapacityReached &&
    (eligibility ? eligibility.canInvite : true),
  );

  const availabilityLabel = isCapacityReached
    ? (isVi
      ? `Đã đủ chỉ tiêu (${eligibility?.activeProjectCount ?? mentor.activeProjectCount ?? 0}/${eligibility?.maxActiveProjects ?? mentor.maxActiveProjects ?? 0})`
      : `Capacity reached (${eligibility?.activeProjectCount ?? mentor.activeProjectCount ?? 0}/${eligibility?.maxActiveProjects ?? mentor.maxActiveProjects ?? 0})`)
    : mentor.mentorshipStatus === "ACTIVE"
      ? (isVi ? "Đang hướng dẫn nhóm" : "Currently mentoring team")
      : mentor.mentorshipStatus === "PENDING"
        ? (isVi ? "Đang có lời mời chờ phản hồi" : "Invitation pending")
        : eligibility?.remainingSlots !== null && eligibility?.remainingSlots !== undefined
          ? (isVi ? `Đang nhận nhóm · còn ${eligibility.remainingSlots} suất` : `Accepting teams · ${eligibility.remainingSlots} left`)
          : mentor.remainingSlots !== null && mentor.remainingSlots !== undefined
            ? (isVi ? `Đang nhận nhóm · còn ${mentor.remainingSlots} suất` : `Accepting teams · ${mentor.remainingSlots} left`)
            : (isVi ? "Đang nhận nhóm mới" : "Accepting new teams");

  const affiliationText = [mentor.positionTitle, mentor.institutionName]
    .filter(Boolean)
    .join(" · ");

  const needTitleById = useMemo(
    () => new Map((rec?.needs ?? []).map(item => [item.needId, item.needTitle])),
    [rec?.needs],
  );

  const declaredTopics = useMemo(
    () =>
      deduplicateStrings([
        ...(evidence.data?.topics ?? [])
          .filter(item => !item.source.startsWith("PUBLICATION_"))
          .map(item => item.term),
        ...(mentor.expertiseAreas ?? []),
        ...(mentor.researchSpecializations ?? []),
      ]),
    [evidence.data?.topics, mentor.expertiseAreas, mentor.researchSpecializations],
  );

  const declaredMethods = useMemo(
    () =>
      deduplicateStrings([
        ...(evidence.data?.methodologies ?? []),
        ...(mentor.researchMethods ?? []),
      ]),
    [evidence.data?.methodologies, mentor.researchMethods],
  );

  const declaredSupportScope = useMemo(
    () =>
      deduplicateStrings([
        ...(evidence.data?.mentoringNeeds ?? []).map(item => formatSupportType(item, isVi)),
        ...(mentor.supportTypes ?? []).map(type => formatSupportType(type, isVi)),
      ]),
    [evidence.data?.mentoringNeeds, mentor.supportTypes, isVi],
  );

  const activityEvidence = useMemo(
    () => (evidence.data?.evidenceItems ?? []).filter(item => item.source === "PLATFORM_RECORDED_ACTIVITY"),
    [evidence.data?.evidenceItems],
  );

  const publications = evidence.data?.publications ?? [];
  const hasPublications = publications.length > 0;

  // Deduplicated material uncertainties (all directly visible, never hidden in accordions)
  // Avoid repeating the no-publication note in both the publications section and uncertainties list.
  const materialUncertainties = useMemo(() => {
    const raw: string[] = [];
    for (const item of rec?.uncertainties ?? []) {
      if (!hasPublications && item.code === "NO_LINKED_PUBLICATIONS") continue;
      raw.push(item.message);
    }
    if (!rec) {
      for (const note of evidence.data?.missing ?? []) {
        raw.push(note);
      }
    }
    return deduplicateStrings(raw);
  }, [rec, evidence.data?.missing, hasPublications]);

  const alignedNeeds = useMemo(
    () =>
      (rec?.needs ?? []).filter(
        n => n.relationship === "LECTURER_CONFIRMED" || n.relationship === "RELATED_EVIDENCE" || n.relationship === "DECLARED_SUPPORT",
      ),
    [rec?.needs],
  );
  const unresolvedNeeds = useMemo(
    () =>
      (rec?.needs ?? []).filter(
        n => n.relationship === "NEEDS_DISCUSSION" || n.relationship === "INSUFFICIENT_INFORMATION",
      ),
    [rec?.needs],
  );

  const baselineQuestions = useMemo(() => {
    if (rec?.suggestedDiscussionTopics?.length) {
      return rec.suggestedDiscussionTopics;
    }
    return isVi
      ? [
        "Thầy/cô có thể định hướng phạm vi và phương pháp phù hợp nhất với giai đoạn hiện tại của nhóm không?",
        "Nhóm nên chuẩn bị tài liệu hoặc kết quả ban đầu ở mức độ nào trước buổi trao đổi đầu tiên?",
        "Tần suất phản hồi và hình thức làm việc phù hợp với lịch giảng dạy hiện tại của thầy/cô là gì?",
      ]
      : [
        "Which scope and methodological focus best fits our team's current stage?",
        "What draft materials or initial findings should we prepare before the first discussion?",
        "What feedback cadence and communication mode fit your current schedule?",
      ];
  }, [rec?.suggestedDiscussionTopics, isVi]);

  const authorizedIdentities = evidence.data?.identities ?? [];

  const handleCopyBrief = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBrief(true);
      toast.success(isVi ? "Đã sao chép phạm vi lời mời đề xuất." : "Copied suggested invitation scope.");
      window.setTimeout(() => setCopiedBrief(false), 2000);
    } catch {
      toast.error(isVi ? "Không thể sao chép tự động — hãy chọn và sao chép thủ công." : "Could not copy automatically.");
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent
        className="mentor-assessment-dialog max-h-[90dvh] overflow-hidden p-0"
        data-no-i18n
      >
        {/* Sticky Identity Header */}
        <DialogHeader className="mentor-assessment-header text-left">
          <div className="mentor-assessment-identity">
            <div className={`mentor-avatar ${avatarThemeClass}`} aria-hidden="true">
              {mentor.avatarUrl ? (
                <img src={mentor.avatarUrl} alt="" referrerPolicy="no-referrer" />
              ) : (
                initials
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <DialogTitle className="text-lg sm:text-xl font-bold leading-snug text-foreground">
                  {mentor.fullName}
                </DialogTitle>
                {Boolean(mentor.verifiedLecturer && !isDemo) && (
                  <span
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 whitespace-nowrap"
                    title={t("Verified Lecturer")}
                  >
                    <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("Verified Lecturer")}</span>
                  </span>
                )}
                {isDemo && (
                  <span className="inline-flex items-center rounded border border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                    {t("supervisor.demo")}
                  </span>
                )}
                <span className={`mentor-availability-inline ${isCapacityReached ? "is-full" : "is-open"}`}>
                  <span className="mentor-avail-dot" aria-hidden="true" />
                  <span>{availabilityLabel}</span>
                </span>
              </div>

              <DialogDescription className="text-sm leading-5 text-muted-foreground">
                {affiliationText || (isVi
                  ? "Đánh giá căn cứ học thuật và chuẩn bị trao đổi trước khi mời hướng dẫn."
                  : "Review academic evidence and prepare your discussion before inviting.")}
              </DialogDescription>

              {authorizedIdentities.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-2 pt-0.5 text-xs"
                  aria-label={isVi ? "Định danh học thuật liên kết" : "Linked academic identities"}
                >
                  {authorizedIdentities.map(id => {
                    const providerLabel = formatIdentityProvider(id.provider);
                    const orcidId = id.provider.toUpperCase() === "ORCID" ? extractOrcidId(id.href) : null;
                    return (
                      <a
                        key={`${id.provider}-${id.href}`}
                        href={id.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-medium text-foreground/85 hover:text-primary hover:underline"
                      >
                        {id.verified && (
                          <ShieldCheck
                            className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        )}
                        <span>{orcidId ? `${providerLabel}: ${orcidId}` : providerLabel}</span>
                        {id.verified && (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            ({isVi ? "Đã xác thực" : "Verified"})
                          </span>
                        )}
                        <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </DialogHeader>

        {/* Controlled Scroll Body: Two-Column Decision Workspace on Desktop (62% / 38%), Single Column on Mobile */}
        <div className="mentor-assessment-body">
          {evidence.isLoading ? (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" role="status" aria-label={t("Loading…")}>
              <div className="space-y-4">
                <Skeleton className="h-28 w-full rounded-lg" />
                <Skeleton className="h-36 w-full rounded-lg" />
              </div>
              <div className="space-y-4">
                <Skeleton className="h-28 w-full rounded-lg" />
                <Skeleton className="h-44 w-full rounded-lg" />
              </div>
            </div>
          ) : evidence.isError ? (
            <div role="alert" className="mentor-evidence-error-box">
              <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">
                  {isVi ? "Không thể tải chi tiết căn cứ đối chiếu lúc này." : "Could not load matching evidence right now."}
                </p>
                <p className="text-sm text-muted-foreground">
                  {isVi
                    ? "Bạn vẫn có thể xem hồ sơ học thuật công khai của giảng viên hoặc thử tải lại."
                    : "You can still inspect the lecturer's public academic profile or try loading again."}
                </p>
                <Button type="button" size="sm" variant="outline" onClick={() => void evidence.refetch()}>
                  {t("Try again")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="mentor-decision-grid">
              {/* LEFT COLUMN (~62%): Main Evidence Column (Research Needs + Publications + Declared Profile) */}
              <div className="mentor-decision-main">
                {/* 1. Research Needs Alignment (Flat divided rows — zero nested bordered cards) */}
                {rec && rec.needs.length > 0 && (
                  <section className="mentor-decision-section" aria-labelledby="assessment-needs-heading">
                    <div className="mentor-decision-section-head">
                      <h3 id="assessment-needs-heading" className="mentor-decision-section-title">
                        {isVi
                          ? `Đối chiếu theo nhu cầu nghiên cứu (${rec.needs.length})`
                          : `Alignment by Research Need (${rec.needs.length})`}
                      </h3>
                    </div>

                    <ul className="mentor-decision-needs-list">
                      {rec.needs.map(need => {
                        const relMeta = formatNeedRelationship(need.relationship, isVi);
                        const priorityLabel = isVi
                          ? NEED_PRIORITY_LABELS[need.priority].vi
                          : NEED_PRIORITY_LABELS[need.priority].en;
                        const linkedEvidence = resolveNeedEvidence(
                          need,
                          evidence.data?.evidenceItems,
                          publications,
                          isVi,
                        );
                        const needsClarification =
                          need.relationship === "NEEDS_DISCUSSION" ||
                          need.relationship === "INSUFFICIENT_INFORMATION";

                        return (
                          <li key={need.needId} className="mentor-decision-need-row">
                            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-baseline justify-between gap-x-4 gap-y-1">
                              <div className="min-w-0 flex-1">
                                <h4 className="text-[15px] font-semibold leading-6 text-foreground">
                                  {need.needTitle}
                                </h4>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0 text-xs">
                                <span className="text-muted-foreground">{priorityLabel}</span>
                                <span className="text-muted-foreground/40" aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                                  <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${relMeta.dotClass}`} aria-hidden="true" />
                                  <span>{relMeta.label}</span>
                                </span>
                              </div>
                            </div>

                            <p className="text-sm leading-6 text-foreground/80">{need.explanation}</p>

                            {linkedEvidence.length > 0 ? (
                              <ul className="mentor-decision-evidence-lines">
                                {linkedEvidence.map(ev => (
                                  <li key={ev.id} className="text-[13px] leading-5 text-foreground/90">
                                    {ev.href ? (
                                      <a
                                        href={ev.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-medium text-primary hover:underline inline-flex items-baseline gap-1"
                                      >
                                        <span>{ev.label}</span>
                                        <ExternalLink className="h-3 w-3 shrink-0 self-center" aria-hidden="true" />
                                      </a>
                                    ) : (
                                      <span className="font-medium text-foreground">{ev.label}</span>
                                    )}
                                    <span className="text-muted-foreground">
                                      {" · "}
                                      {ev.isPublication ? (
                                        <>
                                          {ev.detail ? `${ev.detail} · ` : ""}
                                          {ev.scopeLabel ?? ev.sourceLabel}
                                        </>
                                      ) : (
                                        <>
                                          {isVi ? "Nguồn: " : "Source: "}
                                          {ev.sourceLabel}
                                          {ev.detail ? ` (${ev.detail})` : ""}
                                        </>
                                      )}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            ) : needsClarification ? (
                              <p className="text-[13px] leading-5 text-amber-800/90 dark:text-amber-300/90">
                                {isVi
                                  ? "Chưa có căn cứ trực tiếp trong dữ liệu hiện có — cần xác nhận khi trao đổi."
                                  : "No direct evidence in available records — clarify during discussion."}
                              </p>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {/* 2. Academic Publication Evidence */}
                <section className="mentor-decision-section" aria-labelledby="assessment-pubs-heading">
                  <div className="mentor-decision-section-head">
                    <h3 id="assessment-pubs-heading" className="mentor-decision-section-title inline-flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                      <span>
                        {isVi
                          ? `Công trình nghiên cứu liên quan (${publications.length})`
                          : `Related Academic Publications (${publications.length})`}
                      </span>
                    </h3>
                  </div>

                  {hasPublications ? (
                    <ul className="mentor-decision-pub-list">
                      {publications.map((pub, idx) => {
                        const relatedNeeds = (pub.relatedNeedIds ?? [])
                          .map(id => needTitleById.get(id))
                          .filter((title): title is string => Boolean(title));
                        const metaParts = [
                          pub.authors?.length ? pub.authors.slice(0, 4).join(", ") : undefined,
                          pub.venue,
                          pub.year ? String(pub.year) : undefined,
                          pub.doi ? `DOI: ${pub.doi}` : undefined,
                        ].filter(Boolean);
                        const provenanceParts = [
                          formatPublicationProvider(pub.source, isVi),
                          formatPublicationScope(pub.evidenceScope, isVi),
                          formatPublicationAttribution(pub.attribution, isVi),
                        ].filter(Boolean);

                        return (
                          <li key={`${pub.title}-${idx}`} className="mentor-decision-pub-row">
                            {pub.href ? (
                              <a
                                href={pub.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-start gap-1.5 text-[14.5px] font-semibold leading-snug text-primary hover:underline"
                              >
                                <span>{pub.title}</span>
                                <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              </a>
                            ) : (
                              <p className="text-[14.5px] font-semibold leading-snug text-foreground">
                                {pub.title}
                              </p>
                            )}

                            {metaParts.length > 0 && (
                              <p className="text-[13px] leading-5 text-muted-foreground">
                                {metaParts.join(" · ")}
                              </p>
                            )}

                            <p className="text-xs leading-5 text-foreground/75">
                              {provenanceParts.join(" · ")}
                            </p>

                            {relatedNeeds.length > 0 && (
                              <p className="text-[13px] leading-5 text-foreground/85">
                                <span className="text-muted-foreground">
                                  {isVi ? "Liên quan nhu cầu: " : "Supports: "}
                                </span>
                                {relatedNeeds.join("; ")}
                              </p>
                            )}

                            {pub.explanation && (
                              <p className="text-[13.5px] leading-5 text-foreground/85">{pub.explanation}</p>
                            )}

                            {pub.evidenceExcerpt && (pub.evidenceScope === "ABSTRACT" || pub.evidenceScope === "FULLTEXT_EXCERPT") && (
                              <p className="mentor-assessment-excerpt">
                                &ldquo;{pub.evidenceExcerpt}&rdquo;
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm leading-6 text-muted-foreground">
                      {isVi
                        ? "Chưa có hồ sơ công bố đồng bộ trong dữ liệu hiện có. Việc thiếu dữ liệu công bố không phản ánh năng lực chuyên môn hay chất lượng hướng dẫn của giảng viên."
                        : "No synchronized publications matched in available records yet. Absence of linked publications does not indicate lack of expertise or mentoring quality."}
                    </p>
                  )}
                </section>

                {/* 3. Declared Profile Summary (Compact key-value lines, zero pill walls) */}
                {(declaredTopics.length > 0 || declaredMethods.length > 0 || declaredSupportScope.length > 0 || activityEvidence.length > 0) && (
                  <section className="mentor-decision-section" aria-labelledby="assessment-declared-heading">
                    <h3 id="assessment-declared-heading" className="mentor-decision-section-title">
                      {isVi ? "Thông tin tự khai trên hồ sơ" : "Self-Declared Profile Information"}
                    </h3>
                    <dl className="mentor-decision-kv-list">
                      {declaredTopics.length > 0 && (
                        <div>
                          <dt>{isVi ? "Chuyên môn" : "Expertise"}</dt>
                          <dd>{declaredTopics.join(" · ")}</dd>
                        </div>
                      )}
                      {declaredMethods.length > 0 && (
                        <div>
                          <dt>{isVi ? "Phương pháp" : "Methods"}</dt>
                          <dd>{declaredMethods.join(" · ")}</dd>
                        </div>
                      )}
                      {declaredSupportScope.length > 0 && (
                        <div>
                          <dt>{isVi ? "Phạm vi hỗ trợ" : "Support scope"}</dt>
                          <dd>{declaredSupportScope.join(" · ")}</dd>
                        </div>
                      )}
                      {activityEvidence.length > 0 && (
                        <div>
                          <dt>{isVi ? "Hoạt động LumiGap" : "LumiGap activity"}</dt>
                          <dd>{activityEvidence.map(item => item.detail || item.label).join(" · ")}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                )}
              </div>

              {/* RIGHT COLUMN (~38%): Decision, Uncertainties & AI Discussion Preparation Workspace */}
              <aside className="mentor-decision-side" aria-label={isVi ? "Quyết định và chuẩn bị trao đổi" : "Decision and preparation"}>
                {/* A. Practical Decision Context */}
                <section className="mentor-decision-panel space-y-2.5" aria-labelledby="decision-summary-heading">
                  <h3 id="decision-summary-heading" className="mentor-decision-side-title">
                    {isVi ? "Tổng hợp để quyết định" : "Decision Summary"}
                  </h3>

                  <div className="space-y-2 text-[13.5px] leading-5">
                    {alignedNeeds.length > 0 && (
                      <p className="text-foreground/90">
                        <strong className="font-semibold text-foreground">
                          {isVi ? "Có thể trao đổi trước: " : "Can discuss first: "}
                        </strong>
                        {alignedNeeds.map(n => n.needTitle).join("; ")}.
                      </p>
                    )}

                    {unresolvedNeeds.length > 0 && (
                      <p className="text-foreground/90">
                        <strong className="font-semibold text-foreground">
                          {isVi ? "Cần xác nhận thêm: " : "Still unresolved: "}
                        </strong>
                        {unresolvedNeeds.map(n => n.needTitle).join("; ")}.
                      </p>
                    )}

                    {alignedNeeds.length === 0 && unresolvedNeeds.length === 0 && rec?.primaryHeadline && (
                      <p className="text-foreground/90">{rec.primaryHeadline}</p>
                    )}

                    {rec?.complementaryNote && (
                      <p className="text-blue-700 dark:text-blue-300">{rec.complementaryNote}</p>
                    )}
                  </div>

                  {/* Material Uncertainties (Directly visible, never hidden) */}
                  {materialUncertainties.length > 0 && (
                    <div className="mentor-decision-uncertainties" aria-labelledby="decision-uncertainties-heading">
                      <h4 id="decision-uncertainties-heading" className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isVi ? "Điểm chưa rõ & giới hạn cần lưu ý" : "Open Uncertainties & Constraints"}</span>
                      </h4>
                      <ul className="space-y-1 text-[13px] leading-5 text-foreground/85 list-disc pl-4">
                        {materialUncertainties.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                {/* B. AI-Assisted Discussion Preparation Workspace */}
                <section className="mentor-decision-panel space-y-3.5" aria-labelledby="decision-prep-heading">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <h3 id="decision-prep-heading" className="mentor-decision-side-title inline-flex items-center gap-1.5">
                        <ClipboardCheck className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                        <span>{isVi ? "Chuẩn bị trao đổi với mentor" : "Mentor Discussion Preparation"}</span>
                      </h3>
                      <p className="text-xs leading-5 text-muted-foreground">
                        {isVi
                          ? "Không bắt buộc dùng AI trước khi mời. Khi cần, AI giúp chuyển căn cứ hiện có thành tài liệu chuẩn bị và câu hỏi cụ thể."
                          : "Optional — use AI to turn available evidence into concrete meeting prep and discussion questions."}
                      </p>
                    </div>
                  </div>

                  {evidence.data?.canGenerateAiExplanation !== false ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={aiPlan ? "outline" : "secondary"}
                      className="h-9 w-full justify-center gap-2 text-[13px] font-medium"
                      disabled={explainMutation.isPending}
                      onClick={() => explainMutation.mutate()}
                    >
                      {explainMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                      )}
                      <span>
                        {explainMutation.isPending
                          ? (isVi ? "Đang lập kế hoạch chuẩn bị…" : "Generating preparation plan…")
                          : aiPlan
                            ? (isVi ? "Cập nhật kế hoạch trao đổi với AI" : "Refresh AI discussion plan")
                            : (isVi ? "Chuẩn bị trao đổi với AI" : "Plan discussion with AI")}
                      </span>
                    </Button>
                  ) : (
                    <p className="text-xs leading-5 text-muted-foreground">
                      {evidence.data.aiExplanationDisabledReason ??
                        (isVi
                          ? "Chính sách AI của dự án đang tắt. Bạn vẫn có thể sử dụng câu hỏi gợi ý bên dưới."
                          : "Project AI policy disables AI generation. Use the baseline questions below.")}
                    </p>
                  )}

                  {explainMutation.isError && (
                    <p role="alert" className="text-xs leading-5 text-amber-800 dark:text-amber-300">
                      {isVi
                        ? "Không thể tạo kế hoạch chuẩn bị bằng AI lúc này. Bạn vẫn có thể dùng câu hỏi gợi ý bên dưới và gửi lời mời bình thường."
                        : "Could not generate an AI preparation plan right now. Baseline questions below remain available."}
                    </p>
                  )}

                  {aiPlan ? (
                    <div className="mentor-prep-workspace space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11.5px] text-muted-foreground border-b border-border/70 pb-2">
                        <span className="font-medium text-foreground/85">
                          {aiPlan.source === "AI_VALIDATED"
                            ? (isVi ? "Gợi ý chuẩn bị có hỗ trợ AI (đã kiểm định căn cứ)" : "AI-assisted preparation (evidence-checked)")
                            : (isVi ? "Kế hoạch chuẩn bị từ dữ liệu hệ thống" : "Deterministic preparation plan")}
                        </span>
                        <span>{isVi ? "Chỉ mang tính đề xuất" : "Provisional suggestions"}</span>
                      </div>

                      {aiPlan.fallbackReason && (
                        <p role="status" className="text-xs leading-5 text-amber-800 dark:text-amber-300">
                          {aiPlan.fallbackReason}
                        </p>
                      )}

                      {/* 1. Hướng trao đổi */}
                      <div className="space-y-1">
                        <h4 className="mentor-prep-heading">
                          {isVi ? "1. Hướng trao đổi" : "1. Collaboration approach"}
                        </h4>
                        <p className="text-[13.5px] leading-5 text-foreground/90">
                          {aiPlan.collaborationApproach?.text ?? aiPlan.summary}
                        </p>
                      </div>

                      {/* 2. Nội dung có thể đề nghị hỗ trợ */}
                      {aiPlan.proposedSupportRequests && aiPlan.proposedSupportRequests.length > 0 && (
                        <div className="space-y-1.5">
                          <h4 className="mentor-prep-heading">
                            {isVi ? "2. Nội dung có thể đề nghị hỗ trợ" : "2. Proposed support requests"}
                          </h4>
                          <ul className="space-y-2">
                            {aiPlan.proposedSupportRequests.map((item, idx) => (
                              <li key={`${item.needId}-${idx}`} className="mentor-prep-item">
                                <p className="text-[13.5px] leading-5 text-foreground/90">{item.requestedSupport}</p>
                                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                                  {needTitleById.get(item.needId) ? `${needTitleById.get(item.needId)} · ` : ""}
                                  {isVi ? "Đề xuất — cần giảng viên xác nhận" : "Proposal — confirm with lecturer"}
                                </p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* 3. Tài liệu cần chuẩn bị */}
                      {aiPlan.preparationItems && aiPlan.preparationItems.length > 0 && (
                        <div className="space-y-1.5">
                          <h4 className="mentor-prep-heading">
                            {isVi ? "3. Tài liệu cần chuẩn bị" : "3. Preparation checklist"}
                          </h4>
                          <ul className="space-y-2">
                            {aiPlan.preparationItems.map((item, idx) => (
                              <li key={idx} className="mentor-prep-item">
                                <p className="text-[13.5px] font-medium leading-5 text-foreground">{item.artifact}</p>
                                <p className="text-xs leading-5 text-muted-foreground mt-0.5">{item.purpose}</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* 4. Câu hỏi cần xác nhận */}
                      {(aiPlan.criticalQuestions?.length || aiPlan.discussionQuestions.length > 0) && (
                        <div className="space-y-1.5">
                          <h4 className="mentor-prep-heading">
                            {isVi ? "4. Câu hỏi cần xác nhận" : "4. Critical discussion questions"}
                          </h4>
                          <ol className="space-y-2 list-decimal pl-4 text-[13.5px] leading-5 text-foreground/90">
                            {aiPlan.criticalQuestions?.length
                              ? aiPlan.criticalQuestions.map((q, idx) => (
                                  <li key={idx}>
                                    <p className="text-foreground/90">{q.question}</p>
                                    {q.reason && (
                                      <p className="text-xs text-muted-foreground mt-0.5">{q.reason}</p>
                                    )}
                                  </li>
                                ))
                              : aiPlan.discussionQuestions.map((q, idx) => <li key={idx}>{q}</li>)}
                          </ol>
                        </div>
                      )}

                      {/* 5. Phạm vi lời mời đề xuất */}
                      {aiPlan.invitationBrief && (
                        <div className="space-y-2 border-t border-border/70 pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="mentor-prep-heading">
                              {isVi ? "5. Phạm vi lời mời đề xuất" : "5. Draft invitation brief"}
                            </h4>
                            <span className="text-[11px] text-muted-foreground">
                              {isVi ? "Có thể chỉnh sửa trước khi gửi" : "Editable draft"}
                            </span>
                          </div>
                          <p className="rounded-lg border border-border/80 bg-background p-3 text-[13px] leading-5 text-foreground/90">
                            {aiPlan.invitationBrief.text}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 gap-1.5 text-xs"
                              onClick={() => void handleCopyBrief(aiPlan.invitationBrief!.text)}
                            >
                              {copiedBrief ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                              <span>{copiedBrief ? (isVi ? "Đã sao chép" : "Copied") : (isVi ? "Sao chép" : "Copy")}</span>
                            </Button>
                            {canDirectlyInvite && onInvite && (
                              <Button
                                type="button"
                                size="sm"
                                className="h-8 gap-1.5 text-xs"
                                onClick={() => {
                                  const draft = aiPlan.invitationBrief!.text;
                                  onClose();
                                  onInvite(mentor, draft);
                                }}
                              >
                                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{isVi ? "Dùng làm nháp lời mời" : "Use in invitation draft"}</span>
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 border-t border-border/60 pt-3">
                      <h4 className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground/85">
                        <HelpCircle className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>{isVi ? "Câu hỏi gợi ý trao đổi trước khi mời" : "Baseline questions before inviting"}</span>
                      </h4>
                      <ol className="space-y-1.5 text-[13.5px] leading-5 text-foreground/90 list-decimal pl-4">
                        {baselineQuestions.map((question, idx) => (
                          <li key={idx}>{question}</li>
                        ))}
                      </ol>
                      <p className="text-xs leading-5 text-muted-foreground">
                        {isVi
                          ? "Phạm vi phản hồi, tần suất gặp gỡ và vai trò hướng dẫn chỉ có hiệu lực sau khi cả hai bên trao đổi và xác nhận."
                          : "Feedback scope, cadence, and role only take effect after mutual discussion and confirmation."}
                      </p>
                    </div>
                  )}
                </section>
              </aside>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="mentor-assessment-footer">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 px-3 gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground"
            asChild
          >
            <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(mentor._id)}`}>
              <span>{isVi ? "Hồ sơ học thuật" : t("View profile")}</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            {isCapacityReached && (
              <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
                {isVi ? "Giảng viên đã đủ chỉ tiêu hướng dẫn" : "Lecturer has reached capacity"}
              </span>
            )}
            <Button type="button" variant="outline" size="sm" className="h-9 px-4 text-[13px]" onClick={onClose}>
              {t("Close")}
            </Button>
            {canDirectlyInvite && onInvite && (
              <Button
                type="button"
                size="sm"
                className="h-9 px-4 gap-1.5 text-[13px] font-medium"
                onClick={() => {
                  onClose();
                  onInvite(mentor);
                }}
              >
                <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{isVi ? "Mời giảng viên hướng dẫn" : t("supervisor.invite")}</span>
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
