import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { authService, type GoogleIdentity } from "../auth.service.js";
import { authMailService } from "../auth-mail.service.js";
import { tokenService } from "../token.service.js";
import { academicProfileService } from "../../academic-profiles/academic-profile.service.js";
import { institutionalEmailVerificationService as institutional } from "../../academic-profiles/institutional-email-verification.service.js";
import { academicEmailDelivery } from "../../academic-profiles/academic-email.service.js";
import { recognisedInstitutionForUser, verifiedInstitutionalIdentity } from "../../academic-profiles/institutional-identity.service.js";
import { projectService } from "../../projects/project.service.js";
import { projectMentorshipService } from "../../projects/project-mentorship.service.js";
import { assertPeerReviewer } from "../../reviews/peer-review-access.js";
import { capabilityService } from "../../authorization/capability.service.js";
import { env } from "../../../config/env.js";
import { provenMailboxEmails, googleMailboxEvidenceTypes } from "../../identity/email-ownership.service.js";

const enabled = process.env.UNIFIED_IDENTITY_INTEGRATION === "1";
if (enabled && (!new URL(env.DATABASE_URL!).pathname.endsWith("_test") || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(env.DATABASE_URL!).hostname))) throw new Error("An isolated local test database is required.");
describe.skipIf(!enabled).sequential("unified authentication and academic identity", () => {
  const db = getPrisma(), marker = randomUUID().replaceAll("-", "");
  const password = "IndependentMailboxPassword123";
  const mail = vi.spyOn(authMailService, "sendEmailVerification").mockResolvedValue(true);
  const reset = vi.spyOn(authMailService, "sendPasswordReset").mockResolvedValue(true);
  const otp = vi.spyOn(academicEmailDelivery, "sendVerificationCode").mockResolvedValue(undefined);
  let hostId: string, otherId: string;
  const otherDomain = `unified-${marker}.edu`;
  const identity = (name: string, patch: Partial<GoogleIdentity> = {}): GoogleIdentity => ({ subject: `unified-${name}-${randomUUID()}`, email: `${name}-${randomUUID()}@gmail.com`, emailVerified: true, name: "Identity fixture", ...patch });
  async function passwordAccount(name = "student", domain = "gmail.com") {
    const email = `${name}-${randomUUID()}@${domain}`;
    const session = await authService.register({ email, fullName: "Academic member", password });
    const token = mail.mock.calls.findLast(call => call[0] === email)![1];
    await authService.verifyEmail(token, session.user.id);
    return { ...session, user: await authService.me(session.user.id), email };
  }
  async function onboard(id: string, role: "STUDENT" | "RESEARCHER" | "LECTURER" = "STUDENT", institutionId = hostId) {
    return authService.updateAcademicProfile(id, { academicRole: role, institutionId, researchAreas: ["Computer Science"], ...(role === "STUDENT" ? { programName: "Software Engineering" } : { positionTitle: role === "LECTURER" ? "Lecturer" : "Researcher" }) });
  }
  beforeAll(async () => {
    hostId = (await db.institution.findUniqueOrThrow({ where: { slug: "fpt-university" } })).id;
    otherId = (await db.institution.create({ data: { name: `Independent university ${marker}`, slug: `unified-${marker}`, status: "ACTIVE", isActive: true } })).id;
    await db.institutionDomain.create({ data: { institutionId: otherId, domain: otherDomain, type: "BOTH", trusted: true, status: "ACTIVE", verificationMethod: "INSTITUTIONAL_EMAIL" } });
  });
  afterAll(() => { vi.restoreAllMocks(); });

  it("uses Gmail without OTP, keeps profile self-declared and permits ordinary project work", async () => {
    const google = identity("gmail");
    const before = mail.mock.calls.length;
    const session = await authService.googleLogin(google);
    expect(session.user.emailVerifiedAt).toBeTruthy();
    expect(mail.mock.calls.length).toBe(before);
    const profile = await onboard(session.user.id);
    expect(profile.onboarding?.completed).toBe(true);
    expect(profile.capabilities).toContain("CREATE_RESEARCH_PROJECT");
    expect(profile.capabilities).not.toContain("MENTOR_PROJECT");
    expect((await academicProfileService.getMine(profile.id)).affiliation.affiliationVerificationStatus).toBe("NOT_SUBMITTED");
    expect(await db.verificationEvidence.count({ where: { userId: profile.id, verificationType: "POSITION" } })).toBe(0);
    expect((await projectService.createProject({ title: "Personal email research" }, profile.id)).title).toBe("Personal email research");
    await expect(assertPeerReviewer(profile.id)).rejects.toMatchObject({ statusCode: 403 });
  });

  it.each([undefined, "other.edu", "fpt.edu.vn.", "https://fpt.edu.vn"])("cannot establish FPT mailbox ownership through Google hd=%s or later onboarding", async hostedDomain => {
    const google = identity("weak", { email: `weak-${randomUUID()}@fpt.edu.vn`, hostedDomain });
    const session = await authService.googleLogin(google);
    expect(session.user.emailVerifiedAt).toBeUndefined();
    expect(session.user.capabilities).toEqual([]);
    expect(session.user.hasApprovedInstitutionalEmail).toBe(false);
    expect(await recognisedInstitutionForUser(session.user.id)).toBeNull();
    expect((await authService.academicOnboardingOptions({}, session.user.id)).recognizedInstitution).toBeUndefined();
    await expect(onboard(session.user.id)).rejects.toMatchObject({ statusCode: 403 });
    const token = mail.mock.calls.findLast(call => call[0] === google.email)![1];
    await authService.verifyEmail(token, session.user.id);
    const verified = await onboard(session.user.id);
    expect(verified.capabilities).toContain("CREATE_RESEARCH_PROJECT");
    expect((await recognisedInstitutionForUser(verified.id))?.id).toBe(hostId);
  });

  it("recognizes trusted Workspace while keeping a user-corrected institution independent", async () => {
    const google = identity("workspace", { email: `workspace-${randomUUID()}@fpt.edu.vn`, hostedDomain: "fpt.edu.vn" });
    const session = await authService.googleLogin(google);
    expect((await recognisedInstitutionForUser(session.user.id))?.id).toBe(hostId);
    await onboard(session.user.id, "STUDENT", otherId);
    await authService.googleLogin(google);
    const profile = await academicProfileService.getMine(session.user.id);
    expect(profile.affiliation.institutionId).toBe(otherId);
    expect(profile.affiliation.affiliationVerificationStatus).toBe("NOT_SUBMITTED");
    expect(profile.institutionalEmailVerification?.institutionId).toBe(hostId);
    expect(profile.verificationEvidence.some(e => e.type.startsWith("MAILBOX_"))).toBe(false);
    const publicProfile = JSON.stringify(await academicProfileService.getPublic(session.user.id));
    expect(publicProfile).not.toContain(google.email);
    expect(publicProfile).not.toContain("MAILBOX_");
  });

  it("revokes only subject-bound Google proof when claims weaken, preserving independent mailbox confirmation", async () => {
    const google = identity("downgrade", { email: `downgrade-${randomUUID()}@fpt.edu.vn`, hostedDomain: "fpt.edu.vn" });
    const session = await authService.googleLogin(google);
    expect((await provenMailboxEmails(session.user.id)).has(google.email)).toBe(true);
    const weakened = await authService.googleLogin({ ...google, hostedDomain: undefined });
    expect(weakened.user.requiresEmailReverification).toBe(true);
    expect(await recognisedInstitutionForUser(session.user.id)).toBeNull();
    const profileId = (await db.academicProfile.findUniqueOrThrow({ where: { userId: session.user.id } })).id;
    expect(await db.academicVerificationEvidence.count({ where: { profileId, type: { in: googleMailboxEvidenceTypes(google.subject) }, status: "REJECTED" } })).toBe(1);
    await authService.resendEmailVerification(google.email, { authenticatedUserId: session.user.id });
    await authService.verifyEmail(mail.mock.calls.findLast(call => call[0] === google.email)![1], session.user.id);
    const returned = await authService.googleLogin({ ...google, hostedDomain: "other.edu" });
    expect(returned.user.requiresEmailReverification).toBe(false);
    expect((await recognisedInstitutionForUser(session.user.id))?.id).toBe(hostId);
  });

  it("does not activate a pre-bound weak Google account from an anonymous mailbox link and allows independent recovery", async () => {
    const google = identity("prebound", { email: `prebound-${randomUUID()}@fpt.edu.vn` });
    const session = await authService.googleLogin(google);
    const token = mail.mock.calls.findLast(call => call[0] === google.email)![1];
    await expect(authService.verifyEmail(token)).rejects.toMatchObject({ code: "EMAIL_VERIFICATION_LOGIN_REQUIRED" });
    const other = await passwordAccount("wrong-actor");
    await expect(authService.verifyEmail(token, other.user.id)).rejects.toMatchObject({ code: "EMAIL_VERIFICATION_LOGIN_REQUIRED" });
    expect((await authService.me(session.user.id)).emailVerifiedAt).toBeUndefined();
    await authService.forgotPassword(google.email);
    const resetToken = reset.mock.calls.findLast(call => call[0] === google.email)![2];
    await authService.resetPassword({ token: resetToken, newPassword: password });
    expect((await authService.login({ email: google.email, password })).user.id).toBe(session.user.id);
    expect(await db.oAuthAccount.count({ where: { userId: session.user.id, provider: "GOOGLE" } })).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: session.user.id } })).googleId).toBeNull();
    await expect(authService.googleLogin(google)).rejects.toMatchObject({ code: "GOOGLE_LINK_REQUIRED" });
  });

  it("gives indistinguishable pending status for reserved optional emails without changing their owner", async () => {
    const owner = await passwordAccount("email-owner", otherDomain);
    const requester = await passwordAccount("email-requester");
    await onboard(requester.user.id);
    const before = otp.mock.calls.length;
    const result = await institutional.requestChallenge(requester.user.id, owner.email);
    expect(result).toHaveProperty("expiresAt");
    expect(otp.mock.calls.length).toBe(before);
    expect(await institutional.status(requester.user.id)).toMatchObject({ email: owner.email, pending: true, verified: false, trustedInstitution: true });
    await expect(institutional.verifyChallenge(requester.user.id, "123456", owner.email)).rejects.toMatchObject({ statusCode: 400 });
    await institutional.remove(requester.user.id);
    expect((await db.userEmail.findUniqueOrThrow({ where: { normalizedEmail: owner.email } })).userId).toBe(owner.user.id);
  });

  it.each([true, false])("does not auto-link an unfamiliar subject to an existing account (verified=%s)", async verified => {
    const email = `existing-${randomUUID()}@gmail.com`;
    const session = await authService.register({ email, fullName: "Original owner", password });
    if (verified) await authService.verifyEmail(mail.mock.calls.findLast(call => call[0] === email)![1]);
    const before = await db.user.findUniqueOrThrow({ where: { id: session.user.id } });
    await expect(authService.googleLogin(identity("intruder", { email }))).rejects.toMatchObject({ code: "GOOGLE_LINK_REQUIRED" });
    expect(await db.user.findUnique({ where: { id: before.id } })).toMatchObject({ passwordHash: before.passwordHash, googleId: null, email: before.email });
    expect(await db.oAuthAccount.count({ where: { userId: before.id } })).toBe(0);
  });

  it("requires password confirmation and a live authenticated session before Google linking", async () => {
    const owner = await passwordAccount();
    const google = identity("link", { email: owner.email });
    await expect(authService.authorizeGoogleLink(owner.user.id, "WrongPassword123")).rejects.toMatchObject({ code: "GOOGLE_LINK_REAUTH_REQUIRED" });
    await authService.authorizeGoogleLink(owner.user.id, password);
    await expect(authService.linkGoogleIdentity(owner.user.id, randomUUID(), google)).rejects.toMatchObject({ statusCode: 401 });
    const sessionId = tokenService.verifyAccessToken(owner.tokens.accessToken).sessionId;
    const linked = await authService.linkGoogleIdentity(owner.user.id, sessionId, google);
    expect(linked.user.id).toBe(owner.user.id);
    expect(linked.user.authProviders).toEqual({ google: true, password: true });
    expect((await authService.googleLogin(google)).user.id).toBe(owner.user.id);
    expect((await authService.login({ email: owner.email, password })).user.id).toBe(owner.user.id);
  });

  it("keeps canonical Google subjects on email change without claiming another account's primary email", async () => {
    const google = identity("canonical");
    const session = await authService.googleLogin(google);
    const other = await passwordAccount("different");
    const returned = await authService.googleLogin({ ...google, email: other.email, name: "Provider changed name" });
    expect(returned.user.id).toBe(session.user.id);
    expect(returned.user.email).toBe(google.email);
    expect(returned.user.fullName).toBe(session.user.fullName);
    expect((await db.userEmail.findUniqueOrThrow({ where: { normalizedEmail: other.email } })).userId).toBe(other.user.id);
  });

  it("preserves a legacy Google subject without inventing historical Workspace proof", async () => {
    const google = identity("legacy", { email: `legacy-${randomUUID()}@fpt.edu.vn` });
    const user = await db.user.create({ data: { email: google.email, fullName: "Historical user", googleId: google.subject, emailVerifiedAt: new Date() } });
    const session = await authService.googleLogin(google);
    expect(session.user.id).toBe(user.id);
    expect(session.user.emailVerifiedAt).toBeTruthy();
    expect(session.user.capabilities).toContain("BASIC_RESEARCH");
    expect(session.user.requiresEmailReverification).toBe(true);
    expect(await recognisedInstitutionForUser(user.id)).toBeNull();
    expect(await verifiedInstitutionalIdentity(user.id, hostId)).toBeNull();
  });

  it("requires targeted legacy mailbox re-verification before discovery and formal capabilities, then reuses existing Lecturer approval", async () => {
    const google = identity("legacy-lecturer", { email: `legacy-lecturer-${randomUUID()}@fpt.edu.vn` });
    const fullName = `Legacy verification ${marker}`;
    const user = await db.user.create({ data: { email: google.email, fullName, institution: "FPT University", googleId: google.subject, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
    await db.academicProfile.create({ data: { userId: user.id, academicRole: "LECTURER", primaryPosition: "LECTURER", positionTitle: "Lecturer", roleVerificationStatus: "VERIFIED", positionStatus: "VERIFIED", profileVisibility: "PUBLIC", showInResearcherSearch: true, allowCollaborationRequests: true, supportAvailability: { enabled: true } } });
    await db.affiliation.create({ data: { userId: user.id, institutionId: hostId, institutionName: "FPT University", isPrimary: true, isCurrent: true, verificationStatus: "VERIFIED", verificationMethod: "MANUAL_REVIEW", verificationSource: "ADMIN", positionStatus: "VERIFIED", verifiedAt: new Date() } });
    const owner = await passwordAccount("discovery-owner");
    await onboard(owner.user.id);
    const before = await authService.googleLogin(google);
    expect(before.user.requiresEmailReverification).toBe(true);
    expect(before.user.capabilities).toContain("CREATE_RESEARCH_PROJECT");
    expect(before.user.capabilities).not.toContain("MENTOR_PROJECT");
    expect((await academicProfileService.getMine(user.id)).supportAvailability.enabled).toBe(false);
    await expect(assertPeerReviewer(user.id)).rejects.toMatchObject({ statusCode: 403 });
    expect((await projectMentorshipService.availableMentors(owner.user.id, { q: fullName })).items).toEqual([]);
    const project = await projectService.createProject({ title: "Preserved legacy research" }, user.id);
    const invitedProject = await projectService.createProject({ title: "Email-addressed invitation" }, owner.user.id);
    const invitation = await db.projectInvitation.create({ data: { projectId: invitedProject._id, invitedById: owner.user.id, email: user.email, invitedUserId: user.id, expiresAt: new Date(Date.now() + 3600_000) } });
    expect(await projectService.listMyInvitations(user.id)).toEqual([]);
    await expect(projectService.respondToInvitation(invitedProject._id, invitation.id, user.id, "ACCEPTED")).rejects.toMatchObject({ statusCode: 403 });
    const result = await authService.resendEmailVerification(user.email, { authenticatedUserId: user.id });
    expect(result.delivery).toBe("SENT");
    const token = mail.mock.calls.findLast(call => call[0] === user.email)![1];
    await authService.verifyEmail(token, user.id);
    const after = await authService.me(user.id);
    expect(after.id).toBe(before.user.id);
    expect(after.requiresEmailReverification).toBe(false);
    expect(after.capabilities).toContain("MENTOR_PROJECT");
    expect((await projectService.listMyInvitations(user.id)).map(item => item.id)).toContain(invitation.id);
    await projectService.respondToInvitation(invitedProject._id, invitation.id, user.id, "ACCEPTED");
    expect((await academicProfileService.getMine(user.id)).supportAvailability.enabled).toBe(true);
    await assertPeerReviewer(user.id);
    expect((await projectMentorshipService.availableMentors(owner.user.id, { q: fullName })).items.map(item => item._id)).toContain(user.id);
    expect(await db.project.findUnique({ where: { id: project._id } })).not.toBeNull();
    expect(await db.verificationEvidence.count({ where: { userId: user.id, verificationType: "POSITION", status: "PENDING" } })).toBe(0);
  });

  it("handles concurrent linking and secondary-email conflicts without merging accounts", async () => {
    const a = await passwordAccount("concurrent-a"), b = await passwordAccount("concurrent-b");
    const google = identity("new-google");
    const results = await Promise.allSettled([a,b].map(owner => authService.linkGoogleIdentity(owner.user.id, tokenService.verifyAccessToken(owner.tokens.accessToken).sessionId, google)));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await db.oAuthAccount.count({ where: { provider: "GOOGLE", providerAccountId: google.subject } })).toBe(1);
    const reserved = `reserved-${randomUUID()}@gmail.com`;
    await db.userEmail.create({ data: { userId: a.user.id, normalizedEmail: reserved, purpose: "INSTITUTIONAL" } });
    await expect(authService.googleLogin(identity("secondary", { email: reserved }))).rejects.toMatchObject({ code: "GOOGLE_LINK_REQUIRED" });
  });

  it("lets a student verify a different institution email without changing login identity or selected education", async () => {
    const owner = await passwordAccount();
    await onboard(owner.user.id);
    const email = `optional-${randomUUID()}@${otherDomain}`;
    await institutional.requestChallenge(owner.user.id, email);
    await expect(institutional.verifyChallenge(owner.user.id, "not-a-code", email)).rejects.toMatchObject({ statusCode: 400 });
    const code = otp.mock.calls.findLast(call => call[0].email === email)![0].code;
    const status = await institutional.verifyChallenge(owner.user.id, code, email);
    expect(status).toMatchObject({ verified: true, institutionId: otherId, selectedInstitutionId: hostId, matchesSelectedInstitution: false });
    const profile = await academicProfileService.getMine(owner.user.id);
    expect(profile.affiliation.institutionId).toBe(hostId);
    expect(profile.affiliation.affiliationVerificationStatus).toBe("NOT_SUBMITTED");
    expect(profile.institutionalEmailVerification?.institutionId).toBe(otherId);
    expect((await authService.me(owner.user.id)).email).toBe(owner.email);
    await expect(authService.login({ email, password })).rejects.toMatchObject({ statusCode: 401 });
    await authService.forgotPassword(email);
    expect(reset.mock.calls.some(call => call[0] === email)).toBe(false);
    await expect(institutional.verifyChallenge(owner.user.id, code, email)).rejects.toMatchObject({ statusCode: 400 });
    expect((await institutional.remove(owner.user.id)).verified).toBe(false);
    expect((await authService.login({ email: owner.email, password })).user.id).toBe(owner.user.id);
  });

  it("does not promote role, ORCID or institution declarations to formal review capabilities", async () => {
    const owner = await passwordAccount("lecturer");
    await onboard(owner.user.id, "LECTURER");
    await academicProfileService.updateMine(owner.user.id, { externalIdentities: [{ provider: "ORCID", externalId: "0009-0006-3894-907X" }] });
    expect(await capabilityService.list(owner.user.id)).not.toContain("MENTOR_PROJECT");
    expect(await db.verificationEvidence.count({ where: { userId: owner.user.id, verificationType: "POSITION", status: "PENDING" } })).toBe(0);
    await expect(assertPeerReviewer(owner.user.id)).rejects.toMatchObject({ statusCode: 403 });
  });
});
