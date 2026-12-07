import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const BRIEF = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";
const PROJECT = "44444444-4444-4444-8444-444444444444";

const mocks = vi.hoisted(() => ({
  prisma: {
    researchBrief: { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    trendForecastRun: { findFirst: vi.fn() },
    trendForecastTopic: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    paper: { findMany: vi.fn() },
    paperTopic: { findMany: vi.fn() },
    project: { findUnique: vi.fn() },
    gapAnalysis: { findUnique: vi.fn() },
    researchGap: { count: vi.fn() },
  },
  createProject: vi.fn(),
  addPaper: vi.fn(),
  saveTask: vi.fn(),
  createSnapshot: vi.fn(),
  follow: vi.fn(),
  fetchCoverage: vi.fn(),
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.prisma }));
vi.mock("../../trends/trend.service.js", () => ({ findUserId: (id: string) => Promise.resolve(id) }));
vi.mock("../../retrieval/retriever.js", () => ({ retrieve: vi.fn().mockResolvedValue([]) }));
vi.mock("../../projects/project.service.js", () => ({ projectService: { createProject: mocks.createProject, addPaperToProject: mocks.addPaper } }));
vi.mock("../../projects/project-tasks.service.js", () => ({ projectTasksService: { save: mocks.saveTask } }));
vi.mock("../../projects/project-trends.service.js", () => ({ projectTrendsService: { create: mocks.createSnapshot } }));
vi.mock("../../trends/trend-follow.service.js", () => ({ trendFollowService: { create: mocks.follow } }));

vi.mock("../../trends/trend-forecast-coverage.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../trends/trend-forecast-coverage.js")>()),
  fetchTopicLensCoverage: mocks.fetchCoverage,
}));

import { researchBriefService } from "../research-brief.service.js";
import { OpenAlexBudgetError } from "../../trends/trend.openalex-client.js";

const now = new Date("2026-12-07T00:00:00Z");
const selected = { question: "Why does X happen?", scope: "scope", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: null, edited: false };
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: BRIEF, ownerId: OWNER, status: "DRAFT", sourceKind: "FORECAST_TOPIC", forecastRunId: RUN, topicId: "T1", topicName: "Graph learning", subfieldName: "AI",
    directionKind: null, language: "vi", sourceSnapshot: { probability: 0.4 }, seedPaperIds: [], questions: [], selectedQuestion: null, coverage: null,
    gapAnalysisId: null, projectId: null, createdAt: now, updatedAt: now, ...overrides,
  };
}

describe("researchBriefService", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.paper.findMany.mockResolvedValue([]);
  });

  it("returns the existing draft instead of creating a duplicate", async () => {
    mocks.prisma.researchBrief.findFirst.mockResolvedValue(row());
    const result = await researchBriefService.create(OWNER, { forecastRunId: RUN, topicId: "T1", language: "vi" });
    expect(result.created).toBe(false);
    expect(result.brief.id).toBe(BRIEF);
    expect(mocks.prisma.researchBrief.create).not.toHaveBeenCalled();
    expect(mocks.prisma.researchBrief.findFirst).toHaveBeenCalledWith({ where: { ownerId: OWNER, topicId: "T1", directionKind: null, status: "DRAFT" } });
  });

  it("rejects a flagged topic", async () => {
    mocks.prisma.researchBrief.findFirst.mockResolvedValue(null);
    mocks.prisma.trendForecastRun.findFirst.mockResolvedValue({ id: RUN, decisionYear: 2025, horizon: 2, dataCutoff: now, scopeVersion: "v" });
    mocks.prisma.trendForecastTopic.findUnique.mockResolvedValue({ topicId: "T1", topicName: "X", flagged: true });
    await expect(researchBriefService.create(OWNER, { forecastRunId: RUN, topicId: "T1", language: "vi" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.prisma.researchBrief.create).not.toHaveBeenCalled();
  });

  it("404s when the run or topic is missing", async () => {
    mocks.prisma.researchBrief.findFirst.mockResolvedValue(null);
    mocks.prisma.trendForecastRun.findFirst.mockResolvedValue(null);
    await expect(researchBriefService.create(OWNER, { forecastRunId: RUN, topicId: "T1", language: "vi" })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("re-reads the draft after losing a unique-violation race", async () => {
    mocks.prisma.researchBrief.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
    mocks.prisma.trendForecastRun.findFirst.mockResolvedValue({ id: RUN, decisionYear: 2025, horizon: 2, dataCutoff: now, scopeVersion: "v" });
    mocks.prisma.trendForecastTopic.findUnique.mockResolvedValue({ topicId: "T1", topicName: "Graph learning", subfieldName: "AI", probability: 0.4, outlook: "possible", signals: {}, flagged: false });
    mocks.prisma.paperTopic.findMany.mockResolvedValue([]);
    mocks.prisma.researchBrief.create.mockRejectedValue({ code: "P2002" });
    const result = await researchBriefService.create(OWNER, { forecastRunId: RUN, topicId: "T1", language: "vi" });
    expect(result).toMatchObject({ created: false, brief: { id: BRIEF } });
  });

  it("refuses to edit a converted brief", async () => {
    mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ status: "CONVERTED", projectId: PROJECT }));
    await expect(researchBriefService.update(OWNER, BRIEF, { status: "ARCHIVED" })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.prisma.researchBrief.updateMany).not.toHaveBeenCalled();
  });

  it("404s on a brief of another owner", async () => {
    mocks.prisma.researchBrief.findFirst.mockResolvedValue(null);
    await expect(researchBriefService.get(OWNER, BRIEF)).rejects.toMatchObject({ statusCode: 404 });
  });

  describe("createProject", () => {
    const body = { project: { title: "T", researchAreas: ["AI"] }, attachSeedPapers: true, followTopic: false } as never;

    it("returns 409 with the project id when the brief is already converted", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ status: "CONVERTED", projectId: PROJECT }));
      mocks.prisma.project.findUnique.mockResolvedValue({ id: PROJECT, legacyMongoId: null });
      await expect(researchBriefService.createProject(OWNER, BRIEF, body)).rejects.toMatchObject({ statusCode: 409, details: { projectId: PROJECT } });
      expect(mocks.createProject).not.toHaveBeenCalled();
    });

    it("requires a selected question", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row());
      await expect(researchBriefService.createProject(OWNER, BRIEF, body)).rejects.toMatchObject({ statusCode: 409 });
      expect(mocks.createProject).not.toHaveBeenCalled();
    });

    it("rolls back (throws) when the brief cannot be claimed inside the transaction", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ selectedQuestion: selected }));
      const tx = { researchBrief: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) }, researchPlan: { update: vi.fn() }, projectActivity: { create: vi.fn() } };
      mocks.createProject.mockImplementation(async (_data: unknown, _owner: string, after: (t: unknown, p: { id: string }, o: string) => Promise<void>) => { await after(tx, { id: PROJECT }, OWNER); return { _id: PROJECT }; });
      await expect(researchBriefService.createProject(OWNER, BRIEF, body)).rejects.toMatchObject({ statusCode: 409 });
      expect(tx.researchPlan.update).not.toHaveBeenCalled();
      expect(mocks.saveTask).not.toHaveBeenCalled();
    });

    it("claims the brief, fills the plan, then adds papers, tasks and a snapshot", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ selectedQuestion: selected, seedPaperIds: ["55555555-5555-4555-8555-555555555555"] }));
      mocks.prisma.paper.findMany.mockResolvedValue([{ id: "55555555-5555-4555-8555-555555555555", legacyMongoId: null, title: "P", publicationYear: 2024, citationCount: 3, doi: null }]);
      const tx = { researchBrief: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) }, researchPlan: { update: vi.fn() }, projectActivity: { create: vi.fn() } };
      mocks.createProject.mockImplementation(async (_data: unknown, _owner: string, after: (t: unknown, p: { id: string }, o: string) => Promise<void>) => { await after(tx, { id: PROJECT }, OWNER); return { _id: PROJECT }; });
      mocks.addPaper.mockRejectedValue(new Error("duplicate"));
      mocks.saveTask.mockResolvedValue({});
      mocks.createSnapshot.mockResolvedValue({});
      const result = await researchBriefService.createProject(OWNER, BRIEF, body);
      expect(tx.researchBrief.updateMany).toHaveBeenCalledWith({ where: { id: BRIEF, ownerId: OWNER, status: "DRAFT" }, data: { status: "CONVERTED", projectId: PROJECT } });
      expect(tx.researchPlan.update).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: PROJECT }, data: expect.objectContaining({ scope: "scope", searchStrategy: "Graph learning" }) }));
      expect(result).toEqual({ projectId: PROJECT, skippedPaperIds: ["55555555-5555-4555-8555-555555555555"], tasksCreated: 3, followed: false, trendSnapshotSaved: true });
      expect(mocks.follow).not.toHaveBeenCalled();
    });
  });

  describe("computeCoverage", () => {
    const lens = (kind: string, coverage: number) => ({ kind, yearFrom: 2022, yearTo: 2024, topicPapers: 100, lensPapers: coverage * 100, coverage, searchTerms: [], computedAt: now.toISOString() });

    it("copies the forecast coverage and fetches only the missing lenses, writing them back to the forecast", async () => {
      const brief = row({ sourceSnapshot: { decisionYear: 2025 } });
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(brief);
      mocks.prisma.trendForecastTopic.findUnique.mockResolvedValue({ id: "ft1", coverage: { transfer: lens("transfer", 0.1) } });
      mocks.fetchCoverage.mockResolvedValue([lens("reproducibility", 0.02), lens("field-validation", 0.3)]);
      const result = await researchBriefService.computeCoverage(OWNER, BRIEF);
      expect(mocks.fetchCoverage).toHaveBeenCalledWith("T1", ["reproducibility", "field-validation"], 2024);
      expect(mocks.prisma.trendForecastTopic.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "ft1" } }));
      const saved = mocks.prisma.researchBrief.update.mock.calls[0]![0].data.coverage as Array<{ kind: string }>;
      expect(saved.map((item) => item.kind)).toEqual(["reproducibility", "transfer", "field-validation"]);
      expect(result.unavailableReason).toBeNull();
    });

    it("covers only the direction lens and skips OpenAlex when the forecast has it", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ directionKind: "transfer" }));
      mocks.prisma.trendForecastTopic.findUnique.mockResolvedValue({ id: "ft1", coverage: { transfer: lens("transfer", 0.1) } });
      await researchBriefService.computeCoverage(OWNER, BRIEF);
      expect(mocks.fetchCoverage).not.toHaveBeenCalled();
      expect(mocks.prisma.researchBrief.update.mock.calls[0]![0].data.coverage).toEqual([lens("transfer", 0.1)]);
    });

    it("reports an exhausted OpenAlex budget instead of falling back", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ directionKind: "transfer" }));
      mocks.prisma.trendForecastTopic.findUnique.mockResolvedValue(null);
      mocks.fetchCoverage.mockRejectedValue(new OpenAlexBudgetError("budget reserved for sync"));
      const result = await researchBriefService.computeCoverage(OWNER, BRIEF);
      expect(result.unavailableReason).toBe("openalex_budget_exhausted");
      expect(mocks.prisma.researchBrief.update.mock.calls[0]![0].data.coverage).toEqual([]);
    });
  });
});
