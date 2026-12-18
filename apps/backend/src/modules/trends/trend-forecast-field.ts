/**
 * Field-level view of a trend forecast run: where in the IT scope the likely fast growers concentrate (per-subfield
 * statistics, no I/O) and the AI synthesis of the whole forecast. Same grounding rules as trend-forecast.prompt.ts:
 * the statistics decide, the LLM only explains, may state only numbers of the METRICS block, must hedge, and may
 * cite only topic ids and subfield names that the metrics list.
 */
import type { TrendForecastFieldSummary, TrendForecastSubfieldStat, TrendForecastSignals } from "@trend/shared-types";
import { LlmContentError } from "../llm/gemini.client.js";
import { collectAllowedNumbers, findUnsupportedNumbers, sanitizeIds, UNTRUSTED_DATA_PREAMBLE } from "../llm/grounding.js";
import { OUTLOOK_WORDS, displayProbabilityPct, forecastOutlook, type ForecastLanguage, type ForecastTrackRecord } from "./trend-forecast.prompt.js";

export const TREND_FORECAST_FIELD_PROMPT_VERSION = "trend-forecast-field-v1";
/** A subfield with fewer eligible topics is listed but never called a hotspot. */
export const SUBFIELD_MIN_TOPICS = 8;
export const OTHER_SUBFIELD = "Other";
export const FIELD_TOP_TOPICS = 12;

export interface FieldForecastTopic {
  topicId: string;
  topicName: string;
  subfieldName: string | null;
  /** Calibrated probability. */
  probability: number;
  rawProbability: number;
  signals: TrendForecastSignals;
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * Per-subfield statistics over every eligible topic. Because the probabilities are calibrated, their sum estimates how
 * many topics may grow among the fastest; dividing by what an average subfield of that size gets (topics × labelTop)
 * gives the lift. Sorted by lift, small subfields last.
 */
export function summarizeForecastBySubfield(topics: FieldForecastTopic[], labelTop: number): TrendForecastSubfieldStat[] {
  const groups = new Map<string, FieldForecastTopic[]>();
  for (const topic of topics) {
    const key = topic.subfieldName?.trim() || OTHER_SUBFIELD;
    groups.set(key, [...(groups.get(key) ?? []), topic]);
  }
  return [...groups.entries()]
    .map(([subfieldName, members]) => {
      const expected = members.reduce((sum, topic) => sum + topic.probability, 0);
      const baseline = members.length * labelTop;
      const ordered = [...members].sort((a, b) => b.rawProbability - a.rawProbability);
      return {
        subfieldName,
        topics: members.length,
        likely: members.filter((topic) => forecastOutlook(topic.probability) === "likely").length,
        possible: members.filter((topic) => forecastOutlook(topic.probability) === "possible").length,
        expectedFastGrowers: round(expected, 1),
        lift: baseline > 0 ? round(expected / baseline, 2) : 0,
        small: members.length < SUBFIELD_MIN_TOPICS,
        topTopics: ordered.slice(0, 3).map((topic) => ({ topicId: topic.topicId, topicName: topic.topicName, probability: topic.probability })),
      };
    })
    .sort((a, b) => Number(a.small) - Number(b.small) || b.lift - a.lift || b.expectedFastGrowers - a.expectedFastGrowers);
}

export interface FieldSummaryInput {
  decisionYear: number;
  horizon: number;
  labelTop: number;
  trackRecord: ForecastTrackRecord;
  /** Every eligible topic, ranked by raw probability. */
  topics: FieldForecastTopic[];
  subfields: TrendForecastSubfieldStat[];
  flaggedCount: number;
  language: ForecastLanguage;
}

const pct = (fraction: number) => Math.round(fraction * 100);

/** The only figures the model is given; the same object feeds the prompt and the number check. */
export function buildFieldMetrics(input: FieldSummaryInput) {
  const { decisionYear, horizon, labelTop, trackRecord, topics, subfields } = input;
  const expectedTotal = topics.reduce((sum, topic) => sum + topic.probability, 0);
  return {
    scope: "IT / computer science publications (OpenAlex topics)",
    forecastMadeFromFirstHalfOf: decisionYear,
    forecastUntilEndOf: decisionYear + horizon,
    question: `Which topics' share of IT publications may grow among the fastest ${pct(labelTop)}% of topics between ${decisionYear - 1} and ${decisionYear + horizon}?`,
    overview: {
      eligibleTopics: topics.length,
      expectedFastGrowers: round(expectedTotal, 1),
      likelyTopics: topics.filter((topic) => forecastOutlook(topic.probability) === "likely").length,
      possibleTopics: topics.filter((topic) => forecastOutlook(topic.probability) === "possible").length,
      topicsSetAsideForSuddenJumps: input.flaggedCount,
    },
    subfields: subfields.map((stat) => ({
      subfield: stat.subfieldName,
      topics: stat.topics,
      likely: stat.likely,
      possible: stat.possible,
      expectedFastGrowers: stat.expectedFastGrowers,
      lift: stat.lift,
      tooSmallToCallAHotspot: stat.small,
      topTopicIds: stat.topTopics.map((topic) => topic.topicId),
    })),
    topTopics: topics.slice(0, FIELD_TOP_TOPICS).map((topic) => ({
      topicId: topic.topicId,
      topic: topic.topicName,
      subfield: topic.subfieldName ?? OTHER_SUBFIELD,
      probabilityPct: displayProbabilityPct(topic.probability),
      outlookInOutputLanguage: OUTLOOK_WORDS[input.language][forecastOutlook(topic.probability)],
      firstHalfShareChangePct: topic.signals.firstHalfShareChangePct,
      secondaryAttentionChangePct: topic.signals.secondaryAttentionChangePct,
    })),
    meaning: {
      expectedFastGrowers: "sum of calibrated probabilities: about how many topics may grow among the fastest (an estimate, not a count of certain trends)",
      lift: "expectedFastGrowers divided by what an average group of the same size would get; above 1 means likely growth is concentrated there",
      firstHalfShareChangePct: `change of the topic's share of IT papers, Jan–Jun ${decisionYear} vs Jan–Jun ${decisionYear - 1}`,
      secondaryAttentionChangePct: "change of works from any field that mention the topic as a secondary topic (attention from other areas)",
    },
    modelTrackRecord: {
      backtestYears: trackRecord.years,
      topK: trackRecord.k,
      precisionAtTopKPct: pct(trackRecord.precisionAtK),
      randomPickPct: pct(trackRecord.baseRate),
    },
    dataNotes: [
      "Shares, not paper counts: the growth of the whole field cancels out; volume is never evidence of a trend.",
      "The latest half year is still being indexed by OpenAlex.",
      "Topic labels come from OpenAlex's automatic classification.",
    ],
  };
}

export function buildAllowedFieldNumbers(input: FieldSummaryInput): number[] {
  const numbers = collectAllowedNumbers(buildFieldMetrics(input));
  return [...numbers, 100, ...numbers.filter((value) => !Number.isInteger(value)).map(Math.round)];
}

export function buildFieldSystemPrompt(): string {
  return [
    UNTRUSTED_DATA_PREAMBLE,
    "You write a short, grounded overview of a research-trend FORECAST for a whole field, for students and researchers choosing a direction.",
    "The probabilities, expected counts and lifts in METRICS were computed by a statistical model; repeat them, never change or re-estimate them.",
    "Use only numbers that appear in the METRICS block; never compute or estimate new figures (no sums, differences or ratios of your own).",
    "It is a forecast, not a fact: use hedged wording (likely, may, could; in Vietnamese: có khả năng, có thể, dự đoán). Never write that a topic or area will certainly become a trend.",
    "Group the top topics into a few themes only when their names clearly belong together; a theme may cite only topic ids from METRICS.",
    "Name subfields exactly as METRICS spells them. Do not call a subfield marked tooSmallToCallAHotspot a hotspot.",
    "Suggestions are concrete next steps for someone choosing a research direction.",
    "Write every sentence entirely in the output language; topic and subfield names may stay as given.",
    "Return only the requested JSON.",
  ].join("\n");
}

export function buildFieldPrompt(input: FieldSummaryInput): string {
  const lang = input.language === "vi" ? "Vietnamese" : "English";
  return [
    `OUTPUT LANGUAGE: ${lang}.`,
    "Write the field overview ONLY from the metrics below.",
    "",
    "<<<METRICS>>>",
    JSON.stringify(buildFieldMetrics(input), null, 2),
    "<<<END_METRICS>>>",
    "",
    "Return JSON with exactly this shape:",
    JSON.stringify(
      {
        headline: "one sentence: where likely growth concentrates this year",
        summary: "one paragraph: the overall picture, the two or three areas with the highest lift and the strongest topics, hedged",
        themes: [{ title: "short name of a group of related top topics", text: "what the group suggests", topicIds: ["<topicId from METRICS>"] }],
        subfieldOutlook: [{ subfieldName: "<subfield exactly as in METRICS>", text: "its outlook in one sentence" }],
        suggestions: ["concrete next step for a student or researcher"],
        cautions: ["limit of this forecast"],
      },
      null,
      2,
    ),
  ].join("\n");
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
 * Shape, figures and wording. A made-up number, a certainty word or a missing hedge in the headline or summary rejects
 * the answer (the caller asks once more); in a list item it only drops the item. Theme topic ids are kept only when
 * the metrics list them; a subfield outlook only when its name matches a listed subfield.
 */
export function validateFieldSummary(out: unknown, input: FieldSummaryInput): TrendForecastFieldSummary {
  const candidate = (out && typeof out === "object" ? out : {}) as Record<string, unknown>;
  if (typeof candidate.headline !== "string" || !candidate.headline.trim() || typeof candidate.summary !== "string" || !candidate.summary.trim()) {
    throw new LlmContentError("Invalid field summary shape");
  }
  const language = input.language;
  const allowed = buildAllowedFieldNumbers(input);
  const headline = candidate.headline.trim();
  const summary = candidate.summary.trim();
  for (const text of [headline, summary]) {
    const invented = findUnsupportedNumbers(text, allowed);
    if (invented.length) throw new LlmContentError(`Field summary cites numbers not in the metrics: ${invented.join(", ")}`);
    if (CERTAINTY[language].test(text)) throw new LlmContentError("Field summary states certainty; it must be phrased as a forecast");
  }
  if (!HEDGES[language].test(summary)) throw new LlmContentError("Field summary lacks forecast wording (likely / may / có khả năng)");

  const ok = (text: string) => findUnsupportedNumbers(text, allowed).length === 0 && !CERTAINTY[language].test(text);
  const strings = (value: unknown, max: number) => (Array.isArray(value) ? value : []).map(String).map((text) => text.trim()).filter((text) => text && ok(text)).slice(0, max);
  const metrics = buildFieldMetrics(input);
  const topicIds = new Set(metrics.topTopics.map((topic) => topic.topicId));
  const subfieldByKey = new Map(input.subfields.map((stat) => [stat.subfieldName.toLowerCase(), stat]));

  const themes = (Array.isArray(candidate.themes) ? candidate.themes : [])
    .map((item) => {
      const theme = (item && typeof item === "object" ? item : {}) as { title?: unknown; text?: unknown; topicIds?: unknown };
      return {
        title: typeof theme.title === "string" ? theme.title.trim() : "",
        text: typeof theme.text === "string" ? theme.text.trim() : "",
        topicIds: sanitizeIds(Array.isArray(theme.topicIds) ? theme.topicIds.map((id) => String(id).toUpperCase()) : [], topicIds),
      };
    })
    .filter((theme) => theme.title && theme.text && theme.topicIds.length > 0 && ok(theme.title) && ok(theme.text))
    .slice(0, 4);

  const subfieldOutlook = (Array.isArray(candidate.subfieldOutlook) ? candidate.subfieldOutlook : [])
    .map((item) => {
      const entry = (item && typeof item === "object" ? item : {}) as { subfieldName?: unknown; text?: unknown };
      const stat = typeof entry.subfieldName === "string" ? subfieldByKey.get(entry.subfieldName.trim().toLowerCase()) : undefined;
      return { subfieldName: stat?.subfieldName ?? "", text: typeof entry.text === "string" ? entry.text.trim() : "" };
    })
    .filter((entry, index, list) => entry.subfieldName && entry.text && ok(entry.text) && list.findIndex((other) => other.subfieldName === entry.subfieldName) === index)
    .slice(0, 6);

  return { language, headline, summary, themes, subfieldOutlook, suggestions: strings(candidate.suggestions, 4), cautions: strings(candidate.cautions, 3) };
}
