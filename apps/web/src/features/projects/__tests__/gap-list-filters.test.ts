import { expect, it } from "vitest";
import { gapSourceQuery } from "../components/gap-list-filters";

it("maps each source filter of the unified gap list to list-query parameters", () => {
  expect(gapSourceQuery("all")).toEqual({});
  expect(gapSourceQuery("ai")).toEqual({ origin: "AI_ASSISTED", imported: false });
  expect(gapSourceQuery("team")).toEqual({ origin: "HUMAN", imported: false });
  expect(gapSourceQuery("imported")).toEqual({ imported: true });
});
