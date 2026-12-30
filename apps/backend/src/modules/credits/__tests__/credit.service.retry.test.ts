import { beforeEach, describe, expect, it, vi } from "vitest";
import { creditService } from "../credit.service.js";
import { SERIALIZATION_MAX_ATTEMPTS } from "../../../infrastructure/database/serialization-retry.js";

type Row = Record<string, any>;

/** In-memory ledger whose transactions roll back on error, like PostgreSQL. */
const db = vi.hoisted(() => {
  const state = { credits: 0, ledger: [] as Row[] };
  /** One entry per upcoming transaction: runs after its writes, before its commit. */
  const beforeCommit: Array<(() => void) | undefined> = [];
  const find = (where: Row) => state.ledger.find((row) => (where.id ? row.id === where.id : row.idempotencyKey === where.idempotencyKey)) ?? null;
  const client = {
    user: {
      findUnique: async () => ({ id: "f62458f9-06b9-4bcf-b87c-f799cf14acba", credits: state.credits }),
      findUniqueOrThrow: async () => ({ credits: state.credits }),
      update: async ({ data }: Row) => { state.credits += data.credits.increment; return { credits: state.credits, fullName: "Test User" }; },
      updateMany: async ({ where, data }: Row) => {
        if (state.credits < where.credits.gte) return { count: 0 };
        state.credits -= data.credits.decrement;
        return { count: 1 };
      },
    },
    creditTransaction: {
      findUnique: async ({ where }: Row) => find(where),
      updateMany: async ({ where, data }: Row) => {
        const row = find({ id: where.id });
        if (row?.status !== where.status) return { count: 0 };
        state.ledger = state.ledger.map((item) => (item === row ? { ...row, ...data } : item));
        return { count: 1 };
      },
      create: async ({ data }: Row) => {
        if (find({ idempotencyKey: data.idempotencyKey })) throw Object.assign(new Error("unique"), { code: "P2002" });
        const row = { id: `tx-${state.ledger.length}`, legacyMongoId: null, targetLegacyMongoId: null, targetUuid: null, ...data };
        state.ledger = [...state.ledger, row];
        return row;
      },
    },
    paper: { findUnique: async () => null },
    $transaction: vi.fn(async (work: (tx: unknown) => Promise<unknown>, _options?: unknown) => {
      const before = { ...state };
      const hook = beforeCommit.shift();
      let result: unknown;
      try {
        result = await work(client);
      } catch (error) {
        Object.assign(state, before);
        throw error;
      }
      if (hook) {
        Object.assign(state, before);
        hook();
      }
      return result;
    }),
  };
  return { state, beforeCommit, client };
});

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db.client }));
vi.mock("../../../infrastructure/logger.js", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const originalTransaction = db.client.$transaction.getMockImplementation()!;
const userId = "f62458f9-06b9-4bcf-b87c-f799cf14acba";
const chargeId = "11111111-1111-4111-8111-111111111111";
const charge = (idempotencyKey = "key-1", amount = 10) =>
  creditService.chargeCreditsCheckedOwned({ userId, action: "search_rerank", amount, idempotencyKey });
const reward = () => creditService.rewardCreditsOnce({ userId, amount: 10, targetId: "", idempotencyKey: "reward-1" });
const refund = () => creditService.refundCreditsOnce({ transactionId: chargeId, reason: "failed" });

/** What Prisma throws when a query inside the transaction conflicts. */
const queryConflict = () => { throw Object.assign(new Error("write conflict"), { code: "P2034" }); };
/** What Prisma throws when COMMIT itself conflicts: the driver error, with no Prisma code. */
const commitConflict = () => {
  throw Object.assign(new Error("TransactionWriteConflict"), { name: "DriverAdapterError", cause: { kind: "TransactionWriteConflict" } });
};
const appliedCharge = (overrides: Row = {}) => ({
  id: chargeId, legacyMongoId: null, targetLegacyMongoId: null, targetUuid: null, userId, type: "charge",
  action: "search_rerank", amount: 10, status: "applied", idempotencyKey: "key-1", ...overrides,
});

beforeEach(() => {
  db.state.credits = 100;
  db.state.ledger = [];
  db.beforeCommit.length = 0;
  db.client.$transaction.mockClear();
});

describe("credit transactions under serialization conflicts", () => {
  it.each([["a query", queryConflict], ["COMMIT", commitConflict]])("charges once when %s conflicts and the retry succeeds", async (_name, conflict) => {
    db.beforeCommit.push(conflict, conflict);
    const result = await charge();
    expect(result).toMatchObject({ created: true, transaction: { amount: 10, balanceAfter: 90 } });
    expect(db.state.credits).toBe(90);
    expect(db.state.ledger).toHaveLength(1);
    expect(db.client.$transaction).toHaveBeenCalledTimes(3);
    expect(db.client.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("rewards once when the first attempt conflicts", async () => {
    db.beforeCommit.push(queryConflict);
    await expect(reward()).resolves.toMatchObject({ type: "reward", balanceAfter: 110 });
    expect(db.state.credits).toBe(110);
    expect(db.state.ledger).toHaveLength(1);
  });

  it("refunds once when the first attempt conflicts, and ignores a later replay", async () => {
    db.state.ledger = [appliedCharge()];
    db.beforeCommit.push(queryConflict);
    await refund();
    await refund();
    expect(db.state.credits).toBe(110);
    expect(db.state.ledger.map((row) => [row.type, row.status])).toEqual([["charge", "refunded"], ["refund", "applied"]]);
  });

  it.each([["charge", charge], ["reward", reward], ["refund", refund]])("returns a retryable 503 when every %s attempt conflicts", async (_name, run) => {
    db.state.ledger = [appliedCharge({ idempotencyKey: "other" })];
    db.client.$transaction.mockImplementation(async () => queryConflict());
    try {
      await expect(run()).rejects.toMatchObject({ statusCode: 503, code: "SERVICE_UNAVAILABLE", message: expect.stringContaining("try again") });
      expect(db.client.$transaction).toHaveBeenCalledTimes(SERIALIZATION_MAX_ATTEMPTS);
      expect(db.state.credits).toBe(100);
      expect(db.state.ledger).toHaveLength(1);
    } finally {
      db.client.$transaction.mockReset();
      db.client.$transaction.mockImplementation(originalTransaction);
    }
  });

  it("does not retry insufficient credits", async () => {
    db.state.credits = 5;
    await expect(charge()).rejects.toMatchObject({ statusCode: 400, details: { required: 10, available: 5 } });
    expect(db.client.$transaction).toHaveBeenCalledTimes(1);
    expect(db.state.ledger).toHaveLength(0);
  });

  it("does not retry other database errors", async () => {
    db.beforeCommit.push(() => { throw Object.assign(new Error("timeout"), { code: "P2028" }); });
    await expect(charge()).rejects.toMatchObject({ code: "P2028" });
    expect(db.client.$transaction).toHaveBeenCalledTimes(1);
  });

  it("returns the winner's charge when it used the same key and emptied the balance", async () => {
    db.state.credits = 10;
    db.beforeCommit.push(() => {
      db.state.credits = 0;
      db.state.ledger = [appliedCharge()];
      queryConflict();
    });
    await expect(charge()).resolves.toMatchObject({ created: false, transaction: { id: chargeId } });
    expect(db.state.credits).toBe(0);
    expect(db.client.$transaction).toHaveBeenCalledTimes(1);
  });
});
