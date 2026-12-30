import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, Calendar, ChevronDown, ChevronRight, FileCheck2, Globe, History, Layers, Pencil } from "lucide-react";
import {
  creditRoleMetadata,
  inferContributionCategoryFromRoles,
  type CreditRole,
  type WorkContribution,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceCommand, useWorkspaceResource } from "../hooks/use-workspace";
import { canLeaveWorkspace, WorkspaceError, WorkspaceLoading, WorkspacePager, useUnsavedWorkspace, linkLabels } from "./workspace-common";
import { ContributionArtifactReference, ContributionWritingEvidenceLink } from "./contribution-artifact-link";
import { contributionDate } from "../utils/contribution-date";
import { CONTRIBUTION_CATEGORY_META } from "../utils/contribution-percentage";
import { formatSnapshotLabel } from "@/features/manuscripts/manuscript-version-history";

function formatSnapshotRefLabel(rawLabel: string, language: string): string {
  const match = rawLabel.match(/^(.*?)\s*·\s*(v\d+)$/);
  if (!match) return formatSnapshotLabel(rawLabel, language).displayTitle;
  const formatted = formatSnapshotLabel(match[1]!, language).displayTitle;
  return `${formatted} · ${match[2]}`;
}

function parseRetainedWritingEvidence(raw: string, isVi: boolean): {
  summary: string;
  scope: string;
  rawText: string;
} | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("RETAINED_WRITING_V1 ")) return null;
  const parts = trimmed.split(";").map(p => p.trim());
  const scopePart = parts[3] ?? "";
  const scope =
    scopePart === "Entire manuscript"
      ? (isVi ? "Toàn bộ bản thảo" : "Entire manuscript")
      : scopePart;
  const attrMatch = trimmed.match(/account-attributed\s+(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\s+word equivalents/i);
  const githubMatch = trimmed.match(/GitHub\s+(\d+(?:\.\d+)?)/i);
  const unknownMatch = trimmed.match(/unknown\s+(\d+(?:\.\d+)?)/i);
  const segments: string[] = [];
  if (attrMatch) {
    segments.push(
      isVi
        ? `${attrMatch[1]}/${attrMatch[2]} từ xác định người viết`
        : `${attrMatch[1]}/${attrMatch[2]} attributed words`,
    );
  }
  if (githubMatch && Number(githubMatch[1]) > 0) {
    segments.push(isVi ? `${githubMatch[1]} từ từ GitHub` : `${githubMatch[1]} GitHub words`);
  }
  if (unknownMatch && Number(unknownMatch[1]) > 0) {
    segments.push(isVi ? `${unknownMatch[1]} từ mẫu / chưa rõ` : `${unknownMatch[1]} template / unattributed words`);
  }
  if (!segments.length) return null;
  return { summary: segments.join(" · "), scope, rawText: trimmed };
}

export const creditLabels = Object.fromEntries(Object.entries(creditRoleMetadata).map(([code, metadata]) => [code, metadata.name])) as Record<CreditRole, string>;
export const contributionStatusLabels: Record<string, string> = { DRAFT: "Draft", SUBMITTED: "Pending acknowledgement", ACCEPTED: "Acknowledged by a peer", NEEDS_CHANGES: "Changes requested", DISPUTED: "Disputed", SELF_RECORDED: "Self-recorded", CONFIRMED: "Legacy academic confirmation", PENDING_CONFIRMATION: "Legacy pending confirmation", REJECTED: "Legacy rejected" };
const historyActionLabels: Record<string, string> = { CREATED: "Record created", CORRECTED: "Record corrected", SUBMITTED: "Submitted for acknowledgement", ACKNOWLEDGE: "Roles acknowledged", ACCEPT: "Acknowledged by a peer", NEEDS_CHANGES: "Changes requested", DISPUTE: "Disputed", INSUFFICIENT_INFORMATION: "Not enough information", PROPOSED: "Legacy pending confirmation", CONFIRMED: "Legacy academic confirmation", REJECTED: "Legacy rejected" };

export { ContributionEditor, type ContributionEditorInitialScope } from "./contribution-editor";
import { ContributionEditor } from "./contribution-editor";

export function WorkDetail({ projectId, item, currentUserId, readOnly, edit }: { projectId: string; item: WorkContribution; currentUserId: string; readOnly: boolean; edit?: () => void }) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [note, setNote] = useState("");
  const [feedbackMenuOpen, setFeedbackMenuOpen] = useState(false);
  const [selectedFeedback, setSelectedFeedback] = useState<"INSUFFICIENT_INFORMATION" | "NEEDS_CHANGES" | "DISPUTE" | null>(null);
  const [expandedRoleUsers, setExpandedRoleUsers] = useState<Record<string, boolean>>({});
  const submit = useWorkspaceCommand(projectId, () => contributionsApi.submit(projectId, item.id, item.version));
  const review = useWorkspaceCommand(projectId, (decision: string) => contributionsApi.review(projectId, item.id, { expectedVersion: item.version, decision, note }));
  useUnsavedWorkspace(Boolean(note.trim()) || review.isPending);
  const dateFormatter = new Intl.DateTimeFormat(language, { dateStyle: "medium" });
  const formatDate = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value.slice(0, 10) : dateFormatter.format(parsed);
  };

  const viewer = item.viewerId || currentUserId;
  const creator = item.createdBy.id === viewer;
  const myPositiveReview = item.reviews.find(r => r.version === item.version && r.userId === viewer && ["ACKNOWLEDGE", "ACCEPT"].includes(r.decision));
  const responded = Boolean(myPositiveReview);
  const confirmedByOther = !responded && item.status === "ACCEPTED" && Boolean(item.confirmation);
  const showCompactStatusBar = responded || confirmedByOther;
  const acknowledge = item.reviewActions.includes("ACKNOWLEDGE"), accept = item.reviewActions.includes("ACCEPT");
  const secondaryActions = (["INSUFFICIENT_INFORMATION", "NEEDS_CHANGES", "DISPUTE"] as const).filter(action => item.reviewActions.includes(action));
  const secondaryActionLabel = (action: "INSUFFICIENT_INFORMATION" | "NEEDS_CHANGES" | "DISPUTE") =>
    action === "INSUFFICIENT_INFORMATION" ? t("contributionFlow.needsInfo")
      : action === "NEEDS_CHANGES" ? t("Request changes")
        : t("contributionFlow.disagree");
  const hasEvidence = Boolean(item.evidence.trim() || item.evidenceRefs.length > 0 || (item.externalEvidence?.length ?? 0) > 0 || item.writingEvidence);
  const editableDraft = !readOnly && creator && item.canManage && item.status === "DRAFT";
  const checkSolo = editableDraft && !hasEvidence;
  const people = useWorkspaceResource(projectId, "contribution-people", () => contributionsApi.people(projectId), null, checkSolo);
  const missingEvidence = checkSolo && people.data?.canSelfRecord !== true;
  const missingRoles = editableDraft && item.writingEvidence && !item.participants.some(person => person.roles.length);
  const needsEvidenceForAccept = !acknowledge && accept && !hasEvidence;
  const showCreatorMissingEvidenceBanner = !readOnly && creator && item.status === "SUBMITTED" && !hasEvidence;
  const trimmedNoteLen = note.trim().length;
  const requiresNote = selectedFeedback === "NEEDS_CHANGES" || selectedFeedback === "DISPUTE";
  const resolvedCategory = item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(p => p.roles));

  const statusTone = item.confirmation
    ? {
        badge: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        dot: "bg-emerald-500",
      }
    : item.status === "DISPUTED"
      ? {
          badge: "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
          dot: "bg-rose-500",
        }
      : item.status === "SUBMITTED" || item.status === "NEEDS_CHANGES"
        ? {
            badge: "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300",
            dot: "bg-amber-500",
          }
        : {
            badge: "border-border bg-muted/50 text-muted-foreground",
            dot: "bg-muted-foreground/60",
          };

  const MAX_VISIBLE_ROLES = 5;

  return <article className="contribution-detail !pt-1 !border-t-0 !gap-4">
    {/* Header + Meta */}
    <header className="flex-col !items-start !gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium ${statusTone.badge}`}>
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusTone.dot}`} aria-hidden="true" />
          <span>{t(item.confirmation ? "contributionFlow.independent" : item.status === "ACCEPTED" ? "contributionFlow.declared" : contributionStatusLabels[item.status] ?? "contributionFlow.declared")}</span>
        </Badge>
        <Badge variant="outline" className="rounded-md border-border/80 bg-muted/35 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {t(CONTRIBUTION_CATEGORY_META[resolvedCategory]?.title ?? resolvedCategory)}
        </Badge>
      </div>
      <h3 className="text-[17px] font-semibold leading-snug tracking-[-0.015em] text-foreground break-words">{item.title}</h3>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
        <span className="inline-flex items-center gap-1">
          {item.source === "MANUAL"
            ? <Globe className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
            : <Layers className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />}
          <span>{t(item.source === "MANUAL" ? "Offline or external work" : item.source === "WORKSPACE" ? "Work in LumiGap" : "Legacy academic record")}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
          <span>{formatDate(item.workDate)}</span>
        </span>
        {item.confirmation && (
          <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
            <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t("contributionFlow.confirmedBy", { name: item.confirmation.name, version: item.confirmation.version })}</span>
          </span>
        )}
      </div>
    </header>

    {/* Work description in a quiet recessed well */}
    {item.description?.trim() && (
      <div className="rounded-lg border border-border/60 bg-[var(--pw-sidebar,hsl(var(--muted)/0.35))] px-3.5 py-2.5">
        <p className="contribution-prose !text-[13.5px] !leading-relaxed text-foreground/90">{item.description}</p>
      </div>
    )}

    {/* Contributors */}
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h4 className="!text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t("Contributors")} ({item.participants.length})
        </h4>
      </div>
      <ul className="divide-y divide-border/70 rounded-lg border border-border/80 bg-card">
        {item.participants.map(p => {
          const isCreatorParticipant = p.userId === item.createdBy.id;
          const isAcked = item.reviews.some(r => r.version === item.version && r.userId === p.userId && r.decision === "ACKNOWLEDGE");
          const participantStatus = isCreatorParticipant
            ? t("Declared by record creator")
            : isAcked
              ? t("Roles acknowledged")
              : t("Attribution awaiting acknowledgement");
          const statusDotClass = isCreatorParticipant
            ? "bg-muted-foreground/55"
            : isAcked
              ? "bg-emerald-500"
              : "bg-amber-500";
          const statusTextClass = isCreatorParticipant
            ? "text-muted-foreground"
            : isAcked
              ? "text-emerald-700 dark:text-emerald-300"
              : "text-amber-800 dark:text-amber-300";

          const expanded = Boolean(expandedRoleUsers[p.userId]);
          const visibleRoles = expanded ? p.roles : p.roles.slice(0, MAX_VISIBLE_ROLES);
          const hiddenCount = p.roles.length - visibleRoles.length;

          return (
            <li key={p.userId} className="p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <UserAvatar
                    name={p.name}
                    className="h-6 w-6 rounded-full border-border/80 bg-muted/60 text-[10.5px] text-foreground"
                  />
                  <strong className="truncate text-[13.5px] font-semibold text-foreground">{p.name}</strong>
                </div>
                <span className={`inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium ${statusTextClass}`}>
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`} aria-hidden="true" />
                  <span>{participantStatus}</span>
                </span>
              </div>

              {p.roles.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pl-8">
                  {visibleRoles.map(role => {
                    const level = p.participation?.[role];
                    const label = [
                      t(creditLabels[role] ?? role),
                      level && level !== "UNSPECIFIED" ? t(`recognition.level.${level}`) : "",
                    ].filter(Boolean).join(" · ");
                    return (
                      <span
                        key={role}
                        className="inline-flex items-center rounded-[5px] border border-border/80 bg-[var(--pw-sidebar,hsl(var(--muted)/0.4))] px-2 py-0.5 text-[11.5px] font-medium text-foreground/85"
                      >
                        {label}
                      </span>
                    );
                  })}
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedRoleUsers(prev => ({ ...prev, [p.userId]: true }))}
                      className="inline-flex items-center rounded-[5px] border border-dashed border-border px-2 py-0.5 text-[11.5px] font-medium text-primary hover:bg-muted/60"
                    >
                      {isVi ? `+${hiddenCount} vai trò khác` : `+${hiddenCount} more`}
                    </button>
                  )}
                  {expanded && p.roles.length > MAX_VISIBLE_ROLES && (
                    <button
                      type="button"
                      onClick={() => setExpandedRoleUsers(prev => ({ ...prev, [p.userId]: false }))}
                      className="inline-flex items-center rounded-[5px] px-1.5 py-0.5 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      {isVi ? "Thu gọn" : "Show less"}
                    </button>
                  )}
                </div>
              ) : (
                <p className="pl-8 text-xs italic text-muted-foreground">{t("No role specified")}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>

    {/* Research outcome */}
    {item.outcome && (
      <section className="space-y-1.5">
        <h4 className="!text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">{t("Research outcome")}</h4>
        <p className="contribution-prose !text-[13.5px] !leading-relaxed text-foreground/90">{item.outcome}</p>
      </section>
    )}

    {/* Evidence and deliverables */}
    <section className="space-y-2">
      <h4 className="!text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">{t("Evidence and deliverables")}</h4>
      {(item.evidenceRefs.length > 0 || (item.externalEvidence?.length ?? 0) > 0) && (
        <ul className="divide-y divide-border/70 rounded-lg border border-border/80 bg-card">
          {item.evidenceRefs.map(r => {
            const detail = item.evidenceRefDetails?.find(d => d.kind === r.kind && d.id === r.id);
            const typeText = t(r.kind === "MANUSCRIPT" || r.kind === "SUBMISSION" ? "Manuscript scope for this work" : r.kind === "TASK" ? "Task or deliverable" : linkLabels[r.kind as keyof typeof linkLabels] ?? r.kind);
            const rawHeading = detail?.available === false ? t("Artifact unavailable or removed") : (detail?.label?.trim() || typeText);
            const heading = detail?.available !== false && r.kind === "MANUSCRIPT_SNAPSHOT" && detail?.label?.trim()
              ? formatSnapshotRefLabel(detail.label.trim(), language)
              : rawHeading;
            return (
              <li key={`${r.kind}:${r.id}`} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <strong className="block text-[13.5px] font-medium text-foreground break-words">
                    {heading}
                  </strong>
                  {heading !== typeText && (
                    <small className="block text-xs text-muted-foreground">{typeText}</small>
                  )}
                </div>
                <div className="shrink-0 pt-0.5 text-xs">
                  <ContributionArtifactReference projectId={projectId} link={r} detail={detail} compactLabel />
                </div>
              </li>
            );
          })}
          {item.externalEvidence?.map((entry, index) => (
            <li key={`ext:${index}`} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <strong className="block text-[13.5px] font-medium text-foreground break-words">{entry.label}</strong>
                <small className="block text-xs text-muted-foreground">
                  {[t(`recognition.evidence.${entry.kind}`), entry.version, entry.scope].filter(Boolean).join(" · ")}
                </small>
                <p className="text-[11px] text-muted-foreground">
                  {t(entry.githubVerification === "VERIFIED" ? "GitHub reference checked. Contribution self-reported." : "External evidence not verified")}
                </p>
              </div>
              <div className="shrink-0 pt-0.5 text-xs">
                {/^https?:\/\//i.test(entry.url) ? (
                  <a href={entry.url} target="_blank" rel="noopener noreferrer" className="coord-inline-link">
                    {t("Open evidence source")}
                  </a>
                ) : (
                  <span className="text-muted-foreground">{t("Artifact unavailable or removed")}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!(item.writingEvidence && !item.writingEvidence.fileId && item.evidenceRefs.some(r => r.kind === "MANUSCRIPT_SNAPSHOT" && r.id === item.writingEvidence?.snapshotId)) ? (
        <ContributionWritingEvidenceLink projectId={projectId} evidence={item.writingEvidence} />
      ) : null}
      {item.evidence.trim() ? (() => {
        const parsedWriting = parseRetainedWritingEvidence(item.evidence, isVi);
        if (parsedWriting) {
          return (
            <div className="rounded-lg border border-border/60 bg-muted/25 px-3 py-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {isVi ? "Số liệu phần viết đính kèm" : "Attached writing statistics"}
                </p>
                {parsedWriting.scope ? (
                  <span className="text-[11px] text-muted-foreground">{parsedWriting.scope}</span>
                ) : null}
              </div>
              <p className="text-xs font-medium text-foreground">{parsedWriting.summary}</p>
              <details className="text-[11px] text-muted-foreground">
                <summary className="cursor-pointer hover:text-foreground">
                  {isVi ? "Xem mã kiểm chứng kỹ thuật" : "View technical verification metadata"}
                </summary>
                <p className="mt-1 break-all font-mono text-[10.5px] leading-relaxed text-muted-foreground/90">
                  {parsedWriting.rawText}
                </p>
              </details>
            </div>
          );
        }
        return (
          <div className="rounded-lg border border-border/60 bg-muted/25 px-3 py-2 space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground">{t("Text explanation")}</p>
            <p className="contribution-prose !text-xs !leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">{item.evidence}</p>
          </div>
        );
      })() : showCreatorMissingEvidenceBanner ? (
        <div role="status" className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div className="min-w-0 space-y-0.5 leading-relaxed">
            <p className="font-medium">{isVi ? "Chưa có minh chứng đính kèm" : "No supporting evidence attached"}</p>
            <p className="text-amber-900/85 dark:text-amber-200/85">{t("contributionFlow.creatorWaitingNoEvidence")}</p>
          </div>
        </div>
      ) : !hasEvidence ? (
        <p className="rounded-lg border border-dashed border-border/80 px-3 py-2 text-xs text-muted-foreground">
          {t("No explanatory evidence provided")}
        </p>
      ) : null}
    </section>

    {item.evidenceChanged && <p role="status" className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">{t("contributionFlow.evidenceChanged")}</p>}

    {!readOnly && creator && item.status === "SUBMITTED" && hasEvidence && (
      <p role="status" className="rounded-lg border border-border/80 bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
        {t("contributionFlow.creatorWaiting")}
      </p>
    )}
    {checkSolo && people.isError && <WorkspaceError error={people.error} retry={() => void people.refetch()} />}
    {missingEvidence && people.isSuccess && (
      <p role="status" className="text-sm text-muted-foreground">
        {isVi ? "Hãy sửa bản nháp để thêm minh chứng, liên kết hoặc ghi chú trước khi gửi xác nhận." : "Edit the draft to add evidence, a link or an explanation before submitting."}
      </p>
    )}
    {missingRoles && <p role="status" className="text-sm text-muted-foreground">{t("Choose the CRediT roles that describe the work before submitting this writing declaration.")}</p>}
    {!readOnly && creator && item.canManage && (
      <div className="contribution-actions">
        {edit && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={async () => { if (await canLeaveWorkspace()) edit?.(); }}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {item.status === "DRAFT"
                ? t("Edit draft")
                : item.status === "SUBMITTED"
                  ? (isVi ? "Chỉnh sửa & gửi lại" : "Edit & resubmit")
                  : t("Create a visible correction")}
            </span>
          </Button>
        )}
        {item.status === "DRAFT" && (
          <Button size="sm" disabled={submit.isPending || missingEvidence || Boolean(missingRoles)} onClick={() => submit.mutate()}>
            {t("Submit for acknowledgement")}
          </Button>
        )}
      </div>
    )}
    {!readOnly && item.reviewActions.length > 0 && <div className="contribution-response space-y-2.5">
      {showCompactStatusBar && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <span>
            {responded
              ? t("contributionFlow.alreadyAcknowledged", { version: item.version })
              : t("contributionFlow.confirmedBy", { name: item.confirmation!.name, version: item.confirmation!.version })}
          </span>
          {secondaryActions.length > 0 && (
            <DropdownMenu open={feedbackMenuOpen} onOpenChange={setFeedbackMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={review.isPending}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                >
                  <span>{language === "vi" ? "Báo sai sót / Phản hồi lại" : "Report an issue"}</span>
                  <ChevronDown
                    className={`h-3 w-3 transition-transform ${feedbackMenuOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="min-w-[14rem]">
                {secondaryActions.map(action => (
                  <DropdownMenuItem
                    key={action}
                    className={action === "DISPUTE" ? "text-destructive focus:bg-destructive/10 focus:text-destructive cursor-pointer" : "cursor-pointer"}
                    onSelect={() => setSelectedFeedback(action)}
                  >
                    {secondaryActionLabel(action)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      {needsEvidenceForAccept && !showCompactStatusBar && (
        <p role="status" className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
          {t("contributionFlow.evidenceRequiredBeforeAccept")}
        </p>
      )}
      {!showCompactStatusBar && (
        <div className="contribution-actions">
          {(acknowledge || accept) && (
            <Button disabled={review.isPending || item.evidenceChanged || needsEvidenceForAccept} onClick={() => review.mutate(acknowledge ? "ACKNOWLEDGE" : "ACCEPT", { onSuccess: () => { setNote(""); setSelectedFeedback(null); } })}>
              {t(acknowledge ? "contributionFlow.ackMine" : "contributionFlow.ackIndependent")}
            </Button>
          )}
          {secondaryActions.length > 0 && (
            <DropdownMenu open={feedbackMenuOpen} onOpenChange={setFeedbackMenuOpen}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={review.isPending}
                >
                  <span>{t("contributionFlow.otherFeedback")}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${feedbackMenuOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="bottom" align="start" sideOffset={6} className="min-w-[14rem]">
                {secondaryActions.map(action => (
                  <DropdownMenuItem
                    key={action}
                    className={action === "DISPUTE" ? "text-destructive focus:bg-destructive/10 focus:text-destructive cursor-pointer" : "cursor-pointer"}
                    onSelect={() => setSelectedFeedback(action)}
                  >
                    {secondaryActionLabel(action)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      {selectedFeedback && (
        <div className="contribution-feedback-box">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-sm font-medium">{secondaryActionLabel(selectedFeedback)}</strong>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              disabled={review.isPending}
              onClick={() => { setSelectedFeedback(null); setNote(""); }}
            >
              {t("Cancel")}
            </Button>
          </div>
          <label>
            <span className="sr-only">{t("Review feedback")}</span>
            <textarea
              value={note}
              disabled={review.isPending}
              maxLength={2000}
              rows={3}
              placeholder={t("contributionFlow.reviewNotePlaceholder")}
              onChange={e => setNote(e.target.value)}
            />
          </label>
          {requiresNote && trimmedNoteLen < 10 && (
            <p className="text-xs text-muted-foreground">
              {trimmedNoteLen > 0
                ? t("contributionFlow.noteCharsRemaining", { remaining: 10 - trimmedNoteLen })
                : t("contributionFlow.noteRequiredHint")}
            </p>
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant={selectedFeedback === "DISPUTE" ? "destructive" : "default"}
              disabled={review.isPending || (requiresNote && trimmedNoteLen < 10)}
              onClick={() => review.mutate(selectedFeedback, { onSuccess: () => { setNote(""); setSelectedFeedback(null); } })}
            >
              {t("contributionFlow.submitFeedback")}
            </Button>
          </div>
        </div>
      )}
    </div>}
    {!readOnly && item.reviewActions.length > 0 && <p className="text-[11px] leading-relaxed text-muted-foreground -mt-1">
      {t("Acknowledgement confirms reported work, not its scientific quality or relative effort.")}
    </p>}
    {(submit.isError || review.isError) && <WorkspaceError error={submit.error ?? review.error} />}
    {item.reviews.length > 0 && (
      <section className="space-y-2">
        <h4 className="!text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">{t("Review feedback")}</h4>
        <ul className="divide-y divide-border/70 rounded-lg border border-border/80 bg-card">
          {item.reviews.map((r, i) => (
            <li key={`${r.userId}:${r.version}:${i}`} className="px-3 py-2.5 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span>
                  <strong className="font-medium text-foreground">{r.name}</strong>
                  <span className="text-muted-foreground">
                    {" · v"}{r.version}{" · "}
                    {t(
                      r.decision === "ACKNOWLEDGE"
                        ? "Roles acknowledged"
                        : r.decision === "ACCEPT"
                          ? "Acknowledged by a peer"
                          : r.decision === "DISPUTE"
                            ? "Disputed"
                            : r.decision === "INSUFFICIENT_INFORMATION"
                              ? "Not enough information"
                              : "Changes requested",
                    )}
                  </span>
                </span>
                <time dateTime={r.createdAt} className="text-muted-foreground tabular-nums">
                  {formatDate(r.createdAt)}
                </time>
              </div>
              {r.note && <p className="text-xs leading-relaxed text-foreground/90">{r.note}</p>}
            </li>
          ))}
        </ul>
      </section>
    )}
    {item.version > 1 && item.history.length > 0 && (
      <details className="group border-t border-border/60 pt-2.5 text-xs">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
          <History className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
          <span>{t("contributionFlow.revisionHistory")}</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10.5px] tabular-nums text-muted-foreground">
            {item.history.length}
          </span>
        </summary>
        <ol className="relative mt-2.5 ml-2 space-y-2.5 border-l border-border/80 pl-4">
          {item.history.map(h => {
            const snap = h.snapshot as { title?: string; participants?: unknown[]; status?: string } | undefined;
            const participantCount = Array.isArray(snap?.participants) ? snap.participants.length : null;
            const showSnapshotSummary = !item.mentorScoped && h.action === "CORRECTED" && (snap?.title || participantCount !== null);
            return (
              <li className="relative space-y-0.5" key={h.id}>
                <span
                  aria-hidden="true"
                  className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full border border-background ${
                    h.version < item.version ? "bg-muted-foreground/45" : "bg-primary"
                  }`}
                />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-foreground/80">
                      v{h.version}
                    </span>
                    <strong className="font-medium text-foreground">
                      {t(historyActionLabels[h.action] ?? h.action)}
                    </strong>
                    {h.version < item.version && (
                      <span className="text-[11px] text-muted-foreground">· {t("recognition.state.SUPERSEDED")}</span>
                    )}
                  </span>
                  <time dateTime={h.createdAt} className="text-[11.5px] text-muted-foreground tabular-nums">
                    {formatDate(h.createdAt)}
                  </time>
                </div>
                {h.note && <p className="text-xs leading-relaxed text-muted-foreground">{h.note}</p>}
                {showSnapshotSummary && (
                  <p className="text-[11px] text-muted-foreground">
                    {[
                      snap?.title ? (isVi ? `Tiêu đề: ${snap.title}` : `Title: ${snap.title}`) : null,
                      participantCount !== null ? (isVi ? `${participantCount} người đóng góp` : `${participantCount} contributors`) : null,
                    ].filter(Boolean).join(" · ")}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </details>
    )}
  </article>;
}

export function WorkContributionsPanel({ projectId, currentUserId, readOnly, mentorView = false, initialFilter = "TEAM", initialCreate = false, initialRecordId, showCreateAction = true }: { projectId: string; currentUserId: string; readOnly: boolean; mentorView?: boolean; initialFilter?: string; initialCreate?: boolean; initialRecordId?: string; showCreateAction?: boolean }) {
  const [routeParams, setRouteParams] = useSearchParams();
  const { t } = useI18n(); const [q, setQ] = useState(""); const [filter, setFilter] = useState(mentorView ? "MINE" : initialFilter); const [page, setPage] = useState(1); const [selected, setSelected] = useState<string | null>(initialRecordId ?? routeParams.get("contributionId")); const [editor, setEditor] = useState<"new" | WorkContribution | null>(initialCreate ? "new" : null);
  const list = useWorkspaceResource(projectId, "work-contributions", () => contributionsApi.work(projectId, { q, filter, page, pageSize: 20, ...(routeParams.get("memberId") ? { memberId: routeParams.get("memberId") } : {}), ...(routeParams.get("creditRole") ? { role: routeParams.get("creditRole") } : {}) }), { q, filter, page, memberId: routeParams.get("memberId"), role: routeParams.get("creditRole") });
  const detail = useWorkspaceResource(projectId, "work-contribution-detail", () => contributionsApi.detail(projectId, selected!), selected, Boolean(selected));
  const editLinkedDraft = !readOnly && routeParams.get("editContribution") === "1" && detail.data?.canManage && detail.data.status === "DRAFT" ? detail.data : null;
  const finish = (record?: WorkContribution) => {
    const closingDirectLinkedEdit = !record && Boolean(editLinkedDraft) && !editor;
    setEditor(null);
    if (record) setSelected(record.id);
    else if (closingDirectLinkedEdit) setSelected(null);
    setRouteParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete("newContribution");
      next.delete("editContribution");
      if (record) next.set("contributionId", record.id);
      else if (closingDirectLinkedEdit) next.delete("contributionId");
      return next;
    }, { replace: true });
  };
  const activeEditor = editor ?? editLinkedDraft;
  if (activeEditor) return <ContributionEditor mentorView={mentorView} key={typeof activeEditor === "string" ? "new" : `${activeEditor.id}:${activeEditor.version}`} projectId={projectId} currentUserId={list.data?.currentActorId ?? currentUserId} existing={typeof activeEditor === "string" ? undefined : activeEditor} readOnly={readOnly} close={() => finish()} saved={record => finish(record)} />;
  return <div data-no-i18n className="contribution-section"><div className="contribution-filters"><label>{t("Search contributions")}<input type="search" value={q} maxLength={200} onChange={e => { setQ(e.target.value); setPage(1); }} /></label><label>{t("Show")}<select value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>{!mentorView && <option value="TEAM">{t("Team contributions")}</option>}<option value="MINE">{t("My contributions")}</option><option value="PENDING">{t("Pending acknowledgements")}</option><option value="DISPUTED">{t("Disputed records")}</option></select></label>{!readOnly && showCreateAction && <Button disabled={!list.data?.currentActorId} onClick={async () => { if (await canLeaveWorkspace()) setEditor("new"); }}>{t("Declare contribution")}</Button>}</div>
    {list.isLoading ? <WorkspaceLoading /> : list.isError ? <WorkspaceError error={list.error} retry={() => void list.refetch()} /> : <>{!list.data?.items.length && <p className="contribution-empty">{t("Record literature synthesis, experiments, analysis or other work, including work done outside LumiGap.")}</p>}<ul className="contribution-list">{list.data?.items.map(item => { const cat = item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(p => p.roles)); return <li key={item.id}><button type="button" aria-pressed={selected === item.id} onClick={async () => { if (item.id === selected || await canLeaveWorkspace()) setSelected(item.id); }}><span><strong>{item.title}</strong><small>{t(CONTRIBUTION_CATEGORY_META[cat]?.title ?? cat)} · {item.participants.map(p => p.name).join(", ")} · {contributionDate(item.workDate)}</small></span><Badge variant="outline">{t(contributionStatusLabels[item.status] ?? item.status)}</Badge></button></li>; })}</ul><WorkspacePager data={list.data} page={page} onPage={setPage} /></>}
    {selected && (detail.isLoading ? <WorkspaceLoading /> : detail.isError ? <WorkspaceError error={detail.error} retry={() => void detail.refetch()} /> : detail.data && <WorkDetail key={detail.data.id} projectId={projectId} item={detail.data} currentUserId={currentUserId} readOnly={readOnly} edit={() => setEditor(detail.data!)} />)}
  </div>;
}
