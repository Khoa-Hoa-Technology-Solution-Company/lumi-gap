import { useState } from "react";
import {
  creditRoleMetadata,
  validPublicationEmail,
  type SaveManuscriptAttributionInput,
  type ProposedManuscriptAcknowledgement,
  type ManuscriptPublicationPolicy,
  type ManuscriptAttributionClarificationReply,
} from "@trend/shared-types";
import { ArrowUp, ArrowDown, CheckCircle2, Clock, AlertCircle, HelpCircle, Bell, MessageSquareReply } from "lucide-react";
import { CreditRolePicker } from "@/features/projects/components/credit-role-picker";
import { Button } from "@/components/ui/button";
import { UserAvatar, getAvatarToneClass } from "@/components/ui/user-avatar";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { extractAcknowledgementExcerptForPerson } from "../attribution-latex-insert";

type Author = SaveManuscriptAttributionInput["proposedAuthors"][number];

export interface AttributionPersonMeta {
  name?: string;
  avatarUrl?: string;
  email?: string;
  affiliation?: string;
  membershipStatus?: string;
  decision?: "CONFIRM" | "CLARIFY" | "DISPUTE" | null;
  decisionNote?: string | null;
  latestDecisionAt?: string | null;
  carriedForward?: boolean;
  confirmed?: boolean;
  reminderCount?: number;
  lastRemindedAt?: string | null;
  clarificationReply?: ManuscriptAttributionClarificationReply | null;
  clarificationReplies?: ManuscriptAttributionClarificationReply[];
  feedbackHistory?: Array<{
    decision: "CLARIFY" | "DISPUTE";
    note: string;
    createdAt: string;
    carriedForward?: boolean;
  }>;
}

export interface AttributionBlockerControls {
  canManage: boolean;
  viewerIsActiveMentor: boolean;
  viewerId?: string;
  busy: boolean;
  declarationSentAt?: string | null;
  onRemind: (targetUserId: string) => void;
  onReplyClarification: (targetUserId: string, reply: string) => Promise<void>;
}

function normalizeOrcidInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const hyphenated = trimmed.match(/(\d{4}-\d{4}-\d{4}-\d{3}[\dXx])/);
  if (hyphenated) return hyphenated[1]!.toUpperCase();
  const compact = trimmed.match(/(?:^|[^0-9])(\d{15}[\dXx])(?:$|[^0-9])/);
  if (compact) {
    const d = compact[1]!.toUpperCase();
    return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8, 12)}-${d.slice(12, 16)}`;
  }
  return trimmed;
}

export function DecisionStatusBadge({
  decision,
  confirmed,
  carriedForward,
  isVi,
}: {
  decision?: "CONFIRM" | "CLARIFY" | "DISPUTE" | null;
  confirmed?: boolean;
  carriedForward?: boolean;
  isVi: boolean;
}) {
  if (decision === "CONFIRM" || confirmed) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {isVi ? "Đã xác nhận" : "Confirmed"}
      </span>
    );
  }
  if (decision === "DISPUTE") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-destructive">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {isVi ? "Phản đối" : "Disputed"}
      </span>
    );
  }
  if (decision === "CLARIFY") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
        {carriedForward ? <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        {carriedForward
          ? (isVi ? "Chờ xác nhận lại" : "Awaiting re-review")
          : (isVi ? "Yêu cầu chỉnh sửa / làm rõ" : "Clarification / Edit")}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {isVi ? "Chờ xác nhận" : "Pending"}
    </span>
  );
}

export function AttributionFeedbackResolutionPanel({
  userId,
  meta,
  isViewer,
  blockerControls,
  allowPendingReminder = true,
}: {
  userId: string;
  meta?: AttributionPersonMeta;
  isViewer: boolean;
  blockerControls?: AttributionBlockerControls;
  allowPendingReminder?: boolean;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [replying, setReplying] = useState(false);
  const [actionText, setActionText] = useState("");

  const isCarriedForward = Boolean(
    meta?.carriedForward || meta?.decisionNote?.startsWith("[Carried forward from decision "),
  );
  const cleanFeedbackNote = meta?.decisionNote
    ? meta.decisionNote.replace(/^\[Carried forward from decision [^\]]+\]\s*/, "").trim()
    : "";

  const reminderCount = meta?.reminderCount ?? 0;
  const lastRemindedMs = meta?.lastRemindedAt ? new Date(meta.lastRemindedAt).getTime() : 0;
  const reminderOnCooldown = Boolean(lastRemindedMs && Date.now() - lastRemindedMs < 24 * 60 * 60 * 1000);
  const declarationSentMs = blockerControls?.declarationSentAt
    ? new Date(blockerControls.declarationSentAt).getTime()
    : 0;
  const recentlySent = Boolean(
    reminderCount === 0 && declarationSentMs && Date.now() - declarationSentMs < 24 * 60 * 60 * 1000,
  );

  const replies: ManuscriptAttributionClarificationReply[] =
    meta?.clarificationReplies && meta.clarificationReplies.length > 0
      ? meta.clarificationReplies
      : meta?.clarificationReply
        ? [meta.clarificationReply]
        : [];
  const viewerAlreadyReplied = Boolean(
    blockerControls?.viewerId &&
      replies.some(r => r.repliedById === blockerControls.viewerId),
  );

  const isDispute = meta?.decision === "DISPUTE";
  const isClarify = meta?.decision === "CLARIFY";
  const isPendingOnly = !isDispute && !isClarify;
  const canShowPendingRemind = Boolean(
    blockerControls?.canManage && isPendingOnly && allowPendingReminder && !recentlySent,
  );
  const canShowReply = Boolean(
    !isPendingOnly &&
      (blockerControls?.canManage || blockerControls?.viewerIsActiveMentor) &&
      !viewerAlreadyReplied,
  );
  const showControls = Boolean(
    blockerControls &&
      !meta?.confirmed &&
      !isViewer &&
      (canShowPendingRemind || canShowReply),
  );

  const feedbackHistory = (meta?.feedbackHistory ?? []).filter(item => item.note.trim().length > 0);
  const hasResolvedHistory = Boolean(meta?.confirmed && (feedbackHistory.length > 0 || replies.length > 0));

  const formatTime = (iso: string) => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return "";
    return parsed.toLocaleString(isVi ? "vi-VN" : "en-US", { dateStyle: "short", timeStyle: "short" });
  };

  if (!((isClarify || isDispute) && cleanFeedbackNote) && replies.length === 0 && !showControls && !hasResolvedHistory) {
    return null;
  }

  if (hasResolvedHistory && !showControls) {
    const totalEntries = feedbackHistory.length + replies.length;
    return (
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none font-medium hover:text-foreground">
          {isVi ? `Lịch sử trao đổi đã giải quyết (${totalEntries})` : `Resolved exchange history (${totalEntries})`}
        </summary>
        <div className="mt-2 space-y-1.5 border-l-2 border-border pl-3">
          {feedbackHistory.map((entry, idx) => (
            <div key={`fb-${idx}`} className="leading-relaxed">
              <span className="font-medium text-foreground">
                {entry.decision === "DISPUTE"
                  ? (isVi ? "Phản đối trước đó" : "Earlier dispute")
                  : (isVi ? "Yêu cầu làm rõ trước đó" : "Earlier clarification")}
              </span>
              {entry.createdAt && <span className="ml-1.5 text-[11px] text-muted-foreground">· {formatTime(entry.createdAt)}</span>}
              <p className="text-foreground/85">{entry.note}</p>
            </div>
          ))}
          {replies.map((r, idx) => (
            <div key={`rep-${idx}`} className="leading-relaxed">
              <span className="font-medium text-primary">
                {isVi ? `Phản hồi từ ${r.repliedByName}` : `Reply from ${r.repliedByName}`}
              </span>
              {r.repliedAt && <span className="ml-1.5 text-[11px] text-muted-foreground">· {formatTime(r.repliedAt)}</span>}
              <p className="text-foreground/85">{r.reply}</p>
            </div>
          ))}
        </div>
      </details>
    );
  }

  return (
    <div className="space-y-2">
      {(isClarify || isDispute) && cleanFeedbackNote && (
        <div
          role="status"
          className={cn(
            "rounded-r-md border-l-2 px-3 py-2 text-xs leading-relaxed",
            isDispute
              ? "border-destructive bg-destructive/[0.06] text-destructive"
              : "border-amber-500 bg-amber-500/[0.08] text-amber-900 dark:text-amber-200",
          )}
        >
          <span className="font-semibold">
            {isDispute
              ? (isVi
                  ? (isCarriedForward ? "Phản đối từ bản trước (chờ xác nhận lại): " : "Lý do phản đối: ")
                  : (isCarriedForward ? "Dispute from earlier version (awaiting re-review): " : "Dispute note: "))
              : (isVi
                  ? (isCarriedForward ? "Yêu cầu chỉnh sửa / làm rõ từ bản trước (chờ xác nhận lại): " : "Yêu cầu chỉnh sửa / làm rõ: ")
                  : (isCarriedForward ? "Clarification / edit request from earlier version: " : "Clarification / edit request: "))}
          </span>
          {cleanFeedbackNote}
        </div>
      )}

      {replies.length > 0 && (
        <div className="space-y-1.5">
          {replies.map((r, idx) => (
            <div
              key={`${r.repliedAt}-${idx}`}
              className="rounded-r-md border-l-2 border-primary/50 bg-primary/[0.05] px-3 py-2 text-xs leading-relaxed text-foreground"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-semibold text-primary">
                  {isVi ? `Phản hồi từ ${r.repliedByName}` : `Reply from ${r.repliedByName}`}
                </span>
                {r.repliedAt && (
                  <span className="text-[11px] text-muted-foreground">{formatTime(r.repliedAt)}</span>
                )}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap">{r.reply}</p>
            </div>
          ))}
        </div>
      )}

      {showControls && blockerControls && (
        <div className="space-y-2 border-t border-border/60 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {canShowPendingRemind && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2.5 text-[11px]"
                  disabled={blockerControls.busy || reminderOnCooldown}
                  onClick={() => blockerControls.onRemind(userId)}
                >
                  <Bell className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {reminderOnCooldown
                    ? (isVi ? `Đã nhắc (${reminderCount})` : `Reminded (${reminderCount})`)
                    : reminderCount > 0
                      ? (isVi ? `Gửi nhắc lại (${reminderCount})` : `Remind again (${reminderCount})`)
                      : (isVi ? "Gửi nhắc xác nhận" : "Send reminder")}
                </Button>
              </>
            )}
            {canShowReply && (
              <Button type="button" size="sm" variant="outline" disabled={blockerControls.busy}
                onClick={() => setReplying(value => !value)}>
                <MessageSquareReply className="h-4 w-4" aria-hidden="true" />
                {isVi ? "Phản hồi" : "Reply"}
              </Button>
            )}
          </div>
          {replying && canShowReply && (
            <div className="space-y-2">
              <textarea
                className="w-full rounded-md border border-border bg-background p-2 text-sm"
                aria-label={isVi ? "Nội dung phản hồi" : "Reply text"}
                placeholder={isVi ? "Giải thích hoặc đề xuất cách điều chỉnh…" : "Explain or suggest a change…"}
                value={actionText} maxLength={2000} onChange={e => setActionText(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {isVi ? "Người gửi ý kiến sẽ xem phản hồi và tự xác nhận khi đã thống nhất." : "The person who raised the concern can confirm once it is resolved."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={blockerControls.busy || actionText.trim().length < 3}
                  onClick={() => void blockerControls.onReplyClarification(userId, actionText.trim()).then(() => {
                    setReplying(false);
                    setActionText("");
                  }).catch(() => { /* The mutation reports the error and keeps the draft. */ })}>
                  {isVi ? "Gửi phản hồi" : "Send reply"}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setReplying(false)}>{t("Cancel")}</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function translateRationale(raw: string, t: (key: string) => string): { text: string; isAutoSummary: boolean } {
  const trimmed = raw.trim();
  const isAutoSummary = /^(?:Ghi nhận từ dự án|Recorded from project):/i.test(trimmed);
  const translated = trimmed.replace(
    /Project contribution \((draft|submitted|accepted|confirmed|self_recorded|disputed|needs_changes|pending_confirmation)\)/gi,
    match => t(match),
  );
  return { text: translated, isAutoSummary };
}

export function AttributionAuthorFields({
  authors,
  onAuthors,
  acknowledgements,
  onAcknowledgements,
  policy,
  disabled,
  peopleById,
  viewerId,
  hasSavedDeclaration,
  reviewingDraft,
  blockerControls,
  latexAcknowledgementsText,
}: {
  authors: Author[];
  onAuthors: (value: Author[]) => void;
  acknowledgements: ProposedManuscriptAcknowledgement[];
  onAcknowledgements: (value: ProposedManuscriptAcknowledgement[]) => void;
  policy?: ManuscriptPublicationPolicy;
  onPolicy?: (value: ManuscriptPublicationPolicy) => void;
  disabled: boolean;
  peopleById?: Record<string, AttributionPersonMeta>;
  viewerId?: string;
  hasSavedDeclaration?: boolean;
  reviewingDraft?: boolean;
  blockerControls?: AttributionBlockerControls;
  latexAcknowledgementsText?: string;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const inputClass = "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-65";
  const update = (id: string, patch: Partial<Author>) => onAuthors(authors.map(author => author.userId === id ? { ...author, ...patch } : author));
  function move(index: number, offset: number) {
    const next = [...authors], target = index + offset;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    onAuthors(next.map((author, i) => ({ ...author, order: i + 1 })));
  }

  return (
    <section data-no-i18n className="space-y-5">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("Ordered Authors & CRediT Roles")} ({authors.length})
          </h3>
          {!disabled && (
            <p className="text-xs leading-5 text-muted-foreground">
              {t("CRediT describes work, allocation records a separate team agreement, and authorship needs individual approval under the venue policy.")}
            </p>
          )}
        </div>

        <div className={cn(disabled ? "divide-y divide-border/70 border-t border-border/70" : "space-y-3.5")}>
      {authors.map((author, index) => {
        const meta = peopleById?.[author.userId];
        const accountEmail = author.email || meta?.email;
        const affiliation = author.affiliation || meta?.affiliation;
        const labelName = author.displayName || meta?.name || t("Author");
        const isViewer = Boolean(viewerId && author.userId === viewerId);
        const invalidEmail = !!author.email?.trim() && !validPublicationEmail(author.email);
        const differentEmail = !!author.email?.trim() && !!meta?.email &&
          author.email.trim().toLowerCase() !== meta.email.trim().toLowerCase();
        const emailHint = invalidEmail
          ? <span className="block text-xs text-destructive">{isVi ? "Email công bố không hợp lệ." : "Invalid publication email."}</span>
          : differentEmail && <span className="block break-words text-xs font-normal text-muted-foreground">
              {isVi ? "Email công bố khác email tài khoản (" : "Publication email differs from the account email ("}
              {meta?.email}{isVi ? "). Hãy kiểm tra lại trước khi gửi." : "). Double-check before sending."}
            </span>;

        if (disabled) {
          const rationaleInfo = author.rationale?.trim() ? translateRationale(author.rationale, t) : null;
          return (
            <article key={author.userId} className="min-w-0 py-3.5 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-1.5 w-4 shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground">
                    {index + 1}.
                  </span>
                  <UserAvatar
                    src={meta?.avatarUrl}
                    name={labelName}
                    className={cn(
                      "mt-0.5 h-8 w-8 text-xs",
                      !meta?.avatarUrl && getAvatarToneClass(author.userId),
                    )}
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-foreground leading-snug">{labelName}</span>
                      {isViewer && (
                        <span className="text-[11px] font-medium text-primary">
                          {isVi ? "Bạn" : "You"}
                        </span>
                      )}
                      {author.corresponding && (
                        <span className="text-[11px] text-muted-foreground">
                          · {t("Corresponding author")}
                        </span>
                      )}
                    </div>
                    {(accountEmail || affiliation || author.orcid) && (
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        {accountEmail && <span>{accountEmail}</span>}
                        {affiliation && <span>· {affiliation}</span>}
                        {author.orcid && <span className="font-mono text-[11px]">· ORCID {author.orcid}</span>}
                      </p>
                    )}
                    {(isViewer || blockerControls?.canManage || reviewingDraft) && emailHint}
                  </div>
                </div>
                {hasSavedDeclaration && (
                  <DecisionStatusBadge
                    decision={meta?.decision}
                    confirmed={meta?.confirmed}
                    carriedForward={meta?.carriedForward}
                    isVi={isVi}
                  />
                )}
              </div>

              <div className="space-y-2 sm:pl-[60px]">
                {author.creditRoles.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label={t("CRediT roles")}>
                    {author.creditRoles.map(role => {
                      const roleMeta = creditRoleMetadata[role];
                      const roleLabel = roleMeta ? (isVi ? roleMeta.nameVi : roleMeta.name) : role;
                      return (
                        <li key={role}>
                          <a
                            href={roleMeta?.source}
                            target="_blank"
                            rel="noreferrer"
                            title={roleMeta ? (isVi ? roleMeta.explanationVi : roleMeta.definition) : undefined}
                            className="inline-flex items-center rounded bg-muted/65 px-2 py-0.5 text-[11.5px] font-medium text-foreground-2 transition-colors hover:bg-muted hover:text-foreground"
                          >
                            {roleLabel}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {rationaleInfo && (
                  <p
                    className={cn(
                      "text-xs leading-relaxed",
                      rationaleInfo.isAutoSummary ? "text-[11.5px] text-muted-foreground" : "text-foreground-2",
                    )}
                  >
                    {rationaleInfo.text}
                  </p>
                )}

                {hasSavedDeclaration && (
                  <AttributionFeedbackResolutionPanel
                    userId={author.userId}
                    meta={meta}
                    isViewer={isViewer}
                    blockerControls={blockerControls}
                    allowPendingReminder
                  />
                )}
              </div>
            </article>
          );
        }

        return (
          <fieldset key={author.userId} disabled={disabled} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 text-xs font-semibold tabular-nums text-muted-foreground">
                  #{index + 1}
                </span>
                <UserAvatar
                  src={meta?.avatarUrl}
                  name={labelName}
                  className={cn(
                    "h-8 w-8 text-xs",
                    !meta?.avatarUrl && getAvatarToneClass(author.userId),
                  )}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <legend className="text-sm font-semibold text-foreground leading-snug">
                      {labelName}
                    </legend>
                    {isViewer && (
                      <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        {isVi ? "Bạn" : "You"}
                      </span>
                    )}
                    {hasSavedDeclaration && (
                      <DecisionStatusBadge
                        decision={meta?.decision}
                        confirmed={meta?.confirmed}
                        isVi={isVi}
                      />
                    )}
                  </div>
                  {accountEmail && (
                    <p className="truncate text-[11px] text-muted-foreground">{accountEmail}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2.5 py-1 text-xs font-medium text-foreground">
                  <input
                    type="radio"
                    name="attribution-corresponding-author"
                    checked={author.corresponding === true}
                    onChange={() => onAuthors(authors.map(a => ({ ...a, corresponding: a.userId === author.userId })))}
                  />
                  {t("Corresponding author")}
                </label>
                <Button type="button" variant="outline" size="sm" className="h-7 w-7 p-0" disabled={disabled || index === 0} onClick={() => move(index, -1)} aria-label={t("Move author up")}>
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-7 w-7 p-0" disabled={disabled || index === authors.length - 1} onClick={() => move(index, 1)} aria-label={t("Move author down")}>
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>

            {(meta?.decision === "CLARIFY" || meta?.decision === "DISPUTE") && meta.decisionNote && (
              <div
                role="status"
                className={cn(
                  "rounded-md border px-3 py-2 text-xs leading-relaxed",
                  meta.decision === "DISPUTE"
                    ? "border-destructive/35 bg-destructive/5 text-destructive"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200",
                )}
              >
                <span className="font-semibold">
                  {meta.decision === "DISPUTE"
                    ? (isVi ? "Ý kiến phản đối: " : "Dispute note: ")
                    : (isVi ? "Yêu cầu làm rõ: " : "Clarification note: ")}
                </span>
                {meta.decisionNote.replace(/^\[Carried forward from decision [^\]]+\]\s*/, "")}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {([['displayName', 'Author display name'], ['email', 'Author email'], ['affiliation', 'Author affiliation'], ['orcid', 'ORCID (optional)']] as const).map(([key, label]) => (
                <label key={key} className="text-xs font-medium text-muted-foreground">
                  {t(label)}
                  <input
                    className={inputClass}
                    value={author[key] ?? ''}
                    type={key === 'email' ? 'email' : 'text'}
                    aria-invalid={key === "email" && invalidEmail || undefined}
                    maxLength={key === 'orcid' ? 120 : 240}
                    placeholder={key === 'orcid' ? (isVi ? '0000-0000-0000-0000 (có thể dán link orcid.org)' : '0000-0000-0000-0000 (or paste orcid.org URL)') : undefined}
                    onChange={event => {
                      const raw = event.target.value;
                      const val = key === 'orcid' ? normalizeOrcidInput(raw) : raw;
                      update(author.userId, { [key]: val || undefined });
                    }}
                  />
                  {key === "email" && emailHint}
                </label>
              ))}
            </div>
            <label className="block text-xs font-medium text-muted-foreground">
              {t("Contribution rationale (optional)")}
              <textarea
                rows={2}
                className={inputClass}
                value={author.rationale ?? ''}
                maxLength={1000}
                placeholder={isVi ? "VD: Thiết kế thực nghiệm, cài đặt thuật toán và viết mục Phương pháp" : "e.g., Experimental design, implementation, and drafting Methodology"}
                onChange={event => update(author.userId, { rationale: event.target.value })}
              />
            </label>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-muted-foreground">{t("CRediT roles")}</span>
              <CreditRolePicker compact value={author.creditRoles} disabled={disabled} onChange={creditRoles => update(author.userId, { creditRoles })} />
            </div>
          </fieldset>
        );
      })}
        </div>
      </div>

      {(!disabled || acknowledgements.length > 0) && (disabled ? (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("Acknowledged contributors")} ({acknowledgements.length})
          </h3>
          <div className="divide-y divide-border/70 border-t border-border/70">
            {acknowledgements.map((ack, index) => {
              const meta = ack.userId ? peopleById?.[ack.userId] : undefined;
              const avatarSrc = meta?.avatarUrl ?? ack.avatarUrl;
              const ackEmail = meta?.email ?? ack.email;
              const isViewer = Boolean(viewerId && ack.userId && ack.userId === viewerId);
              return (
                <article key={ack.userId || index} className="py-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-3">
                      <UserAvatar
                        src={avatarSrc}
                        name={ack.name || meta?.name}
                        className={cn(
                          "mt-0.5 h-7 w-7 text-[11px]",
                          !avatarSrc && getAvatarToneClass(ack.userId || ack.name),
                        )}
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-semibold text-foreground">{ack.name || meta?.name}</span>
                          {isViewer && (
                            <span className="text-[11px] font-medium text-primary">
                              {isVi ? "Bạn" : "You"}
                            </span>
                          )}
                        </div>
                        {ackEmail && <p className="text-xs text-muted-foreground">{ackEmail}</p>}
                        {ack.contributionSummary ? (
                          <p className="pt-0.5 text-xs leading-relaxed text-muted-foreground">{ack.contributionSummary}</p>
                        ) : (() => {
                          const excerpt = extractAcknowledgementExcerptForPerson(latexAcknowledgementsText ?? "", ack.name || meta?.name || "");
                          if (!excerpt) return null;
                          return (
                            <p className="pt-0.5 text-xs leading-relaxed text-muted-foreground">
                              <span className="font-medium text-foreground-2">
                                {isVi ? "Từ mục Lời cảm ơn bản thảo: " : "From manuscript Acknowledgments: "}
                              </span>
                              “{excerpt}”
                            </p>
                          );
                        })()}
                      </div>
                    </div>
                    {hasSavedDeclaration && ack.userId && (
                      <DecisionStatusBadge
                        decision={meta?.decision}
                        confirmed={meta?.confirmed}
                        isVi={isVi}
                      />
                    )}
                  </div>
                  {hasSavedDeclaration && ack.userId && (
                    <AttributionFeedbackResolutionPanel userId={ack.userId} meta={meta} isViewer={isViewer}
                      blockerControls={blockerControls} allowPendingReminder={policy?.requireAcknowledgementPermission ?? true} />
                  )}
                  {ack.creditRoles.length > 0 && (
                    <ul className="flex flex-wrap gap-1.5 sm:pl-10" aria-label={t("CRediT roles")}>
                      {ack.creditRoles.map(role => {
                        const roleMeta = creditRoleMetadata[role];
                        const roleLabel = roleMeta ? (isVi ? roleMeta.nameVi : roleMeta.name) : role;
                        return (
                          <li key={role} className="rounded bg-muted/65 px-2 py-0.5 text-[11.5px] font-medium text-foreground-2">
                            {roleLabel}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : (
        <details open={acknowledgements.length > 0}>
          <summary className="cursor-pointer text-sm font-semibold text-foreground">
            {t("Acknowledged contributors")} {acknowledgements.length > 0 ? `(${acknowledgements.length})` : ""}
          </summary>
          <div className="mt-3 space-y-3">
            {acknowledgements.map((ack, index) => {
              const meta = ack.userId ? peopleById?.[ack.userId] : undefined;
              const avatarSrc = meta?.avatarUrl ?? ack.avatarUrl;
              const ackEmail = meta?.email ?? ack.email;
              const isViewer = Boolean(viewerId && ack.userId && ack.userId === viewerId);

              return (
                <fieldset key={ack.userId || index} disabled={disabled} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-3.5">
                  {ack.userId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <UserAvatar
                          src={avatarSrc}
                          name={ack.name || meta?.name}
                          className={cn(
                            "h-7 w-7 text-[11px]",
                            !avatarSrc && getAvatarToneClass(ack.userId),
                          )}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">{ack.name || meta?.name}</span>
                            {isViewer && (
                              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                {isVi ? "Bạn" : "You"}
                              </span>
                            )}
                          </div>
                          {ackEmail && <p className="truncate text-[11px] text-muted-foreground">{ackEmail}</p>}
                        </div>
                      </div>
                      {hasSavedDeclaration && (
                        <DecisionStatusBadge decision={meta?.decision} confirmed={meta?.confirmed} isVi={isVi} />
                      )}
                    </div>
                  )}
                  <label className="block text-xs font-medium text-muted-foreground">
                    {t("Name")}
                    <input className={inputClass} value={ack.name} maxLength={200} onChange={event => {
                      const name = event.target.value;
                      const permissionNote = !ack.userId && name.trim() !== ack.name.trim() ? undefined : ack.permissionNote;
                      onAcknowledgements(acknowledgements.map((a, i) => i === index ? { ...a, name, permissionNote } : a));
                    }} />
                  </label>
                  {!ack.userId && <label className="block text-xs font-medium text-muted-foreground">
                    {isVi ? "Đơn vị công tác (tùy chọn)" : "Affiliation (optional)"}
                    <input className={inputClass} value={ack.affiliation ?? ""} maxLength={240}
                      onChange={event => onAcknowledgements(acknowledgements.map((a, i) => i === index ? { ...a, affiliation: event.target.value } : a))} />
                  </label>}
                  {(() => {
                    const latexExcerpt = extractAcknowledgementExcerptForPerson(latexAcknowledgementsText ?? "", ack.name || meta?.name || "");
                    const hasRoles = (ack.creditRoles?.length ?? 0) > 0;
                    const summaryRequired = !latexExcerpt && !hasRoles;
                    const missingRequiredSummary = summaryRequired && ack.contributionSummary.trim().length < 3;
                    return (
                      <div className="space-y-1.5">
                        <label className="block space-y-1">
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-medium text-foreground">
                              {isVi ? "Tóm tắt đóng góp (dùng để ghi lời cảm ơn)" : t("Contribution summary")}
                              {summaryRequired ? (
                                <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>
                              ) : (
                                <span className="ml-1 font-normal text-muted-foreground">
                                  {isVi ? "(tùy chọn)" : "(optional)"}
                                </span>
                              )}
                            </span>
                            {missingRequiredSummary ? (
                              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                {isVi ? "Bắt buộc · tối thiểu 3 ký tự" : "Required · min 3 characters"}
                              </span>
                            ) : !summaryRequired && !ack.contributionSummary.trim() ? (
                              <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                {latexExcerpt
                                  ? (isVi ? "Đã có trong Lời cảm ơn LaTeX" : "Found in LaTeX Acknowledgments")
                                  : (isVi ? "Đã có vai trò CRediT" : "Covered by CRediT role")}
                              </span>
                            ) : null}
                          </span>
                          <textarea
                            rows={2}
                            className={cn(
                              inputClass,
                              missingRequiredSummary && "border-amber-500/60",
                            )}
                            value={ack.contributionSummary}
                            maxLength={1000}
                            placeholder={
                              latexExcerpt
                                ? (isVi ? "Tùy chọn — có thể để trống vì bản thảo LaTeX đã có lời cảm ơn" : "Optional — manuscript LaTeX already includes an acknowledgment")
                                : (isVi ? "VD: góp ý phương pháp nghiên cứu và phản biện bản thảo (dùng để viết lời cảm ơn)" : "e.g., helpful feedback on methodology and manuscript review")
                            }
                            onChange={event => onAcknowledgements(acknowledgements.map((a, i) => i === index ? { ...a, contributionSummary: event.target.value } : a))}
                          />
                        </label>
                        {latexExcerpt && !ack.contributionSummary.trim() && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/[0.05] px-2.5 py-1.5 text-[11px] text-muted-foreground">
                            <span className="min-w-0 flex-1 truncate">
                              <strong className="font-medium text-foreground-2">
                                {isVi ? "Trong LaTeX: " : "In LaTeX: "}
                              </strong>
                              “{latexExcerpt}”
                            </span>
                            {!disabled && (
                              <button
                                type="button"
                                className="shrink-0 font-medium text-primary hover:underline"
                                onClick={() => onAcknowledgements(acknowledgements.map((a, i) => i === index ? { ...a, contributionSummary: latexExcerpt } : a))}
                              >
                                {isVi ? "Dùng nội dung này" : "Use this text"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {!ack.userId && (
                    <label className="block text-xs font-medium text-muted-foreground">
                      {isVi ? "Người này đã đồng ý được ghi tên bằng cách nào?" : "How did this person agree to be named?"}
                      {policy?.requireAcknowledgementPermission && <span>{isVi ? " (bắt buộc khi gửi)" : " (required before sending)"}</span>}
                      <textarea rows={2} className={inputClass} value={ack.permissionNote ?? ''} maxLength={1000}
                        placeholder={isVi ? "Ví dụ: Đã đồng ý qua email ngày 25/12/2026" : "Example: Agreed by email on 25 December 2026"}
                        onChange={event => onAcknowledgements(acknowledgements.map((a, i) => i === index ? { ...a, permissionNote: event.target.value } : a))} />
                    </label>
                  )}
                  <CreditRolePicker compact value={ack.creditRoles} disabled={disabled} onChange={creditRoles => onAcknowledgements(acknowledgements.map((a, i) => i === index ? { ...a, creditRoles } : a))} />
                  <Button type="button" variant="ghost" size="sm" onClick={() => onAcknowledgements(acknowledgements.filter((_, i) => i !== index))}>
                    {t("Remove")}
                  </Button>
                </fieldset>
              );
            })}
            {!disabled && (
              <Button type="button" variant="outline" size="sm" onClick={() => onAcknowledgements([...acknowledgements, { name: '', contributionSummary: '', creditRoles: [] }])}>
                {t("Add external acknowledgement")}
              </Button>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}
