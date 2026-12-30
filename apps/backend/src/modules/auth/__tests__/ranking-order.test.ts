import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { getMyRanking, listRankings } from "../ranking-order.js";

describe("PostgreSQL rankings", () => {
  it("ranks real activity, shares ties and returns the same place for the current user", async () => {
    const ids = Array.from({ length: 6 }, () => randomUUID());
    const [author, rater, third, seedOnly, admin, frozen] = ids as [string, string, string, string, string, string];
    const rollback = new Error("roll back ranking fixtures");

    await expect(getPrisma().$transaction(async (tx) => {
      await tx.user.createMany({
        data: ids.map((id, position) => ({
          id,
          email: `${id}@rankings-test.invalid`,
          fullName: ["A Author", "B Rater", "C Reader", "Seed Only", "Admin", "Frozen"][position]!,
          points: position === 3 ? 10000 : 0,
          credits: position === 1 ? 800 : 0,
          systemRole: position === 4 ? "ADMIN" : "USER",
          accountStatus: position === 5 ? "SUSPENDED" : "ACTIVE",
        })),
      });
      const [approved, pending, emptyPdf] = [randomUUID(), randomUUID(), randomUUID()];
      await tx.paper.createMany({
        data: [
          { id: approved, paperStatus: "downloaded", pdfPath: "ranking-test.pdf", uploadCreditReward: 5 },
          { id: pending, paperStatus: "pending", pdfPath: "ranking-pending.pdf", uploadCreditReward: 180 },
          { id: emptyPdf, paperStatus: "downloaded", pdfPath: "", uploadCreditReward: 180 },
        ].map((paper) => ({
          ...paper,
          title: "Rankings test",
          publicationYear: 2026,
          primaryProvider: "user",
          uploadedById: author,
        })),
      });
      await tx.user.update({ where: { id: third }, data: { penaltyPoints: 1 } });
      await tx.userRating.createMany({
        data: [rater, third, admin, frozen].map((userId) => ({ userId, paperId: approved, stars: 5 })),
      });

      const result = await listRankings(1, 100, undefined, tx);
      const entries = result.data.filter((entry) => ids.includes(entry.id));
      expect(entries.map(({ id, points }) => ({ id, points }))).toEqual([
        { id: author, points: 5 },
        { id: rater, points: 5 },
        { id: third, points: 4 },
      ]);
      const [first, second, low] = entries;
      expect(first!.rank).toBe(second!.rank);
      expect(low!.rank).toBeGreaterThan(first!.rank + 1);
      expect(await getMyRanking(author, tx)).toMatchObject({
        rank: first!.rank,
        stats: { points: 5, uploadedPdfs: 1, ratingsGiven: 0 },
      });
      expect(await getMyRanking(rater, tx)).toMatchObject({
        rank: second!.rank,
        stats: { points: 5, uploadedPdfs: 0, ratingsGiven: 1 },
      });
      expect(await getMyRanking(seedOnly, tx)).toBeNull();
      expect(await getMyRanking(admin, tx)).toBeNull();
      expect(await getMyRanking(frozen, tx)).toBeNull();
      const last = await listRankings(Number.MAX_SAFE_INTEGER, 1, undefined, tx);
      expect(last.meta.page).toBe(last.meta.totalPages);
      expect(last.data).toHaveLength(1);
      // Real submissions can store a quality tier without an upload reward.
      await tx.paper.update({
        where: { id: approved },
        data: { uploadCreditReward: 0, qualityTier: 2 },
      });
      const approvedByTier = await getMyRanking(author, tx);
      expect(approvedByTier?.stats).toMatchObject({ points: 90, uploadCreditReward: 90 });
      const rankedByTier = await listRankings(1, 100, undefined, tx);
      expect(rankedByTier.data.find((entry) => entry.id === author)).toMatchObject({
        points: 90,
        rank: approvedByTier!.rank,
      });

      // A previously recorded reward, including zero, remains authoritative.
      await tx.paper.update({ where: { id: approved }, data: { uploadRewardedAt: new Date() } });
      expect(await getMyRanking(author, tx)).toBeNull();

      throw rollback;
    })).rejects.toBe(rollback);
  });
});
