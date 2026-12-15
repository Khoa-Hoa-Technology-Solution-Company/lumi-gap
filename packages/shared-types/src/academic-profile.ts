import type { ISODateString } from "./common.js";
import type { AcademicProfileType, AcademicRole, PrimaryPosition, VerificationStatus } from "./user.js";

export type AcademicVerificationStatus = "SELF_DECLARED" | "PENDING" | "VERIFIED" | "REJECTED";
export type AcademicProfileVisibility = "PUBLIC" | "MEMBERS_ONLY" | "PRIVATE";
export type ProfileFieldVisibility = "PUBLIC" | "REGISTERED_USERS" | "PRIVATE";
export type AcademicPositionCategory = "STUDENT" | "LECTURER" | "RESEARCH_STAFF" | "UNCLASSIFIED";
export type AcademicPositionSource = "PREDEFINED" | "CUSTOM";
export const ACADEMIC_BIOGRAPHY_MAX_WORDS = 500;
export const ACADEMIC_BIOGRAPHY_MAX_CHARACTERS = 10000;

export function countAcademicBiographyWords(value: string): number {
  const trimmed = value.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

export const ACADEMIC_POSITION_OPTIONS = [
  { title: "Student", category: "STUDENT" },
  { title: "Undergraduate Student", category: "STUDENT" },
  { title: "Master's Student", category: "STUDENT" },
  { title: "PhD Student", category: "STUDENT" },
  { title: "PhD Candidate", category: "STUDENT" },
  { title: "Lecturer", category: "LECTURER" },
  { title: "Senior Lecturer", category: "LECTURER" },
  { title: "Assistant Professor", category: "LECTURER" },
  { title: "Associate Professor", category: "LECTURER" },
  { title: "Faculty Member", category: "LECTURER" },
  { title: "Professor", category: "LECTURER" },
  { title: "Research Assistant", category: "RESEARCH_STAFF" },
  { title: "Research Fellow", category: "RESEARCH_STAFF" },
  { title: "Research Engineer", category: "RESEARCH_STAFF" },
  { title: "Research Associate", category: "RESEARCH_STAFF" },
  { title: "Research Scientist", category: "RESEARCH_STAFF" },
  { title: "Research Staff", category: "RESEARCH_STAFF" },
  { title: "Postdoctoral Researcher", category: "RESEARCH_STAFF" },
  { title: "Independent Researcher", category: "UNCLASSIFIED" },
] as const satisfies ReadonlyArray<{ title: string; category: AcademicPositionCategory }>;

export function classifyAcademicPosition(title: string): { category: AcademicPositionCategory; source: AcademicPositionSource } {
  const known = ACADEMIC_POSITION_OPTIONS.find((option) => option.title.toLocaleLowerCase() === title.trim().toLocaleLowerCase());
  return known ? { category: known.category, source: "PREDEFINED" } : { category: "UNCLASSIFIED", source: "CUSTOM" };
}
export type AcademicTitle =
  | "Lecturer"
  | "Senior Lecturer"
  | "Assistant Professor"
  | "Associate Professor"
  | "Professor"
  | "Research Fellow"
  | "Other";

export type ExternalIdentityProvider =
  | "ORCID" | "GITHUB" | "OPENALEX" | "GOOGLE_SCHOLAR" | "SEMANTIC_SCHOLAR" | "OTHER";
export type ExternalIdentityVerificationStatus = "UNVERIFIED" | "LINKED" | "VERIFIED";
export type ExternalIdentitySource = "SELF_ASSERTED" | "OAUTH" | "SYSTEM" | "ADMIN";

export type ResearchSupportType =
  | "RESEARCH_DIRECTION" | "LITERATURE_REVIEW" | "RESEARCH_GAP_VALIDATION"
  | "RESEARCH_METHODOLOGY" | "EXPERIMENT_DESIGN" | "DATA_ANALYSIS"
  | "ACADEMIC_WRITING" | "SOFTWARE_TECHNICAL_GUIDANCE";

export type AcademicReviewType =
  | "RESEARCH_PROPOSAL" | "LITERATURE_REVIEW" | "THESIS_DRAFT" | "RESEARCH_GAP" | "METHODOLOGY"
  | "EXPERIMENTAL_RESULTS" | "RESEARCH_PAPER" | "SOFTWARE_RESEARCH_PROJECT";

export interface AcademicAffiliation {
  institutionId?: string;
  /** Stable canonical institution slug (institutions.slug); presentation-only branding key. */
  institutionSlug?: string;
  hostInstitution?: boolean;
  programId?: string;
  programName?: string;
  id?: string;
  institutionName?: string;
  rorId?: string;
  department?: string;
  position?: string;
  positionTitle?: string;
  positionCategory?: AcademicPositionCategory;
  positionSource?: AcademicPositionSource;
  affiliationVerificationStatus?: VerificationStatus;
  positionVerificationStatus?: VerificationStatus;
  startYear?: number;
  startDate?: ISODateString;
  endDate?: ISODateString;
  isCurrent?: boolean;
  isPrimary?: boolean;
  institutionalEmail?: string;
  institutionalEmailVerifiedAt?: ISODateString;
}

export interface AcademicProfilePrivacy {
  orcid: ProfileFieldVisibility;
  researchInterests: ProfileFieldVisibility;
  expertise: ProfileFieldVisibility;
}

/** Public-safe proof of institutional email ownership, not enrollment or employment. */
export interface InstitutionalEmailVerification {
  institutionId: string;
  institutionName: string;
}

export interface AcademicProfileDiscoverability {
  showInResearcherSearch: boolean;
  allowCollaborationRequests: boolean;
}

export type AcademicVerificationRequestType = "POSITION" | "AFFILIATION";
export type AcademicVerificationEvidenceType = "INSTITUTIONAL_EMAIL" | "INSTITUTIONAL_PROFILE" | "ORCID" | "EXTERNAL_ACADEMIC_PROFILE" | "DOCUMENT" | "OTHER";
export type LecturerVerificationMethod = "INSTITUTIONAL_EMAIL_AND_PROFILE" | "MANUAL_INSTITUTIONAL_EVIDENCE" | "TRUSTED_INSTITUTION_SOURCE";
export type LecturerEvidenceType = "OFFICIAL_FACULTY_PROFILE" | "OFFICIAL_STAFF_DIRECTORY" | "DEPARTMENT_DIRECTORY" | "INSTITUTION_ISSUED_PROFILE" | "EMPLOYMENT_DOCUMENT" | "APPOINTMENT_DOCUMENT" | "STAFF_ID" | "OTHER_INSTITUTION_SOURCE";
export interface LecturerEvidenceEntry {
  type: LecturerEvidenceType;
  sourceKind: "URL" | "DOCUMENT";
  reference?: string;
  customEvidenceName?: string;
  additionalExplanation?: string;
  documentIndex?: number;
  uploadId?: string;
  retainedSourceId?: string;
}
export interface LecturerVerificationSubmission {
  requestId: string; status: VerificationStatus; submittedAt: ISODateString; submissionKey: string; accepted: true;
}
export interface LecturerVerificationSubmitInput {
  type: "POSITION"; evidenceType: "DOCUMENT"; path: "STANDARD" | "MANUAL"; institutionId: string; submissionKey: string; sources: LecturerEvidenceEntry[];
  supplementsRequestId?: string;
  expectedReviewedAt?: ISODateString;
}
export type LecturerCheckOutcome = "UNCHECKED" | "CONFIRMED" | "MISMATCH";
export type LecturerEvidenceReviewStatus = "UNCHECKED" | "OFFICIAL" | "REFERENCE" | "INCONCLUSIVE" | "INVALID";
export interface LecturerPublicReviewOutcome {
  identityStatus: LecturerCheckOutcome;
  positionStatus: LecturerCheckOutcome;
  officialSourceIds?: string[];
}
export interface AdminVerificationReviewClaim {
  reviewerId: string;
  reviewerName: string;
  claimedAt: ISODateString;
  expiresAt: ISODateString;
  isSelf: boolean;
}
export interface AdminVerificationReviewClaimResult {
  acquired: boolean;
  requestStatus: VerificationStatus;
  revision: number;
  claim: AdminVerificationReviewClaim | null;
}
export type LecturerTrackingAction = "START" | "SUPPLEMENT" | "NEW_REQUEST" | "MENTORING_SETTINGS" | "WORKSPACE";
export interface LecturerTrackingRequest {
  id: string; previousRequestId?: string; revision: number; status: VerificationStatus;
  institutionId?: string; institutionName: string; position: string; verificationMethod?: string;
  submittedAt: ISODateString; reviewedAt?: ISODateString; invalidatedAt?: ISODateString; supersededAt?: ISODateString;
  applicantMessage?: string;
  reviewOutcome?: { identityStatus: LecturerCheckOutcome; positionStatus: LecturerCheckOutcome };
  evidence: Array<{ id: string; type: string; sourceKind: string; displayName: string; reference?: string; mimeType?: string; isAvailable: boolean; submittedAt: ISODateString; previousSourceId?: string; replaced: boolean; additionalExplanation?: string; reviewStatus?: LecturerEvidenceReviewStatus }>;
}
export interface LecturerVerificationTracking {
  status: VerificationStatus; academicRole: AcademicRole; accountEmailVerified: boolean;
  institutionId?: string; institutionName: string; position: string; allowedActions: LecturerTrackingAction[];
  currentRequestId?: string; selectedRequest: LecturerTrackingRequest | null;
  history: LecturerTrackingRequest[]; page: number; totalPages: number;
  timeline: Array<{ id: string; requestId: string; eventType: "SUBMITTED" | "SUPPLEMENTED" | "MORE_INFO" | "APPROVED" | "REJECTED" | "INVALIDATED" | "EXPIRED"; createdAt: ISODateString; message?: string }>;
}
export interface AcademicVerificationStatusResponse {
  academicType: AcademicProfileType; statuses: AcademicProfile["verificationStatuses"]; requests: AcademicVerificationRequest[]; submission: LecturerVerificationSubmission | null;
  lecturer?: LecturerVerificationTracking;
}
export interface AcademicVerificationSource {
  id: string; slot: number; type: LecturerEvidenceType | "INSTITUTIONAL_EMAIL";
  sourceKind?: "URL" | "DOCUMENT" | "EMAIL";
  customEvidenceName?: string; additionalExplanation?: string; mimeType?: string;
  urlTrustStatus?: "REGISTRY_APPROVED" | "PENDING_ADMIN_VALIDATION" | "ADMIN_VALIDATED";
  reference?: string; fileName?: string; sizeBytes?: number; documentAvailable: boolean;
  status: "UNCHECKED" | "VALID" | "INVALID" | "INCONCLUSIVE";
  checkedAt?: ISODateString; reviewerNote?: string;
}
export interface LecturerReviewChecklist {
  identityMatches: boolean; institutionMatches: boolean; currentPositionConfirmed: boolean;
  institutionControlled: boolean; noConflicts: boolean;
  identityBound?: boolean; independentEvidence?: boolean;
}
export interface AcademicVerificationDecision {
  assessment?: LecturerApprovalAssessment;
  reviewOutcome?: LecturerPublicReviewOutcome;
  expectedRevision?: number;
  identityBindingMethod?: "INSTITUTION_CONTACT" | "TRUSTED_INSTITUTION_RECORD";
  identityBindingReference?: string;
  decision: "approve" | "reject" | "more_info"; reason?: string; note?: string; applicantMessage?: string; method?: string;
  checklist?: LecturerReviewChecklist;
  evidenceChecks?: Array<{ id: string; status: AcademicVerificationSource["status"]; note?: string; institutionDomainConfirmed?: boolean }>;
}

/** Admin judgments about the exact submitted claim, not a general KYC checklist. */
export interface LecturerApprovalAssessment {
  institutionSourceIds: string[];
  applicantLink: "VERIFIED_INSTITUTIONAL_MAILBOX" | "EXISTING_TRUSTED_EVIDENCE" | "TRUSTED_INSTITUTION_RECORD" | "INSTITUTION_CONTACT";
  linkageSourceId?: string;
  linkageReference?: string;
  applicantLinked: boolean;
  currentLecturerClaimSupported: boolean;
  noMaterialContradiction: boolean;
  rationale: string;
}
export interface LecturerApprovalPolicyResult {
  eligible: boolean;
  blockers: Array<{ code: string; sourceId?: string }>;
  technicalChecks: Array<{ code: string; passed: boolean }>;
  existingLinkageEvidence?: Array<{ id: string; type: string }>;
}
export interface AcademicVerificationRequest {
  previousRequestId?: string; revision?: number; invalidatedAt?: ISODateString; supersededAt?: ISODateString;
  requiresIndependentIdentityBinding?: boolean;
  id: string;
  type: AcademicVerificationRequestType;
  targetValue?: string;
  evidenceType: AcademicVerificationEvidenceType;
  reference?: string;
  status: VerificationStatus;
  submittedAt: ISODateString;
  reviewedAt?: ISODateString;
  rejectionReason?: string;
  metadata?: Record<string, unknown>;
  evidenceFileName?: string;
  evidenceMimeType?: string;
  evidenceSizeBytes?: number;
  verificationMethod?: LecturerVerificationMethod;
  sources?: AcademicVerificationSource[];
  reviewChecklist?: LecturerReviewChecklist;
}

export interface AdminAcademicVerificationItem {
  accountActive?: boolean;
  accountEmail?: string;
  accountEmailVerified?: boolean;
  activeReview?: AdminVerificationReviewClaim | null;
  profile: AcademicProfile;
  request: AcademicVerificationRequest;
  history: AcademicVerificationRequest[];
}

export interface AcademicProfileHistoryEntry {
  id: string;
  action: string;
  summary: string;
  createdAt: ISODateString;
}

export type PublicAcademicAffiliation = Omit<
  AcademicAffiliation,
  "institutionalEmail" | "institutionalEmailVerifiedAt"
>;

export interface AcademicExternalIdentity {
  provider: ExternalIdentityProvider;
  externalId?: string;
  profileUrl?: string;
  status: ExternalIdentityVerificationStatus;
  source: ExternalIdentitySource;
  linkedAt?: ISODateString;
  verifiedAt?: ISODateString;
}

export type AcademicIdentityProvider = "ORCID" | "OPENALEX" | "GOOGLE_SCHOLAR" | "SEMANTIC_SCHOLAR" | "OTHER";
export type AcademicIdentityStatus = "SELF_DECLARED" | "CONNECTED" | "LINKED" | "INVALID";
export type AcademicIdentityConnectionMethod = "MANUAL" | "OAUTH" | "SYSTEM" | "ADMIN";
export type AcademicIdentityVisibility = "PUBLIC" | "REGISTERED_USERS" | "PRIVATE";
export type AcademicIdentityVerificationStatus = "UNVERIFIED" | "PROVIDER_CONNECTED";

export interface AcademicIdentityLink {
  id: string;
  provider: AcademicIdentityProvider;
  label?: string;
  identifier?: string;
  profileUrl?: string;
  connectionMethod: AcademicIdentityConnectionMethod;
  status: AcademicIdentityStatus;
  verificationStatus: AcademicIdentityVerificationStatus;
  visibility: AcademicIdentityVisibility;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export type OrcidEnvironment = "sandbox" | "production";

export interface OrcidConnectionStatus {
  configured: boolean;
  environment: OrcidEnvironment;
  connected: boolean;
  link: AcademicIdentityLink | null;
}

export interface OrcidConnectStartResponse {
  url: string;
  state: string;
}

export interface OrcidConnectCompleteResponse {
  link: AcademicIdentityLink;
  returnTo: string;
}

export interface AcademicAvailability<T extends string> {
  enabled: boolean;
  types: T[];
  preferredTopics: string[];
  preferredTopicIds?: string[];
  preferredRoles?: ("PRIMARY" | "SECONDARY")[];
  expectedFrequency?: string;
  expectedDuration?: string;
  communicationMode?: string;
  requestedEnabled?: boolean;
  note?: string;
  updatedAt?: ISODateString;
  acceptedFields?: string[];
  maximumActiveReviews?: number;
  maxActiveProjects?: number | null;
  externalGroupCount?: number | null;
  preferredReviewWorkload?: string;
  temporarilyUnavailableUntil?: ISODateString;
  autoRecommendationEnabled?: boolean;
}

export type FeaturedWorkSource = "LUMIGAP" | "ORCID" | "MANUAL";
export type AcademicFeaturedWorkKind = "PAPER" | "PROJECT" | "RESEARCH_PROPOSAL" | "RESEARCH_ARTIFACT" | "CANDIDATE_GAP" | "DATASET" | "CONTRIBUTION" | "OTHER";
export interface AcademicFeaturedWorkInput {
  kind?: AcademicFeaturedWorkKind;
  paperId?: string;
  projectId?: string;
  submissionId?: string;
  reportId?: string;
  gapId?: string;
  doi?: string;
  title?: string;
  year?: number;
  source: FeaturedWorkSource;
}
export interface AcademicFeaturedWork extends AcademicFeaturedWorkInput {
  /** True when metadata is resolved from an accessible LumiGap record; not a verification badge. */
  canonical: boolean;
  href?: string;
  visibility?: "PUBLIC" | "RESTRICTED";
}

export type ProfileProjectRole = "OWNER" | "MEMBER" | "COLLABORATOR" | "FORMER_MEMBER" | "MENTOR" | "FORMER_MENTOR";

export interface ProfilePortfolioProject {
  projectId: string;
  title: string;
  role: ProfileProjectRole;
  description?: string;
  researchField?: string;
  status: string;
  visibility: "PUBLIC" | "PUBLIC_SUMMARY" | "PRIVATE";
  joinedAt?: ISODateString;
  leftAt?: ISODateString;
  createdAt?: ISODateString;
  completedAt?: ISODateString;
  topics?: string[];
  teamCounts?: import("./project.js").PublicProjectTeamCounts;
  workspaceResults?: { publications: number; outputs: number };
  members?: { name: string; href?: string; role?: ProfileProjectRole }[];
  mentors?: { name: string; href?: string }[];
  projectResultsPreview?: { publications: string[]; outputs: string[] };
  publicProjectHref?: string;
  canManageProjectVisibility?: boolean;
  mentorshipStatus?: import("./research-trust.js").MentorshipHistoryStatus;
  creditRoles?: string[];
  projectOutputCount?: number;
  projectPublicationCount?: number;
  personalOutputCount?: number;
  personalContributionCount?: number;
  canShareParticipation?: boolean;
  sharingParticipation?: boolean;
  href?: string;
}

export interface ProfilePortfolioContribution {
  id: string;
  projectId: string;
  projectTitle: string;
  title: string;
  description: string;
  roles: string[];
  category: string;
  workDate: ISODateString;
  confirmedAt?: ISODateString;
  visibility: "PUBLIC" | "PRIVATE";
}

export interface MentorPublicProjectItem {
  projectId: string;
  title: string;
  researchField?: string;
  mentorRole: string;
  stage: string;
  mentorshipStatus: import("./research-trust.js").MentorshipHistoryStatus;
  publicationStatus?: string | null;
  updatedAt: ISODateString;
}

export interface MentorPublicActivitySummary {
  acceptingNew: boolean;
  capacityReached?: boolean;
  activeProjectCount: number;
  maxActiveProjects: number | null;
  remainingSlots: number | null;
  externalGroupCount: number | null;
  completedMentorshipCount: number;
  endedMentorshipCount: number;
  privateActiveCount: number;
  updatedAt?: ISODateString;
  currentProjects: MentorPublicProjectItem[];
}

export interface ProfilePortfolio {
  counts?: { publications: number; projects: number; outputs: number; contributions: number };
  page?: number;
  pageSize?: number;
  publications?: import("./project.js").ResearchPortfolioPublication[];
  publicationReferences?: import("./project.js").ResearchPortfolioPublication[];
  publicationReferenceCount?: number;
  outputs?: (import("./project.js").PublicResearchOutput & { projectId: string; projectTitle: string; projectHref?: string })[];
  projects: ProfilePortfolioProject[];
  contributions: ProfilePortfolioContribution[];
  mentoringActivity?: MentorPublicActivitySummary;
}

export interface NormalizedResearchExpertise {
  researchAreas: string[];
  skills: string[];
  researchMethods: string[];
}

const KNOWN_RESEARCH_METHOD_TERMS = new Set([
  "research methods",
  "research methodology",
  "systematic review",
  "systematic literature review",
  "literature screening",
  "evidence extraction",
  "experimental design",
  "experimental research",
  "survey design",
  "survey research",
  "qualitative analysis",
  "qualitative coding",
  "qualitative research",
  "quantitative analysis",
  "quantitative research",
  "mixed methods",
  "case study",
  "statistical analysis",
  "interview analysis",
  "archival research",
  "laboratory techniques",
  "meta-analysis",
  "meta analysis",
  "ablation study",
  "user study",
  "thiết kế thí nghiệm",
  "phương pháp nghiên cứu",
  "phân tích định tính",
  "phân tích định lượng",
  "phân tích thống kê",
  "tổng quan hệ thống",
  "nghiên cứu khảo sát",
  "nghiên cứu thực nghiệm",
  "nghiên cứu tình huống",
]);

export function dedupeAcademicTerms(values: ReadonlyArray<string | null | undefined>, max = 40): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const clean = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= max) break;
  }
  return result;
}

export function isKnownResearchMethodTerm(term: string): boolean {
  const key = term.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  return KNOWN_RESEARCH_METHOD_TERMS.has(key);
}

/**
 * Canonical 3-group presentation & deduplication across legacy fields
 * (expertiseAreas, researchSpecializations, researchInterests, skills, researchMethods, researchClassification).
 * Preserves every unique user term without cross-language guessing or silent deletion.
 */
export function normalizeAcademicExpertise(input: {
  expertiseAreas?: ReadonlyArray<string>;
  researchSpecializations?: ReadonlyArray<string>;
  researchInterests?: ReadonlyArray<string>;
  skills?: ReadonlyArray<string>;
  researchMethods?: ReadonlyArray<string>;
  researchKeywords?: ReadonlyArray<string>;
  classificationNodeNames?: ReadonlyArray<string>;
  classificationSkillLabels?: ReadonlyArray<string>;
}): NormalizedResearchExpertise {
  const explicitMethods = dedupeAcademicTerms(input.researchMethods ?? [], 30);
  const rawSkills = dedupeAcademicTerms([...(input.skills ?? []), ...(input.classificationSkillLabels ?? [])], 40);
  const rawAreas = dedupeAcademicTerms([
    ...(input.expertiseAreas ?? []),
    ...(input.researchSpecializations ?? []),
    ...(input.classificationNodeNames ?? []),
    ...(input.researchInterests ?? []),
  ], 40);

  // 1. Methods: explicit researchMethods + known method terms extracted from legacy skills/areas
  const methodsFromLegacy = [...rawSkills, ...rawAreas].filter(isKnownResearchMethodTerm);
  const researchMethods = dedupeAcademicTerms([...explicitMethods, ...methodsFromLegacy], 30);
  const methodKeys = new Set(researchMethods.map(item => item.toLocaleLowerCase()));

  // 2. Skills: technical/domain skills excluding terms already placed in Methods
  const skills = rawSkills.filter(item => !methodKeys.has(item.toLocaleLowerCase()));
  const skillKeys = new Set(skills.map(item => item.toLocaleLowerCase()));

  // 3. Research Areas: research topics/fields excluding duplicates already in Skills or Methods
  const researchAreas = rawAreas.filter(item => {
    const key = item.toLocaleLowerCase();
    return !methodKeys.has(key) && !skillKeys.has(key);
  });

  // Preserve any unique legacy keyword that didn't appear in areas/skills/methods
  const allKeys = new Set([
    ...researchAreas.map(item => item.toLocaleLowerCase()),
    ...skills.map(item => item.toLocaleLowerCase()),
    ...researchMethods.map(item => item.toLocaleLowerCase()),
  ]);
  for (const kw of dedupeAcademicTerms(input.researchKeywords ?? [], 40)) {
    const key = kw.toLocaleLowerCase();
    if (allKeys.has(key)) continue;
    allKeys.add(key);
    if (isKnownResearchMethodTerm(kw)) researchMethods.push(kw);
    else researchAreas.push(kw);
  }

  return { researchAreas, skills, researchMethods };
}

export type VerificationEvidenceType =
  | "INSTITUTIONAL_EMAIL"
  | "TRUSTED_INSTITUTION"
  | "ORCID"
  | "ORCID_OWNERSHIP"
  | "ORCID_AFFILIATION_MATCH"
  | "TRUSTED_SSO_FACULTY"
  | "INSTITUTION_EMPLOYMENT_API"
  | "INSTITUTION_PROFILE"
  | "ADMIN_REVIEW"
  | "OTHER";
export type VerificationEvidenceStatus = "SUBMITTED" | "VALIDATED" | "REJECTED";
export type VerificationEvidenceSource = "USER" | "SYSTEM" | "ADMIN";
export interface AcademicVerificationEvidence {
  type: VerificationEvidenceType;
  value?: string;
  status: VerificationEvidenceStatus;
  source: VerificationEvidenceSource;
  createdAt: ISODateString;
  validatedAt?: ISODateString;
}

export interface AcademicVerification {
  status: AcademicVerificationStatus;
  requestedAt?: ISODateString;
  verifiedAt?: ISODateString;
  verifiedBy?: string;
  rejectedAt?: ISODateString;
  rejectedBy?: string;
  rejectionReason?: string;
  method?: string;
  adminNote?: string;
}

export type LecturerVerificationDecision = "AUTO_VERIFIED" | "PENDING_REVIEW" | "NOT_ELIGIBLE";

export interface LecturerVerificationPolicyResult {
  decision: LecturerVerificationDecision;
  reasons: string[];
  evidenceTypes: VerificationEvidenceType[];
}

export interface InstitutionalEmailVerificationStatus {
  pending?: boolean;
  expiresAt?: ISODateString;
  resendAt?: ISODateString;
  selectedInstitutionId?: string;
  matchesSelectedInstitution?: boolean;
  canRemove?: boolean;
  email?: string;
  verified: boolean;
  verifiedAt?: ISODateString;
  trustedInstitution: boolean;
  institutionName?: string;
  institutionId?: string;
  source?: "ACCOUNT" | "LINKED";
  accountEmailVerified?: boolean;
  officialDomains?: string[];
  approvedEmailDomains?: Array<{ domain: string; allowSubdomains: boolean }>;
}

export interface AcademicProfile {
  /** Owner/Admin only. Never included in public profiles or discovery cards. */
  academicSafety?: { restricted: true; caseId: string };
  institutionalEmailVerification?: InstitutionalEmailVerification;
  id: string;
  userId: string;
  points: number;
  publicHandle?: string;
  academicType: AcademicProfileType;
  academicRole?: AcademicRole;
  academicRoleVerificationStatus?: VerificationStatus | "SELF_DECLARED";
  primaryPosition?: PrimaryPosition;
  positionTitle?: string;
  positionCategory: AcademicPositionCategory;
  positionSource: AcademicPositionSource;
  displayName: string;
  displayNamePolicy?: {
    maxChanges: number;
    remainingChanges: number;
    windowDays: number;
    nextAvailableAt?: ISODateString;
  };
  avatarUrl?: string;
  coverUrl?: string;
  profileVisibility: AcademicProfileVisibility;
  discoverability: AcademicProfileDiscoverability;
  headline?: string;
  biography?: string;
  /** @deprecated Use biography. Kept while existing clients migrate. */
  bio?: string;
  academicTitle?: AcademicTitle;
  affiliation: AcademicAffiliation;
  affiliationHistory: AcademicAffiliation[];
  /** @deprecated Use affiliation.institutionName. */
  institution?: string;
  /** @deprecated Use affiliation.department. */
  department?: string;
  /** @deprecated Use affiliation.institutionalEmail. */
  institutionalEmail?: string;
  researchInterests: string[];
  expertiseAreas: string[];
  researchClassification?: import("./research-classification.js").ResearchClassification;
  researchSpecializations?: string[];
  skills: string[];
  researchMethods?: string[];
  researchKeywords: string[];
  externalIdentities: AcademicExternalIdentity[];
  academicIdentityLinks: AcademicIdentityLink[];
  featuredWorks: AcademicFeaturedWork[];
  orcidImportedRecords?: OrcidImportedRecordView[];
  orcidSync?: OrcidSyncStatusView | null;
  portfolio?: ProfilePortfolio;
  supportAvailability: AcademicAvailability<ResearchSupportType>;
  reviewAvailability: AcademicAvailability<AcademicReviewType>;
  verificationStatus: AcademicVerificationStatus;
  verificationStatuses?: {
    identity: VerificationStatus;
    email: VerificationStatus;
    affiliation: VerificationStatus;
    position: VerificationStatus;
    orcid: VerificationStatus;
  };
  verification: AcademicVerification;
  verificationEvidence: AcademicVerificationEvidence[];
  verificationRequests: AcademicVerificationRequest[];
  profileHistory: AcademicProfileHistoryEntry[];
  privacy: AcademicProfilePrivacy;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface PublicAcademicProfile extends Omit<
  AcademicProfile,
  "id" | "academicSafety" | "institutionalEmail" | "displayNamePolicy" | "verification" | "verificationEvidence" | "verificationRequests" | "profileHistory" | "privacy" | "affiliation" | "affiliationHistory" | "reviewAvailability"
> {
  affiliation: PublicAcademicAffiliation;
  ownerPublicPreview?: boolean;
  previewNotice?: "PRIVATE" | "MEMBERS_ONLY";
  reviewAvailability: Omit<
    AcademicAvailability<AcademicReviewType>,
    "maximumActiveReviews" | "preferredReviewWorkload" | "temporarilyUnavailableUntil" | "autoRecommendationEnabled"
  >;
}

export interface CompactAcademicProfile {
  institutionalEmailVerification?: InstitutionalEmailVerification;
  userId: string;
  publicHandle?: string;
  displayName: string;
  avatarUrl?: string;
  academicTitle?: AcademicTitle;
  institutionName?: string;
  academicRole?: AcademicRole;
  programMajor?: string;
  currentPosition?: string;
  affiliationVerification?: VerificationStatus;
  fptAffiliationVerified?: boolean;
  positionVerification?: VerificationStatus;
  verificationStatus: AcademicVerificationStatus;
  expertiseAreas: string[];
  supportAvailable: boolean;
  reviewAvailable: boolean;
}

export type ForumActivityFilter = "all" | "topics" | "replies" | "reactions";
export interface PublicForumActivityItem {
  id: string;
  kind: "topic" | "reply" | "reaction";
  topicId: string;
  topicSlug: string;
  topicTitle: string;
  postNumber: number;
  excerpt: string;
  communityName?: string;
  communitySlug?: string;
  createdAt: ISODateString;
  reaction?: string;
  reactionCount: number;
  accepted: boolean;
}
export interface PublicForumActivity {
  stats: {
    joinedAt: ISODateString;
    lastContributionAt?: ISODateString;
    topicsCreated: number;
    repliesCreated: number;
    reactionsGiven: number;
    reactionsReceived: number;
    acceptedResponses: number;
    topicViews: number;
  };
  items: PublicForumActivityItem[];
  topTopics: PublicForumActivityItem[];
  topReplies: PublicForumActivityItem[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface UpdateAcademicProfileDetailsRequest {
  academicRole?: AcademicRole;
  primaryPosition?: PrimaryPosition;
  positionTitle?: string;
  /** @deprecated Use primaryPosition. Kept only for old clients during migration. */
  academicType?: AcademicProfileType;
  displayName?: string;
  headline?: string;
  biography?: string;
  profileVisibility?: AcademicProfileVisibility;
  discoverability?: Partial<AcademicProfileDiscoverability>;
  privacy?: Partial<AcademicProfilePrivacy>;
  academicTitle?: AcademicTitle | null;
  affiliation?: {
    institutionId?: string;
    institutionName?: string;
    programId?: string;
    programName?: string;
    rorId?: string;
    department?: string;
    position?: string;
    startYear?: number | null;
    institutionalEmail?: string;
  };
  researchInterests?: string[];
  expertiseAreas?: string[];
  researchClassification?: import("./research-classification.js").ResearchClassificationInput;
  researchSpecializations?: string[];
  skills?: string[];
  researchMethods?: string[];
  researchKeywords?: string[];
  externalIdentities?: Array<{
    provider: ExternalIdentityProvider;
    externalId?: string;
    profileUrl?: string;
  }>;
  featuredWorks?: AcademicFeaturedWorkInput[];
  supportAvailability?: Omit<AcademicAvailability<ResearchSupportType>, "updatedAt">;
  reviewAvailability?: Omit<AcademicAvailability<AcademicReviewType>, "updatedAt">;
  /** Compatibility inputs accepted while older clients migrate. */
  bio?: string;
  institution?: string;
  department?: string;
  institutionalEmail?: string;
}

export interface AcademicVerificationListResponse {
  data: AdminAcademicVerificationItem[];
  meta: { page: number; pageSize: number; total: number; totalPages: number; statusCounts?: Record<string, number> };
}

export interface LecturerDirectoryResponse {
  data: CompactAcademicProfile[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

/** Account ownership only; never lecturer, institution, or expertise verification. */
export interface OrcidConnectionAvailability {
  configured: boolean;
  environment: "SANDBOX" | "PRODUCTION";
}

export interface OrcidOwnershipConflict {
  reason: "ORCID_ALREADY_LINKED";
  orcid: string;
  environment: "SANDBOX" | "PRODUCTION";
}

export type OrcidRecordType = "WORK" | "EDUCATION" | "EMPLOYMENT" | "KEYWORD" | "URL" | "BIOGRAPHY";
export type OrcidAssertionOrigin = "ORCID_RECORD_HOLDER" | "ORGANIZATION_ASSERTED" | "EXTERNAL_SOURCE";
export type OrcidReconciliationStatus =
  | "IMPORTED_FROM_ORCID"
  | "MATCHED_LUMIGAP_PAPER"
  | "MATCHED_OPENALEX"
  | "UNMATCHED_EXTERNAL"
  | "CONFLICTING_METADATA"
  | "USER_CONFIRMED";
export type OrcidSyncStatusKind =
  | "NEVER_SYNCED"
  | "SYNCING"
  | "SYNCED"
  | "PARTIAL"
  | "ERROR"
  | "DISCONNECTED";

export interface OrcidExternalIdentifier {
  type: string;
  value: string;
  url?: string;
  relationship?: "SELF" | "PART_OF" | "VERSION_OF" | "FUNDED_BY" | string;
}

export interface OrcidImportedRecordView {
  id: string;
  orcid: string;
  environment: "PRODUCTION" | "SANDBOX";
  recordType: OrcidRecordType;
  sourceKey: string;
  putCode?: string;
  title?: string;
  subtitle?: string;
  organizationName?: string;
  departmentName?: string;
  roleTitle?: string;
  publicationYear?: number;
  startYear?: number;
  startMonth?: number;
  endYear?: number;
  endMonth?: number;
  workType?: string;
  isPreprint: boolean;
  journalTitle?: string;
  doi?: string;
  externalIds: OrcidExternalIdentifier[];
  url?: string;
  sourceName?: string;
  assertionOrigin: OrcidAssertionOrigin;
  reconciliationStatus: OrcidReconciliationStatus;
  matchedPaperId?: string;
  matchedPaperTitle?: string;
  matchedOpenAlexId?: string;
  reconciliationNote?: string;
  visibility: AcademicIdentityVisibility;
  withdrawnAt?: ISODateString;
  lastSeenAt: ISODateString;
  importedAt: ISODateString;
}

export interface OrcidSyncStatusView {
  connected: boolean;
  orcid?: string;
  profileUrl?: string;
  environment: "PRODUCTION" | "SANDBOX";
  status: OrcidSyncStatusKind;
  lastSyncedAt?: ISODateString;
  lastAttemptedAt?: ISODateString;
  lastErrorCode?: string;
  lastErrorSummary?: string;
  importedWorksCount: number;
  importedEducationCount: number;
  importedEmploymentCount: number;
  importedKeywordsCount: number;
  withdrawnCount: number;
}

export interface OrcidPreviewWorkItem {
  sourceKey: string;
  putCode?: string;
  title: string;
  publicationYear?: number;
  workType?: string;
  isPreprint: boolean;
  journalTitle?: string;
  doi?: string;
  externalIds: OrcidExternalIdentifier[];
  url?: string;
  sourceName?: string;
  assertionOrigin: OrcidAssertionOrigin;
  reconciliationStatus: OrcidReconciliationStatus;
  matchedPaperId?: string;
  matchedPaperTitle?: string;
  matchedOpenAlexId?: string;
  reconciliationNote?: string;
  alreadyImported: boolean;
  previouslyRemovedByUser: boolean;
}

export interface OrcidPreviewAffiliationItem {
  sourceKey: string;
  putCode?: string;
  recordType: "EDUCATION" | "EMPLOYMENT";
  organizationName: string;
  departmentName?: string;
  roleTitle?: string;
  startYear?: number;
  startMonth?: number;
  endYear?: number;
  endMonth?: number;
  sourceName?: string;
  assertionOrigin: OrcidAssertionOrigin;
  alreadyImported: boolean;
  previouslyRemovedByUser: boolean;
}

export interface OrcidPreviewKeywordItem {
  sourceKey: string;
  value: string;
  sourceName?: string;
  assertionOrigin: OrcidAssertionOrigin;
  alreadyInProfile: boolean;
}

export interface OrcidPreviewWebsiteItem {
  sourceKey: string;
  name?: string;
  url: string;
  sourceName?: string;
  assertionOrigin: OrcidAssertionOrigin;
  alreadyImported: boolean;
}

export interface OrcidImportPreviewResponse {
  previewToken: string;
  expiresAt: ISODateString;
  orcid: string;
  profileUrl: string;
  environment: "PRODUCTION" | "SANDBOX";
  fetchedAt: ISODateString;
  partialWarnings: string[];
  biography: {
    available: boolean;
    value?: string;
    hasExistingProfileBiography: boolean;
    existingProfileBiographyPreview?: string;
  };
  keywords: OrcidPreviewKeywordItem[];
  websites: OrcidPreviewWebsiteItem[];
  educations: OrcidPreviewAffiliationItem[];
  employments: OrcidPreviewAffiliationItem[];
  works: OrcidPreviewWorkItem[];
  summary: {
    worksCount: number;
    matchedWorksCount: number;
    educationsCount: number;
    employmentsCount: number;
    keywordsCount: number;
    websitesCount: number;
    hasBiography: boolean;
  };
  nonCommercialNotice: string;
}

export interface OrcidImportRequest {
  previewToken: string;
  importBiography?: "SKIP" | "KEEP_EXISTING" | "REPLACE";
  selectedKeywordKeys?: string[];
  selectedWebsiteKeys?: string[];
  selectedEducationKeys?: string[];
  selectedEmploymentKeys?: string[];
  selectedWorkKeys?: string[];
  addSelectedWorksToFeatured?: boolean;
  visibility?: AcademicIdentityVisibility;
}

export interface OrcidImportResult {
  orcid: string;
  environment: "PRODUCTION" | "SANDBOX";
  importedAt: ISODateString;
  biographyAction: "SKIPPED" | "KEPT_EXISTING" | "APPLIED";
  addedInterestsCount: number;
  importedWebsitesCount: number;
  importedEducationsCount: number;
  importedEmploymentsCount: number;
  importedWorksCount: number;
  featuredWorksAddedCount: number;
  syncStatus: OrcidSyncStatusView;
}

export interface OrcidRefreshResult {
  orcid: string;
  environment: "PRODUCTION" | "SANDBOX";
  refreshedAt: ISODateString;
  updatedRecordsCount: number;
  withdrawnRecordsCount: number;
  newAvailableCount: number;
  partialWarnings: string[];
  syncStatus: OrcidSyncStatusView;
}

export interface OrcidDisconnectInput {
  removeImportedRecords?: boolean;
}
