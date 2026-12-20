import { useRef, useState, type FormEvent } from "react";
import { contributionCategories, creditRoleMetadata, inferContributionCategoryFromRoles, type ContributionArtifactLink, type ContributionCategoryKey, type ContributionInput, type ContributionParticipation, type CreditRole, type WorkContribution, type WorkspacePerson } from "@trend/shared-types";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
import { workspaceApi } from "../api/workspace.api";
import { useWorkspaceCommand, useWorkspaceResource } from "../hooks/use-workspace";
import { ContributionEditorPersistence } from "../utils/contribution-editor-persistence";
import { contributionDate } from "../utils/contribution-date";
import { CONTRIBUTION_CATEGORY_META } from "../utils/contribution-percentage";
import { canLeaveWorkspace, WorkspaceError, useUnsavedWorkspace, linkLabels } from "./workspace-common";
import { ContributionArtifactReference, ContributionWritingEvidenceLink } from "./contribution-artifact-link";
import { ContributionEvidenceComposer, type EvidenceLabel } from "./contribution-evidence-composer";
import { CreditRolePicker } from "./credit-role-picker";
import "../project-contributions.css";

export interface ContributionEditorInitialScope { manuscriptId: string; manuscriptTitle?: string; snapshotId?: string; filePath?: string; sectionHeading?: string; defaultTitle?: string; defaultEvidence?: string }
export function ContributionEditor({ projectId, currentUserId, existing, readOnly, close, saved, mentorView = false, initialScope, initialWork, initialParticipantNames, suggestedRoles = [] }: {
  projectId: string; currentUserId: string; existing?: WorkContribution; readOnly: boolean; close: () => void; saved: (record: WorkContribution) => void;
  mentorView?: boolean; initialScope?: ContributionEditorInitialScope; initialWork?: Partial<ContributionInput>; initialParticipantNames?: Record<string, string>; suggestedRoles?: CreditRole[];
}) {
  const { t, language } = useI18n();
  const isCorrection = existing !== undefined && existing.status !== "DRAFT";
  const [title, setTitle] = useState(existing?.title ?? initialWork?.title ?? initialScope?.defaultTitle ?? "");
  const [description, setDescription] = useState(existing?.description ?? initialWork?.description ?? "");
  const [date, setDate] = useState(contributionDate(existing?.workDate ?? initialWork?.workDate));
  const [source, setSource] = useState<ContributionInput["source"]>(existing?.source === "WORKSPACE" || initialScope || initialWork?.source === "WORKSPACE" ? "WORKSPACE" : "MANUAL");
  // A projected activity category is context, not a previously approved declaration category.
  const [category, setCategory] = useState<ContributionCategoryKey | undefined>(existing?.category ?? (initialWork?.sourceRecord ? undefined : initialWork?.category));
  const [dirty, setDirty] = useState(false), [peopleOpen, setPeopleOpen] = useState(false), [personSearch, setPersonSearch] = useState("");
  const [participants, setParticipants] = useState<ContributionInput["participants"]>(existing?.participants.map(person => ({ userId: person.userId, roles: person.roles, participation: person.participation })) ?? initialWork?.participants ?? [{ userId: currentUserId, roles: [] }]);
  const [suggestionsApplied, setSuggestionsApplied] = useState(false);
  const [refs, setRefs] = useState<ContributionArtifactLink[]>(existing?.evidenceRefs ?? initialWork?.evidenceRefs ?? (initialScope ? [{ kind: "MANUSCRIPT", id: initialScope.manuscriptId }, ...(initialScope.snapshotId ? [{ kind: "MANUSCRIPT_SNAPSHOT" as const, id: initialScope.snapshotId }] : [])] : []));
  const [labels, setLabels] = useState<Record<string, EvidenceLabel>>(() => initialWork?.sourceRecord && initialWork.title ? { [`${initialWork.sourceRecord.kind}:${initialWork.sourceRecord.id}`]: { title: initialWork.title } } : {});
  const [evidence, setEvidence] = useState(existing?.evidence ?? initialWork?.evidence ?? initialScope?.defaultEvidence ?? [initialScope?.filePath, initialScope?.sectionHeading].filter(Boolean).join(" · "));
  const [externalEvidence, setExternalEvidence] = useState(existing?.externalEvidence ?? initialWork?.externalEvidence ?? []);
  const [outcome, setOutcome] = useState(existing?.outcome ?? initialWork?.outcome ?? ""), [milestoneId, setMilestoneId] = useState(existing?.milestoneId ?? initialWork?.milestoneId ?? "");
  const [reason, setReason] = useState(""), [evidenceOpen, setEvidenceOpen] = useState(false), [composerHasDraft, setComposerHasDraft] = useState(false), [noteOpen, setNoteOpen] = useState(() => Boolean((existing?.evidence ?? initialWork?.evidence ?? initialScope?.defaultEvidence ?? "").trim())), [localError, setLocalError] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [opening, setOpening] = useState(false);
  const saving = useRef(false);
  const flow = useRef<ContributionEditorPersistence>();
  if (!flow.current) flow.current = new ContributionEditorPersistence({ save: (input, id) => contributionsApi.save(projectId, input, id), detail: id => contributionsApi.detail(projectId, id), submit: (id, version) => contributionsApi.submit(projectId, id, version) }, existing);
  const people = useWorkspaceResource(projectId, "contribution-people", () => contributionsApi.people(projectId));
  const milestones = useWorkspaceResource(projectId, "contribution-milestones", () => workspaceApi.milestones(projectId), undefined, !mentorView && advanced);
  const sourceRecord = existing?.sourceRecord ?? initialWork?.sourceRecord;
  const allRoles = participants.flatMap(person => person.roles);
  const requiresWritingRoles = Boolean(existing?.writingEvidence && !allRoles.length);
  const resolvedCategory = category ?? (allRoles.length ? inferContributionCategoryFromRoles(allRoles) : undefined);
  const roster = new Map<string, WorkspacePerson>((people.isError ? [] : people.data?.items ?? []).map(person => [person.id, person]));
  if (initialParticipantNames) {
    Object.entries(initialParticipantNames).forEach(([id, fullName]) => {
      if (fullName && !roster.has(id)) roster.set(id, { id, name: fullName });
    });
  }
  existing?.participants.forEach(person => { if (!roster.has(person.userId)) roster.set(person.userId, { id: person.userId, name: person.name }); });
  if (!roster.has(currentUserId)) roster.set(currentUserId, { id: currentUserId, name: t("You") });
  const canSelfRecord = !mentorView && people.data?.canSelfRecord === true;
  const save = useWorkspaceCommand(projectId, ({ input, send }: { input: ContributionInput; send: boolean }) => flow.current!.run(input, send, reason));
  const blocked = readOnly || save.isPending || opening;
  useUnsavedWorkspace(dirty || save.isPending);
  const roleName = (role: CreditRole) => language === "vi" ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name;
  const name = (id: string) => roster.get(id)?.name ?? (people.isLoading ? t("Loading…") : t("Former contributor"));
  const closeEditor = async () => { if (!saving.current && !save.isPending && !opening && await canLeaveWorkspace()) close(); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (readOnly || saving.current || opening) return;
    setLocalError("");
    if (evidenceOpen && composerHasDraft) { setLocalError(t("Add or cancel the evidence selection before saving.")); return; }
    if (evidenceOpen && !composerHasDraft) { setEvidenceOpen(false); }
    if (!participants.length) { setLocalError(t("Choose at least one contributor.")); return; }
    const send = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "send";
    if (send && (people.isError || people.isLoading)) return;
    if (send && requiresWritingRoles) { setLocalError(t("Choose the CRediT roles that describe the work before submitting this writing declaration.")); return; }
    saving.current = true;
    const input: ContributionInput = { sourceRecord, title: title.trim(), description: description.trim(), source, ...(resolvedCategory ? { category: resolvedCategory } : {}), workDate: `${date}T00:00:00+07:00`, participants, evidence: evidence.trim(), evidenceRefs: refs.map(ref => ({ kind: ref.kind, id: ref.id })), outcome, milestoneId: milestoneId || null, externalEvidence: externalEvidence.map(({ kind, url, label, version, scope }) => ({ kind, url, label, version, scope })) };
    try { const record = await save.mutateAsync({ input, send }); setDirty(false); toast.success(t(send ? record.status === "SELF_RECORDED" ? "Contribution self-recorded" : "Contribution sent for acknowledgement" : "Draft saved")); saved(record); }
    catch { /* Keep the exact save receipt and editor values for retry. */ }
    finally { saving.current = false; }
  };
  const savedRecordId = flow.current.record?.id ?? (save.error as { response?: { data?: { error?: { details?: { contributionId?: string } } } } } | null)?.response?.data?.error?.details?.contributionId;
  const openSavedRecord = async () => {
    if (!savedRecordId || opening || !await canLeaveWorkspace()) return;
    setOpening(true);
    try { const record = await contributionsApi.detail(projectId, savedRecordId); setDirty(false); saved(record); }
    catch { setLocalError(t("Could not open the saved declaration. Your changes remain here; try again.")); }
    finally { setOpening(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open) void closeEditor(); }}>
    <DialogContent className="contribution-editor-dialog" showClose={false} onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => { if (blocked) event.preventDefault(); }}>
      <header className="contribution-editor-header"><div><DialogTitle>{t(isCorrection ? "Create a visible correction" : existing ? "Edit contribution draft" : "Declare contribution")}</DialogTitle><DialogDescription>{t("Record the work, name its contributors, and link the supporting evidence.")}</DialogDescription></div><Button type="button" size="icon" variant="ghost" aria-label={t("Close")} disabled={save.isPending || opening} onClick={() => void closeEditor()}><X size={18} /></Button></header>
      <form data-no-i18n className="contribution-editor" onChange={() => setDirty(true)} onSubmit={event => void submit(event)}>
        <div className="contribution-editor-scroll">
        <fieldset disabled={blocked} className="contribution-editor-fields">
          <section aria-labelledby="contribution-work-heading" className="contribution-editor-section">
            <h3 id="contribution-work-heading">{t("Work performed")}</h3>
            {sourceRecord && <p className="contribution-field-hint">{t("Based on an existing research activity. Review the description and choose the actual roles.")}</p>}
            <label>{t("Title")}<input required minLength={3} maxLength={240} value={title} onChange={event => setTitle(event.target.value)} /></label>
            <label>
              {t("Description")}
              <textarea aria-label={t("Description")} required minLength={20} maxLength={5000} rows={3} value={description} onChange={event => setDescription(event.target.value)} />
              <span className={`text-right text-[11px] font-normal tabular-nums ${description.trim().length >= 20 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
                {description.trim().length >= 20 ? `${description.trim().length} ${language === "vi" ? "ký tự" : "chars"}` : `${description.trim().length}/20+`}
              </span>
            </label>
            <div className="contribution-work-meta">
              <label>{t("Work date")}<input type="date" required max={contributionDate()} value={date} onChange={event => setDate(event.target.value)} /></label>
              {resolvedCategory && (
                <div>
                  <span className="contribution-field-hint">{t("Contribution category")}</span>
                  <p>{t(CONTRIBUTION_CATEGORY_META[resolvedCategory].title)}</p>
                </div>
              )}
            </div>
            {isCorrection && <label>{t("Correction reason")}<textarea aria-label={t("Correction reason")} required minLength={10} maxLength={1000} rows={2} value={reason} onChange={event => setReason(event.target.value)} /></label>}
          </section>
          <section aria-labelledby="contribution-people-heading" className="contribution-editor-section">
            <h3 id="contribution-people-heading">{t("Contributors")}</h3>
            {requiresWritingRoles && <p className="contribution-field-hint">{t("Choose the CRediT roles that describe the work before submitting this writing declaration.")}</p>}
            <ul className="contribution-selected-people">{participants.map(person => <li key={person.userId}>
              <div className="contribution-person-heading"><strong>{name(person.userId)}</strong><button type="button" aria-label={`${t("Remove contributor")}: ${name(person.userId)}`} onClick={() => { setParticipants(current => current.filter(item => item.userId !== person.userId)); setDirty(true); }}>×</button></div>
              <CreditRolePicker compact value={person.roles} disabled={blocked} onChange={roles => { setParticipants(current => current.map(item => item.userId === person.userId ? { ...item, roles, participation: Object.fromEntries(Object.entries(item.participation ?? {}).filter(([role]) => roles.includes(role as CreditRole))) } : item)); setDirty(true); }} />
            </li>)}</ul>
            {!mentorView && <Button type="button" variant="outline" size="sm" className="contribution-add-person" aria-expanded={peopleOpen} onClick={() => setPeopleOpen(value => !value)}>{t("+ Add contributor")}</Button>}
            {peopleOpen && !mentorView && !people.isError && <div className="contribution-person-picker"><label>{t("Find a contributor")}<input type="search" value={personSearch} maxLength={120} onChange={event => setPersonSearch(event.target.value)} /></label><div role="group" aria-label={t("Eligible contributors")}>{[...roster.values()].filter(person => !participants.some(selected => selected.userId === person.id) && person.name.toLocaleLowerCase().includes(personSearch.trim().toLocaleLowerCase())).map(person => <button key={person.id} type="button" onClick={() => { setParticipants(current => [...current, { userId: person.id, roles: [] }]); setPeopleOpen(false); setPersonSearch(""); setDirty(true); }}>{person.name}</button>)}</div></div>}
            {people.isError && <WorkspaceError error={people.error} retry={() => void people.refetch()} />}
            {!suggestionsApplied && suggestedRoles.length > 0 && <div className="contribution-role-suggestions"><p>{t("Suggested roles — confirm before using")}: {suggestedRoles.map(roleName).join(", ")}</p><Button type="button" variant="outline" size="sm" onClick={() => { const actorId = initialWork?.participants?.[0]?.userId ?? currentUserId; setParticipants(current => current.map(person => person.userId === actorId ? { ...person, roles: [...new Set([...person.roles, ...suggestedRoles])] } : person)); setSuggestionsApplied(true); setDirty(true); }}>{t("Use suggested roles")}</Button></div>}
            <p className="contribution-field-hint">{t("CRediT describes types of work, not percentages or authorship eligibility.")}</p>
            {participants.some(person => person.roles.length) && <details className="contribution-optional"><summary>{t("Participation level (optional)")}</summary>{participants.map(person => person.roles.map(role => <label key={`${person.userId}:${role}`}>{name(person.userId)} · {roleName(role)}<select value={person.participation?.[role] ?? "UNSPECIFIED"} onChange={event => { const level = event.target.value as ContributionParticipation; setParticipants(current => current.map(item => item.userId === person.userId ? { ...item, participation: { ...item.participation, [role]: level } } : item)); }} >{["UNSPECIFIED", "LEAD", "EQUAL", "SUPPORTING"].map(level => <option key={level} value={level}>{t(`recognition.level.${level}`)}</option>)}</select></label>))}</details>}
          </section>
          <section aria-labelledby="contribution-evidence-heading" className="contribution-editor-section">
            <h3 id="contribution-evidence-heading">{t("contributionEditor.evidence")}</h3>
            {(refs.length > 0 || externalEvidence.length > 0) && (
              <ul className="contribution-unified-evidence">
                {refs.map(ref => { const key = `${ref.kind}:${ref.id}`, detail = existing?.evidenceRefDetails?.find(item => item.kind === ref.kind && item.id === ref.id); return <li key={key}><div><strong>{detail?.available === false ? t("Artifact unavailable or removed") : labels[key]?.title ?? detail?.label ?? (initialScope && ref.id === initialScope.manuscriptId ? initialScope.manuscriptTitle : undefined) ?? t(linkLabels[ref.kind as keyof typeof linkLabels] ?? (ref.kind === "TASK" ? "Related task" : "Recorded research evidence"))}</strong><small>{t(ref.kind === "MANUSCRIPT" || ref.kind === "SUBMISSION" ? "Manuscript scope for this work" : ref.kind === "TASK" ? "Task or deliverable" : linkLabels[ref.kind as keyof typeof linkLabels] ?? ref.kind)}{labels[key]?.version ? ` · ${labels[key].version}` : ""}</small><ContributionArtifactReference projectId={projectId} link={ref} detail={detail} compactLabel /></div><button type="button" aria-label={`${t("Remove reference")}: ${labels[key]?.title ?? ref.kind}`} disabled={sourceRecord?.id === ref.id && sourceRecord.kind === ref.kind} onClick={() => { setRefs(current => current.filter(item => item.kind !== ref.kind || item.id !== ref.id)); setDirty(true); }}>×</button></li>; })}
                {externalEvidence.map((item, index) => <li key={`${item.kind}:${index}`}><div><strong>{item.label}</strong><small>{t(`recognition.evidence.${item.kind}`)}{item.version ? ` · ${item.version}` : ""}</small>{/^https?:\/\//i.test(item.url) ? <a href={item.url} target="_blank" rel="noopener noreferrer">{t("Open evidence source")}</a> : <span>{t("Artifact unavailable or removed")}</span>}</div><button type="button" aria-label={`${t("Remove reference")}: ${item.label}`} onClick={() => { setExternalEvidence(current => current.filter((_, position) => position !== index)); setDirty(true); }}>×</button></li>)}
              </ul>
            )}
            <ContributionWritingEvidenceLink projectId={projectId} evidence={existing?.writingEvidence} />
            {!evidenceOpen && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" className="contribution-add-evidence" onClick={() => setEvidenceOpen(true)}>{t("+ Add evidence")}</Button>
                {!noteOpen && <Button type="button" variant="ghost" size="sm" onClick={() => setNoteOpen(true)}>{t("contributionEditor.addTextNote")}</Button>}
              </div>
            )}
            {evidenceOpen && (
              <ContributionEvidenceComposer
                projectId={projectId}
                mentorView={mentorView}
                disabled={blocked}
                existingRefKeys={new Set(refs.map(ref => `${ref.kind}:${ref.id}`))}
                existingExternalUrls={new Set(externalEvidence.map(item => item.url))}
                onHasDraftChange={setComposerHasDraft}
                onReference={(ref, label) => {
                  if (refs.length >= 20 && !refs.some(item => item.kind === ref.kind && item.id === ref.id)) { setLocalError(t("Use up to 20 evidence references.")); return false; }
                  setRefs(current => current.some(item => item.kind === ref.kind && item.id === ref.id) ? current : [...current, ref]);
                  setLabels(current => ({ ...current, [`${ref.kind}:${ref.id}`]: label }));
                  setDirty(true);
                }}
                onExternal={item => {
                  if (externalEvidence.length >= 20) { setLocalError(t("Use up to 20 external evidence links.")); return false; }
                  setExternalEvidence(current => current.some(value => value.kind === item.kind && value.url === item.url && value.version === item.version) ? current : [...current, item]);
                  setDirty(true);
                }}
                close={() => { setEvidenceOpen(false); setComposerHasDraft(false); setLocalError(""); }}
              />
            )}
            {noteOpen && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="contribution-evidence-note" className="text-xs font-medium text-foreground">{t("Text explanation")}</label>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => { setEvidence(""); setNoteOpen(false); setDirty(true); }}
                  >
                    {t("Remove text explanation")}
                  </button>
                </div>
                <textarea
                  id="contribution-evidence-note"
                  rows={2}
                  maxLength={5000}
                  value={evidence}
                  placeholder={t("contributionEditor.textNotePlaceholder")}
                  onChange={event => { setEvidence(event.target.value); setDirty(true); }}
                />
              </div>
            )}
            {!canSelfRecord && !refs.length && !externalEvidence.length && !evidence.trim() && !existing?.writingEvidence ? (
              <p className="contribution-field-hint">{t("contributionEditor.evidenceRequiredForIndependent")}</p>
            ) : (
              <p className="contribution-field-hint">{t("Evidence supports review; choosing work in LumiGap does not verify a declaration.")}</p>
            )}
            <details className="contribution-optional" onToggle={event => setAdvanced(event.currentTarget.open)}>
              <summary>{t("Outcome, milestone and additional information (optional)")}</summary>
              <div className="coord-form-pair">
                <label>{t("Contribution category")}
                  <select value={category ?? ""} onChange={event => setCategory(event.target.value ? event.target.value as ContributionCategoryKey : undefined)}>
                    <option value="">{t("Infer from selected CRediT roles")}</option>
                    {contributionCategories.map(value => <option key={value} value={value}>{t(CONTRIBUTION_CATEGORY_META[value].title)}</option>)}
                  </select>
                </label>
                <label>{t("Source")}
                  <select value={source} onChange={event => setSource(event.target.value as ContributionInput["source"])}>
                    <option value="MANUAL">{t("Offline or external work")}</option>
                    <option value="WORKSPACE">{t("Work in LumiGap")}</option>
                  </select>
                </label>
              </div>
              <label>{t("Research outcome")}<textarea maxLength={5000} rows={2} value={outcome} onChange={event => setOutcome(event.target.value)} /></label>
              {!mentorView && <label>{t("Research milestone")}<select value={milestoneId} onChange={event => setMilestoneId(event.target.value)}><option value="">{t("No milestone selected")}</option>{!milestones.isError && milestones.data?.items.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
              {milestones.isError && <WorkspaceError error={milestones.error} retry={() => void milestones.refetch()} />}
            </details>
          </section>
          {localError && <p role="alert" className="text-sm text-destructive">{localError}</p>}
          {save.isError && <div className="contribution-editor-error"><WorkspaceError error={save.error} />{savedRecordId && <><p>{t(flow.current.record?.status === "DRAFT" ? "A draft is saved. The send result is unconfirmed; retry or inspect the saved record." : "This declaration already exists. Open its saved version before changing it.")}</p><Button type="button" variant="outline" disabled={opening} onClick={() => void openSavedRecord()}>{t("Open saved declaration")}</Button></>}</div>}
        </fieldset>
        </div>
        <footer className="contribution-editor-footer"><Button type="button" variant="ghost" disabled={save.isPending || opening} onClick={() => void closeEditor()}>{t("Cancel")}</Button><div><Button type="submit" value="draft" variant="outline" disabled={blocked}>{t("researchContribution.saveDraft")}</Button><Button type="submit" value="send" disabled={blocked || people.isLoading || people.isError}>{t(save.isPending ? "Saving…" : canSelfRecord ? "Record contribution" : "contributionEditor.submit")}</Button></div></footer>
      </form>
    </DialogContent>
  </Dialog>;
}
