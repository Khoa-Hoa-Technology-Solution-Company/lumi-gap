import { useState } from "react";
import type { ContributionArtifactLink, ContributionExternalEvidence, WorkspaceLink } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { WorkspaceArtifactPicker, WorkspaceError, WorkspaceLoading, WorkspacePager } from "./workspace-common";

type Kind = "TASK" | "RESEARCH" | "MANUSCRIPT" | "REVIEW" | "EXTERNAL" | "TEXT";
export type EvidenceLabel = { title: string; version?: string };
export function ContributionEvidenceComposer({ projectId, mentorView, disabled, text, onText, onReference, onExternal, close }: {
  projectId: string; mentorView: boolean; disabled: boolean; text: string; onText: (text: string) => void;
  onReference: (ref: ContributionArtifactLink, label: EvidenceLabel) => boolean | void; onExternal: (item: ContributionExternalEvidence) => boolean | void; close: () => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState<Kind | "">(""), [search, setSearch] = useState(""), [page, setPage] = useState(1);
  const [selected, setSelected] = useState(""), [link, setLink] = useState<WorkspaceLink | null>(null), [version, setVersion] = useState(false);
  const [linkLabel, setLinkLabel] = useState("");
  const [note, setNote] = useState(text), [url, setUrl] = useState(""), [label, setLabel] = useState(""), [revision, setRevision] = useState(""), [error, setError] = useState("");
  const [scope, setScope] = useState("");
  const [externalKind, setExternalKind] = useState<ContributionExternalEvidence["kind"]>("LINK");
  const tasks = useWorkspaceResource(projectId, "contribution-task-choices", () => workspaceApi.tasks(projectId, { q: search, page, pageSize: 20 }), { search, page }, kind === "TASK" && !mentorView);
  const research = useWorkspaceResource(projectId, "contribution-evidence-choices", () => contributionsApi.research(projectId, { page, pageSize: 50 }), { page }, kind === "MANUSCRIPT" || kind === "REVIEW");
  const people = useWorkspaceResource(projectId, "contribution-people", () => contributionsApi.people(projectId), undefined, kind === "REVIEW");
  const reviewChoices = [...(people.isError ? [] : people.data?.feedbackReferences ?? []), ...(research.isError ? [] : research.data?.items.flatMap(record => record.link && ["HUMAN_REVIEW", "MENTOR_FEEDBACK"].includes(record.link.kind) ? [{ ...record.link, label: record.description || t("Academic feedback"), version: record.artifactVersion }] : []) ?? [])];
  const changeKind = (next: Kind | "") => { setKind(next); setSelected(""); setLink(null); setSearch(""); setPage(1); setError(""); };
  const addReference = (ref: ContributionArtifactLink, label: EvidenceLabel) => { if (onReference(ref, label) !== false) close(); };
  const add = () => {
    if (kind === "TEXT") { if (note.trim()) { onText(note.trim()); close(); } return; }
    if (kind === "EXTERNAL") {
      try { const parsed = new URL(url.trim()); if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password || !label.trim()) throw new Error(); if (onExternal({ kind: externalKind, url: parsed.href, label: label.trim(), ...(revision.trim() ? { version: revision.trim() } : {}), ...(scope.trim() ? { scope: scope.trim() } : {}) }) !== false) close(); }
      catch { setError(t("Use a valid HTTP or HTTPS evidence link.")); } return;
    }
    if (kind === "TASK" && !tasks.isError) {
      const task = tasks.data?.items.find(item => item.id === selected);
      if (task) addReference({ kind: "TASK", id: task.id }, { title: task.title, version: `v${task.version}` }); return;
    }
    if (kind === "REVIEW" && !research.isError && !people.isError) {
      const choice = reviewChoices.find(item => `${item.kind}:${item.id}` === selected);
      if (choice) addReference({ kind: choice.kind, id: choice.id }, { title: choice.label ?? t("Academic feedback"), version: "version" in choice && choice.version ? `v${choice.version}` : undefined }); return;
    }
    if (kind === "MANUSCRIPT" && !version && !research.isError) {
      const scope = research.data?.manuscripts.find(item => item.key === selected);
      if (scope) { const [sourceKind, id] = scope.key.split(":"); addReference({ kind: sourceKind === "DRAFT" ? "MANUSCRIPT" : "SUBMISSION", id: id! }, { title: scope.title }); } return;
    }
    if (link) addReference({ kind: link.kind, id: link.id }, { title: linkLabel || t("Linked research artifact") });
  };
  const canAdd = kind === "TEXT" ? Boolean(note.trim()) : kind === "EXTERNAL" ? Boolean(url.trim() && label.trim()) : Boolean(selected || link);
  return <fieldset className="contribution-evidence-composer" disabled={disabled}>
    <legend className="sr-only">{t("Add evidence")}</legend>
    <label>{t("Evidence source")}<select value={kind} onChange={event => changeKind(event.target.value as Kind)}><option value="">{t("Choose evidence source")}</option>{!mentorView && <><option value="TASK">{t("Task or deliverable")}</option><option value="RESEARCH">{t("Paper or research content")}</option></>}<option value="MANUSCRIPT">{t("Manuscript or version")}</option><option value="REVIEW">{t("Review or mentor feedback")}</option><option value="EXTERNAL">{t("External evidence link")}</option><option value="TEXT">{t("Text explanation")}</option></select></label>
    {kind === "TASK" && <>
      <label>{t("Find a related task")}<input type="search" maxLength={200} value={search} onChange={event => { setSearch(event.target.value); setPage(1); setSelected(""); }} /></label>
      {tasks.isLoading ? <WorkspaceLoading /> : tasks.isError ? <WorkspaceError error={tasks.error} retry={() => void tasks.refetch()} /> : <><label>{t("Related task")}<select value={selected} onChange={event => setSelected(event.target.value)}><option value="">{t("Choose a task")}</option>{tasks.data?.items.map(task => <option key={task.id} value={task.id}>{task.title}</option>)}</select></label>{!tasks.data?.items.length && <p>{t("No matching artifacts in this project.")}</p>}<WorkspacePager data={tasks.data} page={page} onPage={setPage} /></>}
    </>}
    {kind === "RESEARCH" && <WorkspaceArtifactPicker projectId={projectId} value={link} onChange={setLink} onSelectItem={item => setLinkLabel(item?.label ?? "")} allowedKinds={["PAPER", "EVIDENCE", "GAP", "QUESTION", "PLAN", "PLAN_REVISION", "REPORT", "SCREENING"]} />}
    {kind === "MANUSCRIPT" && <>
      {!mentorView && <label>{t("Manuscript reference type")}<select value={version ? "VERSION" : "SCOPE"} onChange={event => { setVersion(event.target.value === "VERSION"); setSelected(""); setLink(null); }}><option value="SCOPE">{t("Manuscript scope for this work")}</option><option value="VERSION">{t("Exact manuscript version as evidence")}</option></select></label>}
      <p className="contribution-field-hint">{t("Link only the manuscript this work concerns. Other manuscripts are not included.")}</p>
      {version ? <WorkspaceArtifactPicker projectId={projectId} value={link} onChange={setLink} onSelectItem={item => setLinkLabel(item?.label ?? "")} allowedKinds={["MANUSCRIPT_SNAPSHOT"]} /> : research.isError ? <WorkspaceError error={research.error} retry={() => void research.refetch()} /> : research.isLoading ? <WorkspaceLoading /> : <label>{t("researchContribution.manuscript")}<select value={selected} onChange={event => setSelected(event.target.value)}><option value="">{t("researchContribution.chooseManuscript")}</option>{research.data?.manuscripts.map(scope => <option key={scope.key} value={scope.key}>{scope.title}</option>)}</select></label>}
    </>}
    {kind === "REVIEW" && <>
      {research.isError || people.isError ? <WorkspaceError error={research.error ?? people.error} retry={() => { void research.refetch(); void people.refetch(); }} /> : research.isLoading || people.isLoading ? <WorkspaceLoading /> : <><label>{t("Choose feedback evidence")}<select value={selected} onChange={event => setSelected(event.target.value)}><option value="">{t("Choose feedback evidence")}</option>{reviewChoices.filter((item, index, items) => items.findIndex(other => other.id === item.id && other.kind === item.kind) === index).map(item => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.label}</option>)}</select></label>{!reviewChoices.length && <p className="contribution-field-hint">{t("No permitted feedback on this page.")}</p>}<WorkspacePager data={research.data} page={page} onPage={setPage} /></>}
    </>}
    {kind === "EXTERNAL" && <>
      <label>{t("Evidence type")}<select value={externalKind} onChange={event => setExternalKind(event.target.value as ContributionExternalEvidence["kind"])}>{["LINK", "REPOSITORY", "COMMIT", "PULL_REQUEST", "DATASET", "EXPERIMENT_REPORT"].map(value => <option key={value} value={value}>{t(`recognition.evidence.${value}`)}</option>)}</select></label>
      <label>{t("Evidence label")}<input maxLength={240} value={label} onChange={event => setLabel(event.target.value)} /></label>
      <label>{t("Evidence URL")}<input type="url" maxLength={2000} value={url} onChange={event => setUrl(event.target.value)} placeholder="https://…" /></label>
      <label>{t("Commit or source version (optional)")}<input maxLength={160} value={revision} onChange={event => setRevision(event.target.value)} /></label>
      {["REPOSITORY", "COMMIT", "PULL_REQUEST"].includes(externalKind) && <label>{t("Files or changes covered (optional)")}<input maxLength={240} value={scope} onChange={event => setScope(event.target.value)} /></label>}
    </>}
    {kind === "TEXT" && <label>{t("Explanatory evidence")}<textarea rows={3} maxLength={5000} value={note} onChange={event => setNote(event.target.value)} /></label>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={!canAdd} onClick={add}>{t("Add evidence")}</Button><Button type="button" variant="ghost" size="sm" onClick={close}>{t("Cancel evidence selection")}</Button></div>
  </fieldset>;
}
