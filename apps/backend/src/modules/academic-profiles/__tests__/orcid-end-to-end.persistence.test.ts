import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

vi.mock("../../../config/env.js", async (original) => {
  const { env } = await original<typeof import("../../../config/env.js")>();
  return {
    env: {
      ...env,
      ORCID_CLIENT_ID: "APP-SYNTHETIC-E2E",
      ORCID_CLIENT_SECRET: "synthetic-e2e-secret",
      ORCID_BASE_URL: "https://orcid.org",
      ORCID_REDIRECT_URI: "https://lumigap.io.vn/integrations/orcid/callback",
    },
  };
});

import { env } from "../../../config/env.js";
import { getPrisma, disconnectPostgres } from "../../../infrastructure/database/prisma.js";
import { redis } from "../../../infrastructure/redis.js";
import { orcidOauthService, orcidOAuthService } from "../orcid-oauth.service.js";
import { orcidImportService } from "../orcid-import.service.js";
import { resetOrcidPublicTokenCacheForTests } from "../orcid-record.client.js";
import { academicProfileService } from "../academic-profile.service.js";
import { batchLoadLecturerPublications } from "../../projects/mentor-recommendation.engine.js";
import { manuscriptAttributionService } from "../../workspaces/manuscript-attribution.service.js";
import { manuscriptIntegrityService } from "../../workspaces/manuscript-integrity.service.js";

const enabled = process.env.ORCID_INTEGRATION === "1";
if (enabled && !new URL(env.DATABASE_URL!).pathname.endsWith("_test")) {
  throw new Error("Isolated test database required");
}

describe.skipIf(!enabled).sequential("ORCID End-to-End Integration Persistence", () => {
  const db = getPrisma();
  const orcid = "0000-0002-1825-0097";
  const createdUserIds: string[] = [];
  const createdPaperIds: string[] = [];
  const createdProjectIds: string[] = [];

  let lecturerId: string;
  let otherUserId: string;
  let lecturerSession: string;
  let matchedPaperId: string;

  const mockOrcidRecord = (works: unknown[]) => ({
    person: {
      biography: { content: "ORCID biography text for testing conflict protection." },
      keywords: {
        keyword: [
          { "put-code": 1, content: "Graph Neural Networks" },
          { "put-code": 2, content: "Citation Integrity" },
        ],
      },
      "researcher-urls": {
        "researcher-url": [
          { "put-code": 3, "url-name": "Scholar Lab", url: { value: "https://lab.lumigap.io.vn" } },
        ],
      },
    },
    "activities-summary": {
      educations: {
        "affiliation-group": [
          {
            summaries: [
              {
                "education-summary": {
                  "put-code": 10,
                  organization: { name: "FPT University" },
                  "role-title": "PhD in Computer Science",
                  "start-date": { year: { value: "2019" } },
                  "end-date": { year: { value: "2023" } },
                },
              },
            ],
          },
        ],
      },
      employments: {
        "affiliation-group": [
          {
            summaries: [
              {
                "employment-summary": {
                  "put-code": 20,
                  organization: { name: "LumiGap Institute" },
                  "role-title": "Lecturer",
                  "start-date": { year: { value: "2024" } },
                  source: { "source-client-id": { path: "APP-ORG-1" }, "source-name": { value: "LumiGap Institute" } },
                },
              },
            ],
          },
        ],
      },
      works: { group: works },
    },
  });

  function stubOrcidFetch(works: unknown[]) {
    const fetcher = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://orcid.org/oauth/token") {
        const body = String(init?.body ?? "");
        if (body.includes("grant_type=authorization_code")) {
          return Response.json({
            orcid,
            access_token: "synthetic-user-token",
            token_type: "bearer",
            scope: "/authenticate",
          });
        }
        return Response.json({
          access_token: "synthetic-public-read-token",
          token_type: "bearer",
          scope: "/read-public",
          expires_in: 3600,
        });
      }
      if (url === `https://pub.orcid.org/v3.0/${orcid}/record`) {
        return Response.json(mockOrcidRecord(works));
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetcher);
    return fetcher;
  }

  beforeEach(async () => {
    resetOrcidPublicTokenCacheForTests();
    env.ORCID_BASE_URL = "https://orcid.org";
    env.ORCID_CLIENT_ID = "APP-SYNTHETIC-E2E";
    env.ORCID_CLIENT_SECRET = "synthetic-e2e-secret";
    await db.academicIdentityLink.deleteMany({ where: { identifier: orcid, provider: "ORCID" } });

    const [u1, u2] = await Promise.all([
      db.user.create({
        data: {
          email: `${randomUUID()}@orcid-e2e.invalid`,
          fullName: "Dr. ORCID Tester",
          emailVerifiedAt: new Date(),
          researchInterests: ["Graph Neural Networks"],
        },
      }),
      db.user.create({
        data: {
          email: `${randomUUID()}@orcid-e2e.invalid`,
          fullName: "Co-Author Tester",
          emailVerifiedAt: new Date(),
        },
      }),
    ]);
    lecturerId = u1.id;
    otherUserId = u2.id;
    createdUserIds.push(lecturerId, otherUserId);

    await db.academicProfile.create({
      data: {
        userId: lecturerId,
        academicRole: "LECTURER",
        primaryPosition: "LECTURER",
        roleVerificationStatus: "SELF_DECLARED",
        positionStatus: "NOT_SUBMITTED",
        profileVisibility: "PUBLIC",
        biography: "Existing local biography must stay protected.",
      },
    });
    await db.academicProfile.create({
      data: {
        userId: otherUserId,
        academicRole: "STUDENT",
        primaryPosition: "STUDENT",
        profileVisibility: "PUBLIC",
      },
    });

    lecturerSession = randomUUID();
    await db.refreshToken.create({
      data: {
        userId: lecturerId,
        familyId: lecturerSession,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });

    const paper = await db.paper.create({
      data: {
        title: "Graph Neural Networks for Scientific Literature Gaps",
        doi: `10.1000/lumigap-${randomUUID().slice(0, 8)}`,
        publicationYear: 2025,
        abstractText: "We investigate graph neural networks for research gap discovery.",
        primaryProvider: "openalex",
        dataStatus: "active",
      },
    });
    matchedPaperId = paper.id;
    createdPaperIds.push(paper.id);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    const uids = createdUserIds.splice(0);
    const pids = createdProjectIds.splice(0);
    const paperIds = createdPaperIds.splice(0);

    // Always clean up ORCID links first so unique ORCID constraints never leak to later suites
    if (uids.length) {
      await db.orcidImportedRecord.deleteMany({ where: { userId: { in: uids } } }).catch(() => {});
      await db.orcidSyncState.deleteMany({ where: { userId: { in: uids } } }).catch(() => {});
      await db.academicIdentityLink.deleteMany({ where: { userId: { in: uids } } }).catch(() => {});
    }
    if (pids.length) {
      await db.manuscriptAttributionDecision.deleteMany({ where: { projectId: { in: pids } } }).catch(() => {});
      await db.manuscriptAttributionCheck.deleteMany({ where: { projectId: { in: pids } } }).catch(() => {});
      await db.manuscriptSnapshot.deleteMany({ where: { projectId: { in: pids } } }).catch(() => {});
      await db.draftWorkspace.deleteMany({ where: { projectId: { in: pids } } }).catch(() => {});
      await db.researchEvidenceEvent.deleteMany({ where: { projectId: { in: pids } } }).catch(() => {});
      await db.project.deleteMany({ where: { id: { in: pids } } }).catch(() => {});
    }
    if (uids.length) {
      await db.user.deleteMany({ where: { id: { in: uids } } }).catch(() => {});
    }
    if (paperIds.length) {
      await db.paper.deleteMany({ where: { id: { in: paperIds } } }).catch(() => {});
    }
  });

  afterAll(async () => {
    await redis.quit();
    await disconnectPostgres();
  });

  it("runs connect -> preview -> DOI reconciliation -> conflict-safe import -> refresh -> mentor evidence -> disconnect", async () => {
    const matchedPaper = await db.paper.findUniqueOrThrow({ where: { id: matchedPaperId } });
    const initialWorks = [
      {
        "external-ids": {
          "external-id": [{ "external-id-type": "doi", "external-id-value": matchedPaper.doi, "external-id-relationship": "self" }],
        },
        "work-summary": [
          {
            "put-code": 501,
            type: "journal-article",
            title: { title: { value: "Graph Neural Networks for Scientific Literature Gaps" } },
            "publication-date": { year: { value: "2025" } },
            "journal-title": { value: "Journal of AI" },
          },
        ],
      },
      {
        "external-ids": { "external-id": [] },
        "work-summary": [
          {
            "put-code": 502,
            type: "preprint",
            title: { title: { value: "Unmatched External Research Note" } },
            "publication-date": { year: { value: "2024" } },
          },
        ],
      },
    ];
    stubOrcidFetch(initialWorks);

    // 1. Connect ORCID
    const flow = await orcidOauthService.start(lecturerId, lecturerSession);
    const linked = await orcidOauthService.callback(lecturerId, lecturerSession, {
      state: flow.state,
      code: "synthetic-code",
    });
    expect(linked.cancelled).toBe(false);

    // 2. Preview import (reconciles DOI -> MATCHED_LUMIGAP_PAPER)
    const preview = await orcidImportService.previewImport(lecturerId, { allowOpenAlexFallback: false });
    expect(preview.summary.worksCount).toBe(2);
    expect(preview.summary.matchedWorksCount).toBe(1);
    const matchedPreview = preview.works.find((w) => w.putCode === "501");
    expect(matchedPreview?.reconciliationStatus).toBe("MATCHED_LUMIGAP_PAPER");
    expect(matchedPreview?.matchedPaperId).toBe(matchedPaperId);

    // Cross-account preview token must be rejected
    await expect(
      orcidImportService.confirmImport(otherUserId, { previewToken: preview.previewToken }),
    ).rejects.toMatchObject({ statusCode: 403 });

    // 3. Confirm selective import with KEEP_EXISTING biography (must NOT overwrite existing bio!)
    const imported = await orcidImportService.confirmImport(lecturerId, {
      previewToken: preview.previewToken,
      importBiography: "KEEP_EXISTING",
      selectedKeywordKeys: preview.keywords.map((k) => k.sourceKey),
      selectedWebsiteKeys: preview.websites.map((s) => s.sourceKey),
      selectedEducationKeys: preview.educations.map((e) => e.sourceKey),
      selectedEmploymentKeys: preview.employments.map((e) => e.sourceKey),
      selectedWorkKeys: preview.works.map((w) => w.sourceKey),
      addSelectedWorksToFeatured: true,
      visibility: "PUBLIC",
    });
    expect(imported.biographyAction).toBe("KEPT_EXISTING");
    expect(imported.addedInterestsCount).toBe(1); // Only "Citation Integrity" added, "Graph Neural Networks" deduped
    expect(imported.importedWorksCount).toBe(2);
    expect(imported.featuredWorksAddedCount).toBe(2);

    // Lecturer verification must NEVER be elevated by ORCID import!
    const profileAfter = await db.academicProfile.findUniqueOrThrow({ where: { userId: lecturerId } });
    expect(profileAfter.biography).toBe("Existing local biography must stay protected.");
    expect(profileAfter.positionStatus).toBe("NOT_SUBMITTED");
    expect(profileAfter.roleVerificationStatus).toBe("SELF_DECLARED");

    // 4. Make ORCID link PUBLIC so mentor discovery & public profile can see PUBLIC ORCID works
    await db.academicIdentityLink.updateMany({
      where: { userId: lecturerId, provider: "ORCID" },
      data: { visibility: "PUBLIC" },
    });

    // Mentor publication loader must hydrate matched ORCID paper cleanly and deduplicate with featuredWorks!
    const pubMap = await batchLoadLecturerPublications([lecturerId], { maxPapersPerLecturer: 10 });
    const lecturerPubs = pubMap.get(lecturerId) ?? [];
    expect(lecturerPubs.filter((p) => p.paperId === matchedPaperId)).toHaveLength(1);
    expect(lecturerPubs.find((p) => p.paperId === matchedPaperId)?.attributionStatus).toBe("LINKED_IDENTITY");

    // 5. Remove one imported work (tombstone), withdraw another upstream, and refresh
    const records = await orcidImportService.listImportedRecords(lecturerId, lecturerId);
    const work502 = records.find((r) => r.putCode === "502")!;
    await orcidImportService.removeImportedRecord(lecturerId, work502.id);

    // Upstream removes 501 and adds brand-new 503
    stubOrcidFetch([
      {
        "external-ids": { "external-id": [] },
        "work-summary": [
          { "put-code": 502, type: "preprint", title: { title: { value: "Unmatched External Research Note" } } },
        ],
      },
      {
        "external-ids": { "external-id": [] },
        "work-summary": [
          { "put-code": 503, type: "journal-article", title: { title: { value: "Brand New Work Never Auto-Published" } } },
        ],
      },
    ]);
    const refreshed = await orcidImportService.refreshImportedRecords(lecturerId);
    expect(refreshed.withdrawnRecordsCount).toBe(1); // 501 marked withdrawn
    expect(refreshed.newAvailableCount).toBe(1); // 503 reported, NOT auto-imported!

    const afterRefresh = await orcidImportService.listImportedRecords(lecturerId, lecturerId);
    expect(afterRefresh.some((r) => r.putCode === "502")).toBe(false); // Tombstone respected!
    expect(afterRefresh.some((r) => r.putCode === "503")).toBe(false); // Not auto-imported!
    expect(afterRefresh.find((r) => r.putCode === "501")?.withdrawnAt).toBeTruthy();

    // 6. Disconnect ORCID -> stops public exposure immediately
    await orcidOAuthService.disconnect(lecturerId, { removeImportedRecords: true });
    const publicAfterDisconnect = await academicProfileService.getPublic(lecturerId);
    expect(publicAfterDisconnect.orcidImportedRecords).toEqual([]);
    expect((await orcidImportService.getSyncStatus(lecturerId)).status).toBe("DISCONNECTED");
  });

  it("enforces explicit author ORCID consent on manuscript attribution, exports LaTeX ORCID URI, and tracks snapshot change in Integrity Center", async () => {
    stubOrcidFetch([]);
    const flow = await orcidOauthService.start(lecturerId, lecturerSession);
    await orcidOauthService.callback(lecturerId, lecturerSession, {
      state: flow.state,
      code: "synthetic-code",
    });

    // Create project, canonical OWNER membership, collaborator, LaTeX manuscript, and snapshot in one transaction
    const project = await db.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          ownerId: otherUserId,
          title: "ORCID Attribution Test Project",
          description: "Testing attribution consent and integrity evidence.",
        },
      });
      await tx.projectMember.createMany({
        data: [
          { projectId: created.id, userId: otherUserId, role: "OWNER", status: "ACTIVE" },
          { projectId: created.id, userId: lecturerId, role: "MEMBER", status: "ACTIVE" },
        ],
      });
      return created;
    });
    createdProjectIds.push(project.id);
    const draft = await db.draftWorkspace.create({
      data: {
        projectId: project.id,
        name: "Main Manuscript",
        writingMode: "LATEX",
        createdById: otherUserId,
      },
    });
    const snapshot = await db.manuscriptSnapshot.create({
      data: {
        projectId: project.id,
        workspaceId: draft.id,
        label: "v1-orcid-test",
        sourceVersion: 1,
        checksum: "a".repeat(64),
        clientKey: randomUUID(),
        manifest: { title: "Main Manuscript", documentType: "ARTICLE", mainFileId: null, files: [] },
        createdById: otherUserId,
      },
    });

    // Owner tries to forge authenticated ORCID for lecturerId -> must be downgraded to MANUAL!
    const saved = await manuscriptAttributionService.saveAttributionCheck(
      project.id,
      otherUserId,
      draft.id,
      snapshot.id,
      {
        expectedVersion: 0,
        proposedAuthors: [
          {
            userId: otherUserId,
            order: 1,
            creditRoles: ["WRITING_ORIGINAL_DRAFT"],
            displayName: "Co-Author Tester",
            email: "owner@test.invalid",
            affiliation: "FPT University",
            corresponding: true,
          },
          {
            userId: lecturerId,
            order: 2,
            creditRoles: ["SUPERVISION"],
            displayName: "Dr. ORCID Tester",
            email: "lecturer@test.invalid",
            affiliation: "LumiGap Institute",
            orcid,
            orcidSource: "AUTHENTICATED",
            orcidSharingConsent: true,
          },
        ],
        acknowledgements: [],
        omittedContributors: [],
      },
    );
    const lecturerRowAfterOwnerSave = saved.proposedAuthors.find((a) => a.userId === lecturerId)!;
    expect(lecturerRowAfterOwnerSave.orcidSource).toBe("MANUAL");
    expect(lecturerRowAfterOwnerSave.orcidSharingConsent).toBe(false);

    // Owner confirms own authorship; lecturer confirms AND explicitly authorizes authenticated ORCID sharing!
    await manuscriptAttributionService.decideAttributionCheck(project.id, otherUserId, draft.id, saved.checkId!, {
      decision: "CONFIRM",
      expectedVersion: saved.version,
      expectedDecisionId: null,
    });
    const afterLecturerConfirm = await manuscriptAttributionService.decideAttributionCheck(
      project.id,
      lecturerId,
      draft.id,
      saved.checkId!,
      {
        decision: "CONFIRM",
        expectedVersion: saved.version,
        expectedDecisionId: null,
        orcidSharingConsent: true,
      },
    );
    const lecturerRowConsented = afterLecturerConfirm.proposedAuthors.find((a) => a.userId === lecturerId)!;
    expect(lecturerRowConsented.orcidSource).toBe("AUTHENTICATED");
    expect(lecturerRowConsented.orcidSharingConsent).toBe(true);

    // Export CRediT statement -> includes ORCID URI safely in text & LaTeX
    const stmt = await manuscriptAttributionService.statement(project.id, otherUserId, draft.id, snapshot.id);
    expect(stmt.text).toContain(`https://orcid.org/${orcid}`);
    expect(stmt.latex).toContain(`https://orcid.org/${orcid}`);

    // Research Integrity Center shows AUTHENTICATED_SHARED for lecturer & NOT_CONNECTED for owner (never blocking!)
    const integrityBefore = await manuscriptIntegrityService.overview(project.id, otherUserId, draft.id, snapshot.id);
    expect(integrityBefore.authorOrcidEvidence?.find((e) => e.userId === lecturerId)?.status).toBe("AUTHENTICATED_SHARED");
    expect(integrityBefore.authorOrcidEvidence?.find((e) => e.userId === otherUserId)?.status).toBe("NOT_CONNECTED");
    expect(integrityBefore.maySubmit).toBe(true);

    // Disconnect lecturer ORCID -> snapshot preserves provenance, Integrity Center reports CHANGED_SINCE_SNAPSHOT & still maySubmit!
    await orcidOAuthService.disconnect(lecturerId, { removeImportedRecords: false });
    const integrityAfter = await manuscriptIntegrityService.overview(project.id, otherUserId, draft.id, snapshot.id);
    expect(integrityAfter.authorOrcidEvidence?.find((e) => e.userId === lecturerId)?.status).toBe("CHANGED_SINCE_SNAPSHOT");
    expect(integrityAfter.authorOrcidEvidence?.find((e) => e.userId === lecturerId)?.snapshotOrcid).toBe(orcid);
    expect(integrityAfter.maySubmit).toBe(true);
  });
});
