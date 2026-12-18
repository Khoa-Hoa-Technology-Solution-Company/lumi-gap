import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { projectMentorshipService as service } from "../project-mentorship.service.js";
import { mentorPlanService as plan } from "../mentor-plan.service.js";
import { deliverMentorshipEmail } from "../mentorship-mail.service.js";
import { authMailService } from "../../auth/auth-mail.service.js";
import { env } from "../../../config/env.js";
import { newCreatedAcademicData, removeCreatedAcademicData } from "./academic-test-data.js";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn().mockResolvedValue({}) } }));
vi.mock("../../auth/auth-mail.service.js", async original => ({
  ...await original<typeof import("../../auth/auth-mail.service.js")>(),
  authMailService: { sendMentorship: vi.fn().mockResolvedValue(true) },
}));

const enabled = process.env.MENTORSHIP_INTEGRATION === "1";
if (enabled && !new URL(process.env.DATABASE_URL!).pathname.endsWith("_test")) {
  throw new Error("Use an isolated _test database");
}

describe.skipIf(!enabled).sequential("mentor invitation lifecycle policy, concurrency & conditional email (PostgreSQL)", () => {
  const db = getPrisma();
  const created = newCreatedAcademicData();
  let owner: string;
  let member: string;
  let lecturers: string[];
  let project: string;

  async function makeUser(role: "STUDENT" | "LECTURER", verified = false) {
    const u = await db.user.create({
      data: {
        fullName: `${role}-${crypto.randomUUID().slice(0, 6)}`,
        email: `${crypto.randomUUID()}@lifecycle-test.invalid`,
        institution: "LumiGap University",
        emailVerifiedAt: new Date(),
      },
    });
    await db.academicProfile.create({
      data: {
        userId: u.id,
        academicRole: role,
        primaryPosition: role,
        positionTitle: role === "LECTURER" ? "Senior Lecturer" : "Student",
        roleVerificationStatus: verified ? "VERIFIED" : "SELF_DECLARED",
        positionStatus: verified ? "VERIFIED" : "NOT_SUBMITTED",
        profileVisibility: "PUBLIC",
        showInResearcherSearch: true,
        allowCollaborationRequests: true,
        mentorshipEmailEnabled: true,
        notificationLocale: "vi",
        supportAvailability: { enabled: role === "LECTURER" && verified },
      },
    });
    created.userIds.push(u.id);
    return u.id;
  }

  const invite = (lecturerId: string, msg = "Please guide our research methodology and study design.") =>
    service.request(project, owner, { mentorUserId: lecturerId, message: msg });

  beforeEach(async () => {
    vi.mocked(authMailService.sendMentorship).mockReset().mockResolvedValue(true);
    env.EMAIL_DELIVERY_MODE = "disabled";
    owner = await makeUser("STUDENT");
    member = await makeUser("STUDENT");
    lecturers = await Promise.all([
      makeUser("LECTURER", true),
      makeUser("LECTURER", true),
      makeUser("LECTURER", true),
      makeUser("LECTURER", true),
    ]);
    project = (
      await createProjectFixture({
        data: {
          ownerId: owner,
          title: `Lifecycle-${crypto.randomUUID().slice(0, 6)}`,
          description: "TOP-SECRET-INTERNAL-NOTES",
          mentorshipSummary: "We study controlled academic evaluation methods and reproducible benchmark protocols.",
          mentorshipDiscovery: "SEEKING_MENTOR",
          researchField: "Computer Science",
          visibility: "PRIVATE",
        },
      })
    ).id;
    await db.projectMember.create({ data: { projectId: project, userId: member } });
  });

  afterAll(async () => {
    await removeCreatedAcademicData(created);
    await disconnectPostgres();
  });

  it("enforces 0+2, 1+1, 2+0 capacity combinations and blocks the 3rd invite", async () => {
    // 0 active + 2 pending -> remaining 0 -> 3rd invite blocked
    const inv0 = await invite(lecturers[0]!);
    const inv1 = await invite(lecturers[1]!);
    const list02 = await service.list(project, owner);
    expect(list02.capacity).toEqual({ active: 0, pendingOutgoing: 2, used: 2, maximum: 2, remaining: 0, overCapacity: false });
    await expect(invite(lecturers[2]!)).rejects.toMatchObject({ statusCode: 409 });

    // Lecturer 0 accepts -> 1 active + 1 pending -> remaining 0 -> 3rd still blocked
    await service.accept(project, inv0.id, lecturers[0]!);
    const list11 = await service.list(project, owner);
    expect(list11.capacity).toEqual({ active: 1, pendingOutgoing: 1, used: 2, maximum: 2, remaining: 0, overCapacity: false });
    await expect(invite(lecturers[2]!)).rejects.toMatchObject({ statusCode: 409 });

    // Lecturer 1 accepts its already-reserved pending slot -> 2 active + 0 pending -> remaining 0
    await service.accept(project, inv1.id, lecturers[1]!);
    const list20 = await service.list(project, owner);
    expect(list20.capacity).toEqual({ active: 2, pendingOutgoing: 0, used: 2, maximum: 2, remaining: 0, overCapacity: false });
    await expect(invite(lecturers[2]!)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("prevents exceeding 2 slots under concurrent invitation sends", async () => {
    const results = await Promise.allSettled([
      invite(lecturers[0]!),
      invite(lecturers[1]!),
      invite(lecturers[2]!),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    const list = await service.list(project, owner);
    expect(list.capacity?.used).toBe(2);
    expect(list.capacity?.remaining).toBe(0);
  });

  it("does not reserve slots for incoming proposals and enforces capacity when owner accepts", async () => {
    const settings = await service.settings(project, owner, {
      discovery: "SEEKING_MENTOR",
      summary: "We study controlled academic evaluation methods and reproducible benchmark protocols.",
      expertise: ["Research methodology"],
      mentorshipProfile: {
        prospectiveAccess: { preset: "ADVISOR", permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"], expiresAt: null },
      },
    });
    const inv0 = await invite(lecturers[0]!);
    const inv1 = await invite(lecturers[1]!);
    // Project now has 0 active + 2 pendingOutgoing = 2 used (0 remaining)
    const proposal = await service.propose(project, lecturers[2]!, {
      supportAreas: ["RESEARCH_METHODOLOGY"],
      message: "I can help review your research methodology and evaluation benchmarks.",
      availability: { frequency: "BIWEEKLY" },
      consentConfirmed: true,
      expectedDiscoveryVersion: settings.version,
      expectedPolicyHash: settings.mentorshipProfile.prospectiveAccess!.policyHash!,
      idempotencyKey: crypto.randomUUID(),
    });
    // Incoming proposal did NOT increase pendingOutgoing
    const fullList = await service.list(project, owner);
    expect(fullList.capacity).toEqual({ active: 0, pendingOutgoing: 2, used: 2, maximum: 2, remaining: 0, overCapacity: false });
    const presentedProposal = fullList.requests.find(r => r.id === proposal.id)!;
    expect(presentedProposal.actions.accept).toBe(false);
    expect(presentedProposal.acceptBlockedReason).toBe("PROJECT_CAPACITY_REACHED");
    await expect(service.accept(project, proposal.id, owner, undefined, proposal.accessPolicy?.version, proposal.previewToken))
      .rejects.toMatchObject({ statusCode: 409 });

    // Owner withdraws 1 pending outgoing invitation -> frees 1 slot -> Owner can accept incoming proposal
    await service.cancel(project, inv1.id, owner, "Choosing another proposal");
    const afterCancel = await service.list(project, owner);
    expect(afterCancel.capacity).toEqual({ active: 0, pendingOutgoing: 1, used: 1, maximum: 2, remaining: 1, overCapacity: false });
    const accepted = await service.accept(project, proposal.id, owner, undefined, proposal.accessPolicy?.version, proposal.previewToken);
    expect(accepted.status).toBe("ACCEPTED");
    const finalList = await service.list(project, owner);
    expect(finalList.capacity).toEqual({ active: 1, pendingOutgoing: 1, used: 2, maximum: 2, remaining: 0, overCapacity: false });
    expect(inv0.status).toBe("PENDING");
  });

  it("releases slot on decline, withdraw, and expiry without auto-inviting shortlisted candidates, and blocks withdraw after acceptance", async () => {
    // Add backup candidate to internal shortlist (no notifications, does not reserve slot)
    const initialPlan = await plan.read(project, owner);
    await plan.change(project, owner, { action: "add", expectedVersion: initialPlan.version, mentorUserId: lecturers[3]! });
    expect(await db.notification.count({ where: { userId: lecturers[3]! } })).toBe(0);

    const inv0 = await invite(lecturers[0]!);
    const inv1 = await invite(lecturers[1]!);
    expect((await service.list(project, owner)).capacity?.remaining).toBe(0);

    // Decline releases slot, no auto-invite to shortlisted candidate
    await service.decline(project, inv0.id, lecturers[0]!);
    expect((await service.list(project, owner)).capacity?.remaining).toBe(1);
    expect(await db.mentorshipRequest.count({ where: { projectId: project, mentorUserId: lecturers[3]! } })).toBe(0);

    // Expiry releases slot
    const inv2 = await invite(lecturers[2]!);
    expect((await service.list(project, owner)).capacity?.remaining).toBe(0);
    await db.mentorshipRequest.update({ where: { id: inv2.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await service.expireRequests();
    expect((await service.list(project, owner)).capacity?.remaining).toBe(1);

    // Accepted invitation cannot be withdrawn via cancel
    await service.accept(project, inv1.id, lecturers[1]!);
    await expect(service.cancel(project, inv1.id, owner)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("sets 7-day expiry without auto-extending on view or clarification, and does not double-count superseded revisions", async () => {
    const inv = await invite(lecturers[0]!);
    expect(inv.expiresAt).toBeDefined();
    const originalExpires = inv.expiresAt!;

    // View and send clarification messages -> expiresAt must NOT change
    await service.requestDetail(project, inv.id, lecturers[0]!);
    await service.sendMessage(project, inv.id, lecturers[0]!, { body: "Could you share your expected timeline?", clientKey: crypto.randomUUID() });
    await service.requestInfo(project, inv.id, lecturers[0]!, "Please clarify sample size");
    const afterClarify = await service.requestDetail(project, inv.id, owner);
    expect(afterClarify.expiresAt).toBe(originalExpires);

    // Counter-propose (revision v2) supersedes v1 -> never double counts capacity
    const revised = await service.counterPropose(project, inv.id, lecturers[0]!, {
      supportAreas: ["RESEARCH_METHODOLOGY"],
      availability: { frequency: "BIWEEKLY" },
      changeSummary: "Adjusted cadence to biweekly",
      message: "Biweekly check-ins fit my teaching schedule well.",
      expectedProposalVersion: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(revised.proposalVersion).toBe(2);
    expect(revised.expiresAt).toBe(originalExpires);
    const afterRev = await service.list(project, owner);
    expect(afterRev.capacity?.pendingOutgoing).toBe(0); // lecturer counter-proposal is LECTURER_TO_PROJECT
  });

  it("applies conditional withdrawal email rules across PENDING, SENT, UNCERTAIN, FAILED and exposes honest emailDelivery", async () => {
    // 1. Disabled mode -> honest DISABLED status (never faked as SENT)
    const invDisabled = await invite(lecturers[0]!);
    expect(invDisabled.emailDelivery?.status).toBe("DISABLED");
    expect((await service.requestDetail(project, invDisabled.id, lecturers[0]!)).emailDelivery).toBeUndefined();
    expect((await service.requestDetail(project, invDisabled.id, member)).emailDelivery).toBeUndefined();

    // Withdraw while original invite email is still PENDING -> original flipped to SKIPPED, cancellation email SKIPPED
    await service.cancel(project, invDisabled.id, owner, "Withdrawing before email sent");
    const orig0 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_REQUEST_RECEIVED:${invDisabled.id}:${lecturers[0]!}` } });
    const cancel0 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_CANCELLED:${invDisabled.id}:${lecturers[0]!}` } });
    expect(orig0.emailStatus).toBe("SKIPPED");
    expect(cancel0.emailStatus).toBe("SKIPPED");

    // Withdrawn invitation viewed by lecturer via old link: terminal status, no accept/decline, no private notes leak
    const lecturerOldLink = await service.requestDetail(project, invDisabled.id, lecturers[0]!);
    expect(lecturerOldLink.status).toBe("CANCELED_BY_PROJECT");
    expect(lecturerOldLink.actions.accept).toBe(false);
    expect(lecturerOldLink.actions.decline).toBe(false);
    expect(JSON.stringify(lecturerOldLink)).not.toContain("TOP-SECRET-INTERNAL-NOTES");

    // 2. SMTP mode: send original email -> SENT -> withdraw -> sends short withdrawal email!
    env.EMAIL_DELIVERY_MODE = "smtp";
    const invSent = await invite(lecturers[1]!);
    expect(invSent.emailDelivery?.status).toBe("PENDING");
    const orig1 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_REQUEST_RECEIVED:${invSent.id}:${lecturers[1]!}` } });
    await deliverMentorshipEmail(orig1.id);
    expect((await service.requestDetail(project, invSent.id, owner)).emailDelivery?.status).toBe("SENT");

    await service.cancel(project, invSent.id, owner);
    const cancel1 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_CANCELLED:${invSent.id}:${lecturers[1]!}` } });
    expect(cancel1.emailStatus).toBe("PENDING");
    await deliverMentorshipEmail(cancel1.id);
    expect((await db.notification.findUniqueOrThrow({ where: { id: cancel1.id } })).emailStatus).toBe("SENT");
    expect(authMailService.sendMentorship).toHaveBeenCalledTimes(2);

    // 3. Original email UNCERTAIN -> withdraw -> sends withdrawal email (PENDING)
    const invUncertain = await invite(lecturers[2]!);
    const orig2 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_REQUEST_RECEIVED:${invUncertain.id}:${lecturers[2]!}` } });
    vi.mocked(authMailService.sendMentorship).mockRejectedValueOnce(Object.assign(new Error("Timeout"), { code: "ETIMEDOUT" }));
    await deliverMentorshipEmail(orig2.id);
    expect((await service.requestDetail(project, invUncertain.id, owner)).emailDelivery?.status).toBe("UNCERTAIN");
    await service.cancel(project, invUncertain.id, owner);
    const cancel2 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_CANCELLED:${invUncertain.id}:${lecturers[2]!}` } });
    expect(cancel2.emailStatus).toBe("PENDING");

    // 4. Original email permanently FAILED -> withdraw -> SKIPPED (no misleading withdrawal email)
    const invFailed = await invite(lecturers[3]!);
    const orig3 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_REQUEST_RECEIVED:${invFailed.id}:${lecturers[3]!}` } });
    vi.mocked(authMailService.sendMentorship).mockRejectedValueOnce(Object.assign(new Error("Rejected"), { responseCode: 550 }));
    await deliverMentorshipEmail(orig3.id);
    expect((await service.requestDetail(project, invFailed.id, owner)).emailDelivery?.status).toBe("FAILED");
    await service.cancel(project, invFailed.id, owner);
    const cancel3 = await db.notification.findUniqueOrThrow({ where: { eventKey: `MENTORSHIP_CANCELLED:${invFailed.id}:${lecturers[3]!}` } });
    expect(cancel3.emailStatus).toBe("SKIPPED");
  });

  it("preserves legacy over-capacity records with null expiresAt without mutating them while blocking new invites", async () => {
    // Seed 3 legacy pending outgoing invitations directly with expiresAt = null
    for (let i = 0; i < 3; i++) {
      await db.mentorshipRequest.create({
        data: {
          projectId: project,
          mentorUserId: lecturers[i]!,
          requestedBy: owner,
          direction: "PROJECT_TO_LECTURER",
          mentorRole: "UNASSIGNED",
          message: `Legacy invitation ${i}`,
          status: "PENDING",
          expiresAt: null,
        },
      });
    }
    const list = await service.list(project, owner);
    expect(list.capacity).toEqual({ active: 0, pendingOutgoing: 3, used: 3, maximum: 2, remaining: 0, overCapacity: true });
    expect(list.requests.filter(r => r.status === "PENDING")).toHaveLength(3);
    expect(list.requests.every(r => r.expiresAt === undefined)).toBe(true);
    // Sending a 4th invitation is blocked until slots are freed
    await expect(invite(lecturers[3]!)).rejects.toMatchObject({ statusCode: 409 });
    // Expiry sweep does NOT touch legacy records with expiresAt = null
    await service.expireRequests();
    expect(await db.mentorshipRequest.count({ where: { projectId: project, status: "PENDING" } })).toBe(3);
  });
});
