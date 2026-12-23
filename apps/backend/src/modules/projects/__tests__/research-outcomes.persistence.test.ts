import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import express from "express";
import { zipSync } from "fflate";
import { afterAll, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../../../common/middleware/error-handler.js";
import { disconnectPostgres, getPrisma } from "../../../infrastructure/database/prisma.js";
import { privateResearchFileStorage } from "../../../infrastructure/file-storage.service.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { hashOpaqueToken, tokenService } from "../../auth/token.service.js";
import { githubService } from "../../github/github.service.js";
import { projectRouter } from "../project.routes.js";
import { projectService } from "../project.service.js";
import { researchCloseoutService } from "../research-closeout.service.js";
import { researchOutputService, validateResearchOutputUpload, validateSafeExternalUrl } from "../research-output.service.js";
import { createPublicationAttemptSchema, researchPublicationOutcomeService, updatePublicationAttemptSchema } from "../research-publication-outcome.service.js";
import { researchContributionArtifact } from "../research-contribution-projection.js";

vi.mock("../../../infrastructure/queue.js", () => {
  const queue = () => ({ add: vi.fn().mockResolvedValue({}), getJob: vi.fn().mockResolvedValue(null) });
  return {
    QUEUE_NAMES: {}, notificationQueue: queue(), aiJobsQueue: queue(), apiSyncQueue: queue(), openAlexIngestQueue: queue(),
    corpusValidationQueue: queue(), embeddingQueue: queue(), reportQueue: queue(), gapsQueue: queue(),
    taggingQueue: queue(), topicBackfillQueue: queue(), manuscriptCompileQueue: queue(), communitySummaryQueue: queue(),
    hasLiveJob: vi.fn().mockResolvedValue(false),
  };
});
describe("research outcomes inputs", () => {
  it("accepts public HTTPS links and rejects credentials and non-public hosts", () => {
    for (const url of [
      "http://example.com/a", "https://u:p@example.com", "https://127.1", "https://[::ffff:127.0.0.1]",
      "https://storage.internal/a", "https://[::1]:9000", "https://example.com/a?X-Amz-Signature=secret",
    ]) expect(() => validateSafeExternalUrl(url)).toThrow();
    expect(validateSafeExternalUrl("https://drive.google.com/file/d/example/view?usp=sharing").url).toContain("drive.google.com");
    expect(validateSafeExternalUrl("https://github.com/team/code/releases/tag/v1").githubRepo).toMatchObject({ releaseTag: "v1" });
  });
  it("validates text, notebooks and XLSX structure with a server-side checksum", () => {
    expect(validateResearchOutputUpload(Buffer.from("case,value\nA,42\n"), "experiment.csv").checksumSha256).toHaveLength(64);
    expect(() => validateResearchOutputUpload(Buffer.from([0xc3, 0x00]), "text.csv")).toThrow();
    expect(() => validateResearchOutputUpload(Buffer.from("{}"), "sample.ipynb")).toThrow();
    expect(() => validateResearchOutputUpload(Buffer.from("not an image"), "image.png")).toThrow();
    expect(() => validateResearchOutputUpload(Buffer.from(zipSync({ "another.txt": new Uint8Array() })), "invalid.xlsx")).toThrow();
    expect(validateResearchOutputUpload(Buffer.from(zipSync({ "[Content_Types].xml": new Uint8Array(), "xl/workbook.xml": new Uint8Array() })), "valid.xlsx").normalizedContentType).toContain("spreadsheetml");
  });
  it("rejects client-supplied verification and invalid dates", () => {
    expect(createPublicationAttemptSchema.safeParse({ venueName: "Test journal", verificationState: "VERIFIED" }).success).toBe(false);
    expect(updatePublicationAttemptSchema.safeParse({ metadataSource: "CROSSREF" }).success).toBe(false);
    expect(updatePublicationAttemptSchema.safeParse({ acceptedAt: "2026-02-30" }).success).toBe(false);
  });
});

const enabled = process.env.MENTOR_WORKSPACE_INTEGRATION === "1";
if (enabled && !/^codex_mentor_workspace_[a-f0-9]{12}_test$/.test(new URL(process.env.DATABASE_URL!).pathname.slice(1))) {
  throw Error("Isolated research outcomes database required");
}
describe.skipIf(!enabled).sequential("research outcomes with PostgreSQL", () => {
  const db = getPrisma();
  afterAll(disconnectPostgres);
  async function user() {
    return db.user.create({ data: {
      fullName: "Researcher", email: `${randomUUID()}@outcomes.invalid`,
      emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(),
    } });
  }
  async function fixture() {
    const owner = await user(), member = await user();
    await db.academicProfile.create({ data: { userId: owner.id, academicRole: "RESEARCHER", primaryPosition: "RESEARCH_STAFF" } });
    const project = await createProjectFixture({ data: { ownerId: owner.id, title: "Experiment project", status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: project.id, userId: member.id } });
    const manuscript = await db.draftWorkspace.create({ data: { projectId: project.id, createdById: owner.id, name: "Experimental manuscript", writingMode: "LATEX" } });
    const snapshot = async (version: number) => db.manuscriptSnapshot.create({ data: {
      projectId: project.id, workspaceId: manuscript.id, createdById: owner.id,
      label: `Version ${version}`, sourceVersion: version, manifest: {}, checksum: "0".repeat(64), clientKey: randomUUID(),
    } });
    return { project, owner, member, manuscript, snapshot };
  }
  it("shares the planned conference with the team and keeps it separate from submissions", async () => {
    const { project, owner, member } = await fixture();
    const outsider = await user();
    const submissionDeadline = new Date(Date.now() + 14 * 86_400_000);
    const conference = await db.conference.create({ data: {
      slug: `outcomes-${randomUUID()}`, acronym: "TEST", name: "Research workshop",
      edition: submissionDeadline.getUTCFullYear(), submissionDeadline, status: "PUBLISHED",
    } });
    const draft = await db.conference.create({ data: {
      slug: `outcomes-${randomUUID()}`, acronym: "DRAFT", name: "Draft workshop",
      submissionDeadline, status: "DRAFT",
    } });
    const service = researchPublicationOutcomeService;
    expect(await service.getTarget(project.id, member.id)).toBeNull();
    await expect(service.getTarget(project.id, outsider.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.setTarget(project.id, member.id, { conferenceId: conference.id })).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.setTarget(project.id, owner.id, { conferenceId: draft.id })).rejects.toMatchObject({ statusCode: 404 });

    await service.setTarget(project.id, owner.id, { conferenceId: conference.id });
    expect(await service.getTarget(project.id, member.id)).toMatchObject({ id: conference.id, submissionDeadline: submissionDeadline.toISOString() });
    expect(await service.listAttempts(project.id, member.id)).toEqual([]);

    const updatedDeadline = new Date(submissionDeadline.getTime() + 86_400_000);
    await db.conference.update({ where: { id: conference.id }, data: { submissionDeadline: updatedDeadline } });
    expect(await service.getTarget(project.id, member.id)).toMatchObject({ submissionDeadline: updatedDeadline.toISOString() });
    await service.setTarget(project.id, owner.id, { conferenceId: null });
    expect(await service.getTarget(project.id, member.id)).toBeNull();
  });

  it("keeps DOI, GitHub and exact internal versions honest and separate from external inputs", async () => {
    const f = await fixture(), other = await fixture();
    const snapshot = await f.snapshot(1), otherSnapshot = await other.snapshot(1);
    const base = { title: "Shared dataset", kind: "DATASET", provenance: "EXTERNAL_SOURCE" };
    const external = await researchOutputService.create(f.project.id, f.member.id, { ...base, doi: "10.1234/dataset", clientKey: randomUUID() });
    expect(external).toMatchObject({ provenance: "EXTERNAL_SOURCE", currentVersion: { referenceState: "VERSIONED_UNVERIFIED", isImmutableRef: false } });
    await expect(researchOutputService.create(f.project.id, f.owner.id, { ...base, internalRef: { kind: "MANUSCRIPT_SNAPSHOT", id: otherSnapshot.id } })).rejects.toMatchObject({ statusCode: 400 });
    const internal = await researchOutputService.create(f.project.id, f.owner.id, { ...base, internalRef: { kind: "MANUSCRIPT_SNAPSHOT", id: snapshot.id } });
    expect(internal.currentVersion).toMatchObject({ storageKind: "INTERNAL_REF", referenceState: "VERIFIED_IMMUTABLE", internalRef: { id: snapshot.id, version: 1 } });

    const sha = "a".repeat(40);
    const github = vi.spyOn(githubService, "request").mockResolvedValue({ sha });
    try {
      const code = await researchOutputService.create(f.project.id, f.owner.id, { title: "Implementation", kind: "SOURCE_CODE", externalUrl: `https://github.com/team/implementation/commit/${sha}` });
      expect(code.currentVersion).toMatchObject({ referenceState: "VERIFIED_IMMUTABLE", githubRepo: { role: "IMPLEMENTATION", commitSha: sha } });
      expect(github).toHaveBeenCalledTimes(1);
      expect(github).toHaveBeenCalledWith(f.owner.id, { projectId: f.project.id, repository: "team/implementation", method: "GET", path: `/git/commits/${sha}` });
      expect(await db.manuscriptRemoteBinding.count({ where: { workspaceId: f.manuscript.id } })).toBe(0);
    } finally { github.mockRestore(); }
    const related = await researchContributionArtifact(f.project.id, f.owner.id, "RESEARCH_OUTPUT_VERSION", internal.currentVersion.versionId!);
    expect(related.href).toContain(internal.id);
    await expect(researchContributionArtifact(other.project.id, other.owner.id, "RESEARCH_OUTPUT_VERSION", internal.currentVersion.versionId!)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("serializes version updates and returns the original request when retried", async () => {
    const f = await fixture();
    const input = { title: "Baseline measurements", kind: "EXPERIMENT_RESULT", externalUrl: "https://example.com/result", clientKey: randomUUID() };
    const initial = await researchOutputService.create(f.project.id, f.owner.id, input);
    expect((await researchOutputService.create(f.project.id, f.owner.id, input)).id).toBe(initial.id);
    const next = { versionLabel: "v2", expectedVersion: 1, clientKey: randomUUID(), externalUrl: "https://example.com/result-2" };
    const results = await Promise.allSettled([
      researchOutputService.addVersion(f.project.id, f.owner.id, initial.id, next),
      researchOutputService.addVersion(f.project.id, f.owner.id, initial.id, { ...next, versionLabel: "alternate", clientKey: randomUUID() }),
    ]);
    expect(results.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect((await researchOutputService.list(f.project.id, f.owner.id))[0]?.versions).toHaveLength(2);
  });

  it("uploads through real multipart HTTP and protects file bytes and metadata after offboarding", async () => {
    const f = await fixture();
    const app = express();
    app.use(express.json());
    app.use("/projects", projectRouter);
    app.use(errorHandler);
    const server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address() as { port: number };
    const root = `http://127.0.0.1:${address.port}/projects/${f.project.id}/research-outputs`;
    async function headers(userId: string) {
      const sessionId = randomUUID();
      await db.refreshToken.create({ data: { userId, familyId: sessionId, tokenHash: hashOpaqueToken(randomUUID()), expiresAt: new Date(Date.now() + 60000) } });
      return { Authorization: `Bearer ${tokenService.signAccessToken({ sub: userId, systemRole: "USER", sessionId }).token}` };
    }

    try {
      const body = new FormData();
      const contents = "metric,value\naccuracy,0.95\n";
      body.append("payload", JSON.stringify({ title: "Private results", kind: "DATASET", accessLevel: "PROJECT_PRIVATE" }));
      body.append("file", new Blob([contents]), "measurements.csv");
      const ownerHeaders = await headers(f.owner.id), memberHeaders = await headers(f.member.id);
      const created = await fetch(root, { method: "POST", headers: ownerHeaders, body });
      const json = await created.json() as { data: { id: string; currentVersion: { file: { checksumSha256: string } } } };
      expect(created.status, JSON.stringify(json)).toBe(201);
      expect(JSON.stringify(json)).not.toContain("storageKey");
      const download = `${root}/${json.data.id}/download?version=1`;
      const response = await fetch(download, { headers: memberHeaders });
      expect(response.headers.get("content-disposition")).toContain("attachment");
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(await response.text()).toBe(contents);

      const relationshipRequest = await db.mentorshipRequest.create({ data: { projectId: f.project.id, mentorUserId: (await user()).id, requestedBy: f.owner.id, status: "ACCEPTED" } });
      await db.mentorRelationship.create({ data: { projectId: f.project.id, mentorUserId: relationshipRequest.mentorUserId, sourceRequestId: relationshipRequest.id, status: "ENDED" } });
      await expect(researchOutputService.list(f.project.id, relationshipRequest.mentorUserId)).rejects.toMatchObject({ statusCode: 404 });

      await db.projectMember.update({ where: { projectId_userId: { projectId: f.project.id, userId: f.member.id } }, data: { status: "REMOVED" } });
      expect((await fetch(root, { headers: memberHeaders })).status).toBe(404);
      expect((await fetch(download, { headers: memberHeaders })).status).toBe(404);
    } finally {
      for (const event of await db.researchEvidenceEvent.findMany({ where: { projectId: f.project.id, resourceKind: "RESEARCH_OUTPUT" } })) {
        const file = (event.metadata as { version?: { file?: { storageKey?: string } } }).version?.file;
        if (file?.storageKey) await privateResearchFileStorage.remove(file.storageKey, "PRIVATE_LOCAL");
      }
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it("tracks separate venue attempts and revisions, and verifies metadata without granting authorship", async () => {
    const f = await fixture();
    const first = await f.snapshot(1), second = await f.snapshot(2);
    const publication = researchPublicationOutcomeService;
    const base = { manuscriptId: f.manuscript.id, snapshotId: first.id, externalSubmissionId: "J-42", submittedAt: "2026-01-01" };
    const attempt = await publication.createAttempt(f.project.id, f.owner.id, { ...base, venueName: "Journal One", correspondingAuthorId: f.member.id });
    await expect(publication.createAttempt(f.project.id, f.owner.id, { ...base, venueName: "Journal One" })).rejects.toMatchObject({ statusCode: 409 });
    const separate = await publication.createAttempt(f.project.id, f.owner.id, { ...base, venueName: "Journal Two" });
    expect(separate.id).not.toBe(attempt.id);
    await expect(publication.updateAttempt(f.project.id, f.owner.id, attempt.id, { status: "RESUBMITTED" })).rejects.toMatchObject({ statusCode: 409 });
    await publication.updateAttempt(f.project.id, f.member.id, attempt.id, { status: "REVISION_REQUESTED", occurredAt: "2026-01-02", publisherFeedback: "Clarify the system setup" });
    const revised = await publication.updateAttempt(f.project.id, f.member.id, attempt.id, { status: "RESUBMITTED", snapshotId: second.id, occurredAt: "2026-01-04" });
    expect(revised.history?.map(event => event.snapshotId)).toEqual([first.id, first.id, second.id]);
    const accepted = await publication.updateAttempt(f.project.id, f.owner.id, attempt.id, { status: "ACCEPTED", acceptedAt: "2026-01-05", occurredAt: "2026-01-05" });
    expect(accepted.verificationState).toBe("SELF_DECLARED");
    const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ message: {
      DOI: "10.1234/example", title: ["An experiment"], type: "journal-article", "container-title": ["Journal One"], author: [{ name: "One Author" }],
    } })));
    try {
      await publication.lookupDoiMetadata("10.1234/example");
      expect((await publication.listAttempts(f.project.id, f.owner.id)).find(item => item.id === attempt.id)?.status).toBe("ACCEPTED");
      const published = await publication.updateAttempt(f.project.id, f.owner.id, attempt.id, {
        status: "PUBLISHED", doi: "10.1234/example", occurredAt: "2026-01-06", publishedAt: "2026-01-06",
        publishedTitle: "An experiment", publishedAuthors: ["One Author"], checkDoiMetadata: true,
      });
      expect(published).toMatchObject({ status: "PUBLISHED", verificationState: "EXTERNAL_METADATA", authorshipComparison: { status: "NO_ATTRIBUTED_SNAPSHOT" } });
    } finally { fetcher.mockRestore(); }
  });

  it("completes without publication, rejects bypass attempts and preserves history through restore", async () => {
    const f = await fixture();
    const snapshot = await f.snapshot(1);
    await expect(projectService.updateProject(f.project.id, { status: "COMPLETED", expectedVersion: f.project.version }, f.owner.id)).rejects.toMatchObject({ statusCode: 409 });
    const input = { outcome: "ENDED_INCOMPLETE" as const, summary: "The main experiment was completed. ".repeat(21), limitations: "Replication remains open", archiveImmediately: false, clientKey: randomUUID() };
    const complete = await researchCloseoutService.completeProject(f.project.id, f.owner.id, input);
    expect(complete.outcome).toBe("ENDED_INCOMPLETE");
    expect((await researchCloseoutService.completeProject(f.project.id, f.owner.id, input)).id).toBe(complete.id);
    expect((await researchCloseoutService.getCompletionReadiness(f.project.id, f.owner.id)).latestCompletionRecord?.summary).toBe(input.summary.trim());
    await researchPublicationOutcomeService.createAttempt(f.project.id, f.owner.id, {
      manuscriptId: f.manuscript.id, snapshotId: snapshot.id, venueName: "A new venue",
    });
    await projectService.archiveProject(f.project.id, f.owner.id);
    const restored = await projectService.restoreProject(f.project.id, f.owner.id);
    expect(restored.status).toBe("COMPLETED");
    await researchCloseoutService.reopenProject(f.project.id, f.owner.id, { reason: "Continue with independent replication" });
    expect((await researchCloseoutService.getCompletionReadiness(f.project.id, f.owner.id)).latestCompletionRecord?.reopenedAt).toBeTruthy();
  });
});
