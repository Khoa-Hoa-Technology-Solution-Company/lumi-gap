import "../src/config/load-env.js";
import { createHash, randomBytes } from "node:crypto";
import { env } from "../src/config/env.js";
import { getPrisma, disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { passwordService } from "../src/modules/auth/password.service.js";
import type { Prisma } from "../src/generated/prisma/client.js";

/**
 * Idempotent development fixture seeder for Mentorship History & Agreement QA.
 * Covers synthetic scenarios A–T using reserved `.test` accounts only.
 * Never touches real user accounts, never resets the database, and refuses production / non-local DBs.
 */
const fixtureId = (key: string) => {
  const hex = createHash("sha256").update(`lumigap-mentorship-history-qa-v1:${key}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const demoId = (key: string) => {
  const hex = createHash("sha256").update(`lumigap-mentorship-demo-v1:${key}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

function offsetMs(base: Date, deltaMs: number): Date {
  return new Date(base.getTime() + deltaMs);
}

export async function runMentorshipHistorySeed(seedPassword?: string) {
  if (env.NODE_ENV === "production") {
    throw new Error("History demo seed is disabled in production");
  }
  if (!env.DATABASE_URL || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.DATABASE_URL).hostname)) {
    throw new Error("History demo seed requires a local loopback PostgreSQL database");
  }

  const prisma = getPrisma();
  const passwordHash = await passwordService.hash(seedPassword || `${randomBytes(18).toString("base64url")}aA1!`);
  const anchor = new Date("2026-11-20T09:00:00.000Z");

  // Reuse or create synthetic lecturer & student fixture accounts under @lumigap-history.test
  const lecturerId = fixtureId("lecturer.history.qa");
  const ownerId = fixtureId("owner.history.qa");
  const memberId = fixtureId("member.history.qa");
  const instId = fixtureId("institution.history.qa");
  let createdProjects = 0;
  let createdRequests = 0;

  await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(714206099)`;

    await tx.institution.upsert({
      where: { slug: "lumigap-history-qa-university" },
      update: {},
      create: {
        id: instId,
        slug: "lumigap-history-qa-university",
        name: "Đại học Kiểm thử Lịch sử LumiGap (Demo)",
        hostInstitution: false,
        verificationPolicy: { allowInstitutionalEmailVerification: false },
      },
    });

    const accounts = [
      { id: lecturerId, email: "history.mentor@lumigap-history.test", name: "TS. Nguyễn Hoàng Bảo (Demo)", role: "lecturer" as const, verified: true },
      { id: ownerId, email: "history.owner@lumigap-history.test", name: "Trần Minh Quân (Demo)", role: "student" as const, verified: false },
      { id: memberId, email: "history.member@lumigap-history.test", name: "Lê Khánh Linh (Demo)", role: "student" as const, verified: false },
    ];

    for (const acc of accounts) {
      const existing = await tx.user.findUnique({ where: { email: acc.email } });
      if (existing) continue;
      const isLec = acc.role === "lecturer";
      await tx.user.create({
        data: {
          id: acc.id,
          email: acc.email,
          passwordHash,
          fullName: acc.name,
          role: "user",
          systemRole: "USER",
          academicProfileType: acc.role,
          institution: "Đại học Kiểm thử Lịch sử LumiGap (Demo)",
          researchInterests: ["Cybersecurity", "Software Engineering", "AI in Education"],
          emailVerifiedAt: anchor,
          onboardingCompletedAt: anchor,
        },
      });
      await tx.userEmail.create({
        data: { userId: acc.id, normalizedEmail: acc.email, isPrimary: true, purpose: "ACCOUNT", verifiedAt: anchor },
      });
      await tx.academicProfile.create({
        data: {
          userId: acc.id,
          publicHandle: `demo.${acc.email.split("@")[0]}`,
          primaryPosition: isLec ? "LECTURER" : "STUDENT",
          positionCategory: isLec ? "LECTURER" : "STUDENT",
          positionTitle: isLec ? "Giảng viên" : "Sinh viên",
          affiliationPosition: isLec ? "Giảng viên" : "Sinh viên",
          affiliationDepartment: "Khoa học Máy tính",
          academicRole: isLec ? "LECTURER" : "STUDENT",
          roleVerificationStatus: acc.verified ? "VERIFIED" : "SELF_DECLARED",
          roleVerificationMethod: acc.verified ? "MANUAL_REVIEW" : null,
          roleVerifiedAt: acc.verified ? anchor : null,
          identityStatus: acc.verified ? "VERIFIED" : "NOT_SUBMITTED",
          emailStatus: "VERIFIED",
          affiliationStatus: acc.verified ? "VERIFIED" : "NOT_SUBMITTED",
          positionStatus: acc.verified ? "VERIFIED" : "NOT_SUBMITTED",
          verificationStatus: acc.verified ? "VERIFIED" : "SELF_DECLARED",
          verifiedAt: acc.verified ? anchor : null,
          profileVisibility: "PUBLIC",
          showInResearcherSearch: true,
          onboardingCompletedAt: anchor,
          supportAvailability: { enabled: acc.verified, types: ["EXPERIMENT_DESIGN", "DATA_ANALYSIS", "ACADEMIC_WRITING"] },
          mentorshipEmailEnabled: false,
          notificationLocale: "vi",
        },
      });
      const caps = acc.verified ? ["BASIC_RESEARCH", "RESEARCH_SUPPORT", "STRUCTURED_REVIEW", "GAP_VALIDATION"] : ["BASIC_RESEARCH"];
      for (const cap of caps) {
        await tx.userCapability.create({ data: { userId: acc.id, capability: cap, source: "SYSTEM_POLICY_V1" } });
      }
    }

    async function ensureProject(key: string, title: string, summary: string, needs: string, areas: string[]) {
      const pid = fixtureId(`project:${key}`);
      const existing = await tx.project.findUnique({ where: { id: pid } });
      if (existing) return pid;
      await tx.project.create({
        data: {
          id: pid,
          ownerId,
          createdById: ownerId,
          creationKey: `history-qa-${key}`,
          title,
          description: summary,
          researchField: areas[0],
          researchAreas: areas,
          status: "ACTIVE",
          visibility: "PRIVATE",
          mentorshipDiscovery: "SEEKING_MENTOR",
          mentorshipSummary: summary,
          mentorshipResearchAreas: areas,
          mentorshipExpertise: ["Experimental Design", "Data Analysis"],
          mentorshipNeeds: needs,
        },
      });
      await tx.projectMember.create({ data: { projectId: pid, userId: ownerId, role: "OWNER", status: "ACTIVE" } });
      await tx.projectMember.create({ data: { projectId: pid, userId: memberId, role: "MEMBER", status: "ACTIVE" } });
      createdProjects++;
      return pid;
    }

    // Scenario C & M & N & O & Q: Accepted with structured scope confirmation, role changed PRIMARY -> SECONDARY, expanded access, private messages
    const pStructured = await ensureProject(
      "structured-active",
      "Đánh giá độ tin cậy mô hình RAG trong y khoa (Demo History)",
      "Nhóm xây dựng bộ kiểm thử ảo giác thông tin cho các hệ thống RAG tiếng Việt trong lĩnh vực y khoa.",
      "Cần cố vấn góp ý thiết kế thực nghiệm, phân tích thống kê và phản biện bản thảo.",
      ["AI in Healthcare", "Natural Language Processing"],
    );
    const reqStructuredId = fixtureId("req:structured-active");
    if (!(await tx.mentorshipRequest.findUnique({ where: { id: reqStructuredId } }))) {
      const tSent = offsetMs(anchor, -20 * 86400_000);
      const tMsg1 = offsetMs(tSent, 2 * 3600_000);
      const tMsg2 = offsetMs(tSent, 5 * 3600_000);
      const tAccepted = offsetMs(tSent, 24 * 3600_000);
      const tRoleChanged = offsetMs(tAccepted, 7 * 86400_000);
      const tAccessUpdated = offsetMs(tAccepted, 10 * 86400_000);

      await tx.mentorshipRequest.create({
        data: {
          id: reqStructuredId,
          projectId: pStructured,
          mentorUserId: lecturerId,
          requestedBy: ownerId,
          direction: "PROJECT_TO_LECTURER",
          mentorRole: "SECONDARY",
          status: "ACCEPTED",
          message: "Nhóm mong thầy đồng hành góp ý thiết kế thực nghiệm và phân tích kết quả cho đề tài RAG y khoa.",
          proposalVersion: 1,
          createdAt: tSent,
          respondedAt: tAccepted,
          idempotencyKey: "hist-qa-structured-active",
          invitationSnapshot: {
            project: {
              id: pStructured,
              title: "Đánh giá độ tin cậy mô hình RAG trong y khoa (Demo History)",
              summary: "Nhóm xây dựng bộ kiểm thử ảo giác thông tin cho các hệ thống RAG tiếng Việt (bản chụp gốc tại thời điểm gửi).",
              researchField: "AI in Healthcare",
              researchAreas: ["AI in Healthcare", "Natural Language Processing"],
              expertise: ["Experimental Design", "Data Analysis"],
              mentoringNeeds: "Cần cố vấn góp ý thiết kế thực nghiệm và phân tích thống kê.",
              stage: "PLANNING",
              discovery: "SEEKING_MENTOR",
              teamMemberCount: 2,
            },
            sender: { _id: ownerId, fullName: "Trần Minh Quân (Demo)", academicRole: "STUDENT", institutionName: "Đại học Kiểm thử Lịch sử LumiGap (Demo)" },
          } as Prisma.InputJsonValue,
          termsSnapshot: {
            proposalKind: "INVITATION",
            supportAreas: ["EXPERIMENT_DESIGN", "DATA_ANALYSIS", "ACADEMIC_WRITING"],
            availability: { frequency: "BIWEEKLY", duration: "1_SEMESTER", mode: "ONLINE" },
            consentConfirmedAt: tAccepted.toISOString(),
            consentActorId: lecturerId,
            needConfirmations: [
              { needId: "support-experiment_design", needTitle: "Thiết kế thực nghiệm", response: "CAN_SUPPORT" },
              { needId: "support-data_analysis", needTitle: "Phân tích dữ liệu", response: "CAN_SUPPORT" },
              { needId: "support-academic_writing", needTitle: "Phản biện bản thảo", response: "NEEDS_DISCUSSION" },
              { needId: "support-software_technical_guidance", needTitle: "Triển khai kỹ thuật", response: "OUTSIDE_SCOPE" },
            ],
          } as Prisma.InputJsonValue,
        },
      });

      const relId = fixtureId("rel:structured-active");
      await tx.mentorRelationship.create({
        data: {
          id: relId,
          projectId: pStructured,
          mentorUserId: lecturerId,
          sourceRequestId: reqStructuredId,
          mentorRole: "SECONDARY", // Changed later via consent flow from PRIMARY -> SECONDARY
          status: "ACTIVE",
          startedAt: tAccepted,
        },
      });

      const accId = fixtureId("acc:structured-active");
      await tx.mentorAccess.create({
        data: {
          id: accId,
          projectId: pStructured,
          requestId: reqStructuredId,
          relationshipId: relId,
          mentorUserId: lecturerId,
          preset: "ADVISOR",
          permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT", "PAPERS_VIEW", "MANUSCRIPTS_VIEW", "MANUSCRIPTS_COMMENT"],
          version: 3,
          configuredById: ownerId,
          createdAt: tSent,
        },
      });

      await tx.mentorAccessEvent.createMany({
        data: [
          {
            id: fixtureId("accevt:structured:accepted"),
            projectId: pStructured,
            accessId: accId,
            actorId: lecturerId,
            type: "ACCESS_ACCEPTED",
            details: { preset: "ADVISOR", permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"], expiresAt: null },
            createdAt: tAccepted,
          },
          {
            id: fixtureId("accevt:structured:updated"),
            projectId: pStructured,
            accessId: accId,
            actorId: ownerId,
            type: "ACCESS_UPDATED",
            details: { preset: "ADVISOR", permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT", "PAPERS_VIEW", "MANUSCRIPTS_VIEW", "MANUSCRIPTS_COMMENT"] },
            createdAt: tAccessUpdated,
          },
        ],
      });

      await tx.projectActivity.create({
        data: {
          id: fixtureId("act:structured:role-applied"),
          projectId: pStructured,
          actorId: lecturerId,
          type: "MENTOR_ROLES_APPLIED",
          entityKind: "MENTOR_ROLES",
          entityId: fixtureId("role-prop:structured"),
          metadata: {
            assignments: [{ relationshipId: relId, mentorId: lecturerId, fullName: "TS. Nguyễn Hoàng Bảo (Demo)", from: "PRIMARY", to: "SECONDARY" }],
          },
          createdAt: tRoleChanged,
        },
      });

      await tx.mentorshipRequestMessage.createMany({
        data: [
          {
            id: fixtureId("msg:structured:1"),
            requestId: reqStructuredId,
            projectId: pStructured,
            authorId: lecturerId,
            body: "Nhóm cho thầy hỏi thêm về kích thước bộ dữ liệu đánh giá và tiêu chí gán nhãn ảo giác nhé.",
            clientKey: fixtureId("msgkey:structured:1"),
            createdAt: tMsg1,
          },
          {
            id: fixtureId("msg:structured:2"),
            requestId: reqStructuredId,
            projectId: pStructured,
            authorId: ownerId,
            body: "Dạ nhóm hiện có 300 câu hỏi lâm sàng công khai và 2 bạn chấm độc lập theo rubric 3 mức ạ.",
            clientKey: fixtureId("msgkey:structured:2"),
            createdAt: tMsg2,
          },
        ],
      });
      createdRequests++;
    }

    // Scenario E & S: Multiple separate mentoring episodes (Episode 1 ENDED + Episode 2 ACCEPTED/ACTIVE) on the same project
    const pMultiEpisode = await ensureProject(
      "multi-episode",
      "Phân tích lỗi học tập sinh viên bằng đồ thị tri thức (Demo History)",
      "Ứng dụng đồ thị tri thức để phát hiện lỗ hổng kiến thức nền tảng trong các môn lập trình.",
      "Góp ý thiết kế mô hình đồ thị và phương pháp đánh giá.",
      ["Education", "Artificial Intelligence"],
    );
    const reqEp1 = fixtureId("req:multi-ep1");
    if (!(await tx.mentorshipRequest.findUnique({ where: { id: reqEp1 } }))) {
      const t1Sent = offsetMs(anchor, -90 * 86400_000);
      const t1Acc = offsetMs(t1Sent, 12 * 3600_000);
      const t1End = offsetMs(t1Acc, 45 * 86400_000);
      await tx.mentorshipRequest.create({
        data: {
          id: reqEp1,
          projectId: pMultiEpisode,
          mentorUserId: lecturerId,
          requestedBy: ownerId,
          direction: "PROJECT_TO_LECTURER",
          mentorRole: "PRIMARY",
          status: "ACCEPTED",
          message: "Đợt 1: Nhờ thầy hướng dẫn giai đoạn khảo sát tài liệu và xây dựng đề cương.",
          createdAt: t1Sent,
          respondedAt: t1Acc,
          idempotencyKey: "hist-qa-ep1",
          invitationSnapshot: {
            project: {
              id: pMultiEpisode,
              title: "Phân tích lỗi học tập sinh viên bằng đồ thị tri thức (Demo History)",
              summary: "Giai đoạn 1: Khảo sát tài liệu về đồ thị tri thức trong giáo dục đại học.",
              researchField: "Education",
              researchAreas: ["Education"],
              expertise: ["Literature Review"],
              mentoringNeeds: "Định hướng tổng quan tài liệu.",
              stage: "PLANNING",
              discovery: "CLOSED",
              teamMemberCount: 2,
            },
            sender: { _id: ownerId, fullName: "Trần Minh Quân (Demo)" },
          } as Prisma.InputJsonValue,
        },
      });
      await tx.mentorRelationship.create({
        data: {
          id: fixtureId("rel:multi-ep1"),
          projectId: pMultiEpisode,
          mentorUserId: lecturerId,
          sourceRequestId: reqEp1,
          mentorRole: "PRIMARY",
          status: "ENDED",
          startedAt: t1Acc,
          endedAt: t1End,
          endedById: ownerId,
          endReason: "Hoàn thành giai đoạn đề cương học kỳ 1.",
        },
      });
      createdRequests++;
    }

    const reqEp2 = fixtureId("req:multi-ep2");
    if (!(await tx.mentorshipRequest.findUnique({ where: { id: reqEp2 } }))) {
      const t2Sent = offsetMs(anchor, -15 * 86400_000);
      const t2Acc = offsetMs(t2Sent, 6 * 3600_000);
      await tx.mentorshipRequest.create({
        data: {
          id: reqEp2,
          projectId: pMultiEpisode,
          mentorUserId: lecturerId,
          requestedBy: lecturerId,
          direction: "LECTURER_TO_PROJECT",
          mentorRole: "SECONDARY",
          status: "ACCEPTED",
          message: "Đợt 2: Thầy đề nghị tiếp tục đồng hành giai đoạn thực nghiệm và đánh giá mô hình.",
          createdAt: t2Sent,
          respondedAt: t2Acc,
          idempotencyKey: "hist-qa-ep2",
          termsSnapshot: {
            proposalKind: "FORMAL_PROPOSAL",
            supportAreas: ["EXPERIMENT_DESIGN", "DATA_ANALYSIS"],
            availability: { frequency: "MILESTONE_BASED", duration: "1_SEMESTER", mode: "HYBRID" },
            consentConfirmedAt: t2Acc.toISOString(),
            consentActorId: ownerId,
          } as Prisma.InputJsonValue,
        },
      });
      const rel2Id = fixtureId("rel:multi-ep2");
      await tx.mentorRelationship.create({
        data: {
          id: rel2Id,
          projectId: pMultiEpisode,
          mentorUserId: lecturerId,
          sourceRequestId: reqEp2,
          mentorRole: "SECONDARY",
          status: "ACTIVE",
          startedAt: t2Acc,
        },
      });
      // Scenario P: Active relationship whose access was subsequently revoked
      await tx.mentorAccess.create({
        data: {
          id: fixtureId("acc:multi-ep2"),
          projectId: pMultiEpisode,
          requestId: reqEp2,
          relationshipId: rel2Id,
          mentorUserId: lecturerId,
          preset: "ADVISOR",
          permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"],
          version: 2,
          revokedAt: offsetMs(t2Acc, 3 * 86400_000),
          configuredById: ownerId,
          createdAt: t2Sent,
        },
      });
      createdRequests++;
    }

    // Scenarios F, G, H, I, K, L: Declined, Withdrawn, Expired, Closed capacity, Partial snapshot, Multi-revision counter-proposal
    const terminalFixtures: Array<{
      key: string;
      title: string;
      status: string;
      direction: "PROJECT_TO_LECTURER" | "LECTURER_TO_PROJECT";
      role: string;
      daysAgo: number;
      responseNote?: string;
      closeReason?: string;
      partialSnapshot?: boolean;
    }> = [
      {
        key: "declined",
        title: "Nhận diện gian lận học thuật qua hành vi gõ phím (Demo History)",
        status: "DECLINED",
        direction: "PROJECT_TO_LECTURER",
        role: "PRIMARY",
        daysAgo: 12,
        responseNote: "Học kỳ này thầy đã đủ số nhóm hướng dẫn nên xin phép hẹn nhóm ở học kỳ sau.",
      },
      {
        key: "withdrawn",
        title: "Tối ưu hóa truy vấn đồ thị phân tán trên biên (Demo History)",
        status: "CANCELED_BY_PROJECT",
        direction: "PROJECT_TO_LECTURER",
        role: "UNASSIGNED",
        daysAgo: 18,
      },
      {
        key: "expired",
        title: "Hệ thống gợi ý tài liệu nghiên cứu đa ngôn ngữ (Demo History)",
        status: "EXPIRED",
        direction: "LECTURER_TO_PROJECT",
        role: "SECONDARY",
        daysAgo: 25,
        closeReason: "REQUEST_EXPIRED",
      },
      {
        key: "closed-capacity",
        title: "Phát hiện mã độc Android bằng biểu diễn đồ thị luồng điều khiển (Demo History)",
        status: "CLOSED_CAPACITY_REACHED",
        direction: "PROJECT_TO_LECTURER",
        role: "PRIMARY",
        daysAgo: 30,
        closeReason: "MENTOR_POSITION_FILLED",
        partialSnapshot: true,
      },
    ];

    for (const f of terminalFixtures) {
      const pid = await ensureProject(
        f.key,
        f.title,
        `Tóm tắt nghiên cứu mẫu cho kịch bản ${f.status}.`,
        "Cần góp ý phương pháp và đánh giá kết quả.",
        ["Software Engineering"],
      );
      const rid = fixtureId(`req:${f.key}`);
      if (await tx.mentorshipRequest.findUnique({ where: { id: rid } })) continue;
      const tSent = offsetMs(anchor, -f.daysAgo * 86400_000);
      const tDone = offsetMs(tSent, 18 * 3600_000);
      await tx.mentorshipRequest.create({
        data: {
          id: rid,
          projectId: pid,
          mentorUserId: lecturerId,
          requestedBy: f.direction === "LECTURER_TO_PROJECT" ? lecturerId : ownerId,
          direction: f.direction,
          mentorRole: f.role,
          status: f.status,
          message: `Lời mời mẫu phục vụ kiểm thử trạng thái ${f.status}.`,
          responseNote: f.responseNote ?? null,
          closeReason: f.closeReason ?? null,
          createdAt: tSent,
          respondedAt: tDone,
          idempotencyKey: `hist-qa-${f.key}`,
          ...(f.partialSnapshot
            ? { invitationSnapshot: { project: { id: pid, title: f.title, summary: "Bản chụp một phần (chưa lưu hồ sơ người gửi)." } } as Prisma.InputJsonValue }
            : {}),
        },
      });
      createdRequests++;
    }

    // Scenario L: Multi-revision counter-proposal chain (v1 SUPERSEDED -> v2 ACCEPTED)
    const pRevision = await ensureProject(
      "multi-revision",
      "Kiểm chứng tính công bằng của mô hình chấm điểm tự động (Demo History)",
      "Nghiên cứu sai lệch nhân khẩu học trong các hệ thống chấm bài tự động.",
      "Cần trao đổi về phương pháp đo lường độ công bằng và phạm vi đồng hành.",
      ["Artificial Intelligence", "Education"],
    );
    const reqV1 = fixtureId("req:rev-v1");
    const reqV2 = fixtureId("req:rev-v2");
    if (!(await tx.mentorshipRequest.findUnique({ where: { id: reqV1 } }))) {
      const tV1 = offsetMs(anchor, -8 * 86400_000);
      const tV2 = offsetMs(tV1, 8 * 3600_000);
      const tV2Acc = offsetMs(tV2, 6 * 3600_000);
      await tx.mentorshipRequest.create({
        data: {
          id: reqV1,
          projectId: pRevision,
          mentorUserId: lecturerId,
          requestedBy: ownerId,
          direction: "PROJECT_TO_LECTURER",
          mentorRole: "PRIMARY",
          status: "SUPERSEDED",
          proposalVersion: 1,
          message: "Bản đề nghị v1: Mời thầy làm cố vấn chính.",
          createdAt: tV1,
          respondedAt: tV2,
          closeReason: "TERMS_COUNTER_PROPOSED",
          idempotencyKey: "hist-qa-rev-v1",
          termsSnapshot: {
            proposalKind: "INVITATION",
            supportAreas: ["RESEARCH_METHODOLOGY", "DATA_ANALYSIS"],
            availability: { frequency: "WEEKLY", duration: "2_SEMESTERS", mode: "ONLINE" },
          } as Prisma.InputJsonValue,
        },
      });
      await tx.mentorshipRequest.create({
        data: {
          id: reqV2,
          projectId: pRevision,
          mentorUserId: lecturerId,
          requestedBy: lecturerId,
          direction: "LECTURER_TO_PROJECT",
          mentorRole: "SECONDARY",
          status: "ACCEPTED",
          proposalVersion: 2,
          previousRequestId: reqV1,
          message: "Bản điều chỉnh v2: Thầy đề xuất tham gia vai trò Cố vấn phụ và gặp 2 tuần/lần.",
          createdAt: tV2,
          respondedAt: tV2Acc,
          idempotencyKey: "hist-qa-rev-v2",
          termsSnapshot: {
            proposalKind: "COUNTER_PROPOSAL",
            supportAreas: ["RESEARCH_METHODOLOGY"],
            availability: { frequency: "BIWEEKLY", duration: "1_SEMESTER", mode: "ONLINE" },
            changeSummary: "Điều chỉnh vai trò sang Cố vấn phụ và tần suất 2 tuần/lần.",
            consentConfirmedAt: tV2Acc.toISOString(),
            consentActorId: ownerId,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.mentorRelationship.create({
        data: {
          id: fixtureId("rel:rev-v2"),
          projectId: pRevision,
          mentorUserId: lecturerId,
          sourceRequestId: reqV2,
          mentorRole: "SECONDARY",
          status: "ACTIVE",
          startedAt: tV2Acc,
        },
      });
      createdRequests += 2;
    }

    // Also log existence of reference demo project if present (without mutating it!)
    const refSecurityReq = await tx.mentorshipRequest.findUnique({ where: { id: demoId("request.security") }, select: { id: true } });
    console.log("Reference demo security request present:", Boolean(refSecurityReq));
  }, { timeout: 30_000 });

  console.log(`Mentorship history QA fixtures complete: ${createdProjects} new projects, ${createdRequests} new requests (existing preserved).`);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("seed-mentorship-history-demo.ts")) runMentorshipHistorySeed()
  .catch(err => {
    console.error("Mentorship history QA seed failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(disconnectPostgres);
