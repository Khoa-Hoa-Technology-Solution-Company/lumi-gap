import { describe, expect, it } from "vitest";
import {
  buildCurrentAccessSummary,
  buildInitialAgreement,
  buildMentorshipTimeline,
  computeMentorshipProvenance,
  parseInitialAccessFromEvent,
} from "../mentorship-history-detail.js";

describe("mentorship history provenance, agreement, access, and timeline rules", () => {
  it("classifies complete, partial, and legacy fallback snapshots accurately and flags legacy timestamp anomalies without modifying them", () => {
    const t1 = new Date("2026-10-18T13:09:52.354Z");
    const tEarlier = new Date("2026-10-18T13:09:51.925Z");

    const legacy = computeMentorshipProvenance(
      { status: "ACCEPTED", invitationSnapshot: null, createdAt: t1, respondedAt: tEarlier },
      undefined,
      "UNAVAILABLE",
    );
    expect(legacy).toEqual({
      projectSummarySource: "CURRENT_AUTHORIZED_DATA",
      participantSource: "CURRENT_AUTHORIZED_DATA",
      agreementSource: "ORIGINAL_REQUEST_RECORD",
      initialAccessSource: "UNAVAILABLE",
      snapshotCompleteness: "LEGACY_FALLBACK",
      missingFields: ["project_snapshot", "sender_snapshot"],
      timestampAnomaly: true,
    });

    const partial = computeMentorshipProvenance(
      {
        status: "CLOSED_CAPACITY_REACHED",
        invitationSnapshot: { project: { title: "Partial Project", summary: "Only project stored" } },
        createdAt: tEarlier,
        respondedAt: t1,
      },
      undefined,
      "UNAVAILABLE",
    );
    expect(partial.snapshotCompleteness).toBe("PARTIAL");
    expect(partial.projectSummarySource).toBe("INVITATION_SNAPSHOT");
    expect(partial.participantSource).toBe("CURRENT_AUTHORIZED_DATA");
    expect(partial.missingFields).toEqual(["sender_profile"]);
    expect(partial.timestampAnomaly).toBeUndefined();

    const complete = computeMentorshipProvenance(
      {
        status: "ACCEPTED",
        invitationSnapshot: {
          project: { title: "Frozen", summary: "Snapshot abstract" },
          sender: { fullName: "Student Owner" },
        },
        createdAt: tEarlier,
        respondedAt: t1,
      },
      { proposalKind: "INVITATION", supportAreas: ["EXPERIMENT_DESIGN"] },
      "ACCEPTED_REVISION",
    );
    expect(complete.snapshotCompleteness).toBe("COMPLETE");
    expect(complete.agreementSource).toBe("ACCEPTED_REVISION");
    expect(complete.initialAccessSource).toBe("ACCEPTED_REVISION");
    expect(complete.missingFields).toBeUndefined();
  });

  it("builds initial agreements strictly from persisted accepted data without fabricating scope or initial access", () => {
    const acceptedAt = new Date("2026-11-20T10:00:00.000Z");

    // Non-accepted request has no initial agreement
    expect(
      buildInitialAgreement(
        { status: "DECLINED", proposalVersion: 1, respondedAt: acceptedAt, mentorRole: "PRIMARY" },
        undefined,
      ),
    ).toBeUndefined();

    // Legacy accepted request without terms or access events
    const legacyAgreement = buildInitialAgreement(
      { status: "ACCEPTED", proposalVersion: 1, respondedAt: acceptedAt, mentorRole: "PRIMARY" },
      undefined,
      undefined,
    );
    expect(legacyAgreement).toMatchObject({
      acceptedRevision: 1,
      acceptedRole: "PRIMARY",
      agreedSupportAreas: [],
      hasStructuredScopeConfirmation: false,
      source: "ORIGINAL_REQUEST_RECORD",
    });
    expect(legacyAgreement?.initialAccess).toBeUndefined();

    // Structured accepted agreement with needConfirmations and initial ACCESS_ACCEPTED event
    const structured = buildInitialAgreement(
      { status: "ACCEPTED", proposalVersion: 2, respondedAt: acceptedAt, mentorRole: "PRIMARY" },
      {
        proposalKind: "COUNTER_PROPOSAL",
        supportAreas: ["EXPERIMENT_DESIGN", "DATA_ANALYSIS"],
        availability: { frequency: "BIWEEKLY", duration: "1_SEMESTER", mode: "ONLINE" },
        needConfirmations: [
          { needId: "n1", needTitle: "Thiết kế thực nghiệm", response: "CAN_SUPPORT" },
          { needId: "n2", needTitle: "Phản biện bản thảo", response: "NEEDS_DISCUSSION" },
        ],
      },
      {
        id: "ev1",
        type: "ACCESS_ACCEPTED",
        actorId: "mentor-1",
        details: { preset: "ADVISOR", permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"], expiresAt: null },
        createdAt: acceptedAt,
      },
    );
    expect(structured?.hasStructuredScopeConfirmation).toBe(true);
    expect(structured?.needConfirmations).toHaveLength(2);
    expect(structured?.initialAccess).toEqual({
      preset: "ADVISOR",
      permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT"],
      expiresAt: null,
    });
    expect(parseInitialAccessFromEvent(undefined)).toBeUndefined();
  });

  it("evaluates current access independently from relationship status and restricts shared resource titles to principals", () => {
    const activePolicy = {
      id: "acc-1",
      requestId: "req-1",
      relationshipId: "rel-1",
      version: 2,
      preset: "ADVISOR" as const,
      permissions: ["OVERVIEW_VIEW", "MENTOR_CHAT", "PAPERS_VIEW"] as const,
      expiresAt: null,
      revokedAt: null,
      effective: true,
    };

    // Active relationship + effective access (principal vs non-principal)
    const principalView = buildCurrentAccessSummary({
      requestStatus: "ACCEPTED",
      relationship: { status: "ACTIVE", endedAt: null },
      accessPolicy: { ...activePolicy, permissions: [...activePolicy.permissions] },
      mentorEligible: true,
      isPrincipal: true,
      sharedResourceTitles: ["Paper A", "Manuscript v2"],
      assignedReviewCount: 1,
    });
    expect(principalView).toMatchObject({
      state: "ACTIVE",
      effective: true,
      sharedResourceCount: 2,
      sharedResourceTitles: ["Paper A", "Manuscript v2"],
      assignedReviewCount: 1,
    });

    const memberView = buildCurrentAccessSummary({
      requestStatus: "ACCEPTED",
      relationship: { status: "ACTIVE", endedAt: null },
      accessPolicy: { ...activePolicy, permissions: [...activePolicy.permissions] },
      mentorEligible: true,
      isPrincipal: false,
      sharedResourceTitles: ["Paper A"],
      assignedReviewCount: 1,
    });
    expect(memberView.state).toBe("ACTIVE");
    expect(memberView.sharedResourceTitles).toBeUndefined();
    expect(memberView.assignedReviewCount).toBeUndefined();

    // Active relationship + revoked access (MUST NOT claim relationship ended)
    const revokedActive = buildCurrentAccessSummary({
      requestStatus: "ACCEPTED",
      relationship: { status: "ACTIVE", endedAt: null },
      accessPolicy: { ...activePolicy, permissions: [...activePolicy.permissions], effective: false, revokedAt: "2026-11-22T00:00:00.000Z" },
      mentorEligible: true,
      isPrincipal: true,
    });
    expect(revokedActive).toMatchObject({ state: "REVOKED", effective: false, reasonCode: "ACCESS_REVOKED" });

    // Active relationship + expired access
    const expiredActive = buildCurrentAccessSummary({
      requestStatus: "ACCEPTED",
      relationship: { status: "ACTIVE", endedAt: null },
      accessPolicy: { ...activePolicy, permissions: [...activePolicy.permissions], effective: false, expiresAt: "2020-01-01T00:00:00.000Z" },
      mentorEligible: true,
      isPrincipal: true,
    });
    expect(expiredActive).toMatchObject({ state: "EXPIRED", effective: false, reasonCode: "ACCESS_EXPIRED" });

    // Active relationship + suspended lecturer eligibility
    const ineligible = buildCurrentAccessSummary({
      requestStatus: "ACCEPTED",
      relationship: { status: "ACTIVE", endedAt: null },
      accessPolicy: { ...activePolicy, permissions: [...activePolicy.permissions], effective: false },
      mentorEligible: false,
      isPrincipal: true,
    });
    expect(ineligible).toMatchObject({ state: "INELIGIBLE", effective: false, reasonCode: "LECTURER_ELIGIBILITY_SUSPENDED" });

    // Ended relationship
    const ended = buildCurrentAccessSummary({
      requestStatus: "ACCEPTED",
      relationship: { status: "ENDED", endedAt: new Date("2026-11-25T00:00:00.000Z") },
      accessPolicy: { ...activePolicy, permissions: [...activePolicy.permissions], effective: false },
      mentorEligible: true,
      isPrincipal: true,
    });
    expect(ended).toMatchObject({ state: "REVOKED", effective: false, reasonCode: "RELATIONSHIP_ENDED" });
  });

  it("builds a chronological timeline from persisted events only and redacts private details for non-principals", () => {
    const nameMap = new Map([
      ["owner-1", "Student Owner"],
      ["mentor-1", "Dr. Mentor"],
    ]);
    const t0 = new Date("2026-10-01T08:00:00.000Z");
    const t1 = new Date("2026-10-02T09:00:00.000Z");
    const t2 = new Date("2026-10-03T10:00:00.000Z");
    const t3 = new Date("2026-10-10T11:00:00.000Z");
    const t4 = new Date("2026-10-15T12:00:00.000Z");
    const t5 = new Date("2026-11-01T13:00:00.000Z");

    const commonInput = {
      chain: [
        {
          id: "req-v1",
          direction: "PROJECT_TO_LECTURER",
          status: "SUPERSEDED",
          mentorRole: "PRIMARY",
          requestedBy: "owner-1",
          mentorUserId: "mentor-1",
          proposalVersion: 1,
          responseNote: null,
          closeReason: "TERMS_COUNTER_PROPOSED",
          createdAt: t0,
          respondedAt: t1,
        },
        {
          id: "req-v2",
          direction: "LECTURER_TO_PROJECT",
          status: "ACCEPTED",
          mentorRole: "SECONDARY",
          requestedBy: "mentor-1",
          mentorUserId: "mentor-1",
          proposalVersion: 2,
          responseNote: "Private acceptance note",
          closeReason: null,
          createdAt: t1,
          respondedAt: t2,
          changeSummary: "Adjusted role to Secondary",
        },
      ],
      relationship: {
        id: "rel-1",
        status: "ENDED",
        mentorRole: "PRIMARY",
        startedAt: t2,
        endedAt: t5,
        endedById: "owner-1",
        endReason: "Private termination reason",
      },
      roleActivities: [
        {
          id: "act-role-1",
          actorId: "mentor-1",
          metadata: { assignments: [{ relationshipId: "rel-1", from: "SECONDARY", to: "PRIMARY" }] },
          createdAt: t3,
        },
      ],
      accessEvents: [
        { id: "ae-1", type: "ACCESS_UPDATED", actorId: "owner-1", details: {}, createdAt: t4 },
      ],
      clarificationSummary: { count: 3, firstAt: "2026-10-01T12:00:00.000Z" },
      nameMap,
      ownerId: "owner-1",
    };

    const principalTimeline = buildMentorshipTimeline({ ...commonInput, isPrincipal: true });
    expect(principalTimeline.map(e => e.type)).toEqual([
      "INVITATION_CREATED",
      "CLARIFICATION_RECORDED",
      "REVISION_SENT",
      "REQUEST_SUPERSEDED",
      "REQUEST_ACCEPTED",
      "RELATIONSHIP_STARTED",
      "ROLE_CHANGED",
      "ACCESS_POLICY_UPDATED",
      "RELATIONSHIP_ENDED",
    ]);
    expect(principalTimeline.find(e => e.type === "RELATIONSHIP_ENDED")?.description).toBe("Private termination reason");
    expect(principalTimeline.find(e => e.type === "ROLE_CHANGED")?.description).toBe("SECONDARY->PRIMARY");

    // Team member (non-principal) MUST NOT see private clarification summary, access audit events, responseNote, or endReason
    const memberTimeline = buildMentorshipTimeline({ ...commonInput, isPrincipal: false });
    expect(memberTimeline.some(e => e.type === "CLARIFICATION_RECORDED")).toBe(false);
    expect(memberTimeline.some(e => e.type === "ACCESS_POLICY_UPDATED")).toBe(false);
    expect(memberTimeline.find(e => e.type === "REQUEST_ACCEPTED")?.description).toBeUndefined();
    expect(memberTimeline.find(e => e.type === "RELATIONSHIP_ENDED")?.description).toBeUndefined();
  });

  it("preserves legacy inverted timestamps in timeline without hiding them and attaches an explicit note", () => {
    const createdAt = new Date("2026-10-18T13:09:52.354Z");
    const respondedAt = new Date("2026-10-18T13:09:51.925Z");
    const timeline = buildMentorshipTimeline({
      chain: [
        {
          id: "legacy-req",
          direction: "PROJECT_TO_LECTURER",
          status: "ACCEPTED",
          mentorRole: "PRIMARY",
          requestedBy: "owner-1",
          mentorUserId: "mentor-1",
          proposalVersion: 1,
          responseNote: null,
          closeReason: null,
          createdAt,
          respondedAt,
        },
      ],
      relationship: null,
      roleActivities: [],
      accessEvents: [],
      nameMap: new Map([["owner-1", "Owner"], ["mentor-1", "Mentor"]]),
      ownerId: "owner-1",
      isPrincipal: true,
    });
    const accepted = timeline.find(e => e.type === "REQUEST_ACCEPTED")!;
    const created = timeline.find(e => e.type === "INVITATION_CREATED")!;
    expect(accepted.occurredAt).toBe(respondedAt.toISOString());
    expect(created.occurredAt).toBe(createdAt.toISOString());
    expect(accepted.timestampNote).toBe("LEGACY_TIMESTAMP_PRECEDES_CREATION");
  });
});
