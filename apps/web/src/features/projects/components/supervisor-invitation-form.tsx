import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hasMeaningfulResearchText, MENTOR_SUPPORT_AREAS, type AvailableMentor, type InvitationDossierInput, type MentorPlanCandidate, type ResearchSupportType } from "@trend/shared-types";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { academicSupportApi, type MentorPreview } from "../api/academic-support.api";
import { mentorshipError } from "./mentoring-preferences";
import { canLeaveWorkspace, useUnsavedWorkspace } from "./workspace-common";
import { defaultMentorPolicy } from "./mentor-access-workspace";
import { LecturerInvitationCard } from "./lecturer-invitation-card";
import { formatSupportType } from "./mentor-recommendation-helpers";
import "../supervisor-invitation.css";

type Lecturer = Pick<AvailableMentor, "_id" | "fullName"> & Partial<AvailableMentor>;
type Draft = { summary: string; message: string; supportAreas?: ResearchSupportType[]; customSupportEnabled?: boolean; customSupport?: string; signature?: string; key?: string };
type Props = { project: MentorPreview; mentor: Lecturer; initialMessage?: string; onClose: () => void; onSent?: () => void; planned?: { candidate: MentorPlanCandidate; version: number }; application?: { id: string; version: number } };

function recoverDraft(storageKey: string): Draft | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (!value || typeof value.summary !== "string" || !(typeof value.message === "string" || typeof value.reason === "string")) return;
    const recoveredAreas: unknown[] = Array.isArray(value.supportAreas) ? value.supportAreas : [];
    const supportAreas = [...new Set(recoveredAreas.filter((area): area is ResearchSupportType => MENTOR_SUPPORT_AREAS.some(option => option.id === area)))];
    return { summary: value.summary, message: value.message ?? [value.reason, value.additional].filter(v => typeof v === "string" && v.trim()).join("\n\n"), supportAreas, customSupportEnabled: value.customSupportEnabled === true, customSupport: typeof value.customSupport === "string" ? value.customSupport.slice(0, 80) : "", signature: typeof value.signature === "string" ? value.signature : undefined, key: typeof value.key === "string" ? value.key : undefined };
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
    if (cleanedOverride) {
      return { summary: initial?.summary ?? "", message: cleanedOverride, supportAreas: initial?.supportAreas, customSupportEnabled: initial?.customSupportEnabled, customSupport: initial?.customSupport };
    }
    return initial ?? { summary: "", message: "" };
  });
  const [attempted, setAttempted] = useState(false), [saved, setSaved] = useState(false);
  const seeded = useRef(Boolean(initial?.summary)), busy = useRef(false);
  const receipt = useRef<{ signature: string; key: string } | undefined>(initial?.signature && initial.key ? { signature: initial.signature, key: initial.key } : undefined);
  const settings = useQuery({ queryKey: ["academic-support", actor, "discovery-settings", project.id], queryFn: () => academicSupportApi.settings(project.id), retry: false });
  useEffect(() => {
    if (!settings.data || seeded.current) return;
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
      summary: current.summary || settings.data!.invitationDefaults?.summary || settings.data!.summary || "",
      message: current.message || suggestedDraftMessage,
    }));
  }, [settings.data, mentor.recommendation]);
  useEffect(() => { if (!saved) { try { sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, ...receipt.current })); } catch { /* In-memory recovery remains available. */ } } }, [draft, saved, storageKey]);
  useUnsavedWorkspace(!saved && Boolean(draft.message.trim() || draft.summary !== settings.data?.invitationDefaults?.summary || draft.supportAreas?.length || draft.customSupportEnabled));
  const update = <K extends keyof Draft>(field: K, value: Draft[K]) => { setDraft(current => ({ ...current, [field]: value })); };
  const onlyNumbersAndSymbols = (value: string) => /\p{N}/u.test(value) && !/\p{L}/u.test(value);
  const errors = {
    summary: onlyNumbersAndSymbols(draft.summary) ? t("supervisor.summaryNumbersError") : !hasMeaningfulResearchText(draft.summary) ? t("supervisor.summaryError") : "",
    message: onlyNumbersAndSymbols(draft.message) ? t("supervisor.reasonNumbersError") : !hasMeaningfulResearchText(draft.message) ? t("supervisor.reasonError") : "",
    customSupport: draft.customSupportEnabled && (!hasMeaningfulResearchText(draft.customSupport ?? "") || (draft.customSupport?.trim().length ?? 0) > 80 || MENTOR_SUPPORT_AREAS.some(area => area.id === draft.customSupport?.trim().toUpperCase())) ? t("supervisor.customSupportError") : "",
  };
  const context = settings.data?.invitationContext;
  const dossier: InvitationDossierInput = { presentation: "BRIEF", researchSummary: draft.summary.trim(), sharingConfirmed: true, expectations: { supportAreas: [...(draft.supportAreas ?? []), ...(draft.customSupportEnabled && draft.customSupport?.trim() ? [draft.customSupport.trim()] : [])] } };
  const payload = { ...(application ? { applicationId: application.id, expectedApplicationVersion: application.version } : {}), mentorRole: "UNASSIGNED" as const, attachmentIds: [], dossier, access: defaultMentorPolicy(), expectedPreviewToken: context?.token, ...(planned ? { candidateId: planned.candidate.id, expectedPlanVersion: planned.version } : {}) };
  const signature = JSON.stringify({ payload, message: draft.message.trim() });
  const send = useMutation({ mutationFn: async () => {
    if (useAuthStore.getState().user?.id !== actor) throw new Error("Your account changed. Reopen the invitation before continuing.");
    if (receipt.current?.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    try { sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, ...receipt.current })); } catch { /* Keep the original request in memory. */ }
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
  const blocked = send.isPending || settings.isFetching || settings.isError || !context;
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
        {send.isError && <p className="supervisor-field-error" role="alert">{t(mentorshipError(send.error))}</p>}
      </div>
      <footer><Button type="button" variant="ghost" disabled={send.isPending} onClick={() => void close()}>{t("Cancel")}</Button><Button type="submit" disabled={blocked}>{send.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{t(send.isPending ? "Sending…" : "Send Invitation")}</Button></footer>
    </form>
  </SheetContent></Sheet>;
}
