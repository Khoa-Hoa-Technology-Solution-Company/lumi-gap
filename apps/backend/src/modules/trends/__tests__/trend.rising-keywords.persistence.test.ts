import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { getPostgresTrendsOverview } from "../trend.postgres.js";

/** Runs on the dev database: the papers carry a topic only this suite uses, and the overview is filtered to it. */
describe.sequential("rising keywords of the local overview", () => {
  const marker = crypto.randomUUID().slice(0, 8);
  const topic = `rising keywords ${marker}`;
  const rising = `rising ${marker}`;
  const paperIds: string[] = [];

  beforeAll(async () => {
    const prisma = getPrisma();
    const addPaper = async (year: number, keywords: string[]) => {
      const title = `Rising keywords ${marker} ${paperIds.length}`;
      const paper = await prisma.paper.create({ data: { title, publicationYear: year, primaryProvider: "user", dataStatus: "active" } });
      paperIds.push(paper.id);
      await prisma.paperTopic.create({ data: { paperId: paper.id, topicName: topic, position: 0 } });
      await prisma.paperKeyword.createMany({ data: keywords.map((keywordName, position) => ({ paperId: paper.id, keywordName, position })) });
    };
    // Ten papers a year in 2018–2021. "rising" goes from 1 paper a year to 8, "falling" the other way round.
    for (const year of [2018, 2019, 2020, 2021]) {
      const late = year >= 2020;
      for (let i = 0; i < 10; i++) {
        await addPaper(year, [
          "steady",
          // Repeated in one paper on purpose: a paper counts once.
          ...(i < (late ? 8 : 1) ? [rising, rising] : []),
          ...(i < (late ? 1 : 8) ? [`falling ${marker}`] : []),
          `only ${marker} ${year} ${i}`,
        ]);
      }
    }
  });

  afterAll(async () => {
    if (paperIds.length > 0) await getPrisma().paper.deleteMany({ where: { id: { in: paperIds } } });
  });

  it("ranks by the two-period test, counts a paper once and fills the yearly breakdown", async () => {
    const overview = await getPostgresTrendsOverview(
      { limit: 6, minPapers: 1, sortBy: "trend", offset: 0, yearFrom: 2018, yearTo: 2021, topics: [topic] },
      { facets: false },
    );
    expect(overview.totalPapersInWindow).toBe(40);
    // 42 of the 43 keywords are single-paper, falling or steady; at most ten are returned.
    expect(overview.risingKeywords).toHaveLength(10);
    const [first] = overview.risingKeywords;
    expect(first).toMatchObject({
      keyword: rising,
      totalPapers: 18,
      yearlyBreakdown: [{ year: 2018, count: 1 }, { year: 2019, count: 1 }, { year: 2020, count: 8 }, { year: 2021, count: 8 }],
      shift: { papersA: 2, papersB: 16, periodA: { yearFrom: 2018, yearTo: 2019 }, periodB: { yearFrom: 2020, yearTo: 2021 } },
    });
    // Benjamini–Hochberg over all 43 keywords, not only the returned ones; "falling" has the same p-value, so rank 2.
    expect(first!.shift!.qValue).toBeCloseTo((43 * first!.shift!.pValue) / 2, 10);
    expect(overview.risingKeywords.map((row) => row.keyword)).not.toContain(`falling ${marker}`);
  });
});
