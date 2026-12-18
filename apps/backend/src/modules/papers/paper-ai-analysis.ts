import {
  formatEvidence,
  sanitizeForPrompt,
  UNTRUSTED_DATA_PREAMBLE,
} from "../llm/grounding.js";

export const PAPER_AI_ANALYSIS_PROMPT_VERSION = "paper-ai-analysis-v2-questions";

export interface PaperAnalysisInput {
  title: string;
  abstractText: string;
}

export interface PaperAnalysisContent {
  researchQuestions?: string[];
  summary: string | null;
  methods: string | null;
  dataset: string | null;
  findings: string[];
  limitations: string[];
  contributions: string[];
  futureWork: string[];
  keyTerms: string[];
}

export interface PaperAiAnalysis extends PaperAnalysisContent {
  extractedBy: "llm";
  analysisPromptVersion: string;
  extractedAt: Date;
}

const MAX_ABSTRACT_CHARS = 5000;
const MAX_TEXT_CHARS = 240;
const MAX_LIST_ITEMS = 8;

export const PAPER_ANALYSIS_SYSTEM_PROMPT = [
  "You extract structured knowledge from academic paper abstracts.",
  UNTRUSTED_DATA_PREAMBLE,
  "Use ONLY the provided title and abstract. Do not infer missing details.",
  "If the abstract does not state a field, use null for scalar fields and [] for list fields.",
  "Return ONLY valid JSON. No markdown fences, no commentary.",
].join("\n");

export function buildPaperAnalysisPrompt(input: PaperAnalysisInput): string {
  const evidence = formatEvidence(
    [
      {
        title: input.title,
        abstractText: input.abstractText,
      },
    ],
    { maxAbstractChars: MAX_ABSTRACT_CHARS },
  );

  return [
    `PROMPT_VERSION: ${PAPER_AI_ANALYSIS_PROMPT_VERSION}`,
    "Extract the fields below ONLY from the abstract. If not stated, use null or [].",
    "",
    "DATA:",
    evidence.text,
    "",
    "Return JSON exactly shaped as:",
    JSON.stringify({
      researchQuestions: ["string (only explicitly stated research questions)"],
      summary: "string|null",
      methods: "string|null",
      dataset: "string|null",
      findings: ["string"],
      limitations: ["string"],
      contributions: ["string"],
      futureWork: ["string"],
      keyTerms: ["string"],
    }),
  ].join("\n");
}

type AnalysisField = keyof PaperAnalysisContent;

/**
 * Key spellings models use for each field, compared after lowercasing and dropping everything but letters and digits
 * (so `future_work`, `Future Work` and `futureWork` all match). Local / OpenAI-compatible models often ignore the exact
 * camelCase names in the prompt.
 */
const FIELD_ALIASES: Record<AnalysisField, string[]> = {
  researchQuestions: ["researchquestions", "researchquestion", "questions", "rqs", "rq"],
  summary: ["summary", "abstractsummary", "overview", "tldr"],
  methods: ["methods", "method", "methodology", "methodologies", "approach"],
  dataset: ["dataset", "datasets", "data", "datasource", "datasources"],
  findings: ["findings", "finding", "results", "keyfindings", "mainfindings"],
  limitations: ["limitations", "limitation"],
  contributions: ["contributions", "contribution", "keycontributions"],
  futureWork: ["futurework", "futuredirections", "futureresearch"],
  keyTerms: ["keyterms", "keywords", "terms", "keyconcepts"],
};
const ITEM_TEXT_KEYS = ["text", "value", "content", "description", "name", "term", "finding", "statement", "question", "summary"];
const WRAPPER_KEYS = ["analysis", "data", "result", "output", "extraction"];

const normalizeKey = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Turns model output into a plain object: parses a JSON string (fences allowed), takes the first object of an array. */
function asObject(raw: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 3 || raw == null) return null;
  if (typeof raw === "string") {
    const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    if (!text.startsWith("{") && !text.startsWith("[")) return null;
    try { return asObject(JSON.parse(text), depth + 1); } catch { return null; }
  }
  if (Array.isArray(raw)) return raw.length ? asObject(raw[0], depth + 1) : null;
  return typeof raw === "object" ? (raw as Record<string, unknown>) : null;
}

function pickFields(obj: Record<string, unknown>): Partial<Record<AnalysisField, unknown>> {
  const byKey = new Map(Object.entries(obj).map(([key, value]) => [normalizeKey(key), value] as const));
  const picked: Partial<Record<AnalysisField, unknown>> = {};
  for (const field of Object.keys(FIELD_ALIASES) as AnalysisField[]) {
    const alias = FIELD_ALIASES[field].find((name) => byKey.has(name) && byKey.get(name) != null);
    if (alias) picked[field] = byKey.get(alias);
  }
  return picked;
}

/** Finds the analysis fields, also when the model nested them one level deeper (`{analysis: {...}}`, `{data: "..."}`). */
function locateFields(raw: unknown, depth = 0): Partial<Record<AnalysisField, unknown>> {
  const obj = asObject(raw);
  if (!obj) return {};
  const picked = pickFields(obj);
  if (Object.keys(picked).length || depth >= 2) return picked;
  for (const [key, value] of Object.entries(obj)) {
    if (!WRAPPER_KEYS.includes(normalizeKey(key))) continue;
    const nested = locateFields(value, depth + 1);
    if (Object.keys(nested).length) return nested;
  }
  return {};
}

export function sanitizePaperAnalysis(raw: unknown): PaperAnalysisContent {
  const obj = locateFields(raw);
  return {
    researchQuestions: cleanList(obj.researchQuestions),
    summary: cleanScalar(obj.summary),
    methods: cleanScalar(obj.methods),
    dataset: cleanScalar(obj.dataset),
    findings: cleanList(obj.findings),
    limitations: cleanList(obj.limitations),
    contributions: cleanList(obj.contributions),
    futureWork: cleanList(obj.futureWork),
    keyTerms: cleanTerms(obj.keyTerms),
  };
}

/** True when the extraction found nothing at all in any field. */
export function isEmptyPaperAnalysis(analysis: PaperAnalysisContent): boolean {
  return !analysis.summary && !analysis.methods && !analysis.dataset && !analysis.researchQuestions?.length
    && !analysis.findings.length && !analysis.limitations.length && !analysis.keyTerms.length
    && !analysis.contributions.length && !analysis.futureWork.length;
}

export function withAnalysisMetadata(content: PaperAnalysisContent, extractedAt = new Date()): PaperAiAnalysis {
  return {
    ...content,
    extractedBy: "llm",
    analysisPromptVersion: PAPER_AI_ANALYSIS_PROMPT_VERSION,
    extractedAt,
  };
}

/** Text of one value: a string, a number, or the text field of an object (`{text: "..."}`, `{name: "..."}`). */
function textOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>);
    const named = entries.find(([key, item]) => ITEM_TEXT_KEYS.includes(normalizeKey(key)) && typeof item === "string");
    const first = named ?? entries.find(([, item]) => typeof item === "string");
    return first ? (first[1] as string) : null;
  }
  return null;
}

function cleanText(value: unknown): string | null {
  const text = textOf(value);
  if (text == null) return null;
  const cleaned = truncate(sanitizeForPrompt(text), MAX_TEXT_CHARS);
  return cleaned.length > 0 && !/^(null|none|n\/a|not stated|not mentioned)\.?$/i.test(cleaned) ? cleaned : null;
}

function cleanScalar(value: unknown): string | null {
  if (Array.isArray(value)) return cleanText(value.map(textOf).filter((x): x is string => Boolean(x?.trim())).join("; "));
  return cleanText(value);
}

function cleanList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : value == null ? [] : [value];
  return items
    .map(cleanText)
    .filter((x): x is string => Boolean(x))
    .slice(0, MAX_LIST_ITEMS);
}

function cleanTerms(value: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of cleanList(value)) {
    const term = item.toLowerCase();
    if (!seen.has(term)) {
      seen.add(term);
      out.push(term);
    }
  }
  return out;
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value;
  if (maxChars <= 3) return value.slice(0, maxChars);
  return `${value.slice(0, maxChars - 3).trimEnd()}...`;
}
