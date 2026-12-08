import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  MessageSquare,
  MoreHorizontal,
  Plus,
} from "lucide-react";
import type { PersonalContributionRecord } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ContributionEvidenceList } from "./contribution-evidence-list";
import {
  acknowledgementScopeLabel,
  confirmationScopeLabel,
  decisionLabel,
  formatCreditRole,
  formatExactDateTime,
  formatShortDate,
  historyActionLabel,
  isConfirmedRecord,
  membershipLabel,
  publicationStatusLabel,
  recordKindLabel,
  reviewAssessmentLabel,
  sourceKindLabel,
  statusMeta,
} from "./personal-contribution-helpers";

export interface ContributionDetailDrawerProps {
  record: PersonalContributionRecord | null;
  language: string;
  canSupplementProject: boolean;
  reviewPending: boolean;
  onClose: () => void;
  onRespondWork: (payload: {
    projectId: string;
    recordId: string;
    version: number;
    decision: "ACKNOWLEDGE" | "NEEDS_CHANGES" | "INSUFFICIENT_INFORMATION";
    note: string;
  }) => void;
  onOpenReviewRequest: (record: PersonalContributionRecord) => void;
  onSupplementRecord: (record: PersonalContributionRecord) => void;
}

export function ContributionDetailDrawer({
  record,
  language,
  canSupplementProject,
  reviewPending,
  onClose,
  onRespondWork,
  onOpenReviewRequest,
  onSupplementRecord,
}: ContributionDetailDrawerProps) {
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [reviewNote, setReviewNote] = useState("");
  const isVi = language === "vi";

  useEffect(() => {
    setMoreActionsOpen(false);
    setReviewNote("");
  }, [record?.id, record?.version]);

  const handleClose = () => {
    setMoreActionsOpen(false);
    setReviewNote("");
    onClose();
  };

  return (
    <Sheet open={Boolean(record)} onOpenChange={open => !open && handleClose()}>
      <SheetContent
        className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl focus:outline-none"
        data-no-i18n
      >
        {record
          ? (() => {
              const st = statusMeta(record, language);
              const StIcon = st.Icon;
              const isConfirmed = isConfirmedRecord(record);
              const exactReviewHref =
                record.evidenceSources.find(
                  ev => ev.accessible && ev.destinationKind === "EXACT_REVIEW" && ev.href,
                )?.href ??
                record.evidenceSources.find(ev => ev.accessible && ev.href)?.href ??
                null;

              const workspaceHref =
                record.membershipStatus === "ADVISOR"
                  ? `/mentor-workspace?view=project&projectId=${encodeURIComponent(record.projectId)}&tab=contributions`
                  : record.manuscriptContext?.manuscriptId
                    ? `/projects/${encodeURIComponent(record.projectId)}?tab=manuscripts`
                    : `/projects/${encodeURIComponent(record.projectId)}?tab=contributions`;

              const canSupplementThis =
                canSupplementProject &&
                !record.projectDeleted &&
                record.projectStatus !== "ARCHIVED" &&
                (record.recordKind === "ADVISOR_FEEDBACK" ||
                  record.recordKind === "SYSTEM_ACTIVITY");

              const pubLabel = publicationStatusLabel(
                record.manuscriptContext?.publicationStatus,
                language,
              );

              return (
                <>
                  {/* 1. Header */}
                  <div className="pcp-drawer-header">
                    <p className="pcp-drawer-eyebrow">
                      {recordKindLabel(record.recordKind, isVi)}
                    </p>
                    <SheetTitle className="text-lg font-semibold leading-snug text-foreground">
                      {record.title}
                    </SheetTitle>
                    <SheetDescription asChild>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
                        <span className="pcp-status-pill" data-tone={st.tone}>
                          <StIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{st.label}</span>
                        </span>
                        <span className="font-medium text-foreground/85">{record.projectTitle}</span>
                        <span aria-hidden="true">·</span>
                        <time className="tabular-nums" dateTime={record.workDate}>
                          {formatShortDate(record.workDate, isVi)}
                        </time>
                      </div>
                    </SheetDescription>
                  </div>

                  {/* Scrollable structured dossier body */}
                  <div className="pcp-drawer-scroll">
                    <div className="pcp-drawer-body">
                      {/* 2. Work performed — type-specific sections with zero duplication */}
                      <section className="pcp-drawer-section">
                        {record.recordKind === "ACADEMIC_REVIEW" && record.reviewContext ? (
                          <div className="space-y-3">
                            <div className="flex items-center gap-1.5">
                              <ClipboardCheck
                                className="h-4 w-4 text-primary shrink-0"
                                aria-hidden="true"
                              />
                              <span className="pcp-drawer-label">
                                {isVi
                                  ? "Chi tiết vòng phản biện học thuật"
                                  : "Academic review round details"}
                              </span>
                            </div>

                            <dl className="pcp-meta-grid">
                              <div>
                                <dt>{isVi ? "Bản thảo" : "Manuscript"}</dt>
                                <dd>
                                  {record.manuscriptContext?.title ??
                                    (isVi ? "Bản thảo nghiên cứu" : "Research manuscript")}
                                </dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Vòng phản biện" : "Review round"}</dt>
                                <dd className="tabular-nums">
                                  {isVi
                                    ? `Vòng ${record.reviewContext.roundNumber}`
                                    : `Round ${record.reviewContext.roundNumber}`}
                                  {record.reviewContext.revisionNumber
                                    ? ` · v${record.reviewContext.revisionNumber}`
                                    : ""}
                                </dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Ngày nộp phản biện" : "Submitted on"}</dt>
                                <dd className="tabular-nums">
                                  {formatShortDate(record.reviewContext.submittedAt, isVi)}
                                </dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Đánh giá học thuật nội bộ" : "Internal assessment"}</dt>
                                <dd>
                                  {reviewAssessmentLabel(
                                    record.reviewContext.overallAssessment,
                                    language,
                                  ) ??
                                    (isVi
                                      ? "Không ghi nhận kết luận phân loại"
                                      : "No categorical assessment recorded")}
                                </dd>
                              </div>
                              {record.reviewContext.weightedScore != null && <div>
                                <dt>{isVi ? "Điểm trọng số" : "Weighted score"}</dt>
                                <dd className="tabular-nums">{new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(record.reviewContext.weightedScore)}</dd>
                              </div>}
                            </dl>

                            {(record.reviewContext.overallComment || record.reviewContext.commentExcerpt) ? (
                              <div className="pcp-subblock">
                                <span className="pcp-subblock-label">
                                  {isVi ? "Nhận xét phản biện đã nộp" : "Submitted review feedback"}
                                </span>
                                <p className="pcp-prose">{record.reviewContext.overallComment || record.reviewContext.commentExcerpt}</p>
                              </div>
                            ) : null}

                            {record.reviewContext.keyStrengths ? (
                              <div className="pcp-subblock">
                                <span className="pcp-subblock-label">
                                  {isVi ? "Điểm mạnh ghi nhận" : "Key strengths"}
                                </span>
                                <p className="pcp-prose">{record.reviewContext.keyStrengths}</p>
                              </div>
                            ) : null}

                            {record.reviewContext.keyConcerns ? (
                              <div className="pcp-subblock">
                                <span className="pcp-subblock-label">
                                  {isVi ? "Điểm cần chỉnh sửa" : "Key concerns"}
                                </span>
                                <p className="pcp-prose">{record.reviewContext.keyConcerns}</p>
                              </div>
                            ) : null}

                            {pubLabel ? (
                              <p className="text-xs text-muted-foreground">
                                {isVi ? "Trạng thái bản thảo hiện tại: " : "Current manuscript status: "}
                                <span className="font-medium text-foreground">{pubLabel}</span>
                              </p>
                            ) : null}
                          </div>
                        ) : record.recordKind === "ADVISOR_FEEDBACK" ? (
                          <div className="space-y-3">
                            <span className="pcp-drawer-label">
                              {isVi ? "Nội dung hướng dẫn đã ghi nhận" : "Recorded advisory feedback"}
                            </span>
                            <p className="pcp-verbatim-box">{record.summary}</p>

                            <dl className="pcp-meta-grid">
                              <div>
                                <dt>{isVi ? "Tài liệu / phạm vi liên quan" : "Related resource"}</dt>
                                <dd>
                                  {record.advisorFeedbackContext?.shareTitle ||
                                    (isVi
                                      ? "Trao đổi chung trong kênh cố vấn"
                                      : "General mentor channel discussion")}
                                </dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Kết quả áp dụng" : "Reported outcome"}</dt>
                                <dd>
                                  {record.outcome ||
                                    record.advisorFeedbackContext?.response ||
                                    (isVi
                                      ? "Chưa có kết quả áp dụng được ghi nhận."
                                      : "No applied outcome recorded yet.")}
                                </dd>
                              </div>
                              {record.advisorFeedbackContext?.resultingRevisionRef ? (
                                <div>
                                  <dt>{isVi ? "Phiên bản cập nhật sau góp ý" : "Resulting revision"}</dt>
                                  <dd>{record.advisorFeedbackContext.resultingRevisionRef}</dd>
                                </div>
                              ) : null}
                            </dl>

                            {canSupplementThis ? (
                              <div className="pcp-supplement-hint">
                                <p className="text-xs leading-relaxed text-muted-foreground">
                                  {isVi
                                    ? "Hoạt động trao đổi ngắn không tự động chứng minh công lao học thuật. Bạn có thể tạo bản khai báo bổ sung nêu rõ công việc, kết quả và vai trò CRediT mà không sửa đổi bản ghi gốc."
                                    : "A short advisory message does not establish substantive scholarly credit on its own. You can supplement it with a declared contribution while preserving this original record."}
                                </p>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs shrink-0"
                                  onClick={() => onSupplementRecord(record)}
                                >
                                  <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                                  {isVi ? "Bổ sung đóng góp từ hoạt động này" : "Supplement as declaration"}
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        ) : record.recordKind === "ADVISOR_AGREEMENT" ? (
                          <div className="space-y-3">
                            <span className="pcp-drawer-label">
                              {isVi ? "Nội dung thỏa thuận hướng dẫn" : "Mentoring agreement statement"}
                            </span>
                            <p className="pcp-prose">
                              {record.advisorAgreementContext?.acknowledgement || record.summary}
                            </p>
                            {record.advisorAgreementContext?.note ? (
                              <div className="pcp-subblock">
                                <span className="pcp-subblock-label">
                                  {isVi ? "Ghi chú kèm theo" : "Additional note"}
                                </span>
                                <p className="pcp-prose">{record.advisorAgreementContext.note}</p>
                              </div>
                            ) : null}
                          </div>
                        ) : record.recordKind === "MANUSCRIPT_ATTRIBUTION" ? (
                          <div className="space-y-3">
                            <span className="pcp-drawer-label">
                              {isVi ? "Phân loại ghi nhận bản thảo" : "Manuscript attribution snapshot"}
                            </span>
                            <dl className="pcp-meta-grid">
                              <div>
                                <dt>{isVi ? "Bản thảo" : "Manuscript"}</dt>
                                <dd>{record.manuscriptContext?.title ?? record.projectTitle}</dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Phiên bản chốt" : "Snapshot"}</dt>
                                <dd>
                                  {record.manuscriptContext?.snapshotLabel ?? `v${record.version}`}
                                </dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Phân loại đề xuất" : "Proposed classification"}</dt>
                                <dd>
                                  {record.manuscriptContext?.classification === "AUTHOR"
                                    ? isVi
                                      ? "Đề xuất là tác giả"
                                      : "Proposed author"
                                    : record.manuscriptContext?.classification === "ACKNOWLEDGED"
                                      ? isVi
                                        ? "Lời cảm ơn"
                                        : "Acknowledgement"
                                      : isVi
                                        ? "Không liệt kê tác giả (có giải trình)"
                                        : "Non-author with justification"}
                                </dd>
                              </div>
                              {pubLabel ? (
                                <div>
                                  <dt>{isVi ? "Trạng thái bản thảo" : "Manuscript status"}</dt>
                                  <dd>{pubLabel}</dd>
                                </div>
                              ) : null}
                            </dl>
                            {record.summary ? <p className="pcp-prose">{record.summary}</p> : null}
                          </div>
                        ) : (
                          /* WORK_CONTRIBUTION & SYSTEM_ACTIVITY */
                          <div className="space-y-3">
                            <span className="pcp-drawer-label">
                              {isVi ? "Công việc đã thực hiện" : "Work performed"}
                            </span>
                            <p className="pcp-prose">{record.summary}</p>

                            <dl className="pcp-meta-grid">
                              <div>
                                <dt>{isVi ? "Kết quả đầu ra" : "Reported outcome"}</dt>
                                <dd>
                                  {record.outcome ? (
                                    record.outcome
                                  ) : (
                                    <span className="text-muted-foreground font-normal">
                                      {isVi
                                        ? "Chưa cung cấp kết quả đầu ra."
                                        : "Not provided."}
                                    </span>
                                  )}
                                </dd>
                              </div>
                              <div>
                                <dt>{isVi ? "Nguồn khai báo" : "Declaration source"}</dt>
                                <dd>
                                  {sourceKindLabel(record.sourceKind, language)}
                                  {record.recordedByName
                                    ? ` · ${record.recordedByName}`
                                    : ""}
                                </dd>
                              </div>
                              {record.milestoneTitle ? (
                                <div>
                                  <dt>{isVi ? "Cột mốc nghiên cứu" : "Research milestone"}</dt>
                                  <dd>{record.milestoneTitle}</dd>
                                </div>
                              ) : null}
                              {pubLabel ? (
                                <div>
                                  <dt>{isVi ? "Trạng thái bản thảo" : "Manuscript status"}</dt>
                                  <dd>{pubLabel}</dd>
                                </div>
                              ) : null}
                            </dl>
                          </div>
                        )}
                      </section>

                      {/* 3. Contributor & CRediT Roles */}
                      <section className="pcp-drawer-section">
                        <span className="pcp-drawer-label">
                          {isVi ? "Người đóng góp & Vai trò CRediT" : "Contributor & CRediT Roles"}
                        </span>

                        <dl className="pcp-meta-grid">
                          <div>
                            <dt>{isVi ? "Người thực hiện" : "Contributor"}</dt>
                            <dd>{record.contributorName ?? (isVi ? "Bạn" : "You")}</dd>
                          </div>
                          <div>
                            <dt>{isVi ? "Tư cách trong dự án" : "Project role"}</dt>
                            <dd>{membershipLabel(record.membershipStatus, language)}</dd>
                          </div>
                        </dl>

                        {record.roles.length > 0 ? (
                          <div className="space-y-1.5">
                            <p className="text-xs text-muted-foreground">
                              {isConfirmed
                                ? isVi
                                  ? "Vai trò CRediT đã được xác nhận trong bản ghi:"
                                  : "Confirmed CRediT roles in this record:"
                                : isVi
                                  ? "Vai trò CRediT đã khai báo (chưa được xác nhận độc lập):"
                                  : "Declared CRediT roles (not yet independently confirmed):"}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {record.roles.map(role => (
                                <span
                                  key={role}
                                  className={
                                    isConfirmed
                                      ? "pcp-role-chip pcp-role-chip--confirmed"
                                      : "pcp-role-chip"
                                  }
                                >
                                  {formatCreditRole(role, language)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : record.suggestedRoles && record.suggestedRoles.length > 0 ? (
                          <div className="space-y-1.5">
                            <p className="text-xs text-muted-foreground">
                              {isVi
                                ? "Vai trò CRediT gợi ý tự động từ loại hoạt động (chưa được xác nhận và không phải vai trò tác giả):"
                                : "Suggested from recorded activity (unconfirmed; does not establish authorship):"}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {record.suggestedRoles.map(role => (
                                <span
                                  key={role}
                                  className="pcp-role-chip pcp-role-chip--suggested"
                                >
                                  {isVi ? "Gợi ý: " : "Suggested: "}
                                  {formatCreditRole(role, language)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            {isVi
                              ? "Chưa gắn vai trò CRediT cụ thể."
                              : "No CRediT role assigned."}
                          </p>
                        )}

                        {record.workContext?.participants &&
                        record.workContext.participants.length > 1 ? (
                          <div className="pt-1 space-y-1">
                            <span className="pcp-subblock-label">
                              {isVi ? "Các thành viên cùng tham gia" : "Co-participants"}
                            </span>
                            <ul className="space-y-1 text-xs text-muted-foreground">
                              {record.workContext.participants.map(p => (
                                <li key={p.userId}>
                                  <span className="font-medium text-foreground">{p.name}</span>
                                  {p.roles.length > 0
                                    ? ` · ${p.roles.map(r => formatCreditRole(r, language)).join(", ")}`
                                    : ""}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </section>

                      {/* 4. Evidence & Traceability */}
                      <section className="pcp-drawer-section">
                        <ContributionEvidenceList record={record} isVi={isVi} />
                      </section>

                      {/* 5. Confirmation & Reconciliation (ALWAYS visible — never silently hidden) */}
                      <section
                        className="pcp-drawer-section"
                        data-testid="contribution-confirmation-section"
                      >
                        <span className="pcp-drawer-label">
                          {isVi ? "Xác nhận & Đối soát" : "Confirmation & Reconciliation"}
                        </span>

                        <dl className="pcp-meta-grid">
                          <div>
                            <dt>{isVi ? "Trạng thái hiện tại" : "Current state"}</dt>
                            <dd>{st.label}</dd>
                          </div>
                          <div>
                            <dt>{isVi ? "Phạm vi xác nhận" : "Confirmation scope"}</dt>
                            <dd>{confirmationScopeLabel(record.confirmationScope, isVi)}</dd>
                          </div>
                          {record.confirmedVersion ? (
                            <div>
                              <dt>{isVi ? "Phiên bản đã xác nhận" : "Confirmed version"}</dt>
                              <dd className="tabular-nums">v{record.confirmedVersion}</dd>
                            </div>
                          ) : null}
                          <div>
                            <dt>{isVi ? "Hành động từ bạn" : "Your action"}</dt>
                            <dd>
                              {record.needsMyAction
                                ? isVi
                                  ? "Cần bạn xem xét và phản hồi"
                                  : "Your response is required"
                                : isVi
                                  ? "Không yêu cầu thao tác"
                                  : "No action required"}
                            </dd>
                          </div>
                        </dl>

                        {record.acknowledgements.length > 0 ? (
                          <ul className="pcp-ack-list">
                            {record.acknowledgements.map((ack, idx) => {
                              const scopeText = acknowledgementScopeLabel(ack.scope, isVi);
                              return (
                                <li key={`${ack.userId}:${idx}`} className="pcp-ack-row">
                                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <div className="flex flex-wrap items-baseline gap-x-2">
                                      <strong className="text-sm font-medium text-foreground">
                                        {ack.name}
                                      </strong>
                                      <span className="text-xs font-medium text-foreground/80">
                                        {decisionLabel(ack.decision, isVi)}
                                      </span>
                                      {scopeText ? (
                                        <span className="text-xs text-muted-foreground">
                                          · {scopeText}
                                        </span>
                                      ) : null}
                                    </div>
                                    <time
                                      className="text-xs tabular-nums text-muted-foreground"
                                      dateTime={ack.createdAt}
                                    >
                                      {ack.version ? `v${ack.version} · ` : ""}
                                      {formatShortDate(ack.createdAt, isVi)}
                                    </time>
                                  </div>
                                  {ack.note ? (
                                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                      {ack.note}
                                    </p>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {record.waitingOnOthers
                              ? isVi
                                ? "Chưa có thành viên nào ghi nhận phản hồi hoặc xác nhận cho phiên bản này. Hệ thống không tự hiển thị danh tính người xác nhận khi chưa có phản hồi thực tế."
                                : "No team member has recorded a confirmation decision for this version yet. Expected confirmers are not fabricated."
                              : record.recordKind === "ACADEMIC_REVIEW"
                                ? isVi
                                  ? "Đây là hoạt động phản biện đã nộp do hệ thống tự động ghi nhận. Bản ghi phản biện không tự động thiết lập quyền tác giả hay vai trò CRediT đã xác nhận."
                                  : "This is a system-recorded submitted review activity. It does not automatically establish authorship or a confirmed CRediT role."
                                : record.recordKind === "SYSTEM_ACTIVITY"
                                  ? isVi
                                    ? "Hoạt động được hệ thống ghi nhận tự động từ không gian làm việc, chưa qua bước xác nhận đóng góp độc lập."
                                    : "Automatically recorded workspace activity; not independently confirmed as a scholarly contribution."
                                  : isVi
                                    ? "Chưa có quyết định xác nhận nào được ghi nhận cho phiên bản này."
                                    : "No confirmation decisions recorded for this version yet."}
                          </p>
                        )}

                        {/* Inline response controls when current user must act */}
                        {record.needsMyAction &&
                        record.actionKind === "ACKNOWLEDGE_CONTRIBUTION" ? (
                          <div className="pt-2 space-y-2.5">
                            <span className="pcp-subblock-label">
                              {isVi ? "Phản hồi thông tin về bạn" : "Respond to this attribution"}
                            </span>
                            <textarea
                              className="min-h-[72px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                              placeholder={
                                isVi
                                  ? "Ghi chú thêm (bắt buộc tối thiểu 10 ký tự nếu yêu cầu chỉnh sửa)…"
                                  : "Optional note (at least 10 characters when requesting edits)…"
                              }
                              value={reviewNote}
                              onChange={e => setReviewNote(e.target.value)}
                            />
                            {reviewNote.trim().length > 0 && reviewNote.trim().length < 10 ? (
                              <p className="text-xs text-muted-foreground">
                                {isVi
                                  ? `Cần thêm ${10 - reviewNote.trim().length} ký tự để gửi yêu cầu chỉnh sửa.`
                                  : `${10 - reviewNote.trim().length} more character(s) required to request edits.`}
                              </p>
                            ) : null}
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={reviewPending}
                                onClick={() =>
                                  onRespondWork({
                                    projectId: record.projectId,
                                    recordId: record.sourceRecordId,
                                    version: record.version,
                                    decision: "ACKNOWLEDGE",
                                    note: reviewNote.trim(),
                                  })
                                }
                              >
                                <CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                {isVi ? "Xác nhận thông tin về tôi" : "Confirm my roles"}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={reviewPending || reviewNote.trim().length < 10}
                                onClick={() =>
                                  onRespondWork({
                                    projectId: record.projectId,
                                    recordId: record.sourceRecordId,
                                    version: record.version,
                                    decision: "NEEDS_CHANGES",
                                    note: reviewNote.trim(),
                                  })
                                }
                              >
                                {isVi ? "Yêu cầu chỉnh sửa" : "Request edits"}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={reviewPending}
                                onClick={() =>
                                  onRespondWork({
                                    projectId: record.projectId,
                                    recordId: record.sourceRecordId,
                                    version: record.version,
                                    decision: "INSUFFICIENT_INFORMATION",
                                    note: reviewNote.trim(),
                                  })
                                }
                              >
                                {isVi ? "Chưa đủ thông tin" : "Not enough info"}
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </section>

                      {/* 6. History (when version history events exist) */}
                      {record.historyEvents && record.historyEvents.length > 0 ? (
                        <section className="pcp-drawer-section">
                          <span className="pcp-drawer-label">
                            {isVi ? "Lịch sử thay đổi" : "Change history"}
                          </span>
                          <ol className="pcp-history-list">
                            {record.historyEvents.map(ev => (
                              <li key={ev.id} className="pcp-history-row">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                  <span className="text-xs font-medium text-foreground">
                                    {historyActionLabel(ev.action, isVi)} · v{ev.version}
                                  </span>
                                  <time
                                    className="text-xs tabular-nums text-muted-foreground"
                                    dateTime={ev.createdAt}
                                  >
                                    {formatExactDateTime(ev.createdAt, isVi)}
                                  </time>
                                </div>
                                {ev.actorName ? (
                                  <p className="text-xs text-muted-foreground">{ev.actorName}</p>
                                ) : null}
                                {ev.note ? (
                                  <p className="mt-0.5 text-xs text-foreground/85">{ev.note}</p>
                                ) : null}
                              </li>
                            ))}
                          </ol>
                        </section>
                      ) : null}

                      {/* 7. Technical details (collapsed by default) */}
                      <details className="pcp-tech-details">
                        <summary className="cursor-pointer font-medium text-foreground/80">
                          {isVi ? "Thông tin kỹ thuật & phiên bản" : "Technical & version details"}
                        </summary>
                        <dl className="mt-2.5 grid gap-2 sm:grid-cols-2">
                          <div>
                            <dt>{isVi ? "Phiên bản bản ghi" : "Record version"}</dt>
                            <dd className="tabular-nums">v{record.version}</dd>
                          </div>
                          <div>
                            <dt>{isVi ? "Loại bản ghi" : "Record type"}</dt>
                            <dd>{recordKindLabel(record.recordKind, isVi)}</dd>
                          </div>
                          <div>
                            <dt>{isVi ? "Nguồn gốc kỹ thuật" : "Technical provenance"}</dt>
                            <dd>{sourceKindLabel(record.sourceKind, language)}</dd>
                          </div>
                          <div>
                            <dt>{isVi ? "Mã bản ghi gốc" : "Source record ID"}</dt>
                            <dd className="font-mono text-[11px] break-all">
                              {record.sourceRecordId}
                            </dd>
                          </div>
                          {record.createdAt ? (
                            <div>
                              <dt>{isVi ? "Thời điểm tạo" : "Created at"}</dt>
                              <dd className="tabular-nums">
                                {formatExactDateTime(record.createdAt, isVi)}
                              </dd>
                            </div>
                          ) : null}
                          {record.updatedAt ? (
                            <div>
                              <dt>{isVi ? "Cập nhật gần nhất" : "Last updated"}</dt>
                              <dd className="tabular-nums">
                                {formatExactDateTime(record.updatedAt, isVi)}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      </details>
                    </div>
                  </div>

                  {/* 8. Sticky Footer — ONE clear contextual primary action + discreet overflow menu */}
                  <footer className="pcp-drawer-footer">
                    {canSupplementProject && record.recordKind === "ACADEMIC_REVIEW" && record.canViewWorkspace && !record.projectDeleted && record.projectStatus !== "ARCHIVED" && <Button type="button" variant="outline" size="sm" onClick={() => onSupplementRecord(record)}>{isVi ? "Làm rõ vai trò từ phản biện" : "Clarify roles from this review"}</Button>}
                    <div className="pcp-overflow-wrap">
                      {record.canOpenReviewRequest ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                            aria-expanded={moreActionsOpen}
                            aria-haspopup="menu"
                            onClick={() => setMoreActionsOpen(v => !v)}
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            <span>{isVi ? "Tùy chọn khác" : "More options"}</span>
                          </Button>
                          {moreActionsOpen ? (
                            <div className="pcp-overflow-menu" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                className="pcp-overflow-item"
                                onClick={() => {
                                  setMoreActionsOpen(false);
                                  onOpenReviewRequest(record);
                                }}
                              >
                                <MessageSquare
                                  className="h-3.5 w-3.5 text-muted-foreground shrink-0"
                                  aria-hidden="true"
                                />
                                <span>
                                  {isVi
                                    ? "Báo sai sót hoặc đề nghị điều chỉnh"
                                    : "Report inaccuracy or request correction"}
                                </span>
                              </button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={handleClose}>
                        {isVi ? "Đóng" : "Close"}
                      </Button>

                      {record.recordKind === "ACADEMIC_REVIEW" && exactReviewHref ? (
                        <Button asChild size="sm">
                          <Link to={exactReviewHref}>
                            <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            {isVi ? "Xem phản biện" : "Open review"}
                          </Link>
                        </Button>
                      ) : record.recordKind === "MANUSCRIPT_ATTRIBUTION" && record.manuscriptContext?.manuscriptId && record.manuscriptContext?.snapshotId && !record.projectDeleted ? (
                        <Button asChild size="sm">
                          <Link
                            to={`/projects/${encodeURIComponent(record.projectId)}/manuscripts/${encodeURIComponent(record.manuscriptContext.manuscriptId)}/attribution/${encodeURIComponent(record.manuscriptContext.snapshotId)}`}
                          >
                            <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            {isVi ? "Xem & xác nhận quyền tác giả" : "Review authorship"}
                          </Link>
                        </Button>
                      ) : record.canViewWorkspace ? (
                        <Button asChild size="sm">
                          <Link to={workspaceHref}>
                            <ExternalLink className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            {isVi ? "Mở trong dự án" : "Open in project"}
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </footer>
                </>
              );
            })()
          : null}
      </SheetContent>
    </Sheet>
  );
}
