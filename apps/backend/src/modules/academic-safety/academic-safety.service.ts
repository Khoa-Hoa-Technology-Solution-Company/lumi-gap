import { parseDatabaseId } from "../../infrastructure/database/database-id.js";
import { createHash } from "node:crypto";
import type { z } from "zod";
import type { AcademicClaimSnapshot, AcademicProfileCase } from "@trend/shared-types";
import type { Prisma, AcademicProfileReport } from "../../generated/prisma/client.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { academicProfileService } from "../academic-profiles/academic-profile.service.js";
import { assertCurrentLecturerCredential, closeAcademicEngagements } from "../academic-profiles/academic-credential-effects.js";
import { capabilityService } from "../authorization/capability.service.js";
import { notificationService } from "../notifications/notification.service.js";
import { lecturerVerificationNotification } from "../academic-profiles/lecturer-verification-delivery.service.js";
import { dispatchAcademicSafetyNotifications } from "./academic-safety.notifications.js";
import type * as schema from "./academic-safety.schema.js";

type Db = Prisma.TransactionClient;
const open = ["SUBMITTED", "UNDER_REVIEW", "AWAITING_CLARIFICATION"];
const adverse = ["RESTRICT", "REVOKE", "REVERIFY"];
export async function canonicalUserId(value: string) {
  const parsed = parseDatabaseId(value);
  if (!parsed) throw AppError.unauthorized();
  if (parsed.kind === "uuid") return parsed.value;
  const user = await getPrisma().user.findUnique({ where: { legacyMongoId: parsed.value }, select: { id: true } });
  if (!user) throw AppError.unauthorized();
  return user.id;
}
async function actor(db: Db, id: string, admin = false) {
  const user = await db.user.findUnique({ where: { id } });
  if (!user?.isActive || user.accountStatus !== "ACTIVE" || !user.emailVerifiedAt || admin && user.systemRole !== "ADMIN") throw AppError.forbidden(admin ? "Active system Administrator required" : "An active email-verified account is required");
  return user;
}
async function locks(db: Db, ids: string[]) { for (const id of [...new Set(ids)].sort()) await db.$queryRaw`SELECT id FROM users WHERE id=${id}::uuid FOR UPDATE`; }
async function event(db: Db, reportId: string, actorId: string, kind: string, message: string, evidenceLinks: string[] = [], internalNote?: string) {
  await db.academicProfileReportEvent.create({ data: { reportId, actorId, kind, message, evidenceLinks, internalNote } });
  await db.auditLog.create({ data: { userId: actorId, actionName: `ACADEMIC_PROFILE_CASE_${kind}`, targetTableName: "academic_profile_reports", targetRecordId: reportId } });
}
async function notify(db: Db, userId: string, reportId: string, version: number, message: string | { en: string; vi: string }) {
  const preference = await db.academicProfile.findUnique({ where: { userId }, select: { notificationLocale: true } });
  const vi = preference?.notificationLocale === "vi";
  await notificationService.create({ userId, title: vi ? "Cập nhật hồ sơ học thuật" : "Academic profile case", message: typeof message === "string" ? message : message[vi ? "vi" : "en"], type: "ACADEMIC_SAFETY_CASE", eventKey: `ACADEMIC_SAFETY:${reportId}:${version}:${userId}`, emailStatus: "PENDING", emailPayload: { reportId }, targetKind: "academic_profile_case", targetId: reportId }, db);
}
async function claimSnapshot(db: Db, userId: string): Promise<AcademicClaimSnapshot> {
  const [user, profile, affiliation] = await Promise.all([db.user.findUniqueOrThrow({ where: { id: userId } }), db.academicProfile.findUnique({ where: { userId } }), db.affiliation.findFirst({ where: { userId, isPrimary: true, isCurrent: true } })]);
  return { name: user.fullName, institution: affiliation?.institutionName ?? user.institution ?? undefined, position: profile?.positionTitle ?? undefined, academicRole: profile?.academicRole ?? undefined, capturedAt: new Date().toISOString(), provenance: "AUTHORIZED_PUBLIC_PROFILE" };
}
function unchanged(snapshot: AcademicClaimSnapshot, current: AcademicClaimSnapshot) { return snapshot.name === current.name && snapshot.institution === current.institution && snapshot.position === current.position && snapshot.academicRole === current.academicRole; }
async function currentCredential(db: Db, userId: string) {
  const profile = await db.academicProfile.findUnique({ where: { userId } });
  const verifiedAt = profile?.roleVerifiedAt ?? profile?.verifiedAt;
  return verifiedAt ? db.verificationEvidence.findFirst({ where: { userId, verificationType: "POSITION", status: "VERIFIED", invalidatedAt: null, supersededAt: null, reviewedAt: verifiedAt }, orderBy: { reviewedAt: "desc" } }) : null;
}
async function currentClaimFingerprint(db: Db, userId: string) {
  const profile = await db.academicProfile.findUnique({ where: { userId } });
  const affiliation = await db.affiliation.findFirst({ where: { userId, isPrimary: true, isCurrent: true } });
  return createHash("sha256").update(JSON.stringify([profile?.id, profile?.academicRole, profile?.primaryPosition, profile?.positionTitle, profile?.roleVerifiedAt ?? profile?.verifiedAt, affiliation?.id, affiliation?.institutionId])).digest("hex");
}
async function bump(db: Db, row: AcademicProfileReport, version: number, data: Prisma.AcademicProfileReportUpdateManyMutationInput) {
  const changed = await db.academicProfileReport.updateMany({ where: { id: row.id, version }, data: { ...data, version: { increment: 1 } } });
  if (changed.count !== 1) throw AppError.conflict("This case changed. Refresh before continuing.");
}
async function reviewable(db: Db, row: AcademicProfileReport, adminId: string) {
  await actor(db, adminId, true);
  if (row.targetUserId === adminId || row.reporterId === adminId) throw AppError.forbidden("A case participant cannot investigate or decide this case");
  if (row.assignedToId !== adminId || !open.includes(row.status)) throw AppError.conflict("Claim this open case before deciding it");
}

export const academicSafetyService = {
  async report(reporterId: string, input: z.infer<typeof schema.academicReportSchema>) {
    reporterId = await canonicalUserId(reporterId);
    const parsedTarget = parseDatabaseId(input.targetUserId);
    const target = parsedTarget ? await getPrisma().user.findUnique({ where: parsedTarget.kind === "uuid" ? { id: parsedTarget.value } : { legacyMongoId: parsedTarget.value }, select: { id: true } }) : null;
    if (!target) throw AppError.notFound("Profile not found");
    input = { ...input, targetUserId: target.id };
    if (reporterId === input.targetUserId) throw AppError.badRequest("You cannot report your own profile");
    await actor(getPrisma(), reporterId);
    // Canonical profile authorization. Never snapshot the private academic profile or evidence.
    const publicProfile = await academicProfileService.getPublic(input.targetUserId, reporterId);
    if (input.claimRecordId && (input.claimScope !== "OUTPUT" || !publicProfile.featuredWorks.some(work => [work.paperId, work.projectId, work.submissionId, work.reportId, work.gapId].includes(input.claimRecordId)))) throw AppError.notFound("Reported claim is not visible on this profile");
    if (input.claimScope === "OUTPUT" && !input.claimRecordId) throw AppError.badRequest("Choose the specific public work being reported");
    const permitted: AcademicClaimSnapshot = { name: publicProfile.displayName, institution: publicProfile.affiliation?.institutionName, position: publicProfile.positionTitle, academicRole: publicProfile.academicRole, capturedAt: new Date().toISOString(), provenance: "AUTHORIZED_PUBLIC_PROFILE", ...(input.claimRecordId ? { outputTitle: publicProfile.featuredWorks.find(w => [w.paperId, w.projectId, w.submissionId, w.reportId, w.gapId].includes(input.claimRecordId))?.title } : {}) };
    let id: string;
    try {
      id = await getPrisma().$transaction(async tx => {
        await locks(tx, [reporterId, input.targetUserId]); await actor(tx, reporterId);
        const live = await tx.academicProfile.findUnique({ where: { userId: input.targetUserId } });
        if (!live || live.profileVisibility !== publicProfile.profileVisibility) throw AppError.conflict("Profile visibility changed; refresh before reporting");
        // Prevent repetitive harassment, including repeated closed cases within a day.
        const duplicate = await tx.academicProfileReport.findFirst({ where: { reporterId, targetUserId: input.targetUserId, category: input.category, claimScope: input.claimScope, claimRecordId: input.claimRecordId ?? null, OR: [{ status: { in: open } }, { createdAt: { gt: new Date(Date.now() - 86400000) } }] } });
        if (duplicate) throw AppError.conflict("This claim has already been reported. Track it in My reports.");
        const credential = await currentCredential(tx, input.targetUserId);
        const created = await tx.academicProfileReport.create({ data: { ...input, reporterId, snapshot: permitted as unknown as Prisma.InputJsonValue, verificationRequestId: credential?.id, claimFingerprint: await currentClaimFingerprint(tx, input.targetUserId) } });
        await event(tx, created.id, reporterId, "SUBMITTED", "Report received");
        await notify(tx, reporterId, created.id, 1, { en: "Report received. Track its progress in My reports.", vi: "Đã nhận báo cáo. Theo dõi tại Báo cáo của tôi." });
        return created.id;
      });
    } catch (error) { if ((error as { code?: string }).code === "P2002") throw AppError.conflict("This claim has already been reported"); throw error; }
    await dispatchAcademicSafetyNotifications(); return this.details(id, reporterId);
  },
  async list(userId: string, query: z.infer<typeof schema.caseQuery>, admin = false) {
    userId = await canonicalUserId(userId);
    const db = getPrisma(); await actor(db, userId, admin);
    const where: Prisma.AcademicProfileReportWhereInput = { ...(admin ? {} : query.view === "received" ? { targetUserId: userId, events: { some: { kind: { in: ["CLARIFY", "REVERIFY", "RESTRICT", "REVOKE", "ESCALATE"] } } } } : { reporterId: userId }), ...(query.status === "ALL" ? {} : { status: query.status }), ...(query.category ? { category: query.category } : {}), ...(admin && query.targetUserId ? { targetUserId: query.targetUserId } : {}) };
    const [rows, total, grouped] = await Promise.all([db.academicProfileReport.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], skip: (query.page - 1) * 20, take: 20 }), db.academicProfileReport.count({ where }), admin ? db.academicProfileReport.groupBy({ by: ["status"], _count: true }) : []]);
    return { data: await Promise.all(rows.map(row => this.details(row.id, userId, admin))), meta: { total, page: query.page, pageSize: 20, totalPages: Math.max(1, Math.ceil(total / 20)), statusCounts: Object.fromEntries(grouped.map(g => [g.status, g._count])) } };
  },
  async details(id: string, userId: string, admin = false): Promise<AcademicProfileCase> {
    userId = await canonicalUserId(userId);
    const db = getPrisma(); await actor(db, userId, admin);
    const row = await db.academicProfileReport.findUnique({ where: { id }, include: { events: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] }, appeals: { orderBy: { createdAt: "desc" } } } });
    const subjectNotified = row?.events.some(e => ["CLARIFY", "REVERIFY", "RESTRICT", "REVOKE", "ESCALATE"].includes(e.kind));
    if (!row || !admin && row.reporterId !== userId && (row.targetUserId !== userId || !subjectNotified)) throw AppError.notFound("Case not found");
    const adminOrigin = row.events.some(e => e.kind === "ADMIN_VERIFICATION_REVIEW");
    const subject = row.targetUserId === userId, reporter = !subject && row.reporterId === userId && !(admin && adminOrigin);
    const reviewer = admin && !subject && !reporter;
    const isAdverse = Boolean(row.adverseDecision && adverse.includes(row.adverseDecision));
    return {
      id: row.id, targetUserId: row.targetUserId, category: row.category as AcademicProfileCase["category"], claimScope: row.claimScope as AcademicProfileCase["claimScope"], claimRecordId: row.claimRecordId ?? undefined,
      status: row.status as AcademicProfileCase["status"], version: row.version, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), viewerRole: reviewer ? "ADMIN" : reporter ? "REPORTER" : "SUBJECT",
      snapshot: row.snapshot as unknown as AcademicClaimSnapshot,
      ...(reviewer || reporter ? { description: row.description, evidenceLinks: row.evidenceLinks } : {}),
      ...(reviewer ? { assignedToId: row.assignedToId ?? undefined, assignedToMe: row.assignedToId === userId, assignedReviewerName: row.assignedToId ? (await db.user.findUnique({ where: { id: row.assignedToId }, select: { fullName: true } }))?.fullName : undefined, canInvestigate: ![row.reporterId, row.targetUserId].includes(userId), verificationRequestId: row.verificationRequestId ?? undefined, currentSnapshot: await claimSnapshot(db, row.targetUserId), relatedCount: await db.academicProfileReport.count({ where: { targetUserId: row.targetUserId, id: { not: row.id } } }) } : {}),
      // Reporters receive a sanitized outcome, never the subject's response or Admin investigation.
      decision: reporter ? (["RESOLVED", "DISMISSED"].includes(row.status) ? row.status === "DISMISSED" ? "DISMISS" : "RESOLVE" : undefined) : row.decision as AcademicProfileCase["decision"],
      adverseDecision: reporter ? undefined : row.adverseDecision as AcademicProfileCase["adverseDecision"],
      publicReason: reporter ? (["RESOLVED", "DISMISSED"].includes(row.status) ? "Review completed / Đã hoàn tất xem xét" : undefined) : row.publicReason ?? undefined,
      events: reporter ? [] : row.events.filter(e => reviewer || !["SUBMITTED", "CLAIMED", "ESCALATE"].includes(e.kind)).map(e => ({ id: e.id, kind: e.kind, message: e.message, createdAt: e.createdAt.toISOString(), ...(reviewer || e.kind === "RESPONSE" || e.kind === "APPEAL" ? { evidenceLinks: e.evidenceLinks } : {}), ...(reviewer ? { internalNote: e.internalNote ?? undefined } : {}) })),
      appeals: reporter ? [] : await Promise.all(row.appeals.map(async a => ({ id: a.id, status: a.status as "SUBMITTED", reason: a.reason, evidenceLinks: a.evidenceLinks, version: a.version, createdAt: a.createdAt.toISOString(), reviewedAt: a.reviewedAt?.toISOString(), ...(reviewer ? { reviewerName: a.reviewedById ? (await db.user.findUnique({ where: { id: a.reviewedById }, select: { fullName: true } }))?.fullName : undefined, soleAdminReason: a.soleAdminReason ?? undefined } : {}), decisionReason: a.decisionReason ?? undefined }))),
      canRespond: subject && row.status === "AWAITING_CLARIFICATION", canAppeal: subject && isAdverse && !row.appeals.some(a => a.decisionVersion === row.decisionVersion) && (row.events.filter(e => adverse.includes(e.kind)).at(-1)?.createdAt.getTime() ?? 0) > Date.now() - 30 * 86400000,
    };
  },
  async claim(id: string, adminId: string, input: z.infer<typeof schema.claimCaseSchema>) {
    adminId = await canonicalUserId(adminId);
    if (input.assignedToId) input = { ...input, assignedToId: await canonicalUserId(input.assignedToId) };
    const db = getPrisma(); const row = await db.academicProfileReport.findUnique({ where: { id } }); if (!row) throw AppError.notFound();
    await db.$transaction(async tx => {
      await locks(tx, [adminId, row.targetUserId, ...(input.assignedToId ? [input.assignedToId] : [])]); await actor(tx, adminId, true);
      if (row.reporterId === adminId || row.targetUserId === adminId) throw AppError.forbidden("Case participants cannot claim their case");
      const assigned = input.assignedToId ?? adminId; await actor(tx, assigned, true);
      if ([row.reporterId, row.targetUserId].includes(assigned)) throw AppError.forbidden("Assign an independent system Administrator");
      const current = await tx.academicProfileReport.findUniqueOrThrow({ where: { id } });
      if (!open.includes(current.status)) throw AppError.conflict("This case is closed");
      if (!input.assignedToId && current.assignedToId && current.assignedToId !== adminId) throw AppError.conflict("Case is assigned to another Admin. Reassign explicitly.");
      await bump(tx, current, input.expectedVersion, { assignedToId: assigned, status: current.status === "SUBMITTED" ? "UNDER_REVIEW" : current.status });
      await event(tx, id, adminId, "CLAIMED", "Investigation assigned");
      if (assigned !== adminId) await notify(tx, assigned, id, current.version + 1, { en: "An academic profile case has been assigned to you.", vi: "Bạn được phân công xem xét một trường hợp hồ sơ học thuật." });
    }); await dispatchAcademicSafetyNotifications(); return this.details(id, adminId, true);
  },
  async decide(id: string, adminId: string, input: z.infer<typeof schema.decisionSchema>) {
    adminId = await canonicalUserId(adminId);
    const db = getPrisma(); const row = await db.academicProfileReport.findUnique({ where: { id } }); if (!row) throw AppError.notFound();
    await db.$transaction(async tx => {
      await locks(tx, [adminId, row.targetUserId]);
      const current = await tx.academicProfileReport.findUniqueOrThrow({ where: { id } }); await reviewable(tx, current, adminId);
      const adverseAction = ["RESTRICT", "REVOKE", "REVERIFY"].includes(input.action);
      if ((adverseAction || input.action === "ESCALATE") && !input.findings?.trim()) throw AppError.badRequest("Record evidence-based findings; a report count is not a finding");
      if (adverseAction) {
        if (!["POSITION", "PROFILE"].includes(current.claimScope)) throw AppError.badRequest("This action is limited to the current Lecturer claim");
        if (!unchanged(current.snapshot as unknown as AcademicClaimSnapshot, await claimSnapshot(tx, row.targetUserId))) throw AppError.conflict("The academic claim changed. Assess a report of the current claim before taking a credential action.");
        const credential = current.verificationRequestId ? await tx.verificationEvidence.findUnique({ where: { id: current.verificationRequestId } }) : null;
        if (!current.claimFingerprint || current.claimFingerprint !== await currentClaimFingerprint(tx, row.targetUserId)) throw AppError.conflict("The current credential changed; investigate the new claim separately");
        const profile = credential ? await assertCurrentLecturerCredential(tx, credential) : await tx.academicProfile.findUniqueOrThrow({ where: { userId: row.targetUserId } });
        if (profile.userId !== row.targetUserId || profile.academicRole !== "LECTURER" || profile.positionStatus !== "VERIFIED" || profile.roleVerificationStatus !== "VERIFIED") throw AppError.conflict("No current verified Lecturer claim is attached to this case");
        if (profile.academicRestrictionCaseId && profile.academicRestrictionCaseId !== id) throw AppError.conflict("Another academic restriction is active; review that case first");
        if (input.action === "REVOKE" || input.action === "REVERIFY") {
          const now = new Date();
          if (credential) await tx.verificationEvidence.update({ where: { id: credential.id }, data: { status: "INVALIDATED", invalidatedAt: now, rejectionReason: input.reason } });
          await tx.academicProfile.update({ where: { id: profile.id }, data: { positionStatus: "INVALIDATED", roleVerificationStatus: "INVALIDATED", verificationStatus: "SELF_DECLARED", verifiedAt: null, roleVerifiedAt: null, supportAvailability: { ...(profile.supportAvailability as Prisma.JsonObject), enabled: false }, reviewAvailability: { ...(profile.reviewAvailability as Prisma.JsonObject), enabled: false } } });
          await tx.affiliation.updateMany({ where: { userId: row.targetUserId, isPrimary: true, isCurrent: true }, data: { positionStatus: "INVALIDATED" } });
          if (credential) await lecturerVerificationNotification(tx, "LECTURER_VERIFICATION_REVOKED", credential);
        } else await tx.academicProfile.update({ where: { id: profile.id }, data: { academicRestrictionCaseId: id, supportAvailability: { ...(profile.supportAvailability as Prisma.JsonObject), enabled: false }, reviewAvailability: { ...(profile.reviewAvailability as Prisma.JsonObject), enabled: false } } });
        await closeAcademicEngagements(tx, row.targetUserId, adminId);
      }
      const status = ["CLARIFY", "REVERIFY"].includes(input.action) ? "AWAITING_CLARIFICATION" : input.action === "DISMISS" ? "DISMISSED" : "RESOLVED";
      await bump(tx, current, input.expectedVersion, { status, decision: input.action, publicReason: input.reason, ...(adverseAction ? { adverseDecision: input.action, decisionVersion: current.version + 1 } : {}) });
      await event(tx, id, adminId, input.action, input.reason, [], [input.findings, input.internalNote].filter(Boolean).join("\n") || undefined);
      if (input.action !== "DISMISS") await notify(tx, row.targetUserId, id, current.version + 1, input.reason);
      if (status !== "AWAITING_CLARIFICATION") await notify(tx, row.reporterId, id, current.version + 1, { en: "Your report has been reviewed. Open My reports for the outcome.", vi: "Báo cáo đã được xem xét. Mở Báo cáo của tôi để theo dõi." });
      if (input.action === "ESCALATE") await tx.auditLog.create({ data: { userId: adminId, actionName: "ACCOUNT_MODERATION_REVIEW_REQUESTED", targetTableName: "users", targetRecordId: row.targetUserId, details: { caseId: id } } });
    }, { timeout: 30000 });
    await capabilityService.evaluateWithRetry(row.targetUserId); await dispatchAcademicSafetyNotifications(); return this.details(id, adminId, true);
  },
  async respond(id: string, userId: string, input: z.infer<typeof schema.responseSchema>) {
    userId = await canonicalUserId(userId);
    await getPrisma().$transaction(async tx => {
      await locks(tx, [userId]); await actor(tx, userId);
      const row = await tx.academicProfileReport.findUnique({ where: { id } });
      if (!row || row.targetUserId !== userId) throw AppError.notFound("Case not found");
      if (row.status !== "AWAITING_CLARIFICATION") throw AppError.conflict("This case is not waiting for clarification");
      await bump(tx, row, input.expectedVersion, { status: "UNDER_REVIEW" });
      await event(tx, id, userId, "RESPONSE", input.message, input.evidenceLinks);
      if (row.assignedToId) await notify(tx, row.assignedToId, id, row.version + 1, { en: "A response is ready for review.", vi: "Có phản hồi cần xem xét." });
    }); await dispatchAcademicSafetyNotifications(); return this.details(id, userId);
  },
  async appeal(id: string, userId: string, input: z.infer<typeof schema.appealSchema>) {
    userId = await canonicalUserId(userId);
    await getPrisma().$transaction(async tx => {
      await locks(tx, [userId]); await actor(tx, userId);
      const row = await tx.academicProfileReport.findUnique({ where: { id } });
      if (!row || row.targetUserId !== userId) throw AppError.notFound("Case not found");
      const adverseEvent = await tx.academicProfileReportEvent.findFirst({ where: { reportId: id, kind: { in: adverse } }, orderBy: { createdAt: "desc" } });
      if (!row.adverseDecision || !adverse.includes(row.adverseDecision) || !row.decisionVersion || !adverseEvent || adverseEvent.createdAt.getTime() < Date.now() - 30 * 86400000) throw AppError.conflict("No appealable academic decision within the 30-day appeal period");
      if (await tx.academicProfileAppeal.findUnique({ where: { reportId_decisionVersion: { reportId: id, decisionVersion: row.decisionVersion! } } })) throw AppError.conflict("An appeal already exists for this decision");
      await bump(tx, row, input.expectedVersion, {});
      await tx.academicProfileAppeal.create({ data: { reportId: id, appellantId: userId, decisionVersion: row.decisionVersion!, reason: input.reason, evidenceLinks: input.evidenceLinks } });
      await event(tx, id, userId, "APPEAL", input.reason, input.evidenceLinks);
      const admins = await tx.user.findMany({ where: { systemRole: "ADMIN", isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: { not: null }, id: { notIn: [userId, row.assignedToId ?? userId, row.reporterId] } }, select: { id: true }, orderBy: { id: "asc" }, take: 1 });
      for (const admin of admins) await notify(tx, admin.id, id, row.version + 1, { en: "An academic profile appeal needs independent review.", vi: "Có khiếu nại hồ sơ cần xem xét độc lập." });
    }); await dispatchAcademicSafetyNotifications(); return this.details(id, userId);
  },
  async decideAppeal(appealId: string, adminId: string, input: z.infer<typeof schema.appealDecisionSchema>) {
    adminId = await canonicalUserId(adminId);
    const db = getPrisma(); const appeal = await db.academicProfileAppeal.findUnique({ where: { id: appealId }, include: { report: true } }); if (!appeal) throw AppError.notFound();
    await db.$transaction(async tx => {
      await locks(tx, [adminId, appeal.appellantId]); await actor(tx, adminId, true);
      const row = await tx.academicProfileReport.findUniqueOrThrow({ where: { id: appeal.reportId } });
      const adminOrigin = await tx.academicProfileReportEvent.findFirst({ where: { reportId: row.id, kind: "ADMIN_VERIFICATION_REVIEW" }, select: { id: true } });
      if (row.targetUserId === adminId || row.reporterId === adminId && !adminOrigin) throw AppError.forbidden("Case participants cannot decide the appeal");
      if (row.assignedToId === adminId) {
        const other = await tx.user.count({ where: { systemRole: "ADMIN", isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: { not: null }, id: { notIn: [adminId, row.reporterId, row.targetUserId] } } });
        if (other || !input.soleAdminReason) throw AppError.forbidden("Use an independent Admin, or record why none is available");
      }
      if (row.decisionVersion !== appeal.decisionVersion) throw AppError.conflict("This appeal concerns an older decision; review the current case");
      const updated = await tx.academicProfileAppeal.updateMany({ where: { id: appealId, status: "SUBMITTED", version: input.expectedVersion }, data: { status: input.decision, reviewedById: adminId, decisionReason: input.reason, soleAdminReason: input.soleAdminReason, reviewedAt: new Date(), version: { increment: 1 } } });
      if (updated.count !== 1) throw AppError.conflict("Appeal already decided or changed");
      if (input.decision === "OVERTURNED") {
        // Remove only this case's hold. Never restore a revoked credential or ended relationship.
        await tx.academicProfile.updateMany({ where: { userId: row.targetUserId, academicRestrictionCaseId: row.id }, data: { academicRestrictionCaseId: null } });
      }
      await tx.academicProfileReport.update({ where: { id: row.id }, data: { version: { increment: 1 } } });
      await event(tx, row.id, adminId, input.decision, input.reason);
      await notify(tx, row.targetUserId, row.id, row.version + 1, { en: `${input.reason} ${input.decision === "OVERTURNED" ? "Current eligibility is checked again. Invalidated positions require new verification; availability and ended agreements are not restored automatically." : ""}`, vi: `${input.reason} ${input.decision === "OVERTURNED" ? "Quyền hiện tại được kiểm tra lại. Vị trí đã thu hồi cần xác minh mới; không tự khôi phục lịch nhận hướng dẫn và quan hệ đã kết thúc." : ""}` });
    });
    await capabilityService.evaluateWithRetry(appeal.appellantId); await dispatchAcademicSafetyNotifications(); return this.details(appeal.reportId, adminId, true);
  },
};
