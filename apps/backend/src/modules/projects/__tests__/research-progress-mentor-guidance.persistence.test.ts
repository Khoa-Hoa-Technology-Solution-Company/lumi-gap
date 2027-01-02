import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { mentorAccessService as access } from "../mentor-access.service.js";
import { mentorWorkspaceService as workspace } from "../mentor-workspace.service.js";
import { projectService } from "../project.service.js";
import { projectTasksService as tasks } from "../project-tasks.service.js";
import {
  acceptTaskProposalSchema,
  assignMentorTaskSchema,
  withdrawMentorTaskSchema,
  mentorFeedbackSchema,
  progressMetricsQuerySchema,
  reportTaskResultSchema,
  reviewMentorTaskResultSchema,
  mentorFeedbackStatusSchema,
} from "../dto/mentor-access.schema.js";
import { mentorWorkspaceQuerySchema } from "../dto/mentor-workspace.schema.js";
import { taskQuerySchema } from "../dto/project-workspace.schema.js";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";

vi.mock("../../../infrastructure/queue.js", async importOriginal => ({
  ...(await importOriginal<typeof import("../../../infrastructure/queue.js")>()),
  notificationQueue: { add: vi.fn().mockResolvedValue({}) },
  aiJobsQueue: { add: vi.fn().mockResolvedValue({}) },
}));
vi.mock("../../../infrastructure/file-storage.service.js", () => ({
  fileStorageService: new Proxy({}, {
    get() {
      return () => { throw Error("External general-file storage is disabled in persistence tests"); };
    },
  }),
}));

const enabled = process.env.RESEARCH_PROGRESS_INTEGRATION === "1";
if (enabled) {
  const url = new URL(process.env.DATABASE_URL!);
  if (!url.pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(url.hostname) || url.port !== "5433") {
    throw Error("Isolated local *_test PostgreSQL database only");
  }
}

describe("research progress & mentor guidance DTO contracts", () => {
  it("validates custom progress periods, structured task proposals, accept modes, and result reports", () => {
    expect(progressMetricsQuerySchema.safeParse({ preset: "CUSTOM" }).success).toBe(false);
    expect(progressMetricsQuerySchema.safeParse({ preset: "CUSTOM", from: "2026-11-20T00:00:00.000Z", to: "2026-11-10T00:00:00.000Z" }).success).toBe(false);
    expect(progressMetricsQuerySchema.safeParse({ preset: "7D" }).success).toBe(true);
    expect(
      mentorFeedbackSchema.safeParse({
        kind: "MESSAGE",
        body: "Verify control baseline",
        clientKey: randomUUID(),
        guidance: {
          type: "SUGGESTION",
          title: "Verify control baseline",
          responseRequested: true,
          taskProposal: { title: "Verify control baseline", expectedOutcome: "Document baseline table with 3 metrics", suggestedDueAt: "2026-12-15T00:00:00.000Z" },
        },
      }).success,
    ).toBe(true);
    expect(
      acceptTaskProposalSchema.safeParse({
        expectedVersion: 1,
        clientKey: randomUUID(),
        mode: "CREATE",
        response: "Accepted",
      }).success,
    ).toBe(false);
    expect(
      acceptTaskProposalSchema.safeParse({
        expectedVersion: 1,
        clientKey: randomUUID(),
        mode: "LINK",
        response: "Linked",
      }).success,
    ).toBe(false);
    expect(
      reportTaskResultSchema.safeParse({
        taskId: randomUUID(),
        summary: "Completed verification table",
        clientKey: randomUUID(),
      }).success,
    ).toBe(true);
  });
});

describe.skipIf(!enabled).sequential("Research Progress & Mentor Guidance PostgreSQL end-to-end", () => {
  const db = getPrisma();
  afterAll(disconnectPostgres);

  async function createUser(name: string, mentor = false) {
    const u = await db.user.create({
      data: {
        email: `${randomUUID()}@progress-guidance.invalid`,
        fullName: name,
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
      },
    });
    await db.academicProfile.create({
      data: {
        userId: u.id,
        academicRole: mentor ? "LECTURER" : "STUDENT",
        primaryPosition: mentor ? "LECTURER" : "STUDENT",
        roleVerificationStatus: mentor ? "VERIFIED" : "SELF_DECLARED",
        positionStatus: mentor ? "VERIFIED" : "NOT_SUBMITTED",
      },
    });
    return u.id;
  }

  async function attachMentor(projectId: string, ownerId: string, mentorId: string, permissions: string[], preset = "ADVISOR") {
    const req = await db.mentorshipRequest.create({
      data: { projectId, requestedBy: ownerId, mentorUserId: mentorId, status: "ACCEPTED" },
    });
    const rel = await db.mentorRelationship.create({
      data: { projectId, mentorUserId: mentorId, sourceRequestId: req.id, status: "ACTIVE" },
    });
    const policy = await db.mentorAccess.create({
      data: {
        projectId,
        requestId: req.id,
        relationshipId: rel.id,
        mentorUserId: mentorId,
        configuredById: ownerId,
        preset,
        permissions,
      },
    });
    return { requestId: req.id, relationshipId: rel.id, accessId: policy.id };
  }

  async function createFixture(secondMentorPreset = "ADVISOR") {
    const owner = await createUser("Student Lead");
    const member = await createUser("Student Member");
    const mentorA = await createUser("PGS.TS. Mentor A", true);
    const mentorB = await createUser("TS. Mentor B", true);
    const project = await createProjectFixture({
      data: { ownerId: owner, title: `Progress Study ${randomUUID().slice(0, 8)}`, status: "ACTIVE" },
    });
    await db.projectMember.create({ data: { projectId: project.id, userId: member, role: "MEMBER", status: "ACTIVE" } });
    const a = await attachMentor(project.id, owner, mentorA, ["OVERVIEW_VIEW", "MENTOR_CHAT", "GAPS_VIEW", "TASKS_VIEW", "TASKS_SUGGEST"]);
    const b = await attachMentor(project.id, owner, mentorB, ["OVERVIEW_VIEW", "MENTOR_CHAT"], secondMentorPreset);
    return { owner, member, mentorA, mentorB, projectId: project.id, accessA: a.accessId, accessB: b.accessId, relA: a.relationshipId };
  }

  it("computes canonical period vs cumulative metrics, persists immutable snapshots, and honors responseRequested in Work Queue", async () => {
    const f = await createFixture();
    const oldDate = new Date(Date.now() - 20 * 86_400_000);
    const recentDate = new Date(Date.now() - 2 * 86_400_000);

    // Seed old completed task (outside 7D) + recent completed task (inside 7D) + blocked task
    await db.projectTask.create({
      data: { projectId: f.projectId, title: "Old completed task", status: "DONE", completedAt: oldDate, createdById: f.owner, clientKey: randomUUID() },
    });
    await db.projectTask.create({
      data: { projectId: f.projectId, title: "Recent completed task", status: "DONE", completedAt: recentDate, createdById: f.owner, clientKey: randomUUID() },
    });
    await db.projectTask.create({
      data: { projectId: f.projectId, title: "Blocked dataset task", status: "BLOCKED", blockedReason: "Waiting for IRB", createdById: f.owner, clientKey: randomUUID() },
    });
    await db.researchGap.create({
      data: { userId: f.owner, projectId: f.projectId, title: "Gap 1", topic: "AI", normalizedTopic: "ai", description: "Desc", rationale: "Why", source: "PROJECT", origin: "HUMAN" },
    });

    const preview7d = await access.progressMetrics(f.projectId, f.owner, progressMetricsQuerySchema.parse({ preset: "7D", accessId: f.accessA }));
    expect(preview7d.inPeriod.tasksCompleted).toBe(1);
    expect(preview7d.cumulative.tasksCompleted).toBe(2);
    expect(preview7d.cumulative.tasksBlocked).toBe(1);
    expect(preview7d.cumulative.gapsCount).toBe(1);

    // Informational report (responseRequested: false) -> must NOT enter Mentor Work Queue
    const infoReport = await access.comment(
      f.projectId,
      f.owner,
      f.accessA,
      mentorFeedbackSchema.parse({
        kind: "MESSAGE",
        body: "Weekly FYI update",
        clientKey: randomUUID(),
        guidance: {
          type: "CHECK_IN",
          title: "Informational weekly note",
          responseRequested: false,
          checkIn: {
            completed: "Completed screening step",
            difficulties: "",
            questions: "",
            nextSteps: "Continue extraction",
            period: { preset: "7D" },
            includedSections: { metrics: true, tasks: true, milestones: true, screening: true, evidence: true, gaps: true, manuscripts: true },
          },
        },
      }),
    );
    expect((await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ projectId: f.projectId, status: "ALL" }))).items).toHaveLength(0);

    // Actionable report (responseRequested: true) -> enters Mentor Work Queue with guidanceType: "CHECK_IN"
    const reportClientKey = randomUUID();
    const reportPayload = mentorFeedbackSchema.parse({
      kind: "MESSAGE",
      body: "Progress report needing feedback",
      clientKey: reportClientKey,
      guidance: {
        type: "CHECK_IN",
        title: "Week 4 Progress Report",
        responseRequested: true,
        checkIn: {
          completed: "Finished recent task and identified Gap 1",
          difficulties: "Dataset IRB pending",
          questions: "Should we switch to synthetic benchmark?",
          nextSteps: "Draft evaluation protocol",
          period: { preset: "7D" },
          includedSections: { metrics: true, tasks: true, milestones: true, screening: true, evidence: true, gaps: true, manuscripts: true },
        },
      },
    });
    const actionableReport = await access.comment(f.projectId, f.owner, f.accessA, reportPayload);
    // Idempotent retry with same clientKey must succeed and return exact same ID
    expect(await access.comment(f.projectId, f.owner, f.accessA, reportPayload)).toEqual(actionableReport);

    // Mutate project AFTER sending report -> historical snapshot MUST stay immutable!
    await db.projectTask.create({
      data: { projectId: f.projectId, title: "Post-report task", status: "DONE", completedAt: new Date(), createdById: f.owner, clientKey: randomUUID() },
    });
    await db.researchGap.create({
      data: { userId: f.owner, projectId: f.projectId, title: "Gap 2 after report", topic: "AI", normalizedTopic: "ai", description: "Desc", rationale: "Why", source: "PROJECT", origin: "HUMAN" },
    });

    const thread = await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: actionableReport.id });
    const snapshot = thread.items[0]!.guidance?.checkIn?.metrics;
    expect(snapshot?.inPeriod.tasksCompleted).toBe(1);
    expect(snapshot?.cumulative.tasksCompleted).toBe(2);
    expect(snapshot?.cumulative.gapsCount).toBe(1);
    expect(thread.items[0]!.guidance?.checkIn?.provenance).toMatchObject({
      senderId: f.owner,
      recipientMentorId: f.mentorA,
      accessId: f.accessA,
    });

    const queue = await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ projectId: f.projectId, status: "ALL" }));
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0]).toMatchObject({
      id: `GUIDANCE:${actionableReport.id}`,
      guidanceType: "CHECK_IN",
      status: "TODO",
      needsAction: true,
    });
    expect(queue.items.some(i => i.sourceId === infoReport.id)).toBe(false);
  });

  it("enforces strict multi-mentor isolation and observer restrictions", async () => {
    const f = await createFixture();
    const shareA = await db.mentorResourceShare.create({
      data: { accessId: f.accessA, projectId: f.projectId, kind: "OVERVIEW", resourceId: f.projectId, title: "Mentor A Overview", content: "Scoped to A", sharedById: f.owner },
    });

    // Attempting to attach Mentor A's shareId inside a report to Mentor B MUST fail with 403!
    await expect(
      access.comment(
        f.projectId,
        f.owner,
        f.accessB,
        mentorFeedbackSchema.parse({
          kind: "MESSAGE",
          body: "Cross-mentor share attempt",
          clientKey: randomUUID(),
          guidance: {
            type: "CHECK_IN",
            title: "Report for Mentor B",
            responseRequested: true,
            checkIn: {
              completed: "Work done",
              difficulties: "",
              questions: "",
              nextSteps: "",
              period: { preset: "7D" },
              evidenceRefs: [{ kind: "SHARE", id: f.projectId, label: "Leak", shareId: shareA.id }],
            },
          },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Observer mentor (no MENTOR_CHAT) on a separate project cannot propose a task
    const obsProject = await createProjectFixture({
      data: { ownerId: f.owner, title: `Observer Study ${randomUUID().slice(0, 8)}`, status: "ACTIVE" },
    });
    const observerMentor = await createUser("Observer Mentor", true);
    const obs = await attachMentor(obsProject.id, f.owner, observerMentor, ["OVERVIEW_VIEW", "TASKS_VIEW"], "OBSERVER");
    await expect(
      access.comment(
        obsProject.id,
        observerMentor,
        obs.accessId,
        mentorFeedbackSchema.parse({
          kind: "MESSAGE",
          body: "Observer proposal",
          clientKey: randomUUID(),
          guidance: {
            type: "SUGGESTION",
            title: "Unauthorized proposal",
            responseRequested: true,
            taskProposal: { title: "Unauthorized proposal", expectedOutcome: "Should be rejected" },
          },
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    // Mentor A and Mentor B can make independent proposals without interfering with each other
    const propA = await access.comment(
      f.projectId,
      f.mentorA,
      f.accessA,
      mentorFeedbackSchema.parse({
        kind: "MESSAGE",
        body: "Run ablation study",
        clientKey: randomUUID(),
        guidance: {
          type: "SUGGESTION",
          title: "Run ablation study",
          responseRequested: true,
          taskProposal: { title: "Run ablation study", expectedOutcome: "Table comparing 3 ablations" },
        },
      }),
    );
    const propB = await access.comment(
      f.projectId,
      f.mentorB,
      f.accessB,
      mentorFeedbackSchema.parse({
        kind: "MESSAGE",
        body: "Expand ethics section",
        clientKey: randomUUID(),
        guidance: {
          type: "SUGGESTION",
          title: "Expand ethics section",
          responseRequested: true,
          taskProposal: { title: "Expand ethics section", expectedOutcome: "Add data privacy subsection" },
        },
      }),
    );

    const listA = await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { guidanceOnly: "true" });
    const listB = await access.feedback(f.projectId, f.mentorB, f.accessB, 1, undefined, { guidanceOnly: "true" });
    expect(listA.items.map(i => i.id)).toEqual([propA.id]);
    expect(listB.items.map(i => i.id)).toEqual([propB.id]);
  });

  it("handles full loop: report -> linked proposal -> atomic/idempotent accept -> task board filter -> result report -> mentor view -> revocation", async () => {
    const f = await createFixture();
    const shareA = await db.mentorResourceShare.create({
      data: { accessId: f.accessA, projectId: f.projectId, kind: "OVERVIEW", resourceId: f.projectId, title: "Shared evaluation brief", content: "Evaluation notes", sharedById: f.owner },
    });

    // 1. Student submits progress report
    const report = await access.comment(
      f.projectId,
      f.owner,
      f.accessA,
      mentorFeedbackSchema.parse({
        kind: "MESSAGE",
        body: "Progress update before experiment",
        clientKey: randomUUID(),
        guidance: {
          type: "CHECK_IN",
          title: "Pre-experiment Progress",
          responseRequested: true,
          checkIn: { completed: "Collected dataset", difficulties: "Metric choice", questions: "Which F1 variant?", nextSteps: "Run pilot", period: { preset: "7D" } },
        },
      }),
    );

    // 2. Mentor proposes a task linked to the progress report
    const proposal = await access.comment(
      f.projectId,
      f.mentorA,
      f.accessA,
      mentorFeedbackSchema.parse({
        kind: "MESSAGE",
        body: "Compute macro-F1 and micro-F1 on pilot split",
        clientKey: randomUUID(),
        guidance: {
          type: "SUGGESTION",
          title: "Pilot F1 comparison",
          responseRequested: true,
          taskProposal: {
            title: "Pilot F1 comparison",
            expectedOutcome: "Compare macro-F1 and micro-F1 with confidence intervals",
            suggestedDueAt: "2026-12-20T00:00:00.000Z",
            sourceFeedbackId: report.id,
          },
        },
      }),
    );

    // Report thread surfaces linkedProposals
    const reportThread = await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: report.id });
    expect(reportThread.items[0]!.linkedProposals?.map(p => p.id)).toEqual([proposal.id]);

    // 3. Partial failure rollback check: invalid assignee MUST roll back both task creation and proposal status!
    const stranger = await createUser("Outsider");
    await expect(
      access.acceptTaskProposal(
        f.projectId,
        f.owner,
        f.accessA,
        proposal.id,
        acceptTaskProposalSchema.parse({
          expectedVersion: 1,
          clientKey: randomUUID(),
          mode: "CREATE",
          title: "Pilot F1 comparison",
          description: "Compare macro-F1 and micro-F1",
          assigneeId: stranger,
          response: "Accepting with invalid assignee",
        }),
      ),
    ).rejects.toThrow();
    expect((await db.mentorFeedback.findUniqueOrThrow({ where: { id: proposal.id } })).status).toBe("PENDING");
    expect(await db.projectTask.count({ where: { projectId: f.projectId, targetId: proposal.id } })).toBe(0);

    // 4. Atomic & idempotent accept (CREATE mode)
    const acceptKey = randomUUID();
    const acceptInput = acceptTaskProposalSchema.parse({
      expectedVersion: 1,
      clientKey: acceptKey,
      mode: "CREATE",
      title: "Pilot F1 comparison",
      description: "Compare macro-F1 and micro-F1 with CI",
      assigneeId: f.member,
      dueAt: "2026-12-22T00:00:00.000Z",
      priority: "HIGH",
      response: "Team accepted and assigned to Student Member.",
    });
    const accepted = await access.acceptTaskProposal(f.projectId, f.owner, f.accessA, proposal.id, acceptInput);
    expect(accepted.status).toBe("ACCEPTED");
    // Retry with same clientKey returns exact same taskId without duplicate!
    expect(await access.acceptTaskProposal(f.projectId, f.owner, f.accessA, proposal.id, acceptInput)).toEqual(accepted);
    await expect(
      access.acceptTaskProposal(f.projectId, f.member, f.accessA, proposal.id, { ...acceptInput, clientKey: randomUUID() }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(await db.projectTask.count({ where: { projectId: f.projectId, targetId: proposal.id } })).toBe(1);

    // Never auto-created any private share or CRediT contribution on accept!
    expect(await db.mentorResourceShare.count({ where: { accessId: f.accessA } })).toBe(1);
    expect(await db.researchContribution.count({ where: { projectId: f.projectId } })).toBe(0);

    // 5. Task Board filter mentorProposed=1 & mentorOrigin metadata
    await db.projectTask.create({
      data: { projectId: f.projectId, title: "Private internal team task", status: "TODO", createdById: f.owner, clientKey: randomUUID() },
    });
    const mentorTasksPage = await tasks.list(f.projectId, f.owner, taskQuerySchema.parse({ mentorProposed: "1" }));
    expect(mentorTasksPage.items).toHaveLength(1);
    expect(mentorTasksPage.items[0]!.id).toBe(accepted.taskId);
    expect(mentorTasksPage.items[0]!.mentorOrigin).toMatchObject({
      feedbackId: proposal.id,
      mentorId: f.mentorA,
      proposalStatus: "ACCEPTED",
      sourceReportId: report.id,
      sourceReportTitle: "Pre-experiment Progress",
      mentorAccessEffective: true,
    });

    // 6. LINK existing task mode on a second standalone proposal
    const standalone = await access.comment(
      f.projectId,
      f.mentorA,
      f.accessA,
      mentorFeedbackSchema.parse({
        kind: "MESSAGE",
        body: "Review literature table",
        clientKey: randomUUID(),
        guidance: {
          type: "SUGGESTION",
          title: "Review literature table",
          responseRequested: true,
          taskProposal: { title: "Review literature table", expectedOutcome: "Add year & dataset columns" },
        },
      }),
    );
    const preExistingTask = await db.projectTask.create({
      data: { projectId: f.projectId, title: "Existing lit table task", status: "IN_PROGRESS", createdById: f.owner, clientKey: randomUUID() },
    });
    const linked = await access.acceptTaskProposal(
      f.projectId,
      f.owner,
      f.accessA,
      standalone.id,
      acceptTaskProposalSchema.parse({
        expectedVersion: 1,
        clientKey: randomUUID(),
        mode: "LINK",
        existingTaskId: preExistingTask.id,
        response: "Linked to our ongoing table task.",
      }),
    );
    expect(linked.taskId).toBe(preExistingTask.id);
    expect(linked.mode).toBe("LINK");

    // 7. Student completes task and submits result to Mentor A
    await db.projectTask.update({ where: { id: accepted.taskId }, data: { status: "DONE", completedAt: new Date(), completedById: f.member } });
    const resultKey = randomUUID();
    const resInput = reportTaskResultSchema.parse({
      taskId: accepted.taskId,
      summary: "Macro-F1 = 0.84, Micro-F1 = 0.87 across 5 folds.",
      evidenceShareId: shareA.id,
      clientKey: resultKey,
    });
    const reported = await access.reportTaskResult(f.projectId, f.member, f.accessA, proposal.id, resInput);
    expect(await access.reportTaskResult(f.projectId, f.member, f.accessA, proposal.id, resInput)).toEqual(reported);

    // Mentor A sees authorized minimal relatedTasks + resultReports (NEVER private task board!)
    const mentorProposalThread = await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: proposal.id });
    const rootItem = mentorProposalThread.items.find(i => i.id === proposal.id)!;
    expect(rootItem.relatedTasks).toHaveLength(1);
    expect(rootItem.relatedTasks![0]).toMatchObject({ id: accepted.taskId, title: "Pilot F1 comparison", status: "DONE", assigneeName: "Student Member" });
    expect(rootItem.resultReports?.[0]?.report).toMatchObject({
      taskId: accepted.taskId,
      taskStatus: "DONE",
      summary: "Macro-F1 = 0.84, Micro-F1 = 0.87 across 5 folds.",
      evidenceShareId: shareA.id,
      evidenceTitle: "Shared evaluation brief",
    });
    expect(JSON.stringify(mentorProposalThread)).not.toContain("Private internal team task");

    // Mentor Work Queue flips back to TODO (needsAction: true) after student submits result!
    const queueAfterResult = await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ projectId: f.projectId, status: "ALL" }));
    const proposalQueueItem = queueAfterResult.items.find(i => i.sourceId === proposal.id)!;
    expect(proposalQueueItem).toMatchObject({ status: "TODO", needsAction: true, guidanceType: "SUGGESTION" });

    const supplement = reviewMentorTaskResultSchema.parse({
      resultId: reported.id, outcome: "NEEDS_SUPPLEMENT", note: "Include per-fold variance.", clientKey: randomUUID(),
    });
    await expect(access.reviewTaskResult(f.projectId, f.owner, f.accessA, proposal.id, supplement)).rejects.toMatchObject({ statusCode: 403 });
    await expect(access.reviewTaskResult(f.projectId, f.mentorB, f.accessA, proposal.id, supplement)).rejects.toMatchObject({ statusCode: 404 });
    await expect(access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, standalone.id, supplement)).rejects.toMatchObject({ statusCode: 409 });
    const reviewed = await access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, proposal.id, supplement);
    expect(await access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, proposal.id, supplement)).toEqual(reviewed);
    const waitingQueue = await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ projectId: f.projectId, status: "ALL" }));
    expect(waitingQueue.items.find(i => i.sourceId === proposal.id)).toMatchObject({ status: "WAITING", needsAction: false });
    const updated = await access.reportTaskResult(f.projectId, f.member, f.accessA, proposal.id, {
      ...resInput, clientKey: randomUUID(), summary: "Per-fold variance added.", limitations: "Small sample.",
    });
    await expect(access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, proposal.id, { ...supplement, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, proposal.id, {
      resultId: updated.id, outcome: "CONFIRMED", note: "Result is documented.", clientKey: randomUUID(),
    });
    const ownerThread = await access.feedback(f.projectId, f.owner, f.accessA, 1, undefined, { threadId: proposal.id });
    expect(ownerThread.items[0]?.resultReports).toMatchObject([
      { id: updated.id, report: { limitations: "Small sample." }, review: { outcome: "CONFIRMED" } },
      { id: reported.id, review: { outcome: "NEEDS_SUPPLEMENT", note: supplement.note } },
    ]);
    await expect(access.reportTaskResult(f.projectId, f.member, f.accessA, proposal.id, { ...resInput, clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    expect((await db.projectTask.findUniqueOrThrow({ where: { id: accepted.taskId } })).status).toBe("DONE");
    const doneQueue = await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ projectId: f.projectId, status: "ALL" }));
    expect(doneQueue.items.find(i => i.sourceId === proposal.id)).toMatchObject({ status: "DONE", needsAction: false });
    await db.mentorResourceShare.update({ where: { id: shareA.id }, data: { revokedAt: new Date() } });
    const redactedThread = await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: proposal.id });
    expect(JSON.stringify(redactedThread)).not.toContain("Shared evaluation brief");
    expect(redactedThread.items[0]?.resultReports?.[0]?.report.evidenceShareId).toBeNull();

    // 8. Revoking mentor access immediately blocks mentor while keeping team tasks & history intact!
    await db.mentorAccess.update({ where: { id: f.accessA }, data: { revokedAt: new Date() } });
    await expect(access.feedback(f.projectId, f.mentorA, f.accessA, 1)).rejects.toThrow();
    expect((await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ status: "ALL" }))).items.filter(i => i.projectId === f.projectId)).toHaveLength(0);
    // Team still sees their task and mentorOrigin reflects mentorAccessEffective: false!
    const teamTaskAfterRevoke = await tasks.detail(f.projectId, f.owner, accepted.taskId, { page: 1, pageSize: 20 });
    expect(teamTaskAfterRevoke.task.status).toBe("DONE");
    expect(teamTaskAfterRevoke.task.mentorOrigin?.mentorAccessEffective).toBe(false);
  });

  it("keeps shared work on the team board and handles concurrent acceptance by the owner", async () => {
    const f = await createFixture();
    const post = (actor: string, guidance?: object) =>
      access.comment(f.projectId, actor, f.accessA, mentorFeedbackSchema.parse({ kind: "MESSAGE", body: "Compare baseline evidence", clientKey: randomUUID(), ...(guidance ? { guidance } : {}) }));
    const question = await post(f.owner, { type: "QUESTION", title: "Research question", responseRequested: true });
    const chat = await post(f.owner);
    const makeProposal = (sourceFeedbackId?: string) => post(f.mentorA, {
      type: "SUGGESTION", title: "Baseline work", responseRequested: true,
      taskProposal: { title: "Baseline work", expectedOutcome: "Gather comparative evidence", sourceFeedbackId },
    });
    const required = await makeProposal(question.id);
    const withdrawn = await makeProposal();
    const race = await makeProposal();
    const read = (section: "discussion" | "proposals" | "messages") => access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { section });
    expect((await read("discussion")).items.map(item => item.id)).toEqual([question.id]);
    expect((await read("messages")).items.map(item => item.id)).toEqual([chat.id]);
    expect((await read("proposals")).total).toBe(3);
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: question.id })).items[0]?.linkedProposals?.[0]?.id).toBe(required.id);
    await expect(
      access.handle(f.projectId, f.owner, f.accessA, required.id, mentorFeedbackStatusSchema.parse({ expectedVersion: 1, status: "REJECTED", response: "" })),
    ).rejects.toMatchObject({ statusCode: 403 });
    await access.handle(f.projectId, f.mentorA, f.accessA, withdrawn.id, mentorFeedbackStatusSchema.parse({ expectedVersion: 1, status: "WITHDRAWN", response: "" }));
    const closed = (await read("proposals")).items;
    expect(closed.find(item => item.id === required.id)).toMatchObject({ status: "PENDING" });
    expect(closed.find(item => item.id === withdrawn.id)).toMatchObject({ status: "REJECTED", proposalWithdrawn: true });
    const accept = (actor: string) => access.acceptTaskProposal(f.projectId, actor, f.accessA, race.id, acceptTaskProposalSchema.parse({
      expectedVersion: 1, clientKey: randomUUID(), title: "Baseline work",
    }));
    await expect(accept(f.member)).rejects.toMatchObject({ statusCode: 403 });
    const outcomes = await Promise.allSettled([accept(f.owner), accept(f.owner)]);
    expect(outcomes.map(outcome => outcome.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find(outcome => outcome.status === "rejected")).toMatchObject({ reason: { statusCode: 409 } });
    const sharedTasks = await db.projectTask.findMany({ where: { projectId: f.projectId, targetId: race.id } });
    expect(sharedTasks).toHaveLength(1);
    const [sharedTask] = sharedTasks;
    expect(sharedTask).toMatchObject({ assigneeId: null, parentTaskId: null, createdById: f.owner });
    expect(await db.mentorFeedback.findUnique({ where: { id: race.id } })).toMatchObject({ status: "ACCEPTED", handledById: f.owner, response: "" });
    expect((await tasks.list(f.projectId, f.member, taskQuerySchema.parse({ mentorProposed: "1" }))).items[0]?.id).toBe(sharedTask!.id);

    const child = await tasks.save(f.projectId, f.owner, {
      title: "Gather baseline measurements", description: "", status: "TODO", blockedReason: "",
      assigneeId: f.member, milestoneId: null, dueAt: null, link: null, parentTaskId: sharedTask!.id, clientKey: randomUUID(),
    });
    const personalTasks = await tasks.list(f.projectId, f.member, taskQuerySchema.parse({ mine: "1" }));
    expect(personalTasks.items.map(item => item.id)).toEqual([child.id]);
  });

  it("allows active advisors to assign by default and follows the task through confirmation", async () => {
    const f = await createFixture("REVIEWER");
    const secondMember = await createUser("Second team member");
    const outsider = await createUser("Unrelated lecturer", true);
    await db.projectMember.create({ data: { projectId: f.projectId, userId: secondMember, role: "MEMBER", status: "ACTIVE" } });
    const policy = await db.mentorAccess.findUniqueOrThrow({ where: { id: f.accessA } });
    const assignment = assignMentorTaskSchema.parse({ title: "Check the missing baseline", expectedOutcome: "Add the baseline table and explain its provenance.", assigneeId: f.member, clientKey: randomUUID(), dueAt: "2026-12-15T00:00:00.000Z" });
    const assign = (input = assignment) => access.assignTask(f.projectId, f.mentorA, f.accessA, input);
    expect(policy.permissions).not.toContain("TASKS_ASSIGN");
    await expect(access.assignTask(f.projectId, outsider, f.accessA, assignment)).rejects.toThrow();
    expect((await access.workspace(f.projectId, f.mentorA)).assignableMembers?.map(member => member.id)).toEqual(expect.arrayContaining([f.owner, f.member, secondMember]));
    expect((await access.workspace(f.projectId, f.mentorB)).assignableMembers).toBeUndefined();
    await expect(assign({ ...assignment, assigneeId: outsider })).rejects.toThrow();
    await expect(assign({ ...assignment, shareId: randomUUID() })).rejects.toThrow();
    const source = await access.comment(f.projectId, f.owner, f.accessA, mentorFeedbackSchema.parse({
      kind: "MESSAGE", body: "What baseline should we use?", clientKey: randomUUID(),
      guidance: { type: "QUESTION", title: "Baseline question", responseRequested: true },
    }));
    await expect(access.assignTask(f.projectId, f.mentorB, f.accessB, assignment)).rejects.toThrow();
    const share = await access.share(f.projectId, f.owner, f.accessA, {
      kind: "OVERVIEW", resourceId: f.projectId, sectionKey: "", title: "Shared requirements",
      content: "A baseline comparison is needed.", expectedVersion: policy.version,
    });
    await expect(access.assignTask(f.projectId, f.mentorA, f.accessB, assignment)).rejects.toThrow();
    const payload = { ...assignment, sourceFeedbackId: source.id, shareId: share.id };
    const [created, retry] = await Promise.all([assign(payload), assign(payload)]);
    expect(retry).toEqual(created);
    const attention = async (actor: string) => (await access.workspace(f.projectId, actor)).policies.find(entry => entry.policy.id === f.accessA);
    expect(await attention(f.owner)).toMatchObject({ pendingWorkCount: 1, pendingWorkSignature: expect.any(String) });
    expect(await attention(f.member)).toMatchObject({ pendingWorkCount: 1 });
    expect(await attention(f.mentorA)).toMatchObject({ pendingWorkCount: 0, pendingWorkSignature: null });
    await expect(assign({ ...payload, title: "Different work with same key" })).rejects.toThrow();
    const task = await db.projectTask.findUniqueOrThrow({ where: { id: created.taskId } });
    expect(task).toMatchObject({ status: "TODO", assigneeId: f.member, createdById: f.mentorA, targetId: created.feedbackId });
    expect(await db.projectTask.count({ where: { projectId: f.projectId, targetId: created.feedbackId } })).toBe(1);
    expect(await db.projectWorkspaceRevision.count({ where: { entityId: task.id, entityKind: "TASK" } })).toBe(1);
    const notifications = await db.notification.findMany({ where: { type: "PROJECT_WORKSPACE_ASSIGNMENT", targetUuid: f.projectId } });
    expect(notifications.map(row => [row.userId, row.emailPayload])).toEqual([[f.member, { taskId: task.id }]]);
    expect((await tasks.list(f.projectId, f.member, taskQuerySchema.parse({ mine: "1" }))).items.map(row => row.id)).toContain(task.id);
    expect((await access.feedback(f.projectId, f.mentorB, f.accessB, 1, undefined, { section: "proposals" })).items).toHaveLength(0);
    const [entry] = (await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { section: "proposals", assigneeId: f.member, taskState: "IN_PROGRESS" })).items;
    expect(entry).toMatchObject({ status: "ASSIGNED", assignmentShare: { id: share.id, title: "Shared requirements" }, relatedTasks: [{ id: task.id, assigneeId: f.member }], guidance: { taskProposal: { sourceFeedbackId: source.id } } });
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { section: "proposals", taskState: "AWAITING_TEAM" })).total).toBe(0);
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: source.id })).items[0]?.linkedProposals?.[0]?.id).toBe(created.feedbackId);

    const beforeUnshare = await db.mentorAccess.findUniqueOrThrow({ where: { id: f.accessA } });
    await access.unshare(f.projectId, f.owner, f.accessA, share.id, { expectedVersion: beforeUnshare.version, reason: "Remove shared brief", confirmed: true });
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: created.feedbackId })).items[0]).toMatchObject({ id: created.feedbackId, status: "ASSIGNED" });
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: created.feedbackId })).items[0]?.assignmentShare).toBeUndefined();
    const current = await db.project.findUniqueOrThrow({ where: { id: f.projectId } });
    await tasks.move(f.projectId, f.member, task.id, { expectedVersion: task.version, expectedBoardVersion: current.taskBoardVersion, status: "DONE", beforeId: null, blockedReason: "", clientKey: randomUUID() });
    await expect(access.withdrawTask(f.projectId, f.mentorA, f.accessA, created.feedbackId, withdrawMentorTaskSchema.parse({ expectedVersion: task.version + 1, reason: "Replacing the assignment" }))).rejects.toThrow();
    const resultPayload = { taskId: task.id, summary: "Initial baseline table is available.", clientKey: randomUUID() };
    await expect(access.reportTaskResult(f.projectId, secondMember, f.accessA, created.feedbackId, resultPayload)).rejects.toThrow(/current assignee/i);
    const submitted = await access.reportTaskResult(f.projectId, f.member, f.accessA, created.feedbackId, resultPayload);
    expect(await access.reportTaskResult(f.projectId, f.member, f.accessA, created.feedbackId, resultPayload)).toEqual(submitted);
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { section: "proposals", taskState: "AWAITING_REVIEW" })).total).toBe(1);
    await access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, created.feedbackId, { resultId: submitted.id, outcome: "NEEDS_SUPPLEMENT", note: "Include the raw number of controls.", clientKey: randomUUID() });
    expect(await attention(f.owner)).toMatchObject({ pendingWorkCount: 1 });
    const updated = await access.reportTaskResult(f.projectId, f.member, f.accessA, created.feedbackId, { ...resultPayload, summary: "Included the raw number and protocol.", clientKey: randomUUID() });
    await access.reviewTaskResult(f.projectId, f.mentorA, f.accessA, created.feedbackId, { resultId: updated.id, outcome: "CONFIRMED", note: "Baseline verified.", clientKey: randomUUID() });
    expect(await attention(f.owner)).toMatchObject({ pendingWorkCount: 0, pendingWorkSignature: null });
    expect((await access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: created.feedbackId })).items[0]?.resultReports?.map(row => row.review?.outcome)).toEqual(["CONFIRMED", "NEEDS_SUPPLEMENT"]);

    const withdrawable = await assign({ ...assignment, clientKey: randomUUID(), assigneeId: secondMember });
    await access.withdrawTask(f.projectId, f.mentorA, f.accessA, withdrawable.feedbackId, { expectedVersion: 1, reason: "No longer needed" });
    expect(await db.projectTask.findUnique({ where: { id: withdrawable.taskId } })).toMatchObject({ deletedAt: expect.any(Date) });
    const openAtDeparture = await assign({ ...assignment, clientKey: randomUUID(), assigneeId: secondMember });
    await projectService.leaveProject(f.projectId, secondMember);
    expect(await db.projectTask.count({ where: { id: openAtDeparture.taskId, deletedAt: null } })).toBe(1);
    expect(await db.notification.count({ where: { userId: f.owner, type: "PROJECT_WORKSPACE_MENTOR_TASK_REASSIGN_NEEDED", targetUuid: f.projectId } })).toBe(1);
    await expect(assign({ ...assignment, assigneeId: secondMember, clientKey: randomUUID() })).rejects.toThrow(/current project member/i);

    const beforeRevoke = await db.mentorAccess.findUniqueOrThrow({ where: { id: f.accessA } });
    await access.configure(f.projectId, f.owner, f.accessA, { preset: "REVIEWER", permissions: ["MENTOR_CHAT"], expiresAt: null, expectedVersion: beforeRevoke.version, reason: "Limit to review and discussion" });
    await expect(assign({ ...assignment, clientKey: randomUUID() })).rejects.toThrow();
    await expect(access.comment(f.projectId, f.mentorA, f.accessA, mentorFeedbackSchema.parse({
      kind: "MESSAGE", body: "Complete the report", clientKey: randomUUID(),
      guidance: { type: "SUGGESTION", title: "Report", responseRequested: true, taskProposal: { title: "Report", expectedOutcome: "Complete the report" } },
    }))).resolves.toHaveProperty("id");
    await db.mentorRelationship.update({ where: { id: f.relA }, data: { status: "ENDED" } });
    expect((await tasks.list(f.projectId, f.member, taskQuerySchema.parse({ mine: "1" }))).items[0]?.mentorOrigin).toMatchObject({ proposalStatus: "ASSIGNED", latestResultReview: "CONFIRMED", mentorAccessEffective: false });
    await expect(access.feedback(f.projectId, f.mentorA, f.accessA, 1, undefined, { threadId: created.feedbackId })).rejects.toThrow();
  });

  async function verifyGuidanceBrowser(flow: "direct" | "team") {
    const { chromium, expect: uiExpect } = await import("@playwright/test");
    const { createApp } = await import("../../../app.js");
    const { tokenService, hashOpaqueToken } = await import("../../auth/token.service.js");
    const { once } = await import("node:events");
    const f = await createFixture();
    async function identity(id: string) {
      const familyId = randomUUID();
      await db.refreshToken.create({ data: { userId: id, familyId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3_600_000) } });
      return { id, token: tokenService.signAccessToken({ sub: id, systemRole: "USER", sessionId: familyId }).token };
    }
    const [student, lecturer] = await Promise.all([identity(f.owner), identity(f.mentorA)]);
    const browser = await chromium.launch({ headless: true });
    const server = createApp().listen(0, "127.0.0.1");
    let closing = false;
    try {
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw Error("Missing isolated API port");
      const api = `http://127.0.0.1:${address.port}`;
      const web = process.env.MENTOR_GUIDANCE_WEB_ORIGIN ?? "http://localhost:8080";
      if (!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(web)) throw Error("The browser fixture requires a local Vite origin");
      async function pageFor(person: typeof student, width: number, colorScheme: "light" | "dark" = "light") {
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 940 }, colorScheme });
        await context.addInitScript(({ id, token, webOrigin }) => {
          if (location.origin !== webOrigin) return;
          localStorage.setItem("lumigap.uiLanguage", "en");
          localStorage.setItem("trend-auth", JSON.stringify({ state: { user: { id, systemRole: "USER", onboarding: { completed: true } }, tokens: { accessToken: token, refreshToken: "isolated-browser-fixture" } }, version: 1 }));
        }, { ...person, webOrigin: web });
        await context.route(`${web}/api/v1/**`, async route => {
          const source = new URL(route.request().url());
          try {
            const response = await route.fetch({ url: `${api}${source.pathname}${source.search}` });
            await route.fulfill({ response });
          } catch {
            if (!closing) await route.abort();
          }
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.stack ?? error.message));
        page.on("console", message => {
          if (message.type() === "error" && message.text().startsWith("[LumiGap] Rendering failed")) {
            errors.push(message.text());
          }
        });
        return { page, errors };
      }
      const { page: teamPage, errors: teamErrors } = await pageFor(student, 1440);
      if (flow === "team") {
        const { page: memberPage, errors: memberErrors } = await pageFor(await identity(f.member), 1280);
        const proposal = await access.comment(f.projectId, f.mentorA, f.accessA, mentorFeedbackSchema.parse({
          kind: "MESSAGE", body: "Divide the literature survey across the team.", clientKey: randomUUID(),
          guidance: {
            type: "SUGGESTION", title: "Survey the baseline papers", responseRequested: true,
            taskProposal: { title: "Survey the baseline papers", expectedOutcome: "One comparison table from the team." },
          },
        }));
        const proposalUrl = `${web}/projects/${f.projectId}?tab=support&view=mentors&guidance=1&guidanceSection=proposals&mentorAccess=${f.accessA}&feedback=${proposal.id}`;
        await memberPage.goto(proposalUrl);
        await uiExpect(memberPage.getByText("Waiting for the project owner to accept this request for the team.")).toBeVisible();
        await uiExpect(memberPage.getByRole("button", { name: "Accept for the team" })).toHaveCount(0);
        const { page: mobileOwnerPage, errors: mobileOwnerErrors } = await pageFor(student, 390, "dark");
        for (const page of [teamPage, mobileOwnerPage]) {
          await page.goto(proposalUrl);
          await page.getByRole("button", { name: "Accept for the team" }).click();
          const acceptDialog = page.getByRole("dialog", { name: "Accept team work" });
          await uiExpect(acceptDialog.getByRole("option", { name: "Shared team task" })).toHaveAttribute("aria-selected", "true");
          await uiExpect(acceptDialog.getByRole("button", { name: "Confirm & accept" })).toBeEnabled();
          expect(await acceptDialog.evaluate(element => {
            const rect = element.getBoundingClientRect();
            return rect.left >= 0 && rect.right <= innerWidth && getComputedStyle(element).backgroundColor !== "rgba(0, 0, 0, 0)";
          })).toBe(true);
        }
        await uiExpect(teamPage.locator("html")).toHaveClass(/\blight\b/);
        await uiExpect(mobileOwnerPage.locator("html")).toHaveClass(/\bdark\b/);
        await mobileOwnerPage.getByRole("button", { name: "Confirm & accept" }).click();
        await uiExpect(mobileOwnerPage.getByRole("dialog", { name: "Accept team work" })).toHaveCount(0);
        await mobileOwnerPage.getByRole("link", { name: /survey the baseline papers/i }).click();
        const teamTask = mobileOwnerPage.getByRole("dialog", { name: "Task details" });
        await uiExpect(teamTask.getByText("Shared team task", { exact: true })).toBeVisible();
        await uiExpect(teamTask.getByRole("button", { name: "Add subtask" })).toBeVisible();
        expect(mobileOwnerErrors, "Mobile owner page errors").toEqual([]);
        expect(memberErrors, "Assignee page errors").toEqual([]);
        expect(teamErrors, "Student page errors").toEqual([]);
        return;
      }
      await teamPage.goto(`${web}/projects/${f.projectId}?tab=chat&channel=mentors&guidance=1&guidanceSection=discussion&mentorAccess=${f.accessA}`);
      const teamPanel = teamPage.getByRole("region", { name: "Research discussion" });
      try {
        await uiExpect(teamPanel).toBeVisible({ timeout: 25_000 });
      } catch {
        throw Error(`Student view at ${new URL(teamPage.url()).pathname}: ${(await teamPage.locator("body").innerText()).slice(0, 600)} ${teamErrors.join(" | ")}`);
      }
      await uiExpect(teamPanel.locator("form")).toHaveCount(0);
      await teamPanel.getByRole("button", { name: /ask.*question/i }).click();
      const dialog = teamPage.getByRole("dialog");
      await dialog.locator("input").first().fill("Which baseline should we use?");
      await dialog.locator("textarea").fill("We have datasets from two independent cohorts.");
      await dialog.locator('button[type="submit"]').click();
      await uiExpect(dialog).toHaveCount(0);
      const question = (await access.feedback(f.projectId, f.owner, f.accessA, 1, undefined, { section: "discussion" })).items[0]!;
      const { page: mentorPage, errors: mentorErrors } = await pageFor(lecturer, 390);
      await mentorPage.goto(`${web}/mentor-workspace?view=project&projectId=${f.projectId}&tab=chat&guidance=1&mentorAccess=${f.accessA}&feedback=${question.id}`);
      const mentorPanel = mentorPage.getByRole("region", { name: "Research discussion" });
      try {
        await uiExpect(mentorPanel.getByText(question.body)).toBeVisible({ timeout: 25_000 });
      } catch {
        throw Error(`Mentor view at ${new URL(mentorPage.url()).pathname}: ${(await mentorPage.locator("body").innerText()).slice(0, 600)} ${mentorErrors.join(" | ")}`);
      }
      await mentorPanel.locator("textarea").fill("Use the independent cohort as a held-out baseline.");
      await mentorPanel.locator('button[type="submit"]').click();
      await uiExpect(mentorPanel.getByText("Use the independent cohort as a held-out baseline.")).toBeVisible();
      expect(await mentorPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await teamPanel.getByRole("button", { name: /which baseline/i }).click();
      await uiExpect(teamPanel.getByText("Use the independent cohort as a held-out baseline.")).toBeVisible();
      await teamPage.goBack();
      await uiExpect(teamPanel.getByRole("button", { name: /which baseline/i })).toBeVisible();
      await teamPage.goForward();
      await teamPage.reload();
      await uiExpect(teamPanel.getByText("Use the independent cohort as a held-out baseline.")).toBeVisible();
      expect(await teamPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      const memberSession = await identity(f.member);
      const { page: memberPage, errors: memberErrors } = await pageFor(memberSession, 1280);
      const taskName = "Reproduce the baseline table";
      const legacyWorkUrl = `${web}/mentor-workspace?view=project&projectId=${f.projectId}&tab=overview&guidance=1&guidanceSection=proposals&mentorAccess=${f.accessA}`;
      await mentorPage.goto(legacyWorkUrl);
      const assignments = mentorPage.getByRole("region", { name: "Research assignments" });
      await uiExpect(assignments).toBeVisible({ timeout: 25_000 });
      await uiExpect(mentorPage).toHaveURL(/tab=chat/);
      await assignments.getByRole("button", { name: "Assign work", exact: true }).click();
      const taskDialog = mentorPage.getByRole("dialog", { name: "Assign work" });
      await taskDialog.getByLabel("Assign to").selectOption("MEMBER");
      await taskDialog.getByLabel("Assignee", { exact: true }).selectOption(f.member);
      await taskDialog.getByLabel("Task name").fill(taskName);
      await taskDialog.getByLabel("Requirements & expected outcome").fill("Record the source of each baseline in the table.");
      await taskDialog.getByRole("button", { name: "Assign work", exact: true }).click();
      await uiExpect(taskDialog).toHaveCount(0);
      const mentorWorkDetail = mentorPage.getByRole("dialog", { name: taskName });
      await uiExpect(mentorWorkDetail).toBeVisible();
      const assigned = await db.projectTask.findFirstOrThrow({ where: { projectId: f.projectId, title: taskName } });
      const mentorAssignmentUrl = mentorPage.url();
      await mentorPage.reload();
      await uiExpect(mentorWorkDetail).toBeVisible();

      await memberPage.goto(`${web}/projects/${f.projectId}?tab=tasks`);
      await memberPage.getByRole("button", { name: "My tasks", exact: true }).click({ timeout: 25_000 });
      await uiExpect(memberPage.getByText(taskName).first()).toBeVisible();
      await memberPage.getByRole("button", { name: "Notifications", exact: true }).click();
      await memberPage.getByText("A research task was assigned to you.", { exact: true }).click();
      await uiExpect(memberPage).toHaveURL(new RegExp(`task=${assigned.id}`));
      const taskDetails = memberPage.getByRole("dialog", { name: "Task details" });
      await uiExpect(taskDetails.getByText("Assigned by mentor", { exact: true })).toBeVisible();
      await taskDetails.locator("form.task-editor select").filter({ has: memberPage.locator("option[value=BLOCKED]") }).selectOption("DONE");
      await taskDetails.getByRole("button", { name: "Save task" }).click();
      await uiExpect(taskDetails.getByText("Saved", { exact: true })).toBeVisible();
      await taskDetails.getByRole("button", { name: "Send result to mentor" }).click();
      const resultDialog = memberPage.getByRole("dialog", { name: "Send result to mentor", exact: true });
      await resultDialog.locator("textarea").first().fill("The table and baseline sources are ready.");
      const submitResult = async () => {
        const [submitted] = await Promise.all([
          memberPage.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/result")),
          resultDialog.getByRole("button", { name: "Send result to mentor" }).click(),
        ]);
        expect(submitted.status(), "Result submission HTTP status").toBe(201);
        await uiExpect(resultDialog).toBeHidden({ timeout: 25_000 });
        await uiExpect(taskDetails.getByText("Awaiting mentor feedback", { exact: true })).toBeVisible({ timeout: 15_000 });
      };
      await submitResult();

      await mentorPage.goto(mentorAssignmentUrl);
      await mentorWorkDetail.getByRole("button", { name: "Request supplement" }).click();
      await mentorPage.getByRole("dialog").locator("textarea").fill("Add the raw table to the project.");
      await mentorPage.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
      await uiExpect(mentorWorkDetail.getByText("Supplement requested", { exact: true })).toBeVisible({ timeout: 15_000 });
      await memberPage.reload();
      await taskDetails.getByRole("button", { name: "Submit an updated result" }).click();
      await resultDialog.locator("textarea").first().fill("Added the raw table with its sources.");
      await submitResult();

      await mentorPage.reload();
      await mentorWorkDetail.getByRole("button", { name: "Confirm result" }).click();
      await mentorPage.getByRole("dialog").getByRole("button", { name: "Confirm", exact: true }).click();
      await uiExpect(mentorWorkDetail.getByText("Result confirmed", { exact: true })).toBeVisible({ timeout: 15_000 });
      expect(await mentorPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      expect(memberErrors, "Assignee page errors").toEqual([]);
      expect(teamErrors, "Student page errors").toEqual([]);
      expect(mentorErrors, "Mentor page errors").toEqual([]);
    } finally {
      closing = true;
      await browser.close();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }

  it.skipIf(process.env.MENTOR_GUIDANCE_BROWSER !== "1")("opens a real research discussion and completes a mentor assignment on desktop and mobile",
    () => verifyGuidanceBrowser("direct"), 180_000);
  it.skipIf(process.env.MENTOR_GUIDANCE_BROWSER !== "1")("accepts shared team work in Chromium on desktop and mobile",
    () => verifyGuidanceBrowser("team"), 180_000);
});
