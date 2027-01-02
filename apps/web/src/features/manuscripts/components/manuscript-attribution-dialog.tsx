import { useState, useEffect, useRef, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  ShieldAlert,
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  GraduationCap,
  HelpCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar, getAvatarToneClass } from "@/components/ui/user-avatar";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "../manuscripts.api";
import type {
  ProposedManuscriptAcknowledgement,
  ManuscriptPublicationPolicy,
} from "@trend/shared-types";
import { duplicateContributorNames } from "./attribution-contributors";
import { AttributionWorkRecords } from "./attribution-work-records";
import {
  AttributionAuthorFields,
  AttributionFeedbackResolutionPanel,
  DecisionStatusBadge,
  type AttributionBlockerControls,
  type AttributionPersonMeta,
} from "./attribution-author-fields";
import { useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { CreditStatement } from "./credit-statement";
import { AttributionTiming } from "./attribution-timing";
import { AttributionPdfCheck, ContactWarnings, useSubmissionPdfScan } from "./attribution-pdf-check";
import { latexContactIssues, pdfContactIssues, validPublicationEmail } from "@trend/shared-types";
import { validAuthorOrcid } from "../author-contacts";
import { AttributionTitlePage } from "./attribution-title-page";
import { AttributionReviewDocument } from "./attribution-review-document";
import { attributionReadinessItems } from "./attribution-readiness";
import {
  clearRestoredAttributionDraft,
  evaluateDraftLatexSync,
  extractAcknowledgementExcerptForPerson,
} from "../attribution-latex-insert";
import { Link, useNavigate } from "react-router-dom";
import { SubmitReviewDialog } from "@/features/reviews/components/submit-review-dialog";
import type {
  SaveManuscriptAttributionInput,
} from "@trend/shared-types";

interface Props {
  editorReview?: {
    draft: import("@trend/shared-types").ManuscriptAttributionDraft;
    revision: number;
    onEdit: () => void;
    onSync?: () => void;
    onSent: () => void;
  };
  projectId: string;
  manuscriptId: string;
  snapshotId: string;
  snapshotLabel: string;
  sourceVersion: number;
  canWrite: boolean;
  readOnlySnapshot?: boolean;
  checkId?: string;
  onDismissReview?: () => void;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  inline?: boolean;
  trigger?: React.ReactElement;
  onClose?: () => void;
}

function formatSnapshotLabel(label: string, language: string): string {
  const locale = language === "vi" ? "vi-VN" : "en-US";
  return label.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, iso => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(parsed);
  });
}

function extractAttributionError(err: unknown, fallback = ""): string {
  const errObj = (err as {
    response?: {
      data?: {
        error?: {
          message?: string;
          details?: Array<{ path?: string; message?: string }> | Record<string, unknown>;
        };
      };
    };
  })?.response?.data?.error;
  if (errObj?.message) {
    if (Array.isArray(errObj.details) && errObj.details.length > 0) {
      const detailSummary = errObj.details
        .slice(0, 3)
        .map(d => [d.path, d.message].filter(Boolean).join(": "))
        .filter(Boolean)
        .join("; ");
      if (detailSummary) return `${errObj.message} (${detailSummary})`;
    }
    return errObj.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function ChecklistStep({
  index,
  ok,
  skipped,
  title,
  details,
  action,
}: {
  index: number;
  ok: boolean;
  skipped?: boolean;
  title: string;
  details: string[];
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-2.5 rounded-md border border-border/70 bg-background/80 px-3 py-2">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold leading-none ${
          skipped
            ? "bg-muted text-muted-foreground"
            : ok
              ? "bg-emerald-600 text-white"
              : "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40"
        }`}
      >
        {ok && !skipped ? <Check className="h-3 w-3" /> : index}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <p className={`font-medium leading-snug ${ok && !skipped ? "text-emerald-800 dark:text-emerald-300" : "text-foreground"}`}>
          {title}
        </p>
        {details.length > 0 && (
          <ul className="space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {details.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>
        )}
        {action && <div className="pt-1">{action}</div>}
      </div>
    </li>
  );
}

export function ManuscriptAttributionDialog({
  editorReview,
  projectId,
  manuscriptId,
  snapshotId,
  snapshotLabel,
  sourceVersion,
  canWrite,
  readOnlySnapshot = false,
  checkId,
  onDismissReview,
  defaultOpen = false,
  hideTrigger = false,
  inline = false,
  trigger,
  onClose,
}: Props) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(defaultOpen || inline || Boolean(onDismissReview));
  const [requestOpen, setRequestOpen] = useState(Boolean(onDismissReview));
  const [shareOwnOrcid, setShareOwnOrcid] = useState(false);

  const queryKey = ["manuscript-attribution-check", projectId, manuscriptId, snapshotId, checkId ?? "current"];

  const query = useQuery({
    queryKey,
    queryFn: () => manuscriptsApi.attributionCheck(projectId, manuscriptId, snapshotId, checkId),
    enabled: open || inline,
  });

  const check = query.data;
  const effectiveReadOnly = readOnlySnapshot || Boolean(check?.isHistoricalDeclaration);

  const compilationQuery = useQuery({
    queryKey: ["manuscript-attribution-compilation", projectId, manuscriptId, snapshotId],
    queryFn: () => manuscriptsApi.compilations(projectId, manuscriptId, snapshotId),
    enabled:
      (open || inline) &&
      Boolean(projectId && manuscriptId && snapshotId) &&
      Boolean(check && !check.hasSucceededCompilation) &&
      !effectiveReadOnly &&
      typeof manuscriptsApi.compilations === "function",
    refetchInterval: q => {
      const st = q.state.data?.latest?.status;
      return st === "QUEUED" || st === "COMPILING" ? 2000 : false;
    },
    retry: false,
  });

  useEffect(() => {
    if (check && !check.hasSucceededCompilation && compilationQuery.data?.successful) {
      void queryClient.invalidateQueries({
        queryKey: ["manuscript-attribution-check", projectId, manuscriptId, snapshotId],
      });
    }
  }, [check, compilationQuery.data?.successful, manuscriptId, projectId, queryClient, snapshotId]);

  const latestCompilationStatus = compilationQuery.data?.latest?.status;
  const isCompilingPdf =
    !check?.hasSucceededCompilation &&
    (latestCompilationStatus === "QUEUED" || latestCompilationStatus === "COMPILING");
  const compilationFailed =
    !check?.hasSucceededCompilation &&
    (latestCompilationStatus === "FAILED" || latestCompilationStatus === "TIMED_OUT");

  // Only the editor supplies a working copy. All other entry points show the recorded round.
  const workingCopy = editorReview?.draft;
  const proposedAuthors: SaveManuscriptAttributionInput["proposedAuthors"] = workingCopy?.proposedAuthors ?? check?.proposedAuthors ?? [];
  const omittedContributors = workingCopy?.omittedContributors ?? check?.omittedContributors ?? [];
  const acks = workingCopy?.acknowledgements ?? check?.acknowledgements ?? [];
  const policy = workingCopy?.publicationPolicy ?? check?.publicationPolicy ??
    { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true };
  const actionLock = useRef(false);
  const [lockAction, setLockAction] = useState<"send" | "reopen" | null>(null);
  const [amendmentModalOpen, setAmendmentModalOpen] = useState(false);
  const [amendmentDraftReason, setAmendmentDraftReason] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [decisionIntent, setDecisionIntent] = useState<"CLARIFY" | "DISPUTE" | null>(null);
  useUnsavedWorkspace(inline && Boolean(decisionNote.trim()));
  useEffect(() => {
    setAmendmentModalOpen(false);
    setAmendmentDraftReason("");
    setDecisionIntent(null);
    setLockAction(null);
  }, [snapshotId]);

  const refreshContributionSummary = () => {
    void queryClient.invalidateQueries({ predicate: ({ queryKey: key }) =>
      key[0] === "manuscript-contributions" && key[2] === projectId && key[3] === manuscriptId });
  };
  const refreshLock = () => {
    void queryClient.invalidateQueries({ queryKey: ["mentor-workspace"] });
    void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
    void queryClient.invalidateQueries({ queryKey: ["integrity-snapshots"] });
    void queryClient.invalidateQueries({ queryKey: ["manuscript-attribution-check", projectId, manuscriptId] });
    refreshContributionSummary();
    void queryClient.invalidateQueries({ predicate: ({ queryKey: key }) =>
      (key[0] === "manuscript" || key[0] === "manuscripts") && key[2] === projectId && (!key[3] || key[3] === manuscriptId) });
  };
  const reopenMutation = useMutation({
    mutationFn: (id: string) => manuscriptsApi.reopenAttribution(projectId, manuscriptId, id),
    onSuccess: () => {
      setLockAction(null);

      navigate(`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}?authors=1`);
      refreshLock();
      toast.success(isVi ? "Đã mở lại bản thảo để chỉnh sửa." : "Manuscript reopened for editing.");
    },
    onError: (error: unknown) => {
      toast.error(extractAttributionError(error, isVi ? "Chưa thể mở lại bản thảo." : "Could not reopen the manuscript."));
    },
  });

  const saveMutation = useMutation({
    mutationFn: (input: SaveManuscriptAttributionInput) =>
      manuscriptsApi.saveAttributionCheck(projectId, manuscriptId, snapshotId, input),
    onSuccess: (updated) => {
      clearRestoredAttributionDraft(projectId, manuscriptId);
      editorReview?.onSent();

      setAmendmentModalOpen(false);
      setAmendmentDraftReason("");

      setLockAction(null);
      queryClient.setQueryData(queryKey, updated);
      refreshLock();
      toast.success(isVi ? "Đã khóa bản thảo và lưu khai báo tác giả." : "Manuscript locked and authorship declaration saved.");
    },
    onError: (err: unknown) => {
      const apiMsg = (err as { response?: { data?: { error?: { message?: string } } }; message?: string })?.response?.data?.error?.message;
      toast.error(apiMsg || (err instanceof Error ? err.message : "") || t("Could not save attribution declaration."));
    },
  });

  const viewerAuthorEntry = check?.proposedAuthors.find(a => a.userId === check.viewerId);
  const decisionSection = useRef<HTMLElement>(null);
  useEffect(() => {
    setShareOwnOrcid(Boolean(viewerAuthorEntry?.orcidSharingConsent));
  }, [viewerAuthorEntry?.orcidSharingConsent, snapshotId]);

  const decideMutation = useMutation({
    mutationFn: (data: { decision: "CONFIRM" | "CLARIFY" | "DISPUTE"; note?: string; orcidSharingConsent?: boolean }) =>
      manuscriptsApi.decideAttributionCheck(projectId, manuscriptId, check!.checkId!, { ...data, expectedVersion: check!.version, expectedDecisionId: check!.decisions.filter(d => d.userId === check!.viewerId).at(-1)?.id ?? null }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["mentor-workspace"] });
      void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
      refreshContributionSummary();
      toast.success(t("Decision recorded."));
      setDecisionNote("");
      setDecisionIntent(null);
    },
    onError: (err: unknown) => {
      const apiMsg = (err as { response?: { data?: { error?: { message?: string } } }; message?: string })?.response?.data?.error?.message;
      toast.error(apiMsg || (err instanceof Error ? err.message : "") || t("Could not record decision."));
    },
  });

  const remindMutation = useMutation({
    mutationFn: (targetUserId: string) =>
      manuscriptsApi.remindAttributionParticipant(projectId, manuscriptId, check!.checkId!, {
        targetUserId,
        expectedVersion: check!.version,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
      toast.success(isVi ? "Đã gửi thông báo nhắc xác nhận." : "Confirmation reminder sent.");
    },
    onError: (err: unknown) => {
      const apiMsg = (err as { response?: { data?: { error?: { message?: string } } }; message?: string })?.response?.data?.error?.message;
      toast.error(apiMsg || (isVi ? "Không thể gửi lời nhắc lúc này." : "Could not send reminder."));
    },
  });

  const replyClarificationMutation = useMutation({
    mutationFn: (data: { targetUserId: string; reply: string }) =>
      manuscriptsApi.replyToAttributionClarification(projectId, manuscriptId, check!.checkId!, {
        ...data,
        expectedVersion: check!.version,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
      toast.success(isVi ? "Đã gửi phản hồi giải thích cho đồng tác giả." : "Clarification reply sent.");
    },
    onError: (err: unknown) => {
      const apiMsg = (err as { response?: { data?: { error?: { message?: string } } }; message?: string })?.response?.data?.error?.message;
      toast.error(apiMsg || (isVi ? "Không thể gửi phản hồi." : "Could not send reply."));
    },
  });

  const allKnownCandidates = [
    ...(check?.detectedContributors ?? []),
    ...(check?.eligibleProjectParticipants ?? []),
  ];

  const peopleById: Record<string, AttributionPersonMeta> = {};
  for (const c of allKnownCandidates) {
    peopleById[c.userId] = {
      ...peopleById[c.userId],
      name: c.name,
      avatarUrl: c.avatarUrl ?? peopleById[c.userId]?.avatarUrl,
      email: c.email ?? peopleById[c.userId]?.email,
      affiliation: c.affiliation ?? peopleById[c.userId]?.affiliation,
      membershipStatus: c.membershipStatus,
    };
  }
  for (const a of check?.proposedAuthors ?? []) {
    peopleById[a.userId] = {
      ...peopleById[a.userId],
      name: a.displayName || a.name || peopleById[a.userId]?.name,
      avatarUrl: a.avatarUrl ?? peopleById[a.userId]?.avatarUrl,
      email: a.accountEmail ?? peopleById[a.userId]?.email ?? a.email,
      affiliation: a.affiliation ?? peopleById[a.userId]?.affiliation,
      decision: a.decision ?? peopleById[a.userId]?.decision,
      decisionNote: a.decisionNote ?? peopleById[a.userId]?.decisionNote,
      confirmed: a.confirmed ?? peopleById[a.userId]?.confirmed,
      reminderCount: a.reminderCount ?? peopleById[a.userId]?.reminderCount,
      lastRemindedAt: a.lastRemindedAt ?? peopleById[a.userId]?.lastRemindedAt,
      clarificationReply: a.clarificationReply ?? peopleById[a.userId]?.clarificationReply,
    };
  }
  for (const r of check?.clarificationReplies ?? []) {
    const prev = peopleById[r.targetUserId]?.clarificationReplies ?? [];
    peopleById[r.targetUserId] = {
      ...peopleById[r.targetUserId],
      clarificationReply: r,
      clarificationReplies: [...prev, r],
    };
  }
  for (const a of check?.acknowledgements ?? []) {
    if (!a.userId) continue;
    peopleById[a.userId] = {
      ...peopleById[a.userId],
      name: a.name || peopleById[a.userId]?.name,
      avatarUrl: a.avatarUrl ?? peopleById[a.userId]?.avatarUrl,
      email: a.email ?? peopleById[a.userId]?.email,
    };
  }
  for (const d of check?.decisions ?? []) {
    const isCarried = Boolean(d.carriedForward || d.note.startsWith("[Carried forward from decision "));
    const cleanNote = d.note.replace(/^\[Carried forward from decision [^\]]+\]\s*/, "").trim();
    const prevHistory = peopleById[d.userId]?.feedbackHistory ?? [];
    const nextHistory =
      (d.decision === "CLARIFY" || d.decision === "DISPUTE") && cleanNote
        ? [...prevHistory, { decision: d.decision, note: cleanNote, createdAt: d.createdAt, carriedForward: isCarried }]
        : prevHistory;
    peopleById[d.userId] = {
      ...peopleById[d.userId],
      name: d.userName || peopleById[d.userId]?.name,
      avatarUrl: d.avatarUrl ?? peopleById[d.userId]?.avatarUrl,
      email: d.email ?? peopleById[d.userId]?.email,
      decision: d.decision,
      decisionNote: d.note || peopleById[d.userId]?.decisionNote,
      latestDecisionAt: d.createdAt,
      carriedForward: isCarried,
      confirmed: d.decision === "CONFIRM",
      feedbackHistory: nextHistory,
    };
  }

  const duplicateNames = duplicateContributorNames(peopleById);
  const isDuplicateName = (raw?: string | null) =>
    Boolean(raw && duplicateNames.has(raw.trim().toLocaleLowerCase("vi-VN")));

  const effectiveCanWrite = (canWrite || Boolean(check?.viewerCanManage)) && !effectiveReadOnly;
  const hasSavedDeclaration = Boolean(check?.checkId && check.version > 0);
  const isEditing = Boolean(editorReview && effectiveCanWrite && check?.viewerCanManage && !check.attributionLockSnapshotId);

  // Pre-save checklist: the declaration can only be saved once every detected
  // contributor is classified, author details are complete, and the LaTeX source
  // of this exact snapshot already reflects the authors and acknowledgments.
  const draftAuthorNames = proposedAuthors.map(
    a => a.displayName?.trim() || allKnownCandidates.find(c => c.userId === a.userId)?.name || "",
  );
  const draftAckNames = acks.map(a => a.name.trim()).filter(Boolean);
  const anonymous = (isEditing ? policy : check?.publicationPolicy)?.doubleBlind ?? check?.latexAttribution?.doubleBlind ?? false;
  const latexSync = evaluateDraftLatexSync(check?.latexAttribution, draftAuthorNames, draftAckNames, anonymous);
  const scan = useSubmissionPdfScan({ projectId, manuscriptId, snapshotId, viewerId: check?.viewerId },
    isEditing && !!check?.hasSucceededCompilation);
  const sourceIssues = isEditing && !anonymous
    ? latexContactIssues(proposedAuthors, check?.latexAttribution?.authorEntries ?? []) : [];
  const pdfIssues = isEditing && !anonymous && scan.firstPage ? pdfContactIssues(scan.firstPage, proposedAuthors) : [];
  const distinctSourceIssues = sourceIssues.filter(issue => !pdfIssues.some(p => p.field === issue.field && p.actual === issue.actual));
  const pdfCheck = <AttributionPdfCheck key={snapshotId} projectId={projectId} manuscriptId={manuscriptId}
    declared={proposedAuthors} onSync={editorReview?.onSync}
    snapshotId={snapshotId} viewerId={check?.viewerId} anonymous={anonymous} authors={draftAuthorNames}
    acknowledged={draftAckNames} affiliations={proposedAuthors.map(a => a.affiliation?.trim() ?? "").filter(Boolean)} />;
  const unclassifiedContributors = (check?.detectedContributors ?? []).filter(
    c =>
      !proposedAuthors.some(a => a.userId === c.userId) &&
      !acks.some(a => a.userId === c.userId) &&
      !omittedContributors.some(o => o.userId === c.userId),
  );
  const omittedMissingReason = omittedContributors.filter(o => o.justification.trim().length < 5);
  const nameOfUser = (userId: string) => {
    const base =
      proposedAuthors.find(a => a.userId === userId)?.displayName ||
      peopleById[userId]?.name ||
      allKnownCandidates.find(c => c.userId === userId)?.name ||
      (isVi ? "Người đóng góp" : "Contributor");
    const email = proposedAuthors.find(a => a.userId === userId)?.email || peopleById[userId]?.email;
    return isDuplicateName(base) && email ? `${base} (${email})` : base;
  };
  const authorsMissingRoles = proposedAuthors.filter(a => a.creditRoles.length === 0);
  const authorsMissingInfo = proposedAuthors.filter(
    a => !a.displayName?.trim() || !a.email?.trim() || !a.affiliation?.trim(),
  );
  const authorsInvalidEmail = proposedAuthors.filter(
    a => a.email?.trim() && !validPublicationEmail(a.email),
  );
  const authorsInvalidOrcid = proposedAuthors.filter(
    a => a.orcid?.trim() && !validAuthorOrcid(a.orcid),
  );
  const correspondingCount = proposedAuthors.filter(a => a.corresponding).length;
  const acksMissingName = acks.filter(a => !a.name.trim());
  const latexAckText = check?.latexAttribution?.acknowledgementsText ?? "";
  const acksMissingSummary = acks.filter(a => {
    if (!a.name.trim()) return false;
    if (a.contributionSummary.trim().length >= 3) return false;
    if ((a.creditRoles?.length ?? 0) > 0) return false;
    if (extractAcknowledgementExcerptForPerson(latexAckText, a.name)) return false;
    return true;
  });
  const externalAcksMissingPermission = policy.requireAcknowledgementPermission
    ? acks.filter(a => !a.userId && a.name.trim() && !a.permissionNote?.trim())
    : [];
  const stepCompiledPdfOk = Boolean(check?.hasSucceededCompilation) && !scan.loading && !pdfIssues.length;
  const stepContributorsOk = unclassifiedContributors.length === 0 && omittedMissingReason.length === 0;
  const stepDetailsOk =
    proposedAuthors.length > 0 &&
    authorsMissingRoles.length === 0 &&
    authorsMissingInfo.length === 0 &&
    authorsInvalidEmail.length === 0 &&
    authorsInvalidOrcid.length === 0 &&
    correspondingCount === 1 &&
    acksMissingName.length === 0 &&
    acksMissingSummary.length === 0 &&
    externalAcksMissingPermission.length === 0;
  const stepLatexOk = latexSync.authorsInSync && latexSync.acknowledgementsInSync && !sourceIssues.some(issue => issue.blocking);
  const canSaveDraft = stepCompiledPdfOk && stepContributorsOk && stepDetailsOk && stepLatexOk;

  const submitDeclaration = (amendmentReason?: string) => {
    if (!editorReview || !isEditing || !canSaveDraft || actionLock.current) return;
    actionLock.current = true;
    const cleanAuthors: SaveManuscriptAttributionInput["proposedAuthors"] = proposedAuthors.map((a, idx) => ({
      userId: a.userId,
      order: idx + 1,
      creditRoles: [...new Set(a.creditRoles)],
      rationale: (a.rationale ?? "").trim(),
      ...(a.displayName?.trim() ? { displayName: a.displayName.trim() } : {}),
      ...(a.email?.trim() ? { email: a.email.trim() } : {}),
      ...(a.affiliation?.trim() ? { affiliation: a.affiliation.trim() } : {}),
      ...(a.orcid?.trim() ? { orcid: a.orcid.trim() } : {}),
      ...(a.orcidSource ? { orcidSource: a.orcidSource } : {}),
      ...(typeof a.orcidSharingConsent === "boolean" ? { orcidSharingConsent: a.orcidSharingConsent } : {}),
      ...(typeof a.corresponding === "boolean" ? { corresponding: a.corresponding } : {}),
    }));
    const cleanAcks: ProposedManuscriptAcknowledgement[] = acks.map(a => ({
      userId: a.userId ?? null,
      name: a.name.trim(),
      affiliation: (a.affiliation ?? "").trim(),
      contributionSummary: a.contributionSummary.trim(),
      ...(a.permissionNote?.trim() ? { permissionNote: a.permissionNote.trim() } : {}),
      creditRoles: [...new Set(a.creditRoles ?? [])],
    }));
    const cleanOmitted = omittedContributors.map(o => ({
      userId: o.userId,
      justification: o.justification.trim(),
    }));
    const cleanPolicy: ManuscriptPublicationPolicy = {
      name: policy.name.trim() || "Team publication policy",
      version: policy.version.trim() || "1",
      requireAcknowledgementPermission: policy.requireAcknowledgementPermission,
      ...(policy.guidanceUrl?.trim() ? { guidanceUrl: policy.guidanceUrl.trim() } : {}),
      ...(anonymous || policy.doubleBlind !== undefined ? { doubleBlind: anonymous } : {}),
    };
    saveMutation.mutate({
      expectedVersion: check!.version,
      expectedDraftRevision: editorReview.revision,
      ...(amendmentReason ? { amendmentReason: amendmentReason.trim() } : {}),
      publicationPolicy: cleanPolicy,
      proposedAuthors: cleanAuthors,
      omittedContributors: cleanOmitted,
      acknowledgements: cleanAcks,
      acknowledgementText: check?.acknowledgementText || "",
    }, { onSettled: () => { actionLock.current = false; } });
  };

  const isMaterialAmendment = (() => {
    if (!hasSavedDeclaration || !check) return true;
    const normAuthors = (list: Array<{ userId: string; order: number; displayName?: string; corresponding?: boolean; creditRoles: string[] }>) =>
      list.map(a => ({
        userId: a.userId,
        order: a.order,
        displayName: (a.displayName ?? "").trim(),
        corresponding: a.corresponding === true,
        creditRoles: [...a.creditRoles].sort(),
      }));
    const normAcks = (list: ProposedManuscriptAcknowledgement[]) =>
      list.map(a => ({
        userId: a.userId ?? null,
        name: a.name.trim(),
        contributionSummary: a.contributionSummary.trim(),
        permissionNote: (a.permissionNote ?? "").trim(),
        creditRoles: [...(a.creditRoles ?? [])].sort(),
      }));
    const normOmitted = (list: Array<{ userId: string; justification: string }>) =>
      list.map(o => ({ userId: o.userId, justification: o.justification.trim() }));
    const savedSig = JSON.stringify({
      authors: normAuthors(check.proposedAuthors),
      acks: normAcks(check.acknowledgements),
      omitted: normOmitted(check.omittedContributors),
      policy: check.publicationPolicy ?? null,
    });
    const draftSig = JSON.stringify({
      authors: normAuthors(proposedAuthors),
      acks: normAcks(acks),
      omitted: normOmitted(omittedContributors),
      policy,
    });
    return savedSig !== draftSig;
  })();

  const handleSaveDeclaration = () => {
    if (actionLock.current) return;
    if (hasSavedDeclaration) {
      if (!isMaterialAmendment) {
        submitDeclaration(
          isVi
            ? "Cập nhật thông tin phụ của tác giả (Email / Đơn vị / ORCID / mô tả)"
            : "Minor author metadata update (email / affiliation / ORCID / note)",
        );
        return;
      }
      setAmendmentModalOpen(true);
      return;
    }
    setLockAction("send");
  };

  const ready = Boolean(check?.canRequestIndependentReview && check.readyForInternalSubmission && check.checkId && !check.sealed && canWrite);
  if (requestOpen && ready && check?.checkId && !editorReview) {
    return <SubmitReviewDialog
      manuscript={{
        projectId: check.projectId, manuscriptId, snapshotId, checkId: check.checkId,
        authorIds: check.proposedAuthors.map(author => author.userId),
      }}
      artifactTitle={check.snapshotLabel + " · v" + check.sourceVersion}
      artifactType={check.documentType}
      onDismiss={() => { setRequestOpen(false); onDismissReview?.(); }}
      onSubmitted={submissionId => {
        setRequestOpen(false);
        setOpen(false);
        onDismissReview?.();
        void queryClient.invalidateQueries({ queryKey });
        void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
        void queryClient.invalidateQueries({ queryKey: ["integrity-snapshots"] });
        void queryClient.invalidateQueries({ queryKey: ["manuscript"] });
        navigate("/submissions/" + encodeURIComponent(submissionId));
      }}
    />;
  }

  const formattedSnapshotLabel = formatSnapshotLabel(snapshotLabel || check?.snapshotLabel || "", language);

  const latestDecisionMap = new Map((check?.decisions ?? []).map(d => [d.userId, d]));
  const viewerOmission = !editorReview && hasSavedDeclaration && check?.viewerId
    ? omittedContributors.find(person => person.userId === check.viewerId)
    : undefined;
  const omissionDecision = viewerOmission && latestDecisionMap.get(viewerOmission.userId);
  const omissionAccepted = omissionDecision?.decision === "CONFIRM";
  const openFeedbackDecisions = [...latestDecisionMap.values()].filter(
    d => (d.decision === "CLARIFY" || d.decision === "DISPUTE"),
  );
  const hasFreshAuthorFeedback = openFeedbackDecisions.some(
    d => !d.carriedForward && !d.note.startsWith("[Carried forward from decision "),
  );
  const hasCarriedFeedbackOnly = openFeedbackDecisions.length > 0 && !hasFreshAuthorFeedback;
  const hasOpenAuthorFeedback = Boolean(
    check && (check.status === "DISPUTED" || openFeedbackDecisions.length > 0),
  );

  const nonCardBlockers = (() => {
    if (!check || check.blockingReasons.length === 0 || isEditing) return [] as string[];
    const hasStructuralIssue =
      check.authorReconciliation?.status === "MISMATCH" ||
      (check.unreviewedContributorIds?.length ?? 0) > 0 ||
      (check.unresolvedDisputes ?? []).some(
        d => !["ATTRIBUTION_DECISION", "ATTRIBUTION_CLARIFICATION"].includes(d.source),
      ) ||
      check.blockingReasons.some(
        r =>
          r.includes("Select exactly one corresponding author") ||
          r.includes("display name, email and affiliation") ||
          r.includes("Save an ordered author list"),
      );
    return hasStructuralIssue ? attributionReadinessItems(check, t) : [];
  })();

  const editorPath = "/projects/" + encodeURIComponent(projectId) + "/manuscripts/" + encodeURIComponent(manuscriptId) + "?authors=1";
  const workRecords = check && !effectiveReadOnly ? <AttributionWorkRecords key={snapshotId} projectId={projectId} check={check} /> : null;
  const body = query.isLoading ? (
    <div className="space-y-4 py-6">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  ) : !check ? (
    <div className="p-4 text-center text-muted-foreground">
      {t("Could not load attribution check details.")}
    </div>
  ) : editorReview && (!check.viewerCanManage || check.attributionLockSnapshotId || effectiveReadOnly) ? (
    <div role="alert" className="space-y-3 text-sm">
      <p>{isVi ? "Bản thảo hoặc quyền chỉnh sửa đã thay đổi. Hãy kiểm tra lại phiên bản mới nhất trước khi gửi." : "The manuscript or your editing access changed. Review the latest version before sending."}</p>
      <Button onClick={onClose}>{isVi ? "Quay lại bản thảo" : "Back to manuscript"}</Button>
    </div>
  ) : !editorReview && !hasSavedDeclaration && !check.viewerCanDecide ? (
    <div className="space-y-3 text-sm">
      <p className="font-medium">{isVi ? "Phiên bản này chưa được gửi xác nhận." : "This version has not been sent for confirmation."}</p>
      {!effectiveReadOnly && check.viewerCanManage && !check.attributionLockSnapshotId ? <>
        <p className="text-muted-foreground">{isVi ? "Khai báo tác giả, kiểm tra PDF và gửi từ trình soạn thảo. Phản hồi của nhóm sẽ hiện ở đây." : "Declare authors, review the PDF and send from the editor. Team responses will appear here."}</p>
        <Button size="sm" asChild><Link to={editorPath}>{isVi ? "Mở bản khai trong trình soạn thảo" : "Open authorship draft in editor"}</Link></Button>
        {workRecords}
      </> : <p className="text-muted-foreground">{isVi ? "Khi trưởng nhóm gửi bản khai, bạn có thể xem và phản hồi tại đây." : "Once the owner sends the declaration, you can review and respond here."}</p>}
    </div>
  ) : (
    <div className="space-y-5">
      {viewerOmission && (
        <aside aria-label={isVi ? "Tư cách tác giả của bạn" : "Your authorship status"}
          className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-3 text-sm text-foreground">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <p className="font-semibold">
              {isVi ? "Bạn không có tên trong danh sách tác giả của phiên bản này." : "You are not listed as an author on this version."}
            </p>
            {viewerOmission.justification.trim() && (
              <p className="leading-relaxed">
                <span className="font-medium">{isVi ? "Lý do nhóm đưa ra" : "The team’s reason"}</span>
                {" · "}{viewerOmission.justification.trim()}
              </p>
            )}
            {omissionAccepted ? (
              <p className="text-xs">{isVi ? "Bạn đã đồng ý không ghi tên mình là tác giả." : "You agreed not to be listed as an author."}</p>
            ) : !effectiveReadOnly && !check.sealed && check.viewerCanDecide && !check.viewerCanManage && (
              <button type="button" className="py-1 text-sm font-medium text-primary underline underline-offset-4"
                onClick={() => {
                  decisionSection.current?.focus({ preventScroll: true });
                  decisionSection.current?.scrollIntoView({ block: "start" });
                }}>
                {omissionDecision && !omissionDecision.carriedForward
                  ? (isVi ? "Xem phản hồi của bạn" : "View your response")
                  : (isVi ? "Xem và phản hồi" : "Review and respond")}
              </button>
            )}
          </div>
        </aside>
      )}
      {check.attributionLockSnapshotId === snapshotId && !effectiveReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div className="min-w-0 flex-1 basis-56" role="status">
            <p className="text-sm font-medium text-foreground">
              {isVi ? `Đã khóa bản thảo v${check.sourceVersion}` : `Manuscript v${check.sourceVersion} locked`}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {check.sealed
                ? (isVi ? "Bản đã nộp được giữ nguyên." : "The submitted version is preserved.")
                : check.readyForInternalSubmission
                  ? (isVi ? "Đã hoàn tất xác nhận tác giả cho phiên bản này." : "Authorship confirmed for this version.")
                  : (isVi ? "Bạn vẫn có thể xem bản thảo và phản hồi khai báo tác giả." : "You can still review the manuscript and respond to the declaration.")}
            </p>
          </div>
          {check.viewerCanReopen && (
            <Button type="button" size="sm" variant="outline" disabled={saveMutation.isPending || reopenMutation.isPending}
              onClick={() => setLockAction("reopen")}>
              {isVi ? "Mở lại chỉnh sửa" : "Reopen for editing"}
            </Button>
          )}
        </div>
      )}
      <Dialog open={lockAction !== null} onOpenChange={value => { if (!value && !saveMutation.isPending && !reopenMutation.isPending) setLockAction(null); }}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto" data-no-i18n>
          <DialogHeader>
            <DialogTitle>{lockAction === "reopen"
              ? (isVi ? "Mở lại bản thảo?" : "Reopen the manuscript?")
              : (isVi ? "Khóa bản thảo và gửi xác nhận?" : "Lock the manuscript and request confirmation?")}</DialogTitle>
            <DialogDescription className="leading-6">
              {lockAction === "reopen"
                ? check.sealed
                  ? (isVi ? "Bản đã nộp và các xác nhận cũ được giữ nguyên. Bạn cần gửi phiên bản mới để xác nhận trước khi nộp lại." : "The submitted version and its approvals will be preserved. A new version requires fresh confirmation.")
                  : (isVi ? "Vòng xác nhận này sẽ kết thúc. Khai báo, lịch sử và các phản đối chưa giải quyết được giữ lại. Bạn cần gửi xác nhận lại trước khi xuất bản chính thức." : "This round will end. The declaration, history and unresolved objections will be retained. Request fresh confirmation before official export.")
                : (isVi ? `Không ai có thể sửa nội dung bản v${check.sourceVersion ?? sourceVersion} sau khi gửi. Mọi người vẫn có thể xem và phản hồi. Nếu mở lại để sửa, bạn cần gửi xác nhận lại.` : `Editing will be locked for everyone on v${check.sourceVersion ?? sourceVersion}. Participants can still review and respond. Reopening requires a new round of confirmations.`)}
            </DialogDescription>
          </DialogHeader>
          {lockAction === "send" && pdfCheck}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saveMutation.isPending || reopenMutation.isPending} onClick={() => setLockAction(null)}>
              {isVi ? "Hủy" : "Cancel"}
            </Button>
            <Button type="button" disabled={saveMutation.isPending || reopenMutation.isPending || (lockAction === "send" && !canSaveDraft)}
              onClick={() => {
                if (lockAction === "send" && canSaveDraft && isEditing) submitDeclaration();
                if (lockAction === "reopen" && check.viewerCanReopen && check.checkId) reopenMutation.mutate(check.checkId);
              }}>
              {lockAction === "reopen" ? (isVi ? "Mở lại" : "Reopen") : (isVi ? "Khóa và gửi" : "Lock and send")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {check.officialSubmissionId && (
        <Button asChild variant="outline" size="sm">
          <Link to={"/submissions/" + encodeURIComponent(check.officialSubmissionId)}>
            {isVi ? "Mở bản đã gửi phản biện" : "Open submitted version"}
          </Link>
        </Button>
      )}

      {!check.hasSucceededCompilation && !effectiveReadOnly && (
        <div
          role="alert"
          className={cn(
            "flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs leading-relaxed",
            isCompilingPdf
              ? "border-primary/30 bg-primary/[0.05] text-foreground"
              : "border-destructive/35 bg-destructive/[0.05] text-foreground",
          )}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            {isCompilingPdf ? (
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            )}
            <div className="space-y-1">
              <p className={cn("font-semibold", !isCompilingPdf && "text-destructive")}>
                {isCompilingPdf
                  ? (isVi
                      ? `Đang biên dịch PDF cho phiên bản v${sourceVersion || check.sourceVersion}…`
                      : `Compiling PDF for version v${sourceVersion || check.sourceVersion}…`)
                  : compilationFailed
                    ? (isVi
                        ? `Bản LaTeX v${sourceVersion || check.sourceVersion} bị lỗi biên dịch — chưa thể gửi xác nhận tác giả`
                        : `LaTeX compilation failed for v${sourceVersion || check.sourceVersion} — cannot send for confirmation`)
                    : (isVi
                        ? `Phiên bản v${sourceVersion || check.sourceVersion} chưa biên dịch ra tệp PDF — chưa thể gửi xác nhận tác giả`
                        : `Version v${sourceVersion || check.sourceVersion} has no compiled PDF yet — cannot send for confirmation`)}
              </p>
              <p className="text-muted-foreground">
                {isCompilingPdf
                  ? (isVi
                      ? "Vui lòng đợi biên dịch hoàn tất để đồng tác giả có thể xem đúng tệp PDF khi xác nhận."
                      : "Wait for compilation to finish so co-authors can inspect the compiled PDF when confirming.")
                  : (isVi
                      ? "Hãy biên dịch thành công phiên bản này để đồng tác giả xem đúng tệp PDF khi xác nhận."
                      : "Co-authors need to see the compiled PDF of this exact version before confirming. Open the editor to fix any LaTeX errors and compile a PDF first.")}
              </p>
            </div>
          </div>
          {canWrite && !isCompilingPdf && (editorReview ? (
            <Button size="sm" variant="outline" onClick={onClose}>{isVi ? "Quay lại bản thảo" : "Back to manuscript"}</Button>
          ) : (
            <Button asChild size="sm" variant="outline" className="h-8 shrink-0 bg-background text-xs">
              <Link to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}`}>
                {isVi ? "Mở trình soạn thảo để sửa & biên dịch PDF" : "Open editor to fix & compile PDF"}
              </Link>
            </Button>
          ))}
        </div>
      )}

            {editorReview ? (
              <section className="space-y-3 border-b border-border pb-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{anonymous ? (isVi ? "Phản biện ẩn danh" : "Anonymous review") : (isVi ? "Có tên tác giả" : "Identified submission")}</strong>
                  <Button type="button" variant="outline" size="sm" disabled={saveMutation.isPending} onClick={editorReview.onEdit}>
                    {isVi ? "Chỉnh sửa bản khai" : "Edit declaration"}
                  </Button>
                </div>
                {check.hasSucceededCompilation && pdfCheck}
                <ContactWarnings issues={distinctSourceIssues} source="LaTeX" onSync={pdfIssues.length ? undefined : editorReview.onSync} />
                <AttributionTitlePage key={"title-" + snapshotId} vi={isVi} anonymous={anonymous}
                  authors={proposedAuthors} initialTitle={check.manuscriptTitle} />
              </section>
            ) : (
            <div className="space-y-2.5 border-b border-border/80 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        check.status === "VERIFIED"
                          ? "bg-emerald-500"
                          : check.status === "DISPUTED"
                            ? "bg-destructive"
                            : check.status === "PENDING_CONFIRMATION" || hasOpenAuthorFeedback
                              ? "bg-amber-500"
                              : "bg-primary",
                      )}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-semibold text-foreground">
                      {check.status === "PENDING_CONFIRMATION" && check.unreviewedContributorIds?.length
                        ? t("Contributors need review")
                        : t({ UNINITIALIZED: "Attribution not declared", PENDING_CONFIRMATION: "Awaiting individual approvals", DISPUTED: "Attribution disputed", VERIFIED: "Individual approvals complete", SUPERSEDED: "Replaced by a newer declaration" }[check.status])}
                    </span>
                    {(() => {
                      const requiredIds = new Set<string>(check.proposedAuthors.map(a => a.userId));
                      const ackRequiresPermission = check.publicationPolicy?.requireAcknowledgementPermission !== false;
                      if (ackRequiresPermission) {
                        for (const ack of check.acknowledgements) {
                          if (ack.userId) requiredIds.add(ack.userId);
                        }
                      }
                      for (const uid of check.pendingAcknowledgementIds ?? []) requiredIds.add(uid);
                      for (const uid of check.requiredReleaseIds ?? []) requiredIds.add(uid);
                      for (const uid of check.pendingOmissionIds ?? []) requiredIds.add(uid);
                      for (const o of check.omittedContributors ?? []) {
                        if (latestDecisionMap.has(o.userId)) requiredIds.add(o.userId);
                      }
                      if (requiredIds.size === 0) return null;
                      let completedCount = 0;
                      for (const uid of requiredIds) {
                        const author = check.proposedAuthors.find(a => a.userId === uid);
                        const dec = latestDecisionMap.get(uid);
                        if (author?.confirmed || dec?.decision === "CONFIRM") {
                          completedCount++;
                        }
                      }
                      return (
                        <span className="text-xs font-medium tabular-nums text-muted-foreground">
                          · {completedCount}/{requiredIds.size}{" "}
                          {t("listed participants confirmed")}
                        </span>
                      );
                    })()}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {hasSavedDeclaration
                        ? check.status === "VERIFIED"
                          ? (isVi
                              ? `Khai báo #${check.version} đã hoàn tất và mở khóa PDF sạch kèm mã SHA-256.`
                              : `Declaration #${check.version} is verified and clean PDF export is unlocked.`)
                          : hasFreshAuthorFeedback
                            ? check.viewerCanManage || check.viewerIsActiveMentor
                              ? (isVi
                                  ? `Khai báo #${check.version} có phản hồi mới — xem ghi chú bên dưới để chỉnh sửa hoặc giải thích.`
                                  : `Declaration #${check.version} has new feedback — review the notes below to amend or reply.`)
                              : (isVi
                                  ? `Khai báo #${check.version} đang có ý kiến cần xử lý — trưởng nhóm đang xem xét cùng người liên quan.`
                                  : `Declaration #${check.version} has an open concern currently under review by the project owner.`)
                            : hasCarriedFeedbackOnly
                              ? (isVi
                                  ? `Đã gửi bản khai báo #${check.version} — đang chờ đồng tác giả xem lại ý kiến trước đó và xác nhận.`
                                  : `Declaration #${check.version} has been shared — waiting for the co-author to review and confirm.`)
                              : (isVi
                                  ? `Đang chờ hoàn tất xác nhận để mở khóa bản PDF sạch — nhóm vẫn có thể tải bản nháp.`
                                  : `Waiting for confirmations to unlock clean PDF — the team can still download drafts.`)
                        : null}
                  </p>
                  {!check.readyForInternalSubmission && check.checkId && (
                    <AttributionTiming check={check} />
                  )}
                  {check.version > 1 && check.amendmentReason && (
                    <p className="rounded-md border border-border/70 bg-background/80 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-foreground">
                      <span className="font-semibold text-muted-foreground">
                        {isVi ? `Lý do cập nhật bản #${check.version}: ` : `Update note for #${check.version}: `}
                      </span>
                      {check.amendmentReason}
                    </p>
                  )}
                </div>

              </div>

              {anonymous && (
                <p className="text-xs text-muted-foreground">{isVi ? "Phản biện ẩn danh · Danh sách tác giả dùng để xác nhận nội bộ." : "Anonymous review · Authors are listed for internal confirmation."}</p>
              )}

              {/* Scoped reviewers without editor access who are credited as authors/acknowledged (or active team members) can open the exact snapshot PDF here */}
              {(!effectiveCanWrite || (check.viewerCanManage && !isEditing)) &&
                (() => {
                  const viewerIsCredited = check.viewerCanManage ||
                    !check.viewerId ||
                    check.proposedAuthors.some(a => a.userId === check.viewerId) ||
                    check.acknowledgements.some(a => a.userId === check.viewerId);
                  if (!viewerIsCredited) return null;
                  return (
                    <div className="border-t border-border/70 pt-2.5">
                      <AttributionReviewDocument key={snapshotId} projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} available={check.hasSucceededCompilation} />
                    </div>
                  );
                })()}
            </div>)}

            {(() => {
              const topDecision = check.decisions.filter(d => d.userId === check.viewerId).at(-1);
              const isCarriedForward = Boolean(
                topDecision &&
                  (topDecision.carriedForward || topDecision.note?.startsWith("[Carried forward from decision ")),
              );
              if (effectiveReadOnly || !check.viewerCanDecide || isEditing || !isCarriedForward) return null;
              return (
                <div className="rounded-lg border border-primary/30 bg-primary/[0.06] px-3.5 py-2.5 text-xs font-medium text-foreground">
                  {isVi
                    ? `Bản sửa đổi #${check.version} đã được cập nhật. Hãy kiểm tra xem phản hồi trước đó của bạn đã được xử lý chưa.`
                    : `Declaration #${check.version} has been amended. Review whether your earlier feedback was addressed.`}
                </div>
              );
            })()}

            {/* Status / requirements notice (calm waiting tone for normal pending items; destructive only for real errors/disputes) */}
            {nonCardBlockers.length > 0 && (() => {
              const hasRealIssue =
                check.status === "DISPUTED" ||
                check.authorReconciliation?.status === "MISMATCH" ||
                (check.unresolvedDisputes ?? []).some(
                  d => !["ATTRIBUTION_DECISION", "ATTRIBUTION_CLARIFICATION"].includes(d.source),
                );
              return (
              <div
                className={cn(
                  "rounded-lg border p-3.5 space-y-2",
                  hasRealIssue
                    ? "border-destructive/30 bg-destructive/[0.04]"
                    : "border-amber-500/25 bg-amber-500/[0.06]",
                )}
              >
                <div
                  className={cn(
                    "flex items-center gap-2 font-medium text-xs",
                    hasRealIssue
                      ? "text-destructive"
                      : "text-amber-900 dark:text-amber-200",
                  )}
                >
                  {hasRealIssue ? (
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  )}
                  <span>
                    {hasRealIssue
                      ? t("Requirements before internal submission:")
                      : (isVi ? "Đang chờ hoàn tất để mở khóa bản PDF sạch:" : "Waiting to unlock clean PDF:")}
                  </span>
                </div>
                <ul
                  className={cn(
                    "list-disc list-inside text-xs space-y-1 leading-relaxed",
                    hasRealIssue ? "text-foreground" : "text-foreground/85",
                  )}
                >
                  {nonCardBlockers.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
              );
            })()}

            {(() => {
              const blockerControls: AttributionBlockerControls | undefined =
                !editorReview && !effectiveReadOnly && hasSavedDeclaration && !check.sealed && Boolean(check.checkId)
                  ? {
                      canManage: Boolean(effectiveCanWrite && check.viewerCanManage),
                      viewerIsActiveMentor: Boolean(check.viewerIsActiveMentor && !openFeedbackDecisions.some(d => d.userId === check.viewerId)),
                      viewerId: check.viewerId,
                      busy: remindMutation.isPending || replyClarificationMutation.isPending,
                      declarationSentAt: check.createdAt,
                      onRemind: (targetUserId) => remindMutation.mutate(targetUserId),
                      onReplyClarification: async (targetUserId, reply) => {
                        await replyClarificationMutation.mutateAsync({ targetUserId, reply });
                      },
                    }
                  : undefined;

              const authorIdSet = new Set(proposedAuthors.map(a => a.userId));
              const omittedIdSet = new Set(omittedContributors.map(o => o.userId));
              const otherFeedbackUserIds = [
                ...new Set(
                  [...latestDecisionMap.values()]
                    .filter(
                      d =>
                        (d.decision === "CLARIFY" || d.decision === "DISPUTE") &&
                        !authorIdSet.has(d.userId) && !acks.some(a => a.userId === d.userId) &&
                        !omittedIdSet.has(d.userId),
                    )
                    .map(d => d.userId),
                ),
              ];

              return (
              <>
                <AttributionAuthorFields
                  authors={proposedAuthors}
                  onAuthors={() => {}}
                  acknowledgements={acks}
                  onAcknowledgements={() => {}}
                  policy={policy}
                  onPolicy={() => {}}
                  disabled
                  peopleById={peopleById}
                  viewerId={check.viewerId}
                  hasSavedDeclaration={hasSavedDeclaration}
                  reviewingDraft={isEditing}
                  blockerControls={blockerControls}
                  latexAcknowledgementsText={latexAckText}
                />
                {omittedContributors.length > 0 && (
                  <section className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {isVi ? `Không ghi tên tác giả (${omittedContributors.length})` : `Justified non-authors (${omittedContributors.length})`}
                    </h4>
                    <div className="divide-y divide-border/70 border-t border-border/70">
                      {omittedContributors.map(o => {
                        const meta = peopleById[o.userId];
                        const isViewer = Boolean(check.viewerId && o.userId === check.viewerId);
                        const hasFeedback = Boolean(
                          meta?.decision === "CLARIFY" || meta?.decision === "DISPUTE",
                        );
                        const isAwaitingOmissionReview = Boolean(
                          check.pendingOmissionIds?.includes(o.userId) ||
                          check.requiredReleaseIds?.includes(o.userId),
                        );
                        const showOmittedStatus = Boolean(
                          hasSavedDeclaration &&
                          (hasFeedback || meta?.confirmed || meta?.decision === "CONFIRM" || isAwaitingOmissionReview),
                        );
                        return (
                          <div key={o.userId} className={cn("space-y-2 py-3 text-xs", isViewer && "rounded-md border-l-2 border-l-warning bg-warning/10 px-3")}>
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 items-start gap-3">
                                <UserAvatar
                                  src={meta?.avatarUrl}
                                  name={meta?.name ?? o.userId}
                                  className={cn("mt-0.5 h-7 w-7 text-[10px]", !meta?.avatarUrl && getAvatarToneClass(o.userId))}
                                />
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                                    {meta?.name ?? o.userId}
                                    {isViewer && <Badge variant="secondary" className="ml-1.5 bg-warning/20 text-foreground">{isVi ? "Bạn" : "You"}</Badge>}
                                    {meta?.email ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">{meta.email}</span> : null}
                                  </p>
                                  {o.justification.trim() ? (
                                    <p className="text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{o.justification}</p>
                                  ) : null}
                                </div>
                              </div>
                              {showOmittedStatus && (
                                <DecisionStatusBadge
                                  decision={meta?.decision}
                                  confirmed={meta?.confirmed}
                                  carriedForward={meta?.carriedForward}
                                  isVi={isVi}
                                />
                              )}
                            </div>
                            <div className="sm:pl-10">
                              <AttributionFeedbackResolutionPanel
                                userId={o.userId}
                                meta={meta}
                                isViewer={isViewer}
                                blockerControls={blockerControls}
                                allowPendingReminder={check.requiredReleaseIds?.includes(o.userId) ?? false}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
                {otherFeedbackUserIds.length > 0 && (
                  <section className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {isVi ? `Phản hồi từ thành viên khác (${otherFeedbackUserIds.length})` : `Feedback from other participants (${otherFeedbackUserIds.length})`}
                    </h4>
                    <div className="divide-y divide-border/70 border-t border-border/70">
                      {otherFeedbackUserIds.map(uid => {
                        const meta = peopleById[uid];
                        return (
                          <div key={uid} className="space-y-2 py-3 text-xs">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-3">
                                <UserAvatar
                                  src={meta?.avatarUrl}
                                  name={meta?.name ?? uid}
                                  className={cn("h-7 w-7 text-[10px]", !meta?.avatarUrl && getAvatarToneClass(uid))}
                                />
                                <p className="text-sm font-semibold text-foreground">
                                  {meta?.name ?? uid}
                                  {meta?.email ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">{meta.email}</span> : null}
                                </p>
                              </div>
                              <DecisionStatusBadge
                                decision={meta?.decision}
                                confirmed={meta?.confirmed}
                                carriedForward={meta?.carriedForward}
                                isVi={isVi}
                              />
                            </div>
                            <div className="sm:pl-10">
                              <AttributionFeedbackResolutionPanel
                                userId={uid}
                                meta={meta}
                                isViewer={Boolean(check.viewerId && uid === check.viewerId)}
                                blockerControls={blockerControls}
                                allowPendingReminder={false}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </>
              );
            })()}

            {check.detectedContributors.length > 0 && (
              <details className="border-t border-border/70 pt-4 text-xs">
                <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground">
                  {isVi
                    ? `Nguồn minh chứng đóng góp hệ thống phát hiện (${check.detectedContributors.length})`
                    : `Detected contribution evidence (${check.detectedContributors.length})`}
                </summary>
                <div className="mt-2.5 divide-y divide-border/60">
                  {check.detectedContributors.map((c) => {
                    const meta = peopleById[c.userId];
                    return (
                      <div key={c.userId} className="flex items-start gap-3 py-2.5">
                        <UserAvatar
                          src={c.avatarUrl ?? meta?.avatarUrl}
                          name={c.name}
                          className={cn("mt-0.5 h-7 w-7 text-[10px]", !(c.avatarUrl ?? meta?.avatarUrl) && getAvatarToneClass(c.userId))}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="font-medium text-foreground">{c.name}</span>
                            {c.email && <span className="text-[11px] text-muted-foreground">{c.email}</span>}
                            <span className="text-[11px] text-muted-foreground">
                              · {c.membershipStatus === "FORMER"
                                ? t("Đã kết thúc tham gia dự án")
                                : c.membershipStatus === "ADVISOR"
                                  ? t("Cố vấn nghiên cứu")
                                  : c.membershipStatus === "OWNER"
                                    ? t("Trưởng nhóm")
                                    : t("Thành viên")}
                            </span>
                          </div>
                          <p className="text-[11.5px] text-muted-foreground">
                            {c.sources.map(source => t(source)).join(" · ") || t("Recorded activity")}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}

            {!effectiveReadOnly && !check.viewerIsProjectOwner && !check.viewerCanManage && !check.sealed && (() => {
              const viewerCandidate = allKnownCandidates.find(c => c.userId === check.viewerId);
              const viewerDecisionKind = check.decisions.find(d => d.userId === check.viewerId)?.participantKind;
              const isAdvisorViewer = viewerCandidate?.membershipStatus === "ADVISOR" || viewerDecisionKind === "ADVISOR";
              const isFormerViewer = viewerCandidate?.membershipStatus === "FORMER";
              // Active & former team members already see their role tag & instructions inside the decision section below.
              if (!isAdvisorViewer && check.viewerCanDecide) return null;
              return (
                <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                  {isAdvisorViewer && <GraduationCap className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="text-[10px] font-medium">
                        {isAdvisorViewer
                          ? (isVi ? "Cố vấn nghiên cứu" : "Research advisor")
                          : isFormerViewer
                            ? (isVi ? "Cựu thành viên" : "Former contributor")
                            : (isVi ? "Thành viên nhóm" : "Team member")}
                      </Badge>
                    </div>
                    <p>
                      {isAdvisorViewer
                        ? (isVi
                            ? "Bạn đang xem khai báo tác giả của đúng bản chụp này với vai trò Cố vấn nghiên cứu (chỉ xem, không cần quyền thành viên dự án). Vai trò cố vấn không tự động suy ra quyền tác giả — hãy kiểm tra xem ghi nhận tác giả hoặc lời cảm ơn có đúng thỏa thuận với nhóm không rồi xác nhận hoặc phản hồi bên dưới."
                            : "You are reviewing this exact snapshot's attribution as a Research Advisor (read-only, without general project membership). Mentorship does not automatically confer authorship — check whether your author or acknowledgment listing matches your agreement and confirm or respond below.")
                        : isFormerViewer
                          ? (isVi
                              ? "Bạn đang xem phạm vi khai báo tác giả được chia sẻ cho đúng phiên bản bản thảo này (không cần quyền thành viên hiện tại). Hãy kiểm tra phần ghi nhận đóng góp của bạn và xác nhận hoặc phản hồi bên dưới."
                              : "You are viewing the attribution scope shared for this exact manuscript version (without active project membership). Review your contribution listing and confirm or respond below.")
                          : (isVi
                              ? "Chỉ trưởng nhóm (chủ dự án) mới có quyền lập hoặc chỉnh sửa danh sách tác giả."
                              : "Only the project owner can create or edit the author declaration.")}
                    </p>
                  </div>
                </div>
              );
            })()}
            {workRecords}
            {isEditing && (
              <section
                aria-label={isVi ? "Trước khi gửi" : "Before sending"}
                className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{isVi ? "Trước khi gửi" : "Before sending"}</h4>
                  <span className="text-xs text-muted-foreground">
                    {isVi
                      ? `${[stepCompiledPdfOk, stepContributorsOk, stepDetailsOk, stepLatexOk].filter(Boolean).length}/4 mục đã xong`
                      : `${[stepCompiledPdfOk, stepContributorsOk, stepDetailsOk, stepLatexOk].filter(Boolean).length}/4 done`}
                  </span>
                </div>
                <ol className="space-y-2.5 text-xs">
                  <ChecklistStep
                    ok={stepCompiledPdfOk}
                    index={1}
                    title={isVi
                      ? `Phiên bản v${sourceVersion || check.sourceVersion} đã biên dịch PDF thành công`
                      : `Version v${sourceVersion || check.sourceVersion} has a compiled PDF`}
                    details={scan.loading ? [isVi ? "Đang đối chiếu PDF với bản khai…" : "Checking the PDF against the declaration…"]
                      : pdfIssues.length ? [isVi ? "Thông tin liên hệ trên PDF khác bản khai." : "PDF contact details differ from the declaration."]
                      : !stepCompiledPdfOk
                      ? [
                          isCompilingPdf
                            ? (isVi ? "Hệ thống đang biên dịch PDF — vui lòng đợi vài giây." : "PDF compilation is currently in progress.")
                            : compilationFailed
                              ? (isVi
                                  ? "Biên dịch LaTeX bị lỗi nên không có tệp PDF cho đồng tác giả kiểm tra. Hãy sửa lỗi LaTeX và biên dịch lại trước."
                                  : "LaTeX compilation failed, so there is no PDF for co-authors to inspect. Fix the LaTeX errors and recompile first.")
                              : (isVi
                                  ? "Chưa có tệp PDF cho phiên bản này. Hãy mở trình soạn thảo và bấm Biên dịch PDF trước khi gửi xác nhận."
                                  : "No compiled PDF exists for this version yet. Open the editor and compile a PDF before sending."),
                        ]
                      : []}
                  />
                  <ChecklistStep
                    ok={stepContributorsOk}
                    index={2}
                    title={isVi ? "Rà soát từng người đóng góp trong phạm vi" : "Review every detected contributor"}
                    details={[
                      ...(unclassifiedContributors.length
                        ? [isVi
                            ? `Chưa chọn Tác giả / Lời cảm ơn / Loại cho: ${unclassifiedContributors.map(c => nameOfUser(c.userId)).join(", ")}`
                            : `Choose Author / Acknowledge / Omit for: ${unclassifiedContributors.map(c => nameOfUser(c.userId)).join(", ")}`]
                        : []),
                      ...(omittedMissingReason.length
                        ? [isVi
                            ? `Cần ghi lý do loại khỏi tác giả (≥ 5 ký tự): ${omittedMissingReason.map(o => nameOfUser(o.userId)).join(", ")}`
                            : `Enter an omission reason (≥ 5 chars): ${omittedMissingReason.map(o => nameOfUser(o.userId)).join(", ")}`]
                        : []),
                    ]}
                  />
                  <ChecklistStep
                    ok={stepDetailsOk}
                    index={3}
                    title={isVi ? "Điền đủ thông tin tác giả & lời cảm ơn" : "Complete author & acknowledgment details"}
                    details={[
                      ...(proposedAuthors.length === 0 ? [isVi ? "Chưa có tác giả nào." : "No authors yet."] : []),
                      ...(authorsMissingInfo.length
                        ? [isVi
                            ? `Thiếu Tên công bố / Email / Đơn vị: ${authorsMissingInfo.map(a => nameOfUser(a.userId)).join(", ")}`
                            : `Missing display name / email / affiliation: ${authorsMissingInfo.map(a => nameOfUser(a.userId)).join(", ")}`]
                        : []),
                      ...(authorsInvalidEmail.length
                        ? [isVi
                            ? `Email chưa đúng định dạng: ${authorsInvalidEmail.map(a => nameOfUser(a.userId)).join(", ")}`
                            : `Invalid email address: ${authorsInvalidEmail.map(a => nameOfUser(a.userId)).join(", ")}`]
                        : []),
                      ...(authorsInvalidOrcid.length
                        ? [isVi
                            ? `ORCID chưa đúng định dạng (0000-0000-0000-0000): ${authorsInvalidOrcid.map(a => nameOfUser(a.userId)).join(", ")}`
                            : `Invalid ORCID format (0000-0000-0000-0000): ${authorsInvalidOrcid.map(a => nameOfUser(a.userId)).join(", ")}`]
                        : []),
                      ...(authorsMissingRoles.length
                        ? [isVi
                            ? `Chưa chọn vai trò CRediT: ${authorsMissingRoles.map(a => nameOfUser(a.userId)).join(", ")}`
                            : `No CRediT role yet: ${authorsMissingRoles.map(a => nameOfUser(a.userId)).join(", ")}`]
                        : []),
                      ...(proposedAuthors.length > 0 && correspondingCount !== 1
                        ? [isVi ? "Chọn đúng 1 tác giả liên hệ." : "Select exactly one corresponding author."]
                        : []),
                      ...(acksMissingName.length ? [isVi ? "Có người được cảm ơn chưa có tên." : "An acknowledgment has no name."] : []),
                      ...(acksMissingSummary.length
                        ? [isVi
                            ? `Cần nhập Tóm tắt đóng góp (≥ 3 ký tự), chọn vai trò CRediT, hoặc ghi tên trong mục Lời cảm ơn của LaTeX cho: ${acksMissingSummary.map(a => a.name.trim() || "Chưa rõ tên").join(", ")}`
                            : `Enter a contribution summary (≥ 3 chars), assign a CRediT role, or mention in LaTeX Acknowledgments for: ${acksMissingSummary.map(a => a.name.trim() || "Unnamed").join(", ")}`]
                        : []),
                      ...(externalAcksMissingPermission.length
                        ? [isVi
                            ? `Người ngoài hệ thống cần ghi căn cứ đã được cho phép: ${externalAcksMissingPermission.map(a => a.name).join(", ")}`
                            : `External acknowledgments need documented permission: ${externalAcksMissingPermission.map(a => a.name).join(", ")}`]
                        : []),
                    ]}
                  />
                  <ChecklistStep
                    ok={stepLatexOk}
                    skipped={(anonymous && stepLatexOk) || !latexSync.known || (!check.latexAttribution?.authorMacroFound && stepLatexOk)}
                    index={4}
                    title={sourceIssues.some(issue => issue.blocking) ? (isVi ? "Thông tin liên hệ trong LaTeX khác bản khai" : "LaTeX contact details differ from the declaration")
                      : !latexSync.authorsInSync ? (isVi ? "Danh sách hoặc thứ tự tác giả trong LaTeX chưa khớp với bản khai" : "The LaTeX author list or order differs from the declaration")
                      : !latexSync.acknowledgementsInSync ? (isVi ? "Lời cảm ơn trong LaTeX chưa khớp với bản khai" : "The LaTeX acknowledgments differ from the declaration")
                      : anonymous ? (isVi ? "Không yêu cầu ghi tên trong bản phản biện" : "Names are optional in anonymous review")
                      : !check.latexAttribution?.authorMacroFound ? (isVi ? "Đối chiếu tác giả với bản nộp" : "Check authors against the submission")
                      : isVi
                      ? `Mã nguồn LaTeX v${sourceVersion} đã ghi đúng tác giả${draftAckNames.length ? " & lời cảm ơn" : ""}`
                      : `LaTeX source v${sourceVersion} lists the authors${draftAckNames.length ? " & acknowledgments" : ""}`}
                    details={anonymous && stepLatexOk
                      ? [isVi ? "Kiểm tra PDF để tránh lộ danh tính, kể cả trong lời cảm ơn." : "Check the PDF for identifying information, including acknowledgments."]
                      : !latexSync.known
                      ? [isVi ? "Không đọc được mã nguồn của phiên bản này — hãy tự đối chiếu với PDF." : "Source could not be inspected — compare against the PDF manually."]
                      : [
                          ...(!check.latexAttribution?.authorMacroFound ? [isVi ? "Không tìm thấy khối tác giả. Hãy xem PDF hoặc trang tiêu đề riêng." : "No author block detected. Check the PDF or separate title page."] : []),
                          ...(latexSync.missingAuthors.length
                            ? [isVi ? `Chưa có trong \\author{...}: ${latexSync.missingAuthors.join(", ")}` : `Not in \\author{...}: ${latexSync.missingAuthors.join(", ")}`]
                            : []),
                          ...(latexSync.extraLatexAuthors.length
                            ? [isVi ? `Có trong \\author{...} nhưng không có trong danh sách tác giả: ${latexSync.extraLatexAuthors.join(", ")}` : `In \\author{...} but not declared: ${latexSync.extraLatexAuthors.join(", ")}`]
                            : []),
                          ...(!latexSync.orderMatches && latexSync.missingAuthors.length === 0
                            ? [isVi ? "Thứ tự tác giả trong LaTeX khác thứ tự khai báo." : "Author order in LaTeX differs from the declaration."]
                            : []),
                          ...(latexSync.missingAcknowledgements.length
                            ? [isVi ? `Chưa có trong mục Lời cảm ơn: ${latexSync.missingAcknowledgements.join(", ")}` : `Not in Acknowledgments: ${latexSync.missingAcknowledgements.join(", ")}`]
                            : []),
                          ...(!stepLatexOk
                            ? [isVi
                                ? "Chỉnh sửa bản khai hoặc mã LaTeX rồi kiểm tra lại PDF. Bản khai nháp vẫn được giữ."
                                : "Edit the draft or LaTeX, then review the PDF again. Your draft is kept."]
                            : []),
                        ]}
                  />
                </ol>
              </section>
            )}
            {isEditing && (
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={!canSaveDraft || saveMutation.isPending} onClick={handleSaveDeclaration}>
                  {hasSavedDeclaration
                    ? isMaterialAmendment
                      ? (isVi ? `Lưu & gửi bản sửa đổi #${check.version + 1}` : `Save amended declaration #${check.version + 1}`)
                      : (isVi ? `Lưu cập nhật thông tin (#${check.version + 1})` : `Save metadata update (#${check.version + 1})`)
                    : (isVi ? "Khóa và gửi xác nhận" : "Lock and request confirmation")}
                </Button>
                {editorReview && !canSaveDraft && <Button type="button" variant="outline" onClick={editorReview.onEdit}>
                  {isVi ? "Hoàn thiện bản khai" : "Complete declaration"}
                </Button>}
                <span className="text-xs text-muted-foreground">
                  {hasSavedDeclaration
                    ? isMaterialAmendment
                      ? (isVi
                          ? "Thay đổi danh sách, thứ tự, tác giả liên hệ hoặc vai trò CRediT sẽ đặt lại xác nhận của đồng tác giả và gửi thông báo kèm lý do."
                          : "Changing authors, order, corresponding author, or CRediT roles resets co-author confirmations and notifies everyone with your reason.")
                      : (isVi
                          ? "Chỉ sửa thông tin phụ (Email, Đơn vị, ORCID, mô tả) — xác nhận hiện có của đồng tác giả sẽ được giữ nguyên và không gửi lại thông báo."
                          : "Minor metadata edit only (email, affiliation, ORCID, note) — existing co-author confirmations are preserved with no notification spam.")
                    : (isVi
                        ? "Khi gửi, hệ thống ghi nhận xác nhận của bạn nếu bạn có tên trong khai báo và thông báo cho những người liên quan."
                        : "Saving automatically confirms your own attribution and notifies teammates.")}
                </span>
              </div>
            )}
            {Boolean(saveMutation.error || decideMutation.error) && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                <span>{extractAttributionError(saveMutation.error || decideMutation.error, t("Could not save attribution declaration."))}</span>
                <Button variant="outline" size="sm" onClick={() => { if (editorReview) return editorReview.onEdit(); void query.refetch(); }}>
                  {editorReview ? (isVi ? "Mở lại bản khai" : "Reload draft") : t("Reload saved declaration")}
                </Button>
              </div>
            )}
            {!editorReview && check.readyForInternalSubmission && (
              <CreditStatement key={check.checkId} projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} enabled />
            )}
            {/* Section 3: Author Decision & Dispute Action */}
            {!editorReview && !effectiveReadOnly && check.viewerCanDecide && (() => {
              const viewerLatestDecision = check.decisions.filter(d => d.userId === check.viewerId).at(-1);
              const alreadyConfirmed = viewerLatestDecision?.decision === "CONFIRM";
              if (check.viewerCanManage && check.viewerId && !viewerLatestDecision && !viewerAuthorEntry && !check.acknowledgements.some(a => a.userId === check.viewerId)) return null;
              if (check.viewerCanManage && alreadyConfirmed) {
                return (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>
                      {isVi
                        ? `Bạn đã xác nhận khi lập bản khai báo #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}).`
                        : `You confirmed when creating declaration #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}).`}
                    </span>
                  </p>
                );
              }
              const isCarriedForward = Boolean(viewerLatestDecision?.carriedForward || viewerLatestDecision?.note?.startsWith("[Carried forward from decision "));
              const cleanDecisionNote = (viewerLatestDecision?.note ?? "").replace(/^\[Carried forward from decision [^\]]+\]\s*/, "").trim();
              const alreadyClarifiedOnThisVersion = viewerLatestDecision?.decision === "CLARIFY" && !isCarriedForward;
              const alreadyDisputedOnThisVersion = viewerLatestDecision?.decision === "DISPUTE" && !isCarriedForward;
              const viewerHasOpenChallenge = Boolean(viewerLatestDecision && viewerLatestDecision.decision !== "CONFIRM");
              const viewerIsDirectlyListed = !check.viewerId
                ? true
                : check.proposedAuthors.some(a => a.userId === check.viewerId) ||
                  check.acknowledgements.some(a => a.userId === check.viewerId) ||
                  check.omittedContributors.some(o => o.userId === check.viewerId) ||
                  check.detectedContributors.some(c => c.userId === check.viewerId);
              const canConfirmOwnAttribution = viewerIsDirectlyListed || viewerHasOpenChallenge;
              const disputeMin = viewerIsDirectlyListed ? 3 : 15;
              const orcidConsentToggle =
                viewerAuthorEntry?.viewerCanAttachAuthenticatedOrcid && viewerAuthorEntry.viewerAuthenticatedOrcid ? (
                  <label className="flex items-start gap-2 rounded-md border border-border/80 bg-background p-2.5 text-xs">
                    <input
                      type="checkbox"
                      className="mt-0.5 shrink-0"
                      checked={shareOwnOrcid}
                      onChange={(e) => setShareOwnOrcid(e.target.checked)}
                    />
                    <span className="leading-5">
                      {isVi
                        ? `Đồng ý đính kèm ORCID iD đã xác thực của tôi (${viewerAuthorEntry.viewerAuthenticatedOrcid}) vào bản chụp bản thảo và bản xuất CRediT này (tùy chọn).`
                        : `Authorize sharing my authenticated ORCID iD (${viewerAuthorEntry.viewerAuthenticatedOrcid}) on this manuscript snapshot and CRediT statement (optional).`}
                    </span>
                  </label>
                ) : null;
              const viewerCandidateForDecision = allKnownCandidates.find(c => c.userId === check.viewerId);
              const viewerRoleLabel =
                viewerCandidateForDecision?.membershipStatus === "ADVISOR"
                  ? (isVi ? "Cố vấn nghiên cứu" : "Research advisor")
                  : viewerCandidateForDecision?.membershipStatus === "FORMER"
                    ? (isVi ? "Cựu thành viên" : "Former contributor")
                    : !check.viewerCanManage
                      ? (isVi ? "Thành viên nhóm" : "Team member")
                      : null;
              const viewerIsAcknowledgedOnly = Boolean(
                check.viewerId &&
                  !check.proposedAuthors.some(a => a.userId === check.viewerId) &&
                  check.acknowledgements.some(a => a.userId === check.viewerId),
              );
              const decisionButtonClass = cn(viewerOmission && "h-auto min-h-10 max-w-full whitespace-normal py-2 sm:min-h-8");
              const confirmButtonLabel = viewerOmission
                ? (isVi ? "Tôi đồng ý không đứng tên tác giả" : "I agree not to be listed as an author")
                : viewerIsAcknowledgedOnly
                  ? (isVi ? "Xác nhận ghi nhận lời cảm ơn" : "Confirm acknowledgment")
                  : t("Confirm My Attribution");
              const alreadyObjectedOnThisVersion = alreadyClarifiedOnThisVersion || alreadyDisputedOnThisVersion;
              return (
              <section ref={decisionSection} tabIndex={-1} id="attribution-decision-section" className="scroll-mt-20 space-y-3 border-t border-border pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h4 className="text-sm font-semibold text-foreground">{t("Your Attribution Decision")}</h4>
                    {viewerRoleLabel && (
                      <span className="text-xs text-muted-foreground">
                        · {viewerRoleLabel}
                      </span>
                    )}
                  </div>
                  {alreadyConfirmed && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {viewerOmission ? (isVi ? "Đã đồng ý không đứng tên" : "Agreed not to be listed") : (isVi ? "Bạn đã xác nhận" : "Confirmed")}
                    </span>
                  )}
                  {alreadyClarifiedOnThisVersion && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                      <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {isVi ? "Đã gửi yêu cầu làm rõ" : "Clarification sent"}
                    </span>
                  )}
                  {alreadyDisputedOnThisVersion && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      {isVi ? "Đã gửi ý kiến phản đối" : "Objection recorded"}
                    </span>
                  )}
                </div>

                {alreadyConfirmed ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {isVi
                      ? `Bạn đã xác nhận cho bản khai báo #${check.version} lúc ${new Date(viewerLatestDecision.createdAt).toLocaleString()}. Không cần thao tác thêm trừ khi danh sách tác giả thay đổi.`
                      : `You confirmed declaration #${check.version} on ${new Date(viewerLatestDecision.createdAt).toLocaleString()}. No further action is needed unless the declaration changes.`}
                  </p>
                ) : alreadyObjectedOnThisVersion ? (
                  <div className="space-y-3">
                    <p
                      className={cn(
                        "text-xs leading-relaxed",
                        alreadyDisputedOnThisVersion
                          ? "text-destructive"
                          : "text-amber-900 dark:text-amber-200",
                      )}
                    >
                      {isVi
                        ? `Bạn đã gửi ý kiến không đồng ý cho bản khai báo #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}). Vui lòng chờ trưởng nhóm phản hồi giải thích hoặc tạo bản sửa đổi mới.`
                        : `You submitted an objection for declaration #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}). Wait for the project owner to reply or publish an amended declaration.`}
                    </p>
                    {cleanDecisionNote && (
                      <div
                        className={cn(
                          "rounded-md border bg-background px-3 py-2 text-xs text-foreground",
                          alreadyDisputedOnThisVersion
                            ? "border-destructive/30"
                            : "border-amber-500/30",
                        )}
                      >
                        <span className="block text-[11px] font-medium text-muted-foreground">
                          {isVi ? "Nội dung bạn đã gửi:" : "Your recorded feedback:"}
                        </span>
                        <p className="mt-0.5 whitespace-pre-wrap leading-relaxed">{cleanDecisionNote}</p>
                      </div>
                    )}
                    {canConfirmOwnAttribution && (
                      <details className="text-xs">
                        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                          {isVi ? "Đã thống nhất lại? Rút ý kiến & đồng ý" : "Resolved? Withdraw objection and confirm"}
                        </summary>
                        <div className="mt-2.5 space-y-2">
                          {orcidConsentToggle}
                          <Button
                            size="sm"
                            variant="default"
                            className={decisionButtonClass}
                            disabled={decideMutation.isPending}
                            onClick={() =>
                              decideMutation.mutate({
                                decision: "CONFIRM",
                                note: "",
                                ...(viewerAuthorEntry?.viewerCanAttachAuthenticatedOrcid
                                  ? { orcidSharingConsent: shareOwnOrcid }
                                  : {}),
                              })
                            }
                          >
                            <CheckCircle2 className="h-4 w-4 mr-1.5" />
                            {confirmButtonLabel}
                          </Button>
                        </div>
                      </details>
                    )}
                  </div>
                ) : (
                  <>
                    {isCarriedForward && cleanDecisionNote && (
                      <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                        <p className="font-medium">
                          {isVi
                            ? `Ý kiến trước đó của bạn vẫn được giữ lại sang bản sửa đổi #${check.version}. Hãy kiểm tra lại danh sách mới rồi đồng ý nếu đã thỏa đáng:`
                            : `Your previous feedback was carried forward to amended declaration #${check.version}. Review the updated list and confirm if resolved:`}
                        </p>
                        <p className="whitespace-pre-wrap text-foreground-2">“{cleanDecisionNote}”</p>
                      </div>
                    )}
                    <p className={viewerOmission ? "text-sm font-medium leading-relaxed text-foreground" : "text-xs leading-relaxed text-muted-foreground"}>
                      {viewerOmission
                        ? (isVi
                            ? "Bạn có đồng ý để nhóm không ghi tên bạn là tác giả của phiên bản này không?"
                            : "Do you agree to be left off the author list for this version?")
                        : viewerIsAcknowledgedOnly
                          ? (isVi
                              ? "Bạn đang được ghi nhận ở mục Lời cảm ơn. Kiểm tra thông tin bên trên rồi chọn Xác nhận hoặc Không đồng ý / Yêu cầu chỉnh sửa."
                              : "You are listed in Acknowledgments. Review your listing above and confirm or request changes.")
                          : !viewerIsDirectlyListed && !viewerHasOpenChallenge
                            ? (isVi
                                ? "Bạn hiện không có tên trong danh sách tác giả hoặc lời cảm ơn của phiên bản này. Nếu bạn đã đóng góp cho nghiên cứu, hãy gửi yêu cầu chỉnh sửa bên dưới."
                                : "You are not listed as an author or acknowledged contributor on this manuscript version. If you contributed, submit an objection below.")
                            : (isVi
                                ? "Kiểm tra tên, thứ tự và vai trò CRediT của bạn ở danh sách phía trên rồi xác nhận (hoặc gửi yêu cầu chỉnh sửa nếu chưa đúng)."
                                : t(
                                    "Confirm your own authorship, order, roles and final snapshot under the selected publication policy. You do not approve for anyone else.",
                                  ))}
                    </p>

                    <div className="space-y-3">
                      {orcidConsentToggle}

                      <div className="flex flex-wrap items-center gap-2">
                        {canConfirmOwnAttribution && (
                          <Button
                            size="sm"
                            variant="default"
                            className={decisionButtonClass}
                            disabled={decideMutation.isPending}
                            onClick={() =>
                              decideMutation.mutate({
                                decision: "CONFIRM",
                                note: "",
                                ...(viewerAuthorEntry?.viewerCanAttachAuthenticatedOrcid
                                  ? { orcidSharingConsent: shareOwnOrcid }
                                  : {}),
                              })
                            }
                          >
                            <CheckCircle2 className="h-4 w-4 mr-1.5" />
                            {confirmButtonLabel}
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant={decisionIntent === "DISPUTE" ? "destructive" : "outline"}
                          className={cn(decisionButtonClass, decisionIntent !== "DISPUTE" &&
                            "border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive")}
                          disabled={decideMutation.isPending}
                          onClick={() => {
                            setDecisionIntent(prev => (prev === "DISPUTE" ? null : "DISPUTE"));
                          }}
                        >
                          <AlertCircle className="h-3.5 w-3.5 mr-1.5" />
                          {isVi ? "Không đồng ý / Yêu cầu chỉnh sửa" : "Disagree / Request changes"}
                        </Button>
                      </div>

                      {decisionIntent && (
                        <div className="space-y-2.5 rounded-lg border border-destructive/30 bg-destructive/[0.04] p-3">
                          <label htmlFor="attribution-decision-note" className="block text-xs font-medium text-foreground">
                            {isVi
                              ? `Nêu rõ chỗ chưa đúng hoặc đề xuất chỉnh sửa (tối thiểu ${disputeMin} ký tự)`
                              : `Describe what is inaccurate or needs to be updated (at least ${disputeMin} characters)`}
                          </label>
                          <textarea
                            id="attribution-decision-note"
                            autoFocus
                            className="w-full text-xs p-2.5 rounded-md border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            rows={2}
                            placeholder={
                              isVi
                                ? "VD: Tôi tham gia viết phần thực nghiệm / cần bổ sung vai trò Phát triển phần mềm và sửa đơn vị…"
                                : "e.g. I contributed to experiments / please update my CRediT roles or affiliation…"
                            }
                            value={decisionNote}
                            onChange={(e) => setDecisionNote(e.target.value)}
                          />
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs"
                              onClick={() => {
                                setDecisionIntent(null);
                                setDecisionNote("");
                              }}
                            >
                              {t("Cancel")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-7 text-xs"
                              disabled={decideMutation.isPending || decisionNote.trim().length < disputeMin}
                              onClick={() => {
                                decideMutation.mutate({ decision: "DISPUTE", note: decisionNote.trim() });
                              }}
                            >
                              {isVi ? "Gửi yêu cầu chỉnh sửa / phản đối" : "Submit objection"}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>
              );
            })()}

            {canWrite && check.viewerCanManage && hasSavedDeclaration && !check.sealed && (
              <Dialog open={amendmentModalOpen} onOpenChange={setAmendmentModalOpen}>
                <DialogContent className="sm:max-w-[520px] max-h-[90dvh] overflow-y-auto" data-no-i18n>
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span>
                        {isVi
                          ? `Tạo bản khai báo sửa đổi (#${check.version + 1})`
                          : `Create amended declaration (#${check.version + 1})`}
                      </span>
                    </DialogTitle>
                    <DialogDescription className="pt-1 text-sm leading-relaxed">
                      {isVi
                        ? `Bản khai báo #${check.version} đã gửi cho nhóm. Việc tạo bản sửa đổi sẽ áp dụng quy trình kiểm toán và xác nhận lại:`
                        : `Declaration #${check.version} has already been shared with the team. Amending it triggers audit tracking and re-verification:`}
                    </DialogDescription>
                  </DialogHeader>
                  <ul className="space-y-1.5 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                    <li>• {isVi ? `Bản khai báo #${check.version} vẫn được giữ nguyên trong lịch sử kiểm toán.` : `Declaration #${check.version} stays preserved in the audit history.`}</li>
                    <li>• {isVi ? "Xác nhận hiện có của các đồng tác giả sẽ được đặt lại (trạng thái quay về Chờ xác nhận và PDF tải về tạm kèm dấu mờ bản nháp cho tới khi nhóm ký lại)." : "Existing co-author confirmations are reset (status returns to Pending and downloaded PDFs revert to watermarked draft until re-confirmed)."}</li>
                    <li>• {isVi ? "Toàn bộ thành viên liên quan (kể cả người mới thêm hoặc vừa bị loại) sẽ nhận thông báo kèm lý do sửa đổi." : "All current and previously listed contributors are notified with your amendment reason."}</li>
                  </ul>
                  <div className="space-y-1.5">
                    <label htmlFor="attribution-amendment-reason" className="block text-xs font-medium text-foreground">
                      {isVi ? "Lý do sửa đổi (bắt buộc, tối thiểu 10 ký tự)" : "Reason for amendment (required, min 10 characters)"}
                    </label>
                    <textarea
                      id="attribution-amendment-reason"
                      rows={3}
                      maxLength={1000}
                      className="w-full rounded-md border border-border bg-background p-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      placeholder={
                        isVi
                          ? "VD: Bổ sung vai trò Phân tích chính quy cho Nguyễn Văn B và cập nhật đơn vị công tác…"
                          : "e.g. Added Formal Analysis role for Co-Author B and corrected affiliation…"
                      }
                      value={amendmentDraftReason}
                      onChange={e => setAmendmentDraftReason(e.target.value)}
                    />
                    {amendmentDraftReason.trim().length < 10 && (
                      <p className="text-[11px] text-muted-foreground">
                        {isVi
                          ? `Cần thêm ít nhất ${10 - amendmentDraftReason.trim().length} ký tự.`
                          : `Enter at least ${10 - amendmentDraftReason.trim().length} more character(s).`}
                      </p>
                    )}
                  </div>
                  {amendmentModalOpen && pdfCheck}
                  <DialogFooter className="flex-wrap gap-2 sm:justify-end">
                    <Button type="button" size="sm" variant="ghost" onClick={() => setAmendmentModalOpen(false)}>
                      {t("Cancel")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={amendmentDraftReason.trim().length < 10 || saveMutation.isPending}
                      onClick={() => submitDeclaration(amendmentDraftReason.trim())}
                    >
                      {isVi
                        ? `Xác nhận & gửi bản sửa đổi #${check.version + 1}`
                        : `Confirm & submit #${check.version + 1}`}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}
            {/* Compact footer metadata & transparency note */}
            <footer className="space-y-1.5 border-t border-border/70 pt-3 text-[11px] leading-5 text-muted-foreground">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {check.snapshotChecksum && (
                  <span className="font-mono">SHA-256: {check.snapshotChecksum.slice(0, 16)}…</span>
                )}
                {(canWrite || check.viewerCanManage) && (
                  <Link className="font-medium text-primary hover:underline" to={`/projects/${projectId}?tab=contributions&contributionTab=work`}>
                    {t("Open research contributions")}
                  </Link>
                )}
              </div>
              <p>{t(check.externalSubmissionNotice)}</p>
            </footer>
    </div>
  );

  const cleanSnapshotTime = formattedSnapshotLabel.replace(/^PDF\s*·\s*/i, "").trim();

  if (inline) {
    return (
      <section data-no-i18n className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-5">
        {(check?.version || cleanSnapshotTime) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3 text-xs text-muted-foreground">
            <span>
              {check?.version ? (
                <>
                  <strong className="text-foreground">
                    {isVi ? `Khai báo #${check.version}` : `Declaration #${check.version}`}
                  </strong>
                  {check.isHistoricalDeclaration && (
                    <span className="ml-1.5 text-muted-foreground">
                      · {isVi ? "Đã thay thế" : "Superseded"}
                    </span>
                  )}
                  {cleanSnapshotTime ? ` · ${cleanSnapshotTime}` : ""}
                </>
              ) : (
                cleanSnapshotTime
              )}
            </span>
          </div>
        )}
        {body}
      </section>
    );
  }

  return (
    <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) { onDismissReview?.(); onClose?.(); } }}>
      {!onDismissReview && !hideTrigger && <DialogTrigger asChild>
        {trigger ?? <Button variant="outline" size="sm" className="gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" />
          {t("Pre-Submission Attribution Check")}
        </Button>}
      </DialogTrigger>}
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto space-y-4" closeLabel={t("Close")} data-no-i18n>
        <DialogHeader className="space-y-1 border-b border-border/70 pb-3 pr-10 text-left">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <DialogTitle className="min-w-0 text-base font-semibold leading-snug">{editorReview ? (isVi ? "Kiểm tra trước khi gửi xác nhận" : "Review before sending") : t("Manuscript Attribution Check")}</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            {t("Revision")} #{sourceVersion || check?.sourceVersion}{!editorReview && formattedSnapshotLabel ? ` · ${formattedSnapshotLabel}` : ""}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
