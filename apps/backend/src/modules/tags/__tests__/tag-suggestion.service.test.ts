import { describe, expect, it, vi } from "vitest";

vi.mock("../../../config/env.js", () => ({ env: { TAG_SUGGEST_FIELD_IDS: ["17"], TAG_SUGGEST_MIN_PAPERS: 30, TAG_SUGGEST_MAX: 20 } }));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: vi.fn() }));
vi.mock("../../../infrastructure/queue.js", () => ({ taggingQueue: { add: vi.fn() } }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("../../../infrastructure/cache.js", () => ({ cache: { get: vi.fn(), set: vi.fn() } }));
vi.mock("../tag.service.js", () => ({ tagService: {} }));

import { growthRate, rankCandidates, scoreCandidate, type CandidateStats, type SuggestOptions } from "../tag-suggestion.service.js";

const options = (over: Partial<SuggestOptions> = {}): SuggestOptions => ({
  minPapers: 30, max: 20, scopeTotal: 1000,
  ruledTargets: new Set(), decidedKeys: new Set(), takenSlugs: new Set(), ...over,
});
const stat = (over: Partial<CandidateStats>): CandidateStats => ({
  kind: "topic", targetId: "t", name: "Name", paperCount: 100, uncoveredCount: 100, recentCount: 50, priorCount: 50, ...over,
});

describe("growth and score", () => {
  it("measures growth against the prior window and clamps it in the score", () => {
    expect(growthRate(280, 100)).toBeCloseTo(1.8);
    expect(growthRate(5, 0)).toBe(5);
    expect(scoreCandidate(100, 0)).toBe(100);
    expect(scoreCandidate(100, 10)).toBe(300);
    expect(scoreCandidate(100, -0.9)).toBe(50);
  });
});

describe("rankCandidates", () => {
  it("drops small, too broad, ruled, decided, mostly tagged and name-clashing candidates", () => {
    const picked = rankCandidates([
      stat({ targetId: "ok", name: "Federated Learning" }),
      stat({ targetId: "small", name: "Small", paperCount: 29, uncoveredCount: 29 }),
      stat({ targetId: "broad", name: "Broad", paperCount: 501, uncoveredCount: 501 }),
      stat({ targetId: "ruled", name: "Ruled" }),
      stat({ kind: "subfield", targetId: "ruled-sub", name: "Ruled subfield" }),
      stat({ kind: "keyword", targetId: "dismissed", name: "Dismissed" }),
      stat({ targetId: "tagged", name: "Tagged", uncoveredCount: 19 }),
      stat({ targetId: "clash", name: "LLM in Education" }),
    ], options({
      ruledTargets: new Set(["topic:ruled", "topic:ruled-sub"]),
      decidedKeys: new Set(["keyword:dismissed"]),
      takenSlugs: new Set(["llm-in-education"]),
    }));
    expect(picked.map((c) => c.targetKey)).toEqual(["topic:ok"]);
  });

  it("ranks by growth-weighted uncovered papers, keeps one candidate per name and stops at max", () => {
    const picked = rankCandidates([
      stat({ targetId: "flat", name: "Flat", uncoveredCount: 120, recentCount: 60, priorCount: 60 }),
      stat({ kind: "keyword", targetId: "rising", name: "Retrieval-augmented generation", uncoveredCount: 60, recentCount: 50, priorCount: 10 }),
      stat({ targetId: "rising-topic", name: "Retrieval augmented generation", uncoveredCount: 40, recentCount: 30, priorCount: 10 }),
      stat({ targetId: "third", name: "Third", uncoveredCount: 35 }),
    ], options({ max: 2 }));
    expect(picked.map((c) => [c.targetKey, c.score])).toEqual([["keyword:rising", 180], ["topic:flat", 120]]);
  });
});
