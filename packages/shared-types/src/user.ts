import type { ISODateString } from "./common.js";

export type AcademicProfileType = "student" | "researcher" | "lecturer";

export type SystemRole = "USER" | "ADMIN";
export type AccountStatus = "ACTIVE" | "SUSPENDED" | "DISABLED";
export type AcademicRole = "STUDENT" | "RESEARCHER" | "LECTURER";
export const MAX_ONBOARDING_RESEARCH_AREAS = 3;
export const MAX_ONBOARDING_RESEARCH_INTERESTS = 5;
export const MAX_ONBOARDING_RESEARCH_SKILLS = 5;
export type ParticipantScope = "INTERNAL" | "EXTERNAL" | "PENDING";
export type AdmissionBasis = "LEGACY" | "HOST_INSTITUTION" | "INVITATION" | "ADMIN" | "PERSONAL_EMAIL";
export type PrimaryPosition = "STUDENT" | "LECTURER" | "RESEARCH_STAFF" | "INDUSTRY_PRACTITIONER" | "OTHER";
export type VerificationStatus = "NOT_SUBMITTED" | "PENDING" | "NEEDS_MORE_INFORMATION" | "VERIFIED" | "REJECTED" | "EXPIRED" | "INVALIDATED" | "UNVERIFIED";
export type UserCapability =
  | "BASIC_RESEARCH" | "RESEARCH_SUPPORT" | "STRUCTURED_REVIEW" | "GAP_VALIDATION"
  | "CREATE_RESEARCH_PROJECT" | "APPROVE_ACADEMIC_CONTRIBUTION"
  | "MENTOR_PROJECT" | "REVIEW_ARTIFACT" | "MANAGE_SYSTEM";
export type LegacySystemRole = "user" | "reviewer" | "moderator" | "admin";

/** Academic roles remain readable during the legacy-data migration window. */
export type UserRole = SystemRole | LegacySystemRole | AcademicProfileType;

export function isAdminSystemRole(role: unknown): role is "ADMIN" {
  return role === "ADMIN";
}

/**
 * Canonical client-safe eligibility check for Lecturer Workspace access.
 * Always prefers the server-computed `lecturerWorkspaceEligible` boolean when present,
 * and never grants access solely from `academicRole === "LECTURER"` or `systemRole === "ADMIN"`.
 */
export function isLecturerWorkspaceEligible(
  user?: Pick<
    User,
    | "accountStatus"
    | "isActive"
    | "emailVerifiedAt"
    | "academicRole"
    | "academicRoleVerificationStatus"
    | "positionVerificationStatus"
    | "capabilities"
    | "lecturerWorkspaceEligible"
  > | null,
): boolean {
  if (!user) return false;
  if (user.accountStatus && user.accountStatus !== "ACTIVE") return false;
  if (user.isActive === false) return false;
  if (!user.emailVerifiedAt) return false;
  if (typeof user.lecturerWorkspaceEligible === "boolean") {
    return user.lecturerWorkspaceEligible;
  }
  if (user.academicRole !== "LECTURER") return false;
  if (user.academicRoleVerificationStatus !== "VERIFIED") return false;
  if (user.positionVerificationStatus !== "VERIFIED") return false;
  if (Array.isArray(user.capabilities)) {
    return user.capabilities.includes("MENTOR_PROJECT") || user.capabilities.includes("STRUCTURED_REVIEW");
  }
  return false;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  systemRole: SystemRole;
  accountStatus: AccountStatus;
  academicProfileType?: AcademicProfileType;
  academicRole?: AcademicRole;
  academicRoleVerificationStatus?: VerificationStatus | "SELF_DECLARED";
  positionVerificationStatus?: VerificationStatus;
  /** Server-derived authoritative Lecturer Workspace access eligibility. */
  lecturerWorkspaceEligible?: boolean;
  primaryPosition?: PrimaryPosition;
  participantScope?: ParticipantScope;
  admissionBasis?: AdmissionBasis;
  verifiedEmails?: Array<{ email: string; isPrimary: boolean; purpose: "ACCOUNT" | "INSTITUTIONAL" | "CONTACT"; verifiedAt: ISODateString }>;
  emailVerifiedAt?: ISODateString;
  requiresEmailReverification?: boolean;
  hasApprovedInstitutionalEmail?: boolean;
  authProviders?: {
    password: boolean;
    google: boolean;
  };
  capabilities?: UserCapability[];
  /** Server-computed: admins, or lecturers/researchers whose academic role is verified. */
  canProposeCommunity?: boolean;
  onboarding?: { completed: boolean };
  avatarUrl?: string;
  institution?: string;
  researchInterests?: string[];
  isActive?: boolean;
  points?: number;
  credits?: number;
  penaltyPoints?: number;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: ISODateString;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  fullName: string;
  invitationToken?: string;
}

export interface UpdateAcademicProfileRequest {
  academicRole: AcademicRole;
  primaryPosition?: PrimaryPosition;
  positionTitle?: string;
  institutionName?: string;
  institutionId?: string;
  noAffiliation?: boolean;
  department?: string;
  specifiedPosition?: string;
  country?: string;
  campusId?: string | null;
  programId?: string | null;
  programName?: string;
  researchAreas?: string[];
  expertiseAreas?: string[];
  researchSpecializations?: string[];
  researchClassification?: import("./research-classification.js").ResearchClassificationInput;
  biography?: string;
  mentorshipPreferences?: { preferredTopicIds?: string[]; interested: boolean; preferredTopics: string[]; supportTypes?: import("./academic-profile.js").ResearchSupportType[] };
  researchInterests?: string[];
  researchKeywords?: string[];
  skills?: string[];
}

export interface AcademicOnboardingOptions {
  institutions: Array<{ id: string; name: string; hostInstitution: boolean }>;
  researchAreas: string[];
  researchSpecializations?: string[];
  researchTopics?: string[];
  hostInstitution?: {
    id: string;
    name: string;
  };
  /** Institution proven by one of the viewer's verified emails; used only to prefill the picker. */
  recognizedInstitution?: { id: string; name: string; domain: string };
  campuses: Array<{
    id: string;
    name: string;
    code?: string | null;
    city?: string | null;
    country?: string | null;
  }>;
  programs: Array<{
    id: string;
    name: string;
    code?: string | null;
    campusId?: string | null;
  }>;
  verificationMethods: {
    feid: boolean;
    institutionalEmail: boolean;
    manualReview: boolean;
  };
}

export type EmailVerificationDeliveryStatus = "SENT" | "DISABLED" | "FAILED";

export interface EmailVerificationState {
  email: string;
  emailVerified: boolean;
  emailVerifiedAt?: ISODateString;
  deliveryState: "PENDING" | "SENT" | "DISABLED" | "FAILED" | "NONE";
  cooldownSecondsRemaining: number;
  nextResendAvailableAt?: ISODateString;
  remainingHourly: number;
  remainingDaily: number;
  tokenTtlHours: number;
  canCorrectEmail: boolean;
}

export interface ResendEmailVerificationResponse {
  accepted: boolean;
  delivery?: EmailVerificationDeliveryStatus;
  retryAfterSeconds?: number;
  remainingHourly?: number;
  remainingDaily?: number;
  nextResendAvailableAt?: ISODateString;
}

export interface VerifyEmailResponse {
  verified: boolean;
  purpose: "PRIMARY_EMAIL_VERIFICATION" | "SECONDARY_EMAIL_VERIFICATION" | "ADMIN_EMAIL_CHANGE";
  alreadyVerified?: boolean;
  sessionMismatch?: boolean;
  updatedEmail?: string;
}

export type AccountInvitationStatus =
  | "PENDING"
  | "AWAITING_ADMIN_CONFIRMATION"
  | "COMPLETED"
  | "EXPIRED"
  | "REVOKED";

export type AccountInvitationDeliveryStatus = "NOT_SENT" | "SENT" | "FAILED" | "DISABLED";

export interface InspectAccountInvitationResponse {
  valid: true;
  fullName: string;
  maskedEmail: string;
  intendedRole: SystemRole;
  expiresAt: ISODateString;
  status: "PENDING";
}

export interface ActivateAccountRequest {
  token: string;
  password: string;
}

export interface ActivateAccountResponse {
  activated: true;
  email: string;
  awaitingAdminConfirmation: boolean;
}

export interface UpdateUnverifiedEmailRequest {
  newEmail: string;
  currentPassword: string;
}

export interface UpdateUnverifiedEmailResponse {
  user: User;
  verificationEmailDelivery: EmailVerificationDeliveryStatus;
  verificationState: EmailVerificationState;
}

export interface AuthResponse {
  /** Registration succeeds independently of verification-email delivery. */
  verificationEmailDelivery?: EmailVerificationDeliveryStatus;
  user: User;
  tokens: AuthTokens;
}
