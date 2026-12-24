import { useState, useEffect, useRef, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Users,
  AlertCircle,
  Info,
  Check,
  CheckCircle2,
  Lock,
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
import { useI18n } from "@/i18n";
import { manuscriptsApi } from "../manuscripts.api";
import type { CreditRole, DetectedScopeContributor, ProposedManuscriptAcknowledgement, ManuscriptPublicationPolicy } from "@trend/shared-types";
import { creditRoleMetadata } from "@trend/shared-types";
import { AttributionAuthorFields } from "./attribution-author-fields";
import { useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { CreditStatement } from "./credit-statement";
import { AttributionReviewDocument } from "./attribution-review-document";
import { attributionReadinessItems } from "./attribution-readiness";
import {
  consumeRestoredAttributionDraft,
  evaluateDraftLatexSync,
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
  onDismissReview?: () => void;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  inline?: boolean;
  trigger?: React.ReactElement;
  onClose?: () => void;
}

function extractAttributionError(err: unknown, fallback = ""): string {
  const apiMsg = (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
  if (apiMsg) return apiMsg;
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

  const queryKey = ["manuscript-attribution-check", projectId, manuscriptId, snapshotId];

  const query = useQuery({
    queryKey,
    queryFn: () => manuscriptsApi.attributionCheck(projectId, manuscriptId, snapshotId),
    enabled: open || inline,
  });

  const check = query.data;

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
  }, [snapshotId]);

  useEffect(() => {
    if (check && !dirty) {
      const restored = consumeRestoredAttributionDraft(projectId, manuscriptId, snapshotId);
      if (restored) {
        setAcks(restored.draft.acknowledgements);
        setPolicy(restored.draft.publicationPolicy);
        setProposedAuthors(restored.draft.proposedAuthors);
        setOmittedContributors(restored.draft.omittedContributors);
        setDirty(true);
        if (check.checkId && check.version > 0) {
          setEditingAmendment(true);
        }
        setRestoredFromLatexNotice({
          insertedAuthors: restored.insertedAuthors,
          insertedAcknowledgements: restored.insertedAcknowledgements,
        });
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
    },
    onError: (err: unknown) => {
      const apiMsg = (err as { response?: { data?: { error?: { message?: string } } }; message?: string })?.response?.data?.error?.message;
      toast.error(apiMsg || (err instanceof Error ? err.message : "") || t("Could not record decision."));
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

  const hasSavedDeclaration = Boolean(check?.checkId && check.version > 0);
  const isEditing = Boolean(canWrite && check?.viewerCanManage && (!hasSavedDeclaration || editingAmendment));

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
  const nameOfUser = (userId: string) =>
    proposedAuthors.find(a => a.userId === userId)?.displayName ||
    allKnownCandidates.find(c => c.userId === userId)?.name ||
    (isVi ? "Người đóng góp" : "Contributor");
  const authorsMissingRoles = proposedAuthors.filter(a => a.creditRoles.length === 0);
  const authorsMissingInfo = proposedAuthors.filter(
    a => !a.displayName?.trim() || !a.email?.trim() || !a.affiliation?.trim(),
  );
  const correspondingCount = proposedAuthors.filter(a => a.corresponding).length;
  const acksMissingName = acks.filter(a => !a.name.trim());
  const externalAcksMissingPermission = policy.requireAcknowledgementPermission
    ? acks.filter(a => !a.userId && a.name.trim() && !a.permissionNote?.trim())
    : [];
  const stepContributorsOk = unclassifiedContributors.length === 0 && omittedMissingReason.length === 0;
  const stepDetailsOk =
    proposedAuthors.length > 0 &&
    authorsMissingRoles.length === 0 &&
    authorsMissingInfo.length === 0 &&
    correspondingCount === 1 &&
    acksMissingName.length === 0 &&
    externalAcksMissingPermission.length === 0;
  const stepLatexOk = latexSync.authorsInSync && latexSync.acknowledgementsInSync;
  const canSaveDraft = stepContributorsOk && stepDetailsOk && stepLatexOk;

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
    setDirty(false);
    setEditingAmendment(false);
    setAmendmentModalOpen(false);
    setAmendmentDraftReason("");
  };

  const submitDeclaration = (amendmentReason?: string) => {
    if (actionLock.current) return;
    actionLock.current = true;
    saveMutation.mutate({
      expectedVersion: check!.version,
      ...(amendmentReason ? { amendmentReason } : {}),
      publicationPolicy: policy,
      proposedAuthors,
      omittedContributors,
      acknowledgements: acks,
      acknowledgementText: check?.acknowledgementText || "",
    }, { onSettled: () => { actionLock.current = false; } });
  };

  const isMaterialAmendment = (() => {
    if (!hasSavedDeclaration || !check) return true;
    const normAuthors = (list: Array<{ userId: string; order: number; displayName?: string; email?: string; affiliation?: string; orcid?: string; corresponding?: boolean; creditRoles: string[] }>) =>
      list.map(a => ({
        userId: a.userId,
        order: a.order,
        displayName: (a.displayName ?? "").trim(),
        email: (a.email ?? "").trim(),
        affiliation: (a.affiliation ?? "").trim(),
        orcid: (a.orcid ?? "").trim(),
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
    <div className="space-y-6">
      {check.officialSubmissionId && (
        <Button asChild variant="outline" size="sm">
          <Link to={"/submissions/" + encodeURIComponent(check.officialSubmissionId)}>
            {isVi ? "Mở bản đã gửi phản biện" : "Open submitted version"}
          </Link>
        </Button>
      )}
            {/* Legal Notice */}
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <Info className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <p>{t(check.externalSubmissionNotice)}</p>
            </div>

            {/* Check Status Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border rounded-lg p-3.5 bg-muted/30">
              <div>
                <span className="text-xs text-muted-foreground uppercase tracking-wider block font-medium">
                  {t("Attribution Verification Status")}
                </span>
                <div className="flex items-center gap-2 mt-1">
                  <Badge
                    variant={
                      check.status === "VERIFIED"
                        ? "default"
                        : check.status === "DISPUTED"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {t({ UNINITIALIZED: "Attribution not declared", PENDING_CONFIRMATION: "Awaiting individual approvals", DISPUTED: "Attribution disputed", VERIFIED: "Individual approvals complete", SUPERSEDED: "Replaced by a newer declaration" }[check.status])}
                  </Badge>
                  {check.readyForInternalSubmission ? (
                    <span className="text-xs text-emerald-600 flex items-center gap-1 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t("Ready for internal submission")}
                    </span>
                  ) : (
                    <span className="text-xs text-amber-600 flex items-center gap-1 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {t("Submission blocked until resolved")}
                    </span>
                  )}
                </div>
              </div>

              {check.snapshotChecksum && (
                <div className="text-right text-xs text-muted-foreground font-mono">
                  <span>SHA-256: {check.snapshotChecksum.slice(0, 16)}…</span>
                </div>
              )}
            </div>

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

            {/* Blocking reasons alert (reflects the SAVED declaration; while editing, the pre-save checklist below is authoritative) */}
            {check.blockingReasons.length > 0 && !isEditing && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 space-y-2">
                <div className="flex items-center gap-2 text-destructive font-medium text-sm">
                  <AlertCircle className="h-4 w-4" />
                  <span>{t("Requirements before internal submission:")}</span>
                </div>
                <ul className="list-disc list-inside text-xs text-destructive/90 space-y-1">
                  {attributionReadinessItems(check, t).map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
                {canWrite && check.viewerCanManage && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {check.authorReconciliation?.status === "MISMATCH" && proposedAuthors.length > 0 && (
                    <>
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
                    </>
                  )}
                  {isEditing && proposedAuthors.some(a => !a.email?.trim() || !a.affiliation?.trim()) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs bg-background"
                      onClick={autofillAuthorContacts}
                    >
                      {isVi ? "Tự điền Email & Đơn vị từ hồ sơ" : "Auto-fill Email & Affiliation"}
                    </Button>
                  )}
                </div>
                )}
              </div>
            )}

            {(canWrite || check.viewerCanManage) && (
              <Link className="text-sm text-primary underline" to={`/projects/${projectId}?tab=contributions&contributionTab=work`}>{t("Open research contributions")}</Link>
            )}
            {canWrite && check.viewerCanManage && hasSavedDeclaration && !check.sealed && (
              editingAmendment ? (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-amber-900 dark:text-amber-200">
                      {isVi
                        ? `Đang soạn bản sửa đổi #${check.version + 1} (chưa lưu)`
                        : `Drafting amended declaration #${check.version + 1} (unsaved)`}
                    </div>
                    <p className="text-muted-foreground">
                      {isVi
                        ? `Chỉnh sửa thông tin bên dưới. Bạn sẽ nhập lý do sửa đổi và xác nhận khi bấm Lưu (bản #${check.version} vẫn được giữ nguyên nếu hủy).`
                        : `Edit the fields below. You will enter a reason and confirm when clicking Save (declaration #${check.version} stays unchanged if cancelled).`}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="ghost" className="h-7 text-xs shrink-0" onClick={resetDraftToSaved}>
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {isVi ? "Hủy chỉnh sửa" : "Cancel editing"}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
                  <div className="flex min-w-0 flex-1 items-start gap-2 text-muted-foreground">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="leading-relaxed">
                      {check.status === "VERIFIED"
                        ? (isVi
                            ? `Bản khai báo #${check.version} đã được nhóm xác nhận và khóa chỉnh sửa (gắn với PDF sạch & mã SHA-256).`
                            : `Declaration #${check.version} is verified and locked (bound to the clean PDF & SHA-256).`)
                        : check.status === "DISPUTED"
                          ? (isVi
                              ? `Bản khai báo #${check.version} đang có yêu cầu làm rõ hoặc phản đối. Hãy tạo bản sửa đổi để cập nhật theo góp ý.`
                              : `Declaration #${check.version} has open clarification or dispute feedback. Create an amended version to update it.`)
                          : (isVi
                              ? `Bản khai báo #${check.version} đã gửi chờ đồng tác giả xác nhận và đang khóa chỉnh sửa.`
                              : `Declaration #${check.version} is awaiting co-author confirmation and locked from accidental edits.`)}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={check.status === "DISPUTED" ? "default" : "outline"}
                    className="h-7 text-xs shrink-0"
                    onClick={() => setEditingAmendment(true)}
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    {check.status === "DISPUTED"
                      ? (isVi ? `Chỉnh sửa theo phản hồi (#${check.version + 1})` : `Amend for feedback (#${check.version + 1})`)
                      : (isVi ? `Tạo bản sửa đổi (#${check.version + 1})` : `Create amended declaration (#${check.version + 1})`)}
                  </Button>
                </div>
              )
            )}
            {/* Section 1: Detected Scope Contributors */}
            <AttributionReviewDocument key={snapshotId} projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} available={check.hasSucceededCompilation} />
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-primary" />
                  {t("Detected Scope Contributors")} ({check.detectedContributors.length})
                </h4>
                <span className="text-xs text-muted-foreground">
                  {t("All detected contributors must be reviewed")}
                </span>
              </div>

              <div className="border rounded-lg divide-y">
                {check.detectedContributors.map((c) => {
                  const isAuthor = proposedAuthors.some((a) => a.userId === c.userId);
                  const isAck = acks.some((a) => a.userId === c.userId);
                  const isOmitted = omittedContributors.some((o) => o.userId === c.userId);

                  return (
                    <div key={c.userId} className="p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">{c.name}</span>
                          <Badge variant="secondary" className="text-[10px] font-medium">
                            {c.membershipStatus === "FORMER"
                              ? t("Đã kết thúc tham gia dự án")
                              : c.membershipStatus === "ADVISOR"
                                ? t("Cố vấn nghiên cứu")
                                : c.membershipStatus === "OWNER"
                                  ? t("Trưởng nhóm")
                                  : t("Thành viên")}
                          </Badge>
                          {!isEditing && isAuthor && (
                            <Badge variant="default" className="text-[10px]">
                              {isVi ? "Tác giả" : "Author"}
                            </Badge>
                          )}
                          {!isEditing && isAck && (
                            <Badge variant="outline" className="text-[10px] border-emerald-500/50 text-emerald-700 dark:text-emerald-300">
                              {isVi ? "Ghi lời cảm ơn" : "Acknowledged"}
                            </Badge>
                          )}
                          {!isEditing && isOmitted && (
                            <Badge variant="outline" className="text-[10px] border-amber-500/50 text-amber-700 dark:text-amber-300">
                              {isVi ? "Loại khỏi tác giả" : "Omitted"}
                            </Badge>
                          )}
                          {c.allocationPercentage && (
                            <Badge variant="outline" className="text-[10px]">
                              {c.allocationPercentage} {t("matrix share")}
                            </Badge>
                          )}
                          {c.retainedWords > 0 && (
                            <span className="text-muted-foreground text-[11px]">
                              ~{c.retainedWords} {t("words in source")}
                            </span>
                          )}
                        </div>

                        {isEditing && (
                          <div className="flex flex-wrap items-center gap-1.5">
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
                      </div>

                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span>{t("Evidence sources")}:</span>
                        <span>{c.sources.map(source => t(source)).join(", ") || t("Recorded activity")}</span>
                      </div>

                      {/* If omitted, show justification input when editing or read-only text when locked */}
                      {isOmitted && isEditing ? (
                        <div className="mt-2 pt-2 border-t space-y-1">
                          <label className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            {t("Non-author justification (required for departed/qualifying contributors):")}
                          </label>
                          <input
                            type="text"
                            className="w-full text-xs px-2.5 py-1.5 rounded border bg-background"
                            placeholder={t("e.g. Contributed exploratory literature only; did not participate in manuscript drafting.")}
                            value={
                              omittedContributors.find((o) => o.userId === c.userId)?.justification || ""
                            }
                            onChange={(e) => {
                              setDirty(true);
                              setOmittedContributors((prev) =>
                                prev.map((o) =>
                                  o.userId === c.userId ? { ...o, justification: e.target.value } : o,
                                ),
                              );
                            }}
                          />
                        </div>
                      ) : isOmitted && omittedContributors.find(o => o.userId === c.userId)?.justification ? (
                        <p className="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{isVi ? "Lý do loại khỏi tác giả: " : "Non-author justification: "}</span>
                          {omittedContributors.find(o => o.userId === c.userId)?.justification}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>

            {(check.eligibleProjectParticipants?.length ?? 0) > 0 && (isEditing || check.eligibleProjectParticipants!.some(p => proposedAuthors.some(a => a.userId === p.userId) || acks.some(a => a.userId === p.userId))) && (
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-muted-foreground" />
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

                <div className="border rounded-lg divide-y bg-muted/15 max-h-64 overflow-y-auto">
                  {check.eligibleProjectParticipants!.map((c) => {
                    const isAuthor = proposedAuthors.some((a) => a.userId === c.userId);
                    const isAck = acks.some((a) => a.userId === c.userId);
                    return (
                      <div key={c.userId} className="p-3 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm">{c.name}</span>
                            <Badge variant="secondary" className="text-[10px] font-medium">
                              {c.membershipStatus === "FORMER"
                                ? t("Đã kết thúc tham gia dự án")
                                : c.membershipStatus === "ADVISOR"
                                  ? t("Cố vấn nghiên cứu")
                                  : c.membershipStatus === "OWNER"
                                    ? t("Trưởng nhóm")
                                    : t("Thành viên")}
                            </Badge>
                            {isAuthor && (
                              <Badge variant="default" className="text-[10px]">
                                {isVi ? "Đã chọn làm tác giả" : "Selected as author"}
                              </Badge>
                            )}
                            {isAck && (
                              <Badge variant="outline" className="text-[10px]">
                                {isVi ? "Đang ghi lời cảm ơn" : "Acknowledged"}
                              </Badge>
                            )}
                          </div>

                          {isEditing && (
                            <div className="flex flex-wrap items-center gap-1.5">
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
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                          <span>{c.sources.map(source => t(source)).join(", ")}</span>
                          {c.creditRoles.length > 0 && (
                            <span>
                              · {isVi ? "CRediT cấp dự án: " : "Project CRediT: "}
                              {c.creditRoles.map(role => (isVi ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name)).join(", ")}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {canWrite && !check.viewerCanManage && !check.sealed && (
              <p className="rounded-lg border border-border/80 bg-muted/35 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                {isVi
                  ? "Chỉ trưởng nhóm (chủ dự án) mới có quyền lập hoặc chỉnh sửa danh sách tác giả. Bạn có thể kiểm tra thông tin và bấm Xác nhận, Yêu cầu làm rõ hoặc Phản đối ở phần bên dưới."
                  : "Only the project owner can create or edit the author declaration. Review the entries below and confirm, request clarification, or raise a dispute."}
              </p>
            )}
            <AttributionAuthorFields authors={proposedAuthors} onAuthors={values => { setProposedAuthors(values); setDirty(true); }} acknowledgements={acks} onAcknowledgements={values => { setAcks(values); setDirty(true); }} policy={policy} onPolicy={value => { setPolicy(value); setDirty(true); }} disabled={!isEditing || saveMutation.isPending || decideMutation.isPending} />
            {isEditing && (
              <section
                aria-label={isVi ? "Trước khi lưu" : "Before saving"}
                className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{isVi ? "Trước khi lưu" : "Before saving"}</h4>
                  <span className="text-xs text-muted-foreground">
                    {isVi
                      ? `${[stepContributorsOk, stepDetailsOk, stepLatexOk].filter(Boolean).length}/3 mục đã xong`
                      : `${[stepContributorsOk, stepDetailsOk, stepLatexOk].filter(Boolean).length}/3 done`}
                  </span>
                </div>
                <ol className="space-y-2.5 text-xs">
                  <ChecklistStep
                    ok={stepContributorsOk}
                    index={1}
                    title={isVi ? "Rà soát từng người đóng góp trong phạm vi" : "Review every detected contributor"}
                    details={[
                      ...(unclassifiedContributors.length
                        ? [isVi
                            ? `Chưa chọn Tác giả / Lời cảm ơn / Loại cho: ${unclassifiedContributors.map(c => c.name).join(", ")}`
                            : `Choose Author / Acknowledge / Omit for: ${unclassifiedContributors.map(c => c.name).join(", ")}`]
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
                    index={2}
                    title={isVi ? "Điền đủ thông tin tác giả & lời cảm ơn" : "Complete author & acknowledgment details"}
                    details={[
                      ...(proposedAuthors.length === 0 ? [isVi ? "Chưa có tác giả nào." : "No authors yet."] : []),
                      ...(authorsMissingInfo.length
                        ? [isVi
                            ? `Thiếu Tên công bố / Email / Đơn vị: ${authorsMissingInfo.map(a => nameOfUser(a.userId)).join(", ")}`
                            : `Missing display name / email / affiliation: ${authorsMissingInfo.map(a => nameOfUser(a.userId)).join(", ")}`]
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
                    index={3}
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
                          ? "Thay đổi khai báo hoặc thông tin tác giả sẽ yêu cầu từng người xác nhận lại. Lý do sửa đổi được lưu trong dự án."
                          : "Changes to the declaration or author details require renewed confirmation. The reason is saved in the project.")
                      : (isVi
                          ? "Nếu chỉ cập nhật lý do nội bộ, các xác nhận hiện có vẫn được giữ nguyên."
                          : "Internal rationale edits retain existing confirmations.")
                    : (isVi
                        ? "Sau khi lưu, mỗi người có thể xem và xác nhận phần khai báo của mình."
                        : "After saving, each person can review and confirm their own attribution.")}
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
            <CreditStatement key={check.checkId} projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} enabled={!dirty && check.readyForInternalSubmission} />
            {/* Section 3: Author Decision & Dispute Action */}
            {check.viewerCanDecide && (() => {
              const viewerLatestDecision = check.decisions.filter(d => d.userId === check.viewerId).at(-1);
              const alreadyConfirmed = viewerLatestDecision?.decision === "CONFIRM";
              const viewerHasOpenChallenge = Boolean(viewerLatestDecision && viewerLatestDecision.decision !== "CONFIRM");
              const viewerIsDirectlyListed = !check.viewerId
                ? true
                : check.proposedAuthors.some(a => a.userId === check.viewerId) ||
                  check.acknowledgements.some(a => a.userId === check.viewerId) ||
                  check.omittedContributors.some(o => o.userId === check.viewerId) ||
                  check.detectedContributors.some(c => c.userId === check.viewerId);
              const canConfirmOwnAttribution = viewerIsDirectlyListed || viewerHasOpenChallenge;
              return (
              <section className="space-y-3 border rounded-lg p-4 bg-muted/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold">{t("Your Attribution Decision")}</h4>
                  {alreadyConfirmed && (
                    <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200">
                      <CheckCircle2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      {isVi ? "Bạn đã xác nhận" : "Confirmed"}
                    </Badge>
                  )}
                </div>

                {alreadyConfirmed ? (
                  <div className="space-y-3">
                    <p className="text-xs text-emerald-800 dark:text-emerald-300">
                      {isVi
                        ? `Bạn đã xác nhận quyền tác giả của mình cho phiên bản khai báo #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}). Nếu khai báo có thay đổi quan trọng, bạn sẽ được yêu cầu xác nhận lại.`
                        : `You have confirmed your attribution for declaration #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}). Material changes require a new confirmation.`}
                    </p>
                    <details className="text-xs">
                      <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                        {isVi ? "Thay đổi quyết định / Gửi yêu cầu làm rõ hoặc phản đối" : "Change decision / Request clarification or raise dispute"}
                      </summary>
                      <div className="mt-2.5 space-y-2">
                        <textarea
                          id="attribution-decision-note"
                          className="w-full text-xs p-2.5 rounded-md border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          rows={2}
                          placeholder={
                            isVi
                              ? "Nhập nội dung cần làm rõ hoặc lý do phản đối (bắt buộc tối thiểu 3 ký tự)…"
                              : "Enter clarification request or dispute reason (min 3 characters required)…"
                          }
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={dirty || decideMutation.isPending}
                            onClick={() => {
                              if (decisionNote.trim().length < 3) {
                                toast.error(
                                  isVi
                                    ? "Vui lòng nhập nội dung cần làm rõ (tối thiểu 3 ký tự) vào ô ghi chú phía trên."
                                    : "Please enter what needs clarification (at least 3 characters) in the note box above.",
                                );
                                document.getElementById("attribution-decision-note")?.focus();
                                return;
                              }
                              decideMutation.mutate({ decision: "CLARIFY", note: decisionNote.trim() });
                            }}
                          >
                            {t("Request Clarification")}
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={dirty || decideMutation.isPending}
                            onClick={() => {
                              if (decisionNote.trim().length < 3) {
                                toast.error(
                                  isVi
                                    ? "Vui lòng nhập lý do phản đối quyền tác giả (tối thiểu 3 ký tự) vào ô ghi chú phía trên."
                                    : "Please enter the reason for raising a dispute (at least 3 characters) in the note box above.",
                                );
                                document.getElementById("attribution-decision-note")?.focus();
                                return;
                              }
                              decideMutation.mutate({ decision: "DISPUTE", note: decisionNote.trim() });
                            }}
                          >
                            <AlertCircle className="h-4 w-4 mr-1.5" />
                            {t("Raise Attribution Dispute")}
                          </Button>
                        </div>
                      </div>
                    </details>
                  </div>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {!viewerIsDirectlyListed && !viewerHasOpenChallenge
                        ? (isVi
                            ? "Bạn hiện không có tên trong danh sách tác giả hoặc lời cảm ơn của phiên bản bản thảo này. Nếu bạn đã đóng góp cho nghiên cứu (kể cả công việc ngoài LaTeX như code, dữ liệu, thí nghiệm), hãy gửi Yêu cầu làm rõ hoặc Phản đối bên dưới."
                            : "You are not listed as an author or acknowledged contributor on this manuscript version. If you contributed to the work (including code, data, or experiments outside LaTeX), submit a clarification request or dispute below.")
                        : t(
                            "Confirm your own authorship, order, roles and final snapshot under the selected publication policy. You do not approve for anyone else.",
                          )}
                    </p>

                    <div className="space-y-2">
                      {viewerAuthorEntry?.viewerCanAttachAuthenticatedOrcid && viewerAuthorEntry.viewerAuthenticatedOrcid && (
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
                      )}

                      <div className="space-y-1">
                        <textarea
                          id="attribution-decision-note"
                          className="w-full text-xs p-2.5 rounded-md border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          rows={2}
                          placeholder={
                            isVi
                              ? "Nhập nội dung cần làm rõ hoặc lý do phản đối (bắt buộc tối thiểu 3 ký tự khi Yêu cầu làm rõ / Phản đối; tuỳ chọn khi Xác nhận)…"
                              : "Enter clarification request or dispute reason (min 3 characters required for Clarify/Dispute; optional for Confirm)…"
                          }
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {canConfirmOwnAttribution && (
                          <Button
                            size="sm"
                            variant="default"
                            disabled={dirty || decideMutation.isPending}
                            onClick={() =>
                              decideMutation.mutate({
                                decision: "CONFIRM",
                                note: decisionNote.trim(),
                                ...(viewerAuthorEntry?.viewerCanAttachAuthenticatedOrcid
                                  ? { orcidSharingConsent: shareOwnOrcid }
                                  : {}),
                              })
                            }
                          >
                            <CheckCircle2 className="h-4 w-4 mr-1.5" />
                            {t("Confirm My Attribution")}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={dirty || decideMutation.isPending}
                          onClick={() => {
                            if (decisionNote.trim().length < 3) {
                              toast.error(
                                isVi
                                  ? "Vui lòng nhập nội dung cần làm rõ (tối thiểu 3 ký tự) vào ô ghi chú phía trên."
                                  : "Please enter what needs clarification (at least 3 characters) in the note box above.",
                              );
                              document.getElementById("attribution-decision-note")?.focus();
                              return;
                            }
                            decideMutation.mutate({ decision: "CLARIFY", note: decisionNote.trim() });
                          }}
                        >
                          {t("Request Clarification")}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={dirty || decideMutation.isPending}
                          onClick={() => {
                            if (decisionNote.trim().length < 3) {
                              toast.error(
                                isVi
                                  ? "Vui lòng nhập lý do phản đối quyền tác giả (tối thiểu 3 ký tự) vào ô ghi chú phía trên."
                                  : "Please enter the reason for raising a dispute (at least 3 characters) in the note box above.",
                              );
                              document.getElementById("attribution-decision-note")?.focus();
                              return;
                            }
                            decideMutation.mutate({ decision: "DISPUTE", note: decisionNote.trim() });
                          }}
                        >
                          <AlertCircle className="h-4 w-4 mr-1.5" />
                          {t("Raise Attribution Dispute")}
                        </Button>
                      </div>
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
    </div>
  );

  if (inline) {
    return (
      <section data-no-i18n className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-5">
        {(snapshotLabel || check?.snapshotLabel) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3 text-xs text-muted-foreground">
            <span>
              {t("Snapshot")}: <strong className="text-foreground">{snapshotLabel || check?.snapshotLabel}</strong> · {t("Revision")} #{sourceVersion || check?.sourceVersion}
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
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto space-y-6" closeLabel={t("Close")} data-no-i18n>
        <DialogHeader className="space-y-1 pr-10 text-left">
          <div className="flex min-w-0 items-start gap-2">
            <ShieldCheck className="h-5 w-5 shrink-0 text-primary" />
            <DialogTitle className="min-w-0 leading-snug">{t("Manuscript Attribution Check")}</DialogTitle>
          </div>
          <DialogDescription>
            {t("Snapshot")}: <strong>{snapshotLabel || check?.snapshotLabel}</strong> · {t("Revision")} #{sourceVersion || check?.sourceVersion}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
