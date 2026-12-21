import { MENTOR_SUPPORT_AREAS, type InvitationDossier, type InvitationProjectDetails, type MentorInvitationContext } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { MentorshipInvitationTeamTab } from "./mentorship-invitation-team-tab";
import { mentorStageLabels } from "./mentor-discovery-labels";
import { approachLabels } from "./workspace-common";

export function MentorInvitationProjectDetails({ details, summary, showTitle = true }: { details: InvitationProjectDetails; summary: string; showTitle?: boolean }) {
  const { t, language } = useI18n();
  const vi = language === "vi";
  const description = details.description?.trim();
  const stage = details.researchStage ? mentorStageLabels[details.researchStage] : undefined;
  const rows = [
    [vi ? "Tiêu đề giới thiệu nghiên cứu" : "Research profile title", showTitle ? details.discoveryTitle : undefined],
    [t("Short description"), description !== summary.trim() ? description : undefined],
    [vi ? "Giai đoạn nghiên cứu" : "Research stage", stage && (vi ? stage.vi : stage.en)],
    [t("Research approach"), details.researchApproach && t(approachLabels[details.researchApproach])],
    [vi ? "Phân loại học thuật và chủ đề" : "Academic classification and topics", details.topics?.join(" · ")],
    [vi ? "Từ khóa nghiên cứu" : "Research keywords", details.keywords?.join(" · ")],
    [vi ? "Nhu cầu từ hồ sơ tìm cố vấn" : "Needs from the mentor discovery profile", [
      details.supportTypes?.map(type => t(`supervisor.support.${type}`)).join(" · "),
      details.ongoingSupport && (vi ? "Đồng hành trong quá trình nghiên cứu" : "Ongoing research guidance"),
      details.supportUndecided && (vi ? "Chưa xác định nhu cầu cụ thể, mong được cố vấn định hướng thêm." : "The team is still defining its needs and would welcome help finding a direction."),
      details.mentoringNeeds,
      ...details.sharedNeeds?.map(need => need.description === need.title ? need.title : `${need.title} — ${need.description}`) ?? [],
    ].filter(Boolean).join("\n")],
  ].filter(([, value]) => value);
  if (!rows.length) return null;
  return <dl data-no-i18n className="space-y-3 break-words text-sm">
    {rows.map(([label, value]) => <div key={label}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap leading-6">{value}</dd>
    </div>)}
  </dl>;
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
  const { t } = useI18n();
  const cleanSummary = summary.trim();
  const cleanMessage = message.trim();
  const representativeProfile = dossier?.team.representative && !dossier.team.representative.redacted ? dossier.team.representative : null;
  const hasSharedTeamProfiles = Boolean(representativeProfile || dossier?.team.sharedMembers.length || dossier?.team.teamOverviewNote);
  const showTeamSection = showTeamPreview && (hasSharedTeamProfiles || showConsentDetails);
  return (
    <div className="space-y-6" data-no-i18n>
      <dl className="supervisor-brief space-y-4 text-sm [overflow-wrap:anywhere]">
        <div>
          <dt className="text-xs text-muted-foreground">{t("Research project")}</dt>
          <dd className="mt-1 font-semibold">{dossier?.project.details?.discoveryTitle || context.title}</dd>
        </div>
        {Boolean(context.researchField || context.researchAreas.length) && (
          <div>
            <dt className="text-xs text-muted-foreground">{t("supervisor.sharedTopics")}</dt>
            <dd className="mt-1">{[...new Set([context.researchField, ...context.researchAreas].filter(Boolean))].join(" · ")}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted-foreground">{t("supervisor.representative")}</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {representativeProfile?.profileUrl ? (
              <a
                href={representativeProfile.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
              >
                {context.senderDisplayName}
              </a>
            ) : (
              <span>{context.senderDisplayName}</span>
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
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("supervisor.summary")}</dt>
          <dd data-testid="invitation-summary-preview" className="mt-1 whitespace-pre-wrap leading-6">
            {cleanSummary || <span className="text-muted-foreground">{t("supervisor.notProvided")}</span>}
          </dd>
        </div>
        {cleanMessage && <div>
          <dt className="text-xs text-muted-foreground">{t("supervisor.reason")}</dt>
          <dd data-testid="invitation-message-preview" className="mt-1 whitespace-pre-wrap leading-6">
            {cleanMessage}
          </dd>
        </div>}
        {support.length > 0 && (
          <div>
            <dt className="text-xs text-muted-foreground">{t("supervisor.support")}</dt>
            <dd className="mt-1">
              {support.map(area => (MENTOR_SUPPORT_AREAS.some(option => option.id === area) ? t(`supervisor.support.${area}`) : area)).join(" · ")}
            </dd>
          </div>
        )}
      </dl>
      {dossier?.project.details && <MentorInvitationProjectDetails details={dossier.project.details} summary={cleanSummary} showTitle={false} />}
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
