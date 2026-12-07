import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { GapValidationAction, GapValidationQueueItem, ResearchGapItem } from "@trend/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { useAddGapValidation, useGapEvidenceRecords, useGapValidations, useRequestGapValidation } from "../hooks/use-gaps";
import { PersonalGapPacket } from "./personal-gap-packet";

/** Statuses after the owner requested validation; validations become visible from then on. */
const SHARED_WITH_EXPERTS = ["UNDER_VALIDATION", "REFINED", "VALIDATED", "REJECTED"];
/** Statuses from which the creator may (re)submit the gap to experts. */
const REQUESTABLE = ["DRAFT", "CANDIDATE"];

export const VALIDATION_ACTIONS: GapValidationAction[] = ["VALIDATE", "CHALLENGE", "REQUEST_EVIDENCE", "SUGGEST_EVIDENCE", "REFINE_SCOPE", "REJECT"];

export function useValidationActionLabels(): Record<GapValidationAction, string> {
  const { t } = useI18n();
  return {
    VALIDATE: t("Validate"),
    CHALLENGE: t("Challenge"),
    REQUEST_EVIDENCE: t("Request evidence"),
    SUGGEST_EVIDENCE: t("Suggest evidence"),
    REFINE_SCOPE: t("Refine scope"),
    REJECT: t("Reject"),
  };
}

function errorMessage(error: unknown) {
  return (error as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message;
}

function GapEvidenceList({ evidence }: { evidence: NonNullable<ReturnType<typeof useGapEvidenceRecords>["data"]> }) {
  const { t } = useI18n();
  return <ul className="divide-y divide-border text-xs">
    {evidence.map(item => <li key={item.id} className="space-y-1 py-2">
      <p className="font-medium">{t(item.evidenceKind === "SUPPORTING" ? "Supporting evidence" : "Counterevidence")} · {item.paperId?.title}</p>
      {item.excerpt && <blockquote className="break-words text-muted-foreground">{item.excerpt}</blockquote>}
      <p>{item.explanation}</p>
    </li>)}
  </ul>;
}

/** The creator's linked evidence and revision form for a personal (non-project) gap. */
export function PersonalGapRevision({ gap }: { gap: ResearchGapItem }) {
  const { t } = useI18n();
  const currentUserId = useAuthStore((state) => state.user?.id);
  const manager = !gap.projectId && currentUserId === gap.userId;
  const evidence = useGapEvidenceRecords(gap.id, manager);
  if (!manager) return null;
  return <div className="space-y-3">
    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">{t("Linked evidence")}</h3>
    {evidence.data && evidence.data.length > 0 ? <GapEvidenceList evidence={evidence.data} />
      : !evidence.isPending && !evidence.isError && <p className="text-xs text-muted-foreground">{t("No supporting extraction linked yet.")}</p>}
    {evidence.isError && <Button size="sm" variant="ghost" onClick={() => void evidence.refetch()}>{t("Reload evidence")}</Button>}
    {gap.status === "active" && <PersonalGapPacket key={gap.id} gap={gap} evidence={evidence.data} />}
  </div>;
}

/**
 * Optional opinions from external verified experts, collapsed by default. They never block or change the
 * team's own workflow (assessment, feasibility, closure check, research questions).
 */
export function GapExpertValidationPanel({ gap, canRequestReview }: { gap: ResearchGapItem; canRequestReview?: boolean }) {
  const { t } = useI18n();
  const labels = useValidationActionLabels();
  const currentUserId = useAuthStore((state) => state.user?.id);
  const [opened, setOpened] = useState(false);
  const status = gap.validationStatus ?? "CANDIDATE";
  const shared = SHARED_WITH_EXPERTS.includes(status);
  const manager = canRequestReview ?? currentUserId === gap.userId;
  const validations = useGapValidations(gap.id, opened && (shared || manager));
  const evidence = useGapEvidenceRecords(gap.id, opened && (manager || shared));
  const request = useRequestGapValidation();
  const canRequest = manager && gap.status === "active" && REQUESTABLE.includes(status);
  const hasSupport = evidence.data?.some(item => item.evidenceKind === "SUPPORTING" && item.excerpt);

  const requestValidation = async () => {
    try {
      await request.mutateAsync({ gapId: gap.id, expectedVersion: gap.version ?? 1 });
      toast.success(t("Validation requested. Verified experts can now review this gap."));
    } catch (error) {
      toast.error(errorMessage(error) || t("Could not request expert validation."));
    }
  };

  return (
    <details className="gap-expert-opinions border-t border-border pt-4" onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
        {t("External expert opinions (optional)")}
        {shared && <Badge variant="outline" className="text-[10px] uppercase">{status === "REFINED" ? t("Revision requested") : status.replaceAll("_", " ")}</Badge>}
      </summary>
      {opened && <div className="mt-3 space-y-3">
        <p className="text-xs leading-relaxed text-muted-foreground">{t("Optional. External experts can comment on a revision, but their opinions do not block or change the team's assessment, closure check or research questions.")}</p>
        {status === "REFINED" && manager && <p role="status" className="text-xs text-muted-foreground">{t("Address the expert feedback and save a new revision before resubmitting.")}</p>}
        {!gap.projectId && !manager && shared && evidence.data && evidence.data.length > 0 && <GapEvidenceList evidence={evidence.data} />}
        {canRequest && (
          <div className="rounded-xl border border-dashed border-slate-200 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <p>{t("Requesting validation shares this gap and its linked evidence with verified experts who hold research-gap validation rights.")}</p>
            {gap.closureStatus === "CLOSED" ? <p className="mt-2">{t("A closure check found an answer. Revise this candidate before continuing.")}</p>
              : !hasSupport && !evidence.isPending && !evidence.isError && <p className="mt-2">{t("Link a supporting extraction before requesting expert validation.")}</p>}
            {evidence.isError && <Button size="sm" variant="ghost" onClick={() => void evidence.refetch()}>{t("Reload evidence")}</Button>}
            <Button size="sm" variant="ghost" className="mt-2 h-8 gap-1.5 text-xs" disabled={request.isPending || !hasSupport || gap.closureStatus === "CLOSED"} onClick={() => void requestValidation()}>
              {request.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              {t("Request expert validation")}
            </Button>
          </div>
        )}
        {(shared || manager) && (validations.isLoading ? (
          <div className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-900" />
        ) : validations.data?.length ? (
          <ul className="space-y-2">
            {validations.data.map((item) => (
              <li key={item.id} className="rounded-xl border border-slate-200/70 p-3 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="secondary" className="text-[10px]">{labels[item.action] ?? item.action}</Badge>
                  <span className="text-slate-500">{item.reviewerId?.fullName ?? t("Expert")} · v{item.gapVersion ?? 1} · {new Date(item.createdAt).toLocaleDateString()}</span>
                </div>
                <p className="mt-2 leading-relaxed text-slate-700 dark:text-slate-300">{item.comment}</p>
                {item.suggestedChanges ? <p className="mt-1 leading-relaxed text-slate-500">{item.suggestedChanges}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{t("No expert decisions yet.")}</p>
        ))}
      </div>}
    </details>
  );
}

/** Decision form an expert fills in for one queued gap. */
export function GapValidationDecisionForm({ gap, onDone }: { gap: GapValidationQueueItem; onDone?: () => void }) {
  const { t } = useI18n();
  const labels = useValidationActionLabels();
  const addValidation = useAddGapValidation();
  const [packetVersion] = useState(gap.version ?? 1);
  const [action, setAction] = useState<GapValidationAction>("VALIDATE");
  const [comment, setComment] = useState("");
  const [suggestedChanges, setSuggestedChanges] = useState("");
  const canSubmit = comment.trim().length >= 10 && !addValidation.isPending;

  const submit = async () => {
    try {
      await addValidation.mutateAsync({ gapId: gap.id, payload: { action, comment: comment.trim(), suggestedChanges: suggestedChanges.trim() || undefined, expectedVersion: packetVersion } });
      toast.success(t("Validation decision recorded."));
      setComment("");
      setSuggestedChanges("");
      onDone?.();
    } catch (error) {
      toast.error(errorMessage(error) || t("Could not record the validation decision."));
    }
  };

  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs font-semibold">
        <span>{t("Decision")}</span>
        <select value={action} onChange={(event) => setAction(event.target.value as GapValidationAction)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
          {VALIDATION_ACTIONS.map((value) => <option key={value} value={value}>{labels[value]}</option>)}
        </select>
      </label>
      <label className="block space-y-1 text-xs font-semibold">
        <span>{t("Comment (at least 10 characters)")}</span>
        <textarea rows={3} value={comment} onChange={(event) => setComment(event.target.value)} className="w-full rounded-md border bg-background p-2 text-sm" />
      </label>
      <label className="block space-y-1 text-xs font-semibold">
        <span>{t("Suggested changes (optional)")}</span>
        <textarea rows={2} value={suggestedChanges} onChange={(event) => setSuggestedChanges(event.target.value)} className="w-full rounded-md border bg-background p-2 text-sm" />
      </label>
      <Button size="sm" disabled={!canSubmit} onClick={() => void submit()}>
        {addValidation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
        {t("Record decision")}
      </Button>
    </div>
  );
}
