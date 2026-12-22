import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import {
  creditRoleMetadata,
  inferContributionCategoryFromRoles,
  type CreditRole,
  type WorkContribution,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { useWorkspaceCommand, useWorkspaceResource } from "../hooks/use-workspace";
import { canLeaveWorkspace, WorkspaceError, WorkspaceLoading, WorkspacePager, useUnsavedWorkspace, linkLabels } from "./workspace-common";
import { ContributionArtifactReference, ContributionWritingEvidenceLink } from "./contribution-artifact-link";
import { contributionDate } from "../utils/contribution-date";
import { CONTRIBUTION_CATEGORY_META } from "../utils/contribution-percentage";

export const creditLabels = Object.fromEntries(Object.entries(creditRoleMetadata).map(([code, metadata]) => [code, metadata.name])) as Record<CreditRole, string>;
export const contributionStatusLabels: Record<string, string> = { DRAFT: "Draft", SUBMITTED: "Pending acknowledgement", ACCEPTED: "Acknowledged by a peer", NEEDS_CHANGES: "Changes requested", DISPUTED: "Disputed", SELF_RECORDED: "Self-recorded", CONFIRMED: "Legacy academic confirmation", PENDING_CONFIRMATION: "Legacy pending confirmation", REJECTED: "Legacy rejected" };
const historyActionLabels: Record<string, string> = { CREATED: "Record created", CORRECTED: "Record corrected", SUBMITTED: "Submitted for acknowledgement", ACKNOWLEDGE: "Roles acknowledged", ACCEPT: "Acknowledged by a peer", NEEDS_CHANGES: "Changes requested", DISPUTE: "Disputed", INSUFFICIENT_INFORMATION: "Not enough information", PROPOSED: "Legacy pending confirmation", CONFIRMED: "Legacy academic confirmation", REJECTED: "Legacy rejected" };

export { ContributionEditor, type ContributionEditorInitialScope } from "./contribution-editor";
import { ContributionEditor } from "./contribution-editor";

export function WorkDetail({ projectId, item, currentUserId, readOnly, edit }: { projectId: string; item: WorkContribution; currentUserId: string; readOnly: boolean; edit?: () => void }) {
  const { t, language } = useI18n();
  const [note, setNote] = useState("");
  const [feedbackMenuOpen, setFeedbackMenuOpen] = useState(false);
  const [selectedFeedback, setSelectedFeedback] = useState<"INSUFFICIENT_INFORMATION" | "NEEDS_CHANGES" | "DISPUTE" | null>(null);
  const feedbackMenuRef = useRef<HTMLDivElement | null>(null);
  const submit = useWorkspaceCommand(projectId, () => contributionsApi.submit(projectId, item.id, item.version));
  const review = useWorkspaceCommand(projectId, (decision: string) => contributionsApi.review(projectId, item.id, { expectedVersion: item.version, decision, note }));
  useUnsavedWorkspace(Boolean(note.trim()) || review.isPending);
  const dateFormatter = new Intl.DateTimeFormat(language, { dateStyle: "medium" });
  const formatDate = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value.slice(0, 10) : dateFormatter.format(parsed);
  };

  useEffect(() => {
    if (!feedbackMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (feedbackMenuRef.current && !feedbackMenuRef.current.contains(event.target as Node)) {
        setFeedbackMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFeedbackMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [feedbackMenuOpen]);

  const viewer = item.viewerId || currentUserId;
  const creator = item.createdBy.id === viewer;
  const myPositiveReview = item.reviews.find(r => r.version === item.version && r.userId === viewer && ["ACKNOWLEDGE", "ACCEPT"].includes(r.decision));
  const responded = Boolean(myPositiveReview);
  const acknowledge = item.reviewActions.includes("ACKNOWLEDGE"), accept = item.reviewActions.includes("ACCEPT");
  const secondaryActions = (["INSUFFICIENT_INFORMATION", "NEEDS_CHANGES", "DISPUTE"] as const).filter(action => item.reviewActions.includes(action));
  const secondaryActionLabel = (action: "INSUFFICIENT_INFORMATION" | "NEEDS_CHANGES" | "DISPUTE") =>
    action === "INSUFFICIENT_INFORMATION" ? t("contributionFlow.needsInfo")
      : action === "NEEDS_CHANGES" ? t("Request changes")
        : t("contributionFlow.disagree");
  const hasEvidence = Boolean(item.evidence.trim() || item.evidenceRefs.length > 0 || (item.externalEvidence?.length ?? 0) > 0 || item.writingEvidence);
  const needsEvidenceForAccept = !acknowledge && accept && !hasEvidence;
  const trimmedNoteLen = note.trim().length;
  const requiresNote = selectedFeedback === "NEEDS_CHANGES" || selectedFeedback === "DISPUTE";
  const resolvedCategory = item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(p => p.roles));
  return <article className="contribution-detail !pt-2 !border-t-0 space-y-5">
    {/* Header + Meta */}
    <header className="flex-col !items-start !gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className="text-[11px] font-medium">
          {t(CONTRIBUTION_CATEGORY_META[resolvedCategory]?.title ?? resolvedCategory)}
        </Badge>
        <Badge
          variant="outline"
          className={`text-[11px] font-medium ${
            item.confirmation
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : item.status === "DISPUTED" || item.status === "NEEDS_CHANGES"
                ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                : ""
          }`}
        >
          {t(item.confirmation ? "contributionFlow.independent" : item.status === "ACCEPTED" ? "contributionFlow.declared" : contributionStatusLabels[item.status] ?? "contributionFlow.declared")}
        </Badge>
      </div>
      <h3 className="text-base font-semibold leading-snug text-foreground">{item.title}</h3>
      <p className="text-xs text-muted-foreground tabular-nums">
        {t("Source")}: {t(item.source === "MANUAL" ? "Offline or external work" : item.source === "WORKSPACE" ? "Work in LumiGap" : "Legacy academic record")}
        {" · "}
        {formatDate(item.workDate)}
        {item.confirmation && (
          <>
            {" · "}
            <span className="text-foreground/85 font-medium">
              {t("contributionFlow.confirmedBy", { name: item.confirmation.name, version: item.confirmation.version })}
            </span>
          </>
        )}
      </p>
    </header>

    <p className="contribution-prose !text-sm !leading-relaxed text-foreground/95">{item.description}</p>

    {/* Contributors */}
    <section className="space-y-2">
      <h4 className="!text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Contributors")}</h4>
      <ul className="divide-y divide-border/70 border-y border-border/70">
        {item.participants.map(p => {
          const participantStatus =
            p.userId === item.createdBy.id
              ? t("Declared by record creator")
              : item.reviews.some(r => r.version === item.version && r.userId === p.userId && r.decision === "ACKNOWLEDGE")
                ? t("Roles acknowledged")
                : t("Attribution awaiting acknowledgement");
          const rolesSummary =
            p.roles
              .map(role => {
                const level = p.participation?.[role];
                return [
                  t(creditLabels[role] ?? role),
                  level && level !== "UNSPECIFIED" ? t(`recognition.level.${level}`) : "",
                ].filter(Boolean).join(" · ");
              })
              .join(", ") || t("No role specified");
          return (
            <li key={p.userId} className="py-2.5 space-y-0.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-sm font-medium text-foreground">{p.name}</strong>
                <small className="text-xs text-muted-foreground">{participantStatus}</small>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{rolesSummary}</p>
            </li>
          );
        })}
      </ul>
    </section>

    {/* Research outcome */}
    {item.outcome && (
      <section className="space-y-1.5">
        <h4 className="!text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Research outcome")}</h4>
        <p className="contribution-prose !text-sm !leading-relaxed text-foreground/95">{item.outcome}</p>
      </section>
    )}

    {/* Evidence and deliverables */}
    <section className="space-y-2">
      <h4 className="!text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Evidence and deliverables")}</h4>
      {(item.evidenceRefs.length > 0 || (item.externalEvidence?.length ?? 0) > 0) && (
        <ul className="divide-y divide-border/70 border-y border-border/70">
          {item.evidenceRefs.map(r => {
            const detail = item.evidenceRefDetails?.find(d => d.kind === r.kind && d.id === r.id);
            const typeText = t(r.kind === "MANUSCRIPT" || r.kind === "SUBMISSION" ? "Manuscript scope for this work" : r.kind === "TASK" ? "Task or deliverable" : linkLabels[r.kind as keyof typeof linkLabels] ?? r.kind);
            const heading = detail?.available === false ? t("Artifact unavailable or removed") : (detail?.label?.trim() || typeText);
            return (
              <li key={`${r.kind}:${r.id}`} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <strong className="block text-sm font-medium text-foreground break-words">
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
            <li key={`ext:${index}`} className="flex flex-wrap items-start justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-0.5">
                <strong className="block text-sm font-medium text-foreground break-words">{entry.label}</strong>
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
      <ContributionWritingEvidenceLink projectId={projectId} evidence={item.writingEvidence} />
      {item.evidence.trim() ? (
        <div className="rounded-md border border-border/60 bg-muted/25 px-3 py-2 space-y-1">
          <p className="text-[11px] font-medium text-muted-foreground">{t("Text explanation")}</p>
          <p className="contribution-prose !text-xs !leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">{item.evidence}</p>
        </div>
      ) : !hasEvidence ? (
        <p className="text-xs text-muted-foreground">{t("No explanatory evidence provided")}</p>
      ) : null}
    </section>

    {item.evidenceChanged && <p role="status" className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">{t("contributionFlow.evidenceChanged")}</p>}

    {!readOnly && creator && item.status === "SUBMITTED" && (
      <p role="status" className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        {t(hasEvidence ? "contributionFlow.creatorWaiting" : "contributionFlow.creatorWaitingNoEvidence")}
      </p>
    )}
    {!readOnly && creator && item.canManage && <div className="contribution-actions">{edit && <Button size="sm" variant="outline" onClick={async () => { if (await canLeaveWorkspace()) edit?.(); }}>{t(item.status === "DRAFT" ? "Edit draft" : "Create a visible correction")}</Button>}{item.status === "DRAFT" && <Button size="sm" disabled={submit.isPending} onClick={() => submit.mutate()}>{t("Submit for acknowledgement")}</Button>}</div>}
    {!readOnly && item.reviewActions.length > 0 && <div className="contribution-response space-y-2.5">
      {responded && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          <span>{t("contributionFlow.alreadyAcknowledged", { version: item.version })}</span>
          {secondaryActions.length > 0 && (
            <div className="relative" ref={feedbackMenuRef}>
              <button
                type="button"
                disabled={review.isPending}
                aria-expanded={feedbackMenuOpen}
                aria-haspopup="menu"
                onClick={() => setFeedbackMenuOpen(open => !open)}
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
              >
                <span>{language === "vi" ? "Báo sai sót / Phản hồi lại" : "Report an issue"}</span>
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              </button>
              {feedbackMenuOpen && (
                <div className="contribution-feedback-menu right-0 left-auto" role="menu">
                  {secondaryActions.map(action => (
                    <button
                      key={action}
                      type="button"
                      role="menuitem"
                      className={action === "DISPUTE" ? "contribution-feedback-item contribution-feedback-item--danger" : "contribution-feedback-item"}
                      onClick={() => {
                        setSelectedFeedback(action);
                        setFeedbackMenuOpen(false);
                      }}
                    >
                      {secondaryActionLabel(action)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {needsEvidenceForAccept && !responded && (
        <p role="status" className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
          {t("contributionFlow.evidenceRequiredBeforeAccept")}
        </p>
      )}
      {!responded && (
        <div className="contribution-actions">
          {(acknowledge || accept) && (
            <Button disabled={review.isPending || item.evidenceChanged || needsEvidenceForAccept} onClick={() => review.mutate(acknowledge ? "ACKNOWLEDGE" : "ACCEPT", { onSuccess: () => { setNote(""); setSelectedFeedback(null); } })}>
              {t(acknowledge ? "contributionFlow.ackMine" : "contributionFlow.ackIndependent")}
            </Button>
          )}
          {secondaryActions.length > 0 && (
            <div className="relative" ref={feedbackMenuRef}>
              <Button
                type="button"
                variant="outline"
                disabled={review.isPending}
                aria-expanded={feedbackMenuOpen}
                aria-haspopup="menu"
                onClick={() => setFeedbackMenuOpen(open => !open)}
              >
                <span>{t("contributionFlow.otherFeedback")}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </Button>
              {feedbackMenuOpen && (
                <div className="contribution-feedback-menu" role="menu">
                  {secondaryActions.map(action => (
                    <button
                      key={action}
                      type="button"
                      role="menuitem"
                      className={action === "DISPUTE" ? "contribution-feedback-item contribution-feedback-item--danger" : "contribution-feedback-item"}
                      onClick={() => {
                        setSelectedFeedback(action);
                        setFeedbackMenuOpen(false);
                      }}
                    >
                      {secondaryActionLabel(action)}
                    </button>
                  ))}
                </div>
              )}
            </div>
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
    {(submit.isError || review.isError) && <WorkspaceError error={submit.error ?? review.error} />}
    {item.reviews.length > 0 && (
      <section className="space-y-2">
        <h4 className="!text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Review feedback")}</h4>
        <ul className="divide-y divide-border/70 border-y border-border/70">
          {item.reviews.map((r, i) => (
            <li key={`${r.userId}:${r.version}:${i}`} className="py-2.5 space-y-1">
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
    <div className="space-y-2 pt-1">
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
        {t("Acknowledgement confirms reported work, not its scientific quality or relative effort.")}
      </p>
      {item.history.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
            {t("contributionFlow.revisionHistory")} ({item.history.length})
          </summary>
          <div className="mt-2 divide-y divide-border/60 border-t border-border/60">
            {item.history.map(h => (
              <div className="contribution-history-item py-2 space-y-1" key={h.id}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="font-medium text-foreground">
                    v{h.version} · {t(historyActionLabels[h.action] ?? h.action)}
                    {h.version < item.version ? ` · ${t("recognition.state.SUPERSEDED")}` : ""}
                  </strong>
                  <time className="text-muted-foreground tabular-nums">{formatDate(h.createdAt)}</time>
                </div>
                {h.note && <p className="text-muted-foreground">{h.note}</p>}
                {!item.mentorScoped && (
                  <details>
                    <summary className="text-[11px] text-muted-foreground hover:text-foreground">{t("Recorded snapshot")}</summary>
                    <pre className="mt-1 rounded-md text-[11px]">{JSON.stringify(h.snapshot, null, 2)}</pre>
                  </details>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  </article>;
}

export function WorkContributionsPanel({ projectId, currentUserId, readOnly, mentorView = false, initialFilter = "TEAM", initialCreate = false, initialRecordId, showCreateAction = true }: { projectId: string; currentUserId: string; readOnly: boolean; mentorView?: boolean; initialFilter?: string; initialCreate?: boolean; initialRecordId?: string; showCreateAction?: boolean }) {
  const [routeParams, setRouteParams] = useSearchParams();
  const { t } = useI18n(); const [q, setQ] = useState(""); const [filter, setFilter] = useState(mentorView ? "MINE" : initialFilter); const [page, setPage] = useState(1); const [selected, setSelected] = useState<string | null>(initialRecordId ?? routeParams.get("contributionId")); const [editor, setEditor] = useState<"new" | WorkContribution | null>(initialCreate ? "new" : null);
  const list = useWorkspaceResource(projectId, "work-contributions", () => contributionsApi.work(projectId, { q, filter, page, pageSize: 20, ...(routeParams.get("memberId") ? { memberId: routeParams.get("memberId") } : {}), ...(routeParams.get("creditRole") ? { role: routeParams.get("creditRole") } : {}) }), { q, filter, page, memberId: routeParams.get("memberId"), role: routeParams.get("creditRole") });
  const detail = useWorkspaceResource(projectId, "work-contribution-detail", () => contributionsApi.detail(projectId, selected!), selected, Boolean(selected));
  const finish = (record?: WorkContribution) => { setEditor(null); if (record) setSelected(record.id); setRouteParams(previous => { const next = new URLSearchParams(previous); next.delete("newContribution"); next.delete("editContribution"); if (record) next.set("contributionId", record.id); return next; }, { replace: true }); };
  const editLinkedDraft = !readOnly && routeParams.get("editContribution") === "1" && detail.data?.canManage && detail.data.status === "DRAFT" ? detail.data : null;
  const activeEditor = editor ?? editLinkedDraft;
  if (activeEditor) return <ContributionEditor mentorView={mentorView} key={typeof activeEditor === "string" ? "new" : `${activeEditor.id}:${activeEditor.version}`} projectId={projectId} currentUserId={list.data?.currentActorId ?? currentUserId} existing={typeof activeEditor === "string" ? undefined : activeEditor} readOnly={readOnly} close={() => finish()} saved={record => finish(record)} />;
  return <div data-no-i18n className="contribution-section"><div className="contribution-filters"><label>{t("Search contributions")}<input type="search" value={q} maxLength={200} onChange={e => { setQ(e.target.value); setPage(1); }} /></label><label>{t("Show")}<select value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>{!mentorView && <option value="TEAM">{t("Team contributions")}</option>}<option value="MINE">{t("My contributions")}</option><option value="PENDING">{t("Pending acknowledgements")}</option><option value="DISPUTED">{t("Disputed records")}</option></select></label>{!readOnly && showCreateAction && <Button disabled={!list.data?.currentActorId} onClick={async () => { if (await canLeaveWorkspace()) setEditor("new"); }}>{t("Declare contribution")}</Button>}</div>
    {list.isLoading ? <WorkspaceLoading /> : list.isError ? <WorkspaceError error={list.error} retry={() => void list.refetch()} /> : <>{!list.data?.items.length && <p className="contribution-empty">{t("Record literature synthesis, experiments, analysis or other work, including work done outside LumiGap.")}</p>}<ul className="contribution-list">{list.data?.items.map(item => { const cat = item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(p => p.roles)); return <li key={item.id}><button type="button" aria-pressed={selected === item.id} onClick={async () => { if (item.id === selected || await canLeaveWorkspace()) setSelected(item.id); }}><span><strong>{item.title}</strong><small>{t(CONTRIBUTION_CATEGORY_META[cat]?.title ?? cat)} · {item.participants.map(p => p.name).join(", ")} · {contributionDate(item.workDate)}</small></span><Badge variant="outline">{t(contributionStatusLabels[item.status] ?? item.status)}</Badge></button></li>; })}</ul><WorkspacePager data={list.data} page={page} onPage={setPage} /></>}
    {selected && (detail.isLoading ? <WorkspaceLoading /> : detail.isError ? <WorkspaceError error={detail.error} retry={() => void detail.refetch()} /> : detail.data && <WorkDetail key={detail.data.id} projectId={projectId} item={detail.data} currentUserId={currentUserId} readOnly={readOnly} edit={() => setEditor(detail.data!)} />)}
  </div>;
}
