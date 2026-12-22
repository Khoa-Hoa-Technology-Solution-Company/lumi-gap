/**
 * Frozen copy of the research brief prompt "research-brief-questions-v3", kept only so brief-questions-eval.ts can
 * compare it with the current one. Do not edit; delete it once v4 has been graded.
 */
import { sanitizeForPrompt, truncate, UNTRUSTED_DATA_PREAMBLE } from "../src/modules/llm/grounding.js";
import { BRIEF_QUESTION_KINDS, buildBriefMetrics, paperAlias, type BriefQuestionsInput } from "../src/modules/research-briefs/research-brief.prompt.js";

const MAX_ABSTRACT_CHARS = 1200;

export const V3_SYSTEM_PROMPT = [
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

export function buildV3Prompt(input: BriefQuestionsInput): string {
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
