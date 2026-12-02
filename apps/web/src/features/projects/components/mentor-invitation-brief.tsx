import { MENTOR_SUPPORT_AREAS, researchContextText, type InvitationDossier, type MentorInvitationContext } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { MentorshipInvitationTeamTab } from "./mentorship-invitation-team-tab";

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
  const meaningfulSummary = researchContextText(cleanSummary);
  return (
    <div className="space-y-6" data-no-i18n>
      <dl className="supervisor-brief space-y-4 text-sm [overflow-wrap:anywhere]">
        <div>
          <dt className="text-xs text-muted-foreground">{t("Research project")}</dt>
          <dd className="mt-1 font-semibold">{context.title}</dd>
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
            {cleanSummary ? (meaningfulSummary ? cleanSummary : cleanSummary) : <span className="text-muted-foreground">{t("supervisor.notProvided")}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("supervisor.reason")}</dt>
          <dd data-testid="invitation-message-preview" className="mt-1 whitespace-pre-wrap leading-6">
            {cleanMessage || <span className="text-muted-foreground">{t("supervisor.notProvided")}</span>}
          </dd>
        </div>
        {support.length > 0 && (
          <div>
            <dt className="text-xs text-muted-foreground">{t("supervisor.support")}</dt>
            <dd className="mt-1">
              {support.map(area => (MENTOR_SUPPORT_AREAS.some(option => option.id === area) ? t(`supervisor.support.${area}`) : area)).join(" · ")}
            </dd>
          </div>
        )}
      </dl>
      {showTeamPreview && (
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
