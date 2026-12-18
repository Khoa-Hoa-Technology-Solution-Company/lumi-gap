import { beforeEach, describe, expect, it, vi } from "vitest";

const OWNER = "11111111-1111-4111-8111-111111111111";
const BRIEF = "22222222-2222-4222-8222-222222222222";
const RUN = "33333333-3333-4333-8333-333333333333";
const PROJECT = "44444444-4444-4444-8444-444444444444";

const mocks = vi.hoisted(() => ({
  prisma: {
    researchBrief: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    trendForecastRun: { findFirst: vi.fn() },
    trendForecastTopic: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    paper: { findMany: vi.fn() },
    paperTopic: { findMany: vi.fn() },
    project: { findUnique: vi.fn() },
    gapAnalysis: { findUnique: vi.fn() },
    researchGap: { count: vi.fn() },
    screeningRound: { findFirst: vi.fn() },
    projectPaper: { findUnique: vi.fn() },
  },
  submitScreening: vi.fn(),
  scheduleExtraction: vi.fn(),
  gapEvidenceIds: vi.fn(),
  createProject: vi.fn(),
  addPaper: vi.fn(),
  saveTask: vi.fn(),
  createSnapshot: vi.fn(),
  follow: vi.fn(),
  fetchCoverage: vi.fn(),
  charge: vi.fn(),
  refund: vi.fn(),
  queueAdd: vi.fn(),
  generateJson: vi.fn(),
}));
vi.mock("../../credits/credit.service.js", () => ({ creditService: { chargeCreditsChecked: mocks.charge, refundCreditsOnce: mocks.refund } }));
vi.mock("../../../infrastructure/queue.js", () => ({ aiJobsQueue: { add: mocks.queueAdd } }));
vi.mock("../../user-ai/user-ai.runtime.js", () => ({ aiModel: () => "test-model", withUserAi: (_user: string, op: () => unknown) => op() }));
vi.mock("../../llm/llm.run.js", () => ({ cachedGenerateJSON: mocks.generateJson }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => mocks.prisma }));
vi.mock("../../trends/trend.service.js", () => ({ findUserId: (id: string) => Promise.resolve(id) }));
vi.mock("../../retrieval/retriever.js", () => ({ retrieve: vi.fn().mockResolvedValue([]) }));
vi.mock("../../projects/project.service.js", () => ({ projectService: { createProject: mocks.createProject, addPaperToProject: mocks.addPaper } }));
vi.mock("../../projects/screening.service.js", () => ({ screeningService: { submit: mocks.submitScreening } }));
vi.mock("../../projects/project-auto-extraction.service.js", () => ({ scheduleProjectAutoExtraction: mocks.scheduleExtraction }));
vi.mock("../../gaps/brief-gap-evidence.js", () => ({ briefGapEvidencePaperIds: mocks.gapEvidenceIds }));
vi.mock("../../projects/project-tasks.service.js", () => ({ projectTasksService: { save: mocks.saveTask } }));
vi.mock("../../projects/project-trends.service.js", () => ({ projectTrendsService: { create: mocks.createSnapshot } }));
vi.mock("../../trends/trend-follow.service.js", () => ({ trendFollowService: { create: mocks.follow } }));

vi.mock("../../trends/trend-forecast-coverage.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../trends/trend-forecast-coverage.js")>()),
  fetchTopicLensCoverage: mocks.fetchCoverage,
}));

import { researchBriefQuestionsJob, researchBriefService } from "../research-brief.service.js";
import { LlmContentError } from "../../llm/gemini.client.js";
import { OpenAlexBudgetError } from "../../trends/trend.openalex-client.js";

const now = new Date("2026-12-07T00:00:00Z");
const selected = { question: "Why does X happen?", scope: "scope", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: null, edited: false };
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: BRIEF, ownerId: OWNER, status: "DRAFT", sourceKind: "FORECAST_TOPIC", forecastRunId: RUN, topicId: "T1", topicName: "Graph learning", subfieldName: "AI",
    directionKind: null, language: "vi", sourceSnapshot: { probability: 0.4 }, seedPaperIds: [], questions: [], selectedQuestion: null, coverage: null,
    gapAnalysisId: null, projectId: null, createdAt: now, updatedAt: now,
    questionsStatus: "template", questionsError: null, questionsCreditTxId: null, questionsRequestedAt: null, ...overrides,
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
    const body = { project: { title: "T", researchAreas: ["AI"] }, attachSeedPapers: true, attachGapPapers: true, followTopic: false } as never;
    beforeEach(() => { mocks.gapEvidenceIds.mockResolvedValue([]); });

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
      expect(result).toEqual({ projectId: PROJECT, skippedPaperIds: ["55555555-5555-4555-8555-555555555555"], includedPaperIds: [], notIncludedPaperIds: [], tasksCreated: 3, followed: false, trendSnapshotSaved: true });
      expect(mocks.follow).not.toHaveBeenCalled();
    });

    it("adds the gap analysis evidence papers first, marks them included through screening, then the other seed papers", async () => {
      const GAP_A = "66666666-6666-4666-8666-666666666666", GAP_B = "77777777-7777-4777-8777-777777777777", SEED = "55555555-5555-4555-8555-555555555555";
      const ANALYSIS = "88888888-8888-4888-8888-888888888888";
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ selectedQuestion: selected, seedPaperIds: [SEED, GAP_A], gapAnalysisId: ANALYSIS }));
      mocks.gapEvidenceIds.mockResolvedValue([GAP_A, GAP_B]);
      mocks.prisma.paper.findMany.mockResolvedValue([GAP_A, GAP_B, SEED].map((id) => ({ id, legacyMongoId: null })));
      const tx = { researchBrief: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) }, researchPlan: { update: vi.fn() }, projectActivity: { create: vi.fn() } };
      mocks.createProject.mockImplementation(async (_data: unknown, _owner: string, after: (t: unknown, p: { id: string }, o: string) => Promise<void>) => { await after(tx, { id: PROJECT }, OWNER); return { _id: PROJECT }; });
      mocks.addPaper.mockResolvedValue(undefined);
      mocks.prisma.screeningRound.findFirst.mockImplementation(async ({ where }: { where: { paperId: string } }) => ({ id: `round-${where.paperId}`, status: "NOT_REVIEWED" }));
      mocks.submitScreening.mockImplementation(async (_p: string, _a: string, roundId: string) => { if (roundId === `round-${GAP_B}`) throw new Error("screening closed"); });
      mocks.prisma.projectPaper.findUnique.mockResolvedValue({ screeningStatus: "INCLUDED" });
      mocks.saveTask.mockResolvedValue({});
      mocks.createSnapshot.mockResolvedValue({});

      const result = await researchBriefService.createProject(OWNER, BRIEF, body);

      expect(mocks.gapEvidenceIds).toHaveBeenCalledWith(OWNER, ANALYSIS);
      // Evidence first, and the seed paper that is also evidence is added once.
      expect(mocks.addPaper.mock.calls.map((call) => call[1])).toEqual([GAP_A, GAP_B, SEED]);
      expect(mocks.addPaper.mock.calls[0]![3]).toContain("phân tích khoảng trống");
      expect(mocks.submitScreening).toHaveBeenCalledTimes(2);
      expect(mocks.submitScreening).toHaveBeenCalledWith(PROJECT, OWNER, `round-${GAP_A}`, expect.objectContaining({ decision: "INCLUDE", expectedRevision: 1, confirmed: true }));
      expect(result).toMatchObject({ skippedPaperIds: [], includedPaperIds: [GAP_A], notIncludedPaperIds: [GAP_B] });
      expect(mocks.scheduleExtraction).toHaveBeenCalledWith(PROJECT);
    });

    it("does not read the gap analysis when attachGapPapers is false", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ selectedQuestion: selected, gapAnalysisId: "88888888-8888-4888-8888-888888888888" }));
      const tx = { researchBrief: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) }, researchPlan: { update: vi.fn() }, projectActivity: { create: vi.fn() } };
      mocks.createProject.mockImplementation(async (_data: unknown, _owner: string, after: (t: unknown, p: { id: string }, o: string) => Promise<void>) => { await after(tx, { id: PROJECT }, OWNER); return { _id: PROJECT }; });
      mocks.saveTask.mockResolvedValue({});
      mocks.createSnapshot.mockResolvedValue({});
      const result = await researchBriefService.createProject(OWNER, BRIEF, { project: { title: "T" }, attachSeedPapers: true, attachGapPapers: false, followTopic: false } as never);
      expect(mocks.gapEvidenceIds).not.toHaveBeenCalled();
      expect(mocks.submitScreening).not.toHaveBeenCalled();
      expect(mocks.scheduleExtraction).not.toHaveBeenCalled();
      expect(result).toMatchObject({ includedPaperIds: [], notIncludedPaperIds: [] });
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

  describe("AI questions", () => {
    const SEED = "55555555-5555-4555-8555-555555555555";
    const SEED2 = "66666666-6666-4666-8666-666666666666";
    const TX = "77777777-7777-4777-8777-777777777777";
    const snapshot = { decisionYear: 2025, horizon: 2, probability: 0.62, outlook: "possible", signals: { firstHalfShareChangePct: 12.4, lastYearShareChangePct: 8, longTrendPctPerYear: 3, neighborShareChangePct: 1, secondaryAttentionChangePct: 2, acceleration: "same", papersLastYear: 40 } };
    const template = { question: "Does X hold in practice?", scope: "s", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: "reproducibility", origin: "template" };
    const queuedRow = (overrides: Record<string, unknown> = {}) => row({ seedPaperIds: [SEED, SEED2], sourceSnapshot: snapshot, directionKind: "reproducibility", questions: [template], questionsStatus: "queued", questionsCreditTxId: TX, ...overrides });
    const aiOutput = { questions: [
      { question: "Can method A be reproduced on dataset B?", scope: "dataset B", whyNow: "Share may rise by 12.4%.", evidenceToSeek: "replications", paperIds: ["P1"], kind: "reproducibility" },
      { question: "Does method A transfer to setting C?", scope: "setting C", whyNow: "", evidenceToSeek: "benchmarks", paperIds: ["P2"], kind: "reproducibility" },
    ] };

    beforeEach(() => {
      mocks.charge.mockResolvedValue({ id: TX });
      mocks.queueAdd.mockResolvedValue(undefined);
      mocks.prisma.researchBrief.updateMany.mockResolvedValue({ count: 1 });
    });

    it("does not queue or charge a brief without seed papers", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row());
      const result = await researchBriefService.requestQuestions(OWNER, BRIEF);
      expect(result).toMatchObject({ queued: false, reason: "no_seed_papers", creditCost: 0 });
      expect(mocks.charge).not.toHaveBeenCalled();
      expect(mocks.queueAdd).not.toHaveBeenCalled();
    });

    it("refuses a converted brief and a brief already generating", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValueOnce(row({ status: "CONVERTED", projectId: PROJECT }));
      await expect(researchBriefService.requestQuestions(OWNER, BRIEF)).rejects.toMatchObject({ statusCode: 409 });
      mocks.prisma.researchBrief.findFirst.mockResolvedValueOnce(row({ seedPaperIds: [SEED], questionsStatus: "queued" }));
      await expect(researchBriefService.requestQuestions(OWNER, BRIEF)).rejects.toMatchObject({ statusCode: 409 });
      expect(mocks.charge).not.toHaveBeenCalled();
    });

    it("charges, marks queued and enqueues the job", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ seedPaperIds: [SEED] }));
      const result = await researchBriefService.requestQuestions(OWNER, BRIEF);
      expect(result).toMatchObject({ queued: true, reason: null, creditCost: 5 });
      expect(mocks.charge).toHaveBeenCalledWith(expect.objectContaining({ userId: OWNER, action: "generate_brief_questions", amount: 5, targetKind: "research_brief", targetId: BRIEF }));
      expect(mocks.prisma.researchBrief.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ questionsStatus: "queued", questionsCreditTxId: TX }) }));
      expect(mocks.queueAdd).toHaveBeenCalledWith("research-brief-questions", { briefId: BRIEF }, expect.objectContaining({ jobId: expect.stringContaining(`brief-questions-${BRIEF}-`) }));
    });

    it("refunds and conflicts when the conditional claim loses a race", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ seedPaperIds: [SEED] }));
      mocks.prisma.researchBrief.updateMany.mockResolvedValue({ count: 0 });
      await expect(researchBriefService.requestQuestions(OWNER, BRIEF)).rejects.toMatchObject({ statusCode: 409 });
      expect(mocks.refund).toHaveBeenCalledWith(expect.objectContaining({ transactionId: TX }));
      expect(mocks.queueAdd).not.toHaveBeenCalled();
    });

    it("refunds and marks failed when the enqueue fails", async () => {
      mocks.prisma.researchBrief.findFirst.mockResolvedValue(row({ seedPaperIds: [SEED] }));
      mocks.queueAdd.mockRejectedValue(new Error("redis down"));
      await expect(researchBriefService.requestQuestions(OWNER, BRIEF)).rejects.toThrow("redis down");
      expect(mocks.refund).toHaveBeenCalledWith(expect.objectContaining({ transactionId: TX }));
      expect(mocks.prisma.researchBrief.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ questionsStatus: "failed" }) }));
    });

    describe("process", () => {
      beforeEach(() => {
        mocks.prisma.researchBrief.findUnique.mockResolvedValue(queuedRow());
        mocks.prisma.paper.findMany.mockResolvedValue([
          { id: SEED, legacyMongoId: null, title: "Paper one", publicationYear: 2024, abstractText: "abstract one" },
          { id: SEED2, legacyMongoId: null, title: "Paper two", publicationYear: 2023, abstractText: "abstract two" },
        ]);
        // Mimic cachedGenerateJSON: run validate on the output.
        mocks.generateJson.mockImplementation(async (args: { validate: (value: unknown) => unknown }) => args.validate(aiOutput));
      });

      it("skips a brief it cannot claim", async () => {
        mocks.prisma.researchBrief.updateMany.mockResolvedValue({ count: 0 });
        await researchBriefQuestionsJob.process(BRIEF);
        expect(mocks.generateJson).not.toHaveBeenCalled();
      });

      it("writes ai questions before the template and keeps the charge on a cache miss", async () => {
        await researchBriefQuestionsJob.process(BRIEF);
        const call = mocks.prisma.researchBrief.updateMany.mock.calls.find(([arg]) => arg.data.questionsStatus === "ready")![0];
        const questions = call.data.questions as Array<{ origin: string; paperIds: string[] }>;
        expect(questions.map((item) => item.origin)).toEqual(["ai", "ai", "template"]);
        expect(questions[0]!.paperIds).toEqual([SEED]);
        expect(mocks.refund).not.toHaveBeenCalled();
      });

      it("uses the cache on a first request", async () => {
        await researchBriefQuestionsJob.process(BRIEF);
        expect(mocks.generateJson.mock.calls[0]![0].bypassCache).toBeFalsy();
      });

      it("skips the cache and lists the earlier questions on a suggest-again", async () => {
        const earlier = { question: "An earlier AI question?", scope: "s", evidenceToSeek: "e", whyNow: "", paperIds: [], kind: "reproducibility", origin: "ai" };
        mocks.prisma.researchBrief.findUnique.mockResolvedValue(queuedRow({ questions: [earlier, template] }));
        await researchBriefQuestionsJob.process(BRIEF);
        const first = mocks.generateJson.mock.calls[0]![0] as { bypassCache?: boolean; prompt: string };
        expect(first.bypassCache).toBe(true);
        expect(first.prompt).toContain("EARLIER SUGGESTIONS");
        expect(first.prompt).toContain("An earlier AI question?");
        const call = mocks.prisma.researchBrief.updateMany.mock.calls.find(([arg]) => arg.data.questionsStatus === "ready")![0];
        const questions = call.data.questions as Array<{ origin: string; question: string }>;
        expect(questions.map((item) => item.question)).not.toContain("An earlier AI question?");
        expect(questions.map((item) => item.origin)).toEqual(["ai", "ai", "template"]);
      });

      it("refunds when the answer came from the cache", async () => {
        mocks.generateJson.mockImplementation(async (args: { validate: (value: unknown) => unknown; onCacheHit: () => void }) => { args.onCacheHit(); return args.validate(aiOutput); });
        await researchBriefQuestionsJob.process(BRIEF);
        expect(mocks.refund).toHaveBeenCalledTimes(1);
        expect(mocks.refund).toHaveBeenCalledWith(expect.objectContaining({ transactionId: TX }));
      });

      it("asks again once, then marks failed and refunds once", async () => {
        mocks.generateJson.mockImplementation(async (args: { validate: (value: unknown) => unknown }) => args.validate({ questions: [{ question: "x" }] }));
        await researchBriefQuestionsJob.process(BRIEF);
        expect(mocks.generateJson).toHaveBeenCalledTimes(2);
        expect(mocks.generateJson.mock.calls[1]![0].bypassCache).toBe(true);
        const failed = mocks.prisma.researchBrief.updateMany.mock.calls.find(([arg]) => arg.data.questionsStatus === "failed")![0];
        expect(failed.data).toMatchObject({ questionsStatus: "failed", questionsCreditTxId: null });
        expect(mocks.refund).toHaveBeenCalledTimes(1);
      });

      it("does not refund twice when the failure update was already claimed", async () => {
        mocks.generateJson.mockRejectedValue(new LlmContentError("bad"));
        mocks.prisma.researchBrief.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
        await researchBriefQuestionsJob.process(BRIEF);
        expect(mocks.refund).not.toHaveBeenCalled();
      });
    });
  });
});
