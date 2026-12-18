import { MentoringScopeSummary } from "./mentoring-scope";
import { useId, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { MentorshipRequest } from "@trend/shared-types";
import { InvitationAttachments } from "./mentorship-invitation-content";
import {
  availabilitySummary,
  collectRequestedSupportAreas,
  formatDateShort,
  formatDateTimeExact,
  hasOriginalProjectSnapshot,
  hasTimestampAnomaly,
  permissionLabel,
  provenanceLabel,
  roleLabel,
  supportAreaLabel,
  timelineEventDescription,
  timelineEventTitle,
  type TranslateFn,
} from "./mentorship-dossier-helpers";

export interface MentorshipDossierHistoryProps {
  item: MentorshipRequest;
  t: TranslateFn;
  isVi: boolean;
  agreementExpanded: boolean;
  onToggleAgreement: () => void;
  onSelectRevision?: (requestId: string) => void;
}

export function MentorshipDossierHistory({
  item,
  t,
  isVi,
  agreementExpanded,
  onToggleAgreement,
  onSelectRevision,
}: MentorshipDossierHistoryProps) {
  const [clarificationsExpanded, setClarificationsExpanded] = useState(false);
  const agreementPanelId = useId();
  const clarificationPanelId = useId();

  const timeline = item.timeline ?? [];
  const agreement = item.initialAgreement ?? null;
  const provenance = item.provenance ?? null;
  const revisions = item.revisionHistory ?? [];
  const isAccepted = item.status === "ACCEPTED";
  const hasSnapshot = hasOriginalProjectSnapshot(item);
  const timestampAnomaly = hasTimestampAnomaly(item);

  const requestedSupportAreas = collectRequestedSupportAreas(item);
  const declaredNeeds = (
    item.dossier?.expectations?.proposedNote ||
    item.project?.mentoringNeeds ||
    ""
  ).trim();
  const needConfirmations = agreement?.needConfirmations ?? item.terms?.needConfirmations ?? [];
  const agreedAreas = agreement?.agreedSupportAreas?.length
    ? agreement.agreedSupportAreas
    : (item.terms?.supportAreas ?? []);
  const cadenceText = availabilitySummary(t, agreement?.availability ?? item.terms?.availability);

  const initialAccessPermissions =
    agreement?.initialAccess?.permissions ?? item.dossier?.accessPreview?.permissions ?? [];
  const initialAccessExpires = agreement?.initialAccess?.expiresAt ?? null;
  const originalMessage = (
    item.message ||
    item.dossier?.whyThisLecturer?.message ||
    ""
  ).trim();
  const originalAbstract = hasSnapshot
    ? (item.dossier?.project?.abstract || item.project?.summary || "").trim()
    : "";

  const canViewClarifications = Boolean(item.communication?.canView);
  const clarificationMessages = item.clarificationMessages ?? [];
  const clarificationCount = Math.max(
    item.communication?.messageCount ?? 0,
    clarificationMessages.length,
  );
  const showClarificationArchive = canViewClarifications && clarificationCount > 0;

  const agreementAnchorEventId =
    timeline.find(e => e.type === "REQUEST_ACCEPTED")?.id ??
    timeline.find(e => e.type === "INVITATION_CREATED" || e.type === "PROPOSAL_CREATED")?.id ??
    null;

  return (
    <div className="miv-history" data-testid="dossier-history">
      {/* 1. Chronological activity timeline */}
      <section className="miv-section miv-section-first" aria-labelledby="miv-timeline-heading">
        <div className="miv-section-head">
          <h3 id="miv-timeline-heading" className="miv-section-title">
            {t("dossier.timelineTitle")}
          </h3>
          {timeline.length > 1 ? (
            <span className="miv-section-note">{t("dossier.timelineOrder")}</span>
          ) : null}
        </div>

        {timeline.length === 0 ? (
          <p className="miv-muted-prose">{t("dossier.timelineEmpty")}</p>
        ) : (
          <ol className="miv-timeline">
            {timeline.map(event => {
              const desc = timelineEventDescription(t, event, isVi);
              const isAnchor = event.id === agreementAnchorEventId;
              return (
                <li key={event.id} className="miv-timeline-item">
                  <span className="miv-timeline-dot" aria-hidden="true" />
                  <div className="miv-timeline-content">
                    <div className="miv-timeline-top">
                      <span className="miv-timeline-title">{timelineEventTitle(t, event)}</span>
                      <time className="miv-timeline-time" dateTime={event.occurredAt}>
                        {formatDateTimeExact(event.occurredAt)}
                      </time>
                    </div>
                    {event.actor?.displayName ? (
                      <p className="miv-timeline-actor">
                        {t("dossier.actorBy")}: {event.actor.displayName}
                      </p>
                    ) : null}
                    {desc ? <p className="miv-timeline-desc">{desc}</p> : null}
                    {isAnchor ? (
                      <button
                        type="button"
                        className="miv-inline-link mt-1"
                        aria-expanded={agreementExpanded}
                        aria-controls={agreementPanelId}
                        onClick={onToggleAgreement}
                      >
                        {agreementExpanded
                          ? t("dossier.hideDetails")
                          : isAccepted
                            ? t("dossier.viewOriginalAgreement")
                            : t("dossier.viewOriginalInvitation")}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* 2. Expandable original agreement & immutable invitation record */}
      <section className="miv-section" aria-labelledby="miv-agreement-heading">
        <button
          type="button"
          id="miv-agreement-heading"
          className="miv-accordion-trigger"
          aria-expanded={agreementExpanded}
          aria-controls={agreementPanelId}
          onClick={onToggleAgreement}
        >
          <div className="text-left">
            <span className="miv-section-title block">
              {isAccepted
                ? t("dossier.originalAgreementHeading")
                : t("dossier.originalInvitationHeading")}
            </span>
            <span className="miv-section-note block">{t("dossier.originalAgreementDesc")}</span>
          </div>
          {agreementExpanded ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </button>

        {agreementExpanded ? (
          <div
            id={agreementPanelId}
            className="miv-agreement-panel"
            data-testid="dossier-original-agreement"
          >
            {timestampAnomaly ? (
              <p className="miv-legacy-note mb-1">{t("dossier.timestampAnomaly")}</p>
            ) : null}

            <dl className="miv-dl">
              <div className="miv-dl-row">
                <dt>{t("dossier.proposalVersion")}</dt>
                <dd className="tabular-nums">
                  v{agreement?.acceptedRevision ?? item.proposalVersion ?? 1}
                </dd>
              </div>
              <div className="miv-dl-row">
                <dt>{t("dossier.direction")}</dt>
                <dd>
                  {item.direction === "LECTURER_TO_PROJECT"
                    ? t("dossier.directionLecturerToTeam")
                    : t("dossier.directionTeamToLecturer")}
                </dd>
              </div>
              <div className="miv-dl-row">
                <dt>{t("dossier.historicalOutcome")}</dt>
                <dd>{t(item.status)}</dd>
              </div>
              <div className="miv-dl-row">
                <dt>{t("dossier.sentAt")}</dt>
                <dd className="tabular-nums">{formatDateTimeExact(item.createdAt)}</dd>
              </div>
              {item.respondedAt || agreement?.acceptedAt ? (
                <div className="miv-dl-row">
                  <dt>{isAccepted ? t("dossier.acceptedAt") : t("dossier.decidedAt")}</dt>
                  <dd className="tabular-nums">
                    {formatDateTimeExact(agreement?.acceptedAt ?? item.respondedAt)}
                  </dd>
                </div>
              ) : null}

              {item.requestedBy?.fullName ? (
                <div className="miv-dl-row">
                  <dt>{t("dossier.originalSender")}</dt>
                  <dd>
                    {item.requestedBy.fullName}
                    {[item.requestedBy.positionTitle, item.requestedBy.institutionName]
                      .filter(Boolean)
                      .length > 0
                      ? ` (${[item.requestedBy.positionTitle, item.requestedBy.institutionName]
                          .filter(Boolean)
                          .join(" · ")})`
                      : ""}
                  </dd>
                </div>
              ) : null}

              {item.mentorUser?.fullName ? (
                <div className="miv-dl-row">
                  <dt>{t("dossier.originalRecipient")}</dt>
                  <dd>
                    {item.mentorUser.fullName}
                    {item.mentorUser.institutionName
                      ? ` (${item.mentorUser.institutionName})`
                      : ""}
                  </dd>
                </div>
              ) : null}

              <div className="miv-dl-row">
                <dt>{t("dossier.proposedRole")}</dt>
                <dd>{roleLabel(t, item.mentorRole, true)}</dd>
              </div>

              {isAccepted && agreement?.acceptedRole ? (
                <div className="miv-dl-row">
                  <dt>{t("dossier.acceptedRole")}</dt>
                  <dd>{roleLabel(t, agreement.acceptedRole, true)}</dd>
                </div>
              ) : null}
            </dl>

            {/* Original requested support vs confirmed support */}
            {requestedSupportAreas.length > 0 || declaredNeeds ? (
              <div className="miv-agreement-block">
                <p className="miv-detail-label">{t("dossier.originalRequestedSupport")}</p>
                {requestedSupportAreas.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {requestedSupportAreas.map(area => (
                      <span key={area} className="miv-chip">
                        {supportAreaLabel(t, area)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {declaredNeeds ? <p className="miv-prose mt-1.5">{declaredNeeds}</p> : null}
              </div>
            ) : null}

            {isAccepted ? (
              <div className="miv-agreement-block">
                <p className="miv-detail-label">{t("dossier.confirmedSupport")}</p>
                {agreement?.sharedNeeds?.length || agreement?.sharedSupportAreas?.length ? (
                  <MentoringScopeSummary answers={needConfirmations} sharedNeeds={agreement.sharedNeeds}
                    sharedSupportAreas={agreement.sharedSupportAreas} agreedSupportAreas={agreement.agreedSupportAreas} />
                ) : needConfirmations.length > 0 ? (
                  <ul className="miv-scope-list">
                    {needConfirmations.map(conf => (
                      <li key={conf.needId} className="miv-scope-row">
                        <span className="text-sm text-foreground">{conf.needTitle}</span>
                        <span className="text-xs text-muted-foreground">
                          {conf.response === "CAN_SUPPORT"
                            ? t("dossier.confirmCanSupport")
                            : conf.response === "NEEDS_DISCUSSION"
                              ? t("dossier.confirmNeedsDiscussion")
                              : t("dossier.confirmOutsideScope")}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : agreedAreas.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {agreedAreas.map(area => (
                      <span key={area} className="miv-chip">
                        {supportAreaLabel(t, area)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="miv-muted-prose">{t("dossier.supportLegacyNone")}</p>
                )}
                {cadenceText ? (
                  <p className="miv-meta-line mt-1.5">
                    <span>{t("dossier.cadenceLabel")}:</span> {cadenceText}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Original invitation message (verbatim, no side-stripe border) */}
            {originalMessage ? (
              <div className="miv-agreement-block">
                <p className="miv-detail-label">{t("dossier.invitationMessage")}</p>
                <p className="miv-verbatim-text">{originalMessage}</p>
              </div>
            ) : null}

            {/* Recorded decision response note */}
            {item.responseNote ? (
              <div className="miv-agreement-block">
                <p className="miv-detail-label">{t("dossier.recordedResponse")}</p>
                <p className="miv-verbatim-text">{item.responseNote}</p>
              </div>
            ) : null}

            {/* Initial access proposal */}
            <div className="miv-agreement-block">
              <p className="miv-detail-label">{t("dossier.initialAccessProposal")}</p>
              {initialAccessPermissions.length > 0 ? (
                <div className="space-y-1">
                  <ul className="miv-bullet-list">
                    {initialAccessPermissions.map(perm => (
                      <li key={perm}>{permissionLabel(t, perm, isVi)}</li>
                    ))}
                  </ul>
                  {initialAccessExpires ? (
                    <p className="miv-meta-line">
                      {t("dossier.accessExpiresOn")} {formatDateShort(initialAccessExpires)}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="miv-muted-prose">{t("dossier.initialAccessUnavailable")}</p>
              )}
            </div>

            {/* Original project introduction snapshot */}
            <div className="miv-agreement-block">
              <p className="miv-detail-label">{t("dossier.originalProjectIntro")}</p>
              {hasSnapshot && originalAbstract ? (
                <p className="miv-prose">{originalAbstract}</p>
              ) : hasSnapshot ? (
                <p className="miv-muted-prose">{t("dossier.noSharedSummary")}</p>
              ) : (
                <p className="miv-muted-prose">{t("dossier.legacyNoSnapshot")}</p>
              )}
            </div>

            {/* Historical attachments */}
            {(item.attachments?.length ?? 0) > 0 ? (
              <div className="miv-agreement-block">
                <p className="miv-detail-label">{t("dossier.attachments")}</p>
                <InvitationAttachments attachments={item.attachments ?? []} />
              </div>
            ) : null}

            {/* Level 4 source provenance metadata */}
            {provenance ? (
              <div className="miv-provenance-foot">
                <p className="miv-detail-label">{t("dossier.provenanceHeading")}</p>
                <dl className="miv-dl miv-dl-compact">
                  <div className="miv-dl-row">
                    <dt>{t("dossier.provenanceProject")}</dt>
                    <dd>{provenanceLabel(t, provenance.projectSummarySource)}</dd>
                  </div>
                  <div className="miv-dl-row">
                    <dt>{t("dossier.provenanceAgreement")}</dt>
                    <dd>{provenanceLabel(t, provenance.agreementSource)}</dd>
                  </div>
                  <div className="miv-dl-row">
                    <dt>{t("dossier.provenanceAccess")}</dt>
                    <dd>{provenanceLabel(t, provenance.initialAccessSource)}</dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 3. Proposal version history (when > 1 revision) */}
      {revisions.length > 1 ? (
        <section className="miv-section" aria-labelledby="miv-revisions-heading">
          <h3 id="miv-revisions-heading" className="miv-section-title">
            {t("dossier.versionHistoryTitle")}
          </h3>
          <ul className="miv-version-list">
            {revisions.map(rev => {
              const isCurrent = rev.id === item.id;
              return (
                <li key={rev.id} className="miv-version-row">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-medium text-foreground tabular-nums">
                        v{rev.proposalVersion} · {roleLabel(t, rev.mentorRole, true)}
                      </span>
                      <span className="text-xs text-muted-foreground">{t(rev.status)}</span>
                    </div>
                    <p className="miv-meta-line">
                      {[rev.requestedByName, formatDateTimeExact(rev.createdAt)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {rev.changeSummary ? (
                      <p className="miv-timeline-desc">{rev.changeSummary}</p>
                    ) : null}
                  </div>
                  {onSelectRevision && !isCurrent ? (
                    <button
                      type="button"
                      className="miv-inline-link shrink-0"
                      onClick={() => onSelectRevision(rev.id)}
                    >
                      v{rev.proposalVersion}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* 4. Archived private clarification messages (only when authorized & non-empty; strictly read-only) */}
      {showClarificationArchive ? (
        <section className="miv-section" aria-labelledby="miv-clarification-heading">
          <button
            type="button"
            id="miv-clarification-heading"
            className="miv-accordion-trigger"
            aria-expanded={clarificationsExpanded}
            aria-controls={clarificationPanelId}
            onClick={() => setClarificationsExpanded(prev => !prev)}
          >
            <div className="text-left">
              <span className="miv-section-title block">
                {t("dossier.clarificationArchiveTitle")} ({clarificationCount})
              </span>
              <span className="miv-section-note block">
                {t("dossier.clarificationArchiveReadOnly")}
              </span>
            </div>
            {clarificationsExpanded ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
          </button>

          {clarificationsExpanded ? (
            <div
              id={clarificationPanelId}
              className="miv-clarification-list"
              data-testid="dossier-clarification-archive"
            >
              {clarificationMessages.map(msg => (
                <article key={msg.id} className="miv-clarification-item">
                  <div className="miv-clarification-meta">
                    <span className="font-medium text-foreground">{msg.authorName}</span>
                    <span className="text-xs text-muted-foreground">
                      {msg.authorRole === "LECTURER"
                        ? t("dossier.roleLecturer")
                        : t("dossier.roleOwner")}
                    </span>
                    <time
                      className="ml-auto text-xs tabular-nums text-muted-foreground"
                      dateTime={msg.createdAt}
                    >
                      {formatDateTimeExact(msg.createdAt)}
                    </time>
                  </div>
                  <p className="miv-prose mt-1">{msg.body}</p>
                </article>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
