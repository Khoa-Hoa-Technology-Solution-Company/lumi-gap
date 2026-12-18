import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  userEmail: { findMany: vi.fn() },
  institutionDomain: { findUnique: vi.fn() },
  institution: { findUnique: vi.fn() },
}));
vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => db }));
const mailbox = vi.hoisted(() => ({ proof: vi.fn() }));
vi.mock("../../identity/email-ownership.service.js", () => ({ provenMailboxEmails: mailbox.proof }));

import { emailRecognisedAffiliation, verifiedInstitutionalIdentity, recognisedInstitutionForUser } from "../institutional-identity.service.js";
import { trustedInstitutionForEmail } from "../../identity/institution-domain.service.js";

const FPT = { id: "inst-fpt", name: "FPT University", isActive: true, status: "ACTIVE", hostInstitution: true };
const OTHER = { id: "inst-other", name: "Another University", isActive: true, status: "ACTIVE", hostInstitution: false };
const activeUser = (email: string, verified = true) => ({ id: "u1", email, isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: verified ? new Date() : null });
function registry(domains: Record<string, { institutionId: string; trusted?: boolean; status?: string; type?: string }>, institutions = [FPT, OTHER]) {
  db.institutionDomain.findUnique.mockImplementation(async ({ where }: { where: { domain: string } }) => {
    const row = domains[where.domain];
    return row ? { domain: where.domain, trusted: true, status: "ACTIVE", type: "EMAIL", verificationMethod: "INSTITUTIONAL_EMAIL", ...row } : null;
  });
  db.institution.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => institutions.find(item => item.id === where.id) ?? null);
}
beforeEach(() => { vi.clearAllMocks(); mailbox.proof.mockResolvedValue(new Set(["student@fpt.edu.vn", "a@shared.edu.vn"])); db.userEmail.findMany.mockResolvedValue([]); registry({ "fpt.edu.vn": { institutionId: "inst-fpt" }, "shared.edu.vn": { institutionId: "inst-other" } }); });

describe("trusted institution registry lookup", () => {
  it("recognises a registered domain case-insensitively", async () => {
    expect((await trustedInstitutionForEmail(" Student@FPT.edu.vn "))?.institution.id).toBe("inst-fpt");
  });
  it("does not recognise unknown domains or personal providers", async () => {
    expect(await trustedInstitutionForEmail("someone@gmail.com")).toBeNull();
    expect(await trustedInstitutionForEmail("someone@unknown-school.edu")).toBeNull();
  });
  it("is exact-domain only: subdomains and look-alikes are not inherited", async () => {
    expect(await trustedInstitutionForEmail("a@mail.fpt.edu.vn")).toBeNull();
    expect(await trustedInstitutionForEmail("a@fpt.edu.vn.evil.com")).toBeNull();
  });
  it.each([
    ["untrusted", { trusted: false }], ["inactive", { status: "DISABLED" }], ["website-only", { type: "WEBSITE" }],
  ])("ignores %s registry rows", async (_label, patch) => {
    registry({ "fpt.edu.vn": { institutionId: "inst-fpt", ...patch } });
    expect(await trustedInstitutionForEmail("a@fpt.edu.vn")).toBeNull();
  });
  it("ignores a domain whose institution is inactive", async () => {
    registry({ "fpt.edu.vn": { institutionId: "inst-fpt" } }, [{ ...FPT, isActive: false }]);
    expect(await trustedInstitutionForEmail("a@fpt.edu.vn")).toBeNull();
  });
});

describe("email-backed affiliation recognition (institution correction keeps provenance)", () => {
  it.each(["me@gmail.com", "me@unknown-school.edu", "a@fpt.edu.vn.evil.com"])("does not project an institutional-email proof for %s", async email => {
    db.user.findUnique.mockResolvedValue(activeUser(email));
    expect(await recognisedInstitutionForUser("u1", db as never)).toBeNull();
  });
  it("requires verified ownership before projecting an institutional-email proof", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("student@fpt.edu.vn", false));
    expect(await recognisedInstitutionForUser("u1", db as never)).toBeNull();
  });
  it("projects the canonical institution from a verified linked email rather than a profile claim", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("me@gmail.com"));
    db.userEmail.findMany.mockResolvedValue([{ normalizedEmail: "student@fpt.edu.vn", verifiedAt: new Date() }]);
    expect(await recognisedInstitutionForUser("u1", db as never)).toEqual({ id: "inst-fpt", name: "FPT University", domain: "fpt.edu.vn", hostInstitution: true });
  });
  it("recognises the institution proven by a verified institutional email", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("student@fpt.edu.vn"));
    const result = await emailRecognisedAffiliation("u1", "inst-fpt", db as never);
    expect(result?.domain).toBe("fpt.edu.vn");
    expect(result?.affiliationPatch).toMatchObject({ verificationStatus: "VERIFIED", verificationMethod: "INSTITUTIONAL_EMAIL", verificationSource: "EMAIL", institutionDomain: "fpt.edu.vn" });
  });
  it("lets a personal-email user self-declare any institution without recognition", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("me@gmail.com"));
    expect(await emailRecognisedAffiliation("u1", "inst-fpt", db as never)).toBeNull();
    expect(await emailRecognisedAffiliation("u1", "inst-other", db as never)).toBeNull();
  });
  it("does not transfer recognition to a different institution the user merely selects", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("student@fpt.edu.vn"));
    expect(await emailRecognisedAffiliation("u1", "inst-other", db as never)).toBeNull();
  });
  it("does not trust an unverified account email", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("student@fpt.edu.vn", false));
    expect(await verifiedInstitutionalIdentity("u1", "inst-fpt", db as never)).toBeNull();
  });
  it("uses a verified linked institutional email on an account whose primary email is personal", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("me@gmail.com"));
    db.userEmail.findMany.mockResolvedValue([{ id: "e2", normalizedEmail: "student@fpt.edu.vn", verifiedAt: new Date(), isPrimary: false, createdAt: new Date() }]);
    expect((await verifiedInstitutionalIdentity("u1", "inst-fpt", db as never))?.source).toBe("LINKED");
  });
  it("shared domains recognise only the institution that owns the domain", async () => {
    db.user.findUnique.mockResolvedValue(activeUser("a@shared.edu.vn"));
    expect(await verifiedInstitutionalIdentity("u1", "inst-other", db as never)).not.toBeNull();
    expect(await verifiedInstitutionalIdentity("u1", "inst-fpt", db as never)).toBeNull();
  });
  it("never recognises disabled or suspended accounts", async () => {
    db.user.findUnique.mockResolvedValue({ ...activeUser("student@fpt.edu.vn"), accountStatus: "SUSPENDED" });
    expect(await verifiedInstitutionalIdentity("u1", "inst-fpt", db as never)).toBeNull();
  });
});
