import { z } from "zod";
import type { OrcidOwnershipConflict } from "@trend/shared-types";

const conflictSchema = z.object({
  reason: z.literal("ORCID_ALREADY_LINKED"), orcid: z.string().regex(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/),
  environment: z.enum(["SANDBOX", "PRODUCTION"]),
});
export function orcidConflictFromError(error: unknown): OrcidOwnershipConflict | undefined {
  const envelope = error as { response?: { status?: number; data?: { error?: { details?: unknown } } } } | null;
  if (envelope?.response?.status !== 409) return;
  const parsed = conflictSchema.safeParse(envelope.response.data?.error?.details);
  return parsed.success ? parsed.data : undefined;
}
