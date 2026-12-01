import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../config/env.js", async (original) => {
  const { env } = await original<typeof import("../../../config/env.js")>();
  return {
    env: {
      ...env,
      ORCID_CLIENT_ID: "APP-SYNTHETIC-PUBLIC",
      ORCID_CLIENT_SECRET: "synthetic-public-secret",
      ORCID_BASE_URL: "https://orcid.org",
      ORCID_REDIRECT_URI: "https://lumigap.io.vn/integrations/orcid/callback",
    },
  };
});

vi.mock("../../../infrastructure/redis.js", () => ({
  redis: {
    get: vi.fn(async () => null),
    set: vi.fn(async () => "OK"),
    del: vi.fn(async () => 1),
  },
}));

import { env } from "../../../config/env.js";
import { mapOrcidPublicRecord, normalizeOrcidDoi } from "../orcid-import.mapper.js";
import {
  fetchOrcidPublicRecord,
  resetOrcidPublicTokenCacheForTests,
} from "../orcid-record.client.js";
import { buildLecturerMatch } from "../../projects/lecturer-match-evidence.js";
import type { PublicAcademicProfile } from "@trend/shared-types";

describe("ORCID Public Record Mapper & Client", () => {
  const validOrcid = "0000-0002-1825-0097";

  beforeEach(() => {
    resetOrcidPublicTokenCacheForTests();
    env.ORCID_BASE_URL = "https://orcid.org";
    env.ORCID_CLIENT_ID = "APP-SYNTHETIC-PUBLIC";
    env.ORCID_CLIENT_SECRET = "synthetic-public-secret";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes DOIs and rejects malformed values", () => {
    expect(normalizeOrcidDoi("https://doi.org/10.1145/1234567.890")).toBe("10.1145/1234567.890");
    expect(normalizeOrcidDoi("DOI: 10.1000/XYZ-1")).toBe("10.1000/xyz-1");
    expect(normalizeOrcidDoi("not-a-doi")).toBeUndefined();
    expect(normalizeOrcidDoi("javascript:alert(1)")).toBeUndefined();
  });

  it("maps all affiliation summaries, preserves dates and bounds results across groups", () => {
    const education = (putCode: number) => ({ "education-summary": {
      "put-code": putCode, organization: { name: `University ${putCode}` },
      "start-date": { year: { value: "2020" }, month: { value: "09" } },
      "end-date": { year: { value: "2024" }, month: { value: "06" } },
    } });
    const mapped = mapOrcidPublicRecord({ "activities-summary": { educations: { "affiliation-group": [
      { summaries: [education(1), education(1), ...Array.from({ length: 60 }, (_, index) => education(index + 2))] },
      { summaries: [education(100)] },
    ] } } }, validOrcid);
    expect(mapped.educations).toHaveLength(50);
    expect(mapped.educations.slice(0, 2).map(item => item.putCode)).toEqual(["1", "2"]);
    expect(mapped.educations[0]).toMatchObject({ startYear: 2020, startMonth: 9, endYear: 2024, endMonth: 6 });
    expect(mapped.educations.some(item => item.putCode === "100")).toBe(false);
  });

  it("maps ORCID v3.0 public record with provenance, preprint/published preference, and URL sanitization", () => {
    const raw = {
      person: {
        biography: { content: "  Researcher in Graph Neural Networks and Scientific Retrieval.  " },
        keywords: {
          keyword: [
            { "put-code": 11, content: "Graph Neural Networks", source: { "source-name": { value: "Dr. Author" } } },
            { "put-code": 12, content: "graph neural networks" },
            { "put-code": 13, content: "Citation Integrity" },
          ],
        },
        "researcher-urls": {
          "researcher-url": [
            { "put-code": 21, "url-name": "Lab Page", url: { value: "https://lab.example.edu/gnn" } },
            { "put-code": 22, "url-name": "XSS", url: { value: "javascript:alert(1)" } },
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
                    "put-code": 31,
                    organization: { name: "FPT University" },
                    "department-name": "Computer Science",
                    "role-title": "PhD in Computer Science",
                    "start-date": { year: { value: "2018" } },
                    "end-date": { year: { value: "2022" } },
                    source: {
                      "source-name": { value: "FPT University Registry" },
                      "source-client-id": { path: "APP-ORG-001" },
                    },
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
                    "put-code": 41,
                    organization: { name: "LumiGap Research Lab" },
                    "role-title": "Senior Lecturer",
                    "start-date": { year: { value: "2023" } },
                    source: { "source-orcid": { path: validOrcid } },
                  },
                },
              ],
            },
          ],
        },
        works: {
          group: [
            {
              "external-ids": {
                "external-id": [
                  {
                    "external-id-type": "doi",
                    "external-id-value": "https://doi.org/10.1000/gnn-2025",
                    "external-id-relationship": "self",
                  },
                ],
              },
              "work-summary": [
                {
                  "put-code": 101,
                  "display-index": "2",
                  type: "preprint",
                  title: { title: { value: "Graph Neural Networks for Literature Gap Discovery (Preprint)" } },
                  "publication-date": { year: { value: "2024" } },
                },
                {
                  "put-code": 102,
                  "display-index": "1",
                  type: "journal-article",
                  title: { title: { value: "Graph Neural Networks for Literature Gap Discovery" } },
                  "journal-title": { value: "Journal of Scholarly Computing" },
                  "publication-date": { year: { value: "2025" } },
                  source: { "source-name": { value: "Crossref" }, "source-client-id": { path: "APP-CROSSREF" } },
                },
              ],
            },
          ],
        },
      },
    };

    const mapped = mapOrcidPublicRecord(raw, validOrcid);
    expect(mapped.biography).toBe("Researcher in Graph Neural Networks and Scientific Retrieval.");
    expect(mapped.keywords.map((k) => k.value)).toEqual(["Graph Neural Networks", "Citation Integrity"]);
    expect(mapped.websites).toHaveLength(1);
    expect(mapped.websites[0]?.url).toBe("https://lab.example.edu/gnn");

    expect(mapped.educations).toHaveLength(1);
    expect(mapped.educations[0]).toMatchObject({
      organizationName: "FPT University",
      assertionOrigin: "ORGANIZATION_ASSERTED",
      startYear: 2018,
      endYear: 2022,
    });
    expect(mapped.employments).toHaveLength(1);
    expect(mapped.employments[0]?.assertionOrigin).toBe("ORCID_RECORD_HOLDER");

    // Must prefer published journal-article over preprint in the same work group
    expect(mapped.works).toHaveLength(1);
    expect(mapped.works[0]).toMatchObject({
      putCode: "102",
      title: "Graph Neural Networks for Literature Gap Discovery",
      isPreprint: false,
      publicationYear: 2025,
      journalTitle: "Journal of Scholarly Computing",
      doi: "10.1000/gnn-2025",
      assertionOrigin: "ORGANIZATION_ASSERTED",
    });
  });

  it("acquires /read-public token via client_credentials and fetches official pub.orcid.org v3.0 record", async () => {
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://orcid.org/oauth/token") {
        expect(init?.redirect).toBe("error");
        expect(String(init?.body)).toContain("grant_type=client_credentials");
        expect(String(init?.body)).toContain("scope=%2Fread-public");
        return Response.json({
          access_token: "synthetic-public-read-token",
          token_type: "bearer",
          scope: "/read-public",
          expires_in: 3600,
        });
      }
      if (url === `https://pub.orcid.org/v3.0/${validOrcid}/record`) {
        expect(init?.redirect).toBe("error");
        expect((init?.headers as Record<string, string>)?.Accept).toBe("application/vnd.orcid+json");
        expect((init?.headers as Record<string, string>)?.Authorization).toBe(
          "Bearer synthetic-public-read-token",
        );
        return Response.json({ person: {}, "activities-summary": {} });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const record = await fetchOrcidPublicRecord(validOrcid, "PRODUCTION");
    expect(record).toEqual({ person: {}, "activities-summary": {} });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second call uses cached token (only 1 additional record fetch, not token fetch)
    await fetchOrcidPublicRecord(validOrcid, "PRODUCTION");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects invalid ORCID checksums, environment mismatches, and rate-limit responses safely", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchOrcidPublicRecord("0000-0002-1825-0098", "PRODUCTION")).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(fetchOrcidPublicRecord(validOrcid, "SANDBOX")).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      new Response("rate limited secret", { status: 429 }),
    );
    await expect(fetchOrcidPublicRecord(validOrcid, "PRODUCTION")).rejects.toMatchObject({
      statusCode: 429,
      code: "ORCID_RATE_LIMITED",
    });
  });

  it("includes visible production ORCID-imported works in mentor match evidence without duplicating or using sandbox records", () => {
    const profile = {
      userId: "u1",
      displayName: "Dr. Mentor",
      academicType: "lecturer",
      positionCategory: "LECTURER",
      positionSource: "PREDEFINED",
      profileVisibility: "PUBLIC",
      discoverability: { showInResearcherSearch: true, allowCollaborationRequests: true },
      affiliation: {},
      researchInterests: [],
      expertiseAreas: ["Graph Neural Networks"],
      skills: [],
      researchKeywords: [],
      externalIdentities: [],
      academicIdentityLinks: [
        {
          id: "id-1",
          provider: "ORCID",
          identifier: validOrcid,
          profileUrl: `https://orcid.org/${validOrcid}`,
          connectionMethod: "OAUTH",
          status: "CONNECTED",
          verificationStatus: "PROVIDER_CONNECTED",
          visibility: "PUBLIC",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      featuredWorks: [
        {
          kind: "PAPER",
          title: "Graph Neural Networks for Literature Gap Discovery",
          year: 2025,
          source: "ORCID",
          canonical: false,
          visibility: "PUBLIC",
        },
      ],
      orcidImportedRecords: [
        {
          id: "rec-prod",
          orcid: validOrcid,
          environment: "PRODUCTION",
          recordType: "WORK",
          sourceKey: "put:102",
          title: "Graph Neural Networks for Literature Gap Discovery",
          publicationYear: 2025,
          isPreprint: false,
          doi: "10.1000/gnn-2025",
          externalIds: [],
          assertionOrigin: "ORGANIZATION_ASSERTED",
          reconciliationStatus: "MATCHED_LUMIGAP_PAPER",
          visibility: "PUBLIC",
          lastSeenAt: new Date().toISOString(),
          importedAt: new Date().toISOString(),
        },
        {
          id: "rec-sandbox",
          orcid: validOrcid,
          environment: "SANDBOX",
          recordType: "WORK",
          sourceKey: "put:999",
          title: "Graph Neural Networks Sandbox Fake Paper",
          publicationYear: 2025,
          isPreprint: false,
          externalIds: [],
          assertionOrigin: "ORCID_RECORD_HOLDER",
          reconciliationStatus: "IMPORTED_FROM_ORCID",
          visibility: "PUBLIC",
          lastSeenAt: new Date().toISOString(),
          importedAt: new Date().toISOString(),
        },
      ],
      supportAvailability: { enabled: true, types: [], preferredTopics: [] },
      reviewAvailability: { enabled: false, types: [], preferredTopics: [] },
      verificationStatus: "VERIFIED",
      points: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as unknown as PublicAcademicProfile;

    const evidence = buildLecturerMatch(
      { topics: ["Graph Neural Networks"], methodologies: [], needs: "" },
      { areas: [], methodologies: [], capabilities: [] },
      profile,
      [],
      true,
    );

    // Deduplicated to 1 paper (not doubled with featuredWork), and sandbox paper excluded!
    expect(evidence.publications).toHaveLength(1);
    expect(evidence.publications[0]).toMatchObject({
      title: "Graph Neural Networks for Literature Gap Discovery",
      attribution: "LINKED_IDENTITY",
    });
  });
});
