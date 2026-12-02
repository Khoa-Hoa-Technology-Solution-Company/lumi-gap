import { useState } from "react";
import { useSearchParams } from "react-router-dom";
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
import { canLeaveWorkspace, WorkspaceError, WorkspaceLoading, WorkspacePager, useUnsavedWorkspace } from "./workspace-common";
import { ContributionArtifactReference } from "./contribution-artifact-link";
import { contributionDate } from "../utils/contribution-date";
import { CONTRIBUTION_CATEGORY_META } from "../utils/contribution-percentage";

export const creditLabels = Object.fromEntries(Object.entries(creditRoleMetadata).map(([code, metadata]) => [code, metadata.name])) as Record<CreditRole, string>;
export const contributionStatusLabels: Record<string, string> = { DRAFT: "Draft", SUBMITTED: "Pending acknowledgement", ACCEPTED: "Acknowledged by a peer", NEEDS_CHANGES: "Changes requested", DISPUTED: "Disputed", SELF_RECORDED: "Self-recorded", CONFIRMED: "Legacy academic confirmation", PENDING_CONFIRMATION: "Legacy pending confirmation", REJECTED: "Legacy rejected" };
const historyActionLabels: Record<string, string> = { CREATED: "Record created", CORRECTED: "Record corrected", SUBMITTED: "Submitted for acknowledgement", ACKNOWLEDGE: "Roles acknowledged", ACCEPT: "Acknowledged by a peer", NEEDS_CHANGES: "Changes requested", DISPUTE: "Disputed", INSUFFICIENT_INFORMATION: "Not enough information", PROPOSED: "Legacy pending confirmation", CONFIRMED: "Legacy academic confirmation", REJECTED: "Legacy rejected" };

export { ContributionEditor, type ContributionEditorInitialScope } from "./contribution-editor";
import { ContributionEditor } from "./contribution-editor";

export function WorkDetail({ projectId, item, currentUserId, readOnly, edit }: { projectId: string; item: WorkContribution; currentUserId: string; readOnly: boolean; edit?: () => void }) {
  const { t } = useI18n(); const [note, setNote] = useState("");
  const submit = useWorkspaceCommand(projectId, () => contributionsApi.submit(projectId, item.id, item.version));
  const review = useWorkspaceCommand(projectId, (decision: string) => contributionsApi.review(projectId, item.id, { expectedVersion: item.version, decision, note }));
  useUnsavedWorkspace(Boolean(note.trim()) || review.isPending);
  const viewer = item.viewerId || currentUserId;
  const creator = item.createdBy.id === viewer, responded = item.reviews.some(r => r.version === item.version && r.userId === viewer && ["ACKNOWLEDGE", "ACCEPT"].includes(r.decision));
  const acknowledge = item.reviewActions.includes("ACKNOWLEDGE"), accept = item.reviewActions.includes("ACCEPT");
  const resolvedCategory = item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(p => p.roles));
  return <article className="contribution-detail"><header><h3>{item.title}</h3><Badge variant="outline">{t(CONTRIBUTION_CATEGORY_META[resolvedCategory]?.title ?? resolvedCategory)}</Badge><Badge variant="outline">{t(contributionStatusLabels[item.status] ?? item.status)}</Badge><small>v{item.version}</small></header>
    <p className="contribution-prose">{item.description}</p><p>{t("Source")}: {t(item.source === "MANUAL" ? "Offline or external work" : item.source === "WORKSPACE" ? "Work in LumiGap" : "Legacy academic record")} · {contributionDate(item.workDate)}</p>
    <ul className="contribution-participants">{item.participants.map(p => <li key={p.userId}><strong>{p.name}</strong><span>{p.roles.map(role => [t(creditLabels[role] ?? role), p.participation?.[role] ? t(`recognition.level.${p.participation[role]}`) : ""].filter(Boolean).join(" · ")).join(", ") || t("No role specified")}</span><small>{p.userId === item.createdBy.id ? t("Declared by record creator") : item.reviews.some(r => r.version === item.version && r.userId === p.userId && r.decision === "ACKNOWLEDGE") ? t("Roles acknowledged") : t("Attribution awaiting acknowledgement")}</small></li>)}</ul>
    {item.outcome && <section><h4>{t("Research outcome")}</h4><p className="contribution-prose">{item.outcome}</p></section>}
    {item.recognitionSource && <p className="text-sm text-muted-foreground">{t(`recognition.source.${item.recognitionSource}`)} · {t(`recognition.state.${item.reconciliationStatus ?? "NOT_REVIEWED"}`)}</p>}
    {item.confirmation && <p className="contribution-note">{t("Independent confirmation covers reported work, not research quality or team consensus.")} {item.confirmation.name} · v{item.confirmation.version}</p>}
    <ul>{item.externalEvidence?.map((entry, index) => <li key={index}><a href={/^https?:\/\//i.test(entry.url) ? entry.url : undefined} target="_blank" rel="noopener noreferrer" className="text-primary underline">{entry.label}</a>{entry.version ? ` · ${entry.version}` : ""}</li>)}</ul>
    <h4>{t("Evidence and deliverables")}</h4><p className="contribution-prose">{item.evidence || t("No explanatory evidence provided")}</p>{item.evidenceRefs.map(r => <ContributionArtifactReference projectId={projectId} link={r} detail={item.evidenceRefDetails?.find(d => d.kind === r.kind && d.id === r.id)} key={`${r.kind}:${r.id}`} />)}
    <p className="contribution-note">{t("Acknowledgement confirms reported work, not its scientific quality or relative effort.")}</p>
    {!readOnly && creator && item.canManage && <div className="contribution-actions">{edit && <Button variant="outline" onClick={async () => { if (await canLeaveWorkspace()) edit?.(); }}>{t(item.status === "DRAFT" ? "Edit draft" : "Create a visible correction")}</Button>}{item.status === "DRAFT" && <Button disabled={submit.isPending} onClick={() => submit.mutate()}>{t("Submit for acknowledgement")}</Button>}</div>}
    {!readOnly && item.reviewActions.length > 0 && <div className="contribution-response"><label>{t("Review feedback")}<textarea value={note} disabled={review.isPending} maxLength={2000} onChange={e => setNote(e.target.value)} /></label><div className="contribution-actions">{!responded && (acknowledge || accept) && <Button disabled={review.isPending} onClick={() => review.mutate(acknowledge ? "ACKNOWLEDGE" : "ACCEPT", { onSuccess: () => setNote("") })}>{t(acknowledge ? "Acknowledge my roles" : "Acknowledge as independent peer")}</Button>}{item.reviewActions.includes("INSUFFICIENT_INFORMATION") && <Button variant="outline" disabled={review.isPending} onClick={() => review.mutate("INSUFFICIENT_INFORMATION", { onSuccess: () => setNote("") })}>{t("Not enough information")}</Button>}{item.reviewActions.includes("NEEDS_CHANGES") && <Button variant="outline" disabled={review.isPending || note.trim().length < 10} onClick={() => review.mutate("NEEDS_CHANGES", { onSuccess: () => setNote("") })}>{t("Request changes")}</Button>}{item.reviewActions.includes("DISPUTE") && <Button variant="outline" disabled={review.isPending || note.trim().length < 10} onClick={() => review.mutate("DISPUTE", { onSuccess: () => setNote("") })}>{t("Challenge attribution")}</Button>}</div></div>}
    {(submit.isError || review.isError) && <WorkspaceError error={submit.error ?? review.error} />}
    <h4>{t("Review feedback")}</h4><ul>{item.reviews.map((r, i) => <li key={`${r.userId}:${r.version}:${i}`}><strong>{r.name}</strong> · v{r.version} · {t(r.decision === "ACKNOWLEDGE" ? "Roles acknowledged" : r.decision === "ACCEPT" ? "Acknowledged by a peer" : r.decision === "DISPUTE" ? "Disputed" : r.decision === "INSUFFICIENT_INFORMATION" ? "Not enough information" : "Changes requested")}<p>{r.note}</p><time dateTime={r.createdAt}>{r.createdAt.slice(0, 10)}</time></li>)}</ul>
    <details><summary>{t("Revision history")}</summary>{item.history.map(h => <div className="contribution-history-item" key={h.id}><strong>v{h.version} · {t(historyActionLabels[h.action] ?? h.action)}{h.version < item.version ? ` · ${t("recognition.state.SUPERSEDED")}` : ""}</strong><p>{h.note}</p><time>{h.createdAt.slice(0, 10)}</time><details><summary>{t("Recorded snapshot")}</summary><pre>{JSON.stringify(h.snapshot, null, 2)}</pre></details></div>)}</details>
  </article>;
}

export function WorkContributionsPanel({ projectId, currentUserId, readOnly, mentorView = false, initialFilter = "TEAM", initialCreate = false, initialRecordId, showCreateAction = true }: { projectId: string; currentUserId: string; readOnly: boolean; mentorView?: boolean; initialFilter?: string; initialCreate?: boolean; initialRecordId?: string; showCreateAction?: boolean }) {
  const [routeParams, setRouteParams] = useSearchParams();
  const { t } = useI18n(); const [q, setQ] = useState(""); const [filter, setFilter] = useState(mentorView ? "MINE" : initialFilter); const [page, setPage] = useState(1); const [selected, setSelected] = useState<string | null>(initialRecordId ?? routeParams.get("contributionId")); const [editor, setEditor] = useState<"new" | WorkContribution | null>(initialCreate ? "new" : null);
  const list = useWorkspaceResource(projectId, "work-contributions", () => contributionsApi.work(projectId, { q, filter, page, pageSize: 20, ...(routeParams.get("memberId") ? { memberId: routeParams.get("memberId") } : {}), ...(routeParams.get("creditRole") ? { role: routeParams.get("creditRole") } : {}) }), { q, filter, page, memberId: routeParams.get("memberId"), role: routeParams.get("creditRole") });
  const detail = useWorkspaceResource(projectId, "work-contribution-detail", () => contributionsApi.detail(projectId, selected!), selected, Boolean(selected));
  const finish = (record?: WorkContribution) => { setEditor(null); if (record) setSelected(record.id); setRouteParams(previous => { const next = new URLSearchParams(previous); next.delete("newContribution"); if (record) next.set("contributionId", record.id); return next; }, { replace: true }); };
  if (editor) return <ContributionEditor mentorView={mentorView} key={typeof editor === "string" ? "new" : `${editor.id}:${editor.version}`} projectId={projectId} currentUserId={list.data?.currentActorId ?? currentUserId} existing={typeof editor === "string" ? undefined : editor} readOnly={readOnly} close={() => finish()} saved={record => finish(record)} />;
  return <div data-no-i18n className="contribution-section"><div className="contribution-filters"><label>{t("Search contributions")}<input type="search" value={q} maxLength={200} onChange={e => { setQ(e.target.value); setPage(1); }} /></label><label>{t("Show")}<select value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>{!mentorView && <option value="TEAM">{t("Team contributions")}</option>}<option value="MINE">{t("My contributions")}</option><option value="PENDING">{t("Pending acknowledgements")}</option><option value="DISPUTED">{t("Disputed records")}</option></select></label>{!readOnly && showCreateAction && <Button disabled={!list.data?.currentActorId} onClick={async () => { if (await canLeaveWorkspace()) setEditor("new"); }}>{t("Declare contribution")}</Button>}</div>
    {list.isLoading ? <WorkspaceLoading /> : list.isError ? <WorkspaceError error={list.error} retry={() => void list.refetch()} /> : <>{!list.data?.items.length && <p className="contribution-empty">{t("Record literature synthesis, experiments, analysis or other work, including work done outside LumiGap.")}</p>}<ul className="contribution-list">{list.data?.items.map(item => { const cat = item.category ?? inferContributionCategoryFromRoles(item.participants.flatMap(p => p.roles)); return <li key={item.id}><button type="button" aria-pressed={selected === item.id} onClick={async () => { if (item.id === selected || await canLeaveWorkspace()) setSelected(item.id); }}><span><strong>{item.title}</strong><small>{t(CONTRIBUTION_CATEGORY_META[cat]?.title ?? cat)} · {item.participants.map(p => p.name).join(", ")} · {contributionDate(item.workDate)}</small></span><Badge variant="outline">{t(contributionStatusLabels[item.status] ?? item.status)}</Badge></button></li>; })}</ul><WorkspacePager data={list.data} page={page} onPage={setPage} /></>}
    {selected && (detail.isLoading ? <WorkspaceLoading /> : detail.isError ? <WorkspaceError error={detail.error} retry={() => void detail.refetch()} /> : detail.data && <WorkDetail key={detail.data.id} projectId={projectId} item={detail.data} currentUserId={currentUserId} readOnly={readOnly} edit={() => setEditor(detail.data!)} />)}
  </div>;
}
