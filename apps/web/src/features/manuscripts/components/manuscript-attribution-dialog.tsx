import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShieldCheck,
  AlertTriangle,
  Users,
  AlertCircle,
  Info,
  CheckCircle2,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { AttributionAuthorFields } from "./attribution-author-fields";
import { useUnsavedWorkspace } from "@/features/projects/components/workspace-common";
import { CreditStatement } from "./credit-statement";
import { AttributionReviewDocument } from "./attribution-review-document";
import { attributionReadinessItems } from "./attribution-readiness";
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
  const [acks, setAcks] = useState<ProposedManuscriptAcknowledgement[]>([]);
  const [policy, setPolicy] = useState<ManuscriptPublicationPolicy>({ name: "Team publication policy", version: "1", requireAcknowledgementPermission: true });
  const [decisionNote, setDecisionNote] = useState("");
  useUnsavedWorkspace(inline && (dirty || Boolean(decisionNote.trim())));
  useEffect(() => { setDirty(false); }, [snapshotId]);

  useEffect(() => {
    if (check && !dirty) {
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
  }, [check, dirty]);

  const saveMutation = useMutation({
    mutationFn: (input: SaveManuscriptAttributionInput) =>
      manuscriptsApi.saveAttributionCheck(projectId, manuscriptId, snapshotId, input),
    onSuccess: (updated) => {
      setDirty(false);
      queryClient.setQueryData(queryKey, updated);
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

  const decideMutation = useMutation({
    mutationFn: (data: { decision: "CONFIRM" | "CLARIFY" | "DISPUTE"; note?: string; orcidSharingConsent?: boolean }) =>
      manuscriptsApi.decideAttributionCheck(projectId, manuscriptId, check!.checkId!, { ...data, expectedVersion: check!.version, expectedDecisionId: check!.decisions.filter(d => d.userId === check!.viewerId).at(-1)?.id ?? null }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKey, updated);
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
    const sourceLabels = detected.sources.map(s => t(s)).filter(Boolean);
    const parts: string[] = [];
    if (sourceLabels.length > 0) {
      parts.push(
        isVi
          ? `Ghi nhận từ dự án: ${sourceLabels.join(", ")}`
          : `Recorded project evidence: ${sourceLabels.join(", ")}`,
      );
    }
    if (detected.retainedWords > 0) {
      parts.push(
        isVi
          ? `~${detected.retainedWords} từ trong mã nguồn bản thảo`
          : `~${detected.retainedWords} words retained in source`,
      );
    }
    return {
      creditRoles: [...roles],
      summary: parts.join(" · "),
    };
  };

  const setContributorAsAuthor = (userId: string) => {
    setDirty(true);
    setAcks(prev => prev.filter(a => a.userId !== userId));
    setOmittedContributors((prev) => prev.filter((o) => o.userId !== userId));
    setProposedAuthors((prev) => {
      if (prev.some((a) => a.userId === userId)) return prev;
      const detected = check?.detectedContributors.find(c => c.userId === userId);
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

  const setContributorAsOmitted = (userId: string) => {
    setDirty(true);
    setAcks(prev => prev.filter(a => a.userId !== userId));
    setProposedAuthors((prev) => prev.filter((a) => a.userId !== userId).map((a, i) => ({ ...a, order: i + 1 })));
    setOmittedContributors((prev) => {
      if (prev.some((o) => o.userId === userId)) return prev;
      return [...prev, { userId, justification: "" }];
    });
  };

  const handleSaveDeclaration = (confirmOwnAttribution = false) => {
    if (actionLock.current) return; actionLock.current = true;
    saveMutation.mutate({
      expectedVersion: check!.version,
      ...(confirmOwnAttribution ? { confirmOwnAttribution } : {}),
      publicationPolicy: policy,
      proposedAuthors,
      omittedContributors,
      acknowledgements: acks,
      acknowledgementText: check?.acknowledgementText || "",
    }, { onSettled: () => { actionLock.current = false; } });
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

            {/* Blocking reasons alert */}
            {check.blockingReasons.length > 0 && (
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
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs bg-background"
                      onClick={() => {
                        const names = proposedAuthors
                          .map(a => a.displayName?.trim() || check.detectedContributors.find(c => c.userId === a.userId)?.name || "")
                          .filter(Boolean);
                        const snippet = `\\author{${names.join(" \\and ")}}`;
                        void navigator.clipboard?.writeText(snippet).then(
                          () => toast.success(isVi ? `Đã sao chép: ${snippet}` : `Copied: ${snippet}`),
                          () => toast.info(snippet),
                        );
                      }}
                    >
                      {isVi ? "Sao chép lệnh \\author{...} cho LaTeX" : "Copy LaTeX \\author{...} command"}
                    </Button>
                  )}
                  {proposedAuthors.some(a => !a.email?.trim() || !a.affiliation?.trim()) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs bg-background"
                      onClick={() => {
                        setDirty(true);
                        let filledCount = 0;
                        setProposedAuthors(prev =>
                          prev.map((a, idx) => {
                            const detected = check.detectedContributors.find(c => c.userId === a.userId);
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
                            ? (isVi ? "Đã tự điền Email / Đơn vị từ hồ sơ tài khoản. Hãy kiểm tra và bấm Lưu khai báo." : "Filled Email / Affiliation from account profiles. Review and save.")
                            : (isVi ? "Hồ sơ tài khoản chưa có sẵn Đơn vị — vui lòng nhập thủ công vào ô Đơn vị của tác giả." : "Account profiles have no saved affiliation yet — please enter affiliation manually."),
                        );
                      }}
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

                        {canWrite && check.viewerCanManage && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 text-xs px-2.5"
                              variant={isAuthor ? "default" : "outline"}
                              onClick={() => setContributorAsAuthor(c.userId)}
                            >
                              {t("Declare Author")}
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => {
                              setDirty(true);
                              setProposedAuthors(values => values.filter(author => author.userId !== c.userId).map((author, index) => ({ ...author, order: index + 1 })));
                              setOmittedContributors(values => values.filter(person => person.userId !== c.userId));
                              const prefill = buildPrefillFromDetected(c);
                              setAcks(values => values.some(person => person.userId === c.userId) ? values : [...values, { userId: c.userId, name: c.name, contributionSummary: prefill.summary, creditRoles: prefill.creditRoles }]);
                            }}>{t("Acknowledge contributor")}</Button>
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 text-xs px-2.5"
                              variant={isOmitted ? "secondary" : "ghost"}
                              onClick={() => setContributorAsOmitted(c.userId)}
                            >
                              {t("Omit with Justification")}
                            </Button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span>{t("Evidence sources")}:</span>
                        <span>{c.sources.map(source => t(source)).join(", ") || t("Recorded activity")}</span>
                      </div>

                      {/* If omitted, show justification input */}
                      {isOmitted && canWrite && check.viewerCanManage && (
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
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {canWrite && !check.viewerCanManage && !check.sealed && (
              <p className="rounded-lg border border-border/80 bg-muted/35 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
                {t("Only the project owner can create or edit the author declaration. Review the entries below and confirm, request clarification, or raise a dispute.")}
              </p>
            )}
            <AttributionAuthorFields authors={proposedAuthors} onAuthors={values => { setProposedAuthors(values); setDirty(true); }} acknowledgements={acks} onAcknowledgements={values => { setAcks(values); setDirty(true); }} policy={policy} onPolicy={value => { setPolicy(value); setDirty(true); }} disabled={!canWrite || !check.viewerCanManage || saveMutation.isPending || decideMutation.isPending} />
            {canWrite && check.viewerCanManage && (
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={!dirty || saveMutation.isPending} onClick={() => handleSaveDeclaration()}>{t("Save Attribution Declaration")}</Button>
                {(proposedAuthors.some(author => author.userId === check.viewerId) || acks.some(entry => entry.userId === check.viewerId)) && (
                  <Button variant="outline" disabled={!dirty || saveMutation.isPending} onClick={() => handleSaveDeclaration(true)}>
                    {t("Save and confirm my attribution")}
                  </Button>
                )}
              </div>
            )}
            {dirty && <p role="status" className="text-sm text-muted-foreground">{isVi ? "Lưu thay đổi trước khi xác nhận hoặc gửi phản biện. Thay đổi quan trọng cần từng người xác nhận lại." : "Save before confirming or requesting review. Material changes require new individual approvals."}</p>}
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
                        ? `Bạn đã xác nhận quyền tác giả của mình cho phiên bản khai báo #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}). Không cần bấm xác nhận lại trừ khi danh sách tác giả thay đổi.`
                        : `You have confirmed your attribution for declaration #${check.version} (${new Date(viewerLatestDecision.createdAt).toLocaleString()}). No further confirmation is needed unless the declaration changes.`}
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
                      {t(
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

            {canWrite && check.canRequestIndependentReview && !check.sealed && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p className="max-w-prose text-xs text-muted-foreground">
                  {ready
                    ? (isVi ? "Đã đủ xác nhận. Phiên bản sẽ được chốt khi gửi phản biện." : "Confirmations complete. Sending the request finalizes this version.")
                    : (isVi ? "Hoàn tất xác nhận tác giả và giải quyết các mục còn thiếu trước khi gửi." : "Complete author confirmations and resolve outstanding issues before sending.")}
                </p>
                <Button size="sm" disabled={!ready || dirty || saveMutation.isPending || decideMutation.isPending} onClick={() => setRequestOpen(true)}>
                  <Send className="mr-1.5 h-4 w-4" />{isVi ? "Gửi phản biện độc lập" : "Request independent review"}
                </Button>
              </div>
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
