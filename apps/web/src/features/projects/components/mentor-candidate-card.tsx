import { Link } from "react-router-dom";
import type { AvailableMentor } from "@trend/shared-types";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ExternalLink,
  FileSearch,
  Scale,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { AcademicVerificationBadge } from "@/features/academic-profile/components/academic-verification-badge";
import {
  deduplicateStrings,
  formatNeedRelationship,
  formatPublicationAttribution,
  formatPublicationScope,
  formatSupportType,
  getAvatarThemeClass,
  getLecturerInitials,
  groupNeedsByRelationship,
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
  onToggleCompare?: (mentor: AvailableMentor) => void;
  onViewEvidence: (mentor: AvailableMentor) => void;
  onInviteOrSuggest: (mentor: AvailableMentor) => void;
  onOpenExistingRequest: (requestId: string) => void;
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
  onToggleCompare,
  onViewEvidence,
  onInviteOrSuggest,
  onOpenExistingRequest,
}: MentorCandidateCardProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";

  const initials = getLecturerInitials(mentor.fullName);
  const avatarThemeClass = getAvatarThemeClass(mentor._id || mentor.fullName || "");
  const isDemo = isDemoLecturer(mentor);
  const rec = mentor.recommendation;
  const isCapacityReached = Boolean(
    mentor.capacityReached || rec?.eligibility.currentAvailability === "CAPACITY_REACHED",
  );
  const canDirectlyInvite =
    !disabled &&
    !editingPreferences &&
    !isFetching &&
    !mentor.mentorshipStatus &&
    !isCapacityReached &&
    (rec ? rec.eligibility.canInvite : true);
  const inviteDisabled = canInvite
    ? !canDirectlyInvite
    : disabled || editingPreferences || isFetching || Boolean(mentor.mentorshipStatus) || isCapacityReached || isAlreadySuggested;

  const primaryActionLabel = isCapacityReached
    ? (isVi ? "Đã đủ chỉ tiêu" : "Capacity full")
    : mentor.mentorshipStatus === "PENDING"
      ? t("supervisor.pending")
      : mentor.mentorshipStatus === "ACTIVE"
        ? t("supervisor.active")
        : canInvite
          ? t("supervisor.invite")
          : isAlreadySuggested
            ? (isVi ? "Đã đề xuất" : "Suggested")
            : t("Suggest Mentor");

  const availabilityText = isCapacityReached
    ? (isVi
        ? `Đã đủ chỉ tiêu (${mentor.activeProjectCount ?? rec?.eligibility.activeProjectCount ?? 0}/${mentor.maxActiveProjects ?? rec?.eligibility.maxActiveProjects ?? 0})`
        : `Capacity reached (${mentor.activeProjectCount ?? rec?.eligibility.activeProjectCount ?? 0}/${mentor.maxActiveProjects ?? rec?.eligibility.maxActiveProjects ?? 0})`)
    : mentor.remainingSlots !== null && mentor.remainingSlots !== undefined
      ? (isVi ? `Đang nhận nhóm · còn ${mentor.remainingSlots} suất` : `Accepting teams · ${mentor.remainingSlots} left`)
      : t("supervisor.accepting");

  const needGroups = rec?.needs?.length ? groupNeedsByRelationship(rec.needs) : [];
  const representativePubs = (mentor.representativePublications ?? []).slice(0, 2);

  const declaredSupportLabels = deduplicateStrings(
    (mentor.supportTypes ?? []).map(type => formatSupportType(type, isVi)),
  ).slice(0, 4);

  const fallbackExpertise = deduplicateStrings([
    ...(mentor.matchedTerms ?? []),
    ...(mentor.expertiseAreas ?? []),
    ...(mentor.researchSpecializations ?? []),
  ]).slice(0, 5);

  const affiliationParts = [
    mentor.positionTitle,
    mentor.institutionName,
    mentor.sameInstitution ? (isVi ? "Cùng đơn vị" : "Same institution") : undefined,
  ].filter(Boolean);

  const expertiseChips = declaredSupportLabels.length > 0 ? declaredSupportLabels : fallbackExpertise;

  return (
    <article className={`mentor-result mentor-card ${isCompared ? "is-compared" : ""}`}>
      {/* A. Warm Human Identity Header */}
      <div className="mentor-card-header">
        <div className="mentor-card-identity">
          <div className={`mentor-avatar ${avatarThemeClass}`} aria-hidden="true">
            {mentor.avatarUrl ? (
              <img src={mentor.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              initials
            )}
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
          <span className={`mentor-availability-pill ${isCapacityReached ? "is-full" : "is-open"}`}>
            <span className="mentor-avail-dot" aria-hidden="true" />
            <span>{availabilityText}</span>
          </span>
        </div>
      </div>

      {/* B. Grouped Research Needs Alignment — clean, human-readable, zero repetitive rows */}
      {needGroups.length > 0 ? (
        <div
          className="mentor-card-alignment"
          aria-label={isVi ? "Đối chiếu với nhu cầu nghiên cứu" : "Research needs alignment"}
        >
          {needGroups.map(group => {
            const relMeta = formatNeedRelationship(group.relationship, isVi);
            const isClarification =
              group.relationship === "NEEDS_DISCUSSION" ||
              group.relationship === "INSUFFICIENT_INFORMATION";
            return (
              <div
                key={group.relationship}
                className={`mentor-need-group ${isClarification ? "is-clarify" : "is-aligned"}`}
              >
                <div className="mentor-need-group-label">
                  <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${relMeta.dotClass}`} aria-hidden="true" />
                  <span>{relMeta.label}</span>
                </div>
                <ul className="mentor-need-group-items">
                  {group.items.map(item => (
                    <li key={item.needId} className="mentor-need-group-item">
                      {item.needTitle}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : fallbackExpertise.length > 0 ? (
        <div className="mentor-card-chips" aria-label={isVi ? "Chuyên môn khai báo" : "Declared expertise"}>
          {fallbackExpertise.map(term => (
            <span key={term} className="mentor-card-chip">{term}</span>
          ))}
        </div>
      ) : null}

      {rec?.complementaryNote && (
        <p className="mentor-card-complementary-note">
          {rec.complementaryNote}
        </p>
      )}

      {/* C. Scannable Expertise Chips & Academic Publication Evidence */}
      <div className="mentor-card-evidence-bar">
        {representativePubs.length > 0 ? (
          <div className="space-y-2.5">
            {declaredSupportLabels.length > 0 && (
              <div className="mentor-card-chips" aria-label={isVi ? "Phạm vi hỗ trợ khai báo" : "Declared support"}>
                {declaredSupportLabels.map(label => (
                  <span key={label} className="mentor-card-chip">{label}</span>
                ))}
              </div>
            )}
            <ul className="space-y-2" aria-label={isVi ? "Công trình tiêu biểu liên quan" : "Representative related publications"}>
              {representativePubs.map((pub, idx) => {
                const metaParts = [
                  pub.venue,
                  pub.year ? String(pub.year) : undefined,
                  formatPublicationScope(pub.evidenceScope, isVi),
                  formatPublicationAttribution(pub.attributionStatus, isVi),
                ].filter(Boolean);

                return (
                  <li key={`${pub.title}-${idx}`} className="mentor-card-pub-line">
                    <span className="mentor-card-pub-icon" aria-hidden="true">
                      <BookOpen className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      {pub.href ? (
                        <a
                          href={pub.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-baseline gap-1 text-[13.5px] font-medium leading-5 text-foreground hover:text-primary hover:underline"
                        >
                          <span>{pub.title}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
                        </a>
                      ) : (
                        <p className="text-[13.5px] font-medium leading-5 text-foreground">{pub.title}</p>
                      )}
                      <p className="text-xs leading-5 text-muted-foreground mt-0.5">{metaParts.join(" · ")}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className="space-y-2">
            {expertiseChips.length > 0 && (
              <div className="mentor-card-chips" aria-label={isVi ? "Phạm vi hỗ trợ khai báo" : "Declared support"}>
                {expertiseChips.map(label => (
                  <span key={label} className="mentor-card-chip">{label}</span>
                ))}
              </div>
            )}
            <p className="mentor-card-provenance">
              <span>{isVi ? "Hồ sơ tự khai" : "Self-declared profile"}</span>
              <span aria-hidden="true">·</span>
              <span>{isVi ? "Chưa có công trình nghiên cứu liên kết" : "No linked publications yet"}</span>
            </p>
          </div>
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

      {/* D. Spacious, Tactile Footer Action Bar */}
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
            <span>{isVi ? "Đánh giá & chuẩn bị" : "Assess & prepare"}</span>
          </Button>

          <Button
            variant="ghost"
            size="sm"
            className="mentor-card-quiet-btn"
            asChild
          >
            <Link target="_blank" rel="noopener noreferrer" to={`/academics/${encodeURIComponent(mentor._id)}`}>
              <span>{isVi ? "Hồ sơ học thuật" : t("View profile")}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>
          </Button>

          {onToggleCompare && (
            <Button
              type="button"
              variant={isCompared ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={isCompared}
              disabled={compareDisabled && !isCompared}
              className={`mentor-card-quiet-btn ${isCompared ? "is-active-compare" : ""}`}
              onClick={() => onToggleCompare(mentor)}
            >
              {isCompared ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span>{isVi ? (isCompared ? "Đang so sánh" : "So sánh") : (isCompared ? "Selected" : "Compare")}</span>
            </Button>
          )}
        </div>

        <Button
          type="button"
          size="sm"
          variant={inviteDisabled ? "secondary" : "default"}
          className={`mentor-card-invite-btn ${inviteDisabled ? "is-disabled" : "mentor-primary-cta"}`}
          disabled={inviteDisabled}
          onClick={() => onInviteOrSuggest(mentor)}
        >
          {!inviteDisabled && <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          <span>{primaryActionLabel}</span>
        </Button>
      </div>
    </article>
  );
}
