import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { researchContextText, hasMeaningfulResearchText, MENTOR_SUPPORT_AREAS, type AvailableMentor, type InvitationDossier, type InvitationDossierInput, type MentorPlanCandidate, type ResearchSupportType } from "@trend/shared-types";
import { Eye, Loader2, Lock, Users } from "lucide-react";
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
import { defaultMentorPolicy } from "./mentor-access-workspace";
import { LecturerInvitationCard } from "./lecturer-invitation-card";
import { MentorInvitationBrief } from "./mentor-invitation-brief";
import { formatSupportType } from "./mentor-recommendation-helpers";
import { InvitationAttachments, InvitationUpload, useInvitationContent } from "./mentorship-invitation-content";
import "../supervisor-invitation.css";

type Lecturer = Pick<AvailableMentor, "_id" | "fullName"> & Partial<AvailableMentor>;
type Draft = {
  summary: string;
  message: string;
  supportAreas?: ResearchSupportType[];
  customSupportEnabled?: boolean;
  customSupport?: string;
  shareRepresentativeProfile?: boolean;
  shareTeamOverview?: boolean;
  signature?: string;
  key?: string;
};

function draftDossier(draft: Draft): InvitationDossierInput {
  return {
    researchSummary: draft.summary,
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
      supportAreas,
      customSupportEnabled: value.customSupportEnabled === true,
      customSupport: typeof value.customSupport === "string" ? value.customSupport.slice(0, 80) : "",
      ...(typeof value.shareRepresentativeProfile === "boolean" ? { shareRepresentativeProfile: value.shareRepresentativeProfile } : {}),
      ...(typeof value.shareTeamOverview === "boolean" ? { shareTeamOverview: value.shareTeamOverview } : {}),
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
      return { summary: initial?.summary ?? "", message: cleanedOverride, supportAreas: initial?.supportAreas, customSupportEnabled: initial?.customSupportEnabled, customSupport: initial?.customSupport };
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
              supportAreas: known,
              customSupportEnabled: Boolean(custom),
              customSupport: custom ?? "",
              ...(typeof content.dossier.shareRepresentativeProfile === "boolean" ? { shareRepresentativeProfile: content.dossier.shareRepresentativeProfile } : {}),
              ...(typeof content.dossier.shareTeamOverview === "boolean" ? { shareTeamOverview: content.dossier.shareTeamOverview } : {}),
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
  const settings = useQuery({ queryKey: ["academic-support", actor, "discovery-settings", project.id], queryFn: () => academicSupportApi.settings(project.id), retry: false });
  useEffect(() => {
    if (!hydrated || !settings.data || seeded.current) return;
    seeded.current = true;
    const rec = mentor.recommendation;
    const coveredTitles = rec?.needs
      .filter(n => n.relationship === "RELATED_EVIDENCE" || n.relationship === "DECLARED_SUPPORT" || n.relationship === "LECTURER_CONFIRMED")
      .slice(0, 2)
      .map(n => n.needTitle) ?? [];
    const discussTitles = rec?.needs
      .filter(n => n.relationship === "NEEDS_DISCUSSION")
      .slice(0, 1)
      .map(n => n.needTitle) ?? [];
    const suggestedDraftMessage = coveredTitles.length > 0
      ? `Nhóm mong muốn mời thầy/cô hướng dẫn cho dự án, đặc biệt ở nội dung: ${coveredTitles.join(", ")}.${discussTitles.length ? ` Nhóm cũng rất mong được trao đổi thêm về ${discussTitles[0]}.` : ""}`
      : "";
    setDraft(current => ({
      ...current,
      summary: current.summary || researchContextText(settings.data!.invitationDefaults?.summary) || researchContextText(settings.data!.summary) || "",
      message: current.message || suggestedDraftMessage,
    }));
  }, [settings.data, mentor.recommendation, hydrated]);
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
  const dossierDefaults = settings.data?.dossierDefaults;
  const memberConsentSummary = settings.data?.memberConsentSummary;
  const hasTeamDefaults = Boolean(dossierDefaults || memberConsentSummary);
  const totalMembers = context?.memberCount ?? dossierDefaults?.teamMemberCount ?? memberConsentSummary?.totalMembers ?? project.teamMemberCount ?? 1;
  const otherMemberCount = Math.max(0, totalMembers - 1);
  const shareableMembers = dossierDefaults?.shareableMembers ?? [];
  const shareableMemberCount = dossierDefaults?.shareableMemberCount ?? shareableMembers.length;
  const unsharedMemberCount = Math.max(0, otherMemberCount - shareableMemberCount);
  const ownerConsentRow = memberConsentSummary?.members.find(m => m.role === "OWNER");
  const ownerProfilePrivate = ownerConsentRow?.profileVisibility === "PRIVATE";
  const shareRepEnabled = draft.shareRepresentativeProfile ?? (hasTeamDefaults ? true : undefined);
  const shareTeamEnabled = draft.shareTeamOverview ?? (hasTeamDefaults && shareableMemberCount > 0 ? true : undefined);

  const selectedSupportAreas = [
    ...(draft.supportAreas ?? []),
    ...(draft.customSupportEnabled && draft.customSupport?.trim() ? [draft.customSupport.trim()] : []),
  ];
  const dossier: InvitationDossierInput = {
    presentation: "BRIEF",
    researchSummary: draft.summary.trim(),
    sharingConfirmed: true,
    ...(shareRepEnabled !== undefined ? { shareRepresentativeProfile: shareRepEnabled, shareRepresentativeLinks: shareRepEnabled, shareRepresentativeWorks: shareRepEnabled } : {}),
    ...(shareTeamEnabled !== undefined ? { shareTeamOverview: shareTeamEnabled } : {}),
    ...(shareRepEnabled || shareTeamEnabled ? { shareCompetencies: true } : {}),
    expectations: { supportAreas: selectedSupportAreas },
  };
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDossier, setPreviewDossier] = useState<InvitationDossier | undefined>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const openPreview = async () => {
    setPreviewOpen(true);
    setPreviewDossier(undefined);
    if (typeof academicSupportApi.previewDossier !== "function") return;
    setPreviewLoading(true);
    try {
      const result = await academicSupportApi.previewDossier(project.id, {
        mentorUserId: mentor._id,
        message: draft.message.trim(),
        mentorRole: "UNASSIGNED",
        access: defaultMentorPolicy(),
        dossier,
      });
      setPreviewDossier(result);
    } catch {
      setPreviewDossier(undefined);
    } finally {
      setPreviewLoading(false);
    }
  };
  const payload = { ...(application ? { applicationId: application.id, expectedApplicationVersion: application.version } : {}), mentorRole: "UNASSIGNED" as const, attachmentIds: content.attachments.map(item => item.id), dossier, access: defaultMentorPolicy(), expectedPreviewToken: context?.token, ...(planned ? { candidateId: planned.candidate.id, expectedPlanVersion: planned.version } : {}) };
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
          <div className="supervisor-project-brief"><strong>{context?.title ?? meta.title}</strong><p>{context?.researchField}</p><small>{context?.senderDisplayName} · {context?.memberCount ?? "—"} {t("supervisor.members")}</small></div>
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
        {hasTeamDefaults && (
          <section className="supervisor-team-sharing space-y-3 border-t pt-4" aria-labelledby="invite-team-sharing-heading" data-testid="composer-team-sharing">
            <div className="space-y-1">
              <h3 id="invite-team-sharing-heading" className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{t("supervisor.teamSharingTitle")}</span>
              </h3>
              <p className="text-xs leading-5 text-muted-foreground">{t("supervisor.teamSharingDesc")}</p>
            </div>
            <div className="space-y-2.5 rounded-lg border border-border/80 bg-muted/15 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-medium text-foreground">{t("supervisor.shareRepProfile")}</p>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {dossierDefaults?.representative?.fullName ?? context?.senderDisplayName}
                    {dossierDefaults?.representative?.institutionName ? ` · ${dossierDefaults.representative.institutionName}` : ""}
                    {dossierDefaults?.representative?.programName ? ` · ${dossierDefaults.representative.programName}` : ""}
                  </p>
                  {ownerProfilePrivate && (
                    <p className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{t("supervisor.repPrivateHint")}</span>
                    </p>
                  )}
                </div>
                <Switch
                  aria-label={t("supervisor.shareRepProfile")}
                  checked={shareRepEnabled === true}
                  disabled={send.isPending}
                  onCheckedChange={checked => update("shareRepresentativeProfile", checked)}
                />
              </div>
              {otherMemberCount > 0 && (
                <div className="border-t border-border/60 pt-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-foreground">
                        {t("supervisor.shareTeamMembers")} ({shareableMemberCount}/{otherMemberCount})
                      </p>
                      {shareableMemberCount > 0 ? (
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {shareableMembers.map(m => m.fullName).join(", ") || `${shareableMemberCount} ${t("supervisor.members")}`}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">{t("supervisor.noConsentedTeammates")}</p>
                      )}
                    </div>
                    <Switch
                      aria-label={t("supervisor.shareTeamMembers")}
                      checked={shareTeamEnabled === true && shareableMemberCount > 0}
                      disabled={send.isPending || shareableMemberCount === 0}
                      onCheckedChange={checked => update("shareTeamOverview", checked)}
                    />
                  </div>
                  {unsharedMemberCount > 0 && (
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{unsharedMemberCount} {t("supervisor.unsharedTeammatesNote")}</span>
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>
        )}
        <section className="space-y-3 border-t pt-4">
          <InvitationAttachments attachments={content.attachments} onRemove={send.isPending ? undefined : id => content.change({ attachments: content.attachments.filter(item => item.id !== id) })} />
          <InvitationUpload disabled={!content.ready || send.isPending || content.attachments.length >= 5} uploading={content.uploading} onUpload={files => void content.upload(files)} />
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
          ) : (
            <div className="space-y-5 pt-2">
              <MentorInvitationBrief
                context={context}
                summary={previewDossier?.project.abstract ?? draft.summary}
                message={previewDossier?.whyThisLecturer.message ?? draft.message}
                support={previewDossier?.expectations.supportAreas ?? selectedSupportAreas}
                dossier={previewDossier ?? (hasTeamDefaults ? {
                  version: 1,
                  presentation: "BRIEF",
                  senderDisplayName: context.senderDisplayName,
                  generatedAt: new Date().toISOString(),
                  project: { id: project.id, title: context.title, abstract: draft.summary.trim(), abstractApproved: true, researchField: context.researchField, researchAreas: context.researchAreas, keywords: [], stage: project.stage, teamMemberCount: totalMembers },
                  team: {
                    teamMemberCount: totalMembers,
                    representative: shareRepEnabled ? (dossierDefaults?.representative ?? null) : null,
                    sharedMembersCount: shareTeamEnabled ? shareableMembers.length : 0,
                    sharedMembers: shareTeamEnabled ? shareableMembers : [],
                    privacyRedactedCount: shareTeamEnabled ? unsharedMemberCount : otherMemberCount,
                  },
                  competencies: dossierDefaults?.competencies ?? { researchMethods: [], technicalSkills: [], researchTools: [], experienceHighlights: [], integrityNotice: "" },
                  whyThisLecturer: { message: draft.message.trim() },
                  expectations: { supportAreas: selectedSupportAreas },
                  accessPreview: { mentorRole: "UNASSIGNED", preset: "ADVISOR", permissionCount: 0, permissions: [], sharedResourceSummary: [], beforeAcceptNotice: "", afterAcceptNotice: "" },
                } : undefined)}
                showTeamPreview
              />
              {content.attachments.length > 0 && (
                <div className="border-t border-border/70 pt-4">
                  <InvitationAttachments attachments={content.attachments} />
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    )}
  </SheetContent></Sheet>;
}
