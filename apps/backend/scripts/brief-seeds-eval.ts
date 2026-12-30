/**
 * Read-only report to grade the starting papers of research briefs and tune LENS_STUDY_TERMS
 * (spec 2026-12-22-brief-seed-papers-from-openalex-design §9). For each topic it prints the papers its three
 * direction briefs and its topic brief would get, each paper once, with a link and two empty columns to grade by hand:
 *   topic ok = the paper is about the topic;  lens ok = the paper really does this kind of study.
 * Nothing is imported or stored. Costs six OpenAlex requests (about 0.0042 USD) per topic.
 *
 * Run: pnpm --filter backend eval:brief-seeds                    # top topic of 10 subfields in the latest forecast
 *      pnpm --filter backend eval:brief-seeds T10028 T14414      # chosen topics
 *      pnpm --filter backend eval:brief-seeds --out report.md
 */
import { writeFileSync } from "node:fs";
import { connectPostgres, disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { disconnectRedis } from "../src/infrastructure/redis.js";
import {
  MAX_SEED_PAPERS,
  rankSeeds,
  SEED_LENS_KINDS,
  SEED_RULES_VERSION,
  seedWindow,
  type RankedSeed,
} from "../src/modules/research-briefs/research-brief-seeds.rules.js";
import { isLensRole } from "../src/modules/research-briefs/research-brief.mapping.js";
import { searchSeedPools } from "../src/modules/research-briefs/research-brief-seeds.search.js";
import { loadEvalTopics, readEvalArgs } from "./brief-eval-topics.js";

const DEFAULT_TOPICS = 10;
/** Topics read at once; each one sends its six requests together, which stays under OpenAlex's ten per second. */
const TOPICS_AT_ONCE = 1;

const cell = (value: string) => value.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

async function main(): Promise<void> {
  const { rest: topicIds, out } = readEvalArgs(process.argv.slice(2));
  await connectPostgres();
  const { run, topics } = await loadEvalTopics(topicIds, DEFAULT_TOPICS);
  const window = seedWindow(run.decisionYear);

  const lines = [`# Starting papers of research briefs (${SEED_RULES_VERSION}, ${window.yearFrom}–${window.yearTo})`, ""];
  let briefs = 0, full = 0, lensPapers = 0, withoutLens = 0, withOverview = 0, withRecent = 0;
  for (let start = 0; start < topics.length; start += TOPICS_AT_ONCE) {
    const batch = await Promise.all(topics.slice(start, start + TOPICS_AT_ONCE).map(async (topic) => ({ topic, found: await searchSeedPools(topic.topicId, SEED_LENS_KINDS, run.decisionYear) })));

    for (const { topic, found } of batch) {
      lines.push(`## ${topic.topicId} ${topic.topicName} (${topic.subfieldName ?? "?"}), ${found.eligiblePapers} eligible papers`, "");
      const rows = new Map<string, { seed: RankedSeed; briefs: string[] }>();
      const counts: string[] = [];
      for (const kind of [...SEED_LENS_KINDS, null]) {
        const ranked = rankSeeds(kind, found.pools);
        const overviews = ranked.filter((seed) => seed.role === "overview");
        const studies = ranked.filter((seed) => seed.role !== "overview").slice(0, MAX_SEED_PAPERS);
        const seeds = [...overviews, ...studies];
        const fromLens = studies.filter((seed) => isLensRole(seed.role)).length;
        if (overviews.length) withOverview += 1;
        if (studies.some((seed) => seed.role === "recent")) withRecent += 1;
        briefs += 1;
        lensPapers += fromLens;
        if (studies.length === MAX_SEED_PAPERS) full += 1;
        if (!fromLens) withoutLens += 1;
        if (kind) counts.push(`${kind}: ${fromLens} used of ${found.lensTotals[SEED_LENS_KINDS.indexOf(kind)]} matches`);
        for (const seed of seeds) {
          const key = `${seed.role}:${seed.openalexId}`;
          const row = rows.get(key) ?? { seed, briefs: [] };
          row.briefs.push(kind ?? "topic brief");
          rows.set(key, row);
        }
      }
      lines.push(`Lens papers: ${counts.join("; ")}`, "");
      lines.push("| chosen as | in the briefs | year | cited | title | topic ok | lens ok |", "|---|---|---|---|---|---|---|");
      // Lens papers first: they are the ones the lens column is about.
      for (const { seed, briefs: used } of [...rows.values()].sort((x, y) => Number(!isLensRole(x.seed.role)) - Number(!isLensRole(y.seed.role)))) {
        lines.push(`| ${seed.role === "topic" ? "representative" : seed.role} | ${used.length === SEED_LENS_KINDS.length + 1 ? "all" : used.join(", ")} | ${seed.publicationYear} | ${seed.citationCount} | [${cell(seed.title)}](https://openalex.org/${seed.openalexId}) |  | ${isLensRole(seed.role) ? "" : "–"} |`);
      }
      lines.push("");
    }
  }
  lines.push(`Briefs: ${briefs}; with ${MAX_SEED_PAPERS} studies: ${full}; with an overview: ${withOverview}; with a recent paper: ${withRecent}; lens papers to grade: ${lensPapers}; briefs without a lens paper: ${withoutLens}`);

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
