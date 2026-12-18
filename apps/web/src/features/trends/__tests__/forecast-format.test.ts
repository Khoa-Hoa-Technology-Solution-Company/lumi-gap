import { describe, expect, it } from "vitest";
import { probabilityTies, tiedWithOthers } from "../forecast-format";

const format = (p: number) => `${Math.round(p * 100)}%`;

describe("probabilityTies", () => {
  it("counts topics per displayed probability and finds the largest group", () => {
    const topics = [0.75, 0.751, 0.749, 0.5, 0.2].map((probability) => ({ probability }));
    const ties = probabilityTies(topics, format);
    expect(ties.counts.get("75%")).toBe(3);
    expect(ties.largest).toEqual({ label: "75%", count: 3 });
    expect(tiedWithOthers(ties, "75%")).toBe(2);
    expect(tiedWithOthers(ties, "50%")).toBe(0);
  });

  it("returns no largest group for an empty list", () => {
    expect(probabilityTies([], format).largest).toBeNull();
  });
});
