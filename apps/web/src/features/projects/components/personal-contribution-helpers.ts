import {
  creditRoleMetadata,
  type CreditRole,
  type PersonalContributionAcknowledgement,
  type PersonalContributionConfirmationScope,
  type PersonalContributionRecord,
  type PersonalContributionRecordKind,
  type PersonalEvidenceDestinationKind,
  type PersonalEvidenceRelationship,
} from "@trend/shared-types";
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  Clock3,
  FileText,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";

const CREDIT_LABELS_VI: Partial<Record<CreditRole, string>> = {
  CONCEPTUALIZATION: "Hình thành ý tưởng",
  DATA_CURATION: "Quản lý & xử lý dữ liệu",
  FORMAL_ANALYSIS: "Phân tích hình thức",
  FUNDING_ACQUISITION: "Tìm kiếm tài trợ",
  INVESTIGATION: "Thực nghiệm & điều tra",
  METHODOLOGY: "Xây dựng phương pháp",
  PROJECT_ADMINISTRATION: "Điều phối dự án",
  RESOURCES: "Cung cấp tài nguyên",
  SOFTWARE: "Phát triển phần mềm",
  SUPERVISION: "Hướng dẫn nghiên cứu",
  VALIDATION: "Kiểm chứng kết quả",
  VISUALIZATION: "Trực quan hóa dữ liệu",
  WRITING_ORIGINAL_DRAFT: "Viết bản thảo gốc",
  WRITING_REVIEW_EDITING: "Rà soát & biên tập",
};

export function formatCreditRole(role: CreditRole, language: string): string {
  const enName = creditRoleMetadata[role]?.name ?? role;
  if (language === "vi") {
    const vi = CREDIT_LABELS_VI[role];
    return vi ? `${enName} (${vi})` : enName;
  }
  return enName;
}

export function formatShortCreditRole(role: CreditRole): string {
  return creditRoleMetadata[role]?.name ?? role;
}

export function formatShortDate(iso: string | null | undefined, isVi: boolean): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (isVi) {
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${date.getFullYear()}`;
  }
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatExactDateTime(iso: string | null | undefined, isVi: boolean): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${min} ${formatShortDate(iso, isVi)}`;
}

export function recordKindLabel(kind: PersonalContributionRecordKind, isVi: boolean): string {
  const vi: Record<PersonalContributionRecordKind, string> = {
    WORK_CONTRIBUTION: "Đóng góp khai báo",
    ADVISOR_FEEDBACK: "Góp ý hướng dẫn",
    ADVISOR_AGREEMENT: "Thỏa thuận hướng dẫn",
    ACADEMIC_REVIEW: "Phản biện học thuật",
    MANUSCRIPT_ATTRIBUTION: "Rà soát tác giả bản thảo",
    SYSTEM_ACTIVITY: "Hoạt động hệ thống",
  };
  const en: Record<PersonalContributionRecordKind, string> = {
    WORK_CONTRIBUTION: "Declared work",
    ADVISOR_FEEDBACK: "Advisor feedback",
    ADVISOR_AGREEMENT: "Mentoring agreement",
    ACADEMIC_REVIEW: "Academic review",
    MANUSCRIPT_ATTRIBUTION: "Manuscript attribution",
    SYSTEM_ACTIVITY: "Recorded activity",
  };
  return isVi ? vi[kind] : en[kind];
}

export function membershipLabel(status: string, language: string): string {
  const vi: Record<string, string> = {
    OWNER: "Trưởng nhóm",
    ACTIVE: "Thành viên",
    ADVISOR: "Cố vấn nghiên cứu",
    LEFT: "Đã kết thúc tham gia dự án",
    REMOVED: "Đã kết thúc tham gia dự án",
    HISTORICAL: "Hồ sơ tham gia lịch sử",
  };
  const en: Record<string, string> = {
    OWNER: "Project owner",
    ACTIVE: "Team member",
    ADVISOR: "Research mentor",
    LEFT: "Former participant",
    REMOVED: "Former participant",
    HISTORICAL: "Historical participation",
  };
  return (language === "vi" ? vi[status] : en[status]) ?? status;
}

export function sourceKindLabel(source: PersonalContributionRecord["sourceKind"], language: string): string {
  const vi: Record<PersonalContributionRecord["sourceKind"], string> = {
    SYSTEM_RECORDED: "Hệ thống ghi nhận",
    SELF_DECLARED: "Tự khai báo",
    TEAM_DECLARED: "Nhóm ghi nhận",
    MENTOR_RECORDED: "Ghi nhận hướng dẫn",
    IMPORTED: "Hồ sơ nhập lịch sử",
  };
  const en: Record<PersonalContributionRecord["sourceKind"], string> = {
    SYSTEM_RECORDED: "Recorded by system",
    SELF_DECLARED: "Self-declared",
    TEAM_DECLARED: "Declared by team",
    MENTOR_RECORDED: "Mentorship record",
    IMPORTED: "Imported record",
  };
  return language === "vi" ? vi[source] : en[source];
}

export function isConfirmedRecord(record: PersonalContributionRecord): boolean {
  if (record.recordKind === "ADVISOR_AGREEMENT" || record.recordKind === "MANUSCRIPT_ATTRIBUTION") return false;
  if (
    record.confirmationScope === "INDEPENDENT_PEER" ||
    record.confirmationScope === "AGREEMENT_CONSENT" ||
    record.confirmationScope === "ATTRIBUTION_CONFIRMATION"
  ) {
    return true;
  }
  if (record.confirmationScope === "ACTIVITY_RESOLUTION") {
    return false;
  }
  return record.reconciliationState === "ACKNOWLEDGED";
}

export function isWaitingConfirmationRecord(record: PersonalContributionRecord): boolean {
  if (record.rawStatus === "DRAFT" || record.rawStatus === "SELF_RECORDED") return false;
  if (record.needsMyAction) return false;
  if (record.waitingOnOthers) return true;
  if (record.recordKind === "WORK_CONTRIBUTION" && record.reconciliationState === "SELF_DECLARED") {
    return true;
  }
  return false;
}

export function statusMeta(record: PersonalContributionRecord, language: string) {
  const isVi = language === "vi";
  if (record.reconciliationState === "DISPUTED") {
    return {
      tone: "disputed" as const,
      Icon: AlertCircle,
      label: isVi ? "Đang có bất đồng" : "Disputed",
    };
  }
  if (record.reconciliationState === "CLARIFICATION_REQUESTED") {
    return {
      tone: "pending" as const,
      Icon: MessageSquare,
      label: isVi ? "Cần làm rõ thông tin" : "Clarification requested",
    };
  }
  if (record.needsMyAction) {
    return {
      tone: "pending" as const,
      Icon: Clock3,
      label: isVi ? "Cần bạn phản hồi" : "Action required",
    };
  }
  if (record.waitingOnOthers) {
    return {
      tone: "waiting" as const,
      Icon: Clock3,
      label: isVi ? "Đang chờ nhóm xác nhận" : "Waiting on team",
    };
  }
  if (record.confirmationScope === "INDEPENDENT_PEER") {
    return {
      tone: "acknowledged" as const,
      Icon: CheckCircle2,
      label: isVi ? "Đã xác nhận độc lập" : "Independently confirmed",
    };
  }
  if (record.confirmationScope === "AGREEMENT_CONSENT") {
    return {
      tone: "acknowledged" as const,
      Icon: CheckCircle2,
      label: isVi ? "Đã thống nhất thỏa thuận" : "Agreed",
    };
  }
  if (record.confirmationScope === "ATTRIBUTION_CONFIRMATION") {
    return {
      tone: "acknowledged" as const,
      Icon: CheckCircle2,
      label: isVi ? "Đã xác nhận ghi nhận" : "Attribution confirmed",
    };
  }
  if (record.confirmationScope === "ACTIVITY_RESOLUTION") {
    return {
      tone: "neutral" as const,
      Icon: ShieldCheck,
      label: isVi ? "Hoạt động đã xử lý" : "Activity resolved",
    };
  }
  if (record.reconciliationState === "ACKNOWLEDGED") {
    return {
      tone: "acknowledged" as const,
      Icon: CheckCircle2,
      label: isVi ? "Đã xác nhận" : "Confirmed",
    };
  }
  if (record.reconciliationState === "HISTORICAL") {
    return {
      tone: "historical" as const,
      Icon: Archive,
      label: isVi ? "Hồ sơ lịch sử được bảo toàn" : "Preserved historical record",
    };
  }
  if (record.reconciliationState === "SELF_DECLARED" || record.sourceKind === "SELF_DECLARED") {
    return {
      tone: "neutral" as const,
      Icon: FileText,
      label: isVi ? "Tự khai báo" : "Self-declared",
    };
  }
  return {
    tone: "neutral" as const,
    Icon: ShieldCheck,
    label: isVi ? "Hệ thống ghi nhận" : "Recorded by system",
  };
}

export function confirmationScopeLabel(
  scope: PersonalContributionConfirmationScope | undefined,
  isVi: boolean,
): string {
  switch (scope) {
    case "INDEPENDENT_PEER":
      return isVi ? "Xác nhận độc lập từ thành viên không đồng tác giả" : "Independent peer confirmation";
    case "PARTICIPANT_ACKNOWLEDGEMENT":
      return isVi ? "Xác nhận bởi người tham gia đóng góp" : "Participant acknowledgement";
    case "AGREEMENT_CONSENT":
      return isVi ? "Thỏa thuận ghi nhận vai trò hướng dẫn" : "Mentoring agreement consent";
    case "ATTRIBUTION_CONFIRMATION":
      return isVi ? "Xác nhận phân loại ghi nhận bản thảo" : "Manuscript attribution confirmation";
    case "ACTIVITY_RESOLUTION":
      return isVi
        ? "Ghi nhận đã xử lý góp ý (chưa tương đương công nhận học thuật độc lập)"
        : "Feedback resolved (not equivalent to independent scholarly confirmation)";
    default:
      return isVi ? "Chưa có xác nhận đối soát" : "Not yet confirmed";
  }
}

export function decisionLabel(decision: string, isVi: boolean): string {
  const key = decision.toUpperCase();
  const vi: Record<string, string> = {
    ACCEPT: "Xác nhận độc lập",
    ACKNOWLEDGE: "Xác nhận tham gia",
    CONFIRM: "Đồng ý ghi nhận",
    ACCEPTED: "Đã chấp thuận",
    RESOLVED: "Đã xử lý",
    NEEDS_CHANGES: "Đề nghị chỉnh sửa",
    CLARIFY: "Yêu cầu làm rõ",
    DISPUTE: "Phản đối / Cần xem xét",
    REJECTED: "Từ chối",
    INSUFFICIENT_INFORMATION: "Chưa đủ thông tin",
  };
  const en: Record<string, string> = {
    ACCEPT: "Independently confirmed",
    ACKNOWLEDGE: "Acknowledged",
    CONFIRM: "Confirmed",
    ACCEPTED: "Accepted",
    RESOLVED: "Resolved",
    NEEDS_CHANGES: "Edits requested",
    CLARIFY: "Clarification requested",
    DISPUTE: "Disputed",
    REJECTED: "Declined",
    INSUFFICIENT_INFORMATION: "Insufficient information",
  };
  return (isVi ? vi[key] : en[key]) ?? decision;
}

export function acknowledgementScopeLabel(
  scope: PersonalContributionAcknowledgement["scope"],
  isVi: boolean,
): string | null {
  switch (scope) {
    case "INDEPENDENT_PEER":
      return isVi ? "Xác nhận độc lập" : "Independent peer";
    case "SELF":
      return isVi ? "Người tham gia xác nhận" : "Participant acknowledgement";
    case "AFFECTED_CONTRIBUTOR":
      return isVi ? "Người liên quan xác nhận" : "Affected contributor";
    case "AGREEMENT_PARTY":
      return isVi ? "Bên xác nhận thỏa thuận" : "Agreement party";
    case "FEEDBACK_HANDLER":
      return isVi ? "Người tiếp nhận góp ý" : "Feedback handler";
    case "ATTRIBUTION_CONFIRMATION":
      return isVi ? "Xác nhận cá nhân" : "Individual consent";
    default:
      return null;
  }
}

export function evidenceRelationshipLabel(
  rel: PersonalEvidenceRelationship | undefined,
  isVi: boolean,
): string {
  switch (rel) {
    case "PRIMARY_SOURCE":
      return isVi ? "Nguồn ghi nhận chính" : "Primary source";
    case "RESULTING_ARTIFACT":
      return isVi ? "Sản phẩm cập nhật liên quan" : "Resulting artifact";
    case "REVIEWED_REVISION":
      return isVi ? "Phiên bản bản thảo được phản biện" : "Reviewed manuscript version";
    case "LINKED_WORKSPACE_ARTIFACT":
      return isVi ? "Tài liệu dự án đính kèm" : "Linked project artifact";
    case "EXTERNAL_LINK":
      return isVi ? "Liên kết minh chứng bên ngoài" : "External evidence link";
    case "RELATED_CONVERSATION":
      return isVi ? "Cuộc trao đổi liên quan" : "Related conversation";
    default:
      return isVi ? "Minh chứng liên quan" : "Linked evidence";
  }
}

export function evidenceDestinationActionLabel(
  dest: PersonalEvidenceDestinationKind | undefined,
  isVi: boolean,
): string {
  switch (dest) {
    case "EXACT_REVIEW":
      return isVi ? "Mở bản phản biện" : "Open exact review";
    case "EXACT_RECORD":
      return isVi ? "Mở nguồn gốc" : "Open source";
    case "SHARED_RESOURCE":
      return isVi ? "Mở tài liệu liên quan" : "Open shared resource";
    case "RELATED_CONVERSATION":
      return isVi ? "Mở cuộc trao đổi liên quan" : "Open related conversation";
    case "EXTERNAL_URL":
      return isVi ? "Mở liên kết ngoài" : "Open external link";
    default:
      return isVi ? "Xem nguồn" : "Open";
  }
}

export function historyActionLabel(action: string, isVi: boolean): string {
  const key = action.toUpperCase();
  const vi: Record<string, string> = {
    CREATED: "Tạo bản ghi đóng góp",
    CORRECTED: "Cập nhật điều chỉnh bản ghi",
    SUBMITTED: "Gửi đối soát với nhóm",
    ACKNOWLEDGE: "Người tham gia xác nhận",
    ACCEPT: "Xác nhận độc lập từ thành viên",
    NEEDS_CHANGES: "Đề nghị bổ sung hoặc chỉnh sửa",
    DISPUTE: "Ghi nhận bất đồng cần xem xét",
    INSUFFICIENT_INFORMATION: "Báo chưa đủ thông tin đối chiếu",
    PROPOSED: "Đề xuất ghi nhận",
    CONFIRMED: "Xác nhận bản ghi lịch sử",
    REJECTED: "Từ chối bản ghi lịch sử",
  };
  const en: Record<string, string> = {
    CREATED: "Contribution created",
    CORRECTED: "Visible correction recorded",
    SUBMITTED: "Submitted for confirmation",
    ACKNOWLEDGE: "Participant acknowledged",
    ACCEPT: "Independently confirmed",
    NEEDS_CHANGES: "Edits requested",
    DISPUTE: "Dispute recorded",
    INSUFFICIENT_INFORMATION: "Insufficient information noted",
    PROPOSED: "Proposed",
    CONFIRMED: "Confirmed",
    REJECTED: "Declined",
  };
  return (isVi ? vi[key] : en[key]) ?? action;
}

export function reviewAssessmentLabel(assessment: string | null | undefined, language: string): string | null {
  if (!assessment) return null;
  const key = assessment.toUpperCase();
  const vi: Record<string, string> = {
    ACCEPT: "Đề xuất chấp nhận (nội bộ)",
    APPROVE: "Sẵn sàng chuyển bước tiếp theo (nội bộ)",
    READY: "Sẵn sàng chuyển bước tiếp theo (nội bộ)",
    STRONG_ACCEPT: "Đánh giá cao (sẵn sàng bước tiếp theo)",
    MINOR_REVISION: "Cần chỉnh sửa nhỏ",
    MAJOR_REVISION: "Cần chỉnh sửa lớn",
    NOT_READY: "Chưa đạt yêu cầu nội bộ",
    REJECT: "Chưa đạt yêu cầu học thuật",
    REVISE_AND_RESUBMIT: "Chỉnh sửa và nộp lại",
    READY_TO_ADVANCE: "Sẵn sàng cho bước tiếp theo (chưa xuất bản)",
    COMMENT_ONLY: "Góp ý định hướng",
  };
  const en: Record<string, string> = {
    ACCEPT: "Recommended to advance (internal)",
    APPROVE: "Ready to advance (internal)",
    READY: "Ready to advance (internal)",
    STRONG_ACCEPT: "Strong internal assessment",
    MINOR_REVISION: "Minor revisions requested",
    MAJOR_REVISION: "Major revisions requested",
    NOT_READY: "Not ready to advance",
    REJECT: "Not ready to advance",
    REVISE_AND_RESUBMIT: "Revise and resubmit",
    READY_TO_ADVANCE: "Ready internally (not published)",
    COMMENT_ONLY: "Advisory comments",
  };
  return (language === "vi" ? vi[key] : en[key]) ?? assessment;
}

export function publicationStatusLabel(status: string | null | undefined, language: string): string | null {
  if (!status) return null;
  const normalized = status.toLowerCase();
  const vi: Record<string, string> = {
    draft: "Đang chuẩn bị bản thảo",
    submitted: "Đã nộp xem xét nội bộ",
    ready_for_review: "Sẵn sàng phản biện nội bộ",
    under_review: "Đang phản biện",
    revision_requested: "Cần chỉnh sửa bản thảo",
    revised: "Đã cập nhật bản thảo",
    ready_to_advance: "Sẵn sàng cho bước tiếp theo (chưa xuất bản)",
    completed: "Đã hoàn tất vòng phản biện",
    published: "Đã công bố",
  };
  const en: Record<string, string> = {
    draft: "Preparing manuscript",
    submitted: "Submitted for internal review",
    ready_for_review: "Ready for review",
    under_review: "Under review",
    revision_requested: "Revisions requested",
    revised: "Revised manuscript",
    ready_to_advance: "Ready internally (not published)",
    completed: "Review round completed",
    published: "Published",
  };
  return (language === "vi" ? vi[normalized] : en[normalized]) ?? status;
}

export function caseStatusLabel(status: string, language: string): string {
  const vi: Record<string, string> = {
    REPORTED: "Đã tiếp nhận",
    CONTAINED: "Đã bảo toàn dữ liệu",
    UNDER_REVIEW: "Vụ việc đang được xem xét",
    ESCALATED: "Đã chuyển xem xét độc lập",
    RESOLVED: "Đã hoàn tất xử lý",
    CLOSED: "Đã đóng hồ sơ",
  };
  const en: Record<string, string> = {
    REPORTED: "Received",
    CONTAINED: "Assets protected",
    UNDER_REVIEW: "Under review",
    ESCALATED: "Escalated for independent review",
    RESOLVED: "Resolved",
    CLOSED: "Closed",
  };
  return (language === "vi" ? vi[status] : en[status]) ?? status;
}

export function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
