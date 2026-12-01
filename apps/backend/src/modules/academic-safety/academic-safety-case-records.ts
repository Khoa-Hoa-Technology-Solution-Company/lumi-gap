import type { Prisma, VerificationEvidence } from "../../generated/prisma/client.js";
import { notificationService } from "../notifications/notification.service.js";

/** Direct verification revocation also needs an accessible, appealable case. */
export async function recordAdministrativeRevocationCase(tx: Prisma.TransactionClient, request: VerificationEvidence, actorId: string, input: { reason: string; note?: string }) {
  const [user, profile, affiliation] = await Promise.all([
    tx.user.findUniqueOrThrow({ where: { id: request.userId } }),
    tx.academicProfile.findUniqueOrThrow({ where: { userId: request.userId } }),
    tx.affiliation.findFirst({ where: { userId: request.userId, isPrimary: true, isCurrent: true } }),
  ]);
  const row = await tx.academicProfileReport.create({ data: {
    reporterId: actorId, targetUserId: request.userId, category: "FALSE_LECTURER_POSITION", claimScope: "POSITION", verificationRequestId: request.id,
    snapshot: { name: user.fullName, institution: affiliation?.institutionName ?? user.institution, position: profile.positionTitle, academicRole: profile.academicRole, capturedAt: new Date().toISOString(), provenance: "ADMIN_VERIFICATION_REVIEW" },
    description: "Administrative review of the current Lecturer position.", status: "RESOLVED", assignedToId: actorId, decision: "REVOKE", adverseDecision: "REVOKE", decisionVersion: 1, publicReason: input.reason,
    events: { create: [
      { actorId, kind: "ADMIN_VERIFICATION_REVIEW", message: "Decision from current position verification review" },
      { actorId, kind: "REVOKE", message: input.reason, internalNote: input.note },
    ] },
  } });
  const vi = profile.notificationLocale === "vi";
  await notificationService.create({ userId: request.userId, type: "ACADEMIC_SAFETY_CASE", title: vi ? "Quyết định xác minh và quyền khiếu nại" : "Verification decision and appeal", message: vi ? "Xem phạm vi, lý do và gửi khiếu nại nếu cần. Lịch sử nghiên cứu được giữ nguyên." : "Review the scope, reason and appeal if needed. Research history is preserved.", eventKey: `ACADEMIC_SAFETY:${row.id}:1:${request.userId}`, targetKind: "academic_profile_case", targetId: row.id, emailStatus: "PENDING", emailPayload: { reportId: row.id } }, tx);
  await tx.auditLog.create({ data: { userId: actorId, actionName: "ACADEMIC_PROFILE_CASE_ADMIN_REVOCATION", targetTableName: "academic_profile_reports", targetRecordId: row.id, details: { verificationRequestId: request.id } } });
  return row.id;
}
