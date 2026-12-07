import type { Prisma, ResearchGap } from "../../generated/prisma/client.js";

/** Adding an extraction answers a request for evidence, while a scope objection needs a claim revision. */
export async function validationAfterLinkingEvidence(tx: Prisma.TransactionClient, gap: ResearchGap) {
  if (gap.validationStatus !== "REFINED") return "CANDIDATE";
  const last = await tx.gapValidation.findFirst({
    where: { gapId: gap.id, action: { in: ["REFINE_SCOPE", "REQUEST_EVIDENCE"] } },
    orderBy: [{ gapVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: { action: true },
  });
  return last?.action === "REQUEST_EVIDENCE" ? "CANDIDATE" : "REFINED";
}
