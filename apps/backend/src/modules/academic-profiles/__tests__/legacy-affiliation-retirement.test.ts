import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: [] as Array<Record<string, any>> }));
const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  verificationEvidence: { findUnique: vi.fn(), update: vi.fn() },
  affiliation: { findFirst: vi.fn(), update: vi.fn() },
  academicProfile: { updateMany: vi.fn() },
}));
const prisma = vi.hoisted(() => ({
  verificationEvidence: { findMany: vi.fn() },
  $transaction: vi.fn(async (fn: (client: unknown) => unknown) => fn(tx)),
}));
const recognise = vi.hoisted(() => vi.fn());
const audit = vi.hoisted(() => vi.fn());
const evaluate = vi.hoisted(() => vi.fn());
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));
vi.mock("../institutional-identity.service.js", () => ({ emailRecognisedAffiliation: recognise }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: audit } }));
vi.mock("../../authorization/capability.service.js", () => ({ capabilityService: { evaluateWithRetry: evaluate } }));

import { LEGACY_AFFILIATION_RETIREMENT_REASON, retireLegacyAffiliationRequests } from "../legacy-affiliation-retirement.service.js";
import { affiliationVerificationService } from "../student-affiliation.service.js";

beforeEach(() => {
  vi.clearAllMocks();
  state.rows = [{ id: "req1", userId: "u1", status: "PENDING", metadata: { studentId: "SE1", affiliationId: "a1" } }];
  // The queue drains: once a row is retired it no longer matches PENDING / NEEDS_MORE_INFORMATION.
  prisma.verificationEvidence.findMany.mockImplementation(async () => state.rows.filter(row => ["PENDING", "NEEDS_MORE_INFORMATION"].includes(row.status)).map(row => ({ ...row })));
  tx.verificationEvidence.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => state.rows.find(row => row.id === where.id) ?? null);
  tx.verificationEvidence.update.mockImplementation(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { Object.assign(state.rows.find(row => row.id === where.id)!, data); });
  tx.affiliation.findFirst.mockResolvedValue({ id: "a1", institutionId: "inst-fpt", verificationStatus: "PENDING" });
  recognise.mockResolvedValue(null);
});

describe("legacy student affiliation requests are retired, never approved", () => {
  it("invalidates a pending request, preserves its record and resets the affiliation to self-declared", async () => {
    await expect(retireLegacyAffiliationRequests()).resolves.toEqual({ retired: 1, recognised: 0, reset: 1 });
    const update = tx.verificationEvidence.update.mock.calls[0]![0];
    expect(update.data.status).toBe("INVALIDATED");
    expect(update.data.status).not.toBe("VERIFIED");
    expect(update.data.rejectionReason).toBe(LEGACY_AFFILIATION_RETIREMENT_REASON);
    expect(update.data.metadata).toMatchObject({ studentId: "SE1", retiredLegacyRequest: true });
    expect(tx.affiliation.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { verificationStatus: "NOT_SUBMITTED", verificationSource: "SELF_DECLARED" } });
    expect(tx.academicProfile.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { affiliationStatus: "NOT_SUBMITTED" } }));
    expect(audit).toHaveBeenCalledWith("AFFILIATION_REQUEST_RETIRED", expect.objectContaining({ details: { approved: false, recognisedFromEmail: false } }));
    expect(evaluate).toHaveBeenCalledWith("u1");
  });

  it("only recognises the affiliation when a verified institutional email proves it", async () => {
    recognise.mockResolvedValue({ affiliationPatch: { verificationStatus: "VERIFIED", verificationMethod: "INSTITUTIONAL_EMAIL" } });
    await expect(retireLegacyAffiliationRequests()).resolves.toEqual({ retired: 1, recognised: 1, reset: 0 });
    expect(tx.affiliation.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { verificationStatus: "VERIFIED", verificationMethod: "INSTITUTIONAL_EMAIL" } });
  });

  it("is idempotent and skips requests decided concurrently", async () => {
    state.rows = [{ id: "req1", userId: "u1", status: "PENDING", metadata: {} }];
    tx.verificationEvidence.findUnique.mockResolvedValueOnce({ id: "req1", status: "VERIFIED", metadata: {} });
    prisma.verificationEvidence.findMany.mockResolvedValueOnce([{ id: "req1", userId: "u1" }]).mockResolvedValue([]);
    await expect(retireLegacyAffiliationRequests()).resolves.toEqual({ retired: 0, recognised: 0, reset: 0 });
    expect(tx.verificationEvidence.update).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("preserves an already verified affiliation when retiring an older pending request", async () => {
    tx.affiliation.findFirst.mockResolvedValue({ id: "a1", institutionId: "inst-fpt", verificationStatus: "VERIFIED" });
    await expect(retireLegacyAffiliationRequests()).resolves.toEqual({ retired: 1, recognised: 0, reset: 0 });
    expect(tx.affiliation.update).not.toHaveBeenCalled();
    expect(tx.academicProfile.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { affiliationStatus: "VERIFIED" } }));
  });

  it("never touches a Lecturer position request (only AFFILIATION rows are queried)", async () => {
    await retireLegacyAffiliationRequests();
    expect(prisma.verificationEvidence.findMany.mock.calls[0]![0].where).toMatchObject({ verificationType: "AFFILIATION" });
  });
});

describe("manual affiliation submission is retired for ordinary users", () => {
  it("rejects any submission, with or without student ID and document", async () => {
    await expect(affiliationVerificationService.submit("u1", { type: "AFFILIATION" } as never)).rejects.toMatchObject({ statusCode: 400 });
    await expect(affiliationVerificationService.submit("u1", { type: "AFFILIATION", studentId: "SE1", proofType: "STUDENT_CARD", evidenceType: "DOCUMENT" } as never, { buffer: Buffer.from("%PDF-1.4"), size: 8, mimetype: "application/pdf", originalname: "card.pdf" })).rejects.toMatchObject({ statusCode: 400 });
  });
});
