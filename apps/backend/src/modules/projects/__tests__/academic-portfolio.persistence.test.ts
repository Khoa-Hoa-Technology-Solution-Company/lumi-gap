import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, expect as browserExpect } from "@playwright/test";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PublicProjectSettings } from "@trend/shared-types";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { disconnectPostgres, getPrisma } from "../../../infrastructure/database/prisma.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { academicProfileRouter } from "../../academic-profiles/academic-profile.routes.js";
import { classifyOrcidWork } from "../../academic-profiles/academic-portfolio.service.js";
import { authRouter } from "../../auth/auth.routes.js";
import { hashOpaqueToken, tokenService } from "../../auth/token.service.js";
import { projectRouter } from "../project.routes.js";
import { projectService } from "../project.service.js";
import { canonicalPublications } from "../public-research-project.js";
import { researchOutputService } from "../research-output.service.js";
import { researchPublicationOutcomeService } from "../research-publication-outcome.service.js";
import { workContributionsService } from "../work-contributions.service.js";
import { createWorkContributionSchema } from "../dto/project-contributions.schema.js";

vi.mock("../../../infrastructure/queue.js", () => {
  const queue = () => ({ add: vi.fn().mockResolvedValue({}), getJob: vi.fn().mockResolvedValue(null) });
  return {
    QUEUE_NAMES: {}, notificationQueue: queue(), aiJobsQueue: queue(), apiSyncQueue: queue(), openAlexIngestQueue: queue(),
    corpusValidationQueue: queue(), embeddingQueue: queue(), reportQueue: queue(), gapsQueue: queue(),
    taggingQueue: queue(), topicBackfillQueue: queue(), manuscriptCompileQueue: queue(), communitySummaryQueue: queue(),
    hasLiveJob: vi.fn().mockResolvedValue(false),
  };
});

describe("canonical academic work", () => {
  it("uses documented types and deduplicates aliases while preserving provenance", () => {
    const base = { title: "Same title", metadataVerification: "SELF_DECLARED" as const, type: "JOURNAL_ARTICLE" as const };
    const result = canonicalPublications([
      { ...base, id: "orcid:one", doi: "10.1234/shared", keys: ["openalex:W12345"], sources: ["ORCID"] },
      { ...base, id: "outcome:one", doi: "10.1234/shared", sources: ["LUMIGAP"] },
      { ...base, id: "work:one", keys: ["openalex:W12345"], sources: ["OPENALEX"] },
      { ...base, id: "work:two", doi: "10.1234/different", sources: ["ORCID"] },
    ]);
    expect(result).toHaveLength(2);
    expect(result.find(item => item.doi === "10.1234/shared")?.sources).toEqual(expect.arrayContaining(["ORCID", "LUMIGAP", "OPENALEX"]));
    expect(classifyOrcidWork("data-set", false)).toBe("DATASET");
    expect(classifyOrcidWork("journal-article", true)).toBe("PREPRINT");
    expect(classifyOrcidWork(null, false)).toBe("OTHER");
  });
});

const enabled = process.env.MENTOR_WORKSPACE_INTEGRATION === "1";
if (enabled && !/^codex_mentor_workspace_[a-f0-9]{12}_test$/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) {
  throw Error("Isolated academic portfolio database required");
}

const settings: PublicProjectSettings = { keywords: ["Study design"], objectives: ["Compare validated approaches"], questions: [], outcomes: "", showTeamCounts: true, outputs: [], publications: [] };

describe.skipIf(!enabled).sequential("academic portfolio through real HTTP and PostgreSQL", () => {
  const db = getPrisma();
  const app = express();
  app.use(express.json());
  app.use("/projects", projectRouter);
  app.use("/auth", authRouter);
  app.use("/academic-profiles", academicProfileRouter);
  app.use(errorHandler);
  const server = createServer(app);
  let base: string;
  beforeAll(async () => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await disconnectPostgres();
  });

  async function account(name: string, lecturer = false) {
    const user = await db.user.create({ data: {
      fullName: name, email: randomUUID() + "@portfolio.invalid", emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(),
    } });
    await db.academicProfile.create({ data: { userId: user.id, academicRole: lecturer ? "LECTURER" : "RESEARCHER",
      primaryPosition: lecturer ? "LECTURER" : "RESEARCH_STAFF", profileVisibility: "PUBLIC",
      ...(lecturer ? { positionStatus: "VERIFIED", roleVerificationStatus: "VERIFIED" } : {}) } });
    const sessionId = randomUUID();
    await db.refreshToken.create({ data: { userId: user.id, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 3600000) } });
    return { id: user.id, email: user.email, fullName: user.fullName, token: tokenService.signAccessToken({ sub: user.id, systemRole: "USER", sessionId }).token };
  }

  async function request(path: string, who?: Awaited<ReturnType<typeof account>>, method = "GET", body?: unknown) {
    const response = await fetch(base + path, {
      method, headers: { ...(who ? { Authorization: "Bearer " + who.token } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = response.status === 204 ? undefined : await response.json();
    return { status: response.status, headers: response.headers, data: json?.data, json };
  }

  it("honors explicit visibility, versioned output consent, confirmed participation and revocation on both APIs", async () => {
    const [owner, member, hidden, mentor, outsider] = await Promise.all([
      account("Portfolio owner"), account("Confirmed collaborator"), account("Hidden person"), account("Project mentor", true), account("Visitor"),
    ]);
    const project = await createProjectFixture({ data: { title: "Public study", ownerId: owner.id, status: "ACTIVE",
      description: "Private workspace description", researchAreas: ["Information Systems"] } });
    const root = "/projects/" + project.id;
    await db.researchPlan.update({ where: { projectId: project.id }, data: { problem: "Private updated README", version: 4 } });
    await db.projectMember.createMany({ data: [member, hidden].map(user => ({ projectId: project.id, userId: user.id })) });
    const mentorRequest = await db.mentorshipRequest.create({ data: { projectId: project.id, mentorUserId: mentor.id, requestedBy: owner.id, status: "ACCEPTED" } });
    const mentoring = await db.mentorRelationship.create({ data: { projectId: project.id, mentorUserId: mentor.id, sourceRequestId: mentorRequest.id } });
    const createOutput = (title: string, accessLevel: string, provenance = "TEAM_CREATED") => researchOutputService.create(project.id, owner.id, {
      title, kind: "DATASET", accessLevel, provenance, externalUrl: "https://example.org/datasets/v1", description: "Private output note",
    });
    const output = await createOutput("Study dataset", "EXTERNAL_PUBLIC");
    const unselected = await createOutput("Unselected result", "EXTERNAL_PUBLIC");
    const privateOutput = await createOutput("Private dataset", "PROJECT_PRIVATE");
    const externalInput = await researchOutputService.create(project.id, owner.id, {
      title: "External reference under embargo", kind: "DATASET", accessLevel: "EXTERNAL_PUBLIC", provenance: "EXTERNAL_SOURCE", doi: "10.1234/external",
    });
    const input = createWorkContributionSchema.parse({
      title: "Private contribution title", description: "Private contribution description", source: "MANUAL",
      workDate: new Date().toISOString(), participants: [{ userId: member.id, roles: ["DATA_CURATION"] }],
      evidence: "", clientKey: randomUUID(),
      evidenceRefs: [{ kind: "RESEARCH_OUTPUT_VERSION", id: output.currentVersion.versionId }],
    });
    const draft = await workContributionsService.save(project.id, member.id, input);
    await workContributionsService.submit(project.id, member.id, draft.id, draft.version);
    await workContributionsService.review(project.id, owner.id, draft.id, { decision: "ACCEPT", expectedVersion: draft.version, note: "" });
    await researchOutputService.updateMetadata(project.id, owner.id, output.id, { accessLevel: "RESTRICTED_METADATA_ONLY" });
    expect((await request(root)).status).toBe(404);
    const privateOwner = await request("/academic-profiles/me", owner);
    expect(privateOwner.data.portfolio.projects[0]).toMatchObject({ visibility: "PRIVATE", description: "Private workspace description",
      teamCounts: { members: 3, mentors: 1 }, workspaceResults: { publications: 0, outputs: 3 } });
    expect(privateOwner.data.portfolio.projects[0].mentors).toEqual([{ name: "Project mentor", href: `/academics/${mentor.id}` }]);
    const memberWorkspaceCard = (await request("/academic-profiles/me", member)).data.portfolio.projects[0];
    expect(memberWorkspaceCard.workspaceResults.outputs).toBe(2);
    expect(memberWorkspaceCard.projectResultsPreview.outputs).not.toContain("Study dataset");
    const mentorCard = (await request("/academic-profiles/me", mentor)).data.portfolio.projects[0];
    expect(mentorCard.mentorshipStatus).toBe("ACTIVE");
    expect(mentorCard.workspaceResults).toBeUndefined();
    expect(mentorCard.description).toBeUndefined();
    expect((await request("/academic-profiles/" + member.id)).data.portfolio.counts.projects).toBe(0);
    expect((await request("/academic-profiles/" + member.id, member)).data.portfolio.counts.projects).toBe(0);
    expect((await request(root + "/public-participation", outsider, "PUT", { allowed: true })).status).toBe(404);
    expect((await request(root, hidden, "PUT", { visibility: "PUBLIC", publicSummary: "Forbidden change" })).status).toBe(403);
    const restricted = await createOutput("Metadata-only result", "RESTRICTED_METADATA_ONLY");
    expect((await request(root, owner, "PUT", { visibility: "PUBLIC", publicSummary: "Safe summary",
      publicSettings: { ...settings, outputs: [{ id: restricted.id, versionId: restricted.currentVersion.versionId, exposure: "LINK", description: "" }] },
    })).status).toBe(400);
    expect((await request(root)).status).toBe(404);
    expect((await request(root, owner, "PUT", { visibility: "PUBLIC", publicSummary: "Safe summary",
      publicSettings: { ...settings, outputs: [{ id: privateOutput.id, versionId: privateOutput.currentVersion.versionId, exposure: "METADATA", description: "" }] },
    })).status).toBe(200);
    const metadataOnly = (await request(root)).data.publicResearch.outputs;
    expect(metadataOnly).toEqual([expect.objectContaining({ id: privateOutput.id, exposure: "METADATA" })]);
    expect(metadataOnly[0]).not.toHaveProperty("href");
    const selection = { ...settings, outputs: [
      { id: output.id, versionId: output.currentVersion.versionId!, exposure: "METADATA", description: "Approved dataset summary" },
      { id: externalInput.id, versionId: externalInput.currentVersion.versionId!, exposure: "LINK", description: "", publishFrom: "2099-01-01" },
    ] };
    expect((await request(root, owner, "PUT", { visibility: "PUBLIC_SUMMARY", publicSummary: "Safe summary", publicSettings: selection })).status).toBe(200);
    expect((await request(root)).data).toMatchObject({ visibility: "PUBLIC_SUMMARY", members: [], papers: [], memberCount: 0 });
    expect((await request(root)).data.publicResearch).toBeUndefined();
    expect([403, 404]).toContain((await request(root + "/team", outsider)).status);

    expect((await request(root, owner, "PUT", { visibility: "PUBLIC" })).status).toBe(200);
    expect((await request(root + "/public-participation", member, "PUT", { allowed: true, userId: hidden.id })).status).toBe(400);
    // Public profiles appear on the project roster by default. Only the person can opt out.
    expect((await request(root)).data.publicResearch.team).toContainEqual(expect.objectContaining({ name: "Hidden person" }));
    expect((await request(root + "/public-participation", hidden, "PUT", { allowed: false })).status).toBe(204);
    for (const user of [owner, member, mentor]) expect((await request(root + "/public-participation", user, "PUT", { allowed: true })).status).toBe(204);
    const published = await request(root);
    expect(published.headers.get("cache-control")).toContain("no-store");
    expect(published.data.publicResearch.teamCounts).toMatchObject({ members: 3, mentors: 1 });
    expect(published.data.publicResearch.team.map((row: { name: string }) => row.name)).toEqual(["Portfolio owner", "Confirmed collaborator", "Project mentor"]);
    expect(published.data.publicResearch.outputs).toEqual([expect.objectContaining({ id: output.id, exposure: "METADATA", description: "Approved dataset summary" })]);
    const payload = JSON.stringify(published.data);
    for (const value of ["Private updated README", "Private workspace description", "Private dataset", "Unselected result", "External reference under embargo", "Private contribution title", "Hidden person", unselected.id, "example.org/datasets", "storageKey", "Private output note"]) {
      expect(payload).not.toContain(value);
    }
    expect((await request(root + "?preview=public", owner)).data).toEqual(published.data);
    const profilePath = "/academic-profiles/" + member.id;
    const profile = await request(profilePath);
    expect(profile.headers.get("cache-control")).toContain("no-store");
    expect(profile.data.portfolio.counts).toEqual({ publications: 0, projects: 1, outputs: 1, contributions: 1 });
    expect(profile.data.portfolio.projects[0]).toMatchObject({ role: "MEMBER", creditRoles: ["DATA_CURATION"], projectOutputCount: 1, personalOutputCount: 1 });
    expect(JSON.stringify(profile.data)).not.toContain("Private contribution description");
    expect(profile.data.portfolio.projects[0]).not.toHaveProperty("workspaceResults");
    expect(profile.data.portfolio.projects[0].mentors).toEqual([expect.objectContaining({ name: "Project mentor" })]);
    expect(profile.data.portfolio.projects[0].projectResultsPreview.outputs).toEqual(["Study dataset"]);
    expect((await request(profilePath + "?preview=public", member)).data.portfolio).toEqual(profile.data.portfolio);
    expect((await request("/academic-profiles/" + mentor.id)).data.portfolio.counts).toEqual({ publications: 0, projects: 1, outputs: 0, contributions: 0 });

    expect((await request(root + "/public-participation", mentor, "PUT", { allowed: false })).status).toBe(204);
    expect((await request(profilePath)).data.portfolio.projects[0].mentors).toEqual([]);
    expect((await request(root + "/public-participation", mentor, "PUT", { allowed: true })).status).toBe(204);

    if (process.env.PORTFOLIO_BROWSER === "1") {
      const browser = await chromium.launch({ channel: "chrome", headless: true });
      try {
        const screenshots = resolve("../web/.cache/portfolio-qa");
        await mkdir(screenshots, { recursive: true });
        const page = await browser.newPage();
        await page.addInitScript(() => localStorage.setItem("lumigap.uiLanguage", "vi"));
        await page.route("**/api/v1/**", async route => {
          const { pathname, search } = new URL(route.request().url());
          const path = pathname.replace(/^\/api\/v1/, "");
          if (path === root || path === profilePath) {
            const response = await fetch(base + path + search);
            await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
          } else {
            await route.fulfill({ json: { success: true, data: [] } });
          }
        });
        for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
          await page.setViewportSize(viewport);
          await page.goto("http://localhost:8080" + root + "?preview=public");
          await browserExpect(page.getByRole("heading", { name: "Public study", exact: true })).toBeVisible({ timeout: 30000 });
          await browserExpect(page.getByText("Approved dataset summary")).toBeVisible();
          await browserExpect(page.getByText("Hidden person")).toHaveCount(0);
          await browserExpect(page.getByText("Private updated README")).toHaveCount(0);
          await page.screenshot({ path: resolve(screenshots, "complete-public-project-" + viewport.width + ".png"), fullPage: true });
          await page.goto("http://localhost:8080/academics/" + member.id + "?tab=portfolio");
          await browserExpect(page.getByRole("tab", { name: "Hồ sơ nghiên cứu" })).toBeVisible({ timeout: 20000 });
          await browserExpect(page.getByRole("heading", { name: "Dự án nghiên cứu" })).toBeVisible();
          await browserExpect(page.getByRole("link", { name: "Project mentor" })).toBeVisible();
          await browserExpect(page.getByText("Approved dataset summary")).toBeVisible();
          await browserExpect(page.getByText("Private contribution description")).toHaveCount(0);
          await page.screenshot({ path: resolve(screenshots, "complete-public-portfolio-" + viewport.width + ".png"), fullPage: true });
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        }

        await createProjectFixture({ data: { title: "Private planning project", ownerId: member.id, status: "PLANNING" } });
        const ownerPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await ownerPage.addInitScript(account => {
          if (!localStorage.getItem("lumigap.uiLanguage")) localStorage.setItem("lumigap.uiLanguage", "vi");
          if (!localStorage.getItem("theme")) localStorage.setItem("theme", "light");
          localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user: {
            id: account.id, fullName: account.fullName, email: account.email, systemRole: "USER", role: "user",
            emailVerifiedAt: "2026-01-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"],
          }, tokens: { accessToken: account.token, refreshToken: "isolated-test-session" } } }));
        }, member);
        await ownerPage.route("**/api/v1/**", async route => {
          const { pathname, search } = new URL(route.request().url());
          const path = pathname.replace(/^\/api\/v1/, "");
          if (path === "/auth/me" || path.startsWith("/academic-profiles/") || path === root + "/contributions/my-history") {
            const response = await fetch(base + path + search, { headers: { Authorization: "Bearer " + member.token } });
            return route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
          }
          return route.fulfill({ json: { success: true, data: [] } });
        });
        await ownerPage.goto("http://localhost:8080/profile?tab=portfolio");
        await browserExpect(ownerPage.getByRole("heading", { name: "Private planning project" })).toBeVisible({ timeout: 30000 });
        const detailedCard = ownerPage.getByRole("article").filter({ has: ownerPage.getByRole("heading", { name: "Public study", exact: true }) }).first();
        await browserExpect(detailedCard.getByText("Kết quả dự án · Nội bộ")).toBeVisible();
        await browserExpect(detailedCard.getByText("Project mentor")).toBeVisible();
        await detailedCard.getByText("Cài đặt chia sẻ").click();
        await browserExpect(detailedCard.getByRole("button", { name: "Thu hồi chia sẻ trên hồ sơ" })).toBeVisible();
        await detailedCard.getByText("Cài đặt chia sẻ").click();
        await ownerPage.getByRole("heading", { name: "Dự án nghiên cứu", exact: false }).locator("..")
          .screenshot({ path: resolve(screenshots, "complete-owner-portfolio-1440.png") });
        await detailedCard.getByRole("link", { name: "Hồ sơ đóng góp riêng" }).click();
        await browserExpect(ownerPage.getByRole("button", { name: "Xuất hồ sơ" })).toBeVisible({ timeout: 20000 });
        await ownerPage.setViewportSize({ width: 390, height: 844 });
        await ownerPage.evaluate(() => { localStorage.setItem("lumigap.uiLanguage", "en"); localStorage.setItem("theme", "dark"); });
        await ownerPage.goto("http://localhost:8080/profile?tab=portfolio");
        await browserExpect(ownerPage.getByRole("heading", { name: "Private planning project" })).toBeVisible({ timeout: 30000 });
        await browserExpect(ownerPage.getByText("Project results · Workspace")).toBeVisible();
        const sharingControl = await ownerPage.getByText("Sharing settings", { exact: true }).first().boundingBox();
        expect(sharingControl?.width ?? 0).toBeGreaterThan(120);
        await browserExpect(ownerPage.locator("html")).toHaveClass(/dark/);
        expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await ownerPage.getByRole("heading", { name: "Research projects", exact: false }).locator("..")
          .screenshot({ path: resolve(screenshots, "complete-owner-portfolio-dark-en-390.png") });
      } finally { await browser.close(); }
    }

    await db.projectMembershipPeriod.create({ data: { projectId: project.id, userId: member.id, joinedAt: new Date(Date.now() - 86400000), leftAt: new Date(), provenance: "TEST" } });
    await db.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: member.id } }, data: { status: "REMOVED" } });
    await db.mentorRelationship.update({ where: { id: mentoring.id }, data: { status: "ENDED", endedAt: new Date() } });
    expect((await request(profilePath)).data.portfolio.projects[0].role).toBe("FORMER_MEMBER");
    expect((await request(root + "/research-outputs", member)).status).toBe(404);
    expect((await request(root + "/research-outputs", mentor)).status).toBe(404);
    const v2 = await researchOutputService.addVersion(project.id, owner.id, output.id, { versionLabel: "v2", externalUrl: "https://example.org/datasets/v2", expectedVersion: 1 });
    expect(v2.versions).toHaveLength(2);
    expect((await request(root)).data.publicResearch.outputs).toHaveLength(0);
    expect((await request(profilePath)).data.portfolio.counts.outputs).toBe(0);
    expect((await request("/academic-profiles/me", member)).data.portfolio.counts.outputs).toBe(1);
    expect((await request(root, owner, "PUT", { publicSettings: { ...settings, outputs: [
      { id: externalInput.id, versionId: externalInput.currentVersion.versionId, exposure: "LINK", description: "Referenced dataset" },
    ] } })).status).toBe(200);
    expect((await request(root)).data.publicResearch.outputs).toEqual([
      expect.objectContaining({ href: "https://doi.org/10.1234/external", provenance: "EXTERNAL_SOURCE", contributors: [] }),
    ]);
    expect((await request(profilePath)).data.portfolio.projects[0].projectOutputCount).toBe(0);

    expect((await request(root + "/public-participation", member, "PUT", { allowed: false })).status).toBe(204);
    expect((await request(profilePath)).data.portfolio.counts.projects).toBe(0);
    expect(JSON.stringify((await request(root)).data)).not.toContain("Confirmed collaborator");
    expect((await request(root, owner, "PUT", { visibility: "PRIVATE" })).status).toBe(200);
    expect((await request(root)).status).toBe(404);
    const historical = (await request("/academic-profiles/me", member)).data.portfolio;
    expect(historical.contributions[0].title).toBe("Private contribution title");
    const formerProject = historical.projects.find((row: { projectId: string }) => row.projectId === project.id);
    expect(formerProject).toMatchObject({ role: "FORMER_MEMBER", visibility: "PRIVATE" });
    expect(formerProject).not.toHaveProperty("href");
  }, process.env.PORTFOLIO_BROWSER === "1" ? 240000 : 60000);

  it("preserves private mentor history, distinguishes completion from early termination, and accepts a correction after access is revoked", async () => {
    const [owner, mentor, outsider] = await Promise.all([account("Owner"), account("Historical mentor", true), account("Outsider")]);
    const [earlyProject, completeProject] = await Promise.all([
      createProjectFixture({ data: { ownerId: owner.id, title: "Private early-ended mentoring", status: "ACTIVE" } }),
      createProjectFixture({ data: { ownerId: owner.id, title: "Private completed mentoring", status: "ACTIVE" } }),
    ]);
    async function relationship(projectId: string) {
      const request = await db.mentorshipRequest.create({ data: { projectId, mentorUserId: mentor.id, requestedBy: owner.id, status: "ACCEPTED" } });
      const relation = await db.mentorRelationship.create({ data: { projectId, sourceRequestId: request.id, mentorUserId: mentor.id } });
      const access = await db.mentorAccess.create({ data: { projectId, requestId: request.id, mentorUserId: mentor.id,
        relationshipId: relation.id, configuredById: owner.id, permissions: ["CONTRIBUTIONS_VIEW", "SUBMISSIONS_VIEW"] } });
      return { relation, access };
    }
    const early = await relationship(earlyProject.id);
    const completed = await relationship(completeProject.id);
    const root = "/projects/" + earlyProject.id;
    const historyUrl = root + "/contributions/my-history";
    const original = await db.submission.create({ data: { projectId: earlyProject.id, createdById: owner.id, title: "Private manuscript title" } });
    const revision = await db.submissionRevision.create({ data: { submissionId: original.id, revisionNumber: 1, uploadedById: owner.id,
      contentType: "MARKDOWN", contentSnapshot: "Protected revision contents", sizeBytes: 27 } });
    const share = await db.mentorResourceShare.create({ data: { projectId: earlyProject.id, accessId: early.access.id, kind: "SUBMISSION",
      resourceId: original.id, title: "Internal share title", content: "Private resource content", sharedById: owner.id } });
    await db.mentorFeedback.create({ data: { projectId: earlyProject.id, accessId: early.access.id, shareId: share.id, kind: "COMMENT",
      authorId: mentor.id, body: "Mentor's retained guidance", response: "Private team response", clientKey: randomUUID() } });
    const assignment = await db.reviewerAssignment.create({ data: { submissionId: original.id, artifactRevisionId: revision.id, reviewerId: mentor.id,
      assignedById: owner.id, mentorAccessId: early.access.id, anonymousCode: "mentor-" + randomUUID(), status: "accepted" } });
    await db.humanReview.create({ data: { assignmentId: assignment.id, submissionId: original.id, revisionId: revision.id, reviewerId: mentor.id,
      roundNumber: 1, status: "SUBMITTED", overallComment: "Mentor's retained manuscript review", submittedAt: new Date() } });
    expect((await request(historyUrl, mentor)).data).toMatchObject({ mentorships: [{ status: "ACTIVE" }], canViewWorkspace: true });
    expect((await request(root + "/mentor-access/" + early.access.id + "/shares/" + share.id, mentor)).status).toBe(200);
    expect((await request(historyUrl, outsider)).status).toBe(404);
    const closed = await request(root + "/mentorships/" + early.relation.id + "/closeout", owner, "POST", {
      completionKind: "ENDED_EARLY", finalNote: "Private reason for offboarding",
    });
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.data.summary.feedbackCount).toBe(1);
    expect((await request("/projects/" + completeProject.id + "/mentorships/" + completed.relation.id + "/closeout", owner, "POST",
      { completionKind: "COMPLETED" })).status).toBe(200);
    await db.project.update({ where: { id: earlyProject.id }, data: { status: "COMPLETED" } });
    await db.submission.create({ data: { projectId: earlyProject.id, createdById: owner.id, title: "Unrelated new submission" } });
    expect((await request(root + "/mentor-access/" + early.access.id + "/shares/" + share.id, mentor)).status).toBe(404);
    expect((await request(root, mentor)).status).toBe(404);
    const personal = await request(historyUrl, mentor);
    expect(personal.headers.get("cache-control")).toContain("no-store");
    expect(personal.data).toMatchObject({ canViewWorkspace: false, mentorships: [{ status: "ENDED_EARLY" }], publicationOutcomes: [] });
    const privatePayload = JSON.stringify(personal.data);
    expect(privatePayload).toContain("Mentor's retained guidance");
    expect(privatePayload).toContain("Mentor's retained manuscript review");
    for (const hidden of ["Private reason for offboarding", "Private manuscript title", "Private team response", "Private resource content", "Internal share title", "Unrelated new submission"]) {
      expect(privatePayload).not.toContain(hidden);
    }
    const exported = await request(historyUrl + "/export", mentor);
    expect(exported.status).toBe(200);
    expect(exported.data.integrityDigestSha256).toHaveLength(64);
    expect(JSON.stringify(exported.data)).toContain("Mentor's retained manuscript review");
    await db.mentorFeedback.createMany({ data: Array.from({ length: 51 }, (_, index) => ({
      projectId: earlyProject.id, accessId: early.access.id, authorId: mentor.id, kind: "COMMENT",
      body: "Retained guidance " + index, clientKey: randomUUID(),
    })) });
    const fullExport = await request("/projects/my-contributions/export?projectId=" + earlyProject.id, mentor);
    expect(fullExport.status).toBe(200);
    expect(fullExport.data.items).toHaveLength(53);
    expect(fullExport.data.meta.hasNext).toBe(false);
    const correction = { kind: "CONTRIBUTION_DISPUTE", targetKind: "PROJECT", targetId: earlyProject.id,
      title: "Correction to guidance history", description: "Please review the attribution of the guidance I provided.", evidenceRefs: [] };
    expect((await request(root + "/integrity-cases", outsider, "POST", correction)).status).toBe(404);
    expect((await request(root + "/integrity-cases", mentor, "POST", correction)).status).toBe(201);
    const own = (await request("/academic-profiles/me", mentor)).data.portfolio;
    expect(own.mentoringActivity.completedMentorshipCount).toBe(1);
    expect(own.mentoringActivity.currentProjects.find((row: { projectId: string }) => row.projectId === earlyProject.id)?.mentorshipStatus).toBe("ENDED_EARLY");
    expect((await request("/academic-profiles/" + mentor.id)).data.portfolio.projects).toEqual([]);
    expect((await request("/projects/my-contributions", mentor)).data.projects.find((row: { projectId: string }) => row.projectId === earlyProject.id)?.mentorships[0].status).toBe("ENDED_EARLY");
  });

  it("counts deduplicated publication types independently of pagination and never assigns authorship from a project role", async () => {
    const [owner, collaborator] = await Promise.all([account("Publication owner"), account("Participant without attribution")]);
    const project = await createProjectFixture({ data: { ownerId: owner.id, title: "Publication course", status: "ACTIVE" } });
    const id = "0000-0002-1825-0097";
    const link = await db.academicIdentityLink.create({ data: {
      userId: owner.id, provider: "ORCID", identifier: id, profileUrl: "https://orcid.org/" + id, connectionMethod: "OAUTH",
      verificationStatus: "PROVIDER_CONNECTED", status: "CONNECTED", visibility: "PUBLIC",
    } });
    const work = (sourceKey: string, workType: string, doi: string) => ({
      userId: owner.id, identityLinkId: link.id, orcid: id, recordType: "WORK", sourceKey, title: "Study " + sourceKey, workType, doi, visibility: "PUBLIC",
    });
    await db.orcidImportedRecord.createMany({ data: [
      ...Array.from({ length: 17 }, (_, index) => work("article-" + index, "journal-article", "10.1234/article-" + index)),
      work("dataset", "data-set", "10.1234/dataset"), work("preprint", "preprint", "10.1234/preprint"),
      { ...work("duplicate", "journal-article", "10.1234/ARTICLE-0"), title: "Same DOI but different title" },
    ] });
    await db.projectMember.create({ data: { projectId: project.id, userId: collaborator.id } });
    const manuscript = await db.draftWorkspace.create({ data: { projectId: project.id, createdById: owner.id, name: "Private draft", writingMode: "LATEX" } });
    const publication = await researchPublicationOutcomeService.createAttempt(project.id, owner.id, {
      manuscriptId: manuscript.id, venueName: "Example Journal", venueType: "JOURNAL", submittedAt: "2025-05-01", publishedAt: "2025-06-01",
      status: "PUBLISHED", doi: "10.1234/article-0", publishedTitle: "A documented research outcome", publishedAuthors: ["Publication owner"], clientKey: randomUUID(),
    });
    await projectService.updateProject(project.id, { visibility: "PUBLIC", publicSummary: "Approved publication summary",
      publicSettings: { ...settings, publications: [{ id: publication.id, version: publication.version! }] },
    }, owner.id);
    await projectService.setPublicParticipation(project.id, owner.id, true);
    await projectService.setPublicParticipation(project.id, collaborator.id, true);
    const path = "/academic-profiles/" + owner.id;
    const first = (await request(path)).data.portfolio;
    const second = (await request(path + "?portfolioPage=2")).data.portfolio;
    expect(first.counts).toEqual({ publications: 17, projects: 1, outputs: 0, contributions: 0 });
    expect(second.counts).toEqual(first.counts);
    expect(first.publications).toHaveLength(15);
    expect(second.publications).toHaveLength(2);
    expect(first.publicationReferences.map((item: { type: string }) => item.type).sort()).toEqual(["DATASET", "PREPRINT"]);
    expect([...first.publications, ...second.publications].find(item => item.doi === "10.1234/article-0"))
      .toMatchObject({ authorship: "ORCID_ASSERTION", metadataVerification: "SELF_DECLARED", sources: expect.arrayContaining(["LUMIGAP", "ORCID"]) });
    expect((await request("/academic-profiles/" + collaborator.id)).data.portfolio.counts.publications).toBe(0);
    await db.academicIdentityLink.update({ where: { id: link.id }, data: { visibility: "PRIVATE" } });
    expect((await request(path)).data.portfolio.counts.publications).toBe(0);
    expect((await request(path + "?preview=public", owner)).data.portfolio.counts.publications).toBe(0);
  });

  it("uses a publisher identifier and the confirmed manuscript author list without falling back to names", async () => {
    const [owner, coauthor, homonym] = await Promise.all([account("Project manager"), account("Casey Researcher"), account("Casey Researcher")]);
    const p = await createProjectFixture({ data: { title: "Verified author case", ownerId: owner.id, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [coauthor, homonym].map(person => ({ projectId: p.id, userId: person.id })) });
    const work = await db.draftWorkspace.create({ data: { projectId: p.id, createdById: owner.id, name: "Internal author draft", writingMode: "LATEX" } });
    const snap = await db.manuscriptSnapshot.create({ data: { projectId: p.id, workspaceId: work.id, createdById: owner.id,
      label: "v1", sourceVersion: 1, manifest: {}, checksum: "0".repeat(64), clientKey: randomUUID() } });
    const check = await db.manuscriptAttributionCheck.create({ data: { projectId: p.id, workspaceId: work.id, snapshotId: snap.id,
      version: 1, status: "VERIFIED", proposedAuthors: [{ userId: coauthor.id, name: "Casey Researcher" }],
      snapshotDigestSha256: "0".repeat(64), createdById: owner.id },
    });
    await db.manuscriptAttributionDecision.create({ data: { projectId: p.id, checkId: check.id, userId: coauthor.id,
      participantKind: "AUTHOR", decision: "CONFIRM" } });
    const identifier = "0000-0001-5109-3700";
    const identity = await db.academicIdentityLink.create({ data: { userId: coauthor.id, provider: "ORCID", identifier,
      profileUrl: "https://orcid.org/" + identifier, verificationStatus: "PROVIDER_CONNECTED", status: "CONNECTED",
      connectionMethod: "OAUTH", visibility: "PUBLIC" } });
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ message: {
      DOI: "10.4321/book", title: ["Academic chapter"], type: "book-chapter", "container-title": ["Research volume"],
      author: [{ name: "Casey Researcher", ORCID: "https://orcid.org/" + identifier }],
    } })));
    let publication;
    try {
      publication = await researchPublicationOutcomeService.createAttempt(p.id, owner.id, { venueName: "Research volume", venueType: "OTHER",
        submittedAt: "2025-05-01", publishedAt: "2025-06-01", checkDoiMetadata: true, status: "PUBLISHED", doi: "10.4321/book",
        publishedTitle: "Academic chapter", publishedAuthors: ["Casey Researcher"], clientKey: randomUUID(),
        manuscriptId: work.id, snapshotId: snap.id,
      });
    } finally { fetcher.mockRestore(); }

    await projectService.updateProject(p.id, { visibility: "PUBLIC", publicSummary: "Public book research",
      publicSettings: { ...settings, publications: [{ id: publication.id, version: publication.version! }] },
    }, owner.id);
    for (const person of [coauthor, homonym, owner]) await projectService.setPublicParticipation(p.id, person.id, true);
    const path = "/academic-profiles/" + coauthor.id;
    const result = (await request(path)).data;
    expect(result.portfolio.counts.publications).toBe(1);
    expect(result.portfolio.publications[0]).toMatchObject({ type: "BOOK_CHAPTER", authorship: "IDENTIFIER_MATCH", metadataVerification: "EXTERNAL_METADATA" });
    expect(JSON.stringify((await request("/projects/" + p.id)).data)).not.toContain(identifier);
    expect((await request("/academic-profiles/" + homonym.id)).data.portfolio.counts.publications).toBe(0);
    expect((await request("/academic-profiles/" + owner.id)).data.portfolio.counts.publications).toBe(0);
    await db.academicIdentityLink.update({ where: { id: identity.id }, data: { visibility: "PRIVATE" } });
    expect((await request(path)).data.portfolio.counts.publications).toBe(0);
  });
});
