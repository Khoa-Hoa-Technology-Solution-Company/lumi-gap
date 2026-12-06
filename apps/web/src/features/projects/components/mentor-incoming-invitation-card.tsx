import { researchContextText, type MentorshipRequest } from "@trend/shared-types";
import { BadgeCheck, Calendar, Clock3, MessageSquare, Paperclip, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { mentorshipViewer } from "../utils/mentorship-viewer";
import { mentorStageLabels } from "./mentor-discovery-labels";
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

function formatShortDateTime(iso: string | undefined, locale: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleString(locale, {
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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
  const actor = useAuthStore(state => state.user?.id);
  const locale = language === "vi" ? "vi-VN" : "en-US";
  const dossier = item.dossier;
  const title = dossier?.project.details?.discoveryTitle || dossier?.project.title || item.project?.title || t("Research project");
  const field = dossier?.project.researchField || dossier?.project.researchAreas?.[0] || item.project?.researchField || item.project?.researchAreas?.[0];
  const guidedStage = dossier?.project.details?.researchStage;
  const stage = guidedStage
    ? mentorStageLabels[guidedStage][language === "vi" ? "vi" : "en"]
    : dossier?.presentation === "BRIEF" ? undefined : stageLabel(dossier?.project.stage ?? item.project?.stage, t);

  const rawSummary = dossier?.project.abstract || item.project?.summary || "";
  const cleanSummary = researchContextText(rawSummary);

  const rep = dossier?.team.representative;
  const repName = (rep && !rep.redacted ? rep.fullName : undefined) || dossier?.senderDisplayName || item.requestedBy.fullName;
  const repAvatar = (rep && !rep.redacted ? rep.avatarUrl : undefined) || item.requestedBy.avatarUrl;
  const repVerified = Boolean(rep && !rep.redacted && rep.affiliationVerified);
  const teamMemberCount = dossier?.team.teamMemberCount ?? dossier?.project.teamMemberCount ?? item.project?.teamMemberCount ?? 1;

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
  const canConverse = Boolean(onConversation && mentorshipViewer(item, actor) !== "TEAM");
  const latestMessage = canConverse ? item.latestClarificationMessage : undefined;
  const latestMessageTime = formatShortDateTime(latestMessage?.createdAt, locale);
  const attachmentLabel = `${attachmentCount} ${t(attachmentCount === 1 ? "supervisor.inboxAttachmentSingular" : "supervisor.inboxAttachmentPlural")}`;
  const messageCountLabel = `${clarificationCount} ${t(clarificationCount === 1 ? "supervisor.inboxMessageSingular" : "supervisor.inboxMessagePlural")}`;

  return (
    <li className="mentor-inbox-card" data-testid="mentor-incoming-invitation-card">
      <div className="mentor-inbox-card-top">
        <div className="min-w-0 flex-1 space-y-1">
          {(field || stage) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              {field && <span className="font-medium text-foreground/80">{field}</span>}
              {field && stage && <span aria-hidden="true">·</span>}
              {stage && <span>{stage}</span>}
            </div>
          )}
          <h3 className="mentor-inbox-card-title text-foreground [overflow-wrap:anywhere]">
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

      {latestMessage && (
        <div className="mentor-inbox-latest-note" data-testid="inbox-card-latest-message">
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{latestMessage.authorName}:</span>{" "}
            <span>{latestMessage.body}</span>
          </p>
          {latestMessageTime && (
            <time dateTime={latestMessage.createdAt} className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {latestMessageTime}
            </time>
          )}
        </div>
      )}

      <div className="mentor-inbox-card-footer">
        <div className="mentor-inbox-card-meta">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/70 bg-muted text-[11px] font-semibold text-muted-foreground"
            >
              <AvatarImage src={repAvatar} alt={repName} fallback={personInitials(repName ?? "")} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1 text-xs font-medium text-foreground">
                <span className="truncate">{repName}</span>
                {repVerified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
              </div>
              <p className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
                <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {teamMemberCount} {t("supervisor.members")}
                </span>
              </p>
            </div>
          </div>

          <span className="hidden h-7 w-px shrink-0 bg-border/75 md:block" aria-hidden="true" />

          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
            {sentDate && (
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <Calendar className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>{t("supervisor.inboxSentDate")} {sentDate}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Clock3 className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
              <span>
                {deadlineDate
                  ? `${t("supervisor.inboxDeadline")} ${deadlineDate}`
                  : t("supervisor.inboxNoDeadline")}
              </span>
            </span>
            {attachmentCount > 0 && (
              <span className="inline-flex items-center gap-1.5 tabular-nums" title={attachmentLabel}>
                <Paperclip className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>{attachmentLabel}</span>
              </span>
            )}
            {clarificationCount > 0 && !canConverse && (
              <span className="inline-flex items-center gap-1.5 tabular-nums" title={messageCountLabel}>
                <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                <span>{messageCountLabel}</span>
              </span>
            )}
            {isOverdueHint && (
              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">{t("supervisor.unanswered")}</span>
            )}
          </div>
        </div>

        <div className="mentor-inbox-card-actions">
          {canConverse && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 font-medium"
              onClick={() => onConversation?.(item)}
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t("supervisor.inboxConversation")}</span>
              {clarificationCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-muted px-1 text-[10.5px] font-semibold tabular-nums text-foreground">
                  {clarificationCount}
                </span>
              )}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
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
