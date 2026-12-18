import path from "node:path";
import { z } from "zod";

import type { Request, Response } from "express";
import { FeaturedWorkOptionsQuerySchema, LecturerListQuerySchema, PublicForumActivityQuerySchema, VerificationListQuerySchema } from "./dto/academic-profile.schema.js";
import { featuredWorkOptions } from "./academic-featured-works.service.js";
import { publicForumActivity } from "./academic-forum-activity.service.js";
import { academicProfileService } from "./academic-profile.service.js";
import { institutionalEmailVerificationService } from "./institutional-email-verification.service.js";
import { stageLecturerEvidence } from "./verification-evidence-upload.service.js";
import { VerificationStatusQuerySchema } from "./dto/academic-profile.schema.js";
import { academicProfileCoverService } from "./academic-profile-cover.service.js";
import { academicProfileAvatarService } from "./academic-profile-avatar.service.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { academicIdentityService } from "./academic-identity.service.js";
import { auditService } from "../audit/audit.service.js";

const portfolioPage = z.coerce.number().int().min(1).max(10000).default(1);
function profileCachePolicy(res: Response) {
  res.setHeader("Cache-Control", "private, no-store");
  res.vary("Authorization");
}

export const academicProfileController = {
  async featuredWorkOptions(req: Request, res: Response) {
    const { kind, q } = FeaturedWorkOptionsQuerySchema.parse(req.query);
    res.json({ success: true, data: await featuredWorkOptions(req.user!.sub, kind, q) });
  },
  async mine(req: Request, res: Response) {
    profileCachePolicy(res);
    res.json({ success: true, data: await academicProfileService.getMine(req.user!.sub, portfolioPage.parse(req.query.portfolioPage)) });
  },
  async updateMine(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileService.updateMine(req.user!.sub, req.body) });
  },
  async listAcademicIdentities(req: Request, res: Response) {
    res.json({ success: true, data: await academicIdentityService.list(req.user!.sub) });
  },
  async createAcademicIdentity(req: Request, res: Response) {
    res.status(201).json({ success: true, data: await academicIdentityService.create(req.user!.sub, req.body) });
  },
  async updateAcademicIdentity(req: Request, res: Response) {
    res.json({ success: true, data: await academicIdentityService.update(req.user!.sub, req.params.identityId as string, req.body) });
  },
  async deleteAcademicIdentity(req: Request, res: Response) {
    await academicIdentityService.remove(req.user!.sub, req.params.identityId as string);
    res.status(204).send();
  },
  async publicProfile(req: Request, res: Response) {
    profileCachePolicy(res);
    const preview = req.query.preview === "public" ? "public" : undefined;
    res.json({ success: true, data: await academicProfileService.getPublic(req.params.userId as string, req.user?.sub, { preview, portfolioPage: portfolioPage.parse(req.query.portfolioPage) }) });
  },
  async forumActivity(req: Request, res: Response) {
    const { filter, page } = PublicForumActivityQuerySchema.parse(req.query);
    res.json({ success: true, data: await publicForumActivity(req.params.userId as string, filter, page, req.user?.sub, req.user?.role) });
  },
  async publicProfileByHandle(req: Request, res: Response) {
    profileCachePolicy(res);
    const preview = req.query.preview === "public" ? "public" : undefined;
    res.json({ success: true, data: await academicProfileService.getPublicByHandle(req.params.handle as string, req.user?.sub, { preview, portfolioPage: portfolioPage.parse(req.query.portfolioPage) }) });
  },
  async setPublicHandle(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileService.setPublicHandle(req.user!.sub, req.body.handle) });
  },
  async uploadCover(req: Request, res: Response) {
    const file = (req as Request & { file?: { buffer: Buffer } }).file;
    if (!file) throw AppError.badRequest("Choose a cover image first");
    res.json({ success: true, data: await academicProfileCoverService.upload(req.user!.sub, file.buffer) });
  },
  async uploadAvatar(req: Request, res: Response) {
    const file = (req as Request & { file?: { buffer: Buffer } }).file;
    if (!file) throw AppError.badRequest("Choose a profile photo first");
    res.json({ success: true, data: await academicProfileAvatarService.upload(req.user!.sub, file.buffer) });
  },
  async removeAvatar(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileAvatarService.remove(req.user!.sub) });
  },
  async publicAvatar(req: Request, res: Response) {
    const location = await academicProfileAvatarService.publicLocation(req.params.userId as string, req.user?.sub);
    res.setHeader("Cache-Control", "private, no-store");
    if (location.kind === "redirect") {
      res.redirect(302, location.url);
      return;
    }
    res.type("webp").sendFile(path.basename(location.path), { root: path.dirname(location.path) });
  },
  async removeCover(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileCoverService.remove(req.user!.sub) });
  },
  async publicCover(req: Request, res: Response) {
    const location = await academicProfileCoverService.publicLocation(req.params.userId as string, req.user?.sub);
    res.setHeader("Cache-Control", "private, no-store");
    if (location.kind === "redirect") {
      res.redirect(302, location.url);
      return;
    }
    res.type("webp").sendFile(path.basename(location.path), { root: path.dirname(location.path) });
  },
  async compactProfile(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileService.getCompact(req.params.userId as string, req.user?.sub) });
  },
  async listLecturers(req: Request, res: Response) {
    const query = LecturerListQuerySchema.parse(req.query);
    const result = await academicProfileService.listLecturers(query);
    res.json({ success: true, ...result });
  },
  async requestVerification(req: Request, res: Response) {
    const files = (req as Request & { files?: Record<string, Array<{ buffer: Buffer; originalname: string; mimetype: string; size: number }>> }).files;
    res.status(req.body.submissionKey ? 201 : 202).json({ success: true, data: await academicProfileService.requestVerification(req.user!.sub, req.body, files?.evidence?.[0], files?.additionalEvidence?.[0], files?.evidenceFiles) });
  },
  async stageVerificationEvidence(req: Request, res: Response) {
    res.status(201).json({ success: true, data: await stageLecturerEvidence(req.user!.sub, req.body.institutionId, (req as Request & { file?: { buffer: Buffer; originalname: string; mimetype: string; size: number } }).file) });
  },
  async verificationStatus(req: Request, res: Response) {
    const query = VerificationStatusQuerySchema.parse(req.query);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data: await academicProfileService.getVerificationStatus(req.user!.sub, query.submissionKey, query.requestId, query.page) });
  },
  async ownVerificationEvidenceFile(req: Request, res: Response) {
    const sourceId = typeof req.query.sourceId === "string" ? req.query.sourceId : undefined;
    const location = await academicProfileService.ownVerificationEvidenceFileLocation(req.params.requestId as string, req.user!.sub, sourceId);
    const bytes = location.kind === "remote" ? await location.read() : null;
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type(location.mimeType).setHeader("Content-Disposition", "attachment; filename=verification-evidence");
    await auditService.log("academic_profile.verification.evidence_accessed", { userId: req.user!.sub, targetTableName: "verification_evidence", targetRecordId: req.params.requestId as string });
    if (location.kind === "local") { res.sendFile(path.basename(location.path), { root: path.dirname(location.path) }); return; }
    res.send(bytes);
  },
  async institutionalEmailStatus(req: Request, res: Response) {
    res.json({ success: true, data: await institutionalEmailVerificationService.status(req.user!.sub) });
  },
  async removeInstitutionalEmail(req: Request, res: Response) {
    res.json({ success: true, data: await institutionalEmailVerificationService.remove(req.user!.sub) });
  },
  async requestInstitutionalEmailChallenge(req: Request, res: Response) {
    res.status(202).json({ success: true, data: await institutionalEmailVerificationService.requestChallenge(req.user!.sub, req.body.email) });
  },
  async verifyInstitutionalEmail(req: Request, res: Response) {
    const email = await institutionalEmailVerificationService.verifyChallenge(req.user!.sub, req.body.code, req.body.email);
    res.json({ success: true, data: email });
  },
  async listVerificationRequests(req: Request, res: Response) {
    const query = VerificationListQuerySchema.parse(req.query);
    const result = await academicProfileService.listVerificationRequests(
      query.status,
      query.page,
      query.pageSize,
      {
        search: query.search,
        verificationType: query.verificationType,
        sortOrder: query.sortOrder,
        viewerAdminId: req.user?.sub,
      },
    );
    res.json({ success: true, ...result });
  },
  async decideVerification(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileService.decideVerification(req.params.requestId as string, req.body, req.user!.sub) });
  },
  async revokeVerification(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileService.revokeVerification(req.params.requestId as string, req.body, req.user!.sub) });
  },
  async verificationDetails(req: Request, res: Response) {
    res.json({ success: true, data: await academicProfileService.getVerificationDetails(req.params.requestId as string, req.user?.sub) });
  },
  async claimVerificationReview(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data: await academicProfileService.claimVerificationReview(req.params.requestId as string, req.user!.sub, Boolean(req.body?.force)) });
  },
  async releaseVerificationReview(req: Request, res: Response) {
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data: await academicProfileService.releaseVerificationReview(req.params.requestId as string, req.user!.sub) });
  },
  async verificationEvidenceFile(req: Request, res: Response) {
    const adminId = req.user!.sub;
    const sourceId = typeof req.query.sourceId === "string" ? req.query.sourceId : undefined;
    const location = await academicProfileService.verificationEvidenceFileLocation(req.params.requestId as string, adminId, sourceId);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const extension = location.mimeType === "image/png" ? "png" : location.mimeType === "image/jpeg" ? "jpg" : "pdf";
    if (location.kind === "remote") {
      const bytes = await location.read();
      await auditService.log("academic_profile.verification.evidence_accessed", { userId: adminId, targetTableName: "verification_evidence", targetRecordId: req.params.requestId as string });
      res.type(location.mimeType).setHeader("Content-Disposition", `attachment; filename=verification-evidence.${extension}`);
      res.send(bytes);
      return;
    }
    res.type(location.mimeType).setHeader("Content-Disposition", `attachment; filename=position-evidence.${extension}`);
    await auditService.log("academic_profile.verification.evidence_accessed", { userId: adminId, targetTableName: "verification_evidence", targetRecordId: req.params.requestId as string });
    res.sendFile(path.basename(location.path), { root: path.dirname(location.path) });
  },
};
