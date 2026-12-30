/**
 * Compares the current research brief prompt with the previous one (v3) on the same starting papers
 * (spec 2026-12-22-brief-seed-papers-from-openalex-design §9). Writes a sheet to grade by hand in which the questions
 * of both prompts are mixed, and a separate key that says which prompt wrote which question. Prints how often each
 * prompt's answer passed the checks.
 * Nothing is imported or stored. Per brief: up to about 30 OpenAlex requests and two to four LLM calls on the platform key.
 *
 * Run: pnpm --filter backend eval:brief-questions --out questions.md              # 10 briefs, lenses in turn
 *      pnpm --filter backend eval:brief-questions T14414 T10028 --out questions.md
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import type { ResearchBriefQuestion, TrendForecastLanguage, TrendForecastSignals } from "@trend/shared-types";
import { connectPostgres, disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { disconnectRedis } from "../src/infrastructure/redis.js";
import { fetchOpenAlexPage } from "../src/modules/api-sync/providers/openalex.client.js";
import { normalizeOpenAlexWork } from "../src/modules/api-sync/providers/openalex.normalizer.js";
import { generateJSON, LlmContentError } from "../src/modules/llm/gemini.client.js";
import {
  buildAllowedBriefNumbers,
  buildBriefQuestionsPrompt,
  generateBriefQuestionsWithRetry,
  RESEARCH_BRIEF_QUESTIONS_PROMPT_VERSION,
  RESEARCH_BRIEF_QUESTIONS_SYSTEM_PROMPT,
  requireBriefQuestions,
  type BriefQuestionSeedPaper,
  type BriefQuestionsInput,
} from "../src/modules/research-briefs/research-brief.prompt.js";
import { nearestForQuestions } from "../src/modules/research-briefs/research-brief-nearest.service.js";
import { MAX_SEED_PAPERS, rankSeeds, SEED_CANDIDATES_PER_QUERY, SEED_LENS_KINDS, seedLensFilter, seedTopicFilter, seedWindow, toSeedCandidates } from "../src/modules/research-briefs/research-brief-seeds.rules.js";
import { forecastResearchTemplates } from "../src/modules/trends/trend-forecast-research.js";
import { aiModel } from "../src/modules/user-ai/user-ai.runtime.js";
import { loadEvalTopics, readEvalArgs } from "./brief-eval-topics.js";
import { buildV3Prompt, V3_SYSTEM_PROMPT } from "./brief-questions-v3.prompt.js";

const DEFAULT_BRIEFS = 10;
const BRIEFS_AT_ONCE = 3;
const LANGUAGE: TrendForecastLanguage = "vi";

interface Outcome { questions: ResearchBriefQuestion[]; calls: number; problems: string[]; unavailable?: boolean }

/** One generation the way the worker does it: checked, and asked once more when the checks reject it. */
async function generate(system: string, prompt: string, ctx: Parameters<typeof requireBriefQuestions>[1]): Promise<Outcome> {
  let calls = 0;
  const problems: string[] = [];
  try {
    const questions = await generateBriefQuestionsWithRetry(async (text) => {
      calls += 1;
      try {
        return requireBriefQuestions(await generateJSON(text, { system, model: aiModel(), temperature: 0.4, maxOutputTokens: 4096 }), ctx);
      } catch (error) {
        if (error instanceof LlmContentError) problems.push(error.message);
        throw error;
      }
    }, prompt);
    return { questions, calls, problems };
  } catch (error) {
    // An overloaded or unreachable model says nothing about the prompt, so it is counted apart.
    return { questions: [], calls, problems, unavailable: !(error instanceof LlmContentError) };
  }
}

const cell = (value: string) => value.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
const shuffleKey = (value: string) => createHash("sha256").update(value).digest("hex");

async function main(): Promise<void> {
  const { rest: topicIds, out } = readEvalArgs(process.argv.slice(2));
  await connectPostgres();
  const { run, topics } = await loadEvalTopics(topicIds, DEFAULT_BRIEFS);
  const window = seedWindow(run.decisionYear);
  const sheet = ["# Research brief questions to grade", "", "faithful = the method, data and setting in the question match the cited papers; not answered = the cited papers do not already answer it.", ""];
  const key: Record<string, string> = {};
  const stats = { v3: [] as Outcome[], v4: [] as Outcome[] };

  for (let start = 0; start < topics.length; start += BRIEFS_AT_ONCE) {
    const batch = await Promise.all(topics.slice(start, start + BRIEFS_AT_ONCE).map(async (topic, offset) => {
      const kind = SEED_LENS_KINDS[(start + offset) % SEED_LENS_KINDS.length]!;
      const [representative, lens] = await Promise.all([
        fetchOpenAlexPage({ filterExpression: seedTopicFilter(topic.topicId, window), sort: "cited_by_count:desc", cursor: "*", perPage: SEED_CANDIDATES_PER_QUERY }),
        fetchOpenAlexPage({ filterExpression: seedLensFilter(topic.topicId, window, kind), cursor: "*", perPage: SEED_CANDIDATES_PER_QUERY }),
      ]);
      const abstracts = new Map([...representative.results, ...lens.results].map((work) => { const paper = normalizeOpenAlexWork(work); return [paper.externalIds.openalexId, paper.abstractText]; }));
      const papers: BriefQuestionSeedPaper[] = rankSeeds(kind, toSeedCandidates(representative.results), [{ kind, candidates: toSeedCandidates(lens.results) }])
        .slice(0, MAX_SEED_PAPERS)
        .map((seed) => ({ id: seed.openalexId, title: seed.title, publicationYear: seed.publicationYear, abstractText: abstracts.get(seed.openalexId), role: seed.lens ?? "topic" }));
      const templates = forecastResearchTemplates(topic.topicName, LANGUAGE).filter((item) => item.kind === kind).map((item) => ({ kind: item.kind, question: item.researchQuestion, scope: item.scope, evidenceToSeek: item.evidenceToSeek }));
      const snapshot = { decisionYear: run.decisionYear, horizon: run.horizon, probability: topic.probability, outlook: topic.outlook, signals: topic.signals as unknown as TrendForecastSignals } as BriefQuestionsInput["snapshot"];
      const input: BriefQuestionsInput = { topicName: topic.topicName, subfieldName: topic.subfieldName, directionKind: kind, templates, snapshot, language: LANGUAGE, papers };
      const ctx = { papers, allowedNumbers: buildAllowedBriefNumbers(snapshot), templateQuestions: templates.map((item) => item.question), directionKind: kind };
      const [v3, v4] = await Promise.all([
        // Papers without text and role: v3 was never asked for quotes or a difference.
        generate(V3_SYSTEM_PROMPT, buildV3Prompt(input), { ...ctx, papers: papers.map(({ id }) => ({ id })) }),
        generate(RESEARCH_BRIEF_QUESTIONS_SYSTEM_PROMPT, buildBriefQuestionsPrompt(input), ctx),
      ]);
      // Closest papers would give v4 away too; they are graded from the key (at least one of three on the same problem).
      const nearest = new Map((await nearestForQuestions(v4.questions, papers.map((paper) => ({ openalexId: paper.id, title: paper.title, doi: null })), run.decisionYear)).map((question) => [question.question, question.nearestPapers]));
      return { topic, kind, papers, v3, v4, nearest };
    }));

    for (const { topic, kind, papers, v3, v4, nearest } of batch) {
      stats.v3.push(v3);
      stats.v4.push(v4);
      sheet.push(`## ${topic.topicId} ${topic.topicName} (${kind})`, "");
      papers.forEach((paper, index) => sheet.push(`- P${index + 1}${paper.role === kind ? ` (${kind})` : ""}: [${cell(paper.title)}](https://openalex.org/${paper.id}), ${paper.publicationYear}`));
      sheet.push("", "| id | question | cites | faithful | not answered |", "|---|---|---|---|---|");
      const mixed = [...v3.questions.map((question) => ({ version: "v3", question })), ...v4.questions.map((question) => ({ version: "v4", question }))]
        .sort((x, y) => shuffleKey(x.question.question).localeCompare(shuffleKey(y.question.question)));
      mixed.forEach(({ version, question }, index) => {
        const id = `${topic.topicId}-${index + 1}`;
        key[id] = version;
        const cites = question.paperIds.map((paperId) => `P${papers.findIndex((paper) => paper.id === paperId) + 1}`).join(", ");
        // Quotes and the stated difference would give v4 away, so they go to the key.
        sheet.push(`| ${id} | ${cell(question.question)} | ${cites} |  |  |`);
        if (version === "v4") key[`${id} basis`] = JSON.stringify({ quotes: question.quotes, difference: question.difference, searchQuery: question.searchQuery, nearestPapers: nearest.get(question.question) });
      });
      sheet.push("");
    }
  }

  const report = Object.entries(stats).map(([version, all]) => {
    const outcomes = all.filter((item) => !item.unavailable);
    const failed = outcomes.filter((item) => !item.questions.length).length;
    const retried = outcomes.filter((item) => item.calls > 1).length;
    return `${version}: ${outcomes.length} briefs, ${outcomes.reduce((sum, item) => sum + item.questions.length, 0)} questions, ${retried} asked again, ${failed} failed${all.length > outcomes.length ? `; ${all.length - outcomes.length} more briefs got no answer from the model` : ""}`;
  });
  console.log([`${RESEARCH_BRIEF_QUESTIONS_PROMPT_VERSION} against v3, model ${aiModel()}`, ...report].join("\n"));
  for (const [version, outcomes] of Object.entries(stats)) for (const problem of outcomes.flatMap((item) => item.problems)) console.log(`${version} rejected: ${problem}`);
  if (out) {
    writeFileSync(out, `${sheet.join("\n")}\n`);
    writeFileSync(`${out}.key.json`, `${JSON.stringify(key, null, 2)}\n`);
    console.log(`Wrote ${out} and ${out}.key.json`);
  } else console.log(sheet.join("\n"));
  await closeConnections();
  process.exit(0);
}

async function closeConnections(): Promise<void> {
  await disconnectPostgres().catch(() => undefined);
  await disconnectRedis().catch(() => undefined);
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await closeConnections();
  process.exit(1);
});
