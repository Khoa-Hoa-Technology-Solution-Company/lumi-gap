import { MentoringScopeSummary } from "./mentoring-scope";
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ChevronDown, ChevronUp } from "lucide-react";
import { AvatarImage } from "@/components/ui/user-avatar";
import type { MentorshipRequest } from "@trend/shared-types";
import { MentorInvitationProjectDetails } from "./mentor-invitation-brief";
import {
  availabilitySummary,
  collectRequestedSupportAreas,
  formatDateShort,
  hasOriginalProjectSnapshot,
  isMentorPerspective,
  permissionLabel,
  personInitials,
  resolveEffectiveAccessState,
  roleLabel,
  stageLabel,
  supportAreaLabel,
  type TranslateFn,
} from "./mentorship-dossier-helpers";

export interface MentorshipDossierOverviewProps {
  item: MentorshipRequest;
  t: TranslateFn;
  isVi: boolean;
  isMentorActor?: boolean;
  onInspectOriginalAgreement: () => void;
}

export function MentorshipDossierOverview({
  item,
  t,
  isVi,
  isMentorActor,
  onInspectOriginalAgreement,
}: MentorshipDossierOverviewProps) {
  const [accessExpanded, setAccessExpanded] = useState(false);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const accessPanelId = useId();

  const rel = item.currentRelationship ?? null;
  const agreement = item.initialAgreement ?? null;
  const access = item.currentAccess ?? null;
  const accessState = resolveEffectiveAccessState(item);
  const isAccepted = item.status === "ACCEPTED";
  const isEnded = isAccepted && rel?.status === "ENDED";
  const mentorView = isMentorActor ?? isMentorPerspective(item);
  const hasSnapshot = hasOriginalProjectSnapshot(item);

  const currentRole = rel?.mentorRole ?? item.mentorRole;

  const mentor = item.mentorUser;
  const requester = item.requestedBy;
  const showMentorRow =
    Boolean(mentor?.fullName) &&
    (isAccepted || item.viewer !== "RECIPIENT" || item.direction === "LECTURER_TO_PROJECT");
  const primaryPerson = showMentorRow ? mentor : requester ?? mentor;
  const primaryPersonId = showMentorRow ? mentor?._id : undefined;
  const primaryPersonRoleCaption = isAccepted
    ? t("dossier.mentorLabel")
    : showMentorRow
      ? t("dossier.invitedLecturerLabel")
      : t("dossier.teamRepresentativeLabel");
  const primaryPersonSubtitle = [
    !showMentorRow && requester?.positionTitle ? requester.positionTitle : "",
    primaryPerson?.institutionName ?? "",
  ]
    .filter(Boolean)
    .join(" · ");

  // Support scope: strictly confirmed items when accepted; never fabricate legacy confirmations
  const needConfirmations = agreement?.needConfirmations ?? item.terms?.needConfirmations ?? [];
  const agreedAreas = agreement?.agreedSupportAreas?.length
    ? agreement.agreedSupportAreas
    : (item.terms?.supportAreas ?? []);
  const cadenceText = availabilitySummary(t, agreement?.availability ?? item.terms?.availability);
  const requestedSupportAreas = collectRequestedSupportAreas(item);

  // Project summary (authorized snapshot or current project data)
  const rawSummary = (
    hasSnapshot
      ? item.dossier?.project?.abstract || item.project?.summary
      : item.project?.summary || item.dossier?.project?.abstract
  )?.trim() ?? "";
  const isLongSummary = rawSummary.length > 320;
  const displayedSummary =
    isLongSummary && !summaryExpanded ? `${rawSummary.slice(0, 320).trimEnd()}…` : rawSummary;

  const projectDetails = item.dossier?.project.details;
  const projectStage = projectDetails?.researchStage ? undefined : stageLabel(t, item.project?.stage ?? item.dossier?.project?.stage);
  const researchTopics = Array.from(
    new Set(
      [
        ...(item.project?.researchAreas ?? item.dossier?.project?.researchAreas ?? []),
        ...(item.project?.expertise ?? item.dossier?.project?.keywords ?? []),
      ].filter(Boolean),
    ),
  ).slice(0, 6);

  // Access details
  const effectivePermissions = access?.permissions ?? [];
  const sharedResourceTitles = access?.sharedResourceTitles ?? [];
  const sharedResourceCount = access?.sharedResourceCount ?? sharedResourceTitles.length;
  const assignedReviewCount = access?.assignedReviewCount ?? 0;
  const hasAccessDetails =
    effectivePermissions.length > 0 || sharedResourceTitles.length > 0 || assignedReviewCount > 0;

  const showAbnormalAccessAlert =
    isAccepted &&
    !isEnded &&
    (accessState === "EXPIRED" || accessState === "REVOKED" || accessState === "INELIGIBLE");

  return (
    <div className="miv-overview" data-testid="dossier-overview">
      {/* Contextual status callout: ONLY rendered for ended, restricted, or non-accepted historical states */}
      {isEnded ? (
        <div className="miv-callout miv-callout-neutral" role="status" data-testid="dossier-ended-callout">
          <p className="miv-callout-title">
            {t("dossier.statusEndedPrefix")}
            {rel?.endedAt ? ` · ${formatDateShort(rel.endedAt)}` : ""}
          </p>
          {rel?.endReason ? (
            <p className="miv-callout-body">
              <span className="font-medium text-foreground">{t("dossier.endedReason")}:</span> {rel.endReason}
            </p>
          ) : null}
        </div>
      ) : null}

      {showAbnormalAccessAlert ? (
        <div className="miv-callout miv-callout-warning" role="alert" data-testid="dossier-access-alert">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="miv-callout-title">
                {accessState === "EXPIRED"
                  ? t("dossier.accessExpired")
                  : accessState === "REVOKED"
                    ? t("dossier.accessRevoked")
                    : t("dossier.accessIneligible")}
              </p>
              <p className="miv-callout-body">
                {accessState === "EXPIRED"
                  ? t("dossier.accessExpiredDesc")
                  : accessState === "REVOKED"
                    ? t("dossier.accessRevokedDesc")
                    : t("dossier.accessIneligibleDesc")}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {isAccepted && !rel && mentorView ? (
        <p className="miv-subtle-status">{t("supervisor.accepted")}</p>
      ) : null}

      {!isAccepted && (item.status === "CANCELED_BY_PROJECT" || item.status === "CANCELLED" || item.status === "EXPIRED") ? (
        <div className="miv-callout miv-callout-neutral" role="status" data-testid="dossier-terminal-callout">
          <p className="miv-callout-title">
            {item.status === "EXPIRED"
              ? (isVi ? "Lời mời đã hết hạn phản hồi" : "This invitation has expired")
              : (isVi ? "Lời mời đã được thu hồi" : "This invitation has been withdrawn")}
          </p>
          <p className="miv-callout-body">
            {item.status === "EXPIRED"
              ? (isVi
                  ? "Lời mời hướng dẫn này đã quá hạn phản hồi nên không còn hiệu lực. Bạn không cần thực hiện thêm thao tác nào."
                  : "This mentorship invitation has passed its response deadline and can no longer be accepted.")
              : (isVi
                  ? "Chủ dự án đã thu hồi lời mời hướng dẫn này. Lời mời không còn hiệu lực và không thể chấp nhận; bản ghi vẫn được lưu để đối chiếu."
                  : "This mentorship invitation was withdrawn and can no longer be accepted. The record is preserved for reference.")}
          </p>
          {item.responseNote ? (
            <p className="miv-callout-body mt-1.5">
              <span className="font-medium text-foreground">{t("dossier.recordedResponse")}:</span> {item.responseNote}
            </p>
          ) : null}
        </div>
      ) : !isAccepted && item.responseNote ? (
        <div className="miv-callout miv-callout-neutral">
          <p className="miv-callout-title">{t("dossier.recordedResponse")}</p>
          <p className="miv-callout-body">{item.responseNote}</p>
        </div>
      ) : null}

      {/* 1. Primary participant row (clean horizontal profile row, no 2-column card grid) */}
      {primaryPerson?.fullName ? (
        <section className="miv-section miv-section-first" aria-label={primaryPersonRoleCaption}>
          <div className="miv-person-row">
            <div className="miv-person-main">
              <span className="miv-avatar overflow-hidden" aria-hidden="true">
                <AvatarImage src={primaryPerson.avatarUrl} fallback={personInitials(primaryPerson.fullName)} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  {primaryPersonId ? (
                    <Link
                      to={`/academics/${encodeURIComponent(primaryPersonId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="miv-person-name hover:underline"
                    >
                      {primaryPerson.fullName}
                    </Link>
                  ) : (
                    <span className="miv-person-name">{primaryPerson.fullName}</span>
                  )}
                  <span className="miv-person-caption">{primaryPersonRoleCaption}</span>
                </div>
                {primaryPersonSubtitle ? (
                  <p className="miv-person-sub">{primaryPersonSubtitle}</p>
                ) : null}
              </div>
            </div>

            {currentRole ? (
              <div className="miv-role-cluster">
                <span className="miv-role-value">{roleLabel(t, currentRole)}</span>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* 2. Support scope */}
      <section className="miv-section" aria-labelledby="miv-support-heading">
        <h3 id="miv-support-heading" className="miv-section-title">
          {isAccepted ? t("dossier.supportScopeTitle") : t("dossier.requestedSupportTitle")}
        </h3>

        {isAccepted ? (
          agreement?.sharedNeeds?.length || agreement?.sharedSupportAreas?.length ? (
                  <MentoringScopeSummary answers={needConfirmations} sharedNeeds={agreement.sharedNeeds}
                    sharedSupportAreas={agreement.sharedSupportAreas} agreedSupportAreas={agreement.agreedSupportAreas} />
                ) : needConfirmations.length > 0 ? (
            <div className="space-y-2.5">
              <ul className="miv-scope-list">
                {needConfirmations.map(itemConf => {
                  const tone =
                    itemConf.response === "CAN_SUPPORT"
                      ? "miv-tag-positive"
                      : itemConf.response === "NEEDS_DISCUSSION"
                        ? "miv-tag-warning"
                        : "miv-tag-neutral";
                  const label =
                    itemConf.response === "CAN_SUPPORT"
                      ? t("dossier.confirmCanSupport")
                      : itemConf.response === "NEEDS_DISCUSSION"
                        ? t("dossier.confirmNeedsDiscussion")
                        : t("dossier.confirmOutsideScope");
                  return (
                    <li key={itemConf.needId} className="miv-scope-row">
                      <span className="text-sm text-foreground">{itemConf.needTitle}</span>
                      <span className={`miv-tag ${tone}`}>{label}</span>
                    </li>
                  );
                })}
              </ul>
              {cadenceText ? (
                <p className="miv-meta-line">
                  <span>{t("dossier.cadenceLabel")}:</span> {cadenceText}
                </p>
              ) : null}
            </div>
          ) : agreedAreas.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {agreedAreas.map(area => (
                  <span key={area} className="miv-chip">
                    {supportAreaLabel(t, area)}
                  </span>
                ))}
              </div>
              {cadenceText ? (
                <p className="miv-meta-line">
                  <span>{t("dossier.cadenceLabel")}:</span> {cadenceText}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-1.5">
              <p className="miv-muted-prose">{t("dossier.supportLegacyNone")}</p>
              <button
                type="button"
                className="miv-inline-link"
                onClick={onInspectOriginalAgreement}
              >
                {t("dossier.viewOriginalAgreement")}
              </button>
            </div>
          )
        ) : (
          <div className="space-y-2">
            {requestedSupportAreas.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {requestedSupportAreas.map(area => (
                  <span key={area} className="miv-chip">
                    {supportAreaLabel(t, area)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="miv-muted-prose">{t("dossier.supportNotSpecified")}</p>
            )}
            <button
              type="button"
              className="miv-inline-link"
              onClick={onInspectOriginalAgreement}
            >
              {t("dossier.viewOriginalInvitation")}
            </button>
          </div>
        )}
      </section>

      {/* 3. About the project */}
      <section className="miv-section" aria-labelledby="miv-project-heading">
        <div className="miv-section-head">
          <h3 id="miv-project-heading" className="miv-section-title">
            {t("dossier.aboutProjectTitle")}
          </h3>
          {!hasSnapshot ? (
            <span className="miv-section-note">{t("dossier.currentProjectTag")}</span>
          ) : null}
        </div>

        {!hasSnapshot ? (
          <p className="miv-legacy-note">{t("dossier.legacyNoSnapshot")}</p>
        ) : null}

        {projectStage || researchTopics.length > 0 ? (
          <div className="miv-project-meta">
            {projectStage ? <span className="miv-stage-pill">{projectStage}</span> : null}
            {researchTopics.length > 0 ? (
              <span className="miv-topic-list">{researchTopics.join(" · ")}</span>
            ) : null}
          </div>
        ) : null}

        {displayedSummary ? (
          <div className="space-y-1">
            <p className="miv-prose">{displayedSummary}</p>
            {isLongSummary ? (
              <button
                type="button"
                className="miv-inline-link"
                aria-expanded={summaryExpanded}
                onClick={() => setSummaryExpanded(prev => !prev)}
              >
                {summaryExpanded ? t("dossier.collapseSummary") : t("dossier.expandSummary")}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="miv-muted-prose">{t("dossier.noSharedSummary")}</p>
        )}
        {projectDetails && <div className="mt-3">
          <MentorInvitationProjectDetails details={projectDetails} summary={item.dossier?.project.abstract ?? rawSummary} />
        </div>}
      </section>

      {/* 4. Access summary (single unified section — never duplicated) */}
      {isAccepted || access ? (
        <section className="miv-section" aria-labelledby="miv-access-heading">
          <h3 id="miv-access-heading" className="miv-section-title">
            {t("dossier.accessTitle")}
          </h3>

          <div className="miv-access-summary">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span
                  className={`miv-dot ${
                    accessState === "ACTIVE"
                      ? "miv-dot-active"
                      : accessState === "EXPIRED"
                        ? "miv-dot-warning"
                        : "miv-dot-muted"
                  }`}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-foreground">
                  {accessState === "ACTIVE"
                    ? t("dossier.accessActive")
                    : accessState === "EXPIRED"
                      ? t("dossier.accessExpired")
                      : accessState === "REVOKED"
                        ? t("dossier.accessRevoked")
                        : accessState === "INELIGIBLE"
                          ? t("dossier.accessIneligible")
                          : t("dossier.accessNone")}
                </span>
              </div>

              <p className="miv-muted-prose">
                {accessState === "ACTIVE"
                  ? t("dossier.accessActiveDesc")
                  : isEnded
                    ? t("dossier.accessEndedDesc")
                    : accessState === "EXPIRED"
                      ? t("dossier.accessExpiredDesc")
                      : accessState === "REVOKED"
                        ? t("dossier.accessRevokedDesc")
                        : accessState === "INELIGIBLE"
                          ? t("dossier.accessIneligibleDesc")
                          : t("dossier.accessNoneDesc")}
              </p>

              {(access?.expiresAt || access?.revokedAt || sharedResourceCount > 0 || assignedReviewCount > 0) ? (
                <p className="miv-meta-line">
                  {[
                    access?.expiresAt && accessState === "ACTIVE"
                      ? `${t("dossier.accessExpiresOn")} ${formatDateShort(access.expiresAt)}`
                      : "",
                    access?.revokedAt && accessState === "REVOKED"
                      ? `${t("dossier.accessRevokedOn")} ${formatDateShort(access.revokedAt)}`
                      : "",
                    accessState === "ACTIVE" && sharedResourceCount > 0
                      ? `${sharedResourceCount} ${t("dossier.accessSharedCount")}`
                      : "",
                    accessState === "ACTIVE" && assignedReviewCount > 0
                      ? `${assignedReviewCount} ${t("dossier.accessAssignedReviews")}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              ) : null}
            </div>

            {hasAccessDetails && accessState === "ACTIVE" ? (
              <button
                type="button"
                className="miv-disclosure-btn"
                aria-expanded={accessExpanded}
                aria-controls={accessPanelId}
                onClick={() => setAccessExpanded(prev => !prev)}
              >
                <span>{accessExpanded ? t("dossier.hideAccessScope") : t("dossier.viewAccessScope")}</span>
                {accessExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>

          {accessExpanded && hasAccessDetails && accessState === "ACTIVE" ? (
            <div id={accessPanelId} className="miv-disclosure-panel" data-testid="dossier-access-scope">
              {effectivePermissions.length > 0 ? (
                <div>
                  <p className="miv-detail-label">{t("dossier.effectivePermissions")}</p>
                  <ul className="miv-bullet-list">
                    {effectivePermissions.map(perm => (
                      <li key={perm}>{permissionLabel(t, perm, isVi)}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="miv-muted-prose">{t("dossier.noDetailedPermissions")}</p>
              )}

              {sharedResourceTitles.length > 0 ? (
                <div>
                  <p className="miv-detail-label">{t("dossier.sharedResources")}</p>
                  <ul className="miv-bullet-list">
                    {sharedResourceTitles.map(title => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
