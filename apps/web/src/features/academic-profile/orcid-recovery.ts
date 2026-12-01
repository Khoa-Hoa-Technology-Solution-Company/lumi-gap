import { z } from "zod";
import type { OrcidOwnershipConflict, OrcidRecoveryStatus } from "@trend/shared-types";

const conflictSchema = z.object({
  reason: z.literal("ORCID_ALREADY_LINKED"), orcid: z.string().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/),
  environment: z.enum(["SANDBOX", "PRODUCTION"]), proofToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/), proofExpiresAt: z.string().datetime(),
});
export function orcidConflictFromError(error: unknown): OrcidOwnershipConflict | undefined {
  const envelope = error as { response?: { status?: number; data?: { error?: { details?: unknown } } } } | null;
  if (envelope?.response?.status !== 409) return;
  const parsed = conflictSchema.safeParse(envelope.response.data?.error?.details);
  return parsed.success ? parsed.data : undefined;
}
export function orcidRecoveryStatus(status: OrcidRecoveryStatus, vi: boolean) {
  const labels: Record<OrcidRecoveryStatus, [string, string]> = {
    PENDING: ["Đang chờ xác minh quyền sở hữu", "Awaiting ownership verification"],
    APPROVED: ["Đã duyệt, cần xác thực ORCID để hoàn tất", "Approved; authenticate ORCID to complete"],
    REJECTED: ["Không được chấp nhận", "Rejected"], CANCELLED: ["Đã hủy", "Cancelled"], EXPIRED: ["Đã hết hạn", "Expired"], COMPLETED: ["Đã chuyển liên kết", "Association transferred"],
  };
  return labels[status][vi ? 0 : 1];
}
export function orcidRecoveryEvent(event: string, vi: boolean) {
  const labels: Record<string, [string, string]> = {
    REQUESTED: ["Đã gửi yêu cầu", "Request submitted"], OWNER_APPROVED: ["Tài khoản cũ đã xác nhận", "Confirmed from the original account"],
    APPROVED: ["Bộ phận hỗ trợ đã xác minh quyền sở hữu", "Support verified account ownership"], REJECTED: ["Yêu cầu không được chấp nhận", "Request rejected"],
    CANCELLED: ["Người yêu cầu đã hủy", "Cancelled by requester"], EXPIRED: ["Yêu cầu hết hạn", "Request expired"], COMPLETED: ["Đã hoàn tất chuyển liên kết", "Transfer completed"],
    DISPUTED: ["Đã báo cáo yêu cầu không được phép", "Unauthorized transfer reported"],
  };
  return labels[event]?.[vi ? 0 : 1] ?? (vi ? "Cập nhật yêu cầu" : "Request updated");
}
