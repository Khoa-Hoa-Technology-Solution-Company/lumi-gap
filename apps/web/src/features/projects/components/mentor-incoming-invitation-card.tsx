import { InvitationConversationShortcut } from "./invitation-conversation-shortcut";
import { researchContextText, type MentorshipRequest } from "@trend/shared-types";
import { BadgeCheck, Calendar, Clock3, MessageSquare, Paperclip, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { formatSupportLabel } from "./research-team-dossier-sheet";

function personInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function stageLabel(stage: string | undefined, t: (key: string) => string): string | undefined {
  switch (stage) {
    case "PLANNING":
      return t("dossier.stagePlanning");
    case "ACTIVE":
      return t("dossier.stageActive");
    case "COMPLETED":
      return t("dossier.stageCompleted");
    case "ARCHIVED":
      return t("dossier.stageArchived");
    default:
      return undefined;
  }
}

function formatDate(iso: string | undefined, locale: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString(locale);
}

export function MentorIncomingInvitationCard({
  item,
  onOpen,
  onConversation,
}: {
  item: MentorshipRequest;
  onOpen: (item: MentorshipRequest) => void;
  onConversation?: (item: MentorshipRequest) => void;
}) {
  const { t, language } = useI18n();
  const locale = language === "vi" ? "vi-VN" : "en-US";
  const dossier = item.dossier;
  const title = dossier?.project.title || item.project?.title || t("Research project");
  const field = dossier?.project.researchField || dossier?.project.researchAreas?.[0] || item.project?.researchField || item.project?.researchAreas?.[0];
  const stage = stageLabel(dossier?.project.stage ?? item.project?.stage, t);

  const rawSummary = dossier?.project.abstract || item.project?.summary || "";
  const cleanSummary = researchContextText(rawSummary);

  const rep = dossier?.team.representative;
  const repName = (rep && !rep.redacted ? rep.fullName : undefined) || dossier?.senderDisplayName || item.requestedBy.fullName;
  const repAvatar = (rep && !rep.redacted ? rep.avatarUrl : undefined) || item.requestedBy.avatarUrl;
  const repVerified = Boolean(rep && !rep.redacted && rep.affiliationVerified);
  const teamMemberCount = dossier?.team.teamMemberCount ?? dossier?.project.teamMemberCount ?? item.project?.teamMemberCount ?? 1;
  const sharedProfileCount = (rep && !rep.redacted ? 1 : 0) + (dossier?.team.sharedMembersCount ?? 0);

  const rawSupportAreas = [
    ...(dossier?.expectations.supportAreas ?? []),
    ...(item.project?.supportTypes ?? []),
  ];
  const distinctSupportAreas = [...new Set(rawSupportAreas.filter(Boolean))];
  const visibleNeeds = distinctSupportAreas.slice(0, 4);
  const extraNeedsCount = Math.max(0, distinctSupportAreas.length - visibleNeeds.length);

  const sentDate = formatDate(item.createdAt, locale);
  const deadlineDate = formatDate(item.expiresAt, locale);
  const attachmentCount = item.attachments?.length ?? 0;
  const clarificationCount = item.clarificationCount ?? 0;
  const isOverdueHint = item.status === "PENDING" && item.createdAt && Date.now() - new Date(item.createdAt).getTime() >= 14 * 86_400_000;

  return (
    <li className="mentor-inbox-card" data-testid="mentor-incoming-invitation-card">
      <div className="mentor-inbox-card-top">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {field && <span className="font-medium text-foreground/80">{field}</span>}
            {field && stage && <span aria-hidden="true">·</span>}
            {stage && <span>{stage}</span>}
          </div>
          <h3 className="text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
            {title}
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="mentor-inbox-status">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            <span>{t("supervisor.pending")}</span>
          </span>
        </div>
      </div>

      <p
        className={`mentor-inbox-summary ${cleanSummary ? "text-muted-foreground" : "italic text-muted-foreground/75"}`}
        data-testid="inbox-card-summary"
      >
        {cleanSummary || t("supervisor.notProvided")}
      </p>

      {visibleNeeds.length > 0 && (
        <div className="mentor-inbox-needs" aria-label={t("supervisor.inboxNeedsLabel")}>
          {visibleNeeds.map(area => (
            <span key={area} className="mentor-inbox-need-tag">
              {formatSupportLabel(area, language, t)}
            </span>
          ))}
          {extraNeedsCount > 0 && (
            <span className="mentor-inbox-need-more">
              +{extraNeedsCount} {t("supervisor.inboxMoreNeeds")}
            </span>
          )}
        </div>
      )}

      <div className="mentor-inbox-card-footer">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {repAvatar ? (
              <img
                src={repAvatar}
                alt={repName}
                className="h-8 w-8 shrink-0 rounded-full border border-border/70 object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted text-[11px] font-semibold text-muted-foreground"
              >
                {personInitials(repName ?? "")}
              </span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-xs font-medium text-foreground">
                <span className="truncate">{repName}</span>
                {repVerified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
              </div>
              <p className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
                <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {teamMemberCount} {t("supervisor.members")}
                  {sharedProfileCount > 0 ? ` · ${sharedProfileCount} ${t("supervisor.teamSharedCount")}` : ""}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {sentDate && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Calendar className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>{t("supervisor.inboxSentDate")} {sentDate}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock3 className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span>
                {deadlineDate
                  ? `${t("supervisor.inboxDeadline")} ${deadlineDate}`
                  : t("supervisor.inboxNoDeadline")}
              </span>
            </span>
            {attachmentCount > 0 && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Paperclip className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>{attachmentCount}</span>
              </span>
            )}
            {clarificationCount > 0 && (
              <span className="inline-flex items-center gap-1 tabular-nums">
                <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>{clarificationCount}</span>
              </span>
            )}
            {isOverdueHint && (
              <span className="text-[11px] text-amber-700 dark:text-amber-300">{t("supervisor.unanswered")}</span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onConversation && <InvitationConversationShortcut item={item} onOpen={() => onConversation(item)} />}
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 font-medium"
            onClick={() => onOpen(item)}
          >
            {t("supervisor.viewInvitation")}
          </Button>
        </div>
      </div>
    </li>
  );
}
