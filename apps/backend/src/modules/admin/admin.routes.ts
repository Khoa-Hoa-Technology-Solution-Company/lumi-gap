import { Router } from "express";
import { requireAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { validate } from "../../common/middleware/validate.js";
import { z } from "zod";
import { adminController } from "./admin.controller.js";
import {
  researchIntegrityAdminService,
  adminSetHoldSchema,
  adminRequestResponseSchema,
  adminResolveWithSanctionsSchema,
  adminDecideAppealSchema,
} from "../projects/research-integrity-admin.service.js";
import {
  AdminReasonSchema,
  AdminRecoverySchema,
  AdminRequestEmailChangeSchema,
  AdminResendInvitationSchema,
  ConfirmAdminInvitationSchema,
  CreateUserSchema,
  InviteAdminSchema,
  UpdateAdminApiProviderSchema,
  UpdateAdminInstitutionSchema,
  UpdateRoleSchema,
  UpdateStatusSchema,
  UpdateUserSchema,
} from "./dto/admin.schema.js";

const adminMutationLimiter = createRateLimiter("admin:mutations", {
  windowMs: 60 * 1000,
  limit: 60,
  keyGenerator: (req) => req.user?.sub ?? req.ip ?? "anon",
});

const adminMailActionLimiter = createRateLimiter("admin:mail-actions", {
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === "production" ? 30 : 300,
  keyGenerator: (req) => req.user?.sub ?? req.ip ?? "anon",
});

/** Admin user-management + stats + system operations. Always gated. */
export const adminRouter: Router = Router();

adminRouter.use(requireAuth, requireSystemRole("ADMIN"));

adminRouter.get("/users", adminController.listUsers);
adminRouter.get("/users/summary", adminController.summary);
adminRouter.post("/users", adminMutationLimiter, adminMailActionLimiter, validate(CreateUserSchema), adminController.createUser);
adminRouter.post("/users/invite-admin", adminMutationLimiter, adminMailActionLimiter, validate(InviteAdminSchema), adminController.inviteAdmin);
adminRouter.get("/users/:id", adminController.getUser);
adminRouter.get("/users/:id/sessions", adminController.listUserSessions);
adminRouter.get("/users/:id/audit-logs", adminController.listUserAuditLogs);
adminRouter.patch("/users/:id", adminMutationLimiter, validate(UpdateUserSchema), adminController.updateUser);
adminRouter.patch("/users/:id/role", adminMutationLimiter, validate(UpdateRoleSchema), adminController.updateRole);
adminRouter.patch("/users/:id/status", adminMutationLimiter, validate(UpdateStatusSchema), adminController.updateStatus);
adminRouter.post("/users/:id/invitations/resend", adminMutationLimiter, adminMailActionLimiter, validate(AdminResendInvitationSchema), adminController.resendInvitation);
adminRouter.post("/users/:id/invitations/revoke", adminMutationLimiter, validate(AdminReasonSchema), adminController.revokeInvitation);
adminRouter.post("/users/:id/confirm-admin-invitation", adminMutationLimiter, validate(ConfirmAdminInvitationSchema), adminController.confirmAdminInvitation);
adminRouter.post("/users/:id/email-change", adminMutationLimiter, adminMailActionLimiter, validate(AdminRequestEmailChangeSchema), adminController.requestEmailChange);
adminRouter.post("/users/:id/send-password-reset", adminMutationLimiter, adminMailActionLimiter, validate(AdminRecoverySchema), adminController.sendPasswordReset);
adminRouter.post("/users/:id/send-email-verification", adminMutationLimiter, adminMailActionLimiter, validate(AdminRecoverySchema), adminController.sendEmailVerification);
adminRouter.post("/users/:id/sessions/:sessionId/revoke", adminMutationLimiter, validate(AdminReasonSchema), adminController.revokeSession);
adminRouter.post("/users/:id/revoke-sessions", adminMutationLimiter, validate(AdminReasonSchema), adminController.revokeSessions);
adminRouter.get("/stats", adminController.stats);
adminRouter.get("/audit-logs", adminController.listAuditLogs);
adminRouter.get("/workers", adminController.listWorkers);
adminRouter.get("/ai-operations", adminController.listAiOperations);
adminRouter.get("/settings", adminController.getSettings);
adminRouter.patch(
  "/settings/institutions/:id",
  adminMutationLimiter,
  validate(UpdateAdminInstitutionSchema),
  adminController.updateInstitution,
);
adminRouter.patch(
  "/settings/api-providers/:id",
  adminMutationLimiter,
  validate(UpdateAdminApiProviderSchema),
  adminController.updateApiProvider,
);

const integrityCaseIdParam = z.object({ caseId: z.string().uuid() });
const integrityAppealParam = z.object({ caseId: z.string().uuid(), appealId: z.string().uuid() });

adminRouter.get("/integrity-cases", async (req, res) => {
  res.json({
    success: true,
    data: await researchIntegrityAdminService.listCases(req.user!.sub, req.query as Record<string, unknown>),
  });
});
adminRouter.get("/integrity-cases/:caseId", validate(integrityCaseIdParam, "params"), async (req, res) => {
  res.json({
    success: true,
    data: await researchIntegrityAdminService.getDossier(String(req.params.caseId), req.user!.sub),
  });
});
adminRouter.post(
  "/integrity-cases/:caseId/hold",
  adminMutationLimiter,
  validate(integrityCaseIdParam, "params"),
  validate(adminSetHoldSchema),
  async (req, res) => {
    res.json({
      success: true,
      data: await researchIntegrityAdminService.setEvidenceHold(String(req.params.caseId), req.user!.sub, req.body),
    });
  },
);
adminRouter.post(
  "/integrity-cases/:caseId/request-response",
  adminMutationLimiter,
  validate(integrityCaseIdParam, "params"),
  validate(adminRequestResponseSchema),
  async (req, res) => {
    res.json({
      success: true,
      data: await researchIntegrityAdminService.requestResponse(String(req.params.caseId), req.user!.sub, req.body),
    });
  },
);
adminRouter.post(
  "/integrity-cases/:caseId/resolve",
  adminMutationLimiter,
  validate(integrityCaseIdParam, "params"),
  validate(adminResolveWithSanctionsSchema),
  async (req, res) => {
    res.json({
      success: true,
      data: await researchIntegrityAdminService.resolveWithSanctions(String(req.params.caseId), req.user!.sub, req.body),
    });
  },
);
adminRouter.post(
  "/integrity-cases/:caseId/appeals/:appealId/decide",
  adminMutationLimiter,
  validate(integrityAppealParam, "params"),
  validate(adminDecideAppealSchema),
  async (req, res) => {
    res.json({
      success: true,
      data: await researchIntegrityAdminService.decideAppeal(
        String(req.params.caseId),
        String(req.params.appealId),
        req.user!.sub,
        req.body,
      ),
    });
  },
);
