import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CcfddlSeries } from "../conference-discovery.parse.js";

/**
 * Business rules of conference advice and discovery that had no test (Report 3):
 * BR-39 advice covers at most 5 active projects of the user, with at most 5 conferences per project,
 * BR-40 a project whose AI data policy is DISABLED is never sent to the AI,
 * BR-46 discovery never overwrites a conference that an administrator created or edited.
 */
const prisma = vi.hoisted(() => ({
  projectMember: { findMany: vi.fn() },
  project: { findFirst: vi.fn(), findMany: vi.fn() },
  researchPlan: { findMany: vi.fn() },
  conference: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
}));
const llm = vi.hoisted(() => ({ cachedGenerateJSON: vi.fn() }));

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));
vi.mock("../../llm/llm.run.js", () => llm);
vi.mock("../../user-ai/user-ai.runtime.js", () => ({ withProjectAi: async (_userId: string, _projectId: string, work: () => unknown) => work() }));
vi.mock("../../../infrastructure/cache.js", () => ({ cache: { get: vi.fn(), set: vi.fn() } }));
vi.mock("../../../infrastructure/queue.js", () => ({ apiSyncQueue: { add: vi.fn(), getJobs: vi.fn(async () => []) } }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: vi.fn() } }));

const { conferenceRecommendationService } = await import("../conference-recommendation.service.js");
const { conferenceDiscoveryService } = await import("../conference-discovery.service.js");

const USER = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const now = new Date();
const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

function conference(index: number) {
  return {
    id: `c${index}`, slug: `conf-${index}`, acronym: `CONF${index}`, name: `Conference on Language Models ${index}`, edition: 2027,
    websiteUrl: null, cfpUrl: null, city: null, country: null, format: "IN_PERSON",
    researchAreas: ["Natural Language Processing"], topics: ["large language models", "question answering"],
    paperTypes: ["FULL"], pageLimit: null, coreRank: "A", rankSource: null, ccfRank: null, scopusIndexed: true, indexing: [],
    publisher: null, abstractDeadline: null, submissionDeadline: inDays(60 + index), notificationDate: null, cameraReadyDate: null,
    eventStartDate: null, eventEndDate: null, datesConfirmed: true, sourceNote: null, lastVerifiedAt: null,
    status: "PUBLISHED", source: "CCFDDL", externalId: null, lastSyncedAt: null, adminEditedAt: null, updatedAt: now, createdAt: now,
  };
}

function project(index: number, aiDataPolicy = "ENABLED") {
  return {
    id: `p${index}`, title: `Vietnamese question answering ${index}`, description: "Large language models for question answering",
    researchField: "Natural Language Processing", researchAreas: ["Natural Language Processing"],
    researchKeywords: ["Large language models", "Question answering"], researchStage: "DESIGN", status: "ACTIVE",
    aiDataPolicy, updatedAt: now,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prisma.projectMember.findMany.mockResolvedValue([]);
  prisma.researchPlan.findMany.mockResolvedValue([]);
  prisma.conference.findMany.mockResolvedValue(Array.from({ length: 12 }, (_, i) => conference(i + 1)));
});

describe("BR-39 scope of conference advice", () => {
  it("asks the database for at most 5 active, not archived projects of the user", async () => {
    prisma.project.findMany.mockResolvedValue([]);
    await conferenceRecommendationService.recommend(USER, { locale: "en", minLeadDays: 7 });
    expect(prisma.project.findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 5,
      where: expect.objectContaining({ deletedAt: null, archivedAt: null, status: { in: ["PLANNING", "ACTIVE"] } }),
    }));
  });

  it("returns at most 5 conferences per project, with or without the AI", async () => {
    prisma.project.findMany.mockResolvedValue([project(1, "DISABLED"), project(2)]);
    // The AI proposes all 12 candidates; only 5 are kept.
    llm.cachedGenerateJSON.mockImplementation(async (options: { prompt?: string; user?: string }) => {
      const ids = [...JSON.stringify(options).matchAll(/"(c\d+)"/g)].map((m) => m[1]);
      return { summary: "Submit early.", recommendations: [...new Set(ids)].map((candidate) => ({ candidate, fitScore: 80, reasons: ["fit"], readiness: "ON_TRACK" })) };
    });
    const { projects } = await conferenceRecommendationService.recommend(USER, { locale: "en", minLeadDays: 7 });
    expect(projects).toHaveLength(2);
    for (const result of projects) expect(result.recommendations.length).toBeLessThanOrEqual(5);
    expect(projects[0]!.recommendations).toHaveLength(5);
    expect(projects[1]!.source).toBe("ai");
  });
});

describe("BR-40 projects with the AI data policy DISABLED", () => {
  it("never sends a DISABLED project to the AI and answers from the rules", async () => {
    prisma.project.findMany.mockResolvedValue([project(1, "DISABLED")]);
    const { projects } = await conferenceRecommendationService.recommend(USER, { locale: "en", minLeadDays: 7 });
    expect(llm.cachedGenerateJSON).not.toHaveBeenCalled();
    expect(projects[0]!.source).toBe("rules");
    expect(projects[0]!.fallbackReason).toContain("AI policy is disabled");
  });

  it("still uses the AI for the user's other projects", async () => {
    prisma.project.findMany.mockResolvedValue([project(1, "DISABLED"), project(2)]);
    llm.cachedGenerateJSON.mockResolvedValue({ summary: "ok", recommendations: [{ candidate: "c1", fitScore: 90, reasons: ["fit"], readiness: "ON_TRACK" }] });
    await conferenceRecommendationService.recommend(USER, { locale: "en", minLeadDays: 7 });
    expect(llm.cachedGenerateJSON).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(llm.cachedGenerateJSON.mock.calls[0])).not.toContain("question answering 1");
  });
});

describe("BR-46 discovery and administrator rows", () => {
  const dataset: CcfddlSeries[] = [{
    title: "AAAI", description: "AAAI Conference on Artificial Intelligence", sub: "AI", rank: { ccf: "A", core: "A*" }, dblp: "aaai",
    confs: [{ year: now.getUTCFullYear() + 1, id: "aaai-next", timeline: [{ deadline: `${inDays(90).toISOString().slice(0, 10)} 23:59:59` }], timezone: "UTC-12", place: "Singapore" }],
  }];

  it("skips a conference an administrator edited", async () => {
    prisma.conference.findUnique.mockResolvedValueOnce({ ...conference(1), source: "CCFDDL", adminEditedAt: inDays(-3) });
    const summary = await conferenceDiscoveryService.run(now, dataset);
    expect(summary.skippedAdminEdited).toBe(1);
    expect(prisma.conference.update).not.toHaveBeenCalled();
    expect(prisma.conference.create).not.toHaveBeenCalled();
  });

  it("skips a conference an administrator created by hand", async () => {
    prisma.conference.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...conference(1), source: "MANUAL", adminEditedAt: null });
    const summary = await conferenceDiscoveryService.run(now, dataset);
    expect(summary.skippedAdminEdited).toBe(1);
    expect(prisma.conference.update).not.toHaveBeenCalled();
  });

  it("refreshes a synced row nobody edited", async () => {
    prisma.conference.findUnique.mockResolvedValueOnce({ ...conference(1), source: "CCFDDL", adminEditedAt: null });
    const summary = await conferenceDiscoveryService.run(now, dataset);
    expect(summary.updated).toBe(1);
    expect(prisma.conference.update).toHaveBeenCalledTimes(1);
  });
});
