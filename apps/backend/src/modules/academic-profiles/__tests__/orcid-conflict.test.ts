import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "../../../generated/prisma/client.js";
import { env } from "../../../config/env.js";
import { orcidOwnershipConflict } from "../orcid-conflict.js";

describe("ORCID duplicate identity without recovery", () => {
  const identifier = "0000-0002-1825-0097";
  it("returns a private conflict without issuing transfer proof or exposing the linked account", async () => {
    const db = { academicIdentityLink: { findFirst: vi.fn().mockResolvedValue({ id: "private-identity", userId: "private-user", email: "private@example.org", profileUrl: `${env.ORCID_BASE_URL}/${identifier}` }) } };
    const error = await orcidOwnershipConflict(db as unknown as Prisma.TransactionClient, { userId: "current-user", identifier });
    expect(error.statusCode).toBe(409);
    expect(error.details).toEqual({ reason: "ORCID_ALREADY_LINKED", orcid: identifier, environment: env.ORCID_BASE_URL === "https://sandbox.orcid.org" ? "SANDBOX" : "PRODUCTION" });
    expect(JSON.stringify(error.details)).not.toMatch(/private|proof|token/i);
  });
  it("does not turn concurrent identity changes or provider-environment differences into transfers", async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ profileUrl: `https://other.invalid/${identifier}` });
    const db = { academicIdentityLink: { findFirst } } as unknown as Prisma.TransactionClient;
    expect((await orcidOwnershipConflict(db, { userId: "viewer", identifier })).details).toBeUndefined();
    expect((await orcidOwnershipConflict(db, { userId: "viewer", identifier })).details).toMatchObject({ reason: "ORCID_ENVIRONMENT_CONFLICT" });
  });
});
