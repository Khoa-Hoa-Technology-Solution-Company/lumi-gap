import { assessLecturerApproval } from "./lecturer-approval.policy.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { mountOrcidOauthRoutes } from "./orcid-oauth.routes.js";
import { Router } from "express";
import { createRateLimiter } from "../../common/middleware/rate-limit.js";
import { optionalAuth, requireAuth, requireVerifiedAuth, requireSystemRole } from "../../common/middleware/auth.js";
import { validate } from "../../common/middleware/validate.js";
import { uploadProfileAvatar, uploadProfileCover } from "../../common/middleware/upload.js";
import { academicProfileController } from "./academic-profile.controller.js";
import { uploadPositionEvidence, uploadStagedVerificationEvidence } from "../../common/middleware/upload.js";
import {
  PublicProfileParamsSchema,
  PublicForumActivityQuerySchema,
  LecturerListQuerySchema,
  UpdateAcademicProfileDetailsSchema,
  VerificationDecisionParamsSchema,
  VerificationDecisionSchema,
  RevokeVerificationSchema,
  ReviewClaimSchema,
  VerificationListQuerySchema,
  VerificationRequestSchema,
  InstitutionalEmailChallengeSchema,
  InstitutionalEmailVerifySchema,
  AcademicIdentityLinkParamsSchema,
  CreateAcademicIdentityLinkSchema,
  UpdateAcademicIdentityLinkSchema,
  PublicHandleParamsSchema,
  UpdatePublicHandleSchema,
  FeaturedWorkOptionsQuerySchema,
  EvidenceUploadSchema,
  VerificationStatusQuerySchema,
} from "./dto/academic-profile.schema.js";

const verificationRequestLimiter = createRateLimiter("academic-profiles:verificationRequestLimiter", {
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many verification requests. Please try again later." },
});
const evidenceUploadLimiter = createRateLimiter("academic-profiles:evidenceUploadLimiter", { windowMs: 60 * 60 * 1000, limit: 20, keyGenerator: req => req.user!.sub, standardHeaders: "draft-7", legacyHeaders: false });

const emailChallengeLimiter = createRateLimiter("academic-profiles:emailChallengeLimiter", {
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many email verification requests. Please try again later." },
});

const emailVerifyLimiter = createRateLimiter("academic-profiles:emailVerifyLimiter", {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many verification attempts. Please try again later." },
});

const publicHandleLimiter = createRateLimiter("academic-profiles:publicHandleLimiter", {
  windowMs: 24 * 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many public URL changes. Please try again tomorrow." },
});

const coverUploadLimiter = createRateLimiter("academic-profiles:coverUploadLimiter", {
  windowMs: 24 * 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many cover uploads. Please try again tomorrow." },
});

const avatarUploadLimiter = createRateLimiter("academic-profiles:avatarUploadLimiter", {
  windowMs: 24 * 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.user!.sub,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Too many profile photo uploads. Please try again tomorrow." },
});

export const academicProfileRouter: Router = Router();
mountOrcidOauthRoutes(academicProfileRouter);
academicProfileRouter.get("/me", requireVerifiedAuth, academicProfileController.mine);
academicProfileRouter.get("/me/featured-work-options", requireVerifiedAuth, validate(FeaturedWorkOptionsQuerySchema, "query"), academicProfileController.featuredWorkOptions);
academicProfileRouter.patch("/me", requireVerifiedAuth, validate(UpdateAcademicProfileDetailsSchema), academicProfileController.updateMine);
academicProfileRouter.get("/me/academic-identities", requireVerifiedAuth, academicProfileController.listAcademicIdentities);
academicProfileRouter.post("/me/academic-identities", requireVerifiedAuth, validate(CreateAcademicIdentityLinkSchema), academicProfileController.createAcademicIdentity);
academicProfileRouter.patch("/me/academic-identities/:identityId", requireVerifiedAuth, validate(AcademicIdentityLinkParamsSchema, "params"), validate(UpdateAcademicIdentityLinkSchema), academicProfileController.updateAcademicIdentity);
academicProfileRouter.delete("/me/academic-identities/:identityId", requireVerifiedAuth, validate(AcademicIdentityLinkParamsSchema, "params"), academicProfileController.deleteAcademicIdentity);
academicProfileRouter.patch("/me/public-handle", requireVerifiedAuth, publicHandleLimiter, validate(UpdatePublicHandleSchema), academicProfileController.setPublicHandle);
academicProfileRouter.post("/me/avatar", requireVerifiedAuth, avatarUploadLimiter, uploadProfileAvatar, academicProfileController.uploadAvatar);
academicProfileRouter.delete("/me/avatar", requireVerifiedAuth, academicProfileController.removeAvatar);
academicProfileRouter.post("/me/cover", requireVerifiedAuth, coverUploadLimiter, uploadProfileCover, academicProfileController.uploadCover);
academicProfileRouter.delete("/me/cover", requireVerifiedAuth, academicProfileController.removeCover);
academicProfileRouter.get("/me/verification-status", requireVerifiedAuth, validate(VerificationStatusQuerySchema, "query"), academicProfileController.verificationStatus);
academicProfileRouter.get("/me/verification-requests/:requestId/evidence", requireVerifiedAuth, validate(VerificationDecisionParamsSchema, "params"), academicProfileController.ownVerificationEvidenceFile);
academicProfileRouter.post("/me/verification-evidence", requireVerifiedAuth, evidenceUploadLimiter, uploadStagedVerificationEvidence, validate(EvidenceUploadSchema), academicProfileController.stageVerificationEvidence);
academicProfileRouter.get("/me/institutional-email/status", requireVerifiedAuth, academicProfileController.institutionalEmailStatus);
academicProfileRouter.delete("/me/institutional-email", requireVerifiedAuth, emailVerifyLimiter, academicProfileController.removeInstitutionalEmail);
academicProfileRouter.post(
  "/me/institutional-email/challenge",
  requireVerifiedAuth,
  emailChallengeLimiter,
  validate(InstitutionalEmailChallengeSchema),
  academicProfileController.requestInstitutionalEmailChallenge,
);
academicProfileRouter.post(
  "/me/institutional-email/verify",
  requireVerifiedAuth,
  emailVerifyLimiter,
  validate(InstitutionalEmailVerifySchema),
  academicProfileController.verifyInstitutionalEmail,
);
academicProfileRouter.post("/me/verification-request", requireVerifiedAuth, verificationRequestLimiter, uploadPositionEvidence, validate(VerificationRequestSchema), academicProfileController.requestVerification);
academicProfileRouter.get("/lecturers", validate(LecturerListQuerySchema, "query"), academicProfileController.listLecturers);
academicProfileRouter.get("/by-handle/:handle", optionalAuth, validate(PublicHandleParamsSchema, "params"), academicProfileController.publicProfileByHandle);
academicProfileRouter.get("/:userId/avatar", optionalAuth, validate(PublicProfileParamsSchema, "params"), academicProfileController.publicAvatar);
academicProfileRouter.get("/:userId/cover", optionalAuth, validate(PublicProfileParamsSchema, "params"), academicProfileController.publicCover);
academicProfileRouter.get("/:userId/summary", optionalAuth, validate(PublicProfileParamsSchema, "params"), academicProfileController.compactProfile);
academicProfileRouter.get("/:userId/forum-activity", optionalAuth, validate(PublicProfileParamsSchema, "params"), validate(PublicForumActivityQuerySchema, "query"), academicProfileController.forumActivity);
academicProfileRouter.get("/:userId", optionalAuth, validate(PublicProfileParamsSchema, "params"), academicProfileController.publicProfile);

export const academicProfileAdminRouter: Router = Router();
academicProfileAdminRouter.use(requireAuth, requireSystemRole("ADMIN"));
academicProfileAdminRouter.get("/academic-verifications", validate(VerificationListQuerySchema, "query"), academicProfileController.listVerificationRequests);
academicProfileAdminRouter.get(
  "/academic-verifications/:requestId",
  validate(VerificationDecisionParamsSchema, "params"),
  academicProfileController.verificationDetails,
);
academicProfileAdminRouter.get(
  "/academic-verifications/:requestId/evidence",
  validate(VerificationDecisionParamsSchema, "params"),
  academicProfileController.verificationEvidenceFile,
);
academicProfileAdminRouter.patch(
  "/academic-verifications/:requestId",
  validate(VerificationDecisionParamsSchema, "params"),
  validate(VerificationDecisionSchema),
  academicProfileController.decideVerification,
);
academicProfileAdminRouter.post(
  "/academic-verifications/:requestId/revoke",
  validate(VerificationDecisionParamsSchema, "params"),
  validate(RevokeVerificationSchema),
  academicProfileController.revokeVerification,
);

academicProfileAdminRouter.post(
  "/academic-verifications/:requestId/review-claim",
  validate(VerificationDecisionParamsSchema, "params"),
  validate(ReviewClaimSchema),
  academicProfileController.claimVerificationReview,
);
academicProfileAdminRouter.delete(
  "/academic-verifications/:requestId/review-claim",
  validate(VerificationDecisionParamsSchema, "params"),
  academicProfileController.releaseVerificationReview,
);

academicProfileAdminRouter.post("/academic-verifications/:requestId/assessment", validate(VerificationDecisionParamsSchema, "params"), validate(VerificationDecisionSchema), async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ success: true, data: await assessLecturerApproval(getPrisma(), req.params.requestId as string, req.body, req.user!.sub) });
});
