import { randomUUID } from "node:crypto";
import type {
  ComputeBriefCoverageResponse,
  CreateProjectFromBriefResponse,
  GenerateBriefQuestionsResponse,
  LensCoverage,
  ResearchBrief,
  ResearchBriefQuestion,
  ResearchBriefSeedPaper,
  ResearchBriefSelectedQuestion,
  ResearchBriefSourceSnapshot,
  ResearchBriefSummary,
  TrendForecastLanguage,
  TrendForecastResearchKind,
  TrendForecastSignals,
} from "@trend/shared-types";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { parseDatabaseId, publicDatabaseId } from "../../infrastructure/database/database-id.js";
import { logger } from "../../infrastructure/logger.js";
import { aiJobsQueue } from "../../infrastructure/queue.js";
import { creditService } from "../credits/credit.service.js";
import { getAiActionCost } from "../credits/credit-policy.js";
import { LlmContentError } from "../llm/gemini.client.js";
import { cachedGenerateJSON } from "../llm/llm.run.js";
import { aiModel, withUserAi } from "../user-ai/user-ai.runtime.js";
import { projectService } from "../projects/project.service.js";
import { screeningService } from "../projects/screening.service.js";
import { briefGapEvidencePaperIds } from "../gaps/brief-gap-evidence.js";
import { scheduleProjectAutoExtraction } from "../projects/project-auto-extraction.service.js";
import { projectTasksService } from "../projects/project-tasks.service.js";
import { projectTrendsService } from "../projects/project-trends.service.js";
import { trendFollowService } from "../trends/trend-follow.service.js";
import { findUserId } from "../trends/trend.service.js";
import { buildForecastResearchDirections, forecastResearchTemplates } from "../trends/trend-forecast-research.js";
import { fetchTopicLensCoverage, LENS_KINDS, storedCoverage } from "../trends/trend-forecast-coverage.js";
import { OpenAlexBudgetError } from "../trends/trend.openalex-client.js";
import { papersByPublicIds } from "./research-brief-papers.js";
import { localNearestPaper, withNearestPapers } from "./research-brief-nearest.service.js";
import { MAX_BRIEF_PAPERS, MAX_SEED_PAPERS } from "./research-brief-seeds.rules.js";
import { enqueueSeedSelection } from "./research-brief-seeds.service.js";
import type { CreateProjectFromBriefBody, CreateResearchBriefBody, ListResearchBriefsQuery, UpdateResearchBriefBody } from "./dto/research-brief.schema.js";
import {
  buildSourceSnapshot,
  buildTemplateQuestions,
  gapEvidenceInclusionComment,
  gapEvidencePaperReason,
  isUniqueViolation,
  listedNearestPaper,
  planFromBrief,
  seedPaperReason,
  starterTaskTitles,
  storedSeedSource,
  type StoredSeedSource,
  toBriefDto,
  toBriefSummary,
  directionQuestion,
  withStoredGrounding,
} from "./research-brief.mapping.js";
import {
  RESEARCH_BRIEF_QUESTIONS_PROMPT_VERSION,
  RESEARCH_BRIEF_QUESTIONS_SYSTEM_PROMPT,
  buildAllowedBriefNumbers,
  buildBriefQuestionsPrompt,
  generateBriefQuestionsWithRetry,
  requireBriefQuestions,
  type BriefQuestionTemplate,
} from "./research-brief.prompt.js";

export const RESEARCH_BRIEF_QUESTIONS_JOB = "research-brief-questions";

async function requireOwner(subject: string): Promise<string> {
  const id = await findUserId(subject);
  if (!id) throw AppError.unauthorized();
  return id;
}

async function publicProjectId(projectId: string | null): Promise<string | null> {
  if (!projectId) return null;
  const project = await getPrisma().project.findUnique({ where: { id: projectId }, select: { id: true, legacyMongoId: true } });
  return project ? publicDatabaseId(project) : null;
}

async function loadSeedPapers(ids: readonly string[], source: StoredSeedSource | null): Promise<ResearchBriefSeedPaper[]> {
  if (!ids.length) return [];
  const rows = await getPrisma().paper.findMany({ where: { id: { in: [...ids] } }, select: { id: true, legacyMongoId: true, openalexId: true, title: true, publicationYear: true, citationCount: true, doi: true } });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [{ id: publicDatabaseId(row), title: row.title, publicationYear: row.publicationYear ?? null, citationCount: row.citationCount ?? 0, doi: row.doi ?? null, openalexId: row.openalexId ?? null, chosenAs: source?.chosenAs[id] ?? null, addedByUser: source?.addedPaperIds.includes(id) ?? false }] : [];
  });
}

/**
 * Marks a paper just added to a new project as included through the normal screening flow (a recorded
 * INCLUDE decision by the owner), so the decision is audited like any other. Returns whether it is included.
 */
async function includeApprovedPaper(projectUuid: string, paperId: string, userSub: string, comment: string): Promise<boolean> {
  const prisma = getPrisma();
  const round = await prisma.screeningRound.findFirst({ where: { projectId: projectUuid, paperId, active: true }, orderBy: { number: "desc" }, select: { id: true, status: true } });
  if (!round) return false;
  if (round.status !== "INCLUDED") {
    await screeningService.submit(projectUuid, userSub, round.id, { decision: "INCLUDE", exclusionReason: "", comment, expectedRevision: 1, confirmed: true, clientKey: randomUUID() });
  }
  const link = await prisma.projectPaper.findUnique({ where: { projectId_paperId: { projectId: projectUuid, paperId } }, select: { screeningStatus: true } });
  return link?.screeningStatus === "INCLUDED";
}

type BriefRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getPrisma>["researchBrief"]["findFirst"]>>>;

async function present(row: BriefRow): Promise<ResearchBrief> {
  const prisma = getPrisma();
  const [seedPapers, projectPublicId, analysis] = await Promise.all([
    loadSeedPapers(row.seedPaperIds, storedSeedSource(row.seedSource)),
    publicProjectId(row.projectId),
    row.gapAnalysisId ? prisma.gapAnalysis.findUnique({ where: { id: row.gapAnalysisId }, select: { id: true, legacyMongoId: true, status: true } }) : Promise.resolve(null),
  ]);
  const gapCount = analysis ? await prisma.researchGap.count({ where: { analysisId: row.gapAnalysisId! } }) : 0;
  return toBriefDto(row, {
    seedPapers,
    projectPublicId,
    gapAnalysis: analysis ? { id: publicDatabaseId(analysis), status: analysis.status, gapCount } : null,
  });
}

async function ownedBrief(ownerId: string, id: string): Promise<BriefRow> {
  const row = await getPrisma().researchBrief.findFirst({ where: { id, ownerId } });
  if (!row) throw AppError.notFound("Research brief not found");
  return row;
}

async function existingDraft(ownerId: string, topicId: string, directionKind: string | null) {
  return getPrisma().researchBrief.findFirst({ where: { ownerId, topicId, directionKind, status: "DRAFT" } });
}

/** The lenses a brief covers: its direction, or all three for a topic brief. */
function briefLenses(directionKind: string | null): TrendForecastResearchKind[] {
  return directionKind && (LENS_KINDS as string[]).includes(directionKind) ? [directionKind as TrendForecastResearchKind] : [...LENS_KINDS];
}

function briefCoverage(value: unknown): LensCoverage[] {
  return Array.isArray(value) ? value.filter((item): item is LensCoverage => !!item && typeof item === "object" && typeof (item as LensCoverage).topicPapers === "number") : [];
}

const QUESTIONS_FAILED_MESSAGE = {
  vi: "AI chưa gợi ý được hướng phù hợp. Credit đã được hoàn lại; bạn có thể thử lại hoặc dùng hướng mẫu.",
  en: "The AI could not suggest suitable directions. Your credits were refunded; you can retry or use the template direction.",
} as const;

/** Template questions of the brief as the prompt's input: the direction's, or one per lens for a topic brief. */
function briefTemplates(row: Pick<BriefRow, "topicName" | "language" | "sourceSnapshot">): BriefQuestionTemplate[] {
  const direction = (row.sourceSnapshot as Partial<ResearchBriefSourceSnapshot> | null)?.direction;
  if (direction) return [{ kind: direction.kind, question: direction.researchQuestion, scope: direction.scope, evidenceToSeek: direction.evidenceToSeek }];
  return forecastResearchTemplates(row.topicName, row.language as TrendForecastLanguage).map((item) => ({ kind: item.kind, question: item.researchQuestion, scope: item.scope, evidenceToSeek: item.evidenceToSeek }));
}

/** Ends a generation as failed and refunds its credit once: only the update that clears the transaction id refunds. */
async function failQuestions(row: Pick<BriefRow, "id" | "language" | "questionsCreditTxId">, reason: string): Promise<void> {
  const txId = row.questionsCreditTxId;
  const message = QUESTIONS_FAILED_MESSAGE[row.language === "en" ? "en" : "vi"];
  const claimed = await getPrisma().researchBrief.updateMany({
    where: { id: row.id, questionsStatus: { in: ["queued", "running"] }, questionsCreditTxId: txId },
    data: { questionsStatus: "failed", questionsError: message, questionsCreditTxId: null },
  });
  if (claimed.count && txId) await creditService.refundCreditsOnce({ transactionId: txId, reason });
}

async function runQuestionsJob(briefId: string): Promise<void> {
  const prisma = getPrisma();
  const claim = await prisma.researchBrief.updateMany({ where: { id: briefId, questionsStatus: "queued" }, data: { questionsStatus: "running" } });
  if (claim.count === 0) return;
  const row = await prisma.researchBrief.findUnique({ where: { id: briefId } });
  if (!row) return;
  try {
    const snapshot = (row.sourceSnapshot ?? {}) as unknown as ResearchBriefSourceSnapshot;
    const language = row.language as TrendForecastLanguage;
    const directionKind = (row.directionKind as TrendForecastResearchKind | null) ?? null;
    const paperRows = row.seedPaperIds.length
      ? await prisma.paper.findMany({ where: { id: { in: row.seedPaperIds } }, select: { id: true, legacyMongoId: true, title: true, publicationYear: true, abstractText: true } })
      : [];
    const byId = new Map(paperRows.map((paper) => [paper.id, paper]));
    const chosenAs = storedSeedSource(row.seedSource)?.chosenAs ?? {};
    // The overview is for the reader: a question must build on what a study did, not on what an overview says about it.
    const studies = row.seedPaperIds.filter((id) => chosenAs[id] !== "overview");
    const papers = (studies.length ? studies : row.seedPaperIds).flatMap((id) => {
      const paper = byId.get(id);
      return paper ? [{ id: publicDatabaseId(paper), title: paper.title, publicationYear: paper.publicationYear ?? null, abstractText: paper.abstractText, role: chosenAs[id] ?? null }] : [];
    }).slice(0, MAX_SEED_PAPERS);
    if (!papers.length) throw new LlmContentError("No seed papers to ground the questions on");

    const templates = briefTemplates(row);
    // "Suggest again": the brief already has AI questions, so skip the cache and ask for different ones.
    const previousQuestions = (Array.isArray(row.questions) ? (row.questions as unknown as ResearchBriefQuestion[]) : []).filter((question) => question.origin === "ai").map((question) => question.question);
    const regenerate = previousQuestions.length > 0;
    const prompt = buildBriefQuestionsPrompt({ topicName: row.topicName, subfieldName: row.subfieldName, directionKind, templates, snapshot, language, papers, avoidQuestions: previousQuestions });
    const ctx = { papers, allowedNumbers: buildAllowedBriefNumbers(snapshot), templateQuestions: templates.map((item) => item.question), previousQuestions, directionKind };

    await withUserAi(row.ownerId, async () => {
      let cacheHit = false;
      const model = aiModel();
      const raw = await generateBriefQuestionsWithRetry((text, options) => cachedGenerateJSON<unknown>({
        task: "research-brief-questions",
        promptVersion: RESEARCH_BRIEF_QUESTIONS_PROMPT_VERSION,
        keyParts: { topicId: row.topicId, directionKind, decisionYear: snapshot.decisionYear, language, seedPaperIds: row.seedPaperIds },
        model,
        bypassCache: options.bypassCache,
        prompt: text,
        onCacheHit: () => { cacheHit = true; },
        validate: (output) => { requireBriefQuestions(output, ctx); return output; },
        options: { system: RESEARCH_BRIEF_QUESTIONS_SYSTEM_PROMPT, temperature: 0.4, maxOutputTokens: 4096 },
      }), prompt, { bypassCache: regenerate });
      const aiQuestions = await withNearestPapers(requireBriefQuestions(raw, ctx), row.seedPaperIds, snapshot.decisionYear);
      const stored = Array.isArray(row.questions) ? (row.questions as unknown as ResearchBriefQuestion[]) : [];
      const kept = stored.filter((question) => question.origin !== "ai");
      const templateQuestions = kept.length ? kept : templates.map((item) => directionQuestion({ kind: item.kind!, researchQuestion: item.question, scope: item.scope, evidenceToSeek: item.evidenceToSeek }));
      const txId = row.questionsCreditTxId;
      const done = await prisma.researchBrief.updateMany({
        where: { id: row.id, questionsStatus: "running" },
        data: { questions: [...aiQuestions, ...templateQuestions] as unknown as Prisma.InputJsonValue, questionsStatus: "ready", questionsError: null, ...(cacheHit ? { questionsCreditTxId: null } : {}) },
      });
      if (done.count && cacheHit && txId) await creditService.refundCreditsOnce({ transactionId: txId, reason: "Brief questions cache hit" });
      logger.info({ briefId: row.id, questions: aiQuestions.length, cacheHit }, "research brief questions ready");
    });
  } catch (err) {
    logger.warn({ err, briefId }, "research brief questions failed");
    try {
      await failQuestions(row, "Brief question generation failed");
    } catch (failure) {
      logger.error({ failure, briefId }, "could not mark brief questions failed");
    }
  }
}

export const researchBriefQuestionsJob = {
  /** Worker entry. Never throws: a failure is stored on the brief and refunded, and BullMQ must not retry it. */
  process: (briefId: string) => runQuestionsJob(briefId),
};

export const researchBriefService = {
  /** Creates a brief from a forecast topic, or returns the user's existing DRAFT for the same topic and lens. */
  async create(userSub: string, input: CreateResearchBriefBody): Promise<{ brief: ResearchBrief; created: boolean }> {
    const ownerId = await requireOwner(userSub);
    const directionKind = input.directionKind ?? null;
    const prior = await existingDraft(ownerId, input.topicId, directionKind);
    if (prior) return { brief: await present(prior), created: false };

    const prisma = getPrisma();
    const run = await prisma.trendForecastRun.findFirst({ where: { id: input.forecastRunId, status: "completed" } });
    if (!run) throw AppError.notFound("Forecast run not found");
    const topic = await prisma.trendForecastTopic.findUnique({ where: { runId_topicId: { runId: run.id, topicId: input.topicId } } });
    if (!topic) throw AppError.notFound("Forecast topic not found");
    if (topic.flagged) throw AppError.badRequest("This topic is flagged as a level shift, not a forecast, so a research brief cannot be started from it");

    const language = input.language as TrendForecastLanguage;
    let direction;
    if (directionKind) {
      const topics = await prisma.trendForecastTopic.findMany({ where: { runId: run.id }, orderBy: { rank: "asc" } });
      direction = buildForecastResearchDirections(
        topics.map((row) => ({ topicId: row.topicId, topicName: row.topicName, subfieldName: row.subfieldName, signals: row.signals as unknown as TrendForecastSignals, flagged: row.flagged })),
        language,
      ).find((item) => item.topicId === topic.topicId && item.kind === directionKind);
      if (!direction) throw AppError.notFound("Research direction not found for this topic");
    }


    const snapshot = buildSourceSnapshot(run, topic, direction);
    const forecastCoverage = storedCoverage(topic.coverage);
    const coverage = briefLenses(directionKind).flatMap((kind) => (forecastCoverage[kind] ? [forecastCoverage[kind]] : []));
    const seedsRequestedAt = new Date();
    let row: BriefRow;
    try {
      row = await prisma.researchBrief.create({
        data: {
          ownerId,
          status: "DRAFT",
          sourceKind: direction ? "FORECAST_DIRECTION" : "FORECAST_TOPIC",
          forecastRunId: run.id,
          topicId: topic.topicId,
          topicName: topic.topicName,
          subfieldName: topic.subfieldName,
          directionKind,
          language,
          sourceSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          seedsStatus: "queued",
          seedsRequestedAt,
          coverage: coverage as unknown as Prisma.InputJsonValue,
          questions: buildTemplateQuestions(topic.topicName, language, direction) as unknown as Prisma.InputJsonValue,
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await existingDraft(ownerId, input.topicId, directionKind);
      if (!raced) throw error;
      return { brief: await present(raced), created: false };
    }
    try {
      await enqueueSeedSelection(row.id, seedsRequestedAt);
    } catch (err) {
      // The brief is usable without papers, and the user can ask for them again.
      logger.warn({ err, briefId: row.id }, "research brief: could not queue the paper selection");
      row = { ...row, seedsStatus: "failed" };
    }
    return { brief: await present(row), created: true };
  },

  /** Chooses the brief's starting papers again (or for the first time on an older brief). Free: no LLM call. */
  async requestSeeds(userSub: string, id: string): Promise<ResearchBrief> {
    const ownerId = await requireOwner(userSub);
    const brief = await ownedBrief(ownerId, id);
    if (brief.status !== "DRAFT") throw AppError.conflict("Only an open brief can look for starting papers");
    const seedsRequestedAt = new Date();
    const claimed = await getPrisma().researchBrief.updateMany({
      where: { id: brief.id, ownerId, status: "DRAFT", seedsStatus: { notIn: ["queued", "running"] }, questionsStatus: { notIn: ["queued", "running"] } },
      data: { seedsStatus: "queued", seedsRequestedAt },
    });
    if (claimed.count === 0) throw AppError.conflict("Starting papers or directions are already being prepared for this brief");
    await enqueueSeedSelection(brief.id, seedsRequestedAt);
    return present(await ownedBrief(ownerId, id));
  },

  /**
   * Adds one of the closest papers of the brief's questions, importing it when the corpus does not hold it. The prompt
   * reads the first five papers only, so on a full list the paper goes along to the project without changing the questions.
   */
  async addPaper(userSub: string, id: string, openalexId: string): Promise<ResearchBrief> {
    const ownerId = await requireOwner(userSub);
    const editable = async () => {
      const brief = await ownedBrief(ownerId, id);
      if (brief.status !== "DRAFT") throw AppError.conflict("Papers can only be added to an open brief");
      if (brief.seedsStatus === "queued" || brief.seedsStatus === "running") throw AppError.conflict("Starting papers are still being chosen for this brief");
      return brief;
    };
    const requireRoom = (brief: BriefRow) => {
      if (brief.seedPaperIds.length >= MAX_BRIEF_PAPERS) throw AppError.conflict(`A brief can hold up to ${MAX_BRIEF_PAPERS} papers`);
    };
    let brief = await editable();
    const paper = listedNearestPaper(brief, openalexId);
    if (!paper) throw AppError.badRequest("This paper is not listed for any direction of the brief");
    const listed = await loadSeedPapers(brief.seedPaperIds, null);
    if (listed.some((item) => item.openalexId === openalexId)) return present(brief);
    requireRoom(brief);
    const paperId = await localNearestPaper(paper, brief.topicName);

    // The list and its source are written together only when the list is still the one read, so two adds cannot lose one.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      brief = await editable();
      if (brief.seedPaperIds.includes(paperId)) return present(brief);
      requireRoom(brief);
      const previous = storedSeedSource(brief.seedSource);
      const source: StoredSeedSource = {
        // Briefs older than the selection have no source; their papers came from the corpus.
        ...(previous ?? { origin: "corpus", eligiblePapers: null, yearFrom: null, yearTo: null, fallbackReason: null, rulesVersion: null, selectedAt: new Date().toISOString(), chosenAs: {} }),
        addedPaperIds: [...(previous?.addedPaperIds ?? []), paperId],
      };
      const added = await getPrisma().researchBrief.updateMany({
        where: { id: brief.id, ownerId, status: "DRAFT", seedsStatus: { notIn: ["queued", "running"] }, seedPaperIds: { equals: brief.seedPaperIds } },
        data: { seedPaperIds: [...brief.seedPaperIds, paperId], seedSource: source as unknown as Prisma.InputJsonValue },
      });
      if (added.count) return present(await ownedBrief(ownerId, id));
    }
    throw AppError.conflict("The brief is being changed. Please try again.");
  },

  async list(userSub: string, query: ListResearchBriefsQuery): Promise<{ items: ResearchBriefSummary[]; meta: { page: number; pageSize: number; total: number; totalPages: number } }> {
    const ownerId = await requireOwner(userSub);
    const prisma = getPrisma();
    const where = { ownerId, ...(query.status ? { status: query.status } : {}) };
    const [rows, total] = await Promise.all([
      prisma.researchBrief.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      prisma.researchBrief.count({ where }),
    ]);
    const projectIds = [...new Set(rows.flatMap((row) => (row.projectId ? [row.projectId] : [])))];
    const projects = projectIds.length ? await prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, legacyMongoId: true } }) : [];
    const publicIds = new Map(projects.map((project) => [project.id, publicDatabaseId(project)]));
    return {
      items: rows.map((row) => toBriefSummary(row, row.projectId ? publicIds.get(row.projectId) ?? null : null)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
    };
  },

  async get(userSub: string, id: string): Promise<ResearchBrief> {
    const ownerId = await requireOwner(userSub);
    return present(await ownedBrief(ownerId, id));
  },

  async update(userSub: string, id: string, input: UpdateResearchBriefBody): Promise<ResearchBrief> {
    const ownerId = await requireOwner(userSub);
    const current = await ownedBrief(ownerId, id);
    if (current.status === "CONVERTED") throw AppError.conflict("This brief already became a project and can no longer be edited");

    const data: Prisma.ResearchBriefUpdateManyMutationInput & { seedPaperIds?: string[] } = {};
    if (input.selectedQuestion !== undefined) {
      const questions = Array.isArray(current.questions) ? (current.questions as unknown as ResearchBriefQuestion[]) : [];
      data.selectedQuestion = input.selectedQuestion === null
        ? Prisma.DbNull
        : (withStoredGrounding(input.selectedQuestion, questions, current.selectedQuestion as ResearchBriefSelectedQuestion | null) as unknown as Prisma.InputJsonValue);
    }
    if (input.status) data.status = input.status;
    if (input.seedPaperIds) {
      const papers = await papersByPublicIds(input.seedPaperIds);
      if (papers.length !== new Set(input.seedPaperIds.map((value) => parseDatabaseId(value)?.value)).size) throw AppError.badRequest("Some seed papers do not exist");
      const chosen = papers.map((paper) => paper.id);
      const previous = storedSeedSource(current.seedSource);
      const source: StoredSeedSource = {
        origin: "user", eligiblePapers: null, yearFrom: null, yearTo: null, fallbackReason: null, rulesVersion: null, selectedAt: new Date().toISOString(),
        chosenAs: Object.fromEntries(Object.entries(previous?.chosenAs ?? {}).filter(([paperId]) => chosen.includes(paperId))),
        addedPaperIds: (previous?.addedPaperIds ?? []).filter((paperId) => chosen.includes(paperId)),
      };
      data.seedPaperIds = chosen;
      data.seedSource = source as unknown as Prisma.InputJsonValue;
      // A selection still running sees this and drops its result.
      data.seedsStatus = "ready";
    }
    try {
      const result = await getPrisma().researchBrief.updateMany({ where: { id: current.id, ownerId, status: { not: "CONVERTED" } }, data });
      if (result.count === 0) throw AppError.conflict("This brief already became a project and can no longer be edited");
    } catch (error) {
      if (isUniqueViolation(error)) throw AppError.conflict("You already have an open brief for this topic and direction");
      throw error;
    }
    return present(await ownedBrief(ownerId, id));
  },

  /**
   * Fills the literature coverage of the brief's lenses: copied from the forecast topic when the forecast already has
   * it, otherwise counted on OpenAlex (one topic request plus two per missing lens, cached). When OpenAlex cannot
   * answer, the missing lenses stay without a figure; there is no fallback to the local corpus, which is too small to
   * count coverage on.
   */
  async computeCoverage(userSub: string, id: string): Promise<ComputeBriefCoverageResponse> {
    const ownerId = await requireOwner(userSub);
    const brief = await ownedBrief(ownerId, id);
    const prisma = getPrisma();
    const lenses = briefLenses(brief.directionKind);
    const byKind = new Map(briefCoverage(brief.coverage).map((item) => [item.kind, item]));

    const forecastTopic = brief.forecastRunId
      ? await prisma.trendForecastTopic.findUnique({ where: { runId_topicId: { runId: brief.forecastRunId, topicId: brief.topicId } } })
      : null;
    const forecastCoverage = storedCoverage(forecastTopic?.coverage);
    for (const kind of lenses) if (!byKind.has(kind) && forecastCoverage[kind]) byKind.set(kind, forecastCoverage[kind]);

    let unavailableReason: ComputeBriefCoverageResponse["unavailableReason"] = null;
    const missing = lenses.filter((kind) => !byKind.has(kind));
    if (missing.length) {
      const decisionYear = (brief.sourceSnapshot as Partial<ResearchBriefSourceSnapshot> | null)?.decisionYear ?? new Date().getUTCFullYear();
      try {
        const fetched = await fetchTopicLensCoverage(brief.topicId, missing, decisionYear - 1);
        for (const item of fetched) byKind.set(item.kind, item);
        if (forecastTopic) {
          const merged = { ...forecastCoverage, ...Object.fromEntries(fetched.map((item) => [item.kind, item])) };
          await prisma.trendForecastTopic.update({ where: { id: forecastTopic.id }, data: { coverage: merged as unknown as Prisma.InputJsonValue } });
        }
      } catch (error) {
        unavailableReason = error instanceof OpenAlexBudgetError ? "openalex_budget_exhausted" : "openalex_unavailable";
        logger.warn({ briefId: brief.id, topicId: brief.topicId, error }, "research brief coverage unavailable");
      }
    }

    const coverage = lenses.flatMap((kind) => (byKind.has(kind) ? [byKind.get(kind)!] : []));
    await prisma.researchBrief.update({ where: { id: brief.id }, data: { coverage: coverage as unknown as Prisma.InputJsonValue } });
    return { brief: await present(await ownedBrief(ownerId, id)), unavailableReason };
  },

  /**
   * Step 3: queues AI questions for the brief. Charged up front; the worker refunds on a cache hit or a failure.
   * Nothing is queued or charged when the brief has no seed paper to ground the questions on.
   */
  async requestQuestions(userSub: string, id: string): Promise<GenerateBriefQuestionsResponse> {
    const ownerId = await requireOwner(userSub);
    const brief = await ownedBrief(ownerId, id);
    if (brief.status === "CONVERTED") throw AppError.conflict("This brief already became a project and can no longer be edited");
    if (brief.questionsStatus === "queued" || brief.questionsStatus === "running") throw AppError.conflict("Directions are already being suggested for this brief");
    if (brief.seedsStatus === "queued" || brief.seedsStatus === "running") return { brief: await present(brief), queued: false, reason: "seeds_pending", creditCost: 0 };
    if (!brief.seedPaperIds.length) return { brief: await present(brief), queued: false, reason: "no_seed_papers", creditCost: 0 };

    const cost = getAiActionCost("generate_brief_questions");
    const tx = await creditService.chargeCreditsChecked({ userId: ownerId, action: "generate_brief_questions", amount: cost, targetKind: "research_brief", targetId: brief.id, idempotencyKey: `brief_questions:${brief.id}:${randomUUID()}` });
    const txId = tx?.id as string | undefined;
    const refund = async (reason: string) => { if (txId) await creditService.refundCreditsOnce({ transactionId: txId, reason }); };

    let claimed;
    try {
      claimed = await getPrisma().researchBrief.updateMany({
        where: { id: brief.id, ownerId, status: { not: "CONVERTED" }, questionsStatus: { notIn: ["queued", "running"] }, seedsStatus: { notIn: ["queued", "running"] } },
        data: { questionsStatus: "queued", questionsError: null, questionsCreditTxId: txId ?? null, questionsRequestedAt: new Date() },
      });
    } catch (error) {
      await refund("Could not queue brief questions");
      throw error;
    }
    if (claimed.count === 0) {
      await refund("Brief questions already queued");
      throw AppError.conflict("Directions are already being suggested for this brief");
    }
    try {
      await aiJobsQueue.add(RESEARCH_BRIEF_QUESTIONS_JOB, { briefId: brief.id }, { jobId: `brief-questions-${brief.id}-${Date.now()}` });
    } catch (error) {
      await refund("Could not enqueue brief questions");
      await getPrisma().researchBrief.updateMany({ where: { id: brief.id, questionsStatus: "queued" }, data: { questionsStatus: "failed", questionsError: "Could not start suggesting directions. Credits were refunded.", questionsCreditTxId: null } });
      throw error;
    }
    return { brief: await present(await ownedBrief(ownerId, id)), queued: true, reason: null, creditCost: cost };
  },

  /** Step 5: turns the selected question into a project; the brief is claimed inside the project transaction. */
  async createProject(userSub: string, id: string, body: CreateProjectFromBriefBody): Promise<CreateProjectFromBriefResponse> {
    const ownerId = await requireOwner(userSub);
    const brief = await ownedBrief(ownerId, id);
    if (brief.status === "CONVERTED") {
      throw AppError.conflict("This brief already became a project", { projectId: await publicProjectId(brief.projectId) });
    }
    if (brief.status !== "DRAFT") throw AppError.conflict("An archived brief cannot start a project; restore it first");
    const selected = brief.selectedQuestion as ResearchBriefSelectedQuestion | null;
    if (!selected) throw AppError.conflict("Choose a starting direction before starting a project");
    const snapshot = (brief.sourceSnapshot ?? {}) as Partial<ResearchBriefSourceSnapshot>;
    const language = brief.language as TrendForecastLanguage;

    let claimed = false;
    let projectUuid = "";
    const project = await projectService.createProject(body.project as never, userSub, async (tx, created, projectOwnerId) => {
      const claim = await tx.researchBrief.updateMany({ where: { id: brief.id, ownerId: projectOwnerId, status: "DRAFT" }, data: { status: "CONVERTED", projectId: created.id } });
      if (claim.count === 0) throw AppError.conflict("This brief was already used to start a project");
      claimed = true;
      projectUuid = created.id;
      await tx.researchPlan.update({ where: { projectId: created.id }, data: planFromBrief(selected, snapshot, brief.topicName, body.project.description) });
      await tx.projectActivity.create({ data: { projectId: created.id, actorId: projectOwnerId, type: "PROJECT_CREATED_FROM_BRIEF", entityKind: "RESEARCH_BRIEF", entityId: brief.id, metadata: { topicId: brief.topicId } } });
    });
    if (!claimed) throw AppError.conflict("A project was already created with this request key");
    const projectId = (project as { _id: string })._id ?? projectUuid;

    // Everything below is best effort: the project exists, so a failure is reported rather than rolled back.
    const skippedPaperIds: string[] = [];
    const includedPaperIds: string[] = [];
    const notIncludedPaperIds: string[] = [];
    // Evidence papers approved in the brief's gap analysis come first, then the seed papers not already among them.
    const gapPaperIds = body.attachGapPapers ? await briefGapEvidencePaperIds(ownerId, brief.gapAnalysisId) : [];
    const gapSet = new Set(gapPaperIds);
    const seedIds = body.attachSeedPapers ? brief.seedPaperIds.filter((paperId) => !gapSet.has(paperId)) : [];
    const wanted = [...gapPaperIds, ...seedIds];
    const seedSource = storedSeedSource(brief.seedSource);
    const addedByUser = new Set(seedSource?.addedPaperIds ?? []);
    const rows = wanted.length ? await getPrisma().paper.findMany({ where: { id: { in: wanted } }, select: { id: true, legacyMongoId: true } }) : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const papers = wanted.flatMap((paperUuid) => { const row = byId.get(paperUuid); return row ? [{ uuid: paperUuid, id: publicDatabaseId(row) }] : []; });
    for (const paper of papers) {
      const paperUuid = paper.uuid;
      const isEvidence = gapSet.has(paperUuid);
      try {
        await projectService.addPaperToProject(projectId, paper.id, userSub, isEvidence ? gapEvidencePaperReason(language) : seedPaperReason(language, addedByUser.has(paperUuid), seedSource?.chosenAs[paperUuid] ?? null));
      } catch (err) {
        logger.warn({ err, briefId: brief.id, paperId: paper.id }, "research brief: could not add paper to project");
        skippedPaperIds.push(paper.id);
        continue;
      }
      if (!isEvidence) continue;
      try {
        if (await includeApprovedPaper(projectUuid, paperUuid, userSub, gapEvidenceInclusionComment(language))) includedPaperIds.push(paper.id);
        else notIncludedPaperIds.push(paper.id);
      } catch (err) {
        logger.warn({ err, briefId: brief.id, paperId: paper.id }, "research brief: could not include evidence paper");
        notIncludedPaperIds.push(paper.id);
      }
    }
    // Screening writes made from here do not go through the HTTP hook that schedules extraction.
    if (includedPaperIds.length) await scheduleProjectAutoExtraction(projectUuid);
    let tasksCreated = 0;
    for (const title of starterTaskTitles(language)) {
      try {
        await projectTasksService.save(projectId, userSub, { title, description: "", status: "TODO", blockedReason: "", assigneeId: null, milestoneId: null, dueAt: null, link: null, clientKey: randomUUID() } as never);
        tasksCreated++;
      } catch (err) {
        logger.warn({ err, briefId: brief.id, title }, "research brief: could not create starter task");
      }
    }
    let trendSnapshotSaved = false;
    try {
      await projectTrendsService.create(projectId, userSub, { topic: brief.topicName, openalexTopicId: brief.topicId } as never);
      trendSnapshotSaved = true;
    } catch (err) {
      logger.warn({ err, briefId: brief.id }, "research brief: could not save trend snapshot");
    }
    let followed = false;
    if (body.followTopic) {
      try {
        await trendFollowService.create(userSub, { topic: brief.topicName, openalexTopicId: brief.topicId });
        followed = true;
      } catch (err) {
        logger.warn({ err, briefId: brief.id }, "research brief: could not follow topic");
      }
    }
    return { projectId, skippedPaperIds, includedPaperIds, notIncludedPaperIds, tasksCreated, followed, trendSnapshotSaved };
  },
};
