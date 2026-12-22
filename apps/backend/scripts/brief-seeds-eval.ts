/**
 * Read-only report to grade the starting papers of research briefs and tune SEED_LENS_TERMS
 * (spec 2026-12-22-brief-seed-papers-from-openalex-design §9). For each topic it prints the papers its three
 * direction briefs would get, each paper once, with a link and two empty columns to grade by hand:
 *   topic ok = the paper is about the topic;  lens ok = the paper really does this kind of study.
 * Nothing is imported or stored. Costs four OpenAlex requests (about 0.0031 USD) per topic.
 *
 * Run: pnpm --filter backend eval:brief-seeds                    # top topic of 10 subfields in the latest forecast
 *      pnpm --filter backend eval:brief-seeds T10028 T14414      # chosen topics
 *      pnpm --filter backend eval:brief-seeds --out report.md
 */
import { writeFileSync } from "node:fs";
import { connectPostgres, disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { disconnectRedis } from "../src/infrastructure/redis.js";
import { fetchOpenAlexPage } from "../src/modules/api-sync/providers/openalex.client.js";
import {
  MAX_SEED_PAPERS,
  rankSeeds,
  SEED_CANDIDATES_PER_QUERY,
  SEED_LENS_KINDS,
  SEED_RULES_VERSION,
  seedLensFilter,
  seedTopicFilter,
  seedWindow,
  toSeedCandidates,
  type RankedSeed,
} from "../src/modules/research-briefs/research-brief-seeds.rules.js";
import { loadEvalTopics, readEvalArgs } from "./brief-eval-topics.js";

const DEFAULT_TOPICS = 10;
/** Topics read at once; each one sends its four requests together, which stays under OpenAlex's ten per second. */
const TOPICS_AT_ONCE = 2;

const cell = (value: string) => value.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

async function main(): Promise<void> {
  const { rest: topicIds, out } = readEvalArgs(process.argv.slice(2));
  await connectPostgres();
  const { run, topics } = await loadEvalTopics(topicIds, DEFAULT_TOPICS);
  const window = seedWindow(run.decisionYear);

  const lines = [`# Starting papers of research briefs (${SEED_RULES_VERSION}, ${window.yearFrom}–${window.yearTo})`, ""];
  let briefs = 0, full = 0, lensPapers = 0, withoutLens = 0;
  for (let start = 0; start < topics.length; start += TOPICS_AT_ONCE) {
    const batch = await Promise.all(topics.slice(start, start + TOPICS_AT_ONCE).map(async (topic) => {
      const search = async (filterExpression: string, sort?: string) => {
        const page = await fetchOpenAlexPage({ filterExpression, sort, cursor: "*", perPage: SEED_CANDIDATES_PER_QUERY });
        return { total: page.total, candidates: toSeedCandidates(page.results) };
      };
      const [representative, ...lenses] = await Promise.all([
        search(seedTopicFilter(topic.topicId, window), "cited_by_count:desc"),
        ...SEED_LENS_KINDS.map((kind) => search(seedLensFilter(topic.topicId, window, kind))),
      ]);
      return { topic, representative: representative!, lenses: lenses.map((lens, index) => ({ kind: SEED_LENS_KINDS[index]!, ...lens })) };
    }));

    for (const { topic, representative, lenses } of batch) {
      lines.push(`## ${topic.topicId} ${topic.topicName} (${topic.subfieldName ?? "?"}), ${representative.total} eligible papers`, "");
      const rows = new Map<string, { seed: RankedSeed; briefs: string[] }>();
      const counts: string[] = [];
      for (const lens of lenses) {
        const seeds = rankSeeds(lens.kind, representative.candidates, [lens]).slice(0, MAX_SEED_PAPERS);
        const fromLens = seeds.filter((seed) => seed.lens).length;
        briefs += 1;
        lensPapers += fromLens;
        if (seeds.length === MAX_SEED_PAPERS) full += 1;
        if (!fromLens) withoutLens += 1;
        counts.push(`${lens.kind}: ${fromLens} used of ${lens.total} matches`);
        for (const seed of seeds) {
          const key = `${seed.lens ?? "topic"}:${seed.openalexId}`;
          const row = rows.get(key) ?? { seed, briefs: [] };
          row.briefs.push(lens.kind);
          rows.set(key, row);
        }
      }
      lines.push(`Lens papers: ${counts.join("; ")}`, "");
      lines.push("| chosen as | in the briefs | year | cited | title | topic ok | lens ok |", "|---|---|---|---|---|---|---|");
      // Lens papers first: they are the ones the lens column is about.
      for (const { seed, briefs: used } of [...rows.values()].sort((x, y) => Number(!x.seed.lens) - Number(!y.seed.lens))) {
        lines.push(`| ${seed.lens ?? "representative"} | ${used.length === SEED_LENS_KINDS.length ? "all" : used.join(", ")} | ${seed.publicationYear} | ${seed.citationCount} | [${cell(seed.title)}](https://openalex.org/${seed.openalexId}) |  | ${seed.lens ? "" : "–"} |`);
      }
      lines.push("");
    }
  }
  lines.push(`Briefs: ${briefs}; with ${MAX_SEED_PAPERS} papers: ${full}; lens papers to grade: ${lensPapers}; briefs without a lens paper: ${withoutLens}`);

  const report = lines.join("\n");
  if (out) {
    writeFileSync(out, `${report}\n`);
    console.log(`Wrote ${out}`);
  } else console.log(report);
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
