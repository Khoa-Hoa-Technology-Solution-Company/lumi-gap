import { useState, useEffect, useRef, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  ShieldAlert,
  Users,
  AlertCircle,
  Info,
  Check,
  CheckCircle2,
  Clock,
  GraduationCap,
  HelpCircle,
  Mail,
  Pencil,
  RotateCcw,
  Wand2,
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
  CreditRole,
  DetectedScopeContributor,
  ProposedManuscriptAcknowledgement,
  ManuscriptPublicationPolicy,
} from "@trend/shared-types";
import { creditRoleMetadata } from "@trend/shared-types";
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
import { AttributionReviewDocument } from "./attribution-review-document";
import { attributionReadinessItems } from "./attribution-readiness";
import {
  clearRestoredAttributionDraft,
  evaluateDraftLatexSync,
  extractAcknowledgementExcerptForPerson,
  peekRestoredAttributionDraft,
  savePendingAttributionLatex,
} from "../attribution-latex-insert";
import { Link, useNavigate } from "react-router-dom";
import { SubmitReviewDialog } from "@/features/reviews/components/submit-review-dialog";
import type {
  SaveManuscriptAttributionInput,
} from "@trend/shared-types";

interface Props {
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

  // Local draft state for editing declaration
  const [proposedAuthors, setProposedAuthors] = useState<
    SaveManuscriptAttributionInput["proposedAuthors"]
  >([]);
  const [omittedContributors, setOmittedContributors] = useState<
    Array<{ userId: string; justification: string }>
  >([]);
  const actionLock = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [editingAmendment, setEditingAmendment] = useState(false);
  const [amendmentModalOpen, setAmendmentModalOpen] = useState(false);
  const [amendmentDraftReason, setAmendmentDraftReason] = useState("");
  const [acks, setAcks] = useState<ProposedManuscriptAcknowledgement[]>([]);
  const [policy, setPolicy] = useState<ManuscriptPublicationPolicy>({ name: "Team publication policy", version: "1", requireAcknowledgementPermission: true });
  const [decisionNote, setDecisionNote] = useState("");
  const [decisionIntent, setDecisionIntent] = useState<"CLARIFY" | "DISPUTE" | null>(null);
  const [restoredFromLatexNotice, setRestoredFromLatexNotice] = useState<{
    insertedAuthors: boolean;
    insertedAcknowledgements: boolean;
  } | null>(null);
  const [inheritedNotice, setInheritedNotice] = useState<{
    sourceVersion: number | null;
  } | null>(null);
  useUnsavedWorkspace(inline && (dirty || Boolean(decisionNote.trim())));
  useEffect(() => {
    setDirty(false);
    setEditingAmendment(false);
    setAmendmentModalOpen(false);
    setAmendmentDraftReason("");
    setRestoredFromLatexNotice(null);
    setInheritedNotice(null);
    setDecisionIntent(null);
  }, [snapshotId]);

  useEffect(() => {
    if (check && !dirty) {
      const restored = peekRestoredAttributionDraft(projectId, manuscriptId, snapshotId);
      if (restored) {
        setAcks(restored.draft.acknowledgements);
        setPolicy(restored.draft.publicationPolicy);
        setProposedAuthors(restored.draft.proposedAuthors);
        setOmittedContributors(restored.draft.omittedContributors);
        setDirty(true);
        if (check.checkId && check.version > 0) {
          setEditingAmendment(true);
        }
        if (restored.insertedAuthors || restored.insertedAcknowledgements) {
          setRestoredFromLatexNotice({
            insertedAuthors: restored.insertedAuthors,
            insertedAcknowledgements: restored.insertedAcknowledgements,
          });
        }
        return;
      }
      if (!check.checkId && check.viewerCanManage && check.inheritedDraft) {
        const prior = check.inheritedDraft;
        setAcks(prior.acknowledgements);
        setPolicy(
          prior.publicationPolicy ??
            check.publicationPolicy ?? { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
        );
        setProposedAuthors(
          prior.proposedAuthors.map((a, idx) => ({
            displayName: a.displayName || a.name,
            email: a.email,
            affiliation: a.affiliation,
            orcid: a.orcid,
            corresponding: a.corresponding,
            userId: a.userId,
            order: a.order || idx + 1,
            creditRoles: [...a.creditRoles],
            rationale: a.rationale || "",
          })),
        );
        setOmittedContributors(
          prior.omittedContributors.map((o) => ({
            userId: o.userId,
            justification: o.justification || "",
          })),
        );
        setDirty(true);
        setInheritedNotice({ sourceVersion: prior.sourceVersion });
        return;
      }
      setAcks(check.acknowledgements);
      setPolicy(check.publicationPolicy ?? { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true });
      setProposedAuthors(
        check.proposedAuthors.map((a, idx) => ({
          displayName: a.displayName,
          email: a.email,
          affiliation: a.affiliation,
          orcid: a.orcid,
          corresponding: a.corresponding,
          userId: a.userId,
          order: a.order || idx + 1,
          creditRoles: [...a.creditRoles],
          rationale: a.rationale || "",
        })),
      );
      setOmittedContributors(
        check.omittedContributors.map((o) => ({
          userId: o.userId,
          justification: o.justification || "",
        })),
      );
    }
  }, [check, dirty, projectId, manuscriptId, snapshotId]);

  const saveMutation = useMutation({
    mutationFn: (input: SaveManuscriptAttributionInput) =>
      manuscriptsApi.saveAttributionCheck(projectId, manuscriptId, snapshotId, input),
    onSuccess: (updated) => {
      clearRestoredAttributionDraft(projectId, manuscriptId);
      setDirty(false);
      setEditingAmendment(false);
      setAmendmentModalOpen(false);
      setAmendmentDraftReason("");
      setRestoredFromLatexNotice(null);
      setInheritedNotice(null);
      queryClient.setQueryData(queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
      toast.success(t("Attribution declaration saved."));
    },
    onError: (err: unknown) => {
      const apiMsg = (err as { response?: { data?: { error?: { message?: string } } }; message?: string })?.response?.data?.error?.message;
      toast.error(apiMsg || (err instanceof Error ? err.message : "") || t("Could not save attribution declaration."));
    },
  });

  const viewerAuthorEntry = check?.proposedAuthors.find(a => a.userId === check.viewerId);
  useEffect(() => {
    setShareOwnOrcid(Boolean(viewerAuthorEntry?.orcidSharingConsent));
  }, [viewerAuthorEntry?.orcidSharingConsent, snapshotId]);

  const openLatexToInsertAttribution = () => {
    const authorsForLatex = proposedAuthors
      .map(a => {
        const candidate = allKnownCandidates.find(c => c.userId === a.userId);
        const name = a.displayName?.trim() || candidate?.name || "";
        return {
          name,
          email: a.email?.trim() || candidate?.email || undefined,
          affiliation: a.affiliation?.trim() || candidate?.affiliation || undefined,
          orcid: a.orcid?.trim() || undefined,
          corresponding: Boolean(a.corresponding),
        };
      })
      .filter(a => a.name.length > 0);
    const authorNames = authorsForLatex.map(a => a.name);
    const validAcks = acks
      .map(a => ({ name: a.name.trim(), contributionSummary: a.contributionSummary.trim() }))
      .filter(a => a.name.length > 0);
    if (authorNames.length === 0 && validAcks.length === 0) {
      toast.info(
        isVi
          ? "Hãy chọn ít nhất 1 tác giả hoặc người được ghi lời cảm ơn trước khi mở LaTeX."
          : "Select at least one author or acknowledged contributor before opening LaTeX.",
      );
      return;
    }
    clearRestoredAttributionDraft(projectId, manuscriptId);
    savePendingAttributionLatex({
      projectId,
      manuscriptId,
      sourceSnapshotId: snapshotId,
      authorNames,
      authors: authorsForLatex,
      acknowledgements: validAcks,
      draft: {
        proposedAuthors,
        acknowledgements: acks,
        omittedContributors,
        publicationPolicy: policy,
      },
      createdAt: Date.now(),
    });
    setDirty(false);
    navigate(`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}?insertAttribution=1`);
  };

  const decideMutation = useMutation({
    mutationFn: (data: { decision: "CONFIRM" | "CLARIFY" | "DISPUTE"; note?: string; orcidSharingConsent?: boolean }) =>
      manuscriptsApi.decideAttributionCheck(projectId, manuscriptId, check!.checkId!, { ...data, expectedVersion: check!.version, expectedDecisionId: check!.decisions.filter(d => d.userId === check!.viewerId).at(-1)?.id ?? null }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: ["manuscript-integrity"] });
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

  const buildPrefillFromDetected = (detected?: DetectedScopeContributor) => {
    if (!detected) return { creditRoles: [] as CreditRole[], summary: "" };
    const roles = new Set<CreditRole>(detected.creditRoles ?? []);
    if (roles.size === 0) {
      const hasWriting = detected.sources.some(s =>
        ["Manuscript workspace creator", "Manuscript file contributor", "LaTeX source revision", "Retained manuscript writing"].includes(s),
      );
      const hasReviewEdit = detected.sources.some(s =>
        ["Accepted manuscript suggestion", "Submitted review of a manuscript version"].includes(s),
      );
      if (hasWriting) roles.add("WRITING_ORIGINAL_DRAFT");
      if (hasReviewEdit) roles.add("WRITING_REVIEW_EDITING");
      if (detected.membershipStatus === "ADVISOR") roles.add("SUPERVISION");
    }
    // Keep free-text contribution rationale / acknowledgment summary blank so authors
    // write natural human prose instead of leaking internal system tags into the paper.
    return {
      creditRoles: [...roles],
      summary: "",
    };
  };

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
      email: a.accountEmail ?? a.email ?? peopleById[a.userId]?.email,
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

  const duplicateNames = (() => {
    const byName = new Map<string, Set<string>>();
    for (const [uid, meta] of Object.entries(peopleById)) {
      const key = (meta.name ?? "").trim().toLocaleLowerCase("vi-VN");
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, new Set());
      byName.get(key)!.add(uid);
    }
    return new Set([...byName.entries()].filter(([, ids]) => ids.size > 1).map(([k]) => k));
  })();

  const isDuplicateName = (raw?: string | null) =>
    Boolean(raw && duplicateNames.has(raw.trim().toLocaleLowerCase("vi-VN")));

  const setContributorAsAuthor = (userId: string) => {
    setDirty(true);
    setAcks(prev => prev.filter(a => a.userId !== userId));
    setOmittedContributors((prev) => prev.filter((o) => o.userId !== userId));
    setProposedAuthors((prev) => {
      if (prev.some((a) => a.userId === userId)) return prev;
      const detected = allKnownCandidates.find(c => c.userId === userId);
      const prefill = buildPrefillFromDetected(detected);
      if (prefill.creditRoles.length > 0 || prefill.summary) {
        toast.info(
          isVi
            ? "Đã tự động điền đóng góp hiện có từ dự án. Hãy rà soát và bổ sung thêm vai trò CRediT còn thiếu."
            : "Pre-filled recorded contributions from the project. Review and add any missing CRediT roles.",
        );
      }
      return [
        ...prev,
        {
          userId,
          order: prev.length + 1,
          creditRoles: prefill.creditRoles,
          displayName: detected?.name,
          ...(detected?.email ? { email: detected.email } : {}),
          ...(detected?.affiliation ? { affiliation: detected.affiliation } : {}),
          corresponding: prev.length === 0,
          rationale: prefill.summary,
        },
      ];
    });
  };

  const setContributorAsAcknowledged = (c: DetectedScopeContributor) => {
    setDirty(true);
    setProposedAuthors((values) =>
      values.filter((author) => author.userId !== c.userId).map((author, index) => ({ ...author, order: index + 1 })),
    );
    setOmittedContributors((values) => values.filter((person) => person.userId !== c.userId));
    const prefill = buildPrefillFromDetected(c);
    setAcks((values) =>
      values.some((person) => person.userId === c.userId)
        ? values
        : [...values, { userId: c.userId, name: c.name, contributionSummary: prefill.summary, creditRoles: prefill.creditRoles }],
    );
  };

  const setContributorAsOmitted = (userId: string) => {
    setDirty(true);
    setAcks(prev => prev.filter(a => a.userId !== userId));
    setProposedAuthors((prev) => prev.filter((a) => a.userId !== userId).map((a, i) => ({ ...a, order: i + 1 })));
    setOmittedContributors((prev) => {
      if (prev.some((o) => o.userId === userId)) return prev;
      return [...prev, { userId, justification: "" }];
    });
  };

  const effectiveCanWrite = (canWrite || Boolean(check?.viewerCanManage)) && !effectiveReadOnly;
  const hasSavedDeclaration = Boolean(check?.checkId && check.version > 0);
  const isEditing = Boolean(effectiveCanWrite && check?.viewerCanManage && (!hasSavedDeclaration || editingAmendment));

  // Pre-save checklist: the declaration can only be saved once every detected
  // contributor is classified, author details are complete, and the LaTeX source
  // of this exact snapshot already reflects the authors and acknowledgments.
  const draftAuthorNames = proposedAuthors.map(
    a => a.displayName?.trim() || allKnownCandidates.find(c => c.userId === a.userId)?.name || "",
  );
  const draftAckNames = acks.map(a => a.name.trim()).filter(Boolean);
  const latexSync = evaluateDraftLatexSync(check?.latexAttribution, draftAuthorNames, draftAckNames);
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
    a => a.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim()),
  );
  const authorsInvalidOrcid = proposedAuthors.filter(
    a => a.orcid?.trim() && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(a.orcid.trim()),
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
  const stepCompiledPdfOk = Boolean(check?.hasSucceededCompilation);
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
  const stepLatexOk = latexSync.authorsInSync && latexSync.acknowledgementsInSync;
  const canSaveDraft = stepCompiledPdfOk && stepContributorsOk && stepDetailsOk && stepLatexOk;

  const autofillAuthorContacts = () => {
    setDirty(true);
    let filledCount = 0;
    setProposedAuthors(prev =>
      prev.map((a, idx) => {
        const detected = allKnownCandidates.find(c => c.userId === a.userId);
        const nextEmail = a.email?.trim() || detected?.email;
        const nextAff = a.affiliation?.trim() || detected?.affiliation;
        const nextCorr = prev.some(x => x.corresponding) ? a.corresponding : idx === 0;
        if (nextEmail !== a.email || nextAff !== a.affiliation || nextCorr !== a.corresponding) {
          filledCount++;
        }
        return {
          ...a,
          ...(nextEmail ? { email: nextEmail } : {}),
          ...(nextAff ? { affiliation: nextAff } : {}),
          corresponding: nextCorr,
        };
      }),
    );
    toast.info(
      filledCount > 0
        ? (isVi ? "Đã tự điền Email / Đơn vị từ hồ sơ tài khoản. Hãy kiểm tra rồi lưu." : "Filled Email / Affiliation from account profiles. Review and save.")
        : (isVi ? "Hồ sơ tài khoản chưa có sẵn Đơn vị — vui lòng nhập thủ công vào ô Đơn vị của tác giả." : "Account profiles have no saved affiliation yet — please enter affiliation manually."),
    );
  };

  const resetDraftToSaved = () => {
    clearRestoredAttributionDraft(projectId, manuscriptId);
    setDirty(false);
    setEditingAmendment(false);
    setAmendmentModalOpen(false);
    setAmendmentDraftReason("");
    setRestoredFromLatexNotice(null);
  };

  const submitDeclaration = (amendmentReason?: string) => {
    if (actionLock.current) return;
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
      ...(typeof policy.doubleBlind === "boolean" ? { doubleBlind: policy.doubleBlind } : {}),
    };
    saveMutation.mutate({
      expectedVersion: check!.version,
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
    submitDeclaration();
  };

  const ready = Boolean(check?.canRequestIndependentReview && check.readyForInternalSubmission && check.checkId && !check.sealed && canWrite);
  if (requestOpen && ready && check?.checkId && !dirty) {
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

  const body = query.isLoading ? (
    <div className="space-y-4 py-6">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  ) : !check ? (
    <div className="p-4 text-center text-muted-foreground">
      {t("Could not load attribution check details.")}
    </div>
  ) : (
    <div className="space-y-5">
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
                      ? "Đồng tác giả cần xem được tệp PDF của đúng phiên bản này khi xác nhận. Hãy mở trình soạn thảo để sửa lỗi LaTeX và biên dịch PDF thành công trước."
                      : "Co-authors need to see the compiled PDF of this exact version before confirming. Open the editor to fix any LaTeX errors and compile a PDF first.")}
              </p>
            </div>
          </div>
          {canWrite && !isCompilingPdf && (
            <Button asChild size="sm" variant="outline" className="h-8 shrink-0 bg-background text-xs">
              <Link to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}`}>
                {isVi ? "Mở trình soạn thảo để sửa & biên dịch PDF" : "Open editor to fix & compile PDF"}
              </Link>
            </Button>
          )}
        </div>
      )}

            {/* Unified Status & Primary Action Header (flat top band, no nested box) */}
            <div
              className={cn(
                "space-y-2.5 border-b border-border/80 pb-4",
                editingAmendment && "rounded-lg border border-amber-500/35 bg-amber-500/[0.05] p-3.5",
              )}
            >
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
                      {t({ UNINITIALIZED: "Attribution not declared", PENDING_CONFIRMATION: "Awaiting individual approvals", DISPUTED: "Attribution disputed", VERIFIED: "Individual approvals complete", SUPERSEDED: "Replaced by a newer declaration" }[check.status])}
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
                          {isVi ? "đã xác nhận" : "confirmed"}
                        </span>
                      );
                    })()}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {editingAmendment
                      ? (isVi
                          ? `Đang soạn bản sửa đổi #${check.version + 1} (chưa lưu). Bản #${check.version} vẫn được giữ nguyên nếu bạn hủy.`
                          : `Drafting amended declaration #${check.version + 1} (unsaved). Declaration #${check.version} remains unchanged if cancelled.`)
                      : hasSavedDeclaration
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
                                  ? `Đang chờ hoàn tất xác nhận để mở khóa bản PDF sạch — nhóm vẫn có thể chỉnh sửa và tải bản nháp.`
                                  : `Waiting for confirmations to unlock clean PDF — the team can still edit and download drafts.`)
                        : (isVi
                            ? "Phân loại từng người đóng góp và chọn vai trò CRediT để gửi đồng tác giả xác nhận."
                            : "Classify each contributor and assign CRediT roles to send for co-author confirmation.")}
                  </p>
                  {!editingAmendment && !check.readyForInternalSubmission && check.checkId && (
                    <AttributionTiming check={check} />
                  )}
                  {!editingAmendment && check.version > 1 && check.amendmentReason && (
                    <p className="rounded-md border border-border/70 bg-background/80 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-foreground">
                      <span className="font-semibold text-muted-foreground">
                        {isVi ? `Lý do cập nhật bản #${check.version}: ` : `Update note for #${check.version}: `}
                      </span>
                      {check.amendmentReason}
                    </p>
                  )}
                </div>

                {effectiveCanWrite && check.viewerCanManage && hasSavedDeclaration && !check.sealed && (
                  editingAmendment ? (
                    <Button type="button" size="sm" variant="ghost" className="h-8 text-xs shrink-0" onClick={resetDraftToSaved}>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {isVi ? "Hủy chỉnh sửa" : "Cancel editing"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant={hasFreshAuthorFeedback ? "default" : "outline"}
                      className="h-8 text-xs shrink-0"
                      onClick={() => setEditingAmendment(true)}
                    >
                      <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {hasFreshAuthorFeedback
                        ? (isVi ? `Chỉnh sửa theo phản hồi (#${check.version + 1})` : `Amend for feedback (#${check.version + 1})`)
                        : (isVi ? `Tạo bản sửa đổi (#${check.version + 1})` : `Create amended declaration (#${check.version + 1})`)}
                    </Button>
                  )
                )}
              </div>

              {/* Scoped reviewers without editor access who are credited as authors/acknowledged (or active team members) can open the exact snapshot PDF here */}
              {!effectiveCanWrite &&
                (() => {
                  const viewerIsCredited =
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
            </div>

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

            {/* Inherited declaration notice (when opening a newer LaTeX snapshot) */}
            {inheritedNotice && !restoredFromLatexNotice && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-primary/30 bg-primary/[0.05] px-3.5 py-2.5 text-xs"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-foreground">
                    {isVi
                      ? `Đã giữ lại danh sách tác giả & vai trò từ khai báo trước${inheritedNotice.sourceVersion ? ` (v${inheritedNotice.sourceVersion})` : ""}.`
                      : `Carried over authors & roles from the previous declaration${inheritedNotice.sourceVersion ? ` (v${inheritedNotice.sourceVersion})` : ""}.`}
                  </p>
                  <p className="text-muted-foreground">
                    {isVi
                      ? `Bạn không cần nhập lại. Mục "Trước khi lưu" ở cuối trang cho biết còn thiếu gì so với mã nguồn v${sourceVersion}.`
                      : `No need to re-enter. The "Before saving" checklist at the bottom shows what is still missing for v${sourceVersion}.`}
                  </p>
                </div>
              </div>
            )}

            {/* Restored from LaTeX insertion banner */}
            {restoredFromLatexNotice && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.07] px-3.5 py-2.5 text-xs"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    {isVi
                      ? `Đã cập nhật ${restoredFromLatexNotice.insertedAcknowledgements ? "tác giả & lời cảm ơn" : "\\author{...}"} vào mã nguồn LaTeX (v${sourceVersion}).`
                      : `Inserted ${restoredFromLatexNotice.insertedAcknowledgements ? "authors & acknowledgments" : "\\author{...}"} into LaTeX source (v${sourceVersion}).`}
                  </p>
                  <p className="text-muted-foreground">
                    {isVi
                      ? "Danh sách tác giả và vai trò bạn đã chọn vẫn được giữ nguyên. Kiểm tra mục \"Trước khi lưu\" ở cuối trang rồi bấm Lưu để gửi đồng tác giả xác nhận."
                      : "Your selected authors and roles were preserved. Check the \"Before saving\" list at the bottom, then save to notify co-authors."}
                  </p>
                </div>
              </div>
            )}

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
                {canWrite && check.viewerCanManage && check.authorReconciliation?.status === "MISMATCH" && proposedAuthors.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={saveMutation.isPending}
                      onClick={openLatexToInsertAttribution}
                    >
                      <Wand2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      {acks.some(a => a.name.trim())
                        ? (isVi ? "Mở LaTeX để chèn tác giả & lời cảm ơn" : "Open LaTeX to insert authors & acknowledgments")
                        : (isVi ? "Mở LaTeX để chèn \\author{...}" : "Open LaTeX to insert \\author{...}")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs bg-background"
                      onClick={() => {
                        const names = proposedAuthors
                          .map(a => a.displayName?.trim() || allKnownCandidates.find(c => c.userId === a.userId)?.name || "")
                          .filter(Boolean);
                        const snippet = `\\author{${names.join(" \\and ")}}`;
                        void navigator.clipboard?.writeText(snippet).then(
                          () => toast.success(isVi ? `Đã sao chép: ${snippet}` : `Copied: ${snippet}`),
                          () => toast.info(snippet),
                        );
                      }}
                    >
                      {isVi ? "Sao chép lệnh \\author{...}" : "Copy \\author{...}"}
                    </Button>
                  </div>
                )}
              </div>
              );
            })()}

            {/* In View Mode (!isEditing), show the clean Author Roster first and tuck detected provenance under a collapsible section to avoid duplicating the list twice */}
            {!isEditing && (() => {
              const blockerControls: AttributionBlockerControls | undefined =
                !effectiveReadOnly && hasSavedDeclaration && !check.sealed && Boolean(check.checkId)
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
                  onAuthors={values => { setProposedAuthors(values); setDirty(true); }}
                  acknowledgements={acks}
                  onAcknowledgements={values => { setAcks(values); setDirty(true); }}
                  policy={policy}
                  onPolicy={value => { setPolicy(value); setDirty(true); }}
                  disabled
                  peopleById={peopleById}
                  viewerId={check.viewerId}
                  hasSavedDeclaration={hasSavedDeclaration}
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
                          <div key={o.userId} className="space-y-2 py-3 text-xs">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex min-w-0 items-start gap-3">
                                <UserAvatar
                                  src={meta?.avatarUrl}
                                  name={meta?.name ?? o.userId}
                                  className={cn("mt-0.5 h-7 w-7 text-[10px]", !meta?.avatarUrl && getAvatarToneClass(o.userId))}
                                />
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-sm font-semibold text-foreground">
                                    {meta?.name ?? o.userId}
                                    {meta?.email ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">{meta.email}</span> : null}
                                  </p>
                                  {o.justification.trim() ? (
                                    <p className="text-xs leading-relaxed text-muted-foreground">{o.justification}</p>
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
                                isViewer={Boolean(check.viewerId && o.userId === check.viewerId)}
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

            {/* Section 1: Detected Scope Contributors (open in Edit Mode, collapsed audit provenance in View Mode) */}
            {check.detectedContributors.length > 0 && (isEditing ? (
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                  {t("Detected Scope Contributors")} ({check.detectedContributors.length})
                </h4>
                <span className="text-xs text-muted-foreground">
                  {t("All detected contributors must be reviewed")}
                </span>
              </div>

              {duplicateNames.size > 0 && (
                <p className="rounded-md border border-border bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
                  {isVi
                    ? "Có thành viên trùng tên hiển thị — hãy đối chiếu ảnh đại diện và email bên dưới mỗi tên để chọn đúng người."
                    : "Some contributors share the same display name — use the avatar and email under each name to tell them apart."}
                </p>
              )}

              <div className="rounded-lg border border-border bg-card divide-y divide-border/80">
                {check.detectedContributors.map((c) => {
                  const isAuthor = proposedAuthors.some((a) => a.userId === c.userId);
                  const isAck = acks.some((a) => a.userId === c.userId);
                  const isOmitted = omittedContributors.some((o) => o.userId === c.userId);
                  const meta = peopleById[c.userId];
                  const isViewer = Boolean(check.viewerId && c.userId === check.viewerId);
                  const duplicate = isDuplicateName(c.name);
                  const decision = meta?.decision;

                  return (
                    <div key={c.userId} className="p-4 space-y-3 text-xs">
                      {/* Row 1: Full-width identity header + status badge on the right */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <UserAvatar
                            src={c.avatarUrl ?? meta?.avatarUrl}
                            name={c.name}
                            className={cn(
                              "h-9 w-9 shrink-0 text-xs",
                              !(c.avatarUrl ?? meta?.avatarUrl) && getAvatarToneClass(c.userId),
                            )}
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-sm text-foreground leading-snug">{c.name}</span>
                              {isViewer && (
                                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                  {isVi ? "Bạn" : "You"}
                                </span>
                              )}
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                {c.membershipStatus === "FORMER"
                                  ? t("Đã kết thúc tham gia dự án")
                                  : c.membershipStatus === "ADVISOR"
                                    ? t("Cố vấn nghiên cứu")
                                    : c.membershipStatus === "OWNER"
                                      ? t("Trưởng nhóm")
                                      : t("Thành viên")}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                              {c.email && (
                                <span
                                  className={cn(
                                    "inline-flex items-center gap-1",
                                    duplicate && "rounded bg-muted/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground-2",
                                  )}
                                >
                                  <Mail className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
                                  {c.email}
                                </span>
                              )}
                              {c.affiliation && <span>· {c.affiliation}</span>}
                              {c.allocationPercentage && (
                                <span>· {c.allocationPercentage} {t("matrix share")}</span>
                              )}
                              {c.retainedWords > 0 && (
                                <span>· ~{c.retainedWords} {t("words in source")}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {hasSavedDeclaration && (isAuthor || isAck) && (
                          <div className="shrink-0">
                            {decision === "CONFIRM" || meta?.confirmed ? (
                              <Badge variant="outline" className="gap-1 border-emerald-500/35 bg-emerald-500/10 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {isVi ? "Đã xác nhận" : "Confirmed"}
                              </Badge>
                            ) : decision === "DISPUTE" ? (
                              <Badge variant="outline" className="gap-1 border-destructive/40 bg-destructive/10 text-[10px] font-medium text-destructive">
                                <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {isVi ? "Phản đối" : "Disputed"}
                              </Badge>
                            ) : decision === "CLARIFY" ? (
                              <Badge variant="outline" className="gap-1 border-amber-500/40 bg-amber-500/10 text-[10px] font-medium text-amber-800 dark:text-amber-300">
                                <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {isVi ? "Cần làm rõ" : "Clarification"}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="gap-1 border-border bg-muted/50 text-[10px] font-medium text-muted-foreground">
                                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {isVi ? "Chờ xác nhận" : "Pending"}
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Row 2: Full-width compact evidence chips (no narrow column wrapping) */}
                      <div className="flex flex-wrap items-center gap-1.5 sm:pl-12">
                        <span className="text-[11px] font-medium text-muted-foreground mr-0.5">
                          {t("Evidence sources")}:
                        </span>
                        {(c.sources.length > 0 ? c.sources : ["Recorded activity"]).map((source, idx) => (
                          <span
                            key={`${source}-${idx}`}
                            className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] text-foreground-2"
                          >
                            {t(source)}
                          </span>
                        ))}
                      </div>

                      {/* Row 3: Full-width classification controls */}
                      {isEditing && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5 sm:pl-12">
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={isAuthor}
                            className="h-7 text-xs px-2.5 gap-1"
                            variant={isAuthor ? "default" : "outline"}
                            onClick={() => setContributorAsAuthor(c.userId)}
                          >
                            {isAuthor && <Check className="h-3.5 w-3.5 shrink-0" />}
                            {t("Declare Author")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={isAck}
                            variant="outline"
                            className={
                              isAck
                                ? "h-7 text-xs px-2.5 gap-1 border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                : "h-7 text-xs px-2.5 gap-1"
                            }
                            onClick={() => setContributorAsAcknowledged(c)}
                          >
                            {isAck && <Check className="h-3.5 w-3.5 shrink-0" />}
                            {t("Acknowledge contributor")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={isOmitted}
                            variant="outline"
                            className={
                              isOmitted
                                ? "h-7 text-xs px-2.5 gap-1 border-amber-600 bg-amber-600 text-white hover:bg-amber-700 hover:text-white dark:border-amber-500 dark:bg-amber-600 dark:hover:bg-amber-500"
                                : "h-7 text-xs px-2.5 gap-1 text-muted-foreground hover:text-foreground"
                            }
                            onClick={() => setContributorAsOmitted(c.userId)}
                          >
                            {isOmitted && <Check className="h-3.5 w-3.5 shrink-0" />}
                            {t("Omit with Justification")}
                          </Button>
                        </div>
                      )}

                      {/* If omitted, show justification textarea when editing or read-only text when locked */}
                      {isOmitted && isEditing ? (() => {
                        const justificationValue =
                          omittedContributors.find((o) => o.userId === c.userId)?.justification || "";
                        const trimmedLen = justificationValue.trim().length;
                        const fieldId = `omission-justification-${c.userId}`;
                        return (
                          <div className="sm:pl-12">
                            <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.04] p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label
                                  htmlFor={fieldId}
                                  className="text-xs font-semibold text-foreground"
                                >
                                  {isVi ? "Lý do không ghi tên tác giả" : "Reason for non-authorship"}
                                  <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>
                                </label>
                                <span
                                  className={cn(
                                    "text-[11px] tabular-nums",
                                    trimmedLen < 5
                                      ? "font-medium text-amber-700 dark:text-amber-300"
                                      : "text-muted-foreground",
                                  )}
                                >
                                  {trimmedLen < 5
                                    ? (isVi ? "Bắt buộc · tối thiểu 5 ký tự" : "Required · min 5 characters")
                                    : `${justificationValue.length}/1000`}
                                </span>
                              </div>
                              <textarea
                                id={fieldId}
                                rows={3}
                                maxLength={1000}
                                className="w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                placeholder={t("e.g. Contributed exploratory literature only; did not participate in manuscript drafting.")}
                                value={justificationValue}
                                onChange={(e) => {
                                  setDirty(true);
                                  setOmittedContributors((prev) =>
                                    prev.map((o) =>
                                      o.userId === c.userId ? { ...o, justification: e.target.value } : o,
                                    ),
                                  );
                                }}
                              />
                              <p className="text-[11px] leading-relaxed text-muted-foreground">
                                {isVi
                                  ? "Nội dung giải thích này sẽ hiển thị minh bạch cho người đóng góp liên quan khi họ xem bản khai báo."
                                  : "This explanation is shown transparently to the contributor when they review the declaration."}
                              </p>
                            </div>
                          </div>
                        );
                      })() : isOmitted && omittedContributors.find(o => o.userId === c.userId)?.justification ? (
                        <p className="text-xs text-muted-foreground sm:pl-12">
                          <span className="font-medium text-foreground">{isVi ? "Lý do loại khỏi tác giả: " : "Non-author justification: "}</span>
                          {omittedContributors.find(o => o.userId === c.userId)?.justification}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
            ) : (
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
            ))}

            {(check.eligibleProjectParticipants?.length ?? 0) > 0 && isEditing && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    {isVi
                      ? `Thành viên & cố vấn khác trong dự án (${check.eligibleProjectParticipants!.length})`
                      : `Other project members & advisors (${check.eligibleProjectParticipants!.length})`}
                  </h4>
                  <span className="text-xs text-muted-foreground">
                    {isVi
                      ? "Tùy chọn — thêm nếu có đóng góp code, dữ liệu, phương pháp hoặc hướng dẫn"
                      : "Optional — add if they contributed code, data, methodology, or supervision"}
                  </span>
                </div>

                <div className="rounded-lg border border-border bg-muted/15 divide-y divide-border/80 max-h-72 overflow-y-auto">
                  {check.eligibleProjectParticipants!.map((c) => {
                    const isAuthor = proposedAuthors.some((a) => a.userId === c.userId);
                    const isAck = acks.some((a) => a.userId === c.userId);
                    const meta = peopleById[c.userId];
                    const isViewer = Boolean(check.viewerId && c.userId === check.viewerId);
                    const duplicate = isDuplicateName(c.name);
                    return (
                      <div key={c.userId} className="p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <UserAvatar
                              src={c.avatarUrl ?? meta?.avatarUrl}
                              name={c.name}
                              className={cn(
                                "h-8 w-8 shrink-0 text-[11px]",
                                !(c.avatarUrl ?? meta?.avatarUrl) && getAvatarToneClass(c.userId),
                              )}
                            />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-sm text-foreground leading-snug">{c.name}</span>
                                {isViewer && (
                                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                    {isVi ? "Bạn" : "You"}
                                  </span>
                                )}
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  {c.membershipStatus === "FORMER"
                                    ? t("Đã kết thúc tham gia dự án")
                                    : c.membershipStatus === "ADVISOR"
                                      ? t("Cố vấn nghiên cứu")
                                      : c.membershipStatus === "OWNER"
                                        ? t("Trưởng nhóm")
                                        : t("Thành viên")}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                                {c.email && (
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1",
                                      duplicate && "rounded bg-muted/80 px-1.5 py-0.5 font-mono text-foreground-2",
                                    )}
                                  >
                                    <Mail className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
                                    {c.email}
                                  </span>
                                )}
                                {c.affiliation && <span>· {c.affiliation}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              aria-pressed={isAuthor}
                              className="h-7 text-xs px-2.5 gap-1"
                              variant={isAuthor ? "default" : "outline"}
                              onClick={() => setContributorAsAuthor(c.userId)}
                            >
                              {isAuthor && <Check className="h-3.5 w-3.5 shrink-0" />}
                              {t("Declare Author")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              aria-pressed={isAck}
                              variant="outline"
                              className={
                                isAck
                                  ? "h-7 text-xs px-2.5 gap-1 border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 hover:text-white dark:border-emerald-500 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                                  : "h-7 text-xs px-2.5 gap-1"
                              }
                              onClick={() => setContributorAsAcknowledged(c)}
                            >
                              {isAck && <Check className="h-3.5 w-3.5 shrink-0" />}
                              {t("Acknowledge contributor")}
                            </Button>
                            {(isAuthor || isAck) && (
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-xs px-2 text-muted-foreground"
                                variant="ghost"
                                onClick={() => {
                                  setDirty(true);
                                  setProposedAuthors(values => values.filter(author => author.userId !== c.userId).map((author, index) => ({ ...author, order: index + 1 })));
                                  setAcks(values => values.filter(person => person.userId !== c.userId));
                                }}
                              >
                                {isVi ? "Bỏ chọn" : "Remove"}
                              </Button>
                            )}
                          </div>
                        </div>

                        {(c.sources.length > 0 || c.creditRoles.length > 0) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground sm:pl-11">
                            <span>{c.sources.map(source => t(source)).join(" · ")}</span>
                            {c.creditRoles.length > 0 && (
                              <span>
                                · {isVi ? "CRediT dự án: " : "Project CRediT: "}
                                {c.creditRoles.map(role => (isVi ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name)).join(", ")}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {!check.viewerCanManage && !check.sealed && (() => {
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
            {isEditing && (
              <AttributionAuthorFields
                authors={proposedAuthors}
                onAuthors={values => { setProposedAuthors(values); setDirty(true); }}
                acknowledgements={acks}
                onAcknowledgements={values => { setAcks(values); setDirty(true); }}
                policy={policy}
                onPolicy={value => { setPolicy(value); setDirty(true); }}
                disabled={!isEditing || saveMutation.isPending || decideMutation.isPending}
                peopleById={peopleById}
                viewerId={check.viewerId}
                hasSavedDeclaration={hasSavedDeclaration}
                latexAcknowledgementsText={latexAckText}
              />
            )}
            {isEditing && (
              <section
                aria-label={isVi ? "Trước khi lưu" : "Before saving"}
                className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{isVi ? "Trước khi lưu" : "Before saving"}</h4>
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
                    details={!stepCompiledPdfOk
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
                    action={!stepCompiledPdfOk && !isCompilingPdf && canWrite ? (
                      <Button asChild size="sm" variant="outline" className="h-7 bg-background text-xs">
                        <Link to={`/projects/${encodeURIComponent(projectId)}/manuscripts/${encodeURIComponent(manuscriptId)}`}>
                          {isVi ? "Mở trình soạn thảo để sửa & biên dịch PDF" : "Open editor to fix & compile PDF"}
                        </Link>
                      </Button>
                    ) : undefined}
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
                    action={proposedAuthors.some(a => !a.email?.trim() || !a.affiliation?.trim()) ? (
                      <Button type="button" size="sm" variant="outline" className="h-7 text-xs bg-background" onClick={autofillAuthorContacts}>
                        {isVi ? "Tự điền Email & Đơn vị từ hồ sơ" : "Auto-fill Email & Affiliation"}
                      </Button>
                    ) : undefined}
                  />
                  <ChecklistStep
                    ok={stepLatexOk}
                    skipped={!latexSync.known}
                    index={4}
                    title={isVi
                      ? `Mã nguồn LaTeX v${sourceVersion} đã ghi đúng tác giả${draftAckNames.length ? " & lời cảm ơn" : ""}`
                      : `LaTeX source v${sourceVersion} lists the authors${draftAckNames.length ? " & acknowledgments" : ""}`}
                    details={!latexSync.known
                      ? [isVi ? "Không đọc được mã nguồn của phiên bản này — hãy tự đối chiếu với PDF." : "Source could not be inspected — compare against the PDF manually."]
                      : [
                          ...(latexSync.doubleBlind ? [isVi ? "Bản ẩn danh (double-blind): không cần ghi tên tác giả trong \\author{...}." : "Double-blind: author names are not required in \\author{...}."] : []),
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
                                ? "Nếu bạn tự sửa main.tex, hãy lưu phiên bản mới rồi chọn phiên bản đó ở ô \"Phiên bản kiểm tra\" — khai báo sẽ được giữ lại."
                                : "If you edited main.tex yourself, save a new version and select it in \"Version to review\" — your draft is kept."]
                            : []),
                        ]}
                    action={latexSync.known && !stepLatexOk && (proposedAuthors.length > 0 || draftAckNames.length > 0) ? (
                      <Button type="button" size="sm" className="h-7 text-xs" disabled={saveMutation.isPending} onClick={openLatexToInsertAttribution}>
                        <Wand2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        {draftAckNames.length
                          ? (isVi ? "Mở LaTeX để chèn tác giả & lời cảm ơn" : "Open LaTeX to insert authors & acknowledgments")
                          : (isVi ? "Mở LaTeX để chèn \\author{...}" : "Open LaTeX to insert \\author{...}")}
                      </Button>
                    ) : undefined}
                  />
                </ol>
              </section>
            )}
            {isEditing && (
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={!dirty || !canSaveDraft || saveMutation.isPending} onClick={handleSaveDeclaration}>
                  {hasSavedDeclaration
                    ? isMaterialAmendment
                      ? (isVi ? `Lưu & gửi bản sửa đổi #${check.version + 1}` : `Save amended declaration #${check.version + 1}`)
                      : (isVi ? `Lưu cập nhật thông tin (#${check.version + 1})` : `Save metadata update (#${check.version + 1})`)
                    : t("Save Attribution Declaration")}
                </Button>
                {hasSavedDeclaration && (
                  <Button type="button" variant="ghost" disabled={saveMutation.isPending} onClick={resetDraftToSaved}>
                    {isVi ? "Hủy chỉnh sửa" : "Cancel editing"}
                  </Button>
                )}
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
                        ? "Khi lưu, phần xác nhận của bạn sẽ được ghi nhận tự động và gửi thông báo tới các thành viên liên quan."
                        : "Saving automatically confirms your own attribution and notifies teammates.")}
                </span>
              </div>
            )}
            {dirty && !isEditing && <p role="status" className="text-sm text-muted-foreground">{isVi ? "Lưu thay đổi trước khi xác nhận. Thay đổi quan trọng cần từng người xác nhận lại." : "Save before confirming. Material changes require new individual approvals."}</p>}
            {Boolean(saveMutation.error || decideMutation.error) && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                <span>{extractAttributionError(saveMutation.error || decideMutation.error, t("Could not save attribution declaration."))}</span>
                <Button variant="outline" size="sm" onClick={() => { setDirty(false); void query.refetch(); }}>
                  {t("Reload saved declaration")}
                </Button>
              </div>
            )}
            {!dirty && check.readyForInternalSubmission && (
              <CreditStatement key={check.checkId} projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} enabled />
            )}
            {/* Section 3: Author Decision & Dispute Action */}
            {!effectiveReadOnly && check.viewerCanDecide && (() => {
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
              const viewerIsOmitted = Boolean(
                check.viewerId && check.omittedContributors.some(o => o.userId === check.viewerId),
              );
              const viewerIsAcknowledgedOnly = Boolean(
                check.viewerId &&
                  !check.proposedAuthors.some(a => a.userId === check.viewerId) &&
                  check.acknowledgements.some(a => a.userId === check.viewerId),
              );
              const confirmButtonLabel = viewerIsOmitted
                ? (isVi ? "Tôi đồng ý với phân loại này" : "Agree with this classification")
                : viewerIsAcknowledgedOnly
                  ? (isVi ? "Xác nhận ghi nhận lời cảm ơn" : "Confirm acknowledgment")
                  : t("Confirm My Attribution");
              const alreadyObjectedOnThisVersion = alreadyClarifiedOnThisVersion || alreadyDisputedOnThisVersion;
              return (
              <section id="attribution-decision-section" className="space-y-3 border-t border-border pt-5">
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
                      {isVi ? "Bạn đã xác nhận" : "Confirmed"}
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
                            disabled={dirty || decideMutation.isPending}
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
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {viewerIsOmitted
                        ? (isVi
                            ? "Bạn đang được xếp vào mục Không ghi tên tác giả kèm lý do ở trên. Chọn Đồng ý nếu thống nhất, hoặc Không đồng ý / Yêu cầu chỉnh sửa."
                            : "You are listed under Justified non-authors with the explanation above. Agree if accurate, or disagree and request changes.")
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
                            disabled={dirty || decideMutation.isPending}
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
                          className={
                            decisionIntent === "DISPUTE"
                              ? undefined
                              : "border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          }
                          disabled={dirty || decideMutation.isPending}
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
                              disabled={dirty || decideMutation.isPending || decisionNote.trim().length < disputeMin}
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
                <DialogContent className="sm:max-w-[520px]" data-no-i18n>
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
            <DialogTitle className="min-w-0 text-base font-semibold leading-snug">{t("Manuscript Attribution Check")}</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            {t("Revision")} #{sourceVersion || check?.sourceVersion}{formattedSnapshotLabel ? ` · ${formattedSnapshotLabel}` : ""}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
