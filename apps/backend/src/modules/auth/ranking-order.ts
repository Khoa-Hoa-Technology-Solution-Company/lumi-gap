import type { Prisma } from "../../generated/prisma/client.js";

/** Who appears on the leaderboard: active, non-admin users. */
export const RANKED_USERS_WHERE = {
  isActive: true,
  role: { not: "admin" },
} satisfies Prisma.UserWhereInput;

/**
 * The one leaderboard order, shared by `/rankings/top` and `/rankings/me`.
 * Points first, then credits, then name; the id makes the order total, so
 * two users with the same points, credits and name never swap places
 * between pages or between the list and the user's own rank.
 */
export const RANKING_ORDER_BY = [
  { points: "desc" },
  { credits: "desc" },
  { fullName: "asc" },
  { id: "asc" },
] satisfies Prisma.UserOrderByWithRelationInput[];

export type RankedUserKey = {
  id: string;
  points: number;
  credits: number;
  fullName: string;
};

/**
 * Ranked users placed before [user] in [RANKING_ORDER_BY], one OR branch
 * per tie-break level. Counting them gives the user's rank minus one, the
 * same place the paginated list shows. Keep it in step with the order.
 */
export function rankedAheadWhere(user: RankedUserKey): Prisma.UserWhereInput {
  const { id, points, credits, fullName } = user;
  return {
    ...RANKED_USERS_WHERE,
    OR: [
      { points: { gt: points } },
      { points, credits: { gt: credits } },
      { points, credits, fullName: { lt: fullName } },
      { points, credits, fullName, id: { lt: id } },
    ],
  };
}
