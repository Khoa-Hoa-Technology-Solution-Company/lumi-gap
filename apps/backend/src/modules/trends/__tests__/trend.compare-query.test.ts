import { joinTopicNames, parseTopicNames } from "@trend/shared-types";
import { describe, expect, it } from "vitest";
import { TrendCompareQuerySchema } from "../dto/trends.schema.js";

const FINTECH = "FinTech, Crowdfunding, Digital Finance";

describe("compared topic names", () => {
  it("keeps a topic whose name contains commas as one topic", () => {
    const names = [FINTECH, "Stock Market Forecasting Methods"];
    expect(TrendCompareQuerySchema.parse({ topics: joinTopicNames(names) }).topics).toEqual(names);
  });

  it("still reads a plain comma-separated list", () => {
    expect(TrendCompareQuerySchema.parse({ topics: "Topic Modeling, Graph Learning" }).topics).toEqual(["Topic Modeling", "Graph Learning"]);
  });

  it("counts topics, not commas", () => {
    expect(TrendCompareQuerySchema.safeParse({ topics: joinTopicNames([FINTECH]) }).success).toBe(false);
    const five = [FINTECH, "A, B", "C, D", "E, F", "G, H"];
    expect(TrendCompareQuerySchema.parse({ topics: joinTopicNames(five) }).topics).toEqual(five);
  });

  it("round-trips names with a percent sign", () => {
    const names = ["100% Renewable, Energy", "literal %2C text"];
    expect(parseTopicNames(joinTopicNames(names))).toEqual(names);
    expect(parseTopicNames(null)).toEqual([]);
  });
});
