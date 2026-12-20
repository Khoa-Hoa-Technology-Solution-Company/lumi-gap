/**
 * Report 5 (Test Cases workbook v2.1) - cases added on 30/11/2026: TC-F03-07 (WF-01) and TC-F06-07 (WF-02).
 * Real PostgreSQL, Redis and services; the embedding and trend providers are stubbed. Run with REPORT5_INTEGRATION=1.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../../embeddings/embedding.factory.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getEmbeddingProvider: () => ({ embed: async () => { throw new Error("embedding disabled in Report 5 tests"); }, embedBatch: async () => { throw new Error("embedding disabled"); }, dimensions: 768 }),
}));

import { reportQueue } from "../../../infrastructure/queue.js";
import { trendService } from "../../trends/trend.service.js";
import { Report5Harness, report5Enabled } from "../../../test-utils/report5.js";
import { markReportFailed } from "../rag.service.js";
import * as credits from "../../credits/credit.service.js";

describe.skipIf(!report5Enabled).sequential("Report 5 v2 added WF-01 / WF-02 cases", () => {
  const h = new Report5Harness();

  beforeAll(async () => {
    vi.spyOn(trendService, "topic").mockRejectedValue(new Error("trend provider disabled in Report 5 tests"));
    await h.start();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await reportQueue.obliterate({ force: true }).catch(() => undefined);
    await h.stop();
  });

  it("TC-F03-07 the failure handler does not touch a report that is already ready (no refund)", async () => {
    const u = await h.user("f03-07", { credits: 1000 });
    const created = await h.api(u, "/reports", "POST", { query: `codereview v2 ${h.marker}` });
    expect([200, 201, 202]).toContain(created.status);
    const id = created.data.id as string;
    await h.db.report.update({ where: { id }, data: { status: "ready" } });
    const ledgerBefore = await h.ledger(u.id);
    const balanceBefore = await h.balance(u.id);
    await markReportFailed(id, "Report 5 forced failure");
    expect((await h.db.report.findUniqueOrThrow({ where: { id } })).status).toBe("ready");
    const ledgerAfter = await h.ledger(u.id);
    expect(ledgerAfter.filter(t => t.type === "refund")).toHaveLength(0);
    expect(ledgerAfter).toHaveLength(ledgerBefore.length);
    expect(await h.balance(u.id)).toBe(balanceBefore);
  });

  async function chargedReport() {
    const u = await h.user("refund", { credits: 80 });
    const created = await h.api(u, "/reports", "POST", { query: `Review feedback ${crypto.randomUUID()}` });
    expect(await h.balance(u.id)).toBe(30);
    return { userId: u.id, id: created.data.id as string };
  }

  it("IT-325 repairs an interrupted refund with a premature timestamp exactly once", async () => {
    const { userId, id } = await chargedReport();
    await h.db.report.update({ where: { id }, data: { status: "failed", creditRefundedAt: new Date() } });
    await markReportFailed(id, "delivery");
    await markReportFailed(id, "replay");
    expect(await h.balance(userId)).toBe(80);
    expect((await h.ledger(userId)).filter(row => row.type === "refund")).toHaveLength(1);
  });

  it("IT-326 concurrent failure events refund a report only once", async () => {
    const { userId, id } = await chargedReport();
    await Promise.all([markReportFailed(id, "worker"), markReportFailed(id, "sweep")]);
    expect(await h.balance(userId)).toBe(80);
    expect((await h.ledger(userId)).filter(row => row.type === "refund")).toHaveLength(1);
    expect(await h.db.report.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "failed", creditRefundedAt: expect.any(Date) });
  });

  it("IT-327 rolls back both report and wallet changes if the refund cannot commit", async () => {
    const { userId, id } = await chargedReport();
    const refund = credits.refundCreditsInTransaction;
    const spy = vi.spyOn(credits, "refundCreditsInTransaction").mockImplementationOnce(async (tx, input) => {
      await refund(tx, input);
      throw new Error("Injected refund interruption");
    });
    try {
      await expect(markReportFailed(id, "worker")).rejects.toThrow("Injected refund interruption");
    } finally {
      spy.mockRestore();
    }
    expect(await h.db.report.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "queued", creditRefundedAt: null });
    expect(await h.balance(userId)).toBe(30);
    expect(await h.ledger(userId)).toHaveLength(1);
    await markReportFailed(id, "retry");
    expect(await h.balance(userId)).toBe(80);
  });

  it("TC-F06-07 a verified user without the GAP_VALIDATION capability cannot vote (HTTP 403, no vote stored)", async () => {
    const owner = await h.user("f06-07-owner", { academicRole: "STUDENT" });
    const word = `gapv2${h.marker}`;
    const gap = await h.db.researchGap.create({ data: { topic: `${word} gap`, normalizedTopic: `${word} gap`, title: "R5v2 gap candidate", description: "R5v2 gap description", rationale: "R5v2 rationale", source: "standalone", userId: owner.id, validationStatus: "UNDER_VALIDATION" } });
    const noCapability = await h.user("f06-07-lecturer", { academicRole: "LECTURER", lecturerVerified: true });
    const res = await h.api(noCapability, `/gaps/${gap.id}/validations`, "POST", { expectedVersion: gap.version, action: "VALIDATE", comment: "R5v2 VALIDATE decision text" });
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(403);
    expect(res.error?.message).toBe("Verified academic identity and GAP_VALIDATION capability are required");
    expect(await h.db.gapValidation.count({ where: { gapId: gap.id } })).toBe(0);
  });
});
