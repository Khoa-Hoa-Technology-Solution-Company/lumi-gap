import { ProfileReportMenu } from "@/features/academic-profile/components/profile-report-menu";
import { localizedAcademicTitle } from "@/features/academic-profile/utils/academic-identity-presentation";
import { Link } from "react-router-dom";
import type { AvailableMentor, MentorNeedCoverageItem } from "@trend/shared-types";
import {
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  ExternalLink,
  FileSearch,
  MoreHorizontal,
  Scale,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { AcademicVerificationBadge } from "@/features/academic-profile/components/academic-verification-badge";
import {
  comparisonAvailability,
  comparisonAvailabilityLabel,
  comparisonCanInvite,
  comparisonCondition,
  comparisonSafeHref,
} from "./mentor-comparison-model";
import {
  deduplicateStrings,
  formatPublicationScope,
  formatSupportType,
  getAvatarThemeClass,
  getLecturerInitials,
  isDemoLecturer,
} from "./mentor-recommendation-helpers";

interface MentorCandidateCardProps {
  mentor: AvailableMentor;
  canInvite: boolean;
  disabled: boolean;
  editingPreferences: boolean;
  isFetching: boolean;
  isAlreadySuggested: boolean;
  isCompared?: boolean;
  compareDisabled?: boolean;
  isShortlisted?: boolean;
  shortlistFull?: boolean;
  shortlistBusy?: boolean;
  onToggleCompare?: (mentor: AvailableMentor) => void;
  onToggleShortlist?: (mentor: AvailableMentor) => void;
  onViewEvidence: (mentor: AvailableMentor) => void;
  onInviteOrSuggest: (mentor: AvailableMentor) => void;
  onOpenExistingRequest: (requestId: string) => void;
}

const VI_TAXONOMY_LABELS: Record<string, string> = {
  "software": "Kỹ thuật phần mềm",
  "software engineering": "Kỹ thuật phần mềm",
  "artificial intelligence": "Trí tuệ nhân tạo",
  "education": "Giáo dục",
  "computer science": "Khoa học máy tính",
  "data science": "Khoa học dữ liệu",
  "information systems": "Hệ thống thông tin",
  "cybersecurity": "An ninh mạng",
  "computer networks and communications": "Mạng máy tính & An ninh mạng",
  "business and management": "Kinh doanh & Quản trị",
  "business, management and accounting": "Kinh doanh & Quản trị",
};

export function localizeTaxonomyLabel(name: string, isVi: boolean): string {
  if (!isVi) return name === "Software" ? "Software Engineering" : name;
  return VI_TAXONOMY_LABELS[name.trim().toLowerCase()] ?? name;
}

function summarizeNeedsFit(
  needs: MentorNeedCoverageItem[],
  isVi: boolean,
): { lead: string; matchedTitle?: string; extraMatched?: number; tail?: string; tone: "aligned" | "clarify" | "neutral" } | null {
  if (!needs.length) return null;
  const total = needs.length;
  const priorityRank = { ESSENTIAL: 0, IMPORTANT: 1, OPTIONAL: 2 } as const;
  const relRank = { LECTURER_CONFIRMED: 0, RELATED_EVIDENCE: 1, DECLARED_SUPPORT: 2, NEEDS_DISCUSSION: 3, INSUFFICIENT_INFORMATION: 4 } as const;
  const alignedNeeds = needs
    .filter(n =>
      n.relationship === "LECTURER_CONFIRMED" ||
      n.relationship === "RELATED_EVIDENCE" ||
      n.relationship === "DECLARED_SUPPORT",
    )
    .sort((a, b) => (priorityRank[a.priority] - priorityRank[b.priority]) || (relRank[a.relationship] - relRank[b.relationship]));
  const discuss = needs.filter(n => n.relationship === "NEEDS_DISCUSSION").length;
  const insufficient = needs.filter(n => n.relationship === "INSUFFICIENT_INFORMATION").length;

  if (alignedNeeds.length > 0) {
    const tail = discuss > 0
      ? (isVi ? `${discuss} cần trao đổi` : `${discuss} to discuss`)
      : insufficient > 0
        ? (isVi ? `${insufficient} chưa đủ thông tin` : `${insufficient} needs more info`)
        : undefined;
    return {
      lead: isVi ? `Đáp ứng ${alignedNeeds.length}/${total} nhu cầu` : `Covers ${alignedNeeds.length}/${total} needs`,
      matchedTitle: alignedNeeds[0]?.needTitle,
      extraMatched: Math.max(0, alignedNeeds.length - 1),
      tail,
      tone: "aligned",
    };
  }

  if (discuss > 0) {
    return {
      lead: isVi ? `${discuss}/${total} nhu cầu cần trao đổi thêm` : `${discuss}/${total} needs to discuss`,
      tone: "clarify",
    };
  }

  return {
    lead: isVi ? `Chưa đủ thông tin đối chiếu (${total} nhu cầu)` : `Insufficient info (${total} needs)`,
    tone: "neutral",
  };
}

export function MentorCandidateCard({
  mentor,
  canInvite,
  disabled,
  editingPreferences,
  isFetching,
  isAlreadySuggested,
  isCompared = false,
  compareDisabled = false,
  isShortlisted = false,
  shortlistFull = false,
  shortlistBusy = false,
  onToggleCompare,
  onToggleShortlist,
  onViewEvidence,
  onInviteOrSuggest,
  onOpenExistingRequest,
}: MentorCandidateCardProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";

  const initials = getLecturerInitials(mentor.fullName);
  const avatarThemeClass = getAvatarThemeClass(mentor._id || mentor.fullName || "");
  const isDemo = isDemoLecturer(mentor);
  const rec = mentor.academicRelevance ? undefined : mentor.recommendation;
  const availabilityState =
    rec || mentor.acceptingMentorships !== undefined || mentor.capacityReached || mentor.inCooldown || mentor.mentorshipStatus || mentor.verifiedLecturer === false
      ? comparisonAvailability(mentor)
      : "ACCEPTING";
  const isCapacityReached = availabilityState === "CAPACITY_REACHED";
  const mentorAcceptingInvite =
    rec || mentor.acceptingMentorships !== undefined || mentor.capacityReached || mentor.inCooldown || mentor.mentorshipStatus || mentor.verifiedLecturer === false
      ? comparisonCanInvite(mentor, true)
      : true;
  const canDirectlyInvite =
    !disabled &&
    !editingPreferences &&
    !isFetching &&
    mentorAcceptingInvite;
  const inviteDisabled = canInvite
    ? !canDirectlyInvite
    : disabled || editingPreferences || isFetching || !mentorAcceptingInvite || isAlreadySuggested;

  const primaryActionLabel = isCapacityReached
    ? (isVi ? "Đã đủ chỉ tiêu" : "Capacity full")
    : availabilityState === "PENDING_REQUEST"
      ? t("supervisor.pending")
      : availabilityState === "ACTIVE_MENTOR"
        ? t("supervisor.active")
        : availabilityState !== "ACCEPTING"
          ? comparisonAvailabilityLabel(availabilityState, isVi)
          : canInvite
            ? t("supervisor.invite")
            : isAlreadySuggested
              ? (isVi ? "Đã đề xuất" : "Suggested")
              : t("Suggest Mentor");

  const activeCount = mentor.activeProjectCount ?? rec?.eligibility.activeProjectCount;
  const maxCount = mentor.maxActiveProjects ?? rec?.eligibility.maxActiveProjects;
  const remainingSlots = rec?.eligibility.remainingSlots ?? mentor.remainingSlots;

  const cooldownUntilLabel = (() => {
    if (!mentor.cooldownUntil) return undefined;
    const d = new Date(mentor.cooldownUntil);
    if (Number.isNaN(d.getTime())) return undefined;
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    return d.toLocaleString(isVi ? "vi-VN" : "en-US", sameDay
      ? { hour: "2-digit", minute: "2-digit" }
      : { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
  })();

  const availabilityText = isCapacityReached
    ? (maxCount !== null && maxCount !== undefined
        ? (isVi
            ? `Đã đủ chỉ tiêu (${activeCount ?? 0}/${maxCount})`
            : `Capacity reached (${activeCount ?? 0}/${maxCount})`)
        : comparisonAvailabilityLabel("CAPACITY_REACHED", isVi))
    : availabilityState === "COOLDOWN"
      ? (cooldownUntilLabel
          ? (isVi ? `Chờ mời lại sau ${cooldownUntilLabel}` : `Available after ${cooldownUntilLabel}`)
          : comparisonAvailabilityLabel("COOLDOWN", isVi))
      : availabilityState !== "ACCEPTING"
        ? comparisonAvailabilityLabel(availabilityState, isVi)
        : remainingSlots !== null && remainingSlots !== undefined
          ? (isVi ? `Đang nhận nhóm · còn ${remainingSlots} suất` : `Accepting teams · ${remainingSlots} left`)
          : t("supervisor.accepting");

  const disabledInviteReason = inviteDisabled
    ? isCapacityReached
      ? (isVi ? "Giảng viên hiện đã đủ chỉ tiêu nên chưa thể nhận lời mời mới." : "This lecturer has reached capacity and cannot accept new invitations right now.")
      : availabilityState === "COOLDOWN"
        ? (cooldownUntilLabel
            ? (isVi
                ? `Lời mời trước vừa bị từ chối hoặc thu hồi. Nhóm có thể gửi lại sau ${cooldownUntilLabel}.`
                : `A recent invitation was declined or withdrawn. Your team can re-invite after ${cooldownUntilLabel}.`)
            : (isVi
                ? "Lời mời trước vừa bị từ chối hoặc thu hồi; cần chờ hết thời gian chờ trước khi gửi lại."
                : "A recent invitation was declined or withdrawn; please wait until the cooldown ends."))
        : availabilityState === "PENDING_REQUEST"
        ? (isVi ? "Đã có lời mời hoặc đề nghị hướng dẫn đang chờ phản hồi." : "An invitation or proposal is already awaiting a response.")
        : availabilityState === "ACTIVE_MENTOR"
          ? (isVi ? "Giảng viên hiện đang hướng dẫn nhóm nghiên cứu này." : "This lecturer is already mentoring this project.")
          : availabilityState !== "ACCEPTING"
            ? comparisonAvailabilityLabel(availabilityState, isVi)
            : editingPreferences
              ? t("Save or cancel your preference changes before choosing a lecturer.")
              : disabled
                ? t("The project has reached its mentor or pending request limit.")
                : undefined
    : undefined;

  const needsFit = rec?.needs?.length ? summarizeNeedsFit(rec.needs, isVi) : null;
  const academicRelevance = mentor.academicRelevance;
  const academicMatchLabel = academicRelevance
    ? academicRelevance.relevanceClass === "DIRECTLY_RELATED"
      ? (isVi ? "Khớp chủ đề" : "Topic match")
      : academicRelevance.relevanceClass === "CLOSELY_RELATED"
        ? (isVi ? "Chung chuyên ngành" : "Shared subfield")
        : academicRelevance.relevanceClass === "SAME_FIELD"
          ? (isVi ? "Cùng lĩnh vực" : "Same field")
          : (isVi ? "Chưa đủ căn cứ đối chiếu" : "No clear taxonomy match")
    : undefined;
  const academicMatchDetail = academicRelevance
    ? academicRelevance.relevanceClass === "DIRECTLY_RELATED"
      ? academicRelevance.matchedTopics.map(topic => localizeTaxonomyLabel(topic.name, isVi)).join(" · ")
      : academicRelevance.relevanceClass === "CLOSELY_RELATED"
        ? academicRelevance.matchedSubfields.map(item => localizeTaxonomyLabel(item.name, isVi)).join(" · ") || academicRelevance.matchedTopics.map(topic => localizeTaxonomyLabel(topic.name, isVi)).join(" · ")
        : academicRelevance.matchedFields.map(field => {
            const kind = field.matchType === "PRIMARY_FIELD_MATCH"
              ? (isVi ? "Chính" : "Primary")
              : (isVi ? "Liên quan" : "Related");
            return `${kind}: ${localizeTaxonomyLabel(field.name, isVi)}`;
          }).join(" · ")
    : "";
  const hasLinkedTopicEvidence = Boolean(academicRelevance?.matchedTopics.some(topic => topic.sources.includes("LINKED_PUBLICATION")));
  const allPubs = mentor.representativePublications ?? [];
  const topPub = allPubs[0];
  const extraPubCount = Math.max(0, allPubs.length - 1);

  const declaredSupportLabels = deduplicateStrings(
    (mentor.supportTypes ?? []).map(type => formatSupportType(type, isVi)),
  );
  const matchedTermSet = new Set(
    [
      ...(mentor.matchedTerms ?? []),
      ...(mentor.matchExplanation?.topics ?? []),
      ...(mentor.matchExplanation?.subfields ?? []),
      ...(mentor.matchExplanation?.fields ?? []),
      ...(mentor.matchExplanation?.skills ?? []),
    ]
      .map(term => term.trim().toLocaleLowerCase("vi-VN"))
      .filter(Boolean),
  );
  const expertiseTerms = deduplicateStrings([
    ...(mentor.matchedTerms ?? []),
    ...(mentor.expertiseAreas ?? []),
    ...(mentor.researchSpecializations ?? []),
    ...(mentor.skills ?? []),
    ...(mentor.researchMethods ?? []),
  ]);
  const primaryChipSource = expertiseTerms.length > 0 ? expertiseTerms : declaredSupportLabels;
  const visibleChips = primaryChipSource.slice(0, 4);
  const extraChipCount = Math.max(0, primaryChipSource.length - visibleChips.length);
  const showSeparateSupportLine = expertiseTerms.length > 0 && declaredSupportLabels.length > 0;
  const visibleSupportText = declaredSupportLabels.slice(0, 3).join(", ")
    + (declaredSupportLabels.length > 3 ? ` (+${declaredSupportLabels.length - 3})` : "");

  const conditionParts = [
    comparisonCondition(mentor.expectedFrequency, isVi),
    comparisonCondition(mentor.communicationMode, isVi),
    comparisonCondition(mentor.expectedDuration, isVi),
  ].filter((part): part is string => Boolean(part));

  const affiliationParts = [
    localizedAcademicTitle(mentor.positionTitle, t),
    mentor.institutionName,
    mentor.sameInstitution ? (isVi ? "Cùng đơn vị" : "Same institution") : undefined,
  ].filter(Boolean);

  const hasOverflowActions = Boolean(onToggleCompare || (canInvite && onToggleShortlist));
  const shortlistDisabled = shortlistBusy || (!isShortlisted && (shortlistFull || !mentorAcceptingInvite || editingPreferences));

  return (
    <article className={`mentor-result mentor-card ${isCompared ? "is-compared" : ""}`}>
      {/* A. Identity Header + Availability */}
      <div className="mentor-card-header">
        <div className="mentor-card-identity">
          <div className={`mentor-avatar ${avatarThemeClass}`} aria-hidden="true">
            <AvatarImage src={mentor.avatarUrl} fallback={initials} />
          </div>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="mentor-card-name-row">
              <Link
                target="_blank"
                rel="noopener noreferrer"
                to={`/academics/${encodeURIComponent(mentor._id)}`}
                className="mentor-card-name-link"
              >
                {mentor.fullName}
              </Link>
              {Boolean(mentor.verifiedLecturer && !isDemo) && (
                <AcademicVerificationBadge scopes={[{ kind: "position", value: "Lecturer" }]} compact />
              )}
              {isDemo && (
                <span className="mentor-demo-tag">
                  {t("supervisor.demo")}
                </span>
              )}
              {isAlreadySuggested && (
                <span className="mentor-suggested-tag">
                  {canInvite ? (isVi ? "Thành viên đề xuất" : "Suggested by member") : (isVi ? "Đã đề xuất" : "Suggested")}
                </span>
              )}
            </div>

            {affiliationParts.length > 0 && (
              <p className="mentor-card-affiliation">{affiliationParts.join(" · ")}</p>
            )}
          </div>
        </div>

        <div className="mentor-card-status">
          <span className={`mentor-availability-pill ${availabilityState === "ACCEPTING" ? "is-open" : "is-full"}`}>
            <span className="mentor-avail-dot" aria-hidden="true" />
            <span>{availabilityText}</span>
          </span>
          <span className="mentor-card-report-trigger">
            <ProfileReportMenu targetUserId={mentor._id} targetName={mentor.fullName} />
          </span>
        </div>
      </div>

      {/* B & C. Aligned Body: Needs Alignment + Expertise + Support + Provenance */}
      <div className="mentor-card-body">
        {academicRelevance && (
          <div
            className={`mentor-card-fit-summary ${academicRelevance.relevanceClass === "INSUFFICIENT_EVIDENCE" ? "is-neutral" : "is-aligned"}`}
            aria-label={t("Taxonomy evidence")}
          >
            <span className="mentor-card-fit-lead">{academicMatchLabel}</span>
            {academicMatchDetail && <span className="mentor-card-fit-matched">{academicMatchDetail}</span>}
          </div>
        )}
        {needsFit && (
          <div
            className={`mentor-card-fit-summary is-${needsFit.tone}`}
            aria-label={isVi ? "Đối chiếu với nhu cầu nghiên cứu" : "Research needs alignment"}
          >
            <span className="mentor-card-fit-dot" aria-hidden="true" />
            <span className="mentor-card-fit-lead">
              {needsFit.lead}{needsFit.matchedTitle ? ":" : ""}
            </span>
            {needsFit.matchedTitle && (
              <span className="mentor-card-fit-matched">
                {needsFit.matchedTitle}
                {needsFit.extraMatched ? ` (+${needsFit.extraMatched})` : ""}
              </span>
            )}
            {needsFit.tail && (
              <>
                <span aria-hidden="true" className="opacity-40">·</span>
                <span className="mentor-card-fit-tail">{needsFit.tail}</span>
              </>
            )}
            {rec?.complementaryNote && (
              <>
                <span aria-hidden="true" className="opacity-40">·</span>
                <span className="mentor-card-fit-tail">{rec.complementaryNote}</span>
              </>
            )}
          </div>
        )}

        <div className="mentor-card-evidence-bar">
          {visibleChips.length > 0 && (
            <div className="mentor-card-chips" aria-label={isVi ? "Chuyên môn & lĩnh vực" : "Expertise & areas"}>
              {visibleChips.map(label => {
                const isMatched = matchedTermSet.has(label.trim().toLocaleLowerCase("vi-VN"));
                return (
                  <span key={label} className={`mentor-card-chip ${isMatched ? "is-matched" : ""}`}>
                    {label}
                  </span>
                );
              })}
              {extraChipCount > 0 && (
                <span className="mentor-card-chip mentor-card-chip-more">+{extraChipCount}</span>
              )}
            </div>
          )}

          {showSeparateSupportLine && (
            <p className="mentor-card-support-line">
              <span className="mentor-card-support-label">{academicRelevance ? (isVi ? "Hỗ trợ tự khai:" : "Declared support:") : (isVi ? "Hỗ trợ:" : "Support:")}</span>{" "}
              <span className="mentor-card-support-value">{visibleSupportText}</span>
              {academicRelevance && <span className="text-xs text-muted-foreground"> · {isVi ? "chưa xác nhận cho dự án này" : "not confirmed for this project"}</span>}
            </p>
          )}

          {topPub ? (
            <div className="space-y-2">
              <div className="mentor-card-pub-line" aria-label={isVi ? "Công trình tiêu biểu liên quan" : "Representative related publication"}>
                <span className="mentor-card-pub-icon" aria-hidden="true">
                  <BookOpen className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  {comparisonSafeHref(topPub.href) ? (
                    <a
                      href={comparisonSafeHref(topPub.href)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-baseline gap-1 text-[13px] font-medium leading-5 text-foreground hover:text-primary hover:underline"
                    >
                      <span className="line-clamp-1">{topPub.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
                    </a>
                  ) : (
                    <p className="line-clamp-1 text-[13px] font-medium leading-5 text-foreground">{topPub.title}</p>
                  )}
                  <p className="text-xs leading-5 text-muted-foreground">
                    {[
                      topPub.venue,
                      topPub.year ? String(topPub.year) : undefined,
                      formatPublicationScope(topPub.evidenceScope, isVi),
                      extraPubCount > 0 ? (isVi ? `+${extraPubCount} công trình khác` : `+${extraPubCount} more`) : undefined,
                    ].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </div>
              {conditionParts.length > 0 && (
                <p className="mentor-card-provenance">
                  <span>{conditionParts.join(" · ")}</span>
                </p>
              )}
            </div>
          ) : (
            <p className="mentor-card-provenance">
              {[
                ...conditionParts,
                ...(academicRelevance
                  ? [
                      isVi ? "Thông tin chuyên môn do giảng viên khai báo" : "Lecturer-declared expertise",
                      hasLinkedTopicEvidence
                        ? (isVi ? "Chủ đề trong công trình gắn với danh tính xác minh" : "Topic in identity-linked work")
                        : (isVi ? "Chưa có chủ đề công trình khớp" : "No matching linked publication topics"),
                    ]
                  : [isVi ? "Hồ sơ tự khai" : "Self-declared profile", isVi ? "Chưa có công trình liên kết" : "No linked publications yet"]),
              ].join(" · ")}
            </p>
          )}
        </div>

        {/* Incoming Proposal Notice */}
        {mentor.pendingRequestDirection === "LECTURER_TO_PROJECT" && mentor.pendingRequestId && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-[13px] text-amber-900 dark:text-amber-200"
          >
            <span>
              {isVi
                ? "Giảng viên này đã gửi đề nghị hướng dẫn cho nhóm của bạn."
                : "This lecturer has already sent a mentorship proposal to your team."}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs shrink-0"
              onClick={() => onOpenExistingRequest(mentor.pendingRequestId!)}
            >
              {isVi ? "Xem đề nghị" : "View proposal"}
            </Button>
          </div>
        )}
      </div>

      {/* D. Clean Footer: View Details + Overflow (Compare / Save) + Invite CTA */}
      <div className="mentor-card-footer">
        <div className="mentor-card-secondary-links">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mentor-card-assess-btn"
            onClick={() => onViewEvidence(mentor)}
          >
            <FileSearch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isVi ? "Xem chi tiết" : "View details"}</span>
          </Button>

          {hasOverflowActions && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant={isCompared || isShortlisted ? "secondary" : "outline"}
                  size="icon"
                  className={`mentor-card-more-btn ${isCompared || isShortlisted ? "is-active" : ""}`}
                  aria-label={isVi ? `Tùy chọn khác cho ${mentor.fullName}` : `More options for ${mentor.fullName}`}
                  title={isVi ? "So sánh & lưu cân nhắc" : "Compare & save"}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                {onToggleCompare && (
                  <DropdownMenuItem
                    disabled={compareDisabled && !isCompared}
                    onSelect={() => onToggleCompare(mentor)}
                  >
                    {isCompared ? <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> : <Scale className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                    <span>{isVi ? (isCompared ? "Bỏ khỏi so sánh" : "Chọn so sánh") : (isCompared ? "Remove from comparison" : "Select to compare")}</span>
                  </DropdownMenuItem>
                )}
                {canInvite && onToggleShortlist && (
                  <DropdownMenuItem
                    disabled={shortlistDisabled}
                    onSelect={() => onToggleShortlist(mentor)}
                  >
                    {isShortlisted ? <BookmarkCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> : <Bookmark className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                    <span>{isVi ? (isShortlisted ? "Bỏ khỏi danh sách đã lưu" : "Lưu cân nhắc") : (isShortlisted ? "Remove from saved" : "Save to shortlist")}</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {(isCompared || isShortlisted) && (
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-primary">
              {isCompared && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5">
                  <Scale className="h-3 w-3" aria-hidden="true" />
                  {isVi ? "Đang so sánh" : "Comparing"}
                </span>
              )}
              {isShortlisted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5">
                  <BookmarkCheck className="h-3 w-3" aria-hidden="true" />
                  {isVi ? "Đã lưu" : "Saved"}
                </span>
              )}
            </div>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant={inviteDisabled ? "secondary" : "default"}
          className={`mentor-card-invite-btn ${inviteDisabled ? "is-disabled" : "mentor-primary-cta"}`}
          disabled={inviteDisabled}
          title={disabledInviteReason}
          onClick={() => onInviteOrSuggest(mentor)}
        >
          {!inviteDisabled && <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span>{primaryActionLabel}</span>
        </Button>
      </div>
    </article>
  );
}
