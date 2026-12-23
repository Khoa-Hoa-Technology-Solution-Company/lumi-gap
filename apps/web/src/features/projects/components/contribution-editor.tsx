import { useEffect, useRef, useState, type FormEvent } from "react";
import { creditRoleMetadata, inferContributionCategoryFromRoles, type ContributionArtifactLink, type ContributionCategoryKey, type ContributionInput, type CreditRole, type WorkContribution, type WorkspacePerson } from "@trend/shared-types";
import { Info, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";
import { contributionsApi } from "../api/contributions.api";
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
  const [source] = useState<ContributionInput["source"]>(existing?.source === "WORKSPACE" || initialScope || initialWork?.source === "WORKSPACE" ? "WORKSPACE" : "MANUAL");
  // A projected activity category is context, not a previously approved declaration category.
  const [category] = useState<ContributionCategoryKey | undefined>(existing?.category ?? (initialWork?.sourceRecord ? undefined : initialWork?.category));
  const [dirty, setDirty] = useState(false), [peopleOpen, setPeopleOpen] = useState(false), [personSearch, setPersonSearch] = useState("");
  const [participants, setParticipants] = useState<ContributionInput["participants"]>(existing?.participants.map(person => ({ userId: person.userId, roles: person.roles, participation: person.participation })) ?? initialWork?.participants ?? [{ userId: currentUserId, roles: [] }]);
  const trackedSelfId = useRef<string | null>(!existing && !initialWork?.participants ? currentUserId : null);
  const [suggestionsApplied, setSuggestionsApplied] = useState(false);
  const [refs, setRefs] = useState<ContributionArtifactLink[]>(existing?.evidenceRefs ?? initialWork?.evidenceRefs ?? (initialScope ? [{ kind: "MANUSCRIPT", id: initialScope.manuscriptId }, ...(initialScope.snapshotId ? [{ kind: "MANUSCRIPT_SNAPSHOT" as const, id: initialScope.snapshotId }] : [])] : []));
  const [labels, setLabels] = useState<Record<string, EvidenceLabel>>(() => initialWork?.sourceRecord && initialWork.title ? { [`${initialWork.sourceRecord.kind}:${initialWork.sourceRecord.id}`]: { title: initialWork.title } } : {});
  const [evidence, setEvidence] = useState(existing?.evidence ?? initialWork?.evidence ?? initialScope?.defaultEvidence ?? [initialScope?.filePath, initialScope?.sectionHeading].filter(Boolean).join(" · "));
  const [externalEvidence, setExternalEvidence] = useState(existing?.externalEvidence ?? initialWork?.externalEvidence ?? []);
  const [outcome] = useState(existing?.outcome ?? initialWork?.outcome ?? ""), [milestoneId] = useState(existing?.milestoneId ?? initialWork?.milestoneId ?? "");
  const [reason, setReason] = useState(""), [evidenceOpen, setEvidenceOpen] = useState(false), [composerHasDraft, setComposerHasDraft] = useState(false), [noteOpen, setNoteOpen] = useState(() => Boolean((existing?.evidence ?? initialWork?.evidence ?? initialScope?.defaultEvidence ?? "").trim())), [localError, setLocalError] = useState("");
  const [opening, setOpening] = useState(false);
  const saving = useRef(false);
  const flow = useRef<ContributionEditorPersistence>();
  if (!flow.current) flow.current = new ContributionEditorPersistence({ save: (input, id) => contributionsApi.save(projectId, input, id), detail: id => contributionsApi.detail(projectId, id), submit: (id, version) => contributionsApi.submit(projectId, id, version) }, existing);
  const people = useWorkspaceResource(projectId, "contribution-people", () => contributionsApi.people(projectId));
  const sourceRecord = existing?.sourceRecord ?? initialWork?.sourceRecord;
  const allRoles = participants.flatMap(person => person.roles);
  const requiresWritingRoles = Boolean(existing?.writingEvidence && !allRoles.length);
  const resolvedCategory = category ?? (allRoles.length ? inferContributionCategoryFromRoles(allRoles) : undefined);
  const roster = new Map<string, WorkspacePerson>((people.isError ? [] : people.data?.items ?? []).map(person => [person.id, person]));
  const selfUserId = people.data?.items.find(person => person.isSelf)?.id ?? currentUserId;
  useEffect(() => {
    const previousId = trackedSelfId.current;
    if (!previousId || previousId === selfUserId) return;
    trackedSelfId.current = selfUserId;
    setParticipants(current => {
      if (!current.some(item => item.userId === previousId)) return current;
      const alreadyHasSelf = current.some(item => item.userId === selfUserId);
      if (alreadyHasSelf) return current.filter(item => item.userId !== previousId);
      return current.map(item => item.userId === previousId ? { ...item, userId: selfUserId } : item);
    });
  }, [selfUserId]);
  if (initialParticipantNames) {
    Object.entries(initialParticipantNames).forEach(([id, fullName]) => {
      if (fullName && !roster.has(id)) roster.set(id, { id, name: fullName });
    });
  }
  existing?.participants.forEach(person => { if (!roster.has(person.userId)) roster.set(person.userId, { id: person.userId, name: person.name }); });
  if (!roster.has(selfUserId)) roster.set(selfUserId, { id: selfUserId, name: t("You") });
  const canSelfRecord = !mentorView && people.data?.canSelfRecord === true;
  const hasEvidence = Boolean(refs.length > 0 || externalEvidence.length > 0 || evidence.trim() || existing?.writingEvidence);
  const requiresEvidenceOnSend = !canSelfRecord;
  const save = useWorkspaceCommand(projectId, ({ input, send }: { input: ContributionInput; send: boolean }) => flow.current!.run(input, send, reason));
  const blocked = readOnly || save.isPending || opening;
  useUnsavedWorkspace(dirty || save.isPending);
  const roleName = (role: CreditRole) => language === "vi" ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name;
  const name = (id: string) => roster.get(id)?.name ?? (people.isLoading ? t("Loading…") : t("Former contributor"));
  const activeMemberIds = !mentorView && people.data
    ? (people.data.activeMemberIds ?? people.data.items.map(item => item.id))
    : [];
  const selectedIds = new Set(participants.map(p => p.userId));
  const namedOtherNames = participants
    .filter(p => p.userId !== selfUserId)
    .map(p => name(p.userId));
  const independentPeerNames = activeMemberIds
    .filter(id => id !== selfUserId && !selectedIds.has(id))
    .map(id => name(id));
  const showConfirmationPreview = !mentorView && !people.isLoading && !people.isError && !canSelfRecord && activeMemberIds.length >= 2 && participants.length > 0;
  const sharedWorkNotePlaceholder = participants.length > 1
    ? (language === "vi"
      ? `VD: ${name(participants[0]!.userId)} viết phần Phương pháp & code chính; ${name(participants[1]!.userId)} chuẩn bị dữ liệu mẫu và kiểm chứng kết quả…`
      : `e.g., ${name(participants[0]!.userId)} drafted Methodology and core code; ${name(participants[1]!.userId)} prepared sample data and validated results…`)
    : t("contributionEditor.textNotePlaceholder");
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
    if (send && requiresEvidenceOnSend && !hasEvidence) {
      setLocalError(
        language === "vi"
          ? "Cần đính kèm ít nhất 1 minh chứng (công việc, bản thảo, liên kết ngoài hoặc ghi chú giải thích) trước khi gửi xác nhận. Bạn vẫn có thể Lưu bản nháp để bổ sung sau."
          : "Attach at least one piece of evidence (a project item, external link, or text explanation) before submitting. You can still save a draft and add evidence later.",
      );
      return;
    }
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
            {isCorrection && (
              <label>
                {t("Correction reason")}
                <textarea aria-label={t("Correction reason")} required minLength={10} maxLength={1000} rows={2} value={reason} onChange={event => setReason(event.target.value)} />
                {existing?.status === "SUBMITTED" && (
                  <span className="contribution-field-hint">
                    {language === "vi"
                      ? `Chỉnh sửa sẽ tạo phiên bản v${existing.version + 1} (giữ lại v${existing.version} trong lịch sử) và yêu cầu xác nhận lại.`
                      : `Saving changes creates version v${existing.version + 1} (keeping v${existing.version} in revision history) and resets prior acknowledgements.`}
                  </span>
                )}
              </label>
            )}
          </section>
          <section aria-labelledby="contribution-people-heading" className="contribution-editor-section">
            <h3 id="contribution-people-heading">{t("Contributors")}</h3>
            {requiresWritingRoles && <p className="contribution-field-hint">{t("Choose the CRediT roles that describe the work before submitting this writing declaration.")}</p>}
            <ul className="contribution-selected-people">{participants.map(person => {
              const info = roster.get(person.userId);
              const displayName = name(person.userId);
              const isSelf = Boolean(info?.isSelf || person.userId === selfUserId);
              return (
                <li key={person.userId}>
                  <div className="contribution-person-heading">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar src={info?.avatarUrl} name={displayName} className="h-7 w-7 shrink-0 rounded-full text-[11px]" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <strong className="truncate">{displayName}</strong>
                          {isSelf && (
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                              {language === "vi" ? "Bạn" : "You"}
                            </span>
                          )}
                        </div>
                        {info?.email && <span className="block truncate text-xs text-muted-foreground">{info.email}</span>}
                      </div>
                    </div>
                    <button type="button" aria-label={`${t("Remove contributor")}: ${displayName}`} onClick={() => { setParticipants(current => current.filter(item => item.userId !== person.userId)); setDirty(true); }}>×</button>
                  </div>
                  <CreditRolePicker compact value={person.roles} disabled={blocked} onChange={roles => { setParticipants(current => current.map(item => item.userId === person.userId ? { ...item, roles, participation: Object.fromEntries(Object.entries(item.participation ?? {}).filter(([role]) => roles.includes(role as CreditRole))) } : item)); setDirty(true); }} />
                </li>
              );
            })}</ul>
            {!mentorView && <Button type="button" variant="outline" size="sm" className="contribution-add-person" aria-expanded={peopleOpen} onClick={() => setPeopleOpen(value => !value)}>{t("+ Add contributor")}</Button>}
            {peopleOpen && !mentorView && !people.isError && <div className="contribution-person-picker"><label>{t("Find a contributor")}<input type="search" value={personSearch} maxLength={120} placeholder={language === "vi" ? "Tìm theo tên hoặc email…" : "Search by name or email…"} onChange={event => setPersonSearch(event.target.value)} /></label><div role="group" aria-label={t("Eligible contributors")}>{[...roster.values()].filter(person => {
              if (participants.some(selected => selected.userId === person.id)) return false;
              const needle = personSearch.trim().toLocaleLowerCase();
              if (!needle) return true;
              return person.name.toLocaleLowerCase().includes(needle) || Boolean(person.email?.toLocaleLowerCase().includes(needle));
            }).map(person => {
              const isSelf = Boolean(person.isSelf || person.id === selfUserId);
              return (
                <button key={person.id} type="button" className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left hover:bg-muted/60 rounded-md transition-colors" onClick={() => { setParticipants(current => [...current, { userId: person.id, roles: [] }]); setPeopleOpen(false); setPersonSearch(""); setDirty(true); }}>
                  <UserAvatar src={person.avatarUrl} name={person.name} className="h-7 w-7 shrink-0 rounded-full text-[11px]" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">{person.name}</span>
                      {isSelf && (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                          {language === "vi" ? "Bạn" : "You"}
                        </span>
                      )}
                    </span>
                    {person.email && <span className="block truncate text-xs text-muted-foreground">{person.email}</span>}
                  </span>
                </button>
              );
            })}</div></div>}
            {people.isError && <WorkspaceError error={people.error} retry={() => void people.refetch()} />}
            {!suggestionsApplied && suggestedRoles.length > 0 && <div className="contribution-role-suggestions"><p>{t("Suggested roles — confirm before using")}: {suggestedRoles.map(roleName).join(", ")}</p><Button type="button" variant="outline" size="sm" onClick={() => { const actorId = initialWork?.participants?.[0]?.userId ?? selfUserId; setParticipants(current => current.map(person => person.userId === actorId ? { ...person, roles: [...new Set([...person.roles, ...suggestedRoles])] } : person)); setSuggestionsApplied(true); setDirty(true); }}>{t("Use suggested roles")}</Button></div>}
            {showConfirmationPreview && (
              independentPeerNames.length > 0 ? (
                <div role="status" className="flex items-start gap-2 rounded-lg border border-border/80 bg-[var(--pw-sidebar,hsl(var(--muted)/0.35))] px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    {language === "vi" ? (
                      <>
                        <strong className="font-medium text-foreground">Sau khi gửi: </strong>
                        {namedOtherNames.length > 0 ? (
                          <>{namedOtherNames.join(", ")} sẽ xác nhận vai trò của mình; </>
                        ) : null}
                        {independentPeerNames.length === 1
                          ? `${independentPeerNames[0]} (thành viên độc lập)`
                          : `${independentPeerNames.length} thành viên độc lập còn lại (${independentPeerNames.slice(0, 2).join(", ")}${independentPeerNames.length > 2 ? "…" : ""})`}
                        {" có thể xem minh chứng và bấm "}
                        <strong className="font-medium text-foreground">Xác nhận công việc</strong>.
                      </>
                    ) : (
                      <>
                        <strong className="font-medium text-foreground">After submitting: </strong>
                        {namedOtherNames.length > 0 ? (
                          <>{namedOtherNames.join(", ")} will acknowledge their roles; </>
                        ) : null}
                        {independentPeerNames.length === 1
                          ? `${independentPeerNames[0]} (independent peer)`
                          : `${independentPeerNames.length} independent teammates`}
                        {" can review evidence and confirm the work."}
                      </>
                    )}
                  </span>
                </div>
              ) : (
                <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span>
                    {language === "vi" ? (
                      <>
                        <strong className="font-medium">Tất cả thành viên đang hoạt động đều có tên trong bản khai này</strong> nên không còn thành viên độc lập xác nhận chéo. Sau khi{" "}
                        {namedOtherNames.length > 0 ? `${namedOtherNames.join(", ")} đồng ý vai trò` : "gửi"}, bản khai sẽ ở mức{" "}
                        <strong>Tự ghi nhận</strong> (chưa hiện ra Trang công khai). Để đạt <strong>Đã xác nhận độc lập</strong>, hãy tách bản khai theo phần việc chính của từng người.
                      </>
                    ) : (
                      <>
                        <strong className="font-medium">All active project members are named in this declaration</strong>, leaving no independent teammate to confirm it. It will remain{" "}
                        <strong>Self-recorded</strong> (not displayed on the public project page). Split records by each person’s primary work to earn independent confirmation.
                      </>
                    )}
                  </span>
                </div>
              )
            )}
            <p className="contribution-field-hint">{t("CRediT describes types of work, not percentages or authorship eligibility.")}</p>
          </section>
          <section aria-labelledby="contribution-evidence-heading" className="contribution-editor-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="contribution-evidence-heading" className="inline-flex items-center gap-1">
                <span>{t("contributionEditor.evidence")}</span>
                {requiresEvidenceOnSend && <span className="text-destructive" aria-hidden="true">*</span>}
              </h3>
              {requiresEvidenceOnSend && !hasEvidence && (
                <span className="text-[11.5px] font-medium text-amber-700 dark:text-amber-300">
                  {language === "vi" ? "Bắt buộc khi gửi xác nhận (lưu nháp không bắt buộc)" : "Required to submit (optional for drafts)"}
                </span>
              )}
            </div>
            {(refs.length > 0 || externalEvidence.length > 0) && (
              <ul className="contribution-unified-evidence">
                {refs.map(ref => { const key = `${ref.kind}:${ref.id}`, detail = existing?.evidenceRefDetails?.find(item => item.kind === ref.kind && item.id === ref.id); return <li key={key}><div><strong>{detail?.available === false ? t("Artifact unavailable or removed") : labels[key]?.title ?? detail?.label ?? (initialScope && ref.id === initialScope.manuscriptId ? initialScope.manuscriptTitle : undefined) ?? t(linkLabels[ref.kind as keyof typeof linkLabels] ?? (ref.kind === "TASK" ? "Related task" : "Recorded research evidence"))}</strong><small>{t(ref.kind === "MANUSCRIPT" || ref.kind === "SUBMISSION" ? "Manuscript scope for this work" : ref.kind === "TASK" ? "Task or deliverable" : linkLabels[ref.kind as keyof typeof linkLabels] ?? ref.kind)}{labels[key]?.version ? ` · ${labels[key].version}` : ""}</small><ContributionArtifactReference projectId={projectId} link={ref} detail={detail} compactLabel /></div><button type="button" aria-label={`${t("Remove reference")}: ${labels[key]?.title ?? ref.kind}`} disabled={sourceRecord?.id === ref.id && sourceRecord.kind === ref.kind} onClick={() => { setRefs(current => current.filter(item => item.kind !== ref.kind || item.id !== ref.id)); setDirty(true); }}>×</button></li>; })}
                {externalEvidence.map((item, index) => <li key={`${item.kind}:${index}`}><div><strong>{item.label}</strong><small>{t(`recognition.evidence.${item.kind}`)}{item.version ? ` · ${item.version}` : ""}</small>{/^https?:\/\//i.test(item.url) ? <a href={item.url} target="_blank" rel="noopener noreferrer">{t("Open evidence source")}</a> : <span>{t("Artifact unavailable or removed")}</span>}</div><button type="button" aria-label={`${t("Remove reference")}: ${item.label}`} onClick={() => { setExternalEvidence(current => current.filter((_, position) => position !== index)); setDirty(true); }}>×</button></li>)}
              </ul>
            )}
            <ContributionWritingEvidenceLink projectId={projectId} evidence={existing?.writingEvidence} />
            {!evidenceOpen && (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" className="contribution-add-evidence" onClick={() => { setEvidenceOpen(true); setLocalError(""); }}>{t("+ Add evidence")}</Button>
                {!noteOpen && <Button type="button" variant="outline" size="sm" onClick={() => { setNoteOpen(true); setLocalError(""); }}>{t("contributionEditor.addTextNote")}</Button>}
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
                  className="w-full"
                  rows={3}
                  maxLength={5000}
                  value={evidence}
                  placeholder={sharedWorkNotePlaceholder}
                  onChange={event => { setEvidence(event.target.value); setDirty(true); }}
                />
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {language === "vi"
                    ? "Dùng khi công việc làm ngoài hệ thống hoặc không có đường dẫn. Nội dung sẽ lưu cùng bản khai khi bạn bấm Lưu bản nháp / Gửi xác nhận."
                    : "Use for work done outside LumiGap or without a link. Saved together with this declaration."}
                </p>
              </div>
            )}
            {!canSelfRecord && !refs.length && !externalEvidence.length && !evidence.trim() && !existing?.writingEvidence ? (
              <p className="contribution-field-hint">{t("contributionEditor.evidenceRequiredForIndependent")}</p>
            ) : (
              <p className="contribution-field-hint">{t("Evidence supports review; choosing work in LumiGap does not verify a declaration.")}</p>
            )}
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
