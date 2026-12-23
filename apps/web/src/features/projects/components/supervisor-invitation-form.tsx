import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { researchContextText, hasMeaningfulResearchText, type AvailableMentor, type InvitationDossier, type InvitationDossierInput, type InvitationProjectDetails, type MentorPlanCandidate } from "@trend/shared-types";
import { AlertTriangle, Eye, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { academicSupportApi, type MentorPreview } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { canLeaveWorkspace } from "./workspace-common";
import { defaultMentorPolicy, MentorAssignmentNotice } from "./mentor-access-workspace";
import { LecturerInvitationCard } from "./lecturer-invitation-card";
import { MentorInvitationBrief, MentorInvitationProjectDetails } from "./mentor-invitation-brief";
import { InvitationAttachments, InvitationUpload, useInvitationContent } from "./mentorship-invitation-content";
import "../supervisor-invitation.css";

type Lecturer = Pick<AvailableMentor, "_id" | "fullName"> & Partial<AvailableMentor>;
type Draft = {
  summary: string;
  message: string;
  shareProjectDetails?: boolean;
  discoveryProfileToken?: string;
  overviewOnly?: boolean;
  shareTeamProfiles?: boolean;
  signature?: string;
  key?: string;
};

function draftDossier(draft: Draft, details?: InvitationProjectDetails): InvitationDossierInput {
  const profile = draft.shareProjectDetails && draft.discoveryProfileToken ? details : undefined;
  const shareTeam = draft.shareTeamProfiles !== false;
  return {
    researchSummary: draft.summary,
    ...(draft.shareProjectDetails !== undefined ? {
      shareProjectDetails: draft.shareProjectDetails,
      ...(draft.shareProjectDetails ? { sharedNeedScopeIds: profile?.sharedNeeds?.map(need => need.scopeId) ?? [] } : {}),
      ...(profile ? { discoveryProfileToken: draft.discoveryProfileToken } : {}),
    } : {}),
    shareRepresentativeProfile: shareTeam,
    shareTeamOverview: shareTeam,
    expectations: { supportAreas: profile?.supportTypes ?? [] },
  };
}

function projectOverviewDetails(details: InvitationProjectDetails): InvitationProjectDetails {
  return {
    ...(details.discoveryTitle ? { discoveryTitle: details.discoveryTitle } : {}),
    ...(details.description ? { description: details.description } : {}),
    ...(details.keywords?.length ? { keywords: details.keywords } : {}),
    ...(details.topics?.length ? { topics: details.topics } : {}),
    ...(details.researchApproach ? { researchApproach: details.researchApproach } : {}),
    ...(details.researchStage ? { researchStage: details.researchStage } : {}),
  };
}
type Props = { project: MentorPreview; mentor: Lecturer; initialMessage?: string; onClose: () => void; onSent?: () => void; planned?: { candidate: MentorPlanCandidate; version: number }; application?: { id: string; version: number } };

function recoverDraft(storageKey: string): Draft | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (!value || typeof value.summary !== "string" || !(typeof value.message === "string" || typeof value.reason === "string")) return;
    return {
      summary: value.summary,
      discoveryProfileToken: typeof value.discoveryProfileToken === "string" ? value.discoveryProfileToken : undefined,
      overviewOnly: value.overviewOnly ?? !value.discoveryProfileToken,
      message: value.message ?? [value.reason, value.additional].filter(v => typeof v === "string" && v.trim()).join("\n\n"),
      ...(typeof value.shareProjectDetails === "boolean" ? { shareProjectDetails: value.shareProjectDetails } : {}),
      ...(typeof value.shareTeamProfiles === "boolean" ? { shareTeamProfiles: value.shareTeamProfiles } : {}),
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
  const [prefilledFromProfile, setPrefilledFromProfile] = useState(false);
  const [hydratedFromDraft, setHydratedFromDraft] = useState(Boolean(initial));
  const [showAiDraft, setShowAiDraft] = useState(Boolean(initialMessage?.trim() && initial?.message.trim() && initial.message.trim() !== initialMessage.trim()));
  const content = useInvitationContent(project.id, "PROJECT_TO_LECTURER", true, ["UNASSIGNED"], mentor._id);
  const [hydrated, setHydrated] = useState(false);
  const edited = useRef(false), seeded = useRef(Boolean(initial?.summary)), savingDraft = useRef(false);
  useEffect(() => {
    if (!content.ready || hydrated) return;
    setHydrated(true);
    if (!initial && !edited.current && (content.hasSavedDraft || content.message.trim())) {
      setHydratedFromDraft(true);
      if (content.dossier) seeded.current = true;
      setDraft(current => ({
        ...current,
        message: content.message || (initialMessage?.trim() ? current.message : ""),
        ...(content.dossier
          ? {
              summary: content.dossier.researchSummary ?? current.summary,
              discoveryProfileToken: content.dossier.discoveryProfileToken,
              overviewOnly: !content.dossier.discoveryProfileToken,
              ...(typeof content.dossier.shareProjectDetails === "boolean" ? { shareProjectDetails: content.dossier.shareProjectDetails } : {}),
              ...(typeof content.dossier.shareRepresentativeProfile === "boolean" || typeof content.dossier.shareTeamOverview === "boolean"
                ? { shareTeamProfiles: Boolean(content.dossier.shareRepresentativeProfile || content.dossier.shareTeamOverview) }
                : {}),
            }
          : {}),
      }));
      if (initialMessage?.trim() && content.message.trim() && content.message.trim() !== initialMessage.trim()) setShowAiDraft(true);
    } else if (draft.message.trim()) content.change({ message: draft.message });
  }, [content, initial, initialMessage, draft.message, hydrated]);
  const settings = useQuery({ queryKey: ["academic-support", actor, "discovery-settings", project.id], queryFn: () => academicSupportApi.settings(project.id), retry: false, refetchOnWindowFocus: true });
  const context = settings.data?.invitationContext;
  const shareProjectDetails = Boolean(context?.details && context.detailsToken && draft.shareProjectDetails !== false);
  const profileChanged = shareProjectDetails && Boolean(draft.discoveryProfileToken && draft.discoveryProfileToken !== context?.detailsToken);
  const attachProfile = (checked: boolean) => {
    edited.current = true;
    setDraft(current => ({ ...current, shareProjectDetails: checked, overviewOnly: false,
      ...(checked && profileChanged && prefilledFromProfile ? { summary: profileSummary } : {}),
      discoveryProfileToken: checked ? context?.detailsToken : undefined }));
  };
  useEffect(() => {
    if (!hydrated || settings.isFetching || !shareProjectDetails || draft.overviewOnly || draft.discoveryProfileToken) return;
    setDraft(current => ({ ...current, shareProjectDetails: true, discoveryProfileToken: context?.detailsToken }));
  }, [hydrated, settings.isFetching, shareProjectDetails, draft.overviewOnly, draft.discoveryProfileToken, context?.detailsToken]);
  const profilePending = shareProjectDetails && !draft.overviewOnly && !draft.discoveryProfileToken;
  useEffect(() => {
    const needsSync = edited.current || Boolean(initial || (initialMessage?.trim() && !content.message.trim()));
    if (!hydrated || !content.ready || !needsSync || !context || profilePending || profileChanged) return;
    const dossier = draftDossier(draft, context.details);
    if (content.message !== draft.message || JSON.stringify(content.dossier) !== JSON.stringify(dossier)) content.change({ message: draft.message, dossier });
  }, [hydrated, content, draft, initial, initialMessage, context, profilePending, profileChanged]);
  const busy = useRef(false);
  const receipt = useRef<{ signature: string; key: string } | undefined>(initial?.signature && initial.key ? { signature: initial.signature, key: initial.key } : undefined);
  const profileSummary = settings.data ? researchContextText(settings.data.summary) : "";
  useEffect(() => {
    if (!hydrated || !settings.data || settings.isFetching || seeded.current) return;
    seeded.current = true;
    const seededSummary = researchContextText(settings.data.summary);
    if (!seededSummary) return;
    setDraft(current => {
      if (current.summary) return current;
      setPrefilledFromProfile(true);
      return { ...current, summary: seededSummary };
    });
  }, [settings.data, settings.isFetching, hydrated]);
  const matchesProfileSummary = Boolean(
    profileSummary && draft.summary.trim() === profileSummary.trim() && (prefilledFromProfile || !edited.current),
  );
  const hasProfileExtras = Boolean(
    context?.details?.sharedNeeds?.length
    || context?.details?.supportTypes?.length
    || context?.details?.mentoringNeeds
    || context?.details?.ongoingSupport
    || context?.details?.supportUndecided
    || context?.details?.sharedCollaboration,
  );
  const staleSummary = Boolean(profileSummary && draft.summary.trim() !== profileSummary.trim());
  const missingProfileNeeds = Boolean(draft.overviewOnly && shareProjectDetails && hasProfileExtras);
  const showOutdatedDraftBanner = Boolean(
    hydrated && context && !profileChanged && (
      missingProfileNeeds
      || (hydratedFromDraft && !edited.current && staleSummary)
    ),
  );
  useEffect(() => {
    if (saved) return;
    if (!edited.current && !initial && !initialMessage?.trim() && !receipt.current) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, ...receipt.current })); } catch { /* In-memory recovery remains available. */ }
  }, [draft, saved, storageKey, initial, initialMessage]);
  const update = <K extends keyof Draft>(field: K, value: Draft[K]) => {
    edited.current = true;
    if (field === "summary") setPrefilledFromProfile(false);
    setDraft(current => ({ ...current, [field]: value }));
    if (field === "message" && content.ready) content.change({ message: String(value ?? "") });
  };
  const saveDraft = async () => {
    if (savingDraft.current || !content.ready || content.uploading || send.isPending) return;
    savingDraft.current = true;
    content.change({ message: draft.message, dossier: draftDossier(draft, context?.details) });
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
  };
  const shareTeamProfiles = draft.shareTeamProfiles !== false;
  const consentSummary = settings.data?.memberConsentSummary;
  const eligibleProfileCount = consentSummary
    ? consentSummary.members.filter(member => member.effectiveVisibleToLecturers).length
    : undefined;
  const totalMemberCount = consentSummary?.totalMembers ?? context?.memberCount;
  const buildDossierFor = (source: Draft): InvitationDossierInput => {
    const sharing = Boolean(context?.details && context.detailsToken && source.shareProjectDetails !== false);
    return {
      ...draftDossier({ ...source, shareProjectDetails: sharing || undefined }, context?.details),
      presentation: "BRIEF",
      researchSummary: source.summary.trim(),
      sharingConfirmed: true,
    };
  };
  const dossier = buildDossierFor(draft);
  const accessPolicy = defaultMentorPolicy();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDossier, setPreviewDossier] = useState<InvitationDossier | undefined>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewSeq = useRef(0);
  const openPreview = async (overrideDossier?: InvitationDossierInput) => {
    const seq = ++previewSeq.current;
    setPreviewOpen(true);
    setPreviewDossier(undefined);
    setPreviewLoading(true);
    try {
      const result = await academicSupportApi.previewDossier(project.id, {
        mentorUserId: mentor._id,
        message: draft.message.trim(),
        mentorRole: "UNASSIGNED",
        access: accessPolicy,
        dossier: overrideDossier ?? dossier,
      });
      if (previewSeq.current !== seq) return;
      setPreviewDossier(result);
    } catch (error) {
      if (previewSeq.current !== seq) return;
      if ((error as { response?: { status?: number } })?.response?.status === 409) void settings.refetch();
      setPreviewDossier(undefined);
    } finally {
      if (previewSeq.current === seq) setPreviewLoading(false);
    }
  };
  const syncWithLatestProfile = (refreshPreview = false) => {
    edited.current = true;
    const synced: Draft = {
      ...draft,
      summary: profileSummary || draft.summary,
      shareProjectDetails: Boolean(context?.details && context.detailsToken),
      overviewOnly: false,
      discoveryProfileToken: context?.detailsToken,
    };
    if (profileSummary) setPrefilledFromProfile(true);
    setDraft(synced);
    if (refreshPreview) {
      void openPreview(buildDossierFor(synced));
    }
  };
  const payload = { ...(application ? { applicationId: application.id, expectedApplicationVersion: application.version } : {}), mentorRole: "UNASSIGNED" as const, attachmentIds: content.attachments.map(file => file.id), dossier, access: accessPolicy, expectedPreviewToken: shareProjectDetails ? context?.detailsToken : context?.token, ...(planned ? { candidateId: planned.candidate.id, expectedPlanVersion: planned.version } : {}) };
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
  const blocked = !hydrated || profileChanged || profilePending || send.isPending || settings.isFetching || settings.isError || !context || !content.ready || content.uploading || Boolean(content.error);
  const meta = settings.data ?? project;
  return <Sheet open onOpenChange={open => { if (!open) void close(); }}><SheetContent className="supervisor-invitation-sheet" data-no-i18n closeLabel={t("Close")}>
    <header><SheetTitle>{t("supervisor.invite")}</SheetTitle><SheetDescription>{t("supervisor.description")}</SheetDescription></header>
    <form noValidate onSubmit={async e => {
      e.preventDefault(); setAttempted(true);
      if (busy.current || blocked) return;
      if (Object.values(errors).some(Boolean)) { document.getElementById(errors.summary ? "invite-summary" : "invite-message")?.focus(); return; }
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
          <div className="supervisor-project-brief">
            <strong>{(shareProjectDetails && context?.details?.discoveryTitle) || context?.title || meta.title}</strong>
            {shareProjectDetails && <p>{[...new Set([context?.researchField, ...context?.researchAreas ?? []].filter(Boolean))].join(" · ")}</p>}
          </div>
          {/^(?:test|project|dự án)$/i.test((context?.title ?? meta.title).trim()) && <small>{t("supervisor.titleHint")}</small>}
        </section>
        {settings.isLoading && <p role="status">{t("Loading…")}</p>}
        {settings.isError && <div role="alert"><p>{t("supervisor.loadError")}</p><Button type="button" size="sm" variant="outline" onClick={() => void settings.refetch()}>{t("Try again")}</Button></div>}
        {showOutdatedDraftBanner && (
          <div
            role="status"
            data-testid="invitation-outdated-draft-banner"
            className="flex flex-col gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-3 text-xs leading-5 text-amber-950 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <p>
                {isVi
                  ? "Đang mở bản nháp lời mời cũ — phần tóm tắt hoặc nhu cầu hỗ trợ chưa khớp với Hồ sơ tìm cố vấn mới nhất."
                  : "This invitation is using an older draft — its summary or mentoring needs do not match your latest discovery profile."}
              </p>
            </div>
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 border-amber-600/30 bg-background/80 px-2.5 text-xs text-foreground hover:bg-background"
                disabled={send.isPending}
                onClick={() => syncWithLatestProfile(false)}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                {isVi ? "Đồng bộ theo Hồ sơ tìm cố vấn mới nhất" : "Sync with latest discovery profile"}
              </Button>
            </div>
          </div>
        )}
        <fieldset disabled={!hydrated || send.isPending}>
          <div className="grid gap-[0.45rem]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="invite-summary">{t("supervisor.summary")} *</label>
              {matchesProfileSummary && (
                <span className="inline-flex items-center gap-2 text-xs font-normal text-muted-foreground">
                  <span>{isVi ? "Đã lấy từ Hồ sơ tìm cố vấn" : "Pre-filled from discovery profile"}</span>
                  <button
                    type="button"
                    className="font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50"
                    disabled={send.isPending}
                    onClick={() => {
                      update("summary", "");
                      document.getElementById("invite-summary")?.focus();
                    }}
                  >
                    {isVi ? "Xóa" : "Clear"}
                  </button>
                </span>
              )}
            </div>
            <textarea id="invite-summary" rows={matchesProfileSummary ? 2 : 4} placeholder={t("supervisor.summaryPlaceholder")} maxLength={2000} value={draft.summary} onChange={e => update("summary", e.target.value)} aria-invalid={attempted && !!errors.summary} aria-describedby={attempted && errors.summary ? "invite-summary-error" : undefined} />
            {!matchesProfileSummary && <small>{t("supervisor.summaryHint")}</small>}
            {profileSummary && !matchesProfileSummary && draft.summary.trim() !== profileSummary.trim() && (
              <button type="button" className="justify-self-start text-xs font-medium text-primary" onClick={() => {
                update("summary", profileSummary);
                setPrefilledFromProfile(true);
              }}>{isVi ? "Dùng giới thiệu từ hồ sơ mới nhất" : "Use latest profile introduction"}</button>
            )}
            {errorFor("summary")}
          </div>
          <label htmlFor="invite-message">{t("supervisor.reason")} *<textarea id="invite-message" rows={3} maxLength={1000} value={draft.message} placeholder={t("supervisor.reasonPlaceholder")} onChange={e => update("message", e.target.value)} aria-invalid={attempted && !!errors.message} aria-describedby={attempted && errors.message ? "invite-message-error" : undefined} />{errorFor("message")}</label>
        </fieldset>
        {context?.details && context.detailsToken && <section className="space-y-3 border-t pt-4" data-no-i18n>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium leading-snug">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={shareProjectDetails} disabled={send.isPending}
              onChange={event => attachProfile(event.target.checked)} />
            <span>{draft.overviewOnly && shareProjectDetails ? t("supervisor.includeProjectOverview") : (isVi ? "Đính kèm hồ sơ tìm cố vấn" : "Attach mentor discovery profile")}</span>
          </label>
          {shareProjectDetails && <div className="space-y-2 pl-6">
            {draft.overviewOnly && !showOutdatedDraftBanner && !profileChanged && <Button type="button" size="sm" variant="outline" disabled={send.isPending} onClick={() => attachProfile(true)}>
              {isVi ? "Thêm nhu cầu từ hồ sơ hiện tại" : "Include needs from current profile"}
            </Button>}
            {profileChanged && (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-5 text-amber-950 dark:text-amber-200"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <p>{isVi ? "Hồ sơ tìm cố vấn đã thay đổi sau khi lưu nháp. Hãy kiểm tra nội dung bên dưới và bấm xác nhận trước khi gửi." : "The profile changed. Check the updated details below before sending."}</p>
                </div>
                <Button type="button" size="sm" variant="outline" className="h-7 border-amber-600/35 bg-background/90 px-2.5 text-xs text-foreground hover:bg-background" onClick={() => attachProfile(true)}>
                  {isVi ? "Dùng hồ sơ mới" : "Use updated profile"}
                </Button>
              </div>
            )}
            <MentorInvitationProjectDetails details={draft.overviewOnly ? projectOverviewDetails(context.details) : context.details} summary={draft.summary} showTitle={false} />
            <p className="text-xs leading-5 text-muted-foreground">{isVi ? "Lời mời giữ nguyên nội dung tại thời điểm gửi. Giảng viên sẽ xác nhận riêng phần có thể hỗ trợ." : "The invitation keeps this version. The lecturer confirms what they can support separately."}</p>
          </div>}
          {!shareProjectDetails && <p className="pl-6 text-xs leading-5 text-muted-foreground">{isVi ? "Vẫn gửi tên dự án, tóm tắt, đại diện nhóm, số thành viên và lời nhắn." : "The project title, summary, sender, team size and message are still included."}</p>}
        </section>}
        <section className="space-y-1.5 border-t pt-4" data-no-i18n>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium leading-snug">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              checked={shareTeamProfiles}
              disabled={send.isPending}
              onChange={event => update("shareTeamProfiles", event.target.checked)}
            />
            <span>{t("supervisor.includeTeamProfiles")}</span>
          </label>
          <p className="pl-6 text-xs leading-5 text-muted-foreground">
            {eligibleProfileCount !== undefined && totalMemberCount !== undefined
              ? eligibleProfileCount === 0
                ? (isVi ? "Chưa có thành viên nào bật chia sẻ hồ sơ công khai." : "No team members currently have shareable academic profiles.")
                : eligibleProfileCount < totalMemberCount
                  ? (isVi ? `${eligibleProfileCount}/${totalMemberCount} thành viên đủ điều kiện chia sẻ; thành viên đặt riêng tư vẫn được giữ kín.` : `${eligibleProfileCount}/${totalMemberCount} members can be shared; private profiles stay hidden.`)
                  : (isVi ? `${eligibleProfileCount}/${totalMemberCount} thành viên sẽ hiển thị kèm liên kết hồ sơ học thuật.` : `${eligibleProfileCount}/${totalMemberCount} members will be shown with links to their academic profiles.`)
              : (isVi ? "Giảng viên có thể bấm xem hồ sơ học thuật của các thành viên công khai; thành viên đặt riêng tư vẫn được giữ kín." : "Lecturers can open public academic profiles of eligible members; private profiles remain hidden.")}
          </p>
        </section>
        <section className="space-y-2.5 border-t pt-4" data-no-i18n>
          <div className="space-y-1">
            <p className="text-sm font-medium leading-snug">
              {isVi ? "Tài liệu đính kèm (tùy chọn)" : "Supporting attachments (optional)"}
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              {isVi
                ? "Đính kèm đề cương tóm tắt, slide ý tưởng hoặc tài liệu tham khảo (PDF/DOCX/ảnh) để giảng viên xem trước khi nhận lời. Bản thảo cần phản biện chi tiết sẽ gửi sau khi kết nối."
                : "Attach a short proposal, outline, or reference document (PDF/DOCX/image) for the lecturer to review before deciding. Full manuscripts for detailed review are shared after connecting."}
            </p>
          </div>
          <InvitationUpload
            disabled={!hydrated || !content.ready || send.isPending}
            uploading={content.uploading}
            onUpload={files => {
              edited.current = true;
              void content.upload(files);
            }}
          />
          <InvitationAttachments
            attachments={content.attachments}
            onRemove={send.isPending || content.uploading ? undefined : id => {
              edited.current = true;
              content.change({ attachments: content.attachments.filter(file => file.id !== id) });
            }}
          />
        </section>
        <section className="space-y-3 border-t pt-4">
          <MentorAssignmentNotice policy={accessPolicy} />
          {content.ready && <p role="status" className="text-xs text-muted-foreground">{content.status === "saving" ? (isVi ? "Đang lưu nháp…" : "Saving draft…") : content.status === "error" ? (isVi ? "Chưa lưu được bản nháp. Hãy thử lại." : "Draft could not be saved. Please retry.") : content.dirty ? (isVi ? "Có thay đổi chưa lưu" : "Unsaved changes") : content.status === "saved" ? (isVi ? "Đã lưu nháp" : "Draft saved") : (isVi ? "Chưa lưu nháp" : "Draft not saved yet")}</p>}
          {content.error && <p role="alert" className="text-sm text-destructive">{content.error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={!context || profilePending || profileChanged || !content.ready || content.uploading || content.status === "saving" || send.isPending} onClick={() => void saveDraft()}>{isVi ? "Lưu nháp" : "Save draft"}</Button>
            {context && (
              <Button type="button" variant="outline" className="gap-1.5" disabled={blocked} onClick={() => void openPreview()}>
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {t("supervisor.previewButton")}
              </Button>
            )}
          </div>
        </section>
        {send.isError && <p className="supervisor-field-error" role="alert">{t(mentorshipError(send.error))}</p>}
      </div>
      {profileChanged && (
        <div
          role="status"
          data-testid="invitation-profile-changed-footer"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/35 bg-amber-500/10 px-6 py-2.5 text-xs leading-5 text-amber-950 dark:text-amber-200"
        >
          <span className="inline-flex min-w-0 flex-1 items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              {isVi
                ? "Cần xác nhận «Dùng hồ sơ mới» trước khi gửi lời mời."
                : "Confirm “Use updated profile” before sending this invitation."}
            </span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 shrink-0 border-amber-600/35 bg-background/90 px-2.5 text-xs text-foreground hover:bg-background"
            onClick={() => attachProfile(true)}
          >
            {isVi ? "Dùng hồ sơ mới" : "Use updated profile"}
          </Button>
        </div>
      )}
      <footer><Button type="button" variant="ghost" disabled={send.isPending} onClick={() => void close()}>{t("Cancel")}</Button><Button type="submit" disabled={blocked}>{send.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t(send.isPending ? "Sending…" : "Send Invitation")}</Button></footer>
    </form>
    {previewOpen && context && (
      <Dialog open onOpenChange={open => { if (!open) setPreviewOpen(false); }}>
        <DialogContent className="flex max-h-[88dvh] max-w-2xl flex-col gap-0 overflow-hidden p-0" data-testid="invitation-composer-preview-dialog" data-no-i18n>
          <div className="shrink-0 border-b border-border/75 px-6 py-4 pr-12">
            <DialogHeader className="text-left space-y-1">
              <DialogTitle className="text-base font-semibold">{t("supervisor.previewTitle")}</DialogTitle>
              <DialogDescription className="text-xs leading-5">{t("supervisor.previewSubtitle")}</DialogDescription>
            </DialogHeader>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {profileChanged ? (
              <div role="alert" className="space-y-2 text-sm">
                <p>{isVi ? "Hồ sơ đã thay đổi. Hãy xem lại hồ sơ mới trong lời mời." : "The profile changed. Review the updated profile in the invitation."}</p>
                <Button type="button" variant="outline" onClick={() => setPreviewOpen(false)}>{isVi ? "Quay lại lời mời" : "Back to invitation"}</Button>
              </div>
            ) : previewLoading ? (
              <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t("supervisor.previewLoading")}
              </p>
            ) : previewDossier ? (
              <div className="space-y-5">
                {showOutdatedDraftBanner && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-5 text-amber-950 dark:text-amber-200"
                  >
                    <p className="min-w-0 flex-1">
                      {isVi
                        ? "Bản xem trước này đang lấy từ bản nháp lời mời cũ nên chưa gồm đầy đủ Hồ sơ tìm cố vấn mới nhất."
                        : "This preview reflects an older draft and does not include your latest discovery profile."}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 gap-1.5 border-amber-600/30 bg-background/80 px-2.5 text-xs text-foreground hover:bg-background"
                      disabled={send.isPending}
                      onClick={() => syncWithLatestProfile(true)}
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      {isVi ? "Đồng bộ & xem lại" : "Sync & refresh preview"}
                    </Button>
                  </div>
                )}
                <MentorInvitationBrief
                  context={{ title: previewDossier.project.title, researchField: previewDossier.project.researchField, researchAreas: previewDossier.project.researchAreas, senderDisplayName: previewDossier.senderDisplayName ?? context.senderDisplayName, memberCount: previewDossier.team.teamMemberCount }}
                  summary={previewDossier.project.abstract}
                  message={previewDossier.whyThisLecturer.message}
                  support={previewDossier.expectations.supportAreas}
                  dossier={previewDossier}
                  showTeamPreview
                  showConsentDetails
                />
                {content.attachments.length > 0 && (
                  <section className="space-y-2.5 border-t border-border/70 pt-4" data-no-i18n>
                    <h4 className="text-sm font-semibold text-foreground">
                      {isVi ? `Tài liệu đính kèm (${content.attachments.length})` : `Attachments (${content.attachments.length})`}
                    </h4>
                    <InvitationAttachments attachments={content.attachments} />
                  </section>
                )}
              </div>
            ) : (
              <div role="alert" className="space-y-2 text-sm">
                <p>{t("supervisor.previewFailed")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void openPreview()}>{t("Try again")}</Button>
              </div>
            )}
          </div>
          <div className="shrink-0 flex items-center justify-end border-t border-border/75 bg-muted/15 px-6 py-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setPreviewOpen(false)}>
              {isVi ? "Đóng" : t("Close")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )}
  </SheetContent></Sheet>;
}
