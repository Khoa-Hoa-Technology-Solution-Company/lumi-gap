/**
 * AI write-up of one topic's trend forecast (experimental). The statistics decide, the model only explains:
 *   - the probability and the outlook label come from the logistic model (trend.forecast.ts), never from the LLM;
 *   - the LLM may state only numbers of the METRICS block (findUnsupportedNumbers);
 *   - it must phrase the result as a forecast (hedging words required, certainty words rejected);
 *   - possible drivers may cite only the representative papers given, as hypotheses.
 * Same grounding rules as trend-explain.prompt.ts.
 */
import { LlmContentError } from "../llm/gemini.client.js";
import { collectAllowedNumbers, findUnsupportedNumbers, formatEvidence, sanitizeIds, UNTRUSTED_DATA_PREAMBLE } from "../llm/grounding.js";
import type { TrendForecastSignals } from "@trend/shared-types";
import type { ForecastFeature } from "./trend.forecast.js";

export const TREND_FORECAST_PROMPT_VERSION = "trend-forecast-v3";

export type ForecastOutlook = "likely" | "possible" | "unlikely";
export type ForecastLanguage = "en" | "vi";

/** Outlook from the probability: likely at 0.7 or more, possible from 0.4 (project convention). */
export function forecastOutlook(probability: number): ForecastOutlook {
  if (probability >= 0.7) return "likely";
  if (probability >= 0.4) return "possible";
  return "unlikely";
}

/** Probability as a whole percentage, capped to 1–99: a forecast is never shown as certain. */
export function displayProbabilityPct(probability: number): number {
  return Math.min(99, Math.max(1, Math.round(probability * 100)));
}

/** Signal keys of the METRICS block; reasons may name only these. */
export const FORECAST_SIGNAL_KEYS = ["firstHalfShareChangePct", "lastYearShareChangePct", "longTrendPctPerYear", "neighborShareChangePct", "secondaryAttentionChangePct", "acceleration", "papersLastYear"] as const;
export type ForecastSignalKey = (typeof FORECAST_SIGNAL_KEYS)[number];

export const FORECAST_SIGNAL_KEYS_BY_FEATURE: Record<ForecastFeature, ForecastSignalKey> = {
  h1Growth: "firstHalfShareChangePct",
  prevYearGrowth: "lastYearShareChangePct",
  longTrend: "longTrendPctPerYear",
  neighborGrowth: "neighborShareChangePct",
  attentionGrowth: "secondaryAttentionChangePct",
  acceleration: "acceleration",
  size: "papersLastYear",
};

export interface ForecastTrackRecord {
  /** Decision years of the walk-forward backtest. */
  years: number;
  k: number;
  /** Mean share of the top-k that really grew among the fastest, 0–1. */
  precisionAtK: number;
  /** What a random pick of k topics gets, 0–1. */
  baseRate: number;
  auc: number;
}

export interface ForecastRepresentativePaper {
  id: string;
  title: string;
  abstractText?: string | null;
  publicationYear: number;
  citationCount: number;
}

export interface ForecastExplainInput {
  /** The topic with its display signals, as stored with the run, so a write-up can also be made after the run. */
  topic: { topicId: string; topicName: string; year: number; signals: TrendForecastSignals };
  probability: number;
  horizon: number;
  trackRecord: ForecastTrackRecord;
  subfieldName?: string;
  language: ForecastLanguage;
  papers: ForecastRepresentativePaper[];
}

/** Outlook as the words the write-up should use, in its own language. */
export const OUTLOOK_WORDS: Record<ForecastLanguage, Record<ForecastOutlook, string>> = {
  vi: { likely: "khả năng cao", possible: "có thể", unlikely: "khả năng thấp" },
  en: { likely: "likely", possible: "possible", unlikely: "unlikely" },
};

const ACCELERATION_WORDS: Record<TrendForecastSignals["acceleration"], string> = { faster: "faster than last year", slower: "slower than last year", same: "about the same pace" };
const pct = (fraction: number) => Math.round(fraction * 100);

/** The only figures the model is given; the same object feeds the prompt and the number check. */
export function buildForecastMetrics(input: ForecastExplainInput) {
  const { topic: row, probability, horizon, trackRecord } = input;
  const { signals } = row;
  return {
    topic: row.topicName,
    topicId: row.topicId,
    subfield: input.subfieldName ?? null,
    forecastMadeFromFirstHalfOf: row.year,
    forecastUntilEndOf: row.year + horizon,
    question: `Will the topic's share of IT publications grow among the fastest ${pct(trackRecord.baseRate)}% of topics between ${row.year - 1} and ${row.year + horizon}?`,
    probabilityPct: displayProbabilityPct(probability),
    outlook: forecastOutlook(probability),
    outlookInOutputLanguage: OUTLOOK_WORDS[input.language][forecastOutlook(probability)],
    signals: {
      firstHalfShareChangePct: signals.firstHalfShareChangePct,
      lastYearShareChangePct: signals.lastYearShareChangePct,
      longTrendPctPerYear: signals.longTrendPctPerYear,
      neighborShareChangePct: signals.neighborShareChangePct,
      secondaryAttentionChangePct: signals.secondaryAttentionChangePct,
      acceleration: ACCELERATION_WORDS[signals.acceleration],
      papersLastYear: signals.papersLastYear,
    },
    signalMeaning: {
      firstHalfShareChangePct: `change of the topic's share of IT papers, Jan–Jun ${row.year} vs Jan–Jun ${row.year - 1}`,
      lastYearShareChangePct: `change of the share, ${row.year - 1} vs ${row.year - 2}`,
      longTrendPctPerYear: `pace of the share over ${row.year - 5}–${row.year - 1}: its yearly slope as a % of the topic's typical (median) share in those years; a relative pace, not a compounding yearly growth (100 does not mean doubling every year)`,
      neighborShareChangePct: "same first-half change for the other topics of its subfield (interest around it)",
      secondaryAttentionChangePct: "works of any field that mention the topic as a secondary topic, first half vs the year before (attention from other areas)",
      papersLastYear: "volume only: a control, never evidence of a trend",
    },
    strongestSignals: signals.strongest.map(({ signal, pushes }) => ({ signal, pushes })),
    modelTrackRecord: {
      backtestYears: trackRecord.years,
      topK: trackRecord.k,
      precisionAtTopKPct: pct(trackRecord.precisionAtK),
      randomPickPct: pct(trackRecord.baseRate),
      auc: Math.round(trackRecord.auc * 100) / 100,
    },
    dataNotes: [
      "Shares, not paper counts: the growth of the whole field cancels out.",
      "The latest half year is still being indexed by OpenAlex.",
      "The topic passed the sudden-jump (re-classification) check.",
      "probabilityPct is calibrated on the model's past out-of-sample forecasts, so it reads as a frequency: of topics given this probability, about that share really grew among the fastest.",
    ],
  };
}

/** Numbers a forecast write-up may state: everything in the metrics, 100, and the rounded form of every decimal. */
export function buildAllowedForecastNumbers(input: ForecastExplainInput): number[] {
  const numbers = collectAllowedNumbers(buildForecastMetrics(input));
  return [...numbers, 100, ...numbers.filter((value) => !Number.isInteger(value)).map(Math.round)];
}

export function buildForecastSystemPrompt(): string {
  return [
    UNTRUSTED_DATA_PREAMBLE,
    "You write a short, grounded research-trend FORECAST for students and researchers.",
    "The probability and the outlook in METRICS were computed by a statistical model; repeat them, never change or re-estimate them.",
    "Use only numbers that appear in the METRICS block; never compute or estimate new figures.",
    "It is a forecast, not a fact: use hedged wording (likely, may, could; in Vietnamese: có khả năng, có thể, dự đoán). Never write that the topic will certainly or definitely become a trend.",
    "Paper volume is not evidence of a trend; explain with growth, acceleration, neighbouring topics and attention from other areas.",
    "possibleDrivers may cite only ids from the REPRESENTATIVE PAPERS block and must be phrased as hypotheses.",
    "Suggestions are concrete next steps for someone choosing a research direction (what to read, what to compare, which sub-question to look at).",
    "Write every sentence entirely in the output language: name the outlook with outlookInOutputLanguage and never add English words in parentheses or signal keys in the text.",
    "Return only the requested JSON.",
  ].join("\n");
}

export function buildForecastPrompt(input: ForecastExplainInput): string {
  const lang = input.language === "vi" ? "Vietnamese" : "English";
  const evidence = formatEvidence(
    input.papers.map((paper) => ({ id: paper.id, title: paper.title, abstractText: paper.abstractText ?? undefined, meta: `${paper.publicationYear}, ${paper.citationCount} citations` })),
    { maxAbstractChars: 400, emptyText: "(no representative papers available)" },
  );
  return [
    `OUTPUT LANGUAGE: ${lang}.`,
    "Write the forecast ONLY from the metrics below. Representative papers are context for hypotheses, not a source of figures.",
    "",
    "<<<METRICS>>>",
    JSON.stringify(buildForecastMetrics(input), null, 2),
    "<<<END_METRICS>>>",
    "",
    "REPRESENTATIVE PAPERS (recent, most cited; cite by id in possibleDrivers):",
    evidence.text,
    "",
    "Return JSON with exactly this shape:",
    JSON.stringify(
      {
        summary: "one paragraph: the forecast with its probability and outlook, and the two or three signals behind it",
        reasons: [{ text: "one signal and what it suggests", signals: [...FORECAST_SIGNAL_KEYS] }],
        possibleDrivers: [{ text: "hypothesis about why interest may be growing", paperIds: ["<id from REPRESENTATIVE PAPERS>"] }],
        suggestions: ["concrete next step for a student or researcher"],
        cautions: ["limit of this forecast: model track record, indexing lag, small base, mixed signals"],
      },
      null,
      2,
    ),
  ].join("\n");
}

export interface ForecastExplanation {
  topicId: string;
  topic: string;
  language: ForecastLanguage;
  probabilityPct: number;
  outlook: ForecastOutlook;
  summary: string;
  reasons: Array<{ text: string; signals: ForecastSignalKey[] }>;
  possibleDrivers: Array<{ text: string; paperIds: string[] }>;
  suggestions: string[];
  cautions: string[];
}

const HEDGES: Record<ForecastLanguage, RegExp> = {
  en: /\b(likely|likelihood|may|might|could|probab\w*|forecast\w*|expected|chance)\b/i,
  vi: /(có khả năng|có thể|dự đoán|dự báo|khả năng|xác suất)/i,
};
const CERTAINTY: Record<ForecastLanguage, RegExp> = {
  en: /\b(certainly|definitely|guaranteed?|undoubtedly|surely|without (a )?doubt)\b|will (certainly|definitely|surely)/i,
  vi: /(chắc chắn|đảm bảo|không thể nghi ngờ|nhất định sẽ)/i,
};

/**
 * Checks shape, figures and wording. A made-up number, a missing hedge or a certainty word in the summary rejects
 * the answer (the caller then asks once more); in a bullet a made-up number or a certainty word only drops it.
 * Probability and outlook are always taken from the metrics, whatever the model returned.
 */
export function validateForecastExplanation(out: unknown, input: ForecastExplainInput): ForecastExplanation {
  const candidate = (out && typeof out === "object" ? out : {}) as Record<string, unknown>;
  if (typeof candidate.summary !== "string" || !candidate.summary.trim() || !Array.isArray(candidate.reasons)) throw new LlmContentError("Invalid forecast explanation shape");
  const language = input.language;
  const allowed = buildAllowedForecastNumbers(input);
  const summary = candidate.summary.trim();
  const invented = findUnsupportedNumbers(summary, allowed);
  if (invented.length) throw new LlmContentError(`Forecast cites numbers not in the metrics: ${invented.join(", ")}`);
  if (CERTAINTY[language].test(summary)) throw new LlmContentError("Forecast states certainty; it must be phrased as a forecast");
  if (!HEDGES[language].test(summary)) throw new LlmContentError("Forecast summary lacks forecast wording (likely / may / có khả năng)");

  const ok = (text: string) => findUnsupportedNumbers(text, allowed).length === 0 && !CERTAINTY[language].test(text);
  const strings = (value: unknown, max: number) => (Array.isArray(value) ? value : []).map(String).map((text) => text.trim()).filter((text) => text && ok(text)).slice(0, max);
  const allowedPaperIds = new Set(input.papers.map((paper) => paper.id));
  const signalKeys = new Set<string>(FORECAST_SIGNAL_KEYS);

  const reasons = (candidate.reasons as unknown[])
    .map((item) => {
      const reason = (item && typeof item === "object" ? item : {}) as { text?: unknown; signals?: unknown };
      const signals = (Array.isArray(reason.signals) ? reason.signals : []).map(String).filter((key): key is ForecastSignalKey => signalKeys.has(key));
      return { text: typeof reason.text === "string" ? reason.text.trim() : "", signals: [...new Set(signals)] };
    })
    .filter((reason) => reason.text && reason.signals.length > 0 && ok(reason.text))
    .slice(0, 4);
  if (reasons.length === 0) throw new LlmContentError("Forecast gives no reason tied to a signal");

  const possibleDrivers = (Array.isArray(candidate.possibleDrivers) ? candidate.possibleDrivers : [])
    .map((item) => {
      const driver = (item && typeof item === "object" ? item : {}) as { text?: unknown; paperIds?: unknown };
      return { text: typeof driver.text === "string" ? driver.text.trim() : "", paperIds: sanitizeIds(Array.isArray(driver.paperIds) ? driver.paperIds : [], allowedPaperIds) };
    })
    .filter((driver) => driver.text && driver.paperIds.length > 0 && ok(driver.text))
    .slice(0, 3);

  const metrics = buildForecastMetrics(input);
  return {
    topicId: input.topic.topicId,
    topic: input.topic.topicName,
    language,
    probabilityPct: metrics.probabilityPct,
    outlook: metrics.outlook,
    summary,
    reasons,
    possibleDrivers,
    suggestions: strings(candidate.suggestions, 4),
    cautions: strings(candidate.cautions, 3),
  };
}
