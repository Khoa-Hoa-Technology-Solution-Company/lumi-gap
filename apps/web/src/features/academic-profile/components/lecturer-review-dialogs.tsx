import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Lock, ShieldCheck, XCircle } from "lucide-react";
import type {
  LecturerApprovalAssessment,
  LecturerApprovalPolicyResult,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/utils/cn";

const inputBase =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

export interface ApproveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isVi: boolean;
  applicantName: string;
  institutionName: string;
  positionTitle: string;
  officialSources: Array<{ id: string; label: string; reference?: string }>;
  isInstitutionalEmailMethod: boolean;
  mailboxCheckFailed: boolean;
  institutionalEmail: string;
  applicantLink: LecturerApprovalAssessment["applicantLink"];
  onApplicantLinkChange: (value: LecturerApprovalAssessment["applicantLink"]) => void;
  linkageReference: string;
  onLinkageReferenceChange: (value: string) => void;
  linkageSourceId: string | undefined;
  onLinkageSourceIdChange: (value: string | undefined) => void;
  applicantMessage: string;
  note: string;
  existingLinkageEvidence: NonNullable<LecturerApprovalPolicyResult["existingLinkageEvidence"]>;
  gate1Eligible: boolean;
  approveEligible: boolean;
  policySyncing: boolean;
  policyError: boolean;
  onRetryPolicy: () => void;
  remainingBlockerMessages: string[];
  submitError: string;
  isSubmitting: boolean;
  onConfirmApprove: () => void;
}

export function LecturerApproveDialog({
  open,
  onOpenChange,
  isVi,
  applicantName,
  institutionName,
  positionTitle,
  officialSources,
  isInstitutionalEmailMethod,
  mailboxCheckFailed,
  institutionalEmail,
  applicantLink,
  onApplicantLinkChange,
  linkageReference,
  onLinkageReferenceChange,
  linkageSourceId,
  onLinkageSourceIdChange,
  applicantMessage,
  note,
  existingLinkageEvidence,
  gate1Eligible,
  approveEligible,
  policySyncing,
  policyError,
  onRetryPolicy,
  remainingBlockerMessages,
  submitError,
  isSubmitting,
  onConfirmApprove,
}: ApproveDialogProps) {
  const L = useCallback((vi: string, en: string) => (isVi ? vi : en), [isVi]);
  const [editLinkage, setEditLinkage] = useState(false);
  const showLinkageFields = editLinkage || (applicantLink === "EXISTING_TRUSTED_EVIDENCE" ? !linkageSourceId : !linkageReference.trim());
  const canConfirm = gate1Eligible && approveEligible && !policySyncing && !policyError && !isSubmitting;

  return (
    <Dialog open={open} onOpenChange={next => { if (!isSubmitting) onOpenChange(next); }}>
      <DialogContent
        data-no-i18n
        data-verification-dialog="approve"
        className="max-w-lg max-h-[90dvh] flex flex-col gap-0 overflow-hidden bg-background p-0"
      >
        <div className="border-b border-border px-6 py-4 pr-12">
          <DialogTitle className="text-base font-semibold text-foreground">
            {L("Xác nhận phê duyệt", "Confirm approval")}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {L(
              "Xem lại hồ sơ và căn cứ trước khi xác nhận. Phê duyệt không tự động bật nhận hướng dẫn.",
              "Review the applicant and evidence before confirming. Approval does not enable mentoring availability.",
            )}
          </DialogDescription>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {/* Gate 1 invalidated while dialog open */}
          {!gate1Eligible && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                {L(
                  "Điều kiện xét duyệt đã thay đổi hoặc chưa đạt. Đóng hộp thoại để kiểm tra lại hồ sơ; nội dung căn cứ bạn đã nhập vẫn được giữ lại.",
                  "Verification conditions changed or are no longer met. Close this dialog to re-check the dossier; your drafted basis is preserved.",
                )}
              </p>
            </div>
          )}

          {policyError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <span>{L("Không thể kiểm tra điều kiện phê duyệt từ máy chủ.", "Could not check approval eligibility.")}</span>
              <button type="button" className="font-semibold underline" onClick={onRetryPolicy}>
                {L("Thử lại", "Retry")}
              </button>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm" data-approval-summary>
            <dt className="text-muted-foreground">{L("Người nộp", "Applicant")}</dt>
            <dd className="break-words font-semibold">{applicantName}</dd>
            <dt className="text-muted-foreground">{L("Đơn vị", "Institution")}</dt>
            <dd className="break-words">{institutionName}</dd>
            <dt className="text-muted-foreground">{L("Chức danh", "Position")}</dt>
            <dd className="break-words">{positionTitle}</dd>
          </dl>

          <section className="space-y-2" aria-label={L("Minh chứng đã đối chiếu", "Reviewed evidence")}>
            <h3 className="text-sm font-medium">{L("Minh chứng đã đối chiếu", "Reviewed evidence")}</h3>
            <ul className="space-y-2 text-sm">
              {officialSources.map(source => (
                <li key={source.id} className="min-w-0" data-approval-source={source.id}>
                  {source.reference ? (
                    <a href={source.reference} target="_blank" rel="noopener noreferrer" className="break-words text-primary underline-offset-4 hover:underline">
                      {source.label}
                      <span className="mt-0.5 block break-all text-xs text-muted-foreground">{source.reference}</span>
                    </a>
                  ) : <span className="break-words">{source.label}</span>}
                </li>
              ))}
            </ul>
          </section>

          {isInstitutionalEmailMethod && !mailboxCheckFailed ? (
            <p className="flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              {L(`Đã liên kết qua email tổ chức đã xác minh (${institutionalEmail}).`, `Linked via verified institutional email (${institutionalEmail}).`)}
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">{L("Căn cứ đối chiếu danh tính", "Identity evidence")}</h3>
                {!showLinkageFields && (
                  <button type="button" disabled={isSubmitting} className="text-xs text-primary hover:underline" onClick={() => setEditLinkage(true)}>
                    {L("Thay đổi", "Change")}
                  </button>
                )}
              </div>
              {showLinkageFields ? (
                <>
                  <select
                    aria-label={L("Cách xác nhận danh tính", "Identity linkage method")}
                    className={inputBase}
                    disabled={isSubmitting}
                    value={applicantLink}
                    onChange={e => { setEditLinkage(true); onApplicantLinkChange(e.target.value as LecturerApprovalAssessment["applicantLink"]); }}
                  >
                    {existingLinkageEvidence.length > 0 && <option value="EXISTING_TRUSTED_EVIDENCE">{L("Minh chứng tin cậy đã lưu", "Existing trusted evidence")}</option>}
                    <option value="TRUSTED_INSTITUTION_RECORD">{L("Hồ sơ chính thức của đơn vị", "Official institutional profile")}</option>
                    <option value="INSTITUTION_CONTACT">{L("Email xác nhận từ đơn vị", "Official institutional contact email")}</option>
                  </select>
                  {applicantLink === "EXISTING_TRUSTED_EVIDENCE" ? (
                    <select
                      aria-label={L("Chọn bản ghi đã đối chiếu", "Select existing trusted record")}
                      className={inputBase}
                      disabled={isSubmitting}
                      value={linkageSourceId ?? ""}
                      onChange={e => onLinkageSourceIdChange(e.target.value || undefined)}
                    >
                      <option value="">{L("Chọn bản ghi…", "Choose record…")}</option>
                      {existingLinkageEvidence.map(source => <option key={source.id} value={source.id}>
                        {source.type === "TRUSTED_SSO_FACULTY" ? L("Định danh giảng viên qua SSO đơn vị", "Institution faculty SSO identity")
                          : source.type === "INSTITUTION_EMPLOYMENT_API" ? L("Hồ sơ công tác từ đơn vị", "Institution employment record")
                            : L("Đối chiếu đã được admin xác nhận", "Previously admin-validated linkage")}
                      </option>)}
                    </select>
                  ) : (
                    <input
                      aria-label={L("Nguồn đối chiếu danh tính", "Identity evidence reference")}
                      type="text"
                      className={inputBase}
                      disabled={isSubmitting}
                      maxLength={500}
                      value={linkageReference}
                      onChange={e => { setEditLinkage(true); onLinkageReferenceChange(e.target.value); }}
                      placeholder={applicantLink === "INSTITUTION_CONTACT" ? "hr@university.edu" : "https://staff.university.edu/..."}
                    />
                  )}
                </>
              ) : (
                <p className="break-all text-xs text-muted-foreground">
                  {applicantLink === "EXISTING_TRUSTED_EVIDENCE"
                    ? L("Sử dụng minh chứng tin cậy đã lưu của tài khoản.", "Reusing existing trusted account evidence.")
                    : officialSources.some(source => source.reference === linkageReference)
                      ? L("Theo nguồn chính thức đã chọn ở trên.", "Using the official source selected above.")
                      : linkageReference}
                </p>
              )}
            </div>
          )}

          {applicantMessage.trim() && (
            <div className="space-y-1" data-verification-dialog-field="applicant-message">
              <h3 className="text-xs font-medium text-muted-foreground">{L("Lời nhắn gửi giảng viên", "Message to lecturer")}</h3>
              <p className="whitespace-pre-wrap break-words text-sm">{applicantMessage}</p>
            </div>
          )}
          {note.trim() && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{L("Ghi chú nội bộ: ", "Internal note: ")}{note}</p>}

          {/* Gate 2 live blockers */}
          {gate1Eligible && !policyError && !policySyncing && remainingBlockerMessages.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-300 space-y-1">
              <p className="font-semibold">{L("Cần hoàn thiện trước khi xác nhận:", "Complete before confirming:")}</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {remainingBlockerMessages.map(msg => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            </div>
          )}


        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/15 px-6 py-3.5">
          <span className="text-xs text-muted-foreground">
            {policySyncing
              ? L("Đang kiểm tra điều kiện…", "Checking eligibility…")
              : canConfirm
                ? L("Sẵn sàng phê duyệt.", "Ready to approve.")
                : ""}
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
              {L("Hủy", "Cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={canConfirm ? "default" : "secondary"}
              disabled={!canConfirm}
              onClick={onConfirmApprove}
              className={cn(
                "gap-1.5 rounded-full px-4",
                canConfirm
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-border bg-muted text-muted-foreground opacity-90",
              )}
            >
              {canConfirm ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isSubmitting ? L("Đang lưu…", "Saving…") : L("Xác nhận phê duyệt", "Confirm approval")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LecturerFeedbackDialog({
  mode,
  open,
  onOpenChange,
  isVi,
  reason,
  onReasonChange,
  note,
  onNoteChange,
  submitError,
  isSubmitting,
  onSubmit,
}: {
  mode: "more_info" | "reject";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isVi: boolean;
  reason: string;
  onReasonChange: (value: string) => void;
  note: string;
  onNoteChange: (value: string) => void;
  submitError: string;
  isSubmitting: boolean;
  onSubmit: () => void;
}) {
  const L = useCallback((vi: string, en: string) => (isVi ? vi : en), [isVi]);
  const [rejectConfirmed, setRejectConfirmed] = useState(false);

  useEffect(() => {
    if (!open) setRejectConfirmed(false);
  }, [open, mode]);

  const isReject = mode === "reject";
  const reasonValid = reason.trim().length >= 10;
  const canSubmit = !isSubmitting && reasonValid && (!isReject || rejectConfirmed);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-no-i18n
        data-verification-dialog={mode}
        className="max-w-lg space-y-4 bg-background"
      >
        <div className="pr-8">
          <DialogTitle className="text-base font-semibold text-foreground">
            {isReject
              ? L("Từ chối yêu cầu xác minh", "Reject verification request")
              : L("Yêu cầu bổ sung minh chứng", "Request additional information")}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {isReject
              ? L(
                  "Giải thích khách quan tiêu chí chưa đáp ứng theo minh chứng hiện có mà không quy kết gian lận. Tài khoản vẫn sử dụng công cụ nghiên cứu bình thường.",
                  "Explain objectively which requirement is not met without accusing fraud. Ordinary research features remain available.",
                )
              : L(
                  "Nêu rõ tài liệu hoặc thông tin cần cập nhật. Hệ thống sẽ gửi email và thông báo kèm nội dung này tới giảng viên để bổ sung phiên bản mới.",
                  "Specify which document or detail is needed. LumiGap will email and notify the lecturer with this message so they can submit an updated revision.",
                )}
          </DialogDescription>
        </div>

        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/8 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-foreground">
            {isReject
              ? L("Lý do từ chối gửi người nộp *", "Rejection reason sent to applicant *")
              : L("Nội dung cần bổ sung gửi người nộp *", "Feedback sent to applicant *")}
          </span>
          <textarea
            rows={4}
            maxLength={1000}
            className={inputBase}
            value={reason}
            onChange={e => onReasonChange(e.target.value)}
            placeholder={
              isReject
                ? L("Nêu rõ lý do chưa thể xác minh (tối thiểu 10 ký tự)…", "State clear objective reason (at least 10 characters)…")
                : L("Nêu rõ minh chứng hoặc thông tin cần bổ sung (tối thiểu 10 ký tự)…", "Specify required evidence or clarification (at least 10 characters)…")
            }
          />
          {!reasonValid && reason.length > 0 && (
            <span className="text-[11px] text-muted-foreground">
              {L("Nhập tối thiểu 10 ký tự.", "Enter at least 10 characters.")}
            </span>
          )}
        </label>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-muted-foreground">
            {L("Ghi chú nội bộ (tùy chọn)", "Internal note (optional)")}
          </span>
          <textarea
            rows={2}
            maxLength={1000}
            className={inputBase}
            value={note}
            onChange={e => onNoteChange(e.target.value)}
            placeholder={L("Chỉ hiển thị cho quản trị viên…", "Visible to administrators only…")}
          />
        </label>

        {isReject && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-2.5 text-xs text-foreground">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-rose-600"
              checked={rejectConfirmed}
              onChange={e => setRejectConfirmed(e.target.checked)}
            />
            <span>
              {L(
                "Tôi xác nhận từ chối yêu cầu xác minh giảng viên này với lý do nêu trên.",
                "I confirm rejecting this Lecturer verification request with the stated reason.",
              )}
            </span>
          </label>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="ghost" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
            {L("Hủy", "Cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={isReject ? "destructive" : "default"}
            disabled={!canSubmit}
            onClick={onSubmit}
            className="gap-1.5"
          >
            {isReject && <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
            {isSubmitting
              ? L("Đang gửi…", "Submitting…")
              : isReject
                ? L("Xác nhận từ chối", "Confirm rejection")
                : L("Gửi yêu cầu bổ sung", "Send request")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
