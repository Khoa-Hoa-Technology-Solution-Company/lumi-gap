import { z } from "zod";
import { RegisterSchema } from "../../auth/dto/auth.schema.js";

const SystemRoleSchema = z.enum(["USER", "ADMIN"]);
const AcademicRoleSchema = z.enum(["STUDENT", "LECTURER", "RESEARCHER"]);
const VerificationStatusFilterSchema = z.enum([
  "SELF_DECLARED",
  "PENDING",
  "NEEDS_MORE_INFORMATION",
  "VERIFIED",
  "REJECTED",
]);
const InvitationStatusFilterSchema = z.enum([
  "PENDING",
  "AWAITING_ADMIN_CONFIRMATION",
  "EXPIRED",
  "REVOKED",
  "FAILED",
]);
const CreateUserSystemRoleSchema = z.literal("USER");
const AccountStatusSchema = z.enum(["ACTIVE", "SUSPENDED", "DISABLED"]);
const ReasonSchema = z.string().trim().min(3).max(500);
const OptionalReasonSchema = z.string().trim().min(3).max(500).optional();
const LocaleSchema = z.enum(["vi", "en"]).default("vi");

export const ListUsersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  role: SystemRoleSchema.optional(),
  academicRole: AcademicRoleSchema.optional(),
  verificationStatus: VerificationStatusFilterSchema.optional(),
  institution: z.string().trim().max(160).optional(),
  accountStatus: AccountStatusSchema.optional(),
  emailVerified: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  invitationStatus: InvitationStatusFilterSchema.optional(),
  isActive: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(["createdAt", "lastLoginAt", "fullName", "email"]).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
}).strict();
export type ListUsersQueryInput = z.infer<typeof ListUsersQuerySchema>;

export const UpdateRoleSchema = z.object({
  role: SystemRoleSchema,
  reason: ReasonSchema,
  confirmPassword: z.string().min(1).max(128).optional(),
  confirmEmail: z.string().trim().email().toLowerCase().optional(),
}).strict();
export type UpdateRoleInput = z.infer<typeof UpdateRoleSchema>;

export const UpdateStatusSchema = z.object({
  accountStatus: AccountStatusSchema,
  reason: ReasonSchema,
}).strict();
export type UpdateStatusInput = z.infer<typeof UpdateStatusSchema>;

export const CreateUserSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  fullName: z.string().trim().min(1).max(120),
  role: CreateUserSystemRoleSchema.default("USER"),
  institution: z.string().trim().max(300).optional(),
  sendInvite: z.boolean().default(true),
  locale: LocaleSchema,
}).strict();
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const InviteAdminSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  fullName: z.string().trim().min(1).max(120),
  reason: ReasonSchema,
  institution: z.string().trim().max(300).optional(),
  locale: LocaleSchema,
}).strict();
export type InviteAdminInput = z.infer<typeof InviteAdminSchema>;

export const ConfirmAdminInvitationSchema = z.object({
  reason: ReasonSchema,
  confirmPassword: z.string().min(1).max(128).optional(),
  confirmEmail: z.string().trim().email().toLowerCase().optional(),
}).strict();
export type ConfirmAdminInvitationInput = z.infer<typeof ConfirmAdminInvitationSchema>;

export const AdminResendInvitationSchema = z.object({
  locale: LocaleSchema,
}).strict();
export type AdminResendInvitationInput = z.infer<typeof AdminResendInvitationSchema>;

export const AdminRequestEmailChangeSchema = z.object({
  newEmail: z.string().trim().email().toLowerCase(),
  reason: ReasonSchema,
  locale: LocaleSchema,
}).strict();
export type AdminRequestEmailChangeInput = z.infer<typeof AdminRequestEmailChangeSchema>;

export const AdminRecoverySchema = z.object({
  reason: ReasonSchema,
  locale: LocaleSchema,
}).strict();
export type AdminRecoveryInput = z.infer<typeof AdminRecoverySchema>;

export const UpdateUserSchema = z.object({
  fullName: RegisterSchema.shape.fullName.optional(),
  institution: z.string().trim().max(300).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, { message: "At least one field is required" });
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

export const AdminReasonSchema = z.object({ reason: ReasonSchema }).strict();
export type AdminReasonInput = z.infer<typeof AdminReasonSchema>;

export const ListUserSessionsQuerySchema = z.object({
  scope: z.enum(["active", "history", "all"]).default("active"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
export type ListUserSessionsQueryInput = z.infer<typeof ListUserSessionsQuerySchema>;

export const ListUserAuditLogsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
export type ListUserAuditLogsQueryInput = z.infer<typeof ListUserAuditLogsQuerySchema>;

export const ListAuditLogsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  actionName: z.string().trim().max(120).optional(),
  targetTableName: z.string().trim().max(80).optional(),
  actorId: z.string().trim().max(64).optional(),
  from: z.string().trim().datetime({ offset: true }).optional(),
  to: z.string().trim().datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export type ListAuditLogsQueryInput = z.infer<typeof ListAuditLogsQuerySchema>;

export const ListAiOperationsQuerySchema = z.object({
  kind: z.enum(["all", "ai_run", "report", "gap_analysis"]).default("all"),
  status: z.string().trim().max(32).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
export type ListAiOperationsQueryInput = z.infer<typeof ListAiOperationsQuerySchema>;

export const UpdateAdminInstitutionSchema = z.object({
  isActive: z.boolean(),
  reason: OptionalReasonSchema,
}).strict();
export type UpdateAdminInstitutionInput = z.infer<typeof UpdateAdminInstitutionSchema>;

export const UpdateAdminApiProviderSchema = z.object({
  rateLimitPerMin: z.coerce.number().int().min(1).max(10_000).optional(),
  providerStatus: z.enum(["enabled", "disabled"]).optional(),
  reason: OptionalReasonSchema,
}).strict().refine((v) => v.rateLimitPerMin !== undefined || v.providerStatus !== undefined, {
  message: "At least one setting field must be provided",
});
export type UpdateAdminApiProviderInput = z.infer<typeof UpdateAdminApiProviderSchema>;
