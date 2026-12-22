import { MENTOR_SUPPORT_AREAS, type InvitationDossier, type InvitationProjectDetails, type MentorInvitationContext } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { MentorshipInvitationTeamTab } from "./mentorship-invitation-team-tab";
import { MentorProfileNeeds } from "./mentor-discovery-profile";
import { mentorStageLabels } from "./mentor-discovery-labels";
import { approachLabels } from "./workspace-common";

export function MentorInvitationProjectDetails({ details, summary, showTitle = true, hideNeeds = false, hideStage = false }: { details: InvitationProjectDetails; summary: string; showTitle?: boolean; hideNeeds?: boolean; hideStage?: boolean }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const description = details.description?.trim();
  const stage = details.researchStage ? mentorStageLabels[details.researchStage] : undefined;
  const rows = [
    [vi ? "Tiêu đề giới thiệu nghiên cứu" : "Research profile title", showTitle ? details.discoveryTitle : undefined],
    [t("Short description"), description !== summary.trim() ? description : undefined],
    [vi ? "Giai đoạn nghiên cứu" : "Research stage", !hideStage && stage ? (vi ? stage.vi : stage.en) : undefined],
    [t("Research approach"), details.researchApproach && t(approachLabels[details.researchApproach])],
    [vi ? "Phân loại học thuật và chủ đề" : "Academic classification and topics", details.topics?.join(" · ")],
    [vi ? "Từ khóa nghiên cứu" : "Research keywords", details.keywords?.join(" · ")],
  ].filter(([, value]) => value);
  if (!rows.length && hideNeeds) return null;
  return <div data-no-i18n className="text-sm [overflow-wrap:anywhere]">
    {rows.length > 0 && <dl className={hideNeeds ? "space-y-3" : "space-y-3 pb-3"}>
    {rows.map(([label, value]) => <div key={label}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap leading-6">{value}</dd>
    </div>)}
    </dl>}
    {!hideNeeds && <MentorProfileNeeds profile={details} />}
  </div>;
}

/** Same projection for the live composing preview and the persisted recipient brief. */
export function MentorInvitationBrief({
  context,
  summary,
  message,
  support = [],
  dossier,
  showTeamPreview = false,
  showConsentDetails = false,
}: {
  context: Omit<MentorInvitationContext, "token">;
  summary: string;
  message: string;
  support?: string[];
  dossier?: InvitationDossier;
  showTeamPreview?: boolean;
  showConsentDetails?: boolean;
}) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const extraSupport = support.filter(area => !dossier?.project.details?.supportTypes?.some(type => type === area));
  const cleanSummary = summary.trim();
  const cleanMessage = message.trim();
  const representativeProfile = dossier?.team.representative && !dossier.team.representative.redacted ? dossier.team.representative : null;
  const hasSharedTeamProfiles = Boolean(representativeProfile || dossier?.team.sharedMembers.length || dossier?.team.teamOverviewNote);
  const showTeamSection = showTeamPreview && (hasSharedTeamProfiles || showConsentDetails);
  const topics = [...new Set([context.researchField, ...context.researchAreas].filter((v): v is string => Boolean(v)))];
  const stageMeta = dossier?.project.details?.researchStage ? mentorStageLabels[dossier.project.details.researchStage] : undefined;
  const stageText = stageMeta ? (vi ? stageMeta.vi : stageMeta.en) : undefined;

  return (
    <div className="space-y-5" data-no-i18n>
      {/* Project Hero Summary Card */}
      <section className="rounded-xl border border-border/80 bg-muted/25 p-4 space-y-3 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("Research project")}
            </p>
            <h3 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
              {dossier?.project.details?.discoveryTitle || context.title}
            </h3>
          </div>
          {stageText && (
            <span className="inline-flex shrink-0 items-center rounded-full border border-border/80 bg-background px-2.5 py-0.5 text-xs font-medium text-foreground/85">
              {stageText}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{t("supervisor.representative")}:</span>
          {representativeProfile?.profileUrl ? (
            <a
              href={representativeProfile.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
            >
              {context.senderDisplayName}
            </a>
          ) : (
            <span className="font-semibold text-foreground">{context.senderDisplayName}</span>
          )}
          <span aria-hidden="true">·</span>
          {showTeamSection ? (
            <button
              type="button"
              onClick={() => document.getElementById("invitation-team-preview")?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {context.memberCount} {t("supervisor.members")}
            </button>
          ) : (
            <span>{context.memberCount} {t("supervisor.members")}</span>
          )}
        </div>

        {topics.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5" aria-label={t("supervisor.sharedTopics")}>
            {topics.map(topic => (
              <span
                key={topic}
                className="inline-flex items-center rounded-md border border-border/80 bg-background px-2 py-0.5 text-xs font-medium text-foreground/90"
              >
                {topic}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Research Summary */}
      <section className="space-y-1.5 [overflow-wrap:anywhere]">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t("supervisor.summary")}
        </h4>
        <p data-testid="invitation-summary-preview" className="text-sm whitespace-pre-wrap leading-6 text-foreground">
          {cleanSummary || <span className="italic text-muted-foreground">{t("supervisor.notProvided")}</span>}
        </p>
      </section>

      {/* Personal Message */}
      {cleanMessage && (
        <section className="space-y-1.5 [overflow-wrap:anywhere]">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("supervisor.reason")}
          </h4>
          <p
            data-testid="invitation-message-preview"
            className="text-sm whitespace-pre-wrap leading-6 text-foreground"
          >
            {cleanMessage}
          </p>
        </section>
      )}

      {extraSupport.length > 0 && (
        <section className="space-y-1.5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("supervisor.support")}
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {extraSupport.map(area => (
              <span key={area} className="inline-flex items-center rounded-md border border-border/80 bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground">
                {MENTOR_SUPPORT_AREAS.some(option => option.id === area) ? t(`supervisor.support.${area}`) : area}
              </span>
            ))}
          </div>
        </section>
      )}

      {dossier?.project.details && (
        <MentorInvitationProjectDetails
          details={dossier.project.details}
          summary={cleanSummary}
          showTitle={false}
          hideStage={Boolean(stageText)}
        />
      )}

      {showTeamSection && (
        <div id="invitation-team-preview" className="border-t border-border/70 pt-5">
          <MentorshipInvitationTeamTab
            dossier={dossier}
            fallbackRepresentativeName={context.senderDisplayName}
            fallbackTeamCount={context.memberCount}
            showConsentDetails={showConsentDetails}
            compact
          />
        </div>
      )}
    </div>
  );
}
