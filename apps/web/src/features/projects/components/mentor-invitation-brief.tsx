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
}: {
  context: Omit<MentorInvitationContext, "token">;
  summary: string;
  message: string;
  support?: string[];
  dossier?: InvitationDossier;
  showTeamPreview?: boolean;
}) {
  const { t } = useI18n();
  const cleanSummary = summary.trim();
  const cleanMessage = message.trim();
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
          <dd className="mt-1">{context.senderDisplayName} · {context.memberCount} {t("supervisor.members")}</dd>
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
      {showTeamPreview && (Boolean(dossier?.team.representative && !dossier.team.representative.redacted) || Boolean(dossier?.team.sharedMembers.length) || dossier?.team.teamOverviewNote) && (
        <div className="border-t border-border/70 pt-5">
          <MentorshipInvitationTeamTab
            dossier={dossier}
            fallbackRepresentativeName={context.senderDisplayName}
            fallbackTeamCount={context.memberCount}
            compact
          />
        </div>
      )}
    </div>
  );
}
