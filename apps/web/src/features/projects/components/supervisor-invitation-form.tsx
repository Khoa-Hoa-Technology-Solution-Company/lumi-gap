import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { researchContextText, hasMeaningfulResearchText, MENTOR_SUPPORT_AREAS, type AvailableMentor, type InvitationDossier, type InvitationDossierInput, type MentorPlanCandidate, type ResearchSupportType } from "@trend/shared-types";
import { Eye, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { academicSupportApi, type MentorPreview } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { canLeaveWorkspace } from "./workspace-common";
import { defaultMentorPolicy, MentorAssignmentNotice } from "./mentor-access-workspace";
import { LecturerInvitationCard } from "./lecturer-invitation-card";
import { MentorInvitationBrief, MentorInvitationProjectDetails } from "./mentor-invitation-brief";
import { formatSupportType } from "./mentor-recommendation-helpers";
import { InvitationAttachments, InvitationUpload, useInvitationContent } from "./mentorship-invitation-content";
import "../supervisor-invitation.css";

type Lecturer = Pick<AvailableMentor, "_id" | "fullName"> & Partial<AvailableMentor>;
type Draft = {
  summary: string;
  message: string;
  teamOverviewNote?: string;
  supportAreas?: ResearchSupportType[];
  customSupportEnabled?: boolean;
  customSupport?: string;
  shareRepresentativeProfile?: boolean;
  shareTeamOverview?: boolean;
  shareProjectDetails?: boolean;
  sharedNeedScopeIds?: string[];
  signature?: string;
  key?: string;
};

function draftDossier(draft: Draft): InvitationDossierInput {
  return {
    researchSummary: draft.summary,
    ...(draft.shareProjectDetails !== undefined ? { shareProjectDetails: draft.shareProjectDetails } : {}),
    ...(draft.sharedNeedScopeIds ? { sharedNeedScopeIds: draft.sharedNeedScopeIds } : {}),
    ...(draft.teamOverviewNote?.trim() ? { teamOverviewNote: draft.teamOverviewNote.trim() } : {}),
    ...(draft.shareRepresentativeProfile !== undefined ? { shareRepresentativeProfile: draft.shareRepresentativeProfile } : {}),
    ...(draft.shareTeamOverview !== undefined ? { shareTeamOverview: draft.shareTeamOverview } : {}),
    expectations: {
      supportAreas: [
        ...(draft.supportAreas ?? []),
        ...(draft.customSupportEnabled && draft.customSupport?.trim() ? [draft.customSupport.trim()] : []),
      ],
    },
  };
}
type Props = { project: MentorPreview; mentor: Lecturer; initialMessage?: string; onClose: () => void; onSent?: () => void; planned?: { candidate: MentorPlanCandidate; version: number }; application?: { id: string; version: number } };

function recoverDraft(storageKey: string): Draft | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (!value || typeof value.summary !== "string" || !(typeof value.message === "string" || typeof value.reason === "string")) return;
    const recoveredAreas: unknown[] = Array.isArray(value.supportAreas) ? value.supportAreas : [];
    const supportAreas = [...new Set(recoveredAreas.filter((area): area is ResearchSupportType => MENTOR_SUPPORT_AREAS.some(option => option.id === area)))];
    return {
      summary: value.summary,
      message: value.message ?? [value.reason, value.additional].filter(v => typeof v === "string" && v.trim()).join("\n\n"),
      teamOverviewNote: typeof value.teamOverviewNote === "string" ? value.teamOverviewNote.slice(0, 400) : undefined,
      ...(Array.isArray(value.supportAreas) ? { supportAreas } : {}),
      customSupportEnabled: value.customSupportEnabled === true,
      customSupport: typeof value.customSupport === "string" ? value.customSupport.slice(0, 80) : "",
      ...(typeof value.shareRepresentativeProfile === "boolean" ? { shareRepresentativeProfile: value.shareRepresentativeProfile } : {}),
      ...(typeof value.shareTeamOverview === "boolean" ? { shareTeamOverview: value.shareTeamOverview } : {}),
      ...(Array.isArray(value.sharedNeedScopeIds) ? { sharedNeedScopeIds: value.sharedNeedScopeIds.filter((id: unknown): id is string => typeof id === "string" && /^specific-[a-f0-9]{64}$/.test(id)) } : {}),
      ...(typeof value.shareProjectDetails === "boolean" ? { shareProjectDetails: value.shareProjectDetails } : {}),
      signature: typeof value.signature === "string" ? value.signature : undefined,
      key: typeof value.key === "string" ? value.key : undefined,
    };
  } catch { return; }
}
export function SupervisorInvitationForm(props: Props) {
  const actor = useAuthStore(s => s.user?.id);
  return <SupervisorInvitationFormInner key={`${actor}:${props.project.id}:${props.mentor._id}`} {...props} />;
}
function SupervisorInvitationFormInner({ project, mentor, initialMessage, onClose, onSent, planned, application }: Props) {
  const { t, language } = useI18n(), actor = useAuthStore(s => s.user?.id), cache = useQueryClient();
  const isVi = language === "vi";
  const storageKey = `lumigap-supervisor-invite:${actor}:${project.id}:${mentor._id}`;
  const [initial] = useState(() => recoverDraft(storageKey));
  const [draft, setDraft] = useState<Draft>(() => {
    const cleanedOverride = initialMessage?.trim();
    if (cleanedOverride && !initial?.message.trim()) {
      return { ...initial, summary: initial?.summary ?? "", message: cleanedOverride };
    }
    return initial ?? { summary: "", message: "" };
  });
  const [attempted, setAttempted] = useState(false), [saved, setSaved] = useState(false);
  const [showAiDraft, setShowAiDraft] = useState(Boolean(initialMessage?.trim() && initial?.message.trim() && initial.message.trim() !== initialMessage.trim()));
  const content = useInvitationContent(project.id, "PROJECT_TO_LECTURER", true, ["UNASSIGNED"], mentor._id);
  const [hydrated, setHydrated] = useState(false);
  const edited = useRef(false), seeded = useRef(Boolean(initial?.summary)), savingDraft = useRef(false);
  useEffect(() => {
    if (!content.ready || hydrated) return;
    setHydrated(true);
    if (!initial && !edited.current && (content.hasSavedDraft || content.message.trim())) {
      const areas = content.dossier?.expectations?.supportAreas ?? [];
      const known = areas.filter((area): area is ResearchSupportType => MENTOR_SUPPORT_AREAS.some(option => option.id === area));
      const custom = areas.find(area => !known.includes(area as ResearchSupportType));
      if (content.dossier) seeded.current = true;
      setDraft(current => ({
        ...current,
        message: content.message || (initialMessage?.trim() ? current.message : ""),
        ...(content.dossier
          ? {
              summary: content.dossier.researchSummary ?? current.summary,
              teamOverviewNote: content.dossier.teamOverviewNote,
              supportAreas: known,
              customSupportEnabled: Boolean(custom),
              customSupport: custom ?? "",
              ...(typeof content.dossier.shareRepresentativeProfile === "boolean" ? { shareRepresentativeProfile: content.dossier.shareRepresentativeProfile } : {}),
              ...(typeof content.dossier.shareTeamOverview === "boolean" ? { shareTeamOverview: content.dossier.shareTeamOverview } : {}),
              ...(content.dossier.sharedNeedScopeIds ? { sharedNeedScopeIds: content.dossier.sharedNeedScopeIds } : {}),
              ...(typeof content.dossier.shareProjectDetails === "boolean" ? { shareProjectDetails: content.dossier.shareProjectDetails } : {}),
            }
          : {}),
      }));
      if (initialMessage?.trim() && content.message.trim() && content.message.trim() !== initialMessage.trim()) setShowAiDraft(true);
    } else if (draft.message.trim()) content.change({ message: draft.message });
  }, [content, initial, initialMessage, draft.message, hydrated]);
  useEffect(() => {
    if (!hydrated || !content.ready) return;
    const dossier = draftDossier(draft);
    if (content.message !== draft.message || JSON.stringify(content.dossier) !== JSON.stringify(dossier)) content.change({ message: draft.message, dossier });
  }, [hydrated, content, draft]);
  const busy = useRef(false);
  const receipt = useRef<{ signature: string; key: string } | undefined>(initial?.signature && initial.key ? { signature: initial.signature, key: initial.key } : undefined);
  const settings = useQuery({ queryKey: ["academic-support", actor, "discovery-settings", project.id], queryFn: () => academicSupportApi.settings(project.id), retry: false, refetchOnWindowFocus: true });
  useEffect(() => {
    if (!hydrated || !settings.data || seeded.current) return;
    seeded.current = true;
    setDraft(current => ({
      ...current,
      summary: current.summary || researchContextText(settings.data!.summary),
      supportAreas: current.supportAreas ?? (settings.data!.dossierDefaults?.defaultExpectations.supportAreas ?? settings.data!.supportTypes ?? [])
        .filter((area): area is ResearchSupportType => MENTOR_SUPPORT_AREAS.some(option => option.id === area)),
    }));
  }, [settings.data, hydrated]);
  useEffect(() => { if (!saved) { try { sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, ...receipt.current })); } catch { /* In-memory recovery remains available. */ } } }, [draft, saved, storageKey]);
  const update = <K extends keyof Draft>(field: K, value: Draft[K]) => { edited.current = true; setDraft(current => ({ ...current, [field]: value })); if (field === "message" && content.ready) content.change({ message: String(value ?? "") }); };
  const saveDraft = async () => {
    if (savingDraft.current || !content.ready || content.uploading || send.isPending) return;
    savingDraft.current = true;
    content.change({ message: draft.message, dossier: draftDossier(draft) });
    try {
      await content.persist(true);
      if (useAuthStore.getState().user?.id === actor) toast.success(isVi ? "Đã lưu nháp" : "Draft saved");
    } catch { /* Keep all fields and display the API error for retry. */ }
    finally { savingDraft.current = false; }
  };
  const onlyNumbersAndSymbols = (value: string) => /\p{N}/u.test(value) && !/\p{L}/u.test(value);
  const errors = {
    summary: onlyNumbersAndSymbols(draft.summary) ? t("supervisor.summaryNumbersError") : !hasMeaningfulResearchText(draft.summary) ? t("supervisor.summaryError") : "",
    message: onlyNumbersAndSymbols(draft.message) ? t("supervisor.reasonNumbersError") : !hasMeaningfulResearchText(draft.message) ? t("supervisor.reasonError") : "",
    customSupport: draft.customSupportEnabled && (!hasMeaningfulResearchText(draft.customSupport ?? "") || (draft.customSupport?.trim().length ?? 0) > 80 || MENTOR_SUPPORT_AREAS.some(area => area.id === draft.customSupport?.trim().toUpperCase())) ? t("supervisor.customSupportError") : "",
  };
  const context = settings.data?.invitationContext;
  const shareProjectDetails = Boolean(context?.details && context.detailsToken && draft.shareProjectDetails !== false);
  const contextualNeeds = context?.details?.sharedNeeds ?? [];
  const selectedSharedNeedIds = contextualNeeds.filter(need => !draft.sharedNeedScopeIds || draft.sharedNeedScopeIds.includes(need.scopeId)).map(need => need.scopeId);
  const dossierDefaults = settings.data?.dossierDefaults;
  const memberConsentSummary = settings.data?.memberConsentSummary;
  const totalMembers = context?.memberCount ?? dossierDefaults?.teamMemberCount ?? memberConsentSummary?.totalMembers ?? project.teamMemberCount ?? 1;
  const shareableMembers = dossierDefaults?.shareableMembers ?? [];
  const representative = dossierDefaults?.representative;
  const shareRepEnabled = Boolean(representative) && draft.shareRepresentativeProfile !== false;
  const shareTeamEnabled = shareableMembers.length > 0 && draft.shareTeamOverview !== false;
  const selectedSupportAreas = [
    ...(draft.supportAreas ?? []),
    ...(draft.customSupportEnabled && draft.customSupport?.trim() ? [draft.customSupport.trim()] : []),
  ];
  const dossier: InvitationDossierInput = {
    presentation: "BRIEF",
    researchSummary: draft.summary.trim(),
    ...(shareProjectDetails ? { shareProjectDetails: true, ...(contextualNeeds.length ? { sharedNeedScopeIds: selectedSharedNeedIds } : {}) } : {}),
    sharingConfirmed: true,
    ...(draft.teamOverviewNote?.trim() ? { teamOverviewNote: draft.teamOverviewNote.trim() } : {}),
    ...(dossierDefaults || draft.shareRepresentativeProfile !== undefined ? { shareRepresentativeProfile: shareRepEnabled, shareRepresentativeLinks: shareRepEnabled, shareRepresentativeWorks: shareRepEnabled } : {}),
    ...(dossierDefaults || draft.shareTeamOverview !== undefined ? { shareTeamOverview: shareTeamEnabled } : {}),
    ...(shareRepEnabled || shareTeamEnabled ? { shareCompetencies: true } : {}),
    expectations: { supportAreas: selectedSupportAreas },
  };
  const accessPolicy = defaultMentorPolicy();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDossier, setPreviewDossier] = useState<InvitationDossier | undefined>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const openPreview = async () => {
    setPreviewOpen(true);
    setPreviewDossier(undefined);
    setPreviewLoading(true);
    try {
      const result = await academicSupportApi.previewDossier(project.id, {
        mentorUserId: mentor._id,
        message: draft.message.trim(),
        mentorRole: "UNASSIGNED",
        access: accessPolicy,
        dossier,
      });
      setPreviewDossier(result);
    } catch {
      setPreviewDossier(undefined);
    } finally {
      setPreviewLoading(false);
    }
  };
  const payload = { ...(application ? { applicationId: application.id, expectedApplicationVersion: application.version } : {}), mentorRole: "UNASSIGNED" as const, attachmentIds: content.attachments.map(item => item.id), dossier, access: accessPolicy, expectedPreviewToken: shareProjectDetails ? context?.detailsToken : context?.token, ...(planned ? { candidateId: planned.candidate.id, expectedPlanVersion: planned.version } : {}) };
  const signature = JSON.stringify({ payload, message: draft.message.trim() });
  const send = useMutation({ mutationFn: async () => {
    if (useAuthStore.getState().user?.id !== actor) throw new Error("Your account changed. Reopen the invitation before continuing.");
    if (receipt.current?.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    try { sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, ...receipt.current })); } catch { /* Keep the original request in memory. */ }
    await content.persist();
    return academicSupportApi.request(project.id, mentor._id, draft.message.trim(), receipt.current.key, payload);
  }, onSuccess: async () => {
    setSaved(true); try { sessionStorage.removeItem(storageKey); } catch { /* Optional storage. */ }
    await Promise.all([cache.invalidateQueries({ queryKey: ["academic-support"] }), cache.invalidateQueries({ queryKey: ["mentor-workspace"] }), cache.invalidateQueries({ queryKey: ["projects"] })]);
    toast.success(t("supervisor.sent")); onSent?.(); onClose();
  }, onError: error => {
    const status = (error as { response?: { status?: number } } | null)?.response?.status;
    if (status === 403 || status === 404 || status === 409) {
      void cache.invalidateQueries({ queryKey: ["academic-support"] });
    }
  } });
  const close = async () => { if (!send.isPending && !busy.current && await canLeaveWorkspace()) onClose(); };
  const errorFor = (field: keyof typeof errors) => attempted && errors[field] ? <p id={`invite-${field}-error`} className="supervisor-field-error" role="alert">{errors[field]}</p> : null;
  const blocked = send.isPending || settings.isFetching || settings.isError || !context || !content.ready || content.uploading || Boolean(content.error);
  const meta = settings.data ?? project;
  const attachedBytes = content.attachments.reduce((sum, file) => sum + file.byteSize, 0);
  const savedIntroFiles = settings.data?.sharedAttachments?.filter(file => !content.attachments.some(item => item.id === file.id)) ?? [];
  return <Sheet open onOpenChange={open => { if (!open) void close(); }}><SheetContent className="supervisor-invitation-sheet" closeLabel={t("Close")}>
    <header><SheetTitle>{t("supervisor.invite")}</SheetTitle><SheetDescription>{t("supervisor.description")}</SheetDescription></header>
    <form noValidate onSubmit={async e => {
      e.preventDefault(); setAttempted(true);
      if (busy.current || blocked) return;
      if (Object.values(errors).some(Boolean)) { document.getElementById(errors.summary ? "invite-summary" : errors.message ? "invite-message" : "invite-customSupport")?.focus(); return; }
      busy.current = true; try { await send.mutateAsync(); } catch { /* Preserve every field for retry. */ } finally { busy.current = false; }
    }}>
      <div className="supervisor-invitation-body">
        {showAiDraft && <section className="space-y-3 rounded-lg border p-4" aria-label={isVi ? "Chọn bản nháp lời mời" : "Choose invitation draft"}>
          <p className="text-sm">{isVi ? "Đã giữ bản nháp bạn chỉnh sửa. Bạn có thể xem và chủ động dùng bản AI." : "Your edited draft is preserved. You can review and explicitly use the AI draft."}</p>
          <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{initialMessage}</p>
          <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => setShowAiDraft(false)}>{isVi ? "Giữ bản hiện tại" : "Keep current draft"}</Button><Button type="button" onClick={() => { update("message", initialMessage!.trim()); setShowAiDraft(false); }}>{isVi ? "Dùng bản AI" : "Use AI draft"}</Button></div>
        </section>}
        <section className="supervisor-context">
          <LecturerInvitationCard mentor={mentor} onChooseAgain={() => void close()} disabled={send.isPending} />
          <div className="supervisor-project-brief"><strong>{context?.title ?? meta.title}</strong><p>{[...new Set([context?.researchField, ...context?.researchAreas ?? []].filter(Boolean))].join(" · ")}</p></div>
          {/^(?:test|project|dự án)$/i.test((context?.title ?? meta.title).trim()) && <small>{t("supervisor.titleHint")}</small>}
        </section>
        {settings.isLoading && <p role="status">{t("Loading…")}</p>}
        {settings.isError && <div role="alert"><p>{t("supervisor.loadError")}</p><Button type="button" size="sm" variant="outline" onClick={() => void settings.refetch()}>{t("Try again")}</Button></div>}
        <fieldset disabled={send.isPending}>
          <label htmlFor="invite-summary">{t("supervisor.summary")} *<textarea id="invite-summary" autoFocus rows={4} placeholder={t("supervisor.summaryPlaceholder")} maxLength={2000} value={draft.summary} onChange={e => update("summary", e.target.value)} aria-invalid={attempted && !!errors.summary} aria-describedby={attempted && errors.summary ? "invite-summary-error" : undefined} /><small>{t("supervisor.summaryHint")}</small>{errorFor("summary")}</label>
          <label htmlFor="invite-message">{t("supervisor.reason")} *<textarea id="invite-message" rows={4} maxLength={1000} value={draft.message} placeholder={t("supervisor.reasonPlaceholder")} onChange={e => update("message", e.target.value)} aria-invalid={attempted && !!errors.message} aria-describedby={attempted && errors.message ? "invite-message-error" : undefined} />{errorFor("message")}</label>
          <div role="group" aria-labelledby="invite-scope-heading" className="supervisor-scope-options" data-no-i18n>
            <h3 id="invite-scope-heading">{isVi ? "Nội dung muốn giảng viên xác nhận (tùy chọn)" : "Areas to confirm with the lecturer (optional)"}</h3>
            <p>{isVi ? "Chọn nội dung nhóm muốn xin góp ý. Giảng viên có thể xác nhận từng mục, cần trao đổi thêm hoặc ngoài phạm vi; đây chưa phải cam kết hướng dẫn." : "Choose areas where your team wants advice. The lecturer can mark each as supportable, needing discussion or outside scope; these are not mentoring commitments."}</p>
            <div>{MENTOR_SUPPORT_AREAS.map(area => <label key={area.id} className="supervisor-scope-option"><input type="checkbox" checked={draft.supportAreas?.includes(area.id) ?? false} onChange={event => update("supportAreas", event.target.checked ? [...(draft.supportAreas ?? []), area.id] : (draft.supportAreas ?? []).filter(id => id !== area.id))} />{formatSupportType(area.id, isVi)}</label>)}<label className="supervisor-scope-option"><input type="checkbox" checked={draft.customSupportEnabled ?? false} aria-controls="invite-customSupport" onChange={event => update("customSupportEnabled", event.target.checked)} />{t("supervisor.customSupportOption")}</label></div>
            {draft.customSupportEnabled && <label htmlFor="invite-customSupport">{t("supervisor.customSupportLabel")}<textarea id="invite-customSupport" rows={2} maxLength={80} value={draft.customSupport ?? ""} placeholder={t("supervisor.customSupportPlaceholder")} onChange={event => update("customSupport", event.target.value)} aria-invalid={attempted && !!errors.customSupport} aria-describedby={attempted && errors.customSupport ? "invite-customSupport-error" : "invite-customSupport-hint"} /><small id="invite-customSupport-hint">{t("supervisor.customSupportHint")} · {(draft.customSupport ?? "").length}/80</small>{errorFor("customSupport")}</label>}
          </div>
        </fieldset>
        {context?.details && context.detailsToken && <section className="space-y-3 border-t pt-4" data-no-i18n>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium leading-snug">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={shareProjectDetails} disabled={send.isPending}
              onChange={event => update("shareProjectDetails", event.target.checked)} />
            <span>{isVi ? "Đính kèm thông tin chung và nhu cầu của nhóm" : "Include project information and team needs"}</span>
          </label>
          {shareProjectDetails && <>
            <MentorInvitationProjectDetails details={{ ...context.details, sharedNeeds: undefined, supportTypes: undefined }} summary={draft.summary} />
            {contextualNeeds.length > 0 && <fieldset className="space-y-2 text-sm">
              <legend className="font-medium">{isVi ? "Nhu cầu cụ thể đính kèm" : "Specific needs to include"}</legend>
              {contextualNeeds.map(need => <label key={need.scopeId} className="flex cursor-pointer items-start gap-2.5">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={selectedSharedNeedIds.includes(need.scopeId)}
                  onChange={event => update("sharedNeedScopeIds", event.target.checked
                    ? [...selectedSharedNeedIds, need.scopeId] : selectedSharedNeedIds.filter(id => id !== need.scopeId))} />
                <span>{need.title}<span className="block text-xs text-muted-foreground">{need.description}</span></span>
              </label>)}
            </fieldset>}
          </>}
        </section>}
        {context && (
          <section className="space-y-3 border-t pt-4" aria-labelledby="invite-team-sharing-heading" data-testid="composer-team-sharing">
            <div className="space-y-1">
              <h3 id="invite-team-sharing-heading" className="flex items-center gap-1.5 text-sm font-semibold">
                <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {t("supervisor.teamSharingTitle")}
              </h3>
              <p className="text-sm text-muted-foreground">{totalMembers} {t("supervisor.members")} · {context.senderDisplayName} ({t("supervisor.teamLeadRole")})</p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="invite-team-overview" className="text-sm font-medium">{t("supervisor.teamOverviewOptional")}</label>
              <textarea id="invite-team-overview" rows={3} maxLength={400} disabled={send.isPending}
                className="block w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={draft.teamOverviewNote ?? ""} onChange={event => update("teamOverviewNote", event.target.value)}
                placeholder={t("supervisor.teamOverviewPlaceholder")} aria-describedby="invite-team-overview-hint" />
              <p id="invite-team-overview-hint" className="text-xs leading-5 text-muted-foreground">{t("supervisor.teamOverviewHint")}</p>
            </div>
            {(representative || shareableMembers.length > 0) && <div className="divide-y divide-border/70 border-y text-sm">
              {representative && (
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <label htmlFor="invite-attach-representative" className="font-medium">{t("supervisor.shareRepProfile")}</label>
                  <Switch id="invite-attach-representative" checked={shareRepEnabled} disabled={send.isPending}
                    onCheckedChange={checked => update("shareRepresentativeProfile", checked)} />
                </div>
              )}
              {shareableMembers.length > 0 && (
                <div className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0 space-y-1">
                    <label htmlFor="invite-attach-team" className="font-medium">{isVi ? "Đính kèm hồ sơ thành viên" : "Attach team members’ profiles"}</label>
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{shareableMembers.map(member => member.fullName).join(", ")}</p>
                  </div>
                  <Switch id="invite-attach-team" checked={shareTeamEnabled} disabled={send.isPending}
                    onCheckedChange={checked => update("shareTeamOverview", checked)} />
                </div>
              )}
            </div>}
          </section>
        )}
        <section className="space-y-3 border-t pt-4">
          <MentorAssignmentNotice policy={accessPolicy} />
          <InvitationAttachments attachments={content.attachments} onRemove={send.isPending ? undefined : id => content.change({ attachments: content.attachments.filter(item => item.id !== id) })} />
          <InvitationUpload disabled={!content.ready || send.isPending || content.attachments.length >= 5} uploading={content.uploading} onUpload={files => void content.upload(files)} />
          {savedIntroFiles.length > 0 && <details className="text-sm">
            <summary className="cursor-pointer font-medium">{isVi ? "Dùng tệp giới thiệu đã lưu" : "Use a saved introduction file"}</summary>
            <ul className="space-y-2 pt-2">
              {savedIntroFiles.map(file => <li key={file.id}>
                <Button type="button" size="sm" variant="outline" className="h-auto max-w-full whitespace-normal break-all text-left"
                  disabled={!content.ready || content.uploading || send.isPending || content.attachments.length >= 5 || attachedBytes + file.byteSize > 20 * 1024 * 1024}
                  onClick={() => content.change({ attachments: [...content.attachments, file] })}
                >{isVi ? "Đính kèm" : "Attach"} {file.fileName}</Button>
              </li>)}
            </ul>
          </details>}
          <p className="text-xs text-muted-foreground">{isVi ? "Chỉ những tệp đính kèm tại đây được chia sẻ trong lời mời." : "Only these attachments are shared in the invitation."}</p>
          {content.ready && <p role="status" className="text-xs text-muted-foreground">{content.status === "saving" ? (isVi ? "Đang lưu nháp…" : "Saving draft…") : content.status === "error" ? (isVi ? "Chưa lưu được bản nháp. Hãy thử lại." : "Draft could not be saved. Please retry.") : content.dirty ? (isVi ? "Có thay đổi chưa lưu" : "Unsaved changes") : content.status === "saved" ? (isVi ? "Đã lưu nháp" : "Draft saved") : (isVi ? "Chưa lưu nháp" : "Draft not saved yet")}</p>}
          {content.error && <p role="alert" className="text-sm text-destructive">{content.error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={!content.ready || content.uploading || content.status === "saving" || send.isPending} onClick={() => void saveDraft()}>{isVi ? "Lưu nháp" : "Save draft"}</Button>
            {context && (
              <Button type="button" variant="outline" className="gap-1.5" disabled={send.isPending} onClick={() => void openPreview()}>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {t("supervisor.previewButton")}
              </Button>
            )}
          </div>
        </section>
        {send.isError && <p className="supervisor-field-error" role="alert">{t(mentorshipError(send.error))}</p>}
      </div>
      <footer><Button type="button" variant="ghost" disabled={send.isPending} onClick={() => void close()}>{t("Cancel")}</Button><Button type="submit" disabled={blocked}>{send.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t(send.isPending ? "Sending…" : "Send Invitation")}</Button></footer>
    </form>
    {previewOpen && context && (
      <Dialog open onOpenChange={open => { if (!open) setPreviewOpen(false); }}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto" data-testid="invitation-composer-preview-dialog">
          <DialogHeader>
            <DialogTitle>{t("supervisor.previewTitle")}</DialogTitle>
            <DialogDescription>{t("supervisor.previewSubtitle")}</DialogDescription>
          </DialogHeader>
          {previewLoading ? (
            <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {t("supervisor.previewLoading")}
            </p>
          ) : previewDossier ? (
            <div className="space-y-5 pt-2">
              <MentorInvitationBrief
                context={{ title: previewDossier.project.title, researchField: previewDossier.project.researchField, researchAreas: previewDossier.project.researchAreas, senderDisplayName: previewDossier.senderDisplayName ?? context.senderDisplayName, memberCount: previewDossier.team.teamMemberCount }}
                summary={previewDossier.project.abstract}
                message={previewDossier.whyThisLecturer.message}
                support={previewDossier.expectations.supportAreas}
                dossier={previewDossier}
                showTeamPreview
              />
              {content.attachments.length > 0 && (
                <div className="border-t border-border/70 pt-4">
                  <InvitationAttachments attachments={content.attachments} />
                </div>
              )}
            </div>
          ) : (
            <div role="alert" className="space-y-2 text-sm">
              <p>{t("supervisor.previewFailed")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => void openPreview()}>{t("Try again")}</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    )}
  </SheetContent></Sheet>;
}
