export type MentorRelationshipStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED" | "ACTIVE" | "ENDED";

/** Confirmation belongs to the invited lecturer and only covers areas already shared. */
export function canConfirmSharedMentorScope(input: {
  actorId: string;
  mentorUserId: string;
  action: string;
  sharedSupportAreas: string[];
  sharedNeedScopeIds?: string[];
  confirmations: Array<{ needId: string }>;
}) {
  const allowed = new Set([...input.sharedSupportAreas.map(area => `support-${area.toLowerCase()}`), ...(input.sharedNeedScopeIds ?? [])]);
  const ids = input.confirmations.map(item => item.needId);
  return input.actorId === input.mentorUserId && input.action === "ACCEPTED" &&
    new Set(ids).size === ids.length && ids.every(id => allowed.has(id));
}

export function canViewMentorRelationship(input: {
  actorId: string;
  mentorUserId: string;
  requestedBy: string;
  actorHasProjectAccess: boolean;
}) {
  return input.actorHasProjectAccess
    || input.actorId === input.mentorUserId
    || input.actorId === input.requestedBy;
}

export function canAcceptMentorRelationship(input: {
  actorId: string;
  mentorUserId: string;
  status: MentorRelationshipStatus;
  hasMentorCapability: boolean;
}) {
  return input.actorId === input.mentorUserId
    && input.status === "PENDING"
    && input.hasMentorCapability;
}

export function canEndMentorRelationship(input: {
  actorId: string;
  mentorUserId: string;
  requestedBy: string;
  projectOwnerId: string;
  status: MentorRelationshipStatus;
}) {
  return input.status === "ACTIVE"
    && (
      input.actorId === input.mentorUserId
      || input.actorId === input.projectOwnerId
    );
}
