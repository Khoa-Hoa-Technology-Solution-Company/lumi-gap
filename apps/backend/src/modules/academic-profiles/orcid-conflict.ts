import { env } from "../../config/env.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../common/exceptions/app-error.js";

/** OAuth proves this ORCID identity, never ownership of another LumiGap account. */
export async function orcidOwnershipConflict(tx: Prisma.TransactionClient, input: { userId: string; identifier: string }) {
  const owner = await tx.academicIdentityLink.findFirst({ where: { provider: "ORCID", identifier: input.identifier, verificationStatus: "PROVIDER_CONNECTED", userId: { not: input.userId } } });
  if (!owner) return AppError.conflict("Your academic identity changed. Please connect ORCID again.");
  const environment = env.ORCID_BASE_URL === "https://sandbox.orcid.org" ? "SANDBOX" : "PRODUCTION";
  if (owner.profileUrl !== `${env.ORCID_BASE_URL}/${input.identifier}`) {
    return AppError.conflict("This ORCID association belongs to another provider environment.", { reason: "ORCID_ENVIRONMENT_CONFLICT", orcid: input.identifier, environment });
  }
  return AppError.conflict("This ORCID iD is already connected to another LumiGap account.", { reason: "ORCID_ALREADY_LINKED", orcid: input.identifier, environment });
}
