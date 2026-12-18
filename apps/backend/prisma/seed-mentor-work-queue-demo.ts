/**
 * Idempotent development-only fixture seeder for the Lecturer Academic Work Queue.
 *
 * Covers realistic lifecycle scenarios (A–Q) including the exact review regression fixture:
 * - LumiGap (Demo Work Queue): Manuscript v1 Round 1 submitted 25/11/2026 + v2 Round 2 DRAFT in progress
 * - Manuscript reviews: not started (ACCEPTED), pending acceptance (REQUESTED), in progress with draft,
 *   resubmitted awaiting review with unresolved revision items, waiting on team (REVISION_REQUESTED), completed (DONE)
 * - Research proposal review
 * - Unanswered research question & question awaiting group response
 * - Assigned lecturer tasks: normal, explicit high/urgent priority, with deadline, overdue, undated,
 *   and blocked due to missing manuscript share (MANUSCRIPT_NOT_SHARED)
 * - Read-only archived project work
 * - Multiple projects and >20 items to exercise server-side pagination
 *
 * Safety guards:
 * - Refuses to run in production or against non-loopback databases.
 * - Uses isolated `@lumigap-workqueue.test` accounts and deterministic UUIDs.
 * - Never resets the database or mutates real user data.
 *
 * Run:
 *   pnpm --filter backend exec tsx prisma/seed-mentor-work-queue-demo.ts
 */
import "../src/config/load-env.js";
import { createHash, randomBytes } from "node:crypto";
import { env } from "../src/config/env.js";
import { getPrisma, disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { passwordService } from "../src/modules/auth/password.service.js";

if (env.NODE_ENV === "production") {
  throw new Error("Refusing to run dev work-queue demo seeder in production.");
}
const dbHost = new URL(env.DATABASE_URL ?? "").hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(dbHost)) {
  throw new Error(`Refusing to seed work-queue demo fixtures against non-loopback host: ${dbHost}`);
}

const deterministicId = (key: string): string => {
  const hex = createHash("sha256").update(`lumigap-workqueue-demo-v1:${key}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

export async function runMentorWorkQueueSeed(seedPassword?: string) {
  const prisma = getPrisma();
  const demoPassword = seedPassword || process.env.MENTORSHIP_DEMO_PASSWORD || `WorkQDemo-${randomBytes(8).toString("hex")}`;
  const passwordHash = await passwordService.hash(demoPassword);

  const lecturerId = deterministicId("user:lecturer");
  const ownerAId = deterministicId("user:owner-a");
  const ownerBId = deterministicId("user:owner-b");
  const memberId = deterministicId("user:member-a");

  const projectPrimaryId = deterministicId("project:lumigap-queue");
  const projectSecondaryId = deterministicId("project:healthcare-queue");
  const projectArchivedId = deterministicId("project:archived-queue");

  const now = new Date();
  const daysFromNow = (days: number) => new Date(now.getTime() + days * 86_400_000);
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

  await prisma.$transaction(async tx => {
    const users = [
      { id: lecturerId, email: "lecturer.queue@lumigap-workqueue.test", fullName: "TS. Phạm Bảo Ngọc (Work Queue Demo)", role: "LECTURER" as const, verified: true },
      { id: ownerAId, email: "thanh.queue@lumigap-workqueue.test", fullName: "Nguyễn Đình Thanh (Demo)", role: "STUDENT" as const, verified: false },
      { id: ownerBId, email: "vy.queue@lumigap-workqueue.test", fullName: "Lê Thảo Vy (Demo)", role: "STUDENT" as const, verified: false },
      { id: memberId, email: "quan.queue@lumigap-workqueue.test", fullName: "Trần Minh Quân (Demo)", role: "STUDENT" as const, verified: false },
    ];

    for (const u of users) {
      await tx.user.upsert({
        where: { id: u.id },
        update: {},
        create: {
          id: u.id,
          email: u.email,
          passwordHash,
          fullName: u.fullName,
          academicProfileType: u.role.toLowerCase(),
          institution: "Viện Kiểm thử LumiGap (Demo)",
          researchInterests: ["Artificial Intelligence", "Software Engineering"],
          emailVerifiedAt: hoursAgo(72),
          onboardingCompletedAt: hoursAgo(72),
          isActive: true,
          accountStatus: "ACTIVE",
        },
      });
      await tx.academicProfile.upsert({
        where: { userId: u.id },
        update: {},
        create: {
          userId: u.id,
          publicHandle: `demo.queue.${u.id.slice(0, 8)}`,
          academicRole: u.role,
          positionCategory: u.role,
          positionTitle: u.verified ? "Giảng viên" : "Sinh viên",
          headline: u.verified ? "Giảng viên AI và phương pháp nghiên cứu (Demo)" : "Sinh viên nghiên cứu phần mềm (Demo)",
          biography: "Hồ sơ giả lập dành cho kiểm thử local, không đại diện cho cá nhân thực.",
          skills: ["Python", "Experimental Design"],
          expertiseAreas: ["Artificial Intelligence", "Software Engineering"],
          researchKeywords: ["LLM Evaluation", "Research Methodology"],
          emailStatus: "VERIFIED",
          profileVisibility: "PUBLIC",
          supportAvailability: { enabled: u.verified, types: ["RESEARCH_DIRECTION", "RESEARCH_METHODOLOGY", "ACADEMIC_WRITING"], preferredTopics: ["Artificial Intelligence"], maxActiveProjects: 5 },
          mentorshipEmailEnabled: false,
          onboardingCompletedAt: hoursAgo(72),
          primaryPosition: u.role,
          roleVerificationStatus: u.verified ? "VERIFIED" : "SELF_DECLARED",
          positionStatus: u.verified ? "VERIFIED" : "NOT_SUBMITTED",
        },
      });
      await tx.userEmail.upsert({ where: { normalizedEmail: u.email }, update: {}, create: { userId: u.id, normalizedEmail: u.email, isPrimary: true, purpose: "ACCOUNT", verifiedAt: hoursAgo(72) } });
    }

    const projects = [
      { id: projectPrimaryId, ownerId: ownerAId, title: "LumiGap (Work Queue Demo)", researchField: "Software Engineering", status: "ACTIVE", researchStage: "REVIEW" },
      { id: projectSecondaryId, ownerId: ownerBId, title: "Clinical LLM Evaluation (Demo)", researchField: "AI in Healthcare", status: "ACTIVE", researchStage: "WRITING" },
      { id: projectArchivedId, ownerId: ownerAId, title: "Archived Study 2025 (Demo)", researchField: "Education", status: "ARCHIVED", researchStage: "REVIEW" },
    ];

    const accessByProject = new Map<string, { accessId: string; relationshipId: string }>();

    for (const p of projects) {
      await tx.project.upsert({
        where: { id: p.id },
        update: {},
        create: {
          id: p.id,
          ownerId: p.ownerId,
          title: p.title,
          researchField: p.researchField,
          status: p.status,
          researchStage: p.researchStage,
        },
      });
      for (const userId of [p.ownerId, memberId]) {
        await tx.projectMember.upsert({ where: { projectId_userId: { projectId: p.id, userId } }, update: {}, create: { projectId: p.id, userId, role: userId === p.ownerId ? "OWNER" : "MEMBER", status: "ACTIVE", mentorshipProfileShared: true } });
      }
      const reqId = deterministicId(`mentorship-req:${p.id}`);
      const relId = deterministicId(`mentorship-rel:${p.id}`);
      const accId = deterministicId(`mentorship-acc:${p.id}`);
      const sentAt = hoursAgo(240);
      const acceptedAt = hoursAgo(236);
      await tx.mentorshipRequest.upsert({
        where: { id: reqId },
        update: {},
        create: {
          id: reqId,
          projectId: p.id,
          requestedBy: p.ownerId,
          mentorUserId: lecturerId,
          direction: "PROJECT_TO_LECTURER",
          status: "ACCEPTED",
          mentorRole: "PRIMARY",
          createdAt: sentAt,
          respondedAt: acceptedAt,
          expiresAt: daysFromNow(30),
        },
      });
      await tx.mentorRelationship.upsert({
        where: { id: relId },
        update: {},
        create: {
          id: relId,
          projectId: p.id,
          mentorUserId: lecturerId,
          sourceRequestId: reqId,
          mentorRole: "PRIMARY",
          status: "ACTIVE",
          startedAt: acceptedAt,
        },
      });
      await tx.mentorAccess.upsert({
        where: { id: accId },
        update: {},
        create: {
          id: accId,
          projectId: p.id,
          requestId: reqId,
          relationshipId: relId,
          mentorUserId: lecturerId,
          configuredById: p.ownerId,
          permissions: ["OVERVIEW_VIEW", "TASKS_VIEW", "SUBMISSIONS_VIEW", "MANUSCRIPTS_VIEW", "MANUSCRIPTS_REVIEW", "MENTOR_CHAT"],
        },
      });
      accessByProject.set(p.id, { accessId: accId, relationshipId: relId });
    }

    // Shared review template
    const templateId = deterministicId("template:workq");
    const templateVersionId = deterministicId("template-ver:workq");
    await tx.reviewTemplate.upsert({
      where: { id: templateId },
      update: {},
      create: { id: templateId, name: "Guided Academic Feedback (Demo)", status: "PUBLISHED" },
    });
    await tx.reviewTemplateVersion.upsert({
      where: { id: templateVersionId },
      update: {},
      create: {
        id: templateVersionId,
        templateId,
        versionNumber: 1,
        reviewMode: "GUIDED_FEEDBACK",
        status: "PUBLISHED",
        publishedAt: hoursAgo(200),
      },
    });

    await tx.reviewTemplate.updateMany({ where: { id: templateId, activeVersionId: null }, data: { activeVersionId: templateVersionId } });

    // Helper to seed a review scenario
    const seedReview = async (cfg: {
      key: string;
      projectId: string;
      requesterId: string;
      title: string;
      submissionType: "RESEARCH_PAPER" | "RESEARCH_PROPOSAL";
      status: "REQUESTED" | "ACCEPTED" | "IN_REVIEW" | "RESUBMITTED" | "REVISION_REQUESTED" | "COMPLETED";
      revisions: number;
      dueAt: Date | null;
      rounds: Array<{ roundNumber: number; revisionIndex: number; status: "DRAFT" | "SUBMITTED"; submittedAt: Date | null; updatedAt: Date; unresolvedItems?: number }>;
    }) => {
      const { accessId } = accessByProject.get(cfg.projectId)!;
      const subId = deterministicId(`sub:${cfg.key}`);
      const revIds = Array.from({ length: cfg.revisions }, (_, i) => deterministicId(`rev:${cfg.key}:${i + 1}`));
      const existingSubmission = await tx.submission.findUnique({ where: { id: subId } });
      if (existingSubmission) return; // Preserve decisions and current revisions on reruns.
      await tx.submission.upsert({
        where: { id: subId },
        update: {},
        create: {
          id: subId,
          projectId: cfg.projectId,
          createdById: cfg.requesterId,
          title: cfg.title,
          submissionType: cfg.submissionType,
          currentRevisionNumber: cfg.revisions,
        },
      });
      for (let i = 0; i < revIds.length; i++) {
        await tx.submissionRevision.upsert({
          where: { id: revIds[i]! },
          update: {},
          create: {
            id: revIds[i]!,
            submissionId: subId,
            revisionNumber: i + 1,
            uploadedById: cfg.requesterId,
            contentType: "MARKDOWN",
            contentSnapshot: `# ${cfg.title} (v${i + 1})\n\nSynthetic research draft for work queue verification.`,
            sizeBytes: Buffer.byteLength(`# ${cfg.title} (v${i + 1})\n\nSynthetic research draft for work queue verification.`),
          },
        });
      }
      const currentRevId = revIds[revIds.length - 1]!;
      await tx.submission.update({ where: { id: subId }, data: { currentRevisionId: currentRevId } });
      await tx.mentorResourceShare.upsert({
        where: { id: deterministicId(`share:${cfg.key}`) },
        update: {},
        create: {
          id: deterministicId(`share:${cfg.key}`),
          accessId,
          projectId: cfg.projectId,
          kind: "SUBMISSION",
          resourceId: subId,
          sharedById: cfg.requesterId,
          title: cfg.title,
          content: "Shared for mentor review",
        },
      });
      const reqId = deterministicId(`rreq:${cfg.key}`);
      const assignId = deterministicId(`rass:${cfg.key}`);
      await tx.reviewRequest.upsert({
        where: { id: reqId },
        update: {},
        create: {
          id: reqId,
          projectId: cfg.projectId,
          submissionId: subId,
          artifactRevisionId: currentRevId,
          templateVersionId,
          requesterId: cfg.requesterId,
          origin: "MENTOR_GUIDANCE",
          status: cfg.status,
          dueAt: cfg.dueAt,
          completedAt: cfg.status === "COMPLETED" ? hoursAgo(4) : null,
        },
      });
      await tx.reviewerAssignment.upsert({
        where: { id: assignId },
        update: {},
        create: {
          id: assignId,
          submissionId: subId,
          reviewRequestId: reqId,
          artifactRevisionId: currentRevId,
          mentorAccessId: accessId,
          reviewerId: lecturerId,
          assignedById: cfg.requesterId,
          anonymousCode: `workq-${cfg.key}`,
          status: cfg.status === "COMPLETED" ? "completed" : cfg.status === "REQUESTED" ? "assigned" : "accepted",
          completedAt: cfg.status === "COMPLETED" ? hoursAgo(4) : null,
          dueAt: cfg.dueAt,
        },
      });
      for (const rd of cfg.rounds) {
        const reviewId = deterministicId(`hrev:${cfg.key}:r${rd.roundNumber}`);
        await tx.humanReview.upsert({
          where: { id: reviewId },
          update: {},
          create: {
            id: reviewId,
            assignmentId: assignId,
            reviewerId: lecturerId,
            submissionId: subId,
            revisionId: revIds[rd.revisionIndex]!,
            templateId,
            templateVersionId,
            roundNumber: rd.roundNumber,
            status: rd.status,
            overallComment: rd.status === "SUBMITTED" ? "Bản thảo có câu hỏi rõ ràng. Cần mô tả đầy đủ cỡ mẫu, quy trình đánh giá và giới hạn của kết quả giả lập." : "Đang kiểm tra phương pháp và phản hồi chỉnh sửa của nhóm.",
            keyStrengths: "Phạm vi nghiên cứu cụ thể và có thiết kế đối chứng.",
            keyConcerns: "Cần làm rõ phương pháp chọn mẫu và kiểm soát sai lệch.",
            overallAssessment: rd.status === "SUBMITTED" ? (cfg.status === "COMPLETED" ? "STRONG" : "MAJOR_REVISION") : null,
            reviewerAcademicRole: "LECTURER",
            submittedAt: rd.submittedAt,
            updatedAt: rd.updatedAt,
          },
        });
        for (let pos = 1; pos <= (rd.unresolvedItems ?? 0); pos++) {
          await tx.reviewRevisionItem.upsert({
            where: { id: deterministicId(`rri:${cfg.key}:r${rd.roundNumber}:${pos}`) },
            update: {},
            create: {
              id: deterministicId(`rri:${cfg.key}:r${rd.roundNumber}:${pos}`),
              reviewId,
              position: pos,
              priority: "MAJOR",
              description: `Yêu cầu làm rõ thiết kế thực nghiệm #${pos}`,
              status: "OPEN",
            },
          });
        }
      }
    };

    // Scenario C (§54 Regression): Rev 1 Round 1 submitted 25/11/2026, Rev 2 Round 2 DRAFT in progress
    await seedReview({
      key: "lumigap-r2-draft",
      projectId: projectPrimaryId,
      requesterId: ownerAId,
      title: "LumiGap (Work Queue Demo)",
      submissionType: "RESEARCH_PAPER",
      status: "IN_REVIEW",
      revisions: 2,
      dueAt: null,
      rounds: [
        { roundNumber: 1, revisionIndex: 0, status: "SUBMITTED", submittedAt: new Date("2026-11-25T10:20:00.000Z"), updatedAt: new Date("2026-11-25T10:20:00.000Z"), unresolvedItems: 2 },
        { roundNumber: 2, revisionIndex: 1, status: "DRAFT", submittedAt: null, updatedAt: new Date("2026-11-26T09:57:00.000Z") },
      ],
    });

    // Scenario A & L: Manuscript review not started with deadline
    await seedReview({
      key: "manuscript-not-started",
      projectId: projectPrimaryId,
      requesterId: ownerAId,
      title: "Đánh giá thực nghiệm mô hình trích xuất khoảng trống",
      submissionType: "RESEARCH_PAPER",
      status: "ACCEPTED",
      revisions: 1,
      dueAt: daysFromNow(3),
      rounds: [],
    });

    // Scenario F: Review invitation requiring acceptance
    await seedReview({
      key: "manuscript-requested",
      projectId: projectSecondaryId,
      requesterId: ownerBId,
      title: "Đánh giá chuẩn lâm sàng cho LLM y khoa",
      submissionType: "RESEARCH_PAPER",
      status: "REQUESTED",
      revisions: 1,
      dueAt: daysFromNow(5),
      rounds: [],
    });

    // Scenario G: Proposal review
    await seedReview({
      key: "proposal-v1",
      projectId: projectPrimaryId,
      requesterId: ownerAId,
      title: "Đề cương nghiên cứu kiến trúc hỗ trợ tổng quan tài liệu",
      submissionType: "RESEARCH_PROPOSAL",
      status: "ACCEPTED",
      revisions: 1,
      dueAt: daysFromNow(4),
      rounds: [],
    });

    // Scenario D: Waiting on team (REVISION_REQUESTED)
    await seedReview({
      key: "manuscript-waiting",
      projectId: projectPrimaryId,
      requesterId: ownerAId,
      title: "Phân tích độ tin cậy trích dẫn tự động",
      submissionType: "RESEARCH_PAPER",
      status: "REVISION_REQUESTED",
      revisions: 1,
      dueAt: null,
      rounds: [
        { roundNumber: 1, revisionIndex: 0, status: "SUBMITTED", submittedAt: hoursAgo(30), updatedAt: hoursAgo(30), unresolvedItems: 1 },
      ],
    });

    // Scenario E: Completed review
    await seedReview({
      key: "manuscript-completed",
      projectId: projectSecondaryId,
      requesterId: ownerBId,
      title: "Tổng quan hệ thống mô hình y tế 2026",
      submissionType: "RESEARCH_PAPER",
      status: "COMPLETED",
      revisions: 1,
      dueAt: null,
      rounds: [
        { roundNumber: 1, revisionIndex: 0, status: "SUBMITTED", submittedAt: hoursAgo(96), updatedAt: hoursAgo(96) },
      ],
    });

    // Scenario H & I: Research questions (open awaiting lecturer & answered waiting for team)
    const planId = deterministicId("plan:primary");
    const planRevId = deterministicId("plan-rev:primary:1");
    await tx.researchPlan.upsert({
      where: { projectId: projectPrimaryId },
      update: {},
      create: { id: planId, projectId: projectPrimaryId },
    });
    const planRow = await tx.researchPlan.findUniqueOrThrow({ where: { projectId: projectPrimaryId } });
    await tx.planRevision.upsert({
      where: { id: planRevId },
      update: {},
      create: { id: planRevId, projectId: projectPrimaryId, planId: planRow.id, version: 1, snapshot: {} },
    });
    await tx.planShare.upsert({
      where: { id: deterministicId("plan-share:primary:1") },
      update: {},
      create: {
        id: deterministicId("plan-share:primary:1"),
        projectId: projectPrimaryId,
        relationshipId: accessByProject.get(projectPrimaryId)!.relationshipId,
        revisionId: planRevId,
        sharedById: ownerAId,
      },
    });
    await tx.projectDiscussion.upsert({
      where: { id: deterministicId("q:open") },
      update: {},
      create: {
        id: deterministicId("q:open"),
        projectId: projectPrimaryId,
        authorId: ownerAId,
        title: "Tư vấn phương pháp chọn cỡ mẫu đánh giá",
        body: "Nhóm phân vân giữa thiết kế within-subject và between-subject cho 40 sinh viên.",
        category: "MENTOR_QUESTION",
        targetKind: "PLAN_REVISION",
        targetId: planRevId,
        mentorRelationshipId: accessByProject.get(projectPrimaryId)!.relationshipId,
        status: "OPEN",
        clientKey: deterministicId("ck:q:open"),
      },
    });
    const waitingQId = deterministicId("q:waiting");
    await tx.projectDiscussion.upsert({
      where: { id: waitingQId },
      update: {},
      create: {
        id: waitingQId,
        projectId: projectPrimaryId,
        authorId: ownerAId,
        title: "Làm rõ tiêu chí loại trừ tài liệu",
        body: "Nhóm đã đề xuất 3 tiêu chí loại trừ, nhờ thầy/cô góp ý.",
        category: "MENTOR_QUESTION",
        targetKind: "PLAN_REVISION",
        targetId: planRevId,
        mentorRelationshipId: accessByProject.get(projectPrimaryId)!.relationshipId,
        status: "OPEN",
        clientKey: deterministicId("ck:q:waiting"),
      },
    });
    await tx.projectTeamMessage.upsert({
      where: { id: deterministicId("qmsg:waiting:reply") },
      update: {},
      create: {
        id: deterministicId("qmsg:waiting:reply"),
        projectId: projectPrimaryId,
        threadId: waitingQId,
        senderId: lecturerId,
        content: "Cần bổ sung mốc thời gian công bố và tiêu chí đánh giá chất lượng.",
        clientKey: deterministicId("ck:qmsg:waiting:reply"),
      },
    });

    // Scenario K: Blocked task due to missing shared manuscript
    const unsharedSubId = deterministicId("sub:unshared");
    await tx.submission.upsert({
      where: { id: unsharedSubId },
      update: {},
      create: { id: unsharedSubId, projectId: projectPrimaryId, createdById: ownerAId, title: "Bản thảo chưa chia sẻ", submissionType: "RESEARCH_PAPER" },
    });
    await tx.projectTask.upsert({
      where: { id: deterministicId("task:blocked-unshared") },
      update: {},
      create: {
        id: deterministicId("task:blocked-unshared"),
        projectId: projectPrimaryId,
        title: "Cần góp ý bản thảo (v1): Phụ lục thống kê",
        description: "Nhóm nhờ xem phụ lục nhưng chưa bật chia sẻ bản thảo.",
        assigneeId: lecturerId,
        createdById: ownerAId,
        targetKind: "submission",
        targetId: unsharedSubId,
        status: "TODO",
        priority: "MEDIUM",
        clientKey: deterministicId("ck:task:blocked-unshared"),
      },
    });

    // Scenarios J, M, N, O, P, Q: Assigned tasks (overdue, explicit high, undated, archived read-only, plus pagination fill)
    const tasks: Array<{ key: string; projectId: string; ownerId: string; title: string; status: "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE"; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT"; dueAt: Date | null; blockedReason?: string }> = [
      { key: "overdue-1", projectId: projectPrimaryId, ownerId: ownerAId, title: "Rà soát danh mục tiêu chí đánh giá định lượng", status: "TODO", priority: "HIGH", dueAt: daysFromNow(-2) },
      { key: "blocked-reason", projectId: projectSecondaryId, ownerId: ownerBId, title: "Kiểm tra quy trình xin chấp thuận đạo đức", status: "BLOCKED", priority: "URGENT", dueAt: daysFromNow(2), blockedReason: "Chờ nhóm bổ sung mẫu phiếu đồng thuận người tham gia." },
      { key: "archived-ro", projectId: projectArchivedId, ownerId: ownerAId, title: "Xem tổng kết báo cáo dự án 2025", status: "TODO", priority: "LOW", dueAt: null },
    ];
    for (let idx = 1; idx <= 14; idx++) {
      tasks.push({
        key: `page-fill-${idx}`,
        projectId: idx % 2 === 0 ? projectSecondaryId : projectPrimaryId,
        ownerId: idx % 2 === 0 ? ownerBId : ownerAId,
        title: `Góp ý hạng mục chuẩn bị thực nghiệm #${idx}`,
        status: idx <= 10 ? "TODO" : "DONE",
        priority: idx % 5 === 0 ? "HIGH" : "MEDIUM",
        dueAt: idx % 3 === 0 ? daysFromNow(idx + 1) : null,
      });
    }

    for (const item of tasks) {
      await tx.projectTask.upsert({
        where: { id: deterministicId(`task:${item.key}`) },
        update: {},
        create: {
          id: deterministicId(`task:${item.key}`),
          projectId: item.projectId,
          title: item.title,
          description: `Công việc mẫu cho kiểm thử hàng đợi cố vấn (${item.key}).`,
          assigneeId: lecturerId,
          createdById: item.ownerId,
          status: item.status,
          priority: item.priority,
          dueAt: item.dueAt,
          blockedReason: item.blockedReason ?? "",
          completedAt: item.status === "DONE" ? hoursAgo(12) : null,
          completedById: item.status === "DONE" ? lecturerId : null,
          clientKey: deterministicId(`ck:task:${item.key}`),
        },
      });
    }
  }, { timeout: 60_000 });

  console.log("Seeded dev work-queue fixtures safely (lecturer.queue@lumigap-workqueue.test).");
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("seed-mentor-work-queue-demo.ts")) runMentorWorkQueueSeed()
  .catch(err => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPostgres();
  });
