import { describe, expect, it } from "vitest";
import {
  buildConferenceStats,
  daysUntil,
  deadlineState,
  nextDeadline,
  readinessFor,
  scoreConference,
  shortlistConferences,
  terms,
  type ConferenceFacts,
  type ProjectProfile,
} from "../conference.rules.js";

const now = new Date("2026-11-28T00:00:00.000Z");
const at = (iso: string) => new Date(iso);

function conference(overrides: Partial<ConferenceFacts> & { id: string }): ConferenceFacts {
  return {
    acronym: overrides.id.toUpperCase(),
    name: `Conference ${overrides.id}`,
    researchAreas: [],
    topics: [],
    paperTypes: ["FULL"],
    coreRank: null,
    scopusIndexed: false,
    indexing: [],
    country: null,
    abstractDeadline: null,
    submissionDeadline: at("2027-03-01T00:00:00.000Z"),
    ...overrides,
  };
}

const nlpProject: ProjectProfile = {
  title: "Vietnamese question answering with retrieval-augmented generation",
  description: "Hệ thống hỏi đáp tiếng Việt dùng mô hình ngôn ngữ lớn",
  researchField: "Natural Language Processing",
  researchAreas: ["Natural Language Processing"],
  researchKeywords: ["Large language models", "Question answering", "Low-resource languages"],
  researchStage: "DESIGN",
};

describe("deadlines", () => {
  it("uses the abstract deadline while it is ahead, then the paper deadline", () => {
    const c = conference({ id: "a", abstractDeadline: at("2026-12-05T00:00:00Z"), submissionDeadline: at("2026-12-12T00:00:00Z") });
    expect(nextDeadline(c, now).toISOString()).toBe("2026-12-05T00:00:00.000Z");
    expect(nextDeadline(c, at("2026-12-06T00:00:00Z")).toISOString()).toBe("2026-12-12T00:00:00.000Z");
  });

  it("counts whole days and goes negative once passed", () => {
    expect(daysUntil(at("2026-12-08T00:00:00Z"), now)).toBe(10);
    expect(daysUntil(at("2026-11-28T18:00:00Z"), now)).toBe(0);
    expect(daysUntil(at("2026-11-27T12:00:00Z"), now)).toBe(-1);
  });

  it("classifies open, closing soon and closed", () => {
    expect(deadlineState(conference({ id: "x", submissionDeadline: at("2027-02-01T00:00:00Z") }), now)).toBe("OPEN");
    expect(deadlineState(conference({ id: "y", submissionDeadline: at("2026-12-05T00:00:00Z") }), now)).toBe("CLOSING_SOON");
    expect(deadlineState(conference({ id: "z", submissionDeadline: at("2026-11-01T00:00:00Z") }), now)).toBe("CLOSED");
  });
});

describe("buildConferenceStats", () => {
  it("counts deadline windows, rankings, indexing and months over open conferences", () => {
    const rows = [
      conference({ id: "a", coreRank: "A*", scopusIndexed: true, indexing: ["SCOPUS", "DBLP"], researchAreas: ["AI"], country: "Vietnam", submissionDeadline: at("2026-12-03T00:00:00Z") }),
      conference({ id: "b", coreRank: "B", scopusIndexed: true, indexing: ["SCOPUS"], researchAreas: ["AI", "NLP"], submissionDeadline: at("2027-01-10T00:00:00Z") }),
      conference({ id: "c", researchAreas: ["NLP"], paperTypes: ["FULL", "SHORT"], submissionDeadline: at("2027-06-01T00:00:00Z") }),
      conference({ id: "d", coreRank: "A*", submissionDeadline: at("2026-10-01T00:00:00Z") }),
    ];
    const stats = buildConferenceStats(rows, rows, now);

    expect(stats).toMatchObject({ total: 4, open: 3, closed: 1, closingIn7Days: 1, closingIn30Days: 1, closingIn90Days: 2, scopusIndexed: 2, ranked: 3 });
    expect(stats.byCoreRank).toEqual([{ key: "A*", count: 2 }, { key: "B", count: 1 }, { key: "UNRANKED", count: 1 }]);
    expect(stats.byIndexing[0]).toEqual({ key: "SCOPUS", count: 2 });
    expect(stats.byDeadlineMonth).toEqual([{ key: "2026-12", count: 1 }, { key: "2027-01", count: 1 }, { key: "2027-06", count: 1 }]);
    expect(stats.areas).toEqual(["AI", "NLP"]);
    expect(stats.countries).toEqual(["Vietnam"]);
  });
});

describe("project matching", () => {
  it("folds Vietnamese diacritics and drops stopwords", () => {
    const t = terms("Nghiên cứu Học máy cho tiếng Việt");
    expect(t.has("hoc")).toBe(true);
    expect(t.has("tieng viet")).toBe(true);
    expect(t.has("nghien")).toBe(false);
  });

  it("ranks a topically matching conference above a better-ranked unrelated one", () => {
    const nlp = conference({ id: "acl", coreRank: "B", topics: ["Question answering", "Large language models", "Machine translation"] });
    const vision = conference({ id: "cv", coreRank: "A*", scopusIndexed: true, topics: ["Object detection", "3D vision"] });
    const [first, second] = shortlistConferences(nlpProject, [vision, nlp], now, 5);

    expect(first.conferenceId).toBe("acl");
    expect(first.matchedTopics).toEqual(["Question answering", "Large language models"]);
    expect(second.conferenceId).toBe("cv");
    expect(second.matchedTopics).toEqual([]);
  });

  it("penalises deadlines the project stage cannot make", () => {
    const soon = conference({ id: "soon", topics: ["Question answering"], submissionDeadline: at("2026-12-10T00:00:00Z") });
    const later = conference({ id: "later", topics: ["Question answering"], submissionDeadline: at("2027-03-10T00:00:00Z") });
    expect(scoreConference(nlpProject, later, now).score).toBeGreaterThan(scoreConference(nlpProject, soon, now).score);
  });

  it("maps stage and days left to readiness", () => {
    expect(readinessFor("WRITING", 20)).toBe("ON_TRACK");
    expect(readinessFor("DESIGN", 30)).toBe("TIGHT");
    expect(readinessFor("DISCOVERY", 20)).toBe("AT_RISK");
  });
});
