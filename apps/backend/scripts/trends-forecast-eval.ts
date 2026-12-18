/**
 * Read-only backtest of the trend forecast (experimental, trend.forecast.ts).
 *
 * Question: at mid-year Y (data up to 30 June), do the growth signals of a topic
 * (same-half growth of its share, acceleration, long trend, growth of its
 * neighbours in the subfield, attention from works that carry it as a secondary
 * topic) tell which topics of the IT scope will grow among the fastest by the
 * end of year Y + horizon — better than simply taking the topics with the most
 * papers?
 *
 * Walk-forward: the model for year Y is trained only on years whose outcome was
 * already known by mid-Y. It compares five rankings per year: the logistic model,
 * a transparent signal score (mean z-score of the growth signals), momentum
 * (same-half growth alone), last year's growth, and volume (most papers).
 * Then it trains on every known year and ranks the topics of the current year.
 *
 * Every count is an OpenAlex aggregate, cached in Redis for 7 days. A first run
 * costs about one request per topic plus, per half year, one request per 10
 * topics (twice with the attention signal) and a few scope totals; the estimate
 * is printed before anything is fetched. A second run within the week costs none.
 *
 * Caveat: past halves are fully indexed today, which the current half is not;
 * shares cancel most of that lag (topic and scope are deflated alike), but the
 * backtest is still somewhat optimistic. Nothing is written to the database.
 *
 * Noise filters (trend.forecast.ts): growth signals are clipped, and topics whose
 * share jumps several-fold against their own history (suspected OpenAlex
 * re-classification) are left out of training, scoring and the forecast and
 * listed apart. --raw turns both off, to compare.
 *
 * AI write-up (--explain N): for the N top-ranked topics, the LLM writes the
 * forecast, its reasons, possible drivers and suggestions from the model's
 * numbers and a few recent, most-cited papers of the local corpus
 * (trend-forecast.prompt.ts). Probability and outlook come from the model; the
 * answer is rejected when it cites a number not in the metrics or states
 * certainty. Each new topic is one LLM call on the platform key (cached 7 days).
 *
 * Run: pnpm --filter backend eval:trends-forecast
 *      pnpm --filter backend eval:trends-forecast --from 2014 --horizon 1 --top 0.1 --k 20 --min-papers 100
 *      pnpm --filter backend eval:trends-forecast --no-attention --raw --json ./forecast.json
 *      pnpm --filter backend eval:trends-forecast --explain 5 --lang vi --md ./forecast.md
 *      pnpm --filter backend eval:trends-forecast --calibration platt --calibration-window 3   (default isotonic, 3 years)
 *
 * Calibration: the model's probabilities are recalibrated on its own out-of-sample
 * backtest forecasts of the most recent years (isotonic with blocks of at least 20
 * forecasts and smoothed rates by default, Platt for comparison), so "80%" means
 * that about 80% of topics given that probability really grew among the fastest.
 * Only recent years are used because the model's accuracy drifts down over time.
 * The report compares the variants on years calibrated with earlier years only.
 */
import { writeFile } from "node:fs/promises";
import { disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { disconnectRedis } from "../src/infrastructure/redis.js";
import { estimateForecastRequests, loadForecastPanel, representativePapers } from "../src/modules/trends/trend-forecast.data.js";
import { forecastDecisionYear, forecastHalfYears, forecastSignals, resolveEngineOptions, runForecastEngine } from "../src/modules/trends/trend-forecast.engine.js";
import { OUTLOOK_WORDS, type ForecastExplainInput, type ForecastExplanation, type ForecastLanguage, type ForecastRepresentativePaper } from "../src/modules/trends/trend-forecast.prompt.js";
import { explainForecastTopic } from "../src/modules/trends/trend-forecast.service.js";
import {
  DEFAULT_LABEL_TOP,
  FORECAST_METHODS,
  brierScore,
  evaluateCalibration,
  expectedCalibrationError,
  reliabilityBins,
  type CalibrationMethod,
  type ForecastRow,
} from "../src/modules/trends/trend.forecast.js";
import { IT_SCOPE_VERSION, itScopeTopics } from "../src/modules/trends/trend.scope.js";

/** Script default: a share built on fewer papers is too noisy to forecast (the module's own default is lower). */
const SCRIPT_MIN_PAPERS = 100;
const FLAGGED_LIST_LIMIT = 30;

function numberArg(argv: string[], name: string, fallback: number): number {
  const index = argv.indexOf(name);
  if (index === -1) return fallback;
  const value = Number(argv[index + 1]);
  if (!Number.isFinite(value)) throw new Error(`${name} needs a number`);
  return value;
}

function stringArg(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
}

function explanationMarkdown(item: ForecastExplanation, papers: ForecastRepresentativePaper[]): string {
  const vi = item.language === "vi";
  const titleOf = new Map(papers.map((paper) => [paper.id, `${paper.title} (${paper.publicationYear})`]));
  const section = (heading: string, lines: string[]) => (lines.length ? [`**${heading}**`, ...lines.map((line) => `- ${line}`), ""] : []);
  return [
    `### ${item.topic} — ${item.probabilityPct}% (${OUTLOOK_WORDS[item.language][item.outlook]})`,
    "",
    item.summary,
    "",
    ...section(vi ? "Lý do" : "Reasons", item.reasons.map((reason) => `${reason.text} _(${reason.signals.join(", ")})_`)),
    ...section(vi ? "Nguyên nhân có thể (giả thuyết)" : "Possible drivers (hypotheses)", item.possibleDrivers.map((driver) => `${driver.text} — ${driver.paperIds.map((id) => titleOf.get(id) ?? id).join("; ")}`)),
    ...section(vi ? "Đề xuất" : "Suggestions", item.suggestions),
    ...section(vi ? "Lưu ý" : "Cautions", item.cautions),
  ].join("\n");
}

const pct = (value: number | null) => (value === null ? "   n/a" : `${(value * 100).toFixed(1).padStart(5)}%`);
const num = (value: number | null, digits = 3) => (value === null ? "  n/a" : value.toFixed(digits).padStart(digits + 3));
/** Log share ratio as a % change of the share. */
const growth = (logRatio: number) => `${logRatio >= 0 ? "+" : ""}${((Math.exp(logRatio) - 1) * 100).toFixed(0)}%`.padStart(7);
const mean = (values: Array<number | null>) => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
};

async function main(): Promise<void> {
  const log = console.log;
  const argv = process.argv.slice(2);
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const lastCompleteYear = currentYear - 1;
  const firstYear = numberArg(argv, "--from", 2014);
  const horizon = numberArg(argv, "--horizon", 1);
  const labelTop = numberArg(argv, "--top", DEFAULT_LABEL_TOP);
  const k = numberArg(argv, "--k", 20);
  const minPapers = numberArg(argv, "--min-papers", SCRIPT_MIN_PAPERS);
  const rawMode = argv.includes("--raw");
  const attention = !argv.includes("--no-attention");
  const jsonPath = stringArg(argv, "--json");
  const mdPath = stringArg(argv, "--md");
  const explainCount = numberArg(argv, "--explain", 0);
  const language: ForecastLanguage = stringArg(argv, "--lang") === "en" ? "en" : "vi";
  const calibrationMethod: CalibrationMethod = stringArg(argv, "--calibration") === "platt" ? "platt" : "isotonic";
  const calibrationWindow = numberArg(argv, "--calibration-window", 3);
  const engineOptions = resolveEngineOptions({ firstYear, horizon, labelTop, k, minPapers, attention, raw: rawMode, calibration: calibrationMethod, calibrationWindow });
  const predictYear = forecastDecisionYear(now);
  const lastBacktestYear = lastCompleteYear - horizon;
  if (firstYear > lastBacktestYear) throw new Error(`--from must be at most ${lastBacktestYear} with --horizon ${horizon}`);

  const startedAt = Date.now();
  const topics = await itScopeTopics();
  const halfYears = forecastHalfYears(engineOptions, predictYear);
  log(`Trend forecast backtest — IT scope ${IT_SCOPE_VERSION}, ${topics.length} topics`);
  log(`decision years ${firstYear}–${lastBacktestYear} (+ prediction for ${predictYear}), horizon ${horizon}, label = top ${(labelTop * 100).toFixed(0)}% share growth, min ${minPapers} papers, attention ${attention ? "on" : "off"}, noise filters ${rawMode ? "off" : "on"}`);
  log(`OpenAlex requests if nothing is cached: about ${await estimateForecastRequests(halfYears, attention)} (cached for 7 days)\n`);

  const { panel, subfieldNames, missingAttention } = await loadForecastPanel(halfYears, attention);
  if (missingAttention > 0) log(`warning: ${missingAttention} topic-halves had fewer works in any position than as primary topic (missing from a group_by page); their attention is 0.\n`);
  const result = runForecastEngine(panel, predictYear, lastCompleteYear, engineOptions);
  const { rowsByYear, evaluations, model, ranked, flagged: flaggedNow } = result;
  log(`fetched and computed in ${((Date.now() - startedAt) / 1000).toFixed(1)}s\n`);

  if (!rawMode) {
    const backtestRows = [...rowsByYear.values()].flat();
    const shifted = backtestRows.filter((row) => row.levelShift.suspected);
    const outcomeShifted = backtestRows.filter((row) => !row.levelShift.suspected && row.outcomeShift);
    log(`Noise filter: ${shifted.length} topic-years flagged as level shift by mid-year, ${outcomeShifted.length} more whose outcome is a level shift (all left out of training and scoring)`);
    const show = (rows: ForecastRow[], label: string) => {
      if (!rows.length) return;
      log(`  ${label}:`);
      for (const row of [...rows].sort((a, b) => a.year - b.year || b.volume - a.volume).slice(0, FLAGGED_LIST_LIMIT)) {
        log(`    ${row.year}  H1 ${growth(row.raw.h1Growth)}  last yr ${growth(row.raw.prevYearGrowth)}  ${row.outcome === null ? "" : `outcome ${growth(row.outcome)}  `}${String(row.volume).padStart(6)} papers  ${row.topicName} (${row.topicId})`);
      }
      if (rows.length > FLAGGED_LIST_LIMIT) log(`    ... ${rows.length - FLAGGED_LIST_LIMIT} more`);
    };
    show(shifted, "level shift by mid-year");
    show(outcomeShifted, "outcome level shift");
    log("");
  }

  if (evaluations.length === 0) {
    log("No year has enough earlier years to train on: use an earlier --from.");
  } else {
    log(`Precision@${k}: share of the ${k} top-ranked topics that really grew among the fastest (base rate = what a random pick gets)`);
    log(`  ${"year".padEnd(6)}${"topics".padStart(7)}${"base".padStart(8)}${FORECAST_METHODS.map((method) => method.padStart(12)).join("")}`);
    for (const row of evaluations) {
      log(`  ${String(row.year).padEnd(6)}${String(row.topics).padStart(7)}${pct(row.positives / row.topics).padStart(8)}${FORECAST_METHODS.map((method) => pct(row.precisionAtK[method]).padStart(12)).join("")}`);
    }
    const baseRate = mean(evaluations.map((row) => row.positives / row.topics));
    log(`  ${"mean".padEnd(6)}${"".padStart(7)}${pct(baseRate).padStart(8)}${FORECAST_METHODS.map((method) => pct(mean(evaluations.map((row) => row.precisionAtK[method]))).padStart(12)).join("")}`);
    log(`\nAUC (0.5 = random, 1 = perfect ranking of every topic), mean over ${evaluations.length} years:`);
    log(`  ${FORECAST_METHODS.map((method) => `${method} ${num(mean(evaluations.map((row) => row.auc[method])))}`).join("   ")}`);
    log(`Brier score of the model's probabilities (lower is better; always predicting the base rate gives about ${num(baseRate === null ? null : baseRate * (1 - baseRate))}): ${num(mean(evaluations.map((row) => row.brier)))}`);
  }

  // Calibration: how far the stated probabilities are from the observed rates, raw and with each variant.
  // Every variant is tested on the same years (those with 2 known years before them); "all years" shows why the window matters.
  const variants: Array<{ label: string; method: CalibrationMethod; window?: number }> = [
    { label: `platt ${calibrationWindow}y`, method: "platt", window: calibrationWindow },
    { label: "isotonic all", method: "isotonic" },
    { label: `isotonic ${calibrationWindow}y`, method: "isotonic", window: calibrationWindow },
  ];
  const usedLabel = calibrationMethod === "platt" ? variants[0]!.label : variants[2]!.label;
  const calibrations = new Map(variants.map((variant) => [variant.label, evaluateCalibration(evaluations, { horizon, method: variant.method, ...(variant.window ? { window: variant.window } : {}) })]));
  const reference = calibrations.get(usedLabel)!;
  if (reference.years.length > 0) {
    const brierOf = (samples: Array<{ probability: number; label: 0 | 1 }>) => brierScore(samples.map((s) => s.probability), samples.map((s) => s.label));
    log(`\nCalibration — each year fitted only on earlier years' out-of-sample forecasts (tested on ${reference.years.join(", ")}, ${reference.raw.length} topic-years)`);
    log(`  ${"".padEnd(14)}${"Brier".padStart(8)}${"ECE".padStart(8)}   (ECE = mean gap between stated probability and observed rate)`);
    log(`  ${"raw".padEnd(14)}${num(brierOf(reference.raw)).padStart(8)}${num(expectedCalibrationError(reference.raw)).padStart(8)}`);
    for (const variant of variants) {
      const result = calibrations.get(variant.label)!;
      log(`  ${variant.label.padEnd(14)}${num(brierOf(result.calibrated)).padStart(8)}${num(expectedCalibrationError(result.calibrated)).padStart(8)}${variant.label === usedLabel ? "   ← used" : ""}`);
    }
    log(`  reliability: n / stated / observed per band of stated probability`);
    log(`  ${"stated".padEnd(10)}${["raw", ...variants.map((variant) => variant.label)].map((label) => label.padStart(26)).join("")}`);
    const bins = [reference.raw, ...variants.map((variant) => calibrations.get(variant.label)!.calibrated)].map((samples) => reliabilityBins(samples));
    bins[0]!.forEach((bin, index) => {
      const cells = bins.map((list) => {
        const cell = list[index]!;
        return `${String(cell.count).padStart(6)} ${pct(cell.meanPredicted)} ${pct(cell.observedRate)}`.padStart(26);
      });
      log(`  ${`${(bin.from * 100).toFixed(0)}–${(bin.to * 100).toFixed(0)}%`.padEnd(10)}${cells.join("")}`);
    });
  }
  if (result.calibration.method !== "none") log(`  forecast calibrated with ${usedLabel} on ${result.calibration.fittedOn.join(", ")}`);

  log(`\nModel trained on ${[...rowsByYear.values()].flat().filter((row) => row.label !== null).length} topic-years — weights on standardized signals (sign = direction, size = strength):`);
  model.features.forEach((feature, index) => log(`  ${feature.padEnd(16)} ${model.weights[index]! >= 0 ? "+" : ""}${model.weights[index]!.toFixed(3)}`));

  log(`\nForecast from H1 ${predictYear}: topics most likely to grow among the fastest by the end of ${predictYear + horizon} (${ranked.length} eligible, ${flaggedNow.length} flagged)`);
  log(`  growth columns are unclipped changes of the topic's share of the IT scope; papers = ${predictYear - 1}`);
  log(`  prob = calibrated probability, raw = the model before calibration`);
  log(`  ${"prob".padStart(6)} ${"raw".padStart(6)} ${"H1 YoY".padStart(7)} ${"last yr".padStart(7)} ${"neighb.".padStart(7)} ${attention ? `${"attent.".padStart(7)} ` : ""}${"papers".padStart(7)}  topic`);
  for (const { row, probability, rawProbability } of ranked.slice(0, k)) {
    const f = row.features;
    log(`  ${pct(probability)} ${pct(rawProbability)} ${growth(row.raw.h1Growth)} ${growth(row.raw.prevYearGrowth)} ${growth(f.neighborGrowth)} ${attention ? `${growth(f.attentionGrowth)} ` : ""}${String(row.volume).padStart(7)}  ${row.topicName} (${row.topicId})`);
  }
  if (flaggedNow.length) {
    log(`  flagged for a human check (sudden jump against their own history, likely re-classification), not ranked:`);
    for (const row of flaggedNow) {
      log(`    z ${(row.levelShift.z ?? 0).toFixed(1).padStart(5)}  H1 ${growth(row.raw.h1Growth)}  last yr ${growth(row.raw.prevYearGrowth)}  ${String(row.volume).padStart(6)} papers  ${row.topicName} (${row.topicId})`);
    }
  }
  if (predictYear === currentYear) log(`  note: H1 ${predictYear} is still being indexed by OpenAlex; shares cancel most of the lag, not all of it.`);

  // AI write-up of the top-ranked topics.
  const explanations: Array<{ explanation: ForecastExplanation; papers: ForecastRepresentativePaper[]; attempts: number }> = [];
  const explainFailures: Array<{ topic: string; error: string }> = [];
  if (explainCount > 0) {
    if (!result.trackRecord) throw new Error("--explain needs a backtest track record: use an earlier --from.");
    const trackRecord = result.trackRecord;
    log(`\nAI forecast write-up (${language}) for the top ${Math.min(explainCount, ranked.length)} topics:`);
    for (const { row, probability } of ranked.slice(0, explainCount)) {
      try {
        const papers = await representativePapers(row.topicId, predictYear).catch((err: unknown) => {
          log(`  (no local papers for ${row.topicId}: ${err instanceof Error ? err.message : String(err)})`);
          return [];
        });
        const subfieldName = subfieldNames.get(row.topicId);
        const input: ForecastExplainInput = { topic: { topicId: row.topicId, topicName: row.topicName, year: row.year, signals: forecastSignals(model, row) }, probability, horizon, trackRecord, language, papers, ...(subfieldName ? { subfieldName } : {}) };
        const { explanation, attempts } = await explainForecastTopic(input);
        explanations.push({ explanation, papers, attempts });
        log(`\n${explanationMarkdown(explanation, papers)}`);
        log(`  (${papers.length} local papers as context, ${attempts === 1 ? "accepted on the first answer or from cache" : "accepted after one rejected answer"})`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        explainFailures.push({ topic: row.topicName, error: message });
        log(`\n### ${row.topicName}: rejected or failed — ${message}`);
      }
    }
    log(`\nAI write-up: ${explanations.length} accepted (${explanations.filter((item) => item.attempts > 1).length} after a retry), ${explainFailures.length} rejected or failed.`);
    await disconnectPostgres().catch(() => undefined);
  }

  if (mdPath) {
    const lines = [
      `# ${language === "vi" ? "Dự đoán xu hướng" : "Trend forecast"} — H1 ${predictYear} → ${predictYear + horizon}`,
      "",
      language === "vi"
        ? `Dự đoán dựa trên số liệu OpenAlex (phạm vi IT ${IT_SCOPE_VERSION}). Đây là dự đoán, không phải kết luận chắc chắn.`
        : `Forecast from OpenAlex aggregates (IT scope ${IT_SCOPE_VERSION}). A forecast, not a certainty.`,
      "",
      ...explanations.map(({ explanation, papers }) => `${explanationMarkdown(explanation, papers)}\n`),
    ];
    await writeFile(mdPath, lines.join("\n"));
    log(`\nwrote ${mdPath}`);
  }

  if (jsonPath) {
    await writeFile(
      jsonPath,
      JSON.stringify({ generatedAt: now.toISOString(), scopeVersion: IT_SCOPE_VERSION, options: { firstYear, horizon, labelTop, k, minPapers, attention, rawMode }, evaluations, calibration: { method: calibrationMethod, window: calibrationWindow, testedYears: reference.years, fittedOn: result.calibration.fittedOn }, model, forecast: { year: predictYear, topics: ranked.map(({ row, probability }) => ({ ...row, probability })), flagged: flaggedNow }, explanations, explainFailures }, null, 2),
    );
    log(`\nwrote ${jsonPath}`);
  }

  await disconnectRedis().catch(() => undefined);
  process.exit(0);
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await disconnectRedis().catch(() => undefined);
  process.exit(1);
});
