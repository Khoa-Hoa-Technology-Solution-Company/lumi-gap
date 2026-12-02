import { describe, expect, it } from "vitest";
import {
  RANKED_USERS_WHERE,
  RANKING_ORDER_BY,
  rankedAheadWhere,
  type RankedUserKey,
} from "../ranking-order.js";

type Row = RankedUserKey & { isActive: boolean; role: string };
type Key = keyof RankedUserKey;

// Pure, in-memory: no database. Strings compare by code unit here; the real
// query compares with the database collation, the same one ORDER BY uses.
function compareByOrder(a: Row, b: Row): number {
  for (const entry of RANKING_ORDER_BY) {
    const [field, direction] = Object.entries(entry)[0] as [Key, "asc" | "desc"];
    const x = a[field];
    const y = b[field];
    if (x === y) continue;
    const asc = x < y ? -1 : 1;
    return direction === "asc" ? asc : -asc;
  }
  return 0;
}

// Evaluates the filter shapes rankedAheadWhere builds: equality, { gt },
// { lt }, { not }, and OR.
function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (field === "OR") {
      return (condition as Record<string, unknown>[]).some((branch) => matches(row, branch));
    }
    const value = row[field as keyof Row];
    if (condition !== null && typeof condition === "object") {
      const c = condition as { gt?: unknown; lt?: unknown; not?: unknown };
      if ("gt" in c) return (value as never) > (c.gt as never);
      if ("lt" in c) return (value as never) < (c.lt as never);
      if ("not" in c) return value !== c.not;
      throw new Error(`unsupported filter on ${field}`);
    }
    return value === condition;
  });
}

const user = (id: string, points: number, credits: number, fullName: string, extra: Partial<Row> = {}): Row => ({
  id,
  points,
  credits,
  fullName,
  isActive: true,
  role: "student",
  ...extra,
});

// Ties at every level: points, then credits, then name, then id.
const rows: Row[] = [
  user("00000000-0000-4000-8000-000000000009", 50, 0, "Zed"),
  user("00000000-0000-4000-8000-000000000003", 10, 9, "Ho Dinh Anh"),
  user("00000000-0000-4000-8000-000000000002", 10, 1, "Ho Dinh Anh"),
  user("00000000-0000-4000-8000-000000000001", 10, 1, "Ho Dinh Anh"),
  user("00000000-0000-4000-8000-000000000004", 10, 1, "An"),
  user("00000000-0000-4000-8000-000000000005", 0, 0, "Binh"),
  user("00000000-0000-4000-8000-000000000006", 0, 0, "Binh"),
  // Not on the leaderboard: must never count as ahead.
  user("00000000-0000-4000-8000-000000000007", 999, 999, "Admin", { role: "admin" }),
  user("00000000-0000-4000-8000-000000000008", 999, 999, "Gone", { isActive: false }),
];

const ranked = rows.filter((r) => matches(r, RANKED_USERS_WHERE)).sort(compareByOrder);

describe("leaderboard order", () => {
  it("ends with the id, so the order is total", () => {
    expect(RANKING_ORDER_BY.map((entry) => Object.keys(entry)[0])).toEqual([
      "points",
      "credits",
      "fullName",
      "id",
    ]);
    for (let i = 1; i < ranked.length; i++) {
      expect(compareByOrder(ranked[i - 1], ranked[i])).toBeLessThan(0);
    }
  });

  it("leaves admins and deactivated users out", () => {
    expect(ranked.map((r) => r.fullName)).not.toContain("Admin");
    expect(ranked.map((r) => r.fullName)).not.toContain("Gone");
    expect(ranked).toHaveLength(7);
  });

  it("gives every user the rank the list shows, ties included", () => {
    ranked.forEach((me, index) => {
      const ahead = rows.filter((r) => matches(r, rankedAheadWhere(me) as Record<string, unknown>));
      expect({ id: me.id, rank: ahead.length + 1 }).toEqual({ id: me.id, rank: index + 1 });
    });
  });

  it("breaks a points tie by credits before the name", () => {
    // "An" sorts before "Ho Dinh Anh" by name, but has fewer credits than
    // the 9-credit Ho Dinh Anh, who must stay ahead.
    const an = ranked.find((r) => r.fullName === "An")!;
    const rich = ranked.find((r) => r.credits === 9)!;
    expect(ranked.indexOf(rich)).toBeLessThan(ranked.indexOf(an));
  });

  it("ranks the first user 1 and the last user last", () => {
    const first = ranked[0];
    const last = ranked[ranked.length - 1];
    expect(rows.filter((r) => matches(r, rankedAheadWhere(first) as Record<string, unknown>))).toHaveLength(0);
    expect(rows.filter((r) => matches(r, rankedAheadWhere(last) as Record<string, unknown>))).toHaveLength(ranked.length - 1);
  });
});
