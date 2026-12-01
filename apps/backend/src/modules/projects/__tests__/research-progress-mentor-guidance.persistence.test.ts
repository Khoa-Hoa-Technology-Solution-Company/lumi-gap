import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { mentorAccessService as access } from "../mentor-access.service.js";
import { mentorWorkspaceService as workspace } from "../mentor-workspace.service.js";
import { projectTasksService as tasks } from "../project-tasks.service.js";
import {
  acceptTaskProposalSchema,
  mentorFeedbackSchema,
  progressMetricsQuerySchema,
  reportTaskResultSchema,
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

  async function createFixture() {
    const owner = await createUser("Student Lead");
    const member = await createUser("Student Member");
    const mentorA = await createUser("PGS.TS. Mentor A", true);
    const mentorB = await createUser("TS. Mentor B", true);
    const project = await createProjectFixture({
      data: { ownerId: owner, title: `Progress Study ${randomUUID().slice(0, 8)}`, status: "ACTIVE" },
    });
    await db.projectMember.create({ data: { projectId: project.id, userId: member, role: "MEMBER", status: "ACTIVE" } });
    const a = await attachMentor(project.id, owner, mentorA, ["OVERVIEW_VIEW", "MENTOR_CHAT", "GAPS_VIEW", "TASKS_VIEW", "TASKS_SUGGEST"]);
    const b = await attachMentor(project.id, owner, mentorB, ["OVERVIEW_VIEW", "MENTOR_CHAT"]);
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
    // Concurrent/second accept with different clientKey fails with 409 Conflict!
    await expect(
      access.acceptTaskProposal(f.projectId, f.member, f.accessA, proposal.id, { ...acceptInput, clientKey: randomUUID() }),
    ).rejects.toMatchObject({ statusCode: 409 });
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

    // 8. Revoking mentor access immediately blocks mentor while keeping team tasks & history intact!
    await db.mentorAccess.update({ where: { id: f.accessA }, data: { revokedAt: new Date() } });
    await expect(access.feedback(f.projectId, f.mentorA, f.accessA, 1)).rejects.toThrow();
    expect((await workspace.read(f.mentorA, mentorWorkspaceQuerySchema.parse({ status: "ALL" }))).items.filter(i => i.projectId === f.projectId)).toHaveLength(0);
    // Team still sees their task and mentorOrigin reflects mentorAccessEffective: false!
    const teamTaskAfterRevoke = await tasks.detail(f.projectId, f.owner, accepted.taskId, { page: 1, pageSize: 20 });
    expect(teamTaskAfterRevoke.task.status).toBe("DONE");
    expect(teamTaskAfterRevoke.task.mentorOrigin?.mentorAccessEffective).toBe(false);
  });
});
