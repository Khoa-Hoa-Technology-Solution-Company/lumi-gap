/**
 * Topic-specific research questions of a research brief (step 3). The forecast statistics decide the topic and the
 * lens; the model only narrows the rule-based template question using the seed papers:
 *   - paperIds are aliases (P1..P5) of the seed papers, mapped back to public ids here, never raw database ids;
 *   - every cited paper is quoted word for word, and the quote is searched in the text the model was given. That proves
 *     the passage exists, not that the question reads the paper correctly;
 *   - a question that cites a paper picked for its kind of study says how it differs from that one paper. Asking for this
 *     when only unrelated papers of that kind are at hand produced empty comparisons, so then there is none;
 *   - whyNow may state only numbers of the METRICS block and must be hedged;
 *   - no text may claim a research gap: confirming one is the gap analysis (step 4), not this prompt.
 * Same grounding rules as trend-explain.prompt.ts and trend-forecast.prompt.ts.
 */
import type {
  ResearchBriefDifference,
  ResearchBriefQuestion,
  ResearchBriefQuote,
  ResearchBriefSeedRole,
  ResearchBriefSourceSnapshot,
  ResearchBriefStudyAspect,
  TrendForecastLanguage,
  TrendForecastResearchKind,
} from "@trend/shared-types";
import { MIN_QUOTE_CHARS, normalizeForQuote, quoteAppearsIn } from "../gap-closure/closure.rules.js";
import { LlmContentError } from "../llm/gemini.client.js";
import { isLensRole } from "./research-brief.mapping.js";
import { collectAllowedNumbers, findUnsupportedNumbers, sanitizeForPrompt, UNTRUSTED_DATA_PREAMBLE } from "../llm/grounding.js";

export const RESEARCH_BRIEF_QUESTIONS_PROMPT_VERSION = "research-brief-questions-v4";

export const BRIEF_QUESTION_KINDS: readonly TrendForecastResearchKind[] = ["field-validation", "reproducibility", "transfer"];
const MAX_QUESTION_CHARS = 400;
const MAX_FIELD_CHARS = 1000;
const MAX_ABSTRACT_CHARS = 1200;
const MAX_QUOTE_CHARS = 300;
const MAX_DIFFERENCE_CHARS = 400;
const MAX_QUESTIONS = 3;
const MIN_QUESTIONS = 2;
const DIFFERENCE_DIMENSIONS: ReadonlyArray<ResearchBriefDifference["dimension"]> = ["data", "population", "setting", "method", "measure"];
const QUOTE_ASPECTS: readonly ResearchBriefStudyAspect[] = [...DIFFERENCE_DIMENSIONS, "result"];

export const RESEARCH_BRIEF_QUESTIONS_SYSTEM_PROMPT = [
  UNTRUSTED_DATA_PREAMBLE,
  "You help a researcher turn a forecast research direction into 3 concrete, answerable research questions.",
  "Keep the topic and the lens (kind) given. Every question must be narrower than the template question: name a concrete method, dataset or setting taken from the seed papers.",
  "paperIds may contain only the aliases P1..P5 of the SEED PAPERS block, and every question must cite at least one alias.",
  `quotes: for every alias in paperIds, copy at least one passage of ${MIN_QUOTE_CHARS} to ${MAX_QUOTE_CHARS} characters that shows the method, data, population, setting, measure or result the question relies on. Copy it word for word as one unbroken piece of that paper's title or abstract, in the paper's own language: no translation, no "...", no joined fragments. Cite only papers you can quote this way.`,
  "Quote the passage that names the specific thing the question relies on, not general background.",
  "Attribute to a paper only what its text says.",
  "The topic is a broad label given by a classifier, and the seed papers show what it covers. When the label and the papers do not match, ask about what the papers study and do not force the label onto their methods.",
  "A paper marked role: already-studies-<kind> has already done that kind of study. Do not ask again what it reports. When paperIds of a question includes a paper marked with the question's kind, difference is required: comparedTo is the alias of that paper, dimension is what your question changes, and text says in one sentence what that study did and what the question changes, compared with that one paper and not with the literature as a whole. Otherwise difference is null.",
  "searchQuery: 3 to 8 English keywords that would find studies close to the question, without punctuation or operators.",
  "The aliases are internal: never write P1..P5 in question, scope, whyNow, evidenceToSeek or difference.text. Describe the study in words instead (for example \"the controlled experiment on explanation length\").",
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
  /** Why the paper was picked on OpenAlex; null when it was not, and then the prompt states no role. */
  role?: ResearchBriefSeedRole | null;
}

/** The paper's text exactly as the prompt shows it: the only text a quote may come from. */
function promptPaperText(paper: { title?: string | null; abstractText?: string | null }): { title: string; abstract: string } {
  return { title: sanitizeForPrompt(paper.title), abstract: cutAtWord(sanitizeForPrompt(paper.abstractText), MAX_ABSTRACT_CHARS) };
}

/** Shortened between words, so that neither the model nor the reader gets half a word. */
function cutAtWord(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1).replace(/\s+\S*$/, "")} …`;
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
    const { title, abstract } = promptPaperText(paper);
    const role = paper.role ? [`role: ${isLensRole(paper.role) ? `already-studies-${paper.role}` : "representative"}`] : [];
    return [...role, `<<<ABSTRACT_${alias}>>>`, `[${alias}] ${title} (${paper.publicationYear ?? "n.d."})`, abstract || "(no abstract)", `<<<END_ABSTRACT_${alias}>>>`].join("\n");
  });
  const templates = input.templates.map((template) => ({
    kind: template.kind,
    question: sanitizeForPrompt(template.question),
    scope: sanitizeForPrompt(template.scope),
    evidenceToSeek: sanitizeForPrompt(template.evidenceToSeek),
  }));
  return [
    `OUTPUT LANGUAGE: ${lang}. Write question, scope, whyNow, evidenceToSeek and difference.text in that language. Quotes keep the language of the paper; searchQuery is English.`,
    "Write 3 research questions that narrow the template question(s) below, using the seed papers for methods, datasets and settings. The papers are context, not a source of figures.",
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
            quotes: [{ paper: "P1", about: QUOTE_ASPECTS.join(" | "), text: "passage copied word for word from P1" }],
            difference: input.papers.some((paper) => isLensRole(paper.role))
              ? { comparedTo: "P1", dimension: DIFFERENCE_DIMENSIONS.join(" | "), text: "how the question differs from that paper, or null instead of this object when the question cites no paper marked with its kind" }
              : null,
            searchQuery: "three to eight English keywords",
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
  /** Seed papers in alias order: index 0 is P1. Same title, abstract and role as given to the prompt. */
  papers: Array<{ id: string; title?: string | null; abstractText?: string | null; role?: ResearchBriefSeedRole | null }>;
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

const record = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
const alias = (value: unknown) => String(value ?? "").trim().toUpperCase().replace(/^\[|\]$/g, "");

type QuotablePapers = ReadonlyMap<string, { id: string; title: string; abstract: string }>;

/** The checked quotes of the cited papers, or why the question must be dropped. */
function checkQuotes(raw: unknown, cited: readonly string[], papers: QuotablePapers): { quotes: ResearchBriefQuote[] } | { problem: string } {
  const quotes: ResearchBriefQuote[] = [];
  const quoted = new Set<string>();
  for (const item of Array.isArray(raw) ? raw.map(record) : []) {
    const from = alias(item.paper);
    const paper = papers.get(from);
    // A quote of a paper the question does not cite supports nothing.
    if (!paper || !cited.includes(from)) continue;
    const passage = typeof item.text === "string" ? item.text.trim() : "";
    // A passage that is not in the paper is never kept; another one of the same paper can still support the question.
    if (![paper.title, paper.abstract].some((source) => quoteAppearsIn(passage, source))) continue;
    quoted.add(from);
    quotes.push({ paperId: paper.id, about: QUOTE_ASPECTS.find((aspect) => aspect === item.about) ?? null, text: cutAtWord(passage, MAX_QUOTE_CHARS) });
  }
  // A paper known only by a very short title has nothing long enough to quote.
  const missing = cited.filter((from) => !quoted.has(from) && [papers.get(from)!.title, papers.get(from)!.abstract].some((source) => normalizeForQuote(source).length >= MIN_QUOTE_CHARS));
  return missing.length ? { problem: `quotes needs a passage of at least ${MIN_QUOTE_CHARS} characters copied word for word from the title or abstract of ${missing.join(", ")}` } : { quotes };
}

/** The stated difference from a cited paper that already did this kind of study, or why the question must be dropped. */
function checkDifference(raw: unknown, sameKind: ReadonlyMap<string, string>, titles: ReadonlyMap<string, string>): { difference: ResearchBriefDifference | null } | { problem: string } {
  if (!sameKind.size) return { difference: null };
  const item = record(raw);
  const comparedTo = sameKind.get(alias(item.comparedTo));
  if (!comparedTo) return { problem: `difference.comparedTo must be one of ${[...sameKind.keys()].join(", ")}, which already did this kind of study` };
  const dimension = DIFFERENCE_DIMENSIONS.find((value) => value === item.dimension);
  if (!dimension) return { problem: `difference.dimension must be one of ${DIFFERENCE_DIMENSIONS.join(", ")}` };
  const explanation = text(item.text, MAX_DIFFERENCE_CHARS);
  if (!explanation) return { problem: `difference.text is empty or longer than ${MAX_DIFFERENCE_CHARS} characters` };
  if (claimsResearchGap(explanation)) return { problem: "difference.text must compare with that one paper and not claim a research gap" };
  return { difference: { comparedTo, dimension, text: replaceAliasMentions(explanation, titles) } };
}

/** Keywords safe inside an OpenAlex filter, where commas, colons and | are operators; undefined when unusable. Pure. */
export function cleanSearchQuery(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const words = value.normalize("NFKC").replace(/[^\p{L}\p{N}\s-]+/gu, " ").split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  return words.length >= 3 && words.length <= 8 ? words.join(" ") : undefined;
}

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
  const quotable = new Map(ctx.papers.map((paper, index) => [paperAlias(index), { id: paper.id, ...promptPaperText(paper) }]));
  const templateKeys = new Set(ctx.templateQuestions.map(fold));
  const previousKeys = new Set((ctx.previousQuestions ?? []).map(fold));
  const seen = new Set<string>();
  const problems: string[] = [];
  const questions: ResearchBriefQuestion[] = [];

  items.forEach((item, index) => {
    const label = `Question ${index + 1}`;
    const candidate = record(item);
    const question = text(candidate.question, MAX_QUESTION_CHARS);
    if (!question) return void problems.push(`${label}: question is empty or longer than ${MAX_QUESTION_CHARS} characters.`);
    const scope = text(candidate.scope ?? "", MAX_FIELD_CHARS);
    const evidenceToSeek = text(candidate.evidenceToSeek ?? "", MAX_FIELD_CHARS);
    const claimedWhyNow = text(candidate.whyNow ?? "", MAX_FIELD_CHARS);
    if (scope === null || evidenceToSeek === null || claimedWhyNow === null) return void problems.push(`${label}: scope, whyNow or evidenceToSeek is not a string or is too long.`);
    const kind = candidate.kind;
    if (typeof kind !== "string" || !BRIEF_QUESTION_KINDS.includes(kind as TrendForecastResearchKind) || (ctx.directionKind && kind !== ctx.directionKind)) {
      return void problems.push(`${label}: kind must be ${ctx.directionKind ?? BRIEF_QUESTION_KINDS.join(", ")}.`);
    }
    const requested = Array.isArray(candidate.paperIds) ? [...new Set(candidate.paperIds.map(alias))] : [];
    if (requested.some((from) => !aliases.has(from))) return void problems.push(`${label}: paperIds may contain only ${[...aliases.keys()].join(", ") || "no ids"}.`);
    const paperIds = requested.map((from) => aliases.get(from)!);
    if (aliases.size > 0 && paperIds.length === 0) return void problems.push(`${label}: cite at least one seed paper alias in paperIds.`);
    // whyNow is optional: one that overstates the forecast is left out, and the question stands without it.
    const whyNow = isHedged(claimedWhyNow) && !findUnsupportedNumbers(withoutAliases(claimedWhyNow), ctx.allowedNumbers).length ? claimedWhyNow : "";
    if ([question, scope, evidenceToSeek, claimedWhyNow].some(claimsResearchGap)) return void problems.push(`${label}: do not claim a research gap or that nothing exists; that is checked later.`);
    const key = fold(question);
    if (templateKeys.has(key)) return void problems.push(`${label}: identical to the template question; make it narrower.`);
    if (previousKeys.has(fold(replaceAliasMentions(question, titles)))) return void problems.push(`${label}: repeats an earlier suggestion; propose a different angle.`);
    if (seen.has(key)) return void problems.push(`${label}: duplicate of another question.`);
    const quoteCheck = checkQuotes(candidate.quotes, requested, quotable);
    if ("problem" in quoteCheck) return void problems.push(`${label}: ${quoteCheck.problem}.`);
    const sameKind = new Map(ctx.papers.flatMap((paper, position) => (paper.role === kind && paperIds.includes(paper.id) ? [[paperAlias(position), paper.id] as const] : [])));
    const differenceCheck = checkDifference(candidate.difference, sameKind, titles);
    if ("problem" in differenceCheck) return void problems.push(`${label}: ${differenceCheck.problem}.`);
    const searchQuery = cleanSearchQuery(candidate.searchQuery);
    seen.add(key);
    const prose = (value: string) => replaceAliasMentions(value, titles);
    questions.push({ question: prose(question), scope: prose(scope), evidenceToSeek: prose(evidenceToSeek), whyNow: prose(whyNow), paperIds, kind: kind as TrendForecastResearchKind, origin: "ai", quotes: quoteCheck.quotes, difference: differenceCheck.difference, ...(searchQuery ? { searchQuery } : {}) });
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

Your previous answer was rejected: ${error.message}. Fix these problems: keep 2 or 3 questions, cite only the aliases given, use only numbers from METRICS, hedge whyNow, copy every quote word for word from the paper's title or abstract, and never claim a gap.`, { bypassCache: true });
  }
}
