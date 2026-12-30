import { Router, type Request, type Response } from "express";
import { AppError } from "../../common/exceptions/app-error.js";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { optionalAuth, requireAuth, requireVerifiedAuth } from "../../common/middleware/auth.js";
import { validate } from "../../common/middleware/validate.js";
import { authController } from "./auth.controller.js";
import {
  LoginSchema,
  RefreshSchema,
  RegisterSchema,
  UpdateProfileSchema,
  ChangePasswordSchema,
  OAuthExchangeSchema,
  GoogleStartQuerySchema,
  RankingsQuerySchema,
  UpdateAcademicProfileSchema,
  type RankingsQueryInput,
  VerifyEmailSchema,
  ResendEmailVerificationSchema,
  UpdateUnverifiedEmailSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  InspectAccountInvitationSchema,
  ActivateAccountSchema,
  AddEmailSchema,
  GoogleLinkSchema,
} from "./dto/auth.schema.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { listRankings, getMyRanking } from "./ranking-order.js";
import { resolveCanonicalAvatarMap } from "../academic-profiles/canonical-avatar.js";

export const authRouter: Router = Router();

const isDev = process.env.NODE_ENV !== "production";
const credentialLimiter = createRateLimiter("auth:credentialLimiter", {
  windowMs: 15 * 60_000,
  limit: isDev ? 1000 : 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: { code: "TOO_MANY_REQUESTS", message: "Too many login attempts. Please try again in 15 minutes." } },
});
const tokenLimiter = createRateLimiter("auth:tokenLimiter", {
  windowMs: 15 * 60_000,
  limit: isDev ? 2000 : 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: { code: "TOO_MANY_REQUESTS", message: "Too many requests. Please try again later." } },
});
const recoveryLimiter = createRateLimiter("auth:recoveryLimiter", {
  windowMs: 60 * 60_000,
  limit: isDev ? 500 : 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, error: { code: "TOO_MANY_REQUESTS", message: "Too many requests. Please try again later." } },
});

authRouter.post("/register", credentialLimiter, validate(RegisterSchema), authController.register);
authRouter.post("/login", credentialLimiter, validate(LoginSchema), authController.login);
authRouter.post("/refresh", tokenLimiter, validate(RefreshSchema), authController.refresh);
authRouter.post("/logout", validate(RefreshSchema), authController.logout);
authRouter.post("/email/verify", optionalAuth, tokenLimiter, validate(VerifyEmailSchema), authController.verifyEmail);
authRouter.post("/email/resend", optionalAuth, recoveryLimiter, validate(ResendEmailVerificationSchema), authController.resendEmailVerification);
authRouter.get("/email/verification-state", requireAuth, authController.emailVerificationState);
authRouter.patch("/email/unverified", requireAuth, recoveryLimiter, validate(UpdateUnverifiedEmailSchema), authController.updateUnverifiedEmail);
authRouter.post("/me/emails", requireVerifiedAuth, recoveryLimiter, validate(AddEmailSchema), authController.addEmail);
authRouter.post("/password/forgot", recoveryLimiter, validate(ForgotPasswordSchema), authController.forgotPassword);
authRouter.post("/password/reset", recoveryLimiter, validate(ResetPasswordSchema), authController.resetPassword);
authRouter.post("/invitations/inspect", tokenLimiter, validate(InspectAccountInvitationSchema), authController.inspectAccountInvitation);
authRouter.post("/invitations/activate", credentialLimiter, validate(ActivateAccountSchema), authController.activateAccount);
authRouter.post("/oauth/exchange", validate(OAuthExchangeSchema), authController.exchangeOAuthCode);
authRouter.get("/me", requireAuth, authController.me);
authRouter.get("/status", requireAuth, authController.status);
authRouter.get("/academic-onboarding/options", requireAuth, authController.academicOnboardingOptions);
authRouter.patch("/me", requireVerifiedAuth, validate(UpdateProfileSchema), authController.updateProfile);
authRouter.patch(
  "/me/academic-profile",
  requireVerifiedAuth,
  validate(UpdateAcademicProfileSchema),
  authController.updateAcademicProfile,
);
authRouter.post("/change-password", requireVerifiedAuth, validate(ChangePasswordSchema), authController.changePassword);

authRouter.get("/google", recoveryLimiter, validate(GoogleStartQuerySchema, "query"), authController.googleStart);
authRouter.post("/google/link", requireVerifiedAuth, credentialLimiter, validate(GoogleLinkSchema), authController.googleLink);
authRouter.get("/google/callback", authController.googleCallback);

/**
 * GET /auth/search?email=... — Search users by email for adding to projects.
 */
authRouter.get("/search", requireVerifiedAuth, async (req: Request, res: Response) => {
  const emailQuery = req.query.email as string;
  if (!emailQuery || emailQuery.length < 2) {
    res.json({ success: true, data: [] });
    return;
  }
  
  const users = await getPrisma().user.findMany({
    where: { email: { contains: emailQuery, mode: "insensitive" }, isActive: true },
    select: { id: true, legacyMongoId: true, email: true, fullName: true, avatarUrl: true },
    take: 10,
  });
  const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: (req as any).user?.sub?.toString(), authenticatedViewer: true });
    
  res.json({
    success: true,
    data: users.map(u => ({
      id: publicDatabaseId(u),
      email: u.email,
      fullName: u.fullName,
      avatarUrl: avatarById.get(u.id) ?? null
    }))
  });
});

const rankingPreviewSize = 20;

authRouter.get("/rankings/top", optionalAuth, validate(RankingsQuerySchema, "query"), async (req, res) => {
  const { page, limit: requestedLimit } = req.query as unknown as RankingsQueryInput;
  if (!req.user && page > 1) throw AppError.unauthorized("Sign in to see the full rankings");
  const limit = req.user ? requestedLimit : Math.min(requestedLimit, rankingPreviewSize);
  const result = await listRankings(page, limit, req.user?.sub);
  res.json({ success: true, ...result });
});

authRouter.get("/rankings/me", requireVerifiedAuth, async (req, res) => {
  const data = await getMyRanking(req.user!.sub);
  res.json({ success: true, data });
});

/** @deprecated Use /auth/rankings/top for pagination metadata. */
authRouter.get("/rankings", optionalAuth, validate(RankingsQuerySchema, "query"), async (req, res) => {
  const { page, limit: requestedLimit } = req.query as unknown as RankingsQueryInput;
  if (!req.user && page > 1) throw AppError.unauthorized("Sign in to see the full rankings");
  const limit = Math.min(req.user ? 50 : rankingPreviewSize, requestedLimit);
  const { data } = await listRankings(1, limit, req.user?.sub);
  res.json({ success: true, data });
});
