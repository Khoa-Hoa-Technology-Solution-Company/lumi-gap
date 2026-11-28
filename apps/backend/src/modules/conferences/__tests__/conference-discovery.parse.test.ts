import { describe, expect, it } from "vitest";
import {
  parseCcfddl,
  parseDeadline,
  parseEventDates,
  parsePlace,
  slugify,
  timezoneOffsetHours,
  type CcfddlSeries,
} from "../conference-discovery.parse.js";

const now = new Date("2026-11-28T00:00:00.000Z");

describe("ccf-deadlines field parsing", () => {
  it("reads the dataset's time zones, defaulting to Anywhere on Earth", () => {
    expect(timezoneOffsetHours("UTC-12")).toBe(-12);
    expect(timezoneOffsetHours("AoE")).toBe(-12);
    expect(timezoneOffsetHours("UTC+8")).toBe(8);
    expect(timezoneOffsetHours("UTC")).toBe(0);
    expect(timezoneOffsetHours("PT")).toBe(-8);
    expect(timezoneOffsetHours("somewhere")).toBe(-12);
  });

  it("parses deadlines in their zone and rejects TBD", () => {
    expect(parseDeadline("2026-12-11 23:59:59", -12)?.toISOString()).toBe("2026-12-12T11:59:59.000Z");
    expect(parseDeadline("2027-01-04 23:59:59", 8)?.toISOString()).toBe("2027-01-04T15:59:59.000Z");
    expect(parseDeadline("2027-01-04", 0)?.toISOString()).toBe("2027-01-04T23:59:59.000Z");
    expect(parseDeadline("TBD", -12)).toBeNull();
  });

  it("splits places into city and normalized country", () => {
    expect(parsePlace("Washington, DC, USA")).toEqual({ city: "Washington", country: "USA", format: "IN_PERSON" });
    expect(parsePlace("PHILADELPHIA, PENNSYLVANIA, USA")).toEqual({ city: "Philadelphia", country: "USA", format: "IN_PERSON" });
    expect(parsePlace("Seoul, Republic of Korea")).toEqual({ city: "Seoul", country: "South Korea", format: "IN_PERSON" });
    expect(parsePlace("Hanoi, Viet Nam")).toEqual({ city: "Hanoi", country: "Vietnam", format: "IN_PERSON" });
    expect(parsePlace("San Diego, CA")).toEqual({ city: "San Diego", country: "USA", format: "IN_PERSON" });
    expect(parsePlace("Boulder, Colorado")).toEqual({ city: "Boulder", country: "USA", format: "IN_PERSON" });
    expect(parsePlace("Toronto, ON")).toEqual({ city: "Toronto", country: "Canada", format: "IN_PERSON" });
    expect(parsePlace("Leuven, Belgium and Online")).toEqual({ city: "Leuven", country: "Belgium", format: "HYBRID" });
    expect(parsePlace("Beijing, China / Online")).toEqual({ city: "Beijing", country: "China", format: "HYBRID" });
    expect(parsePlace("Virtual")).toEqual({ city: null, country: null, format: "VIRTUAL" });
    expect(parsePlace(undefined)).toEqual({ city: null, country: null, format: "IN_PERSON" });
  });

  it("parses event date ranges, including ones that cross a month or a year", () => {
    expect(parseEventDates("February 22-25, 2024")).toEqual({ start: new Date("2024-02-22T00:00:00Z"), end: new Date("2024-02-25T00:00:00Z") });
    expect(parseEventDates("February 27-March 2, 2025")).toEqual({ start: new Date("2025-02-27T00:00:00Z"), end: new Date("2025-03-02T00:00:00Z") });
    expect(parseEventDates("December 30-January 2, 2026").end?.toISOString()).toBe("2027-01-02T00:00:00.000Z");
    expect(parseEventDates("TBA")).toEqual({ start: null, end: null });
  });

  it("builds URL-safe slugs", () => {
    expect(slugify("IEEE S&P-2027")).toBe("ieee-sandp-2027");
    expect(slugify("USENIX Security 2027")).toBe("usenix-security-2027");
  });
});

describe("parseCcfddl", () => {
  const series: CcfddlSeries[] = [
    {
      title: "AAAI",
      description: "AAAI Conference on Artificial Intelligence",
      sub: "AI",
      rank: { ccf: "A", core: "A*" },
      dblp: "aaai",
      confs: [
        { year: 2026, id: "aaai26", timeline: [{ deadline: "2025-08-01 23:59:59" }], timezone: "UTC-12" },
        {
          year: 2027,
          id: "aaai27",
          link: "https://aaai.org/conference/aaai/aaai-27/",
          timeline: [
            { abstract_deadline: "2026-07-25 23:59:59", deadline: "2026-08-01 23:59:59", comment: "Main round" },
            { deadline: "2026-12-20 23:59:59", comment: "Late round" },
            { deadline: "2027-01-30 23:59:59", comment: "Final round" },
          ],
          timezone: "UTC-12",
          date: "February 23-March 2, 2027",
          place: "Singapore",
        },
      ],
    },
    { title: "XYZ", sub: "NW", rank: { ccf: "N", core: "None" }, confs: [{ year: 2027, id: "xyz27", timeline: [{ deadline: "TBD" }] }] },
  ];

  it("keeps the next open round, drops long-closed and TBD editions", () => {
    const { editions, skippedNoDeadline, seriesRead } = parseCcfddl(series, now, 60);
    expect(seriesRead).toBe(2);
    expect(skippedNoDeadline).toBe(1);
    expect(editions).toHaveLength(1);
    const [aaai] = editions;
    expect(aaai).toMatchObject({
      externalId: "aaai27",
      slug: "aaai-2027",
      acronym: "AAAI",
      name: "AAAI Conference on Artificial Intelligence",
      edition: 2027,
      country: "Singapore",
      coreRank: "A*",
      ccfRank: "A",
      indexing: ["DBLP"],
      researchAreas: ["Artificial Intelligence", "Machine Learning"],
    });
    expect(aaai!.submissionDeadline.toISOString()).toBe("2026-12-21T11:59:59.000Z");
    expect(aaai!.abstractDeadline).toBeNull();
    expect(aaai!.roundNote).toBe("Round: Late round. Other rounds: Final round (2027-01-31)");
    expect(aaai!.eventEndDate?.toISOString()).toBe("2027-03-02T00:00:00.000Z");
  });

  it("ignores ranks outside the known scales", () => {
    const withTimeline: CcfddlSeries[] = [{ ...series[1]!, confs: [{ year: 2027, id: "xyz27", timeline: [{ deadline: "2027-03-01 23:59:59" }] }] }];
    const [xyz] = parseCcfddl(withTimeline, now).editions;
    expect(xyz).toMatchObject({ coreRank: null, ccfRank: null, indexing: [], country: null });
  });
});
