/**
 * Statistical trend forecast in production. The trend-forecast worker calls `run()` on a schedule (or when an admin
 * asks): it loads the OpenAlex panel, backtests and calibrates the model, ranks the topics of the decision year, has
 * the LLM explain the top ones, and stores the run. `latest()` serves the most recent completed run to the API with
 * no OpenAlex or LLM call. See docs/superpowers/specs/2026-12-07-trend-forecast-design.md.
 */
import type { Prisma } from "../../generated/prisma/client.js";
import type { TrendForecastExplanation, TrendForecastFieldSummary, TrendForecastLanguage, TrendForecastResearchDirection, TrendForecastResponse, TrendForecastSignals, TrendForecastSubfieldStat, TrendForecastTopic, TrendPersonalGroup, TrendForecastTrackRecord } from "@trend/shared-types";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { LlmContentError } from "../llm/gemini.client.js";
import { cachedGenerateJSON } from "../llm/llm.run.js";
import { withPlatformAi } from "../user-ai/user-ai.runtime.js";
import { generateTrendExplanationWithRetry } from "./trend-explain.prompt.js";
import { loadForecastPanel, representativePapers } from "./trend-forecast.data.js";
import { forecastDecisionYear, forecastHalfYears, forecastSignals, resolveEngineOptions, runForecastEngine, type ForecastEngineOptions } from "./trend-forecast.engine.js";
import {
  TREND_FORECAST_PROMPT_VERSION,
  buildForecastMetrics,
  buildForecastPrompt,
  buildForecastSystemPrompt,
  forecastOutlook,
  validateForecastExplanation,
  type ForecastExplainInput,
  type ForecastExplanation,
  type ForecastLanguage,
} from "./trend-forecast.prompt.js";
import { predictLogistic } from "./trend.forecast.js";
import { IT_SCOPE_VERSION } from "./trend.scope.js";
import { buildForecastResearchDirections } from "./trend-forecast-research.js";
import { fetchTopicLensCoverage, lensMedians, opportunityLabel, storedCoverage } from "./trend-forecast-coverage.js";
import { OpenAlexBudgetError, withOpenAlexRefresh } from "./trend.openalex-client.js";
import {
  TREND_FORECAST_FIELD_PROMPT_VERSION,
  buildFieldMetrics,
  buildFieldPrompt,
  buildFieldSystemPrompt,
  summarizeForecastBySubfield,
  validateFieldSummary,
  type FieldForecastTopic,
  type FieldSummaryInput,
} from "./trend-forecast-field.js";

export const FORECAST_API_MAX_LIMIT = 100;
/** Older runs beyond this many are deleted after each completed run (their topics cascade). */
export const FORECAST_RUNS_KEPT = 12;

/**
 * LLM write-up of one topic, validated (only numbers of the metrics, hedged, no certainty) and asked once more when
 * rejected. Cached 7 days on the metrics and the paper ids. Calls the LLM with whatever key the caller runs under.
 */
export async function explainForecastTopic(input: ForecastExplainInput): Promise<{ explanation: ForecastExplanation; attempts: number }> {
  const system = buildForecastSystemPrompt();
  let attempts = 0;
  const explanation = await generateTrendExplanationWithRetry(
    (prompt, { bypassCache }) => {
      attempts++;
      return cachedGenerateJSON<ForecastExplanation>({
        task: "trend",
        promptVersion: TREND_FORECAST_PROMPT_VERSION,
        keyParts: { topicId: input.topic.topicId, year: input.topic.year, horizon: input.horizon, language: input.language, metrics: buildForecastMetrics(input), paperIds: input.papers.map((paper) => paper.id) },
        prompt,
        bypassCache,
        options: { system, temperature: 0.2, maxOutputTokens: 1400 },
        validate: (out) => validateForecastExplanation(out, input),
      });
    },
    buildForecastPrompt(input),
  );
  return { explanation, attempts };
}

/** LLM overview of the whole forecast (field level), validated and asked once more when rejected; cached 7 days. */
export async function explainForecastField(input: FieldSummaryInput): Promise<TrendForecastFieldSummary> {
  const system = buildFieldSystemPrompt();
  return generateTrendExplanationWithRetry(
    (prompt, { bypassCache }) =>
      cachedGenerateJSON<TrendForecastFieldSummary>({
        task: "trend",
        promptVersion: TREND_FORECAST_FIELD_PROMPT_VERSION,
        keyParts: { kind: "field", year: input.decisionYear, horizon: input.horizon, language: input.language, metrics: buildFieldMetrics(input) },
        prompt,
        bypassCache,
        options: { system, temperature: 0.2, maxOutputTokens: 1800 },
        validate: (out) => validateFieldSummary(out, input),
      }),
    buildFieldPrompt(input),
  );
}

const QUESTION: Record<TrendForecastLanguage, (labelTopPct: number, fromYear: number, toYear: number) => string> = {
  vi: (top, from, to) => `Thị phần của chủ đề trong các công bố IT có tăng nhanh thuộc nhóm ${top}% chủ đề đứng đầu từ ${from} đến hết ${to} không?`,
  en: (top, from, to) => `Will the topic's share of IT publications grow among the fastest ${top}% of topics between ${from} and the end of ${to}?`,
};

function toStoredExplanation(item: ForecastExplanation): TrendForecastExplanation {
  return { language: item.language, summary: item.summary, reasons: item.reasons, possibleDrivers: item.possibleDrivers, suggestions: item.suggestions, cautions: item.cautions };
}

/** Write-ups being made now, so that readers who ask for the same one at the same time share one LLM call. */
const explaining = new Map<string, Promise<TrendForecastExplanation>>();

export interface ForecastRunOptions {
  triggeredById?: string | null;
  now?: Date;
  engine?: ForecastEngineOptions;
  explainTop?: number;
  languages?: ForecastLanguage[];
}

export const trendForecastService = {
  /** Computes and stores one forecast run; returns its id. A failure is recorded on the run and rethrown. */
  async run(options: ForecastRunOptions = {}): Promise<{ runId: string; topics: number; explained: number }> {
    const prisma = getPrisma();
    const now = options.now ?? new Date();
    const decisionYear = forecastDecisionYear(now);
    const lastCompleteYear = now.getUTCFullYear() - 1;
    const engineOptions = resolveEngineOptions({ minPapers: env.TREND_FORECAST_MIN_PAPERS, ...options.engine });
    const explainTop = options.explainTop ?? env.TREND_FORECAST_EXPLAIN_TOP;
    const languages = options.languages ?? env.TREND_FORECAST_LANGUAGES;

    const run = await prisma.trendForecastRun.create({
      data: {
        scopeVersion: IT_SCOPE_VERSION,
        decisionYear,
        horizon: engineOptions.horizon,
        dataCutoff: new Date(`${decisionYear}-06-30T00:00:00Z`),
        status: "running",
        options: { ...engineOptions, explainTop, languages } as unknown as Prisma.InputJsonValue,
        triggeredById: options.triggeredById ?? null,
      },
      select: { id: true },
    });

    try {
      const startedAt = Date.now();
      // The OpenAlex cache lives as long as the weekly schedule, so reading it would date last week's counts as new.
      const { panel, subfieldNames, missingAttention } = await withOpenAlexRefresh(() => loadForecastPanel(forecastHalfYears(engineOptions, decisionYear), engineOptions.attention));
      const result = runForecastEngine(panel, decisionYear, lastCompleteYear, engineOptions);
      logger.info({ runId: run.id, decisionYear, eligible: result.ranked.length, flagged: result.flagged.length, missingAttention, ms: Date.now() - startedAt }, "trend forecast computed");

      // AI write-ups of the top topics, per language. A failed topic keeps the forecast without an explanation.
      // Field level: per-subfield statistics over every eligible topic, and the AI overview per language.
      const fieldTopics: FieldForecastTopic[] = result.ranked.map(({ row, probability, rawProbability }) => ({
        topicId: row.topicId,
        topicName: row.topicName,
        subfieldName: subfieldNames.get(row.topicId) ?? null,
        probability,
        rawProbability,
        signals: forecastSignals(result.model, row),
      }));
      const subfieldStats = summarizeForecastBySubfield(fieldTopics, engineOptions.labelTop);
      const fieldSummary: Partial<Record<ForecastLanguage, TrendForecastFieldSummary>> = {};
      if (result.trackRecord && explainTop > 0) {
        for (const language of languages) {
          const input: FieldSummaryInput = { decisionYear, horizon: engineOptions.horizon, labelTop: engineOptions.labelTop, trackRecord: result.trackRecord, topics: fieldTopics, subfields: subfieldStats, flaggedCount: result.flagged.length, language };
          try {
            fieldSummary[language] = await explainForecastField(input);
          } catch (error) {
            logger.warn({ runId: run.id, language, error }, "trend forecast field summary rejected or failed");
          }
        }
      }

      const explanations = new Map<string, Partial<Record<ForecastLanguage, TrendForecastExplanation>>>();
      let explained = 0;
      if (result.trackRecord && explainTop > 0) {
        const trackRecord = result.trackRecord;
        for (const { row, probability } of result.ranked.slice(0, explainTop)) {
          const papers = await representativePapers(row.topicId, decisionYear).catch(() => []);
          const subfieldName = subfieldNames.get(row.topicId);
          for (const language of languages) {
            const input: ForecastExplainInput = { topic: { topicId: row.topicId, topicName: row.topicName, year: row.year, signals: forecastSignals(result.model, row) }, probability, horizon: engineOptions.horizon, trackRecord, language, papers, ...(subfieldName ? { subfieldName } : {}) };
            try {
              const { explanation } = await explainForecastTopic(input);
              explanations.set(row.topicId, { ...explanations.get(row.topicId), [language]: toStoredExplanation(explanation) });
              explained++;
            } catch (error) {
              logger.warn({ runId: run.id, topicId: row.topicId, language, error }, "trend forecast explanation rejected or failed");
            }
          }
        }
      }

      const rankedRows = result.ranked.map(({ row, probability, rawProbability }, index) => ({
        runId: run.id,
        rank: index + 1,
        topicId: row.topicId,
        topicName: row.topicName,
        subfieldName: subfieldNames.get(row.topicId) ?? null,
        probability,
        rawProbability,
        outlook: forecastOutlook(probability),
        signals: forecastSignals(result.model, row) as unknown as Prisma.InputJsonValue,
        flagged: false,
        levelShiftZ: row.levelShift.z,
        papersLastYear: row.volume,
        explanations: (explanations.get(row.topicId) ?? {}) as Prisma.InputJsonValue,
      }));
      // Flagged topics are stored after the ranked ones; the page shows them apart, for a human check, without a forecast.
      const flaggedRows = result.flagged.map((row, index) => {
        const rawProbability = predictLogistic(result.model, row);
        return {
          runId: run.id,
          rank: rankedRows.length + index + 1,
          topicId: row.topicId,
          topicName: row.topicName,
          subfieldName: subfieldNames.get(row.topicId) ?? null,
          probability: result.calibrate(rawProbability),
          rawProbability,
          outlook: forecastOutlook(result.calibrate(rawProbability)),
          signals: forecastSignals(result.model, row) as unknown as Prisma.InputJsonValue,
          flagged: true,
          levelShiftZ: row.levelShift.z,
          papersLastYear: row.volume,
          explanations: {},
        };
      });

      await prisma.$transaction([
        prisma.trendForecastTopic.createMany({ data: [...rankedRows, ...flaggedRows] }),
        prisma.trendForecastRun.update({
          where: { id: run.id },
          data: {
            status: "completed",
            completedAt: new Date(),
            topicCount: rankedRows.length,
            trackRecord: (result.trackRecord ?? {}) as unknown as Prisma.InputJsonValue,
            model: result.model as unknown as Prisma.InputJsonValue,
            calibration: result.calibration as unknown as Prisma.InputJsonValue,
            subfieldStats: subfieldStats as unknown as Prisma.InputJsonValue,
            fieldSummary: fieldSummary as unknown as Prisma.InputJsonValue,
          },
        }),
      ]);
      await pruneOldRuns(run.id).catch((error: unknown) => logger.warn({ error }, "could not prune old trend forecast runs"));
      // Literature coverage of the research directions (a few dozen OpenAlex requests). The forecast is already
      // stored, so a failure or an exhausted budget leaves the directions without figures instead of failing the run.
      await withOpenAlexRefresh(() => this.fillCoverage(run.id, { now })).catch((error: unknown) => logger.warn({ runId: run.id, error }, "trend forecast coverage failed"));
      return { runId: run.id, topics: rankedRows.length, explained };
    } catch (error) {
      await prisma.trendForecastRun
        .update({ where: { id: run.id }, data: { status: "failed", completedAt: new Date(), error: error instanceof Error ? error.message.slice(0, 2000) : String(error) } })
        .catch((updateError: unknown) => logger.error({ runId: run.id, updateError }, "could not mark trend forecast run failed"));
      throw error;
    }
  },

  /**
   * Fills the literature coverage of every research direction of a run (default: the latest completed run), skipping
   * lenses already computed unless `force`. Stops early, keeping what it wrote, when the OpenAlex budget runs out.
   */
  async fillCoverage(runId?: string, options: { force?: boolean; now?: Date } = {}): Promise<{ runId: string | null; directions: number; computed: number; skipped: number; budgetExhausted: boolean }> {
    const prisma = getPrisma();
    const run = runId
      ? await prisma.trendForecastRun.findUnique({ where: { id: runId } })
      : await prisma.trendForecastRun.findFirst({ where: { status: "completed" }, orderBy: { createdAt: "desc" } });
    if (!run) return { runId: null, directions: 0, computed: 0, skipped: 0, budgetExhausted: false };
    const now = options.now ?? new Date();
    const lastCompleteYear = run.decisionYear - 1;
    const ranked = await prisma.trendForecastTopic.findMany({ where: { runId: run.id, flagged: false }, orderBy: { rank: "asc" } });
    const directions = buildForecastResearchDirections(ranked.map((topic) => ({ ...topic, signals: topic.signals as unknown as TrendForecastSignals })), "en");
    const byTopic = new Map<string, Set<TrendForecastResearchDirection["kind"]>>();
    for (const direction of directions) byTopic.set(direction.topicId, (byTopic.get(direction.topicId) ?? new Set()).add(direction.kind));
    let computed = 0;
    let skipped = 0;
    for (const [topicId, kinds] of byTopic) {
      const row = ranked.find((topic) => topic.topicId === topicId);
      if (!row) continue;
      const existing = storedCoverage(row.coverage);
      // Figures counted before sameKind existed are counted again, so a run without it can be completed.
      const missing = [...kinds].filter((kind) => options.force || !existing[kind]?.sameKind);
      skipped += kinds.size - missing.length;
      if (!missing.length) continue;
      try {
        const figures = await fetchTopicLensCoverage(topicId, missing, lastCompleteYear, now);
        const merged = { ...existing, ...Object.fromEntries(figures.map((figure) => [figure.kind, figure])) };
        await prisma.trendForecastTopic.update({ where: { id: row.id }, data: { coverage: merged as unknown as Prisma.InputJsonValue } });
        computed += figures.length;
      } catch (error) {
        if (error instanceof OpenAlexBudgetError) {
          logger.warn({ runId: run.id, computed }, "trend forecast coverage stopped: OpenAlex budget reserved for sync");
          return { runId: run.id, directions: directions.length, computed, skipped, budgetExhausted: true };
        }
        logger.warn({ runId: run.id, topicId, error }, "trend forecast coverage failed for a topic");
      }
    }
    return { runId: run.id, directions: directions.length, computed, skipped, budgetExhausted: false };
  },

  /**
   * The AI write-up of one ranked topic of a run, made on a reader's request when the run itself did not write it
   * (it covers the top topics only) and stored with the run for every later reader.
   */
  async explainTopic(runId: string, topicId: string, language: TrendForecastLanguage): Promise<TrendForecastExplanation> {
    const prisma = getPrisma();
    const topic = await prisma.trendForecastTopic.findUnique({ where: { runId_topicId: { runId, topicId } }, include: { run: true } });
    if (!topic || topic.run.status !== "completed") throw AppError.notFound("Forecast topic not found");
    if (topic.flagged) throw AppError.badRequest("A topic with an unusual jump has no forecast to explain");
    const stored = ((topic.explanations ?? {}) as Partial<Record<TrendForecastLanguage, TrendForecastExplanation>>)[language];
    if (stored) return stored;
    const trackRecord = topic.run.trackRecord as unknown as Partial<TrendForecastTrackRecord> | null;
    if (!trackRecord?.years) throw AppError.badRequest("This forecast has no track record to explain it with");

    const key = `${runId}:${topicId}:${language}`;
    const running = explaining.get(key);
    if (running) return running;
    const write = async (): Promise<TrendForecastExplanation> => {
      const papers = await representativePapers(topicId, topic.run.decisionYear).catch(() => []);
      const input: ForecastExplainInput = {
        topic: { topicId, topicName: topic.topicName, year: topic.run.decisionYear, signals: topic.signals as unknown as TrendForecastSignals },
        probability: topic.probability,
        horizon: topic.run.horizon,
        trackRecord: trackRecord as TrendForecastTrackRecord,
        language,
        papers,
        ...(topic.subfieldName ? { subfieldName: topic.subfieldName } : {}),
      };
      // Platform key on purpose: every reader gets this text, so it must not come from one reader's own AI endpoint.
      const { explanation } = await withPlatformAi(() => explainForecastTopic(input)).catch((error: unknown) => {
        if (error instanceof LlmContentError) throw AppError.badGateway("The AI could not write a reliable explanation. Try again later.");
        throw error;
      });
      const result = toStoredExplanation(explanation);
      // Merged in SQL: another language of the same topic may be written at the same time.
      await prisma.$executeRaw`UPDATE trend_forecast_topics SET explanations = explanations || ${JSON.stringify({ [language]: result })}::jsonb WHERE id = ${topic.id}::uuid`;
      return result;
    };
    const promise = write().finally(() => explaining.delete(key));
    explaining.set(key, promise);
    return promise;
  },

  /** Latest completed run, in the given language; null when none exists yet. */
  async latest(language: TrendForecastLanguage, limit: number, includeFlagged = true, onlyTopicIds?: readonly string[], groups?: readonly TrendPersonalGroup[]): Promise<TrendForecastResponse | null> {
    const prisma = getPrisma();
    const run = await prisma.trendForecastRun.findFirst({ where: { status: "completed" }, orderBy: { createdAt: "desc" } });
    if (!run) return null;
    const take = Math.min(Math.max(1, limit), FORECAST_API_MAX_LIMIT);
    const [ranked, flagged] = await Promise.all([
      prisma.trendForecastTopic.findMany({ where: { runId: run.id, flagged: false }, orderBy: { rank: "asc" } }),
      includeFlagged ? prisma.trendForecastTopic.findMany({ where: { runId: run.id, flagged: true }, orderBy: { rank: "asc" } }) : Promise.resolve([]),
    ]);
    const options = (run.options ?? {}) as { labelTop?: number };
    const labelTop = typeof options.labelTop === "number" ? options.labelTop : 0.1;
    const track = (run.trackRecord ?? {}) as Partial<TrendForecastTrackRecord>;
    // Ranks and probabilities are those of the whole scope; a personal list only leaves topics out.
    const only = onlyTopicIds ? new Set(onlyTopicIds) : null;
    const listed = (rows: typeof ranked) => (only ? rows.filter((row) => only.has(row.topicId.toUpperCase())) : rows);
    const toTopic = (topic: (typeof ranked)[number]): TrendForecastTopic => {
      const stored = (topic.explanations ?? {}) as Partial<Record<TrendForecastLanguage, TrendForecastExplanation>>;
      return {
        rank: topic.rank,
        topicId: topic.topicId,
        topicName: topic.topicName,
        subfieldName: topic.subfieldName,
        probability: topic.probability,
        rawProbability: topic.rawProbability,
        outlook: topic.outlook as TrendForecastTopic["outlook"],
        signals: topic.signals as unknown as TrendForecastSignals,
        flagged: topic.flagged,
        explanation: stored[language] ?? null,
      };
    };
    const topics = [...listed(ranked).slice(0, take), ...listed(flagged)].map(toTopic);
    const fieldSummary = ((run.fieldSummary ?? {}) as Partial<Record<TrendForecastLanguage, TrendForecastFieldSummary>>)[language] ?? null;
    const summaryIds = new Set((fieldSummary?.themes ?? []).flatMap((theme) => theme.topicIds));
    return {
      runId: run.id,
      scopeVersion: run.scopeVersion,
      decisionYear: run.decisionYear,
      horizon: run.horizon,
      dataCutoff: run.dataCutoff.toISOString().slice(0, 10),
      question: QUESTION[language](Math.round(labelTop * 100), run.decisionYear - 1, run.decisionYear + run.horizon),
      labelTop,
      trackRecord: {
        years: track.years ?? 0,
        k: track.k ?? 0,
        precisionAtK: track.precisionAtK ?? 0,
        baseRate: track.baseRate ?? 0,
        auc: track.auc ?? 0,
        eceRaw: track.eceRaw ?? null,
        eceCalibrated: track.eceCalibrated ?? null,
      },
      subfields: (Array.isArray(run.subfieldStats) ? run.subfieldStats : []) as unknown as TrendForecastSubfieldStat[],
      fieldSummary,
      summaryTopicNames: Object.fromEntries([...ranked, ...flagged].filter((row) => summaryIds.has(row.topicId)).map((row) => [row.topicId, row.topicName])),
      ...(groups ? { highlights: pickHighlights(groups, ranked).map(({ field, rows }) => ({ field, topics: rows.map(toTopic) })) } : {}),
      researchDirections: directionsWithCoverage(ranked, language, only ? listed(ranked) : ranked),
      topics,
      generatedAt: (run.completedAt ?? run.createdAt).toISOString(),
    };
  },
};

const HIGHLIGHTS_PER_FIELD = 3;

/**
 * The best-ranked topics of each field. A topic of several fields goes to the smallest one, where it says most;
 * a field left with nothing that way still shows its own best topics. `ranked` is in rank order.
 */
export function pickHighlights<T extends { topicId: string }>(groups: readonly TrendPersonalGroup[], ranked: readonly T[]): Array<{ field: string; rows: T[] }> {
  const taken = new Set<string>();
  const picked = new Map<TrendPersonalGroup, T[]>();
  for (const group of [...groups].sort((a, b) => a.topicIds.length - b.topicIds.length)) {
    const ids = new Set(group.topicIds);
    const own = ranked.filter((row) => ids.has(row.topicId.toUpperCase()));
    const free = own.filter((row) => !taken.has(row.topicId));
    const rows = (free.length > 0 ? free : own).slice(0, HIGHLIGHTS_PER_FIELD);
    for (const row of rows) taken.add(row.topicId);
    picked.set(group, rows);
  }
  return groups.map((group) => ({ field: group.name, rows: picked.get(group) ?? [] }));
}

/** Keeps the latest FORECAST_RUNS_KEPT runs (and the one just written); a run still "running" elsewhere is left alone. */
async function pruneOldRuns(currentRunId: string): Promise<void> {
  const prisma = getPrisma();
  const keep = await prisma.trendForecastRun.findMany({ orderBy: { createdAt: "desc" }, take: FORECAST_RUNS_KEPT, select: { id: true } });
  const keepIds = new Set([currentRunId, ...keep.map((item) => item.id)]);
  await prisma.trendForecastRun.deleteMany({ where: { id: { notIn: [...keepIds] }, status: { in: ["completed", "failed"] } } });
}

type StoredForecastTopic = { topicId: string; topicName: string; subfieldName: string | null; flagged: boolean; probability: number; outlook: string; signals: unknown; coverage: unknown };

/**
 * Research directions of a run with the topic's probability, the lens coverage, the lens median and the two-axis label.
 * `listed` narrows the topics that get a direction; the medians always come from the directions of the whole run.
 */
export function directionsWithCoverage(ranked: readonly StoredForecastTopic[], language: TrendForecastLanguage, listed: readonly StoredForecastTopic[] = ranked): TrendForecastResearchDirection[] {
  const byTopic = new Map(ranked.map((topic) => [topic.topicId, topic]));
  const build = (topics: readonly StoredForecastTopic[]) => buildForecastResearchDirections(topics.map((topic) => ({ ...topic, signals: topic.signals as unknown as TrendForecastSignals })), language).map((direction) => {
    const topic = byTopic.get(direction.topicId);
    return {
      ...direction,
      probability: topic?.probability,
      outlook: topic?.outlook as TrendForecastTopic["outlook"] | undefined,
      coverage: (topic ? storedCoverage(topic.coverage)[direction.kind] : undefined) ?? null,
    };
  });
  const base = build(ranked);
  const medians = lensMedians(base);
  return (listed === ranked ? base : build(listed)).map((direction) => {
    const lensMedianCoverage = medians.get(direction.kind) ?? null;
    return { ...direction, lensMedianCoverage, opportunity: opportunityLabel(direction.outlook, direction.coverage, lensMedianCoverage) };
  });
}
