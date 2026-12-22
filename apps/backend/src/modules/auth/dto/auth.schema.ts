import { z } from "zod";
import { researchClassificationSchema } from "../../taxonomy/research-classification.schema.js";
import { MAX_ONBOARDING_RESEARCH_AREAS, MAX_ONBOARDING_RESEARCH_INTERESTS, MAX_ONBOARDING_RESEARCH_SKILLS, ACADEMIC_BIOGRAPHY_MAX_CHARACTERS, ACADEMIC_BIOGRAPHY_MAX_WORDS, countAcademicBiographyWords } from "@trend/shared-types";

export const RegisterSchema = z.object({
  email: z.string().email().toLowerCase(),
  password: z.string().min(10).max(128)
    .regex(/[a-z]/, "Password must include a lowercase letter")
    .regex(/[A-Z]/, "Password must include an uppercase letter")
    .regex(/[0-9]/, "Password must include a number"),
  fullName: z.string().min(1).max(120),
  invitationToken: z.string().min(32).max(256).optional(),
  locale: z.enum(["vi", "en"]).optional(),
}).strict();
export type RegisterInput = z.infer<typeof RegisterSchema>;

export const GoogleLinkSchema = z.object({
  password: z.string().min(1).max(128),
  returnOrigin: z.string().url().max(300).optional(),
}).strict();
export type GoogleLinkInput = z.infer<typeof GoogleLinkSchema>;

export const UpdateAcademicProfileSchema = z.object({
  academicRole: z.enum(["STUDENT", "RESEARCHER", "LECTURER"]),
  primaryPosition: z.enum(["STUDENT", "LECTURER", "RESEARCH_STAFF", "INDUSTRY_PRACTITIONER", "OTHER"]).optional(),
  positionTitle: z.string().trim().max(160).optional(),
  institutionName: z.string().trim().max(200).optional().nullable(),
  institutionId: z.string().uuid().optional(),
  noAffiliation: z.boolean().optional(),
  department: z.string().trim().max(200).optional().nullable(),
  specifiedPosition: z.string().trim().max(160).optional(),
  country: z.string().trim().min(2).max(100).optional(),
  campusId: z.string().uuid().optional().nullable(),
  programId: z.string().uuid().optional().nullable(),
  programName: z.string().trim().min(2).max(160).optional(),
  researchAreas: z.array(z.string().trim().min(1).max(80)).max(MAX_ONBOARDING_RESEARCH_AREAS).optional(),
  expertiseAreas: z.array(z.string().trim().min(1).max(80)).max(MAX_ONBOARDING_RESEARCH_AREAS).optional(),
  researchInterests: z.array(z.string().trim().min(1).max(80)).max(MAX_ONBOARDING_RESEARCH_INTERESTS).optional(),
  researchClassification: researchClassificationSchema.optional(),
  researchSpecializations: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
  biography: z.string().trim().max(ACADEMIC_BIOGRAPHY_MAX_CHARACTERS).refine(value => countAcademicBiographyWords(value) <= ACADEMIC_BIOGRAPHY_MAX_WORDS, "Biography is too long").optional(),
  mentorshipPreferences: z.object({ preferredTopicIds: z.array(z.string().uuid()).max(10).optional(), supportTypes: z.array(z.enum(["RESEARCH_DIRECTION", "LITERATURE_REVIEW", "RESEARCH_GAP_VALIDATION", "RESEARCH_METHODOLOGY", "EXPERIMENT_DESIGN", "DATA_ANALYSIS", "ACADEMIC_WRITING", "SOFTWARE_TECHNICAL_GUIDANCE"])).max(8).optional(), interested: z.boolean(), preferredTopics: z.array(z.string().trim().min(1).max(80)).max(10) }).strict().optional(),
  researchKeywords: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(MAX_ONBOARDING_RESEARCH_SKILLS).optional(),
}).strict().superRefine((data, ctx) => {
  const researchAreas = data.researchAreas ?? data.expertiseAreas;
  if (!researchAreas?.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["researchAreas"], message: "Select at least one research area" });
  }
  if (data.noAffiliation || (!data.institutionId && !data.institutionName?.trim())) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["institutionName"], message: "Institution is required" });
  if (data.academicRole === "STUDENT") {
    if (data.noAffiliation || (!data.institutionId && !data.institutionName?.trim())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["institutionName"], message: "Institution is required" });
    }
    if (!data.programId && !data.programName) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["programId"], message: "Program / Major is required for students" });
    }
    return;
  }
  if (!(data.positionTitle?.trim() || data.specifiedPosition?.trim())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["positionTitle"], message: "Current position is required" });
  }
  if (!data.institutionId && !data.institutionName?.trim() && !data.noAffiliation) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["institutionName"], message: "Institution is required" });
  }
});
export type UpdateAcademicProfileInput = z.infer<typeof UpdateAcademicProfileSchema>;

export const AcademicOnboardingOptionsSchema = z.object({
  q: z.string().trim().max(200).optional(),
  institutionId: z.string().uuid().optional(),
}).strict();

export const LoginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1).max(128),
}).strict();
export type LoginInput = z.infer<typeof LoginSchema>;

export const RefreshSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshInput = z.infer<typeof RefreshSchema>;

// RFC 7636: a PKCE verifier/challenge is 43-128 characters of the unreserved set.
const pkceString = z.string().min(43).max(128).regex(/^[A-Za-z0-9\-._~]+$/, "Invalid PKCE value");

export const OAuthExchangeSchema = z.object({
  code: z.string().min(32).max(128),
  // Required when a mobile app started the sign-in (checked against the stored challenge).
  codeVerifier: pkceString.optional(),
});
export type OAuthExchangeInput = z.infer<typeof OAuthExchangeSchema>;

/**
 * GET /auth/google. The web passes returnOrigin; the mobile app passes
 * client=mobile with its redirect and a PKCE S256 challenge, all required together.
 */
export const GoogleStartQuerySchema = z
  .object({
    returnOrigin: z.string().max(2048).optional(),
    invitationToken: z.string().min(1).max(512).optional(),
    client: z.enum(["web", "mobile"]).default("web"),
    redirectUri: z.string().max(2048).optional(),
    codeChallenge: pkceString.optional(),
    codeChallengeMethod: z.literal("S256").default("S256"),
  })
  .superRefine((value, ctx) => {
    if (value.client !== "mobile") return;
    if (!value.redirectUri) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["redirectUri"], message: "redirectUri is required for mobile sign-in" });
    if (!value.codeChallenge) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["codeChallenge"], message: "codeChallenge is required for mobile sign-in" });
  });
export type GoogleStartQuery = z.infer<typeof GoogleStartQuerySchema>;

export const UpdateProfileSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  institution: z.string().max(120).optional().nullable(),
  researchInterests: z.array(z.string()).optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: RegisterSchema.shape.password,
}).strict();
export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;

export const VerifyEmailSchema = z.object({ token: z.string().min(32).max(256) }).strict();
export type VerifyEmailInput = z.infer<typeof VerifyEmailSchema>;

export const AddEmailSchema = z.object({
  email: z.string().email().toLowerCase(),
  purpose: z.enum(["INSTITUTIONAL", "CONTACT"]).default("INSTITUTIONAL"),
}).strict();
export type AddEmailInput = z.infer<typeof AddEmailSchema>;

export const ResendEmailVerificationSchema = z.object({
  email: z.string().email().toLowerCase(),
  locale: z.enum(["vi", "en"]).optional(),
}).strict();
export type ResendEmailVerificationInput = z.infer<typeof ResendEmailVerificationSchema>;

export const UpdateUnverifiedEmailSchema = z.object({
  newEmail: z.string().email().toLowerCase(),
  currentPassword: z.string().min(1).max(128),
  locale: z.enum(["vi", "en"]).optional(),
}).strict();
export type UpdateUnverifiedEmailInput = z.infer<typeof UpdateUnverifiedEmailSchema>;

export const ForgotPasswordSchema = z.object({
  email: z.string().email().toLowerCase(),
  locale: z.enum(["vi", "en"]).optional(),
}).strict();
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z.object({
  token: z.string().min(32).max(256),
  newPassword: RegisterSchema.shape.password,
}).strict();
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

export const InspectAccountInvitationSchema = z.object({
  token: z.string().min(32).max(256),
}).strict();
export type InspectAccountInvitationInput = z.infer<typeof InspectAccountInvitationSchema>;

export const ActivateAccountSchema = z.object({
  token: z.string().min(32).max(256),
  password: RegisterSchema.shape.password,
}).strict();
export type ActivateAccountInput = z.infer<typeof ActivateAccountSchema>;

export const RankingsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(20),
});
export type RankingsQueryInput = z.infer<typeof RankingsQuerySchema>;
