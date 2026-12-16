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
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { RANKED_USERS_WHERE, RANKING_ORDER_BY, rankedAheadWhere } from "./ranking-order.js";
import { resolveCanonicalAvatarMap, resolveCanonicalAvatarUrl } from "../academic-profiles/canonical-avatar.js";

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

/**
 * GET /auth/rankings/top?page=1&limit=20 — Guests may read the first page only.
 * Returns the standard { success, data, meta } envelope (§6).
 */
authRouter.get("/rankings/top", optionalAuth, validate(RankingsQuerySchema, "query"), async (req: Request, res: Response) => {
  const { page, limit: requestedLimit } = req.query as unknown as RankingsQueryInput;
  if (!req.user && page > 1) throw AppError.unauthorized("Sign in to see the full rankings");
  const limit = req.user ? requestedLimit : Math.min(requestedLimit, rankingPreviewSize);

  const prisma = getPrisma();
  const total = await prisma.user.count({ where: RANKED_USERS_WHERE });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const skip = (currentPage - 1) * limit;

  const users = await prisma.user.findMany({
    where: RANKED_USERS_WHERE,
    select: {
      id: true, legacyMongoId: true, fullName: true, institution: true, points: true,
      credits: true, role: true, academicProfileType: true, avatarUrl: true,
    },
    orderBy: RANKING_ORDER_BY,
    skip,
    take: limit,
  });
  const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: req.user?.sub });

  const rankings = users.map((u, i) => ({
    rank: skip + i + 1,
    id: publicDatabaseId(u),
    name: u.fullName,
    university: u.institution ?? "",
    role: u.academicProfileType ?? (u.role === "student" || u.role === "researcher" || u.role === "lecturer" ? u.role : undefined),
    points: u.points ?? 0,
    credits: u.credits ?? 0,
    avatarUrl: avatarById.get(u.id) ?? null,
  }));

  res.json({
    success: true,
    data: rankings,
    meta: { page: currentPage, limit, total, totalPages },
  });
});

/**
 * GET /auth/rankings/me — Get current user's rank and detailed stats.
 * Returns { success, data: { rank, user, stats } } for the "Your Position" sidebar.
 */
authRouter.get("/rankings/me", requireVerifiedAuth, async (req: Request, res: Response) => {
  const userId = (req as any).user?.sub?.toString();
  if (!userId) {
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }

  const prisma = getPrisma();
  const parsedId = parseDatabaseId(userId);
  // The user's row and the count of users ahead come from one snapshot, so
  // a points change between the two reads cannot skew the rank.
  const found = parsedId
    ? await prisma.$transaction(async (tx) => {
        const doc = await tx.user.findUnique({
          where: parsedId.kind === "uuid" ? { id: parsedId.value } : { legacyMongoId: parsedId.value },
          select: {
            id: true, legacyMongoId: true, points: true, credits: true, fullName: true,
            institution: true, role: true, academicProfileType: true, avatarUrl: true,
            penaltyPoints: true, isActive: true,
          },
        });
        // Admins and deactivated accounts are not on the leaderboard.
        if (!doc || doc.role === "admin" || !doc.isActive) return { doc, usersAhead: null };
        // Same order as /rankings/top, so the rank here is the list's place.
        const usersAhead = await tx.user.count({ where: rankedAheadWhere(doc) });
        return { doc, usersAhead };
      }, { isolationLevel: "RepeatableRead" })
    : null;
  if (!found?.doc) {
    res.status(404).json({ success: false, message: "User not found" });
    return;
  }
  const userDoc = found.doc;

  if (found.usersAhead === null) {
    res.json({ success: true, data: null });
    return;
  }

  const rank = found.usersAhead + 1;
  const [uploadAggregate, uploadedPdfs, requestedPapers, ratedPapers] = await Promise.all([
    prisma.paper.aggregate({
      where: {
        uploadedById: userDoc.id,
        paperStatus: { in: ["not-downloaded", "downloaded"] },
        pdfPath: { not: null },
      },
      _sum: { uploadCreditReward: true },
    }),
    prisma.paper.count({
      where: {
        uploadedById: userDoc.id,
        paperStatus: { in: ["not-downloaded", "downloaded"] },
        pdfPath: { not: null },
      },
    }),
    prisma.paper.count({
      where: {
        requestedById: userDoc.id,
        paperStatus: { in: ["not-downloaded", "downloaded", "pending", "rejected"] },
      },
    }),
    prisma.userRating.findMany({
      where: { userId: userDoc.id, paperId: { not: null } },
      distinct: ["paperId"],
      select: { paperId: true },
    }),
  ]);
  const uploadCreditReward = uploadAggregate._sum.uploadCreditReward ?? 0;
  const stats = {
    points: Math.max(0, uploadCreditReward + ratedPapers.length * 5 - userDoc.penaltyPoints),
    uploadCreditReward,
    uploadedPdfs,
    requestedPapers,
    ratingsGiven: ratedPapers.length,
    penaltyPoints: userDoc.penaltyPoints,
  };

  const myProfile = await prisma.academicProfile.findUnique({
    where: { userId: userDoc.id },
    select: { avatarStorageKey: true, avatarUpdatedAt: true, profileVisibility: true },
  });

  res.json({
    success: true,
    data: {
      rank,
      user: {
        id: publicDatabaseId(userDoc),
        name: userDoc.fullName,
        university: userDoc.institution ?? "",
        role: userDoc.academicProfileType ?? (userDoc.role === "student" || userDoc.role === "researcher" || userDoc.role === "lecturer" ? userDoc.role : undefined),
        avatarUrl: resolveCanonicalAvatarUrl(userDoc, myProfile, { isSelf: true }) ?? null,
      },
      stats,
    },
  });
});

/**
 * GET /auth/rankings?limit=20 — Legacy simple endpoint (kept for backwards compat).
 * @deprecated Use /auth/rankings/top instead.
 */
authRouter.get("/rankings", optionalAuth, async (req: Request, res: Response) => {
  if (!req.user && Number(req.query.page) > 1) throw AppError.unauthorized("Sign in to see the full rankings");
  const limit = Math.min(req.user ? 50 : rankingPreviewSize, Math.max(1, Number(req.query.limit) || 20));
  const users = await getPrisma().user.findMany({
    where: RANKED_USERS_WHERE,
    select: {
      id: true, legacyMongoId: true, fullName: true, institution: true, points: true,
      credits: true, role: true, academicProfileType: true, avatarUrl: true,
    },
    orderBy: RANKING_ORDER_BY,
    take: limit,
  });
  const avatarById = await resolveCanonicalAvatarMap(users, { viewerId: req.user?.sub });

  const data = users.map((u, i) => ({
    rank: i + 1,
    id: publicDatabaseId(u),
    name: u.fullName,
    university: u.institution ?? "",
    role: u.academicProfileType ?? (u.role === "student" || u.role === "researcher" || u.role === "lecturer" ? u.role : undefined),
    points: u.points ?? 0,
    credits: u.credits ?? 0,
    avatarUrl: avatarById.get(u.id) ?? null,
  }));

  res.json({ success: true, data });
});
