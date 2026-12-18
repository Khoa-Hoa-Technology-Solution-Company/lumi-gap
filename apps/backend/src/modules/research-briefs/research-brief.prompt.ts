/**
 * Topic-specific research questions of a research brief (step 3). The forecast statistics decide the topic and the
 * lens; the model only narrows the rule-based template question using the seed papers:
 *   - paperIds are aliases (P1..P5) of the seed papers, mapped back to public ids here, never raw database ids;
 *   - whyNow may state only numbers of the METRICS block and must be hedged;
 *   - no text may claim a research gap: confirming one is the gap analysis (step 4), not this prompt.
 * Same grounding rules as trend-explain.prompt.ts and trend-forecast.prompt.ts.
 */
import type { ResearchBriefQuestion, ResearchBriefSourceSnapshot, TrendForecastLanguage, TrendForecastResearchKind } from "@trend/shared-types";
import { LlmContentError } from "../llm/gemini.client.js";
import { collectAllowedNumbers, findUnsupportedNumbers, sanitizeForPrompt, truncate, UNTRUSTED_DATA_PREAMBLE } from "../llm/grounding.js";

export const RESEARCH_BRIEF_QUESTIONS_PROMPT_VERSION = "research-brief-questions-v3";

export const BRIEF_QUESTION_KINDS: readonly TrendForecastResearchKind[] = ["field-validation", "reproducibility", "transfer"];
const MAX_QUESTION_CHARS = 400;
const MAX_FIELD_CHARS = 1000;
const MAX_ABSTRACT_CHARS = 1200;
const MAX_QUESTIONS = 3;
const MIN_QUESTIONS = 2;

export const RESEARCH_BRIEF_QUESTIONS_SYSTEM_PROMPT = [
  UNTRUSTED_DATA_PREAMBLE,
  "You help a researcher turn a forecast research direction into 2 or 3 concrete, answerable research questions.",
  "Keep the topic and the lens (kind) given. Every question must be narrower than the template question: name a concrete method, dataset or setting taken from the seed papers.",
  "paperIds may contain only the aliases P1..P5 of the SEED PAPERS block, and every question must cite at least one alias.",
  "The aliases are internal: never write P1..P5 in question, scope, whyNow or evidenceToSeek. Describe the study in words instead (for example \"the controlled experiment on explanation length\").",
  "whyNow may use only numbers that appear in the METRICS block, never compute or estimate new figures, and must be hedged (for example \"may\", \"could\", \"có thể\"). Leave whyNow empty if nothing in METRICS supports it.",
  "Never claim that something is a research gap or has not been done (no \"no one has\", \"first to\", \"never been studied\", \"chưa ai\", \"lần đầu tiên\", \"khoảng trống\"): whether a gap exists is checked later with literature evidence.",
  "Do not invent datasets, methods or results that the seed papers do not mention.",
  "Return only the requested JSON.",
].join("\n");

export interface BriefQuestionTemplate {
  kind: TrendForecastResearchKind | null;
  question: string;
  scope: string;
  evidenceToSeek: string;
}

export interface BriefQuestionSeedPaper {
  /** Public id, what ends up in `paperIds` of a stored question. */
  id: string;
  title: string;
  publicationYear: number | null;
  abstractText?: string | null;
}

export interface BriefQuestionsInput {
  topicName: string;
  subfieldName: string | null;
  /** The lens of a direction brief; null for a topic brief, which then lists all three templates. */
  directionKind: TrendForecastResearchKind | null;
  templates: BriefQuestionTemplate[];
  snapshot: Pick<ResearchBriefSourceSnapshot, "decisionYear" | "horizon" | "probability" | "outlook" | "signals">;
  language: TrendForecastLanguage;
  papers: BriefQuestionSeedPaper[];
  /** AI questions suggested earlier for this brief; a "suggest again" must propose different ones. */
  avoidQuestions?: string[];
}

export const paperAlias = (index: number) => `P${index + 1}`;

/** The only figures the model is given; the same object feeds the prompt and the number check. */
export function buildBriefMetrics(snapshot: BriefQuestionsInput["snapshot"]) {
  const signals = snapshot.signals ?? ({} as Partial<BriefQuestionsInput["snapshot"]["signals"]>);
  const round = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 10) / 10 : undefined);
  return {
    decisionYear: snapshot.decisionYear,
    horizonYears: snapshot.horizon,
    probabilityPct: Math.min(99, Math.max(1, Math.round(snapshot.probability * 100))),
    outlook: snapshot.outlook,
    signals: {
      firstHalfShareChangePct: round(signals.firstHalfShareChangePct),
      lastYearShareChangePct: round(signals.lastYearShareChangePct),
      longTrendPctPerYear: round(signals.longTrendPctPerYear),
      neighborShareChangePct: round(signals.neighborShareChangePct),
      secondaryAttentionChangePct: round(signals.secondaryAttentionChangePct),
      acceleration: signals.acceleration,
    },
  };
}

/** Numbers whyNow may state: the metrics, 100, and the rounded form of every decimal. */
export function buildAllowedBriefNumbers(snapshot: BriefQuestionsInput["snapshot"]): number[] {
  const numbers = collectAllowedNumbers(buildBriefMetrics(snapshot));
  return [...numbers, 100, ...numbers.filter((value) => !Number.isInteger(value)).map(Math.round)];
}

export function buildBriefQuestionsPrompt(input: BriefQuestionsInput): string {
  const lang = input.language === "vi" ? "Vietnamese" : "English";
  const papers = input.papers.slice(0, 5).map((paper, index) => {
    const alias = paperAlias(index);
    const abstract = truncate(sanitizeForPrompt(paper.abstractText || "(no abstract)"), MAX_ABSTRACT_CHARS);
    return [`<<<ABSTRACT_${alias}>>>`, `[${alias}] ${sanitizeForPrompt(paper.title)} (${paper.publicationYear ?? "n.d."})`, abstract, `<<<END_ABSTRACT_${alias}>>>`].join("\n");
  });
  const templates = input.templates.map((template) => ({
    kind: template.kind,
    question: sanitizeForPrompt(template.question),
    scope: sanitizeForPrompt(template.scope),
    evidenceToSeek: sanitizeForPrompt(template.evidenceToSeek),
  }));
  return [
    `OUTPUT LANGUAGE: ${lang}. Write question, scope, whyNow and evidenceToSeek in that language.`,
    "Write 2 or 3 research questions that narrow the template question(s) below, using the seed papers for methods, datasets and settings. The papers are context, not a source of figures.",
    "",
    `Topic: ${sanitizeForPrompt(input.topicName)}`,
    `Subfield: ${sanitizeForPrompt(input.subfieldName ?? "unknown")}`,
    input.directionKind ? `Lens (kind): ${input.directionKind}` : `Lens (kind): none chosen; each question uses one of ${BRIEF_QUESTION_KINDS.join(", ")}`,
    "",
    "TEMPLATE QUESTIONS:",
    JSON.stringify(templates, null, 2),
    "",
    "<<<METRICS>>>",
    JSON.stringify(buildBriefMetrics(input.snapshot), null, 2),
    "<<<END_METRICS>>>",
    "",
    ...(input.avoidQuestions?.length
      ? [
          "EARLIER SUGGESTIONS (the user asked for new ones: do not repeat or paraphrase them; take a different method, dataset, population or setting from the seed papers):",
          JSON.stringify(input.avoidQuestions.map((question) => sanitizeForPrompt(question)), null, 2),
          "",
        ]
      : []),
    "SEED PAPERS (cite by alias in paperIds):",
    papers.length ? papers.join("\n\n") : "(no seed papers)",
    "",
    "Return JSON with exactly this shape:",
    JSON.stringify(
      {
        questions: [
          {
            question: "one concrete, answerable research question",
            scope: "population, data, period or setting",
            whyNow: "hedged reason using only METRICS numbers, or empty",
            evidenceToSeek: "what to look for in the literature",
            paperIds: ["P1"],
            kind: input.directionKind ?? "field-validation",
          },
        ],
      },
      null,
      2,
    ),
  ].join("\n");
}

const GAP_CLAIMS = [
  /ch(?:ư|u)a\s+(?:ai|có\s+nghiên\s+cứu|từng|được\s+nghiên\s+cứu|có\s+công\s+trình)/i,
  /l(?:ầ|a)n\s+đ(?:ầ|a)u\s+ti(?:ê|e)n/i,
  /ch(?:ư|u)a\s+có\s+(?:bài|công\s+trình|nghiên\s+cứu)/i,
  /kho(?:ả|a)ng\s+tr(?:ố|o)ng/i,
  /b(?:ỏ|o)\s+ng(?:ỏ|o)/i,
  /\bno\s+(?:one|study|studies|research|prior\s+work)\b/i,
  /\b(?:first|the\s+first)\s+(?:to|study|time)\b/i,
  /\bnever\s+(?:been\s+)?(?:studied|explored|investigated|examined|tested)\b/i,
  /\b(?:un|under)(?:explored|studied)\b/i,
  /\bresearch\s+gaps?\b/i,
  /\bgaps?\s+in\s+the\s+(?:literature|research)\b/i,
  /\bhas\s+not\s+(?:yet\s+)?been\s+(?:studied|explored|done)\b/i,
];

const HEDGES = [/\bm(?:a|i)y\b/i, /\bmight\b/i, /\bcould\b/i, /\bpossibl[ey]\b/i, /\bsuggests?\b/i, /\bappears?\b/i, /\blikely\b/i, /\bpotentially\b/i, /\bperhaps\b/i, /có\s+thể/i, /nhiều\s+khả\s+năng/i, /dường\s+như/i, /gợi\s+ý/i, /khả\s+năng/i, /có\s+lẽ/i];

export const claimsResearchGap = (text: string) => GAP_CLAIMS.some((pattern) => pattern.test(text.normalize("NFC")));
export const isHedged = (text: string) => HEDGES.some((pattern) => pattern.test(text.normalize("NFC")));

export interface ValidateBriefQuestionsContext {
  /** Seed papers in alias order: index 0 is P1. */
  papers: Array<{ id: string; title?: string | null }>;
  allowedNumbers: number[];
  /** Template question texts; an answer identical to one adds nothing. */
  templateQuestions: string[];
  /** Earlier AI questions of the brief; an answer identical to one is dropped. */
  previousQuestions?: string[];
  directionKind: TrendForecastResearchKind | null;
}

const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim().length <= max ? value.trim() : null);
const ALIAS_MENTION = /\[?\b(P[1-9])\b\]?/g;

/** Short quoted title used in place of an alias the model wrote in prose despite the rule. */
function shortTitle(title: string | null | undefined): string {
  const words = String(title ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return "";
  return `“${words.slice(0, 8).join(" ")}${words.length > 8 ? "…" : ""}”`;
}

/** Replaces alias mentions (P1, [P2]) in prose with the paper's short title; unknown aliases are left as written. Pure. */
export function replaceAliasMentions(value: string, titles: ReadonlyMap<string, string>): string {
  return value.replace(ALIAS_MENTION, (match, alias: string) => titles.get(alias) || match);
}

/** Alias mentions removed, so their digits are not mistaken for cited numbers. */
const withoutAliases = (value: string) => value.replace(ALIAS_MENTION, " ");

const fold = (value: string) => value.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Keeps the valid items of a model answer and says why the others were dropped. Valid when at least two remain
 * (the caller asks once more otherwise).
 */
export function validateBriefQuestions(raw: unknown, ctx: ValidateBriefQuestionsContext): { questions: ResearchBriefQuestion[]; problems: string[] } {
  const items = raw && typeof raw === "object" && Array.isArray((raw as { questions?: unknown }).questions) ? ((raw as { questions: unknown[] }).questions) : null;
  if (!items) return { questions: [], problems: ["The answer is not a JSON object with a questions array."] };

  const aliases = new Map(ctx.papers.map((paper, index) => [paperAlias(index), paper.id]));
  const titles = new Map(ctx.papers.flatMap((paper, index) => { const label = shortTitle(paper.title); return label ? [[paperAlias(index), label] as const] : []; }));
  const templateKeys = new Set(ctx.templateQuestions.map(fold));
  const previousKeys = new Set((ctx.previousQuestions ?? []).map(fold));
  const seen = new Set<string>();
  const problems: string[] = [];
  const questions: ResearchBriefQuestion[] = [];

  items.forEach((item, index) => {
    const label = `Question ${index + 1}`;
    const candidate = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const question = text(candidate.question, MAX_QUESTION_CHARS);
    if (!question) return void problems.push(`${label}: question is empty or longer than ${MAX_QUESTION_CHARS} characters.`);
    const scope = text(candidate.scope ?? "", MAX_FIELD_CHARS);
    const evidenceToSeek = text(candidate.evidenceToSeek ?? "", MAX_FIELD_CHARS);
    const whyNow = text(candidate.whyNow ?? "", MAX_FIELD_CHARS);
    if (scope === null || evidenceToSeek === null || whyNow === null) return void problems.push(`${label}: scope, whyNow or evidenceToSeek is not a string or is too long.`);
    const kind = candidate.kind;
    if (typeof kind !== "string" || !BRIEF_QUESTION_KINDS.includes(kind as TrendForecastResearchKind) || (ctx.directionKind && kind !== ctx.directionKind)) {
      return void problems.push(`${label}: kind must be ${ctx.directionKind ?? BRIEF_QUESTION_KINDS.join(", ")}.`);
    }
    const requested = Array.isArray(candidate.paperIds) ? candidate.paperIds.map((value) => String(value).trim().toUpperCase()) : [];
    if (requested.some((alias) => !aliases.has(alias))) return void problems.push(`${label}: paperIds may contain only ${[...aliases.keys()].join(", ") || "no ids"}.`);
    const paperIds = [...new Set(requested.map((alias) => aliases.get(alias)!))];
    if (aliases.size > 0 && paperIds.length === 0) return void problems.push(`${label}: cite at least one seed paper alias in paperIds.`);
    const unsupported = findUnsupportedNumbers(withoutAliases(whyNow), ctx.allowedNumbers);
    if (unsupported.length) return void problems.push(`${label}: whyNow cites numbers not in METRICS: ${unsupported.join(", ")}.`);
    if (whyNow && !isHedged(whyNow)) return void problems.push(`${label}: whyNow must be hedged (for example "may" or "có thể").`);
    if ([question, scope, evidenceToSeek, whyNow].some(claimsResearchGap)) return void problems.push(`${label}: do not claim a research gap or that nothing exists; that is checked later.`);
    const key = fold(question);
    if (templateKeys.has(key)) return void problems.push(`${label}: identical to the template question; make it narrower.`);
    if (previousKeys.has(fold(replaceAliasMentions(question, titles)))) return void problems.push(`${label}: repeats an earlier suggestion; propose a different angle.`);
    if (seen.has(key)) return void problems.push(`${label}: duplicate of another question.`);
    seen.add(key);
    const prose = (value: string) => replaceAliasMentions(value, titles);
    questions.push({ question: prose(question), scope: prose(scope), evidenceToSeek: prose(evidenceToSeek), whyNow: prose(whyNow), paperIds, kind: kind as TrendForecastResearchKind, origin: "ai" });
  });

  return { questions: questions.slice(0, MAX_QUESTIONS), problems };
}

/** Throws LlmContentError (so the caller can retry once) unless at least two valid questions come out. */
export function requireBriefQuestions(raw: unknown, ctx: ValidateBriefQuestionsContext): ResearchBriefQuestion[] {
  const { questions, problems } = validateBriefQuestions(raw, ctx);
  if (questions.length < MIN_QUESTIONS) throw new LlmContentError(`Fewer than ${MIN_QUESTIONS} valid questions. ${problems.join(" ")}`.trim());
  return questions;
}

/**
 * Runs `generate`; when its validation rejects the answer (LlmContentError) asks once more, bypassing the cache and
 * listing the problems. A second rejection is thrown for the caller to report; any other error is thrown at once.
 */
export async function generateBriefQuestionsWithRetry<T>(
  generate: (prompt: string, options: { bypassCache?: boolean }) => Promise<T>,
  prompt: string,
  first: { bypassCache?: boolean } = {},
): Promise<T> {
  try {
    return await generate(prompt, first);
  } catch (error) {
    if (!(error instanceof LlmContentError)) throw error;
    return generate(`${prompt}

Your previous answer was rejected: ${error.message}. Fix these problems: keep 2 or 3 questions, cite only the aliases given, use only numbers from METRICS, hedge whyNow, and never claim a gap.`, { bypassCache: true });
  }
}
