import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { projectMentorshipService as service } from "../project-mentorship.service.js";
import { normalizeProspectiveAccessForSave } from "../mentorship-two-way.js";
import { mentorPlanService } from "../mentor-plan.service.js";

vi.mock("../../../infrastructure/queue.js", () => {
  const queue = () => ({ add: vi.fn().mockResolvedValue({}), getJob: vi.fn().mockResolvedValue(null) });
  return {
    QUEUE_NAMES: {},
    notificationQueue: queue(),
    aiJobsQueue: queue(),
    apiSyncQueue: queue(),
    openAlexIngestQueue: queue(),
    corpusValidationQueue: queue(),
    embeddingQueue: queue(),
    paperAnalysisQueue: queue(),
    reportQueue: queue(),
    gapsQueue: queue(),
    taggingQueue: queue(),
    topicBackfillQueue: queue(),
    manuscriptCompileQueue: queue(),
    communitySummaryQueue: queue(),
    hasLiveJob: vi.fn().mockResolvedValue(false),
  };
});

const enabled = process.env.MENTOR_DISCOVERY_INTEGRATION === "1" || process.env.MENTOR_WORKSPACE_INTEGRATION === "1";
if (
  enabled &&
  !/^codex_mentor_(?:workspace|discovery)_[a-f0-9]{12}_test$/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))
) {
  throw new Error("Isolated mentor discovery test database required");
}

describe.skipIf(!enabled).sequential("mentor discovery eligibility, ranking, pagination and live consistency", () => {
  const db = getPrisma();
  afterAll(disconnectPostgres);

  async function createUserWithProfile(options: {
    lecturer?: boolean;
    name?: string;
    isActive?: boolean;
    accountStatus?: string;
    emailVerified?: boolean;
    roleVerificationStatus?: string;
    positionStatus?: string;
    profileVisibility?: string;
    showInResearcherSearch?: boolean;
    allowCollaborationRequests?: boolean;
    supportEnabled?: boolean;
    maxActiveProjects?: number | null;
    academicRestrictionCaseId?: string | null;
    expertiseAreas?: string[];
    skills?: string[];
    researchKeywords?: string[];
    supportTypes?: string[];
    institution?: string;
  } = {}) {
    const lecturer = options.lecturer ?? true;
    const row = await db.user.create({
      data: {
        fullName: options.name ?? (lecturer ? `Dr. Mentor ${randomUUID().slice(0, 6)}` : `Student ${randomUUID().slice(0, 6)}`),
        email: `${randomUUID()}@discovery.invalid`,
        isActive: options.isActive ?? true,
        accountStatus: options.accountStatus ?? "ACTIVE",
        emailVerifiedAt: options.emailVerified === false ? null : new Date(),
        onboardingCompletedAt: new Date(),
        institution: options.institution ?? "LumiGap Research University",
        researchInterests: options.expertiseAreas ?? ["Artificial Intelligence"],
      },
    });
    await db.academicProfile.create({
      data: {
        userId: row.id,
        academicRole: lecturer ? "LECTURER" : "STUDENT",
        primaryPosition: lecturer ? "LECTURER" : "STUDENT",
        roleVerificationStatus: options.roleVerificationStatus ?? (lecturer ? "VERIFIED" : "SELF_DECLARED"),
        positionStatus: options.positionStatus ?? (lecturer ? "VERIFIED" : "NOT_SUBMITTED"),
        positionTitle: lecturer ? "Lecturer" : "Student",
        profileVisibility: options.profileVisibility ?? "PUBLIC",
        showInResearcherSearch: options.showInResearcherSearch ?? true,
        allowCollaborationRequests: options.allowCollaborationRequests ?? true,
        academicRestrictionCaseId: options.academicRestrictionCaseId ?? null,
        expertiseAreas: options.expertiseAreas ?? ["Artificial Intelligence"],
        researchKeywords: options.researchKeywords ?? ["Research Methodology"],
        skills: options.skills ?? ["PyTorch"],
        supportAvailability: {
          enabled: options.supportEnabled ?? lecturer,
          ...(options.maxActiveProjects !== undefined && options.maxActiveProjects !== null
            ? { maxActiveProjects: options.maxActiveProjects }
            : {}),
          ...(options.supportTypes?.length ? { types: options.supportTypes } : {}),
        },
      },
    });
    return row;
  }

  async function createActiveMentorshipOnOtherProject(mentorId: string, ownerId: string) {
    const otherProject = await createProjectFixture({
      data: {
        ownerId,
        title: `Other active project ${randomUUID().slice(0, 6)}`,
        researchField: "Computer Science",
        visibility: "PRIVATE",
        status: "ACTIVE",
      },
    });
    const req = await db.mentorshipRequest.create({
      data: {
        projectId: otherProject.id,
        mentorUserId: mentorId,
        requestedBy: ownerId,
        direction: "PROJECT_TO_LECTURER",
        mentorRole: "UNASSIGNED",
        status: "ACCEPTED",
        message: "Historical accepted mentorship",
        respondedAt: new Date(),
      },
    });
    await db.mentorRelationship.create({
      data: {
        projectId: otherProject.id,
        mentorUserId: mentorId,
        sourceRequestId: req.id,
        mentorRole: "UNASSIGNED",
        status: "ACTIVE",
      },
    });
    return { otherProject, req };
  }

  const inviteInput = (mentorUserId: string) => ({
    mentorUserId,
    mentorRole: "UNASSIGNED" as const,
    message: "We would appreciate your methodological guidance on our study design and evaluation.",
    idempotencyKey: randomUUID(),
    dossier: {
      researchSummary: "Our team studies reproducible evaluation protocols for scientific literature synthesis and gap analysis.",
      sharingConfirmed: true as const,
      expectations: { supportAreas: ["RESEARCH_METHODOLOGY"] as const },
      shareRepresentativeProfile: false,
      shareRepresentativeLinks: false,
      shareRepresentativeWorks: false,
      shareTeamOverview: false,
      shareCompetencies: false,
    },
  });

  it("enforces strict eligibility across unverified, inactive, restricted, disabled and verified lecturers", async () => {
    const tag = `elig-${randomUUID().slice(0, 8)}`;
    const owner = await createUserWithProfile({ lecturer: false, name: `${tag} Owner` });
    const member = await createUserWithProfile({ lecturer: true, name: `${tag} Member Lecturer` });
    const project = await createProjectFixture({
      data: {
        ownerId: owner.id,
        title: `${tag} Research Project`,
        researchField: "Artificial Intelligence",
        researchAreas: ["Artificial Intelligence"],
        visibility: "PRIVATE",
        status: "ACTIVE",
      },
    });
    await db.projectMember.create({ data: { projectId: project.id, userId: member.id, status: "ACTIVE" } });

    const eligible = await createUserWithProfile({ name: `${tag} Verified Accepting` });
    const unverifiedRole = await createUserWithProfile({ name: `${tag} Unverified Role`, roleVerificationStatus: "SELF_DECLARED" });
    const unverifiedPos = await createUserWithProfile({ name: `${tag} Unverified Pos`, positionStatus: "NOT_SUBMITTED" });
    const inactive = await createUserWithProfile({ name: `${tag} Inactive`, isActive: false });
    const suspended = await createUserWithProfile({ name: `${tag} Suspended`, accountStatus: "SUSPENDED" });
    const mentoringOff = await createUserWithProfile({ name: `${tag} Mentoring Off`, supportEnabled: false });
    const collabOff = await createUserWithProfile({ name: `${tag} Collab Off`, allowCollaborationRequests: false });
    const privateProf = await createUserWithProfile({ name: `${tag} Private`, profileVisibility: "PRIVATE" });
    const hiddenSearch = await createUserWithProfile({ name: `${tag} Hidden`, showInResearcherSearch: false });
    const restricted = await createUserWithProfile({ name: `${tag} Restricted` });
    const safetyReport = await db.academicProfileReport.create({
      data: {
        id: randomUUID(),
        reporterId: owner.id,
        targetUserId: restricted.id,
        category: "IMPERSONATION",
        claimScope: "PROFILE",
        description: "Safety review hold for eligibility test",
        status: "UNDER_REVIEW",
        snapshot: {},
      },
    });
    await db.academicProfile.update({
      where: { userId: restricted.id },
      data: { academicRestrictionCaseId: safetyReport.id },
    });

    const acceptingRes = await service.mentors(project.id, owner.id, { q: tag, availability: "accepting", pageSize: 30 });
    const allRes = await service.mentors(project.id, owner.id, { q: tag, availability: "all", pageSize: 30 });

    expect(new Set(acceptingRes.items.map(i => i._id))).toEqual(new Set([eligible.id, collabOff.id]));
    expect(acceptingRes.meta.total).toBe(2);
    expect(new Set(allRes.items.map(i => i._id))).toEqual(new Set([eligible.id, collabOff.id]));
    expect(allRes.meta.total).toBe(2);

    // Every excluded user is absent in both modes
    for (const excluded of [member, unverifiedRole, unverifiedPos, inactive, suspended, mentoringOff, privateProf, hiddenSearch, restricted]) {
      expect(allRes.items.some(i => i._id === excluded.id)).toBe(false);
    }

    // Revoking verification removes the lecturer immediately from discovery
    await db.academicProfile.update({
      where: { userId: eligible.id },
      data: { roleVerificationStatus: "REJECTED", positionStatus: "INVALIDATED" },
    });
    const afterRevoke = await service.mentors(project.id, owner.id, { q: tag, availability: "all", pageSize: 30 });
    expect(afterRevoke.items.map(i => i._id)).toEqual([collabOff.id]);
    expect(afterRevoke.meta.total).toBe(1);
  });

  it("uses exact active taxonomy matches, keeps sibling topics at field level, and excludes private expertise from suggestions", async () => {
    const tag = `taxonomy-${randomUUID().slice(0, 8)}`;
    const domain = await db.researchTopic.create({ data: { level: "domain", topicName: `${tag} Domain` } });
    const field = await db.researchTopic.create({ data: { level: "field", topicName: `${tag} Field`, parentTopicId: domain.id } });
    const subfield = await db.researchTopic.create({ data: { level: "subfield", topicName: `${tag} Subfield`, parentTopicId: field.id, aliases: [`${tag} subfield alias`] } });
    const siblingSubfield = await db.researchTopic.create({ data: { level: "subfield", topicName: `${tag} Sibling Subfield`, parentTopicId: field.id } });
    const topicAlias = `${tag} exact alias`;
    const topic = await db.researchTopic.create({ data: { level: "topic", topicName: `${tag} Topic`, parentTopicId: subfield.id, aliases: [topicAlias] } });
    const siblingTopic = await db.researchTopic.create({ data: { level: "topic", topicName: `${tag} Sibling Topic`, parentTopicId: siblingSubfield.id } });
    const owner = await createUserWithProfile({ lecturer: false, name: `${tag} Owner` });
    const project = await createProjectFixture({ data: {
      ownerId: owner.id,
      title: `${tag} Project without a research plan requirement`,
      researchField: field.topicName,
      researchKeywords: [topicAlias],
      researchClassification: { nodeIds: [], keywordIds: [], skillIds: [] },
      visibility: "PRIVATE",
      status: "ACTIVE",
    } });

    const direct = await createUserWithProfile({ name: `${tag} Direct topic`, researchKeywords: [topic.topicName] });
    const close = await createUserWithProfile({ name: `${tag} Shared subfield` });
    const sibling = await createUserWithProfile({ name: `${tag} Sibling topic` });
    const privateExact = await createUserWithProfile({ name: `${tag} Private exact`, researchKeywords: [topic.topicName] });
    await Promise.all([
      db.academicProfile.update({ where: { userId: close.id }, data: { researchSpecializations: [subfield.topicName] } }),
      db.academicProfile.update({ where: { userId: sibling.id }, data: { researchClassification: { nodeIds: [siblingTopic.id], keywordIds: [], skillIds: [] } } }),
      db.academicProfile.update({ where: { userId: privateExact.id }, data: {
        researchClassification: { nodeIds: [topic.id], keywordIds: [], skillIds: [] },
        privacySettings: { expertise: "PRIVATE" },
      } }),
    ]);

    const suggestions = await service.mentors(project.id, owner.id, { pageSize: 10 });
    const byId = new Map(suggestions.items.map(item => [item._id, item]));
    expect(suggestions.meta.total).toBe(3);
    expect(byId.get(direct.id)?.academicRelevance).toMatchObject({
      relevanceClass: "DIRECTLY_RELATED",
      matchedTopics: [{ id: topic.id, sources: ["PROFILE_DECLARATION"] }],
    });
    expect(byId.get(close.id)?.academicRelevance?.relevanceClass).toBe("CLOSELY_RELATED");
    expect(byId.get(sibling.id)?.academicRelevance?.relevanceClass).toBe("SAME_FIELD");
    expect(byId.has(privateExact.id)).toBe(false);

    const manualPrivate = await service.mentors(project.id, owner.id, { q: privateExact.fullName, availability: "all" });
    expect(manualPrivate.items[0]?.academicRelevance).toMatchObject({ relevanceClass: "INSUFFICIENT_EVIDENCE", matchedTopics: [] });

    await db.researchTopic.create({ data: { level: "topic", topicName: `${tag} Ambiguous Topic`, parentTopicId: siblingSubfield.id, aliases: [topicAlias] } });
    const ambiguousKeyword = await service.mentors(project.id, owner.id, { q: `${tag} `, availability: "all", pageSize: 20 });
    expect(ambiguousKeyword.items.find(item => item._id === direct.id)?.academicRelevance?.relevanceClass).toBe("SAME_FIELD");
    expect(ambiguousKeyword.items.some(item => item.academicRelevance?.relevanceClass === "DIRECTLY_RELATED")).toBe(false);
  });

  it("finds and invites a lecturer who mentors two teams without a capacity limit and has collaboration turned off", async () => {
    const owner = await createUserWithProfile({ lecturer: false });
    const mentor = await createUserWithProfile({ allowCollaborationRequests: false });
    await createActiveMentorshipOnOtherProject(mentor.id, owner.id);
    await createActiveMentorshipOnOtherProject(mentor.id, owner.id);
    const project = await createProjectFixture({
      data: { ownerId: owner.id, title: "Study design evaluation", researchField: "Computer Science", visibility: "PRIVATE", status: "ACTIVE" },
    });

    const results = await service.mentors(project.id, owner.id, { availability: "accepting", q: mentor.fullName });
    expect(results.items.find(item => item._id === mentor.id)).toMatchObject({
      activeProjectCount: 2,
      maxActiveProjects: null,
    });
    expect(results.items.find(item => item._id === mentor.id)?.academicRelevance?.eligibleForSuggestion).toBe(true);
    const evidence = await service.mentorEvidence(project.id, owner.id, mentor.id);
    expect(evidence.recommendation.eligibility.canInvite).toBe(true);
    const request = await service.request(project.id, owner.id, inviteInput(mentor.id));
    expect((await service.accept(project.id, request.id, mentor.id)).status).toBe("ACCEPTED");
  });

  it("synchronizes capacity, pending/active status, live invite re-checks, shortlist and lifecycle preservation", async () => {
    const tag = `cons-${randomUUID().slice(0, 8)}`;
    const owner = await createUserWithProfile({ lecturer: false, name: `${tag} Owner` });
    const member = await createUserWithProfile({ lecturer: false, name: `${tag} Member` });
    const otherOwner = await createUserWithProfile({ lecturer: false, name: `${tag} Other Owner` });
    const project = await createProjectFixture({
      data: {
        ownerId: owner.id,
        title: `${tag} Consistency Project`,
        researchField: "Artificial Intelligence",
        researchAreas: ["Artificial Intelligence", "Natural Language Processing"],
        visibility: "PRIVATE",
        status: "ACTIVE",
      },
    });
    await db.projectMember.create({ data: { projectId: project.id, userId: member.id, status: "ACTIVE" } });

    const acceptingMentor = await createUserWithProfile({ name: `${tag} Accepting`, maxActiveProjects: 2, expertiseAreas: ["Artificial Intelligence"] });
    const fullMentor = await createUserWithProfile({ name: `${tag} Capacity Full`, maxActiveProjects: 1, expertiseAreas: ["Artificial Intelligence"] });
    const pendingMentor = await createUserWithProfile({ name: `${tag} Pending Mentor`, expertiseAreas: ["Artificial Intelligence"] });
    const activeMentor = await createUserWithProfile({ name: `${tag} Active Mentor`, expertiseAreas: ["Artificial Intelligence"] });

    // Fill fullMentor to 1/1 active project on another project
    await createActiveMentorshipOnOtherProject(fullMentor.id, otherOwner.id);

    // Create a real pending invitation and an active mentor on this project
    const pendingReq = await service.request(project.id, owner.id, inviteInput(pendingMentor.id));
    const activeReq = await service.request(project.id, owner.id, inviteInput(activeMentor.id));
    await service.accept(project.id, activeReq.id, activeMentor.id);

    // 1. Default accepting scope excludes full, pending, and active mentors — and reports exact total
    const acceptingOnly = await service.mentors(project.id, owner.id, { q: tag, availability: "accepting", pageSize: 30 });
    expect(acceptingOnly.items.map(i => i._id)).toEqual([acceptingMentor.id]);
    expect(acceptingOnly.meta.total).toBe(1);
    expect(acceptingOnly.items[0]?.academicRelevance?.eligibleForSuggestion).toBe(true);
    expect(acceptingOnly.items[0]?.remainingSlots).toBe(2);

    // 2. All eligible scope includes all 4, placing invitable first and marking statuses accurately
    const allEligible = await service.mentors(project.id, owner.id, { q: tag, availability: "all", pageSize: 30 });
    expect(allEligible.meta.total).toBe(4);
    expect(allEligible.items[0]?._id).toBe(acceptingMentor.id);
    const fullDto = allEligible.items.find(i => i._id === fullMentor.id)!;
    const pendingDto = allEligible.items.find(i => i._id === pendingMentor.id)!;
    const activeDto = allEligible.items.find(i => i._id === activeMentor.id)!;
    expect(fullDto.capacityReached).toBe(true);
    expect(fullDto.remainingSlots).toBe(0);
    expect(fullDto.academicRelevance?.eligibleForSuggestion).toBe(false);
    expect(pendingDto.mentorshipStatus).toBe("PENDING");
    expect(pendingDto.academicRelevance?.eligibleForSuggestion).toBe(false);
    expect(activeDto.mentorshipStatus).toBe("ACTIVE");
    expect(activeDto.academicRelevance?.eligibleForSuggestion).toBe(false);

    // Never fabricate percentage scores in explanations
    expect(JSON.stringify(allEligible.items)).not.toMatch(/\b\d{1,3}%\b/);

    // 3. Backend blocks inviting or suggesting a capacity-reached mentor (even directly via API)
    await expect(service.request(project.id, owner.id, inviteInput(fullMentor.id))).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.suggest(project.id, member.id, { mentorUserId: fullMentor.id, message: "Please consider this mentor" })).rejects.toMatchObject({ statusCode: 409 });

    // 4. Status changes AFTER list load: add acceptingMentor to shortlist, then fill their capacity
    await mentorPlanService.change(project.id, owner.id, { action: "add", mentorUserId: acceptingMentor.id, mentorRole: "UNASSIGNED", expectedVersion: 0 });
    await createActiveMentorshipOnOtherProject(acceptingMentor.id, otherOwner.id);
    await createActiveMentorshipOnOtherProject(acceptingMentor.id, otherOwner.id);

    // Shortlist live check now marks candidate INELIGIBLE (canSend: false) while keeping the entry
    const planAfterFull = await mentorPlanService.read(project.id, owner.id);
    const shortlisted = planAfterFull.candidates.find(c => c.mentorUserId === acceptingMentor.id)!;
    expect(shortlisted.status).toBe("INELIGIBLE");
    expect(shortlisted.canSend).toBe(false);
    expect(shortlisted.unavailableReason).toBeTruthy();

    // Direct invite from stale UI state fails with 409
    await expect(service.request(project.id, owner.id, inviteInput(acceptingMentor.id))).rejects.toMatchObject({ statusCode: 409 });

    // 5. Mentor turns off mentoring or loses verification after list load:
    // blocks new invitations while preserving existing pending request and active relationship!
    await db.academicProfile.update({ where: { userId: pendingMentor.id }, data: { supportAvailability: { enabled: false } } });
    await db.academicProfile.update({ where: { userId: activeMentor.id }, data: { positionStatus: "INVALIDATED" } });

    const freshProject2 = await createProjectFixture({
      data: { ownerId: owner.id, title: `${tag} Fresh Project 2`, researchField: "Artificial Intelligence", visibility: "PRIVATE", status: "ACTIVE" },
    });
    await expect(service.request(freshProject2.id, owner.id, inviteInput(pendingMentor.id))).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.request(freshProject2.id, owner.id, inviteInput(activeMentor.id))).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.mentorEvidence(freshProject2.id, owner.id, pendingMentor.id)).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.mentorEvidence(freshProject2.id, owner.id, activeMentor.id)).rejects.toMatchObject({ statusCode: 403 });

    // Existing pending request and active relationship on the original project remain preserved!
    expect((await db.mentorshipRequest.findUniqueOrThrow({ where: { id: pendingReq.id } })).status).toBe("PENDING");
    expect(await db.mentorRelationship.count({ where: { projectId: project.id, mentorUserId: activeMentor.id, status: "ACTIVE" } })).toBe(1);
  });

  it("paginates the complete candidate set with zero duplicates, zero skips, exact totalCount, and stable order across page sizes and filters", async () => {
    const tag = `pg120-${randomUUID().slice(0, 8)}`;
    const owner = await createUserWithProfile({ lecturer: false, name: `${tag} Owner` });
    const otherOwner = await createUserWithProfile({ lecturer: false, name: `${tag} Other Owner` });
    const project = await createProjectFixture({
      data: {
        ownerId: owner.id,
        title: `${tag} Large Scale Mentorship Study`,
        researchField: "Computer Vision",
        researchAreas: ["Computer Vision", "Medical Imaging"],
        visibility: "PRIVATE",
        status: "ACTIVE",
      },
    });

    // Create 135 accepting + 25 capacity-reached = 160 candidates.
    const acceptingCount = 135;
    const fullCount = 25;
    const totalEligible = acceptingCount + fullCount; // 160

    const createdUsers = Array.from({ length: totalEligible }, (_, idx) => {
      const id = randomUUID();
      const isFull = idx >= acceptingCount;
      const isStrongTopic = idx % 3 === 0;
      const padded = String(idx + 1).padStart(3, "0");
      return {
        id,
        isFull,
        isStrongTopic,
        fullName: `${tag} Mentor ${padded}`,
        email: `${tag}-${padded}-${id.slice(0, 6)}@discovery.invalid`,
      };
    });

    await db.user.createMany({
      data: createdUsers.map(u => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        isActive: true,
        accountStatus: "ACTIVE",
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
        institution: "LumiGap Scale University",
        researchInterests: u.isStrongTopic ? ["Computer Vision", "Medical Imaging"] : ["Applied Statistics"],
      })),
    });

    await db.academicProfile.createMany({
      data: createdUsers.map(u => ({
        userId: u.id,
        academicRole: "LECTURER",
        primaryPosition: "LECTURER",
        roleVerificationStatus: "VERIFIED",
        positionStatus: "VERIFIED",
        positionTitle: "Lecturer",
        profileVisibility: "PUBLIC",
        showInResearcherSearch: true,
        allowCollaborationRequests: true,
        expertiseAreas: u.isStrongTopic ? ["Computer Vision"] : ["Applied Statistics"],
        researchKeywords: u.isStrongTopic ? ["Medical Imaging"] : ["Data Analysis"],
        skills: ["PyTorch"],
        supportAvailability: {
          enabled: true,
          maxActiveProjects: u.isFull ? 1 : 5,
        },
      })),
    });

    // Mark the 25 full mentors as capacity-reached via active relationships on live projects (<=2 mentors/project trigger)
    const fullUsers = createdUsers.filter(u => u.isFull);
    const fillerProjects = await Promise.all(
      Array.from({ length: Math.ceil(fullUsers.length / 2) }, (_, idx) =>
        createProjectFixture({
          data: {
            ownerId: otherOwner.id,
            title: `${tag} External Active Project ${idx + 1}`,
            researchField: "Computer Vision",
            visibility: "PRIVATE",
            status: "ACTIVE",
          },
        }),
      ),
    );
    const fillerRequests = fullUsers.map((u, idx) => ({
      id: randomUUID(),
      projectId: fillerProjects[Math.floor(idx / 2)]!.id,
      mentorUserId: u.id,
      requestedBy: otherOwner.id,
      direction: "PROJECT_TO_LECTURER",
      mentorRole: "UNASSIGNED",
      status: "ACCEPTED",
      message: "Active mentorship",
      respondedAt: new Date(),
    }));
    await db.mentorshipRequest.createMany({ data: fillerRequests });
    await db.mentorRelationship.createMany({
      data: fillerRequests.map(req => ({
        projectId: req.projectId,
        mentorUserId: req.mentorUserId,
        sourceRequestId: req.id,
        mentorRole: "UNASSIGNED",
        status: "ACTIVE",
      })),
    });

    // Helper to traverse every page and assert no empty pages / duplicates / skips
    async function collectAllPages(query: Parameters<typeof service.mentors>[2]) {
      const first = await service.mentors(project.id, owner.id, { ...query, page: 1 });
      const items = [...first.items];
      const total = first.meta.total;
      const totalPages = first.meta.totalPages;
      for (let page = 2; page <= totalPages; page += 1) {
        const res = await service.mentors(project.id, owner.id, { ...query, page });
        expect(res.meta.total).toBe(total);
        expect(res.items.length).toBeGreaterThan(0);
        items.push(...res.items);
      }
      const ids = items.map(item => item._id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBe(total);
      return { items, ids, total, totalPages };
    }

    // 1. Accepting scope returns every eligible candidate across all pages.
    const acc25 = await collectAllPages({ q: tag, availability: "accepting", pageSize: 25 });
    expect(acc25.total).toBe(acceptingCount);
    expect(acc25.totalPages).toBe(Math.ceil(acceptingCount / 25));
    expect(acc25.items.every(item => !item.capacityReached && item.academicRelevance?.eligibleForSuggestion === true)).toBe(true);

    // 2. Accepting scope with pageSize=12 must produce the EXACT same full ordering (100% stable across page sizes!)
    const acc12 = await collectAllPages({ q: tag, availability: "accepting", pageSize: 12 });
    expect(acc12.total).toBe(acceptingCount);
    expect(acc12.ids).toEqual(acc25.ids);

    // 3. All-eligible scope keeps the available lecturers first, followed by capacity-reached candidates.
    const all25 = await collectAllPages({ q: tag, availability: "all", pageSize: 25 });
    expect(all25.total).toBe(totalEligible);
    expect(all25.items.slice(0, acceptingCount).every(item => item.academicRelevance?.eligibleForSuggestion === true)).toBe(true);
    expect(all25.items.slice(acceptingCount).every(item => item.capacityReached === true && item.academicRelevance?.eligibleForSuggestion === false)).toBe(true);

    // 4. Changing area filter updates counts accurately in both modes
    const expectedStrongAccepting = createdUsers.filter(u => !u.isFull && u.isStrongTopic).length;
    const expectedStrongAll = createdUsers.filter(u => u.isStrongTopic).length;
    const areaAccepting = await service.mentors(project.id, owner.id, { q: tag, area: "Computer Vision", availability: "accepting", pageSize: 12 });
    const areaAll = await service.mentors(project.id, owner.id, { q: tag, area: "Computer Vision", availability: "all", pageSize: 12 });
    expect(areaAccepting.meta.total).toBe(expectedStrongAccepting);
    expect(areaAll.meta.total).toBe(expectedStrongAll);

    // 5. Non-project public endpoint (/academic-support/available-mentors) also filters & counts accepting in SQL
    const pubAccepting = await service.availableMentors(owner.id, { q: tag, availability: "accepting", page: 1, pageSize: 10 });
    expect(pubAccepting.meta.total).toBe(acceptingCount);
    expect(pubAccepting.items).toHaveLength(10);
    expect(pubAccepting.items.every(item => !item.capacityReached)).toBe(true);
  }, 30_000);
  it("keeps discovery, exact owner preview and consent projection consistent without granting access before acceptance", async () => {
    const tag = `team-${randomUUID().slice(0, 8)}`;
    const owner = await createUserWithProfile({ lecturer: false });
    const mentor = await createUserWithProfile();
    const member = await createUserWithProfile({ lecturer: false });
    const hidden = await createUserWithProfile({ lecturer: false, profileVisibility: "PRIVATE" });
    const inactive = await createUserWithProfile({ lecturer: false, accountStatus: "SUSPENDED" });
    const former = await createUserWithProfile({ lecturer: false });
    const policy = normalizeProspectiveAccessForSave({ preset: "ADVISOR", permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"], expiresAt: null }, owner.id);
    const p = await createProjectFixture({ data: { ownerId: owner.id, title: tag, status: "ACTIVE", visibility: "PRIVATE", mentorshipDiscovery: "SEEKING_MENTOR", mentorshipSummary: "We study reproducible evaluation of literature synthesis.", mentorshipProfile: { prospectiveAccess: policy } } });
    await db.projectMember.createMany({ data: [member,hidden,inactive,former].map(u => ({ projectId: p.id, userId: u.id, status: u.id === former.id ? "LEFT" : "ACTIVE", mentorshipProfileShared: u.id !== member.id })) });
    const before = await service.opportunityDossier(p.id, mentor.id);
    expect(before.team).toMatchObject({ teamMemberCount: 3, unsharedMemberCount: 1 });
    expect(before.team.consentedMembers.map(m => m.userId)).toEqual(expect.arrayContaining([owner.id, member.id]));
    await expect(service.updateMyProfileConsent(p.id, owner.id, { shared: true, userId: member.id })).rejects.toBeDefined();
    await service.updateMyProfileConsent(p.id, owner.id, { shared: true });
    await service.updateMyProfileConsent(p.id, member.id, { shared: true, roleNote: "Data analysis" });
    await db.academicProfile.update({ where: { userId: member.id }, data: { privacySettings: { skills: "PRIVATE", affiliation: "PRIVATE", researchMethods: ["Survey design"] } } });
    const preview = await service.previewTeamDossier(p.id, owner.id);
    const lecturerView = await service.opportunityDossier(p.id, mentor.id);
    expect(preview.team).toEqual(lecturerView.team);
    expect((await service.previewTeamDossier(p.id, member.id)).team).toEqual(lecturerView.team);
    expect((await service.myProfileConsent(p.id, member.id)).memberConsentSummary?.totalMembers).toBe(3);
    await expect(service.previewTeamDossier(p.id, former.id)).rejects.toMatchObject({ statusCode: 403 });
    expect(lecturerView.team.consentedMembers).toHaveLength(2);
    const sharedMember = lecturerView.team.consentedMembers.find(m => m.userId === member.id)!;
    expect(sharedMember.skills).toEqual([]);
    expect(sharedMember.institutionName).toBeUndefined();
    expect(sharedMember.profileUrl).toBe(`/academics/${member.id}`);
    expect(sharedMember.researchResponsibility).toBe("Data analysis");
    const listed = await service.discovery(mentor.id, { q: tag });
    expect(listed.items[0]).toMatchObject({ teamMemberCount: 3, sharedProfileCount: 2 });
    const settings = await service.settings(p.id, owner.id);
    expect(settings.memberConsentSummary?.consentedCount).toBe(2);
    await service.updateMyProfileConsent(p.id, member.id, { shared: false });
    expect((await service.opportunityDossier(p.id, mentor.id)).team.consentedMembers).toHaveLength(1);
    await db.projectMember.update({ where: { projectId_userId: { projectId: p.id, userId: member.id } }, data: { status: "LEFT" } });
    expect((await service.opportunityDossier(p.id, mentor.id)).team.teamMemberCount).toBe(2);
    const offer = await service.propose(p.id, mentor.id, { supportAreas: ["RESEARCH_METHODOLOGY"], message: "I can discuss study design and evaluation protocols with the team.", consentConfirmed: true, expectedDiscoveryVersion: p.version, expectedPolicyHash: policy.policyHash, idempotencyKey: randomUUID() });
    const incoming = await service.list(p.id, owner.id);
    const outgoing = await service.mine(mentor.id);
    expect(incoming.requests.some(r => r.id === offer.id)).toBe(true);
    expect(outgoing.requests.some(r => r.id === offer.id)).toBe(true);
    expect((await service.requestDetail(p.id, offer.id, mentor.id)).actions.openProject).toBe(false);
    expect(await db.mentorRelationship.count({ where: { projectId: p.id, mentorUserId: mentor.id } })).toBe(0);
  });

  it("explains current capacity and prospective-policy blockers and rejects direct proposal bypass", async () => {
    const owner = await createUserWithProfile({ lecturer: false });
    const mentor = await createUserWithProfile({ maxActiveProjects: 1 });
    const p = await createProjectFixture({ data: { ownerId: owner.id, title: "Scoped dossier eligibility", status: "ACTIVE", mentorshipDiscovery: "SEEKING_MENTOR", mentorshipSummary: "A research team requesting experimental design guidance." } });
    const dossier = await service.opportunityDossier(p.id, mentor.id);
    expect(dossier.viewerState).toMatchObject({ canPropose: false, blockedReason: "PROSPECTIVE_ACCESS_NOT_CONFIGURED" });
    const policy = normalizeProspectiveAccessForSave({ preset: "ADVISOR", permissions: ["OVERVIEW_VIEW"], expiresAt: null }, owner.id);
    await db.project.update({ where: { id: p.id }, data: { mentorshipProfile: { prospectiveAccess: policy } } });
    await createActiveMentorshipOnOtherProject(mentor.id, owner.id);
    expect((await service.opportunityDossier(p.id, mentor.id)).viewerState).toMatchObject({ canPropose: false, blockedReason: "MENTOR_CAPACITY_REACHED" });
    await expect(service.propose(p.id, mentor.id, { supportAreas: ["RESEARCH_DIRECTION"], message: "I can discuss the research question and study design.", consentConfirmed: true, expectedDiscoveryVersion: p.version, expectedPolicyHash: policy.policyHash, idempotencyKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    await db.project.update({ where: { id: p.id }, data: { mentorshipDiscovery: "CLOSED" } });
    await expect(service.opportunityDossier(p.id, mentor.id)).rejects.toMatchObject({ statusCode: 404 });
  });

});
