import type {
  AcademicRole, AdmissionBasis, ParticipantScope, UserCapability, VerificationStatus,
} from "@trend/shared-types";

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export interface ScopeAffiliation {
  hostInstitution: boolean;
  isCurrent: boolean;
  verificationStatus: VerificationStatus;
}

export function deriveParticipantScope(
  admissionBasis: AdmissionBasis,
  affiliations: readonly ScopeAffiliation[],
): ParticipantScope {
  const currentHost = affiliations.filter((item) => item.hostInstitution && item.isCurrent);
  if (currentHost.some((item) => item.verificationStatus === "VERIFIED")) return "INTERNAL";
  if (currentHost.some((item) => ["NOT_SUBMITTED", "PENDING", "UNVERIFIED"].includes(item.verificationStatus))) {
    return "PENDING";
  }
  return admissionBasis === "INVITATION" || admissionBasis === "ADMIN" || admissionBasis === "LEGACY"
    ? "EXTERNAL"
    : "PENDING";
}

export interface CapabilityIdentity {
  systemRole: "USER" | "ADMIN";
  accountActive: boolean;
  emailVerified?: boolean;
  academicRole?: AcademicRole;
  academicRoleVerificationStatus?: VerificationStatus | "SELF_DECLARED";
  participantScope: ParticipantScope;
  currentHostPositionVerified?: boolean;
  positionVerified?: boolean;
  academicRestricted?: boolean;
}

/**
 * Authoritative lecturer eligibility predicate.
 * Requires active account, verified account email, declared LECTURER role,
 * verified role status, and verified current academic position.
 * Never grants lecturer eligibility solely from ADMIN system role or self-declared role.
 */
export function isEligibleVerifiedLecturer(
  identity: Pick<
    CapabilityIdentity,
    "accountActive" | "emailVerified" | "academicRole" | "academicRoleVerificationStatus" | "positionVerified" | "academicRestricted"
  >,
): boolean {
  return Boolean(
    identity.accountActive
    && !identity.academicRestricted
    && identity.emailVerified === true
    && identity.academicRole === "LECTURER"
    && identity.academicRoleVerificationStatus === "VERIFIED"
    && identity.positionVerified === true,
  );
}

export function policyCapabilities(identity: CapabilityIdentity): UserCapability[] {
  if (!identity.accountActive) return [];
  if (identity.systemRole !== "ADMIN" && !identity.emailVerified) return [];
  const capabilities: UserCapability[] = identity.systemRole === "ADMIN" ? ["MANAGE_SYSTEM"] : ["BASIC_RESEARCH"];
  if (identity.systemRole !== "ADMIN") capabilities.push("CREATE_RESEARCH_PROJECT");
  // These express eligibility; object access still requires an assignment or mentor relationship.
  if (isEligibleVerifiedLecturer(identity)) {
    capabilities.push("REVIEW_ARTIFACT", "STRUCTURED_REVIEW", "MENTOR_PROJECT", "GAP_VALIDATION");
    if (identity.participantScope === "INTERNAL" && identity.currentHostPositionVerified === true) {
      capabilities.push("APPROVE_ACADEMIC_CONTRIBUTION");
    }
  }
  return capabilities;
}

export function invitationCanAdmitAcademicRole(role: AcademicRole): boolean {
  return ["STUDENT", "RESEARCHER", "LECTURER"].includes(role);
}

