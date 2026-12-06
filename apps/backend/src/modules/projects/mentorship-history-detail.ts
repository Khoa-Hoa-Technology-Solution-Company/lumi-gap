import type {
  HistoricalDataSource,
  MentorAccessPolicy,
  MentorPermission,
  MentorPreset,
  MentorRole,
  MentorshipCurrentAccessSummary,
  MentorshipDataProvenance,
  MentorshipHistoryEvent,
  MentorshipInitialAgreement,
  MentorshipProposalTerms,
  MentorshipRequestStatus,
} from "@trend/shared-types";
import type { MentorRelationship, MentorshipRequest } from "../../generated/prisma/client.js";

type RawSnapshot = {
  project?: { title?: string; summary?: string } | null;
  sender?: { fullName?: string } | null;
  dossier?: {
    presentation?: string;
    senderDisplayName?: string;
    project?: { title?: string; abstract?: string };
    team?: { representative?: { fullName?: string } | null };
  } | null;
} | null;

type RawAccessEvent = {
  id: string;
  type: string;
  actorId: string;
  details: unknown;
  createdAt: Date;
};

type RawRoleActivity = {
  id: string;
  actorId: string | null;
  metadata: unknown;
  createdAt: Date;
};

export function parseInitialAccessFromEvent(event: RawAccessEvent | undefined): MentorshipInitialAgreement["initialAccess"] | undefined {
  if (!event || !event.details || typeof event.details !== "object" || Array.isArray(event.details)) return undefined;
  const details = event.details as Record<string, unknown>;
  const preset = details.preset;
  if (preset !== "OBSERVER" && preset !== "ADVISOR" && preset !== "REVIEWER") return undefined;
  const permissions = Array.isArray(details.permissions)
    ? details.permissions.filter((p): p is MentorPermission => typeof p === "string")
    : [];
  if (!permissions.length) return undefined;
  const expiresAt = typeof details.expiresAt === "string" && details.expiresAt.trim() ? details.expiresAt : null;
  return {
    preset: preset as MentorPreset,
    permissions,
    expiresAt,
  };
}

export function computeMentorshipProvenance(
  request: Pick<MentorshipRequest, "status" | "invitationSnapshot" | "createdAt" | "respondedAt">,
  terms: MentorshipProposalTerms | undefined,
  initialAccessSource: HistoricalDataSource,
): MentorshipDataProvenance {
  const snapshot = (request.invitationSnapshot && typeof request.invitationSnapshot === "object" && !Array.isArray(request.invitationSnapshot)
    ? request.invitationSnapshot
    : null) as RawSnapshot;
  const missingFields: string[] = [];

  let projectSummarySource: HistoricalDataSource = "CURRENT_AUTHORIZED_DATA";
  let participantSource: HistoricalDataSource = "CURRENT_AUTHORIZED_DATA";
  let snapshotCompleteness: MentorshipDataProvenance["snapshotCompleteness"] = "LEGACY_FALLBACK";

  if (snapshot) {
    const hasProjectSnapshot = Boolean(
      snapshot.dossier?.project?.title ||
      snapshot.dossier?.project?.abstract ||
      snapshot.project?.title ||
      snapshot.project?.summary,
    );
    const hasSenderSnapshot = Boolean(
      snapshot.dossier?.senderDisplayName ||
      snapshot.dossier?.team?.representative?.fullName ||
      snapshot.sender?.fullName,
    );

    if (hasProjectSnapshot) {
      projectSummarySource = "INVITATION_SNAPSHOT";
    } else {
      missingFields.push("project_summary");
    }

    if (hasSenderSnapshot) {
      participantSource = "INVITATION_SNAPSHOT";
    } else {
      missingFields.push("sender_profile");
    }

    snapshotCompleteness = missingFields.length === 0 ? "COMPLETE" : "PARTIAL";
  } else {
    missingFields.push("project_snapshot", "sender_snapshot");
  }

  const agreementSource: HistoricalDataSource = request.status !== "ACCEPTED"
    ? "UNAVAILABLE"
    : terms
      ? "ACCEPTED_REVISION"
      : "ORIGINAL_REQUEST_RECORD";

  const timestampAnomaly = Boolean(
    request.respondedAt && request.respondedAt.getTime() < request.createdAt.getTime(),
  );

  return {
    projectSummarySource,
    participantSource,
    agreementSource,
    initialAccessSource,
    snapshotCompleteness,
    ...(missingFields.length ? { missingFields } : {}),
    ...(timestampAnomaly ? { timestampAnomaly: true } : {}),
  };
}

export function buildInitialAgreement(
  request: Pick<MentorshipRequest, "status" | "proposalVersion" | "respondedAt" | "mentorRole">,
  terms: MentorshipProposalTerms | undefined,
  initialAccessEvent?: RawAccessEvent,
): MentorshipInitialAgreement | undefined {
  if (request.status !== "ACCEPTED") return undefined;
  const initialAccess = parseInitialAccessFromEvent(initialAccessEvent);
  const agreedSupportAreas = terms?.supportAreas ?? [];
  const needConfirmations = terms?.needConfirmations?.length ? terms.needConfirmations : undefined;
  const hasStructuredScopeConfirmation = Boolean(
    needConfirmations?.length || agreedSupportAreas.length || terms?.availability,
  );

  return {
    acceptedRevision: request.proposalVersion,
    ...(request.respondedAt ? { acceptedAt: request.respondedAt.toISOString() } : {}),
    acceptedRole: request.mentorRole as MentorRole,
    agreedSupportAreas,
    ...(needConfirmations ? { needConfirmations } : {}),
    ...(terms?.sharedNeeds?.length ? { sharedNeeds: terms.sharedNeeds } : {}),
    ...(terms?.sharedSupportAreas?.length ? { sharedSupportAreas: terms.sharedSupportAreas } : {}),
    ...(terms?.availability ? { availability: terms.availability } : {}),
    ...(initialAccess ? { initialAccess } : {}),
    hasStructuredScopeConfirmation,
    source: terms ? "ACCEPTED_REVISION" : "ORIGINAL_REQUEST_RECORD",
  };
}

export function buildCurrentAccessSummary(input: {
  requestStatus: MentorshipRequestStatus;
  relationship: Pick<MentorRelationship, "status" | "endedAt"> | null;
  accessPolicy?: MentorAccessPolicy;
  mentorEligible: boolean;
  isPrincipal: boolean;
  sharedResourceTitles?: string[];
  assignedReviewCount?: number;
}): MentorshipCurrentAccessSummary {
  const { requestStatus, relationship, accessPolicy, mentorEligible, isPrincipal, sharedResourceTitles, assignedReviewCount } = input;
  if (requestStatus !== "ACCEPTED" || !relationship) {
    return { state: "NOT_ESTABLISHED", effective: false, permissions: [], reasonCode: "RELATIONSHIP_NOT_ESTABLISHED" };
  }
  if (relationship.status === "ENDED") {
    return {
      state: "REVOKED",
      effective: false,
      permissions: [],
      revokedAt: accessPolicy?.revokedAt ?? relationship.endedAt?.toISOString() ?? null,
      reasonCode: "RELATIONSHIP_ENDED",
    };
  }
  if (!accessPolicy) {
    return { state: "UNAVAILABLE", effective: false, permissions: [], reasonCode: "ACCESS_POLICY_UNAVAILABLE" };
  }
  if (accessPolicy.revokedAt) {
    return {
      state: "REVOKED",
      effective: false,
      preset: accessPolicy.preset,
      permissions: [],
      revokedAt: accessPolicy.revokedAt,
      expiresAt: accessPolicy.expiresAt,
      reasonCode: "ACCESS_REVOKED",
    };
  }
  if (accessPolicy.expiresAt && new Date(accessPolicy.expiresAt) <= new Date()) {
    return {
      state: "EXPIRED",
      effective: false,
      preset: accessPolicy.preset,
      permissions: [],
      expiresAt: accessPolicy.expiresAt,
      reasonCode: "ACCESS_EXPIRED",
    };
  }
  if (!mentorEligible) {
    return {
      state: "INELIGIBLE",
      effective: false,
      preset: accessPolicy.preset,
      permissions: [],
      expiresAt: accessPolicy.expiresAt,
      reasonCode: "LECTURER_ELIGIBILITY_SUSPENDED",
    };
  }
  if (accessPolicy.effective) {
    return {
      state: "ACTIVE",
      effective: true,
      preset: accessPolicy.preset,
      permissions: accessPolicy.permissions,
      expiresAt: accessPolicy.expiresAt,
      revokedAt: null,
      ...(isPrincipal && sharedResourceTitles !== undefined
        ? {
            sharedResourceCount: sharedResourceTitles.length,
            sharedResourceTitles: sharedResourceTitles.slice(0, 10),
          }
        : {}),
      ...(isPrincipal && assignedReviewCount !== undefined ? { assignedReviewCount } : {}),
    };
  }
  return {
    state: "UNAVAILABLE",
    effective: false,
    preset: accessPolicy.preset,
    permissions: [],
    expiresAt: accessPolicy.expiresAt,
    reasonCode: "ACCESS_INACTIVE",
  };
}

const EVENT_TIE_ORDER: Record<string, number> = {
  INVITATION_CREATED: 10,
  PROPOSAL_CREATED: 10,
  REVISION_SENT: 15,
  CLARIFICATION_RECORDED: 20,
  REQUEST_SUPERSEDED: 25,
  REQUEST_ACCEPTED: 30,
  REQUEST_DECLINED: 30,
  REQUEST_WITHDRAWN: 30,
  REQUEST_EXPIRED: 30,
  REQUEST_CLOSED_CAPACITY: 30,
  RELATIONSHIP_STARTED: 35,
  ROLE_CHANGED: 40,
  ACCESS_POLICY_UPDATED: 45,
  ACCESS_REVOKED: 50,
  RELATIONSHIP_ENDED: 60,
};

export function buildMentorshipTimeline(input: {
  chain: Array<Pick<MentorshipRequest, "id" | "direction" | "status" | "mentorRole" | "requestedBy" | "mentorUserId" | "proposalVersion" | "responseNote" | "closeReason" | "createdAt" | "respondedAt"> & { changeSummary?: string }>;
  relationship: Pick<MentorRelationship, "id" | "status" | "mentorRole" | "startedAt" | "endedAt" | "endedById" | "endReason"> | null;
  roleActivities: RawRoleActivity[];
  accessEvents: RawAccessEvent[];
  clarificationSummary?: { count: number; firstAt: string };
  nameMap: Map<string, string>;
  ownerId: string;
  isPrincipal: boolean;
}): MentorshipHistoryEvent[] {
  const { chain, relationship, roleActivities, accessEvents, clarificationSummary, nameMap, ownerId, isPrincipal } = input;
  const events: MentorshipHistoryEvent[] = [];
  const actorOf = (id?: string | null) => {
    if (!id) return undefined;
    const displayName = nameMap.get(id);
    return displayName ? { id, displayName } : undefined;
  };

  // Chain is ordered oldest-to-newest
  for (const entry of chain) {
    const isOffer = entry.direction === "LECTURER_TO_PROJECT";
    const createdType = entry.proposalVersion > 1
      ? "REVISION_SENT"
      : isOffer
        ? "PROPOSAL_CREATED"
        : "INVITATION_CREATED";
    events.push({
      id: `req-created:${entry.id}`,
      type: createdType,
      occurredAt: entry.createdAt.toISOString(),
      actor: actorOf(entry.requestedBy),
      title: createdType,
      ...(entry.changeSummary ? { description: entry.changeSummary } : {}),
      requestId: entry.id,
      proposalVersion: entry.proposalVersion,
    });

    if (entry.status !== "PENDING" && entry.respondedAt) {
      const anomaly = entry.respondedAt.getTime() < entry.createdAt.getTime();
      const responderId = entry.status === "CANCELLED" || entry.status === "CANCELED_BY_PROJECT"
        ? (entry.status === "CANCELED_BY_PROJECT" ? ownerId : entry.requestedBy)
        : entry.status === "EXPIRED" || entry.status === "CLOSED_CAPACITY_REACHED"
          ? null
          : isOffer
            ? ownerId
            : entry.mentorUserId;
      const terminalType = entry.status === "ACCEPTED"
        ? "REQUEST_ACCEPTED"
        : entry.status === "DECLINED"
          ? "REQUEST_DECLINED"
          : entry.status === "CANCELLED" || entry.status === "CANCELED_BY_PROJECT"
            ? "REQUEST_WITHDRAWN"
            : entry.status === "EXPIRED"
              ? "REQUEST_EXPIRED"
              : entry.status === "SUPERSEDED"
                ? "REQUEST_SUPERSEDED"
                : "REQUEST_CLOSED_CAPACITY";
      events.push({
        id: `req-outcome:${entry.id}`,
        type: terminalType,
        occurredAt: entry.respondedAt.toISOString(),
        actor: actorOf(responderId),
        title: terminalType,
        ...(isPrincipal && entry.responseNote ? { description: entry.responseNote } : {}),
        requestId: entry.id,
        proposalVersion: entry.proposalVersion,
        ...(anomaly ? { timestampNote: "LEGACY_TIMESTAMP_PRECEDES_CREATION" } : {}),
      });
    }
  }

  if (isPrincipal && clarificationSummary && clarificationSummary.count > 0) {
    events.push({
      id: `clarification-summary:${chain[chain.length - 1]?.id ?? "req"}`,
      type: "CLARIFICATION_RECORDED",
      occurredAt: clarificationSummary.firstAt,
      title: "CLARIFICATION_RECORDED",
      description: String(clarificationSummary.count),
      requestId: chain[chain.length - 1]?.id,
    });
  }

  if (relationship) {
    events.push({
      id: `rel-started:${relationship.id}`,
      type: "RELATIONSHIP_STARTED",
      occurredAt: relationship.startedAt.toISOString(),
      title: "RELATIONSHIP_STARTED",
      relationshipId: relationship.id,
    });

    for (const act of roleActivities) {
      const meta = act.metadata as { assignments?: Array<{ relationshipId?: string; from?: string; to?: string }> } | null;
      const match = meta?.assignments?.find(a => a.relationshipId === relationship.id);
      if (!match) continue;
      events.push({
        id: `role-applied:${act.id}:${relationship.id}`,
        type: "ROLE_CHANGED",
        occurredAt: act.createdAt.toISOString(),
        actor: actorOf(act.actorId),
        title: "ROLE_CHANGED",
        description: `${match.from ?? "UNASSIGNED"}->${match.to ?? "UNASSIGNED"}`,
        relationshipId: relationship.id,
      });
    }
  }

  if (isPrincipal) {
    for (const ev of accessEvents) {
      if (ev.type === "ACCESS_UPDATED" || ev.type === "ACCESS_EXTENDED") {
        events.push({
          id: `access-event:${ev.id}`,
          type: "ACCESS_POLICY_UPDATED",
          occurredAt: ev.createdAt.toISOString(),
          actor: actorOf(ev.actorId),
          title: "ACCESS_POLICY_UPDATED",
          ...(relationship ? { relationshipId: relationship.id } : {}),
        });
      } else if (ev.type === "ACCESS_REVOKED") {
        events.push({
          id: `access-event:${ev.id}`,
          type: "ACCESS_REVOKED",
          occurredAt: ev.createdAt.toISOString(),
          actor: actorOf(ev.actorId),
          title: "ACCESS_REVOKED",
          ...(relationship ? { relationshipId: relationship.id } : {}),
        });
      }
    }
  }

  if (relationship && relationship.status === "ENDED" && relationship.endedAt) {
    events.push({
      id: `rel-ended:${relationship.id}`,
      type: "RELATIONSHIP_ENDED",
      occurredAt: relationship.endedAt.toISOString(),
      actor: actorOf(relationship.endedById),
      title: "RELATIONSHIP_ENDED",
      ...(isPrincipal && relationship.endReason ? { description: relationship.endReason } : {}),
      relationshipId: relationship.id,
    });
  }

  // Sort strictly by actual persisted timestamp ascending (oldest-to-newest).
  // Never alter or hide an out-of-order legacy timestamp.
  events.sort((a, b) => {
    const diff = new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime();
    if (diff !== 0) return diff;
    const rankDiff = (EVENT_TIE_ORDER[a.type] ?? 50) - (EVENT_TIE_ORDER[b.type] ?? 50);
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });

  return events;
}
