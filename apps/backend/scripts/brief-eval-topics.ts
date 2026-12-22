/** Topics of the latest forecast that the research brief evaluations read. */
import { getPrisma } from "../src/infrastructure/database/prisma.js";

export interface EvalTopic { topicId: string; topicName: string; subfieldName: string | null }

/** The asked topics, or the most likely topic of each of the first `count` subfields: what users are most often shown. */
export async function loadEvalTopics(topicIds: string[], count: number) {
  const run = await getPrisma().trendForecastRun.findFirst({ where: { status: "completed" }, orderBy: { createdAt: "desc" } });
  if (!run) throw new Error("No completed trend forecast run; run the trend forecast first");
  const rows = await getPrisma().trendForecastTopic.findMany({
    where: { runId: run.id, flagged: false, ...(topicIds.length ? { topicId: { in: topicIds } } : {}) },
    orderBy: [{ probability: "desc" }, { topicId: "asc" }],
    select: { topicId: true, topicName: true, subfieldName: true, probability: true, outlook: true, signals: true },
  });
  if (topicIds.length) {
    const missing = topicIds.filter((id) => !rows.some((row) => row.topicId === id));
    if (missing.length) throw new Error(`Not in the latest forecast: ${missing.join(", ")}`);
    return { run, topics: rows };
  }
  const bySubfield = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!bySubfield.has(row.subfieldName ?? "")) bySubfield.set(row.subfieldName ?? "", row);
  return { run, topics: [...bySubfield.values()].slice(0, count) };
}

/** Positional arguments and the value of `--out`. */
export function readEvalArgs(argv: string[]): { rest: string[]; out?: string } {
  const outIndex = argv.indexOf("--out");
  const out = outIndex === -1 ? undefined : argv[outIndex + 1];
  if (outIndex !== -1 && !out) throw new Error("--out needs a path");
  return { rest: argv.filter((arg, index) => arg !== "--" && (outIndex === -1 || (index !== outIndex && index !== outIndex + 1))), out };
}
