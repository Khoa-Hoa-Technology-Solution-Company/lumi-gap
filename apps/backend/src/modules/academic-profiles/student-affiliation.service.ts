import { AppError } from "../../common/exceptions/app-error.js";
import type { VerificationRequestInput } from "./dto/academic-profile.schema.js";
import { AFFILIATION_MANUAL_APPROVAL_RETIRED_MESSAGE } from "./academic-identity.policy.js";

type EvidenceFile = { buffer: Buffer; size: number; mimetype: string; originalname: string };

/**
 * Manual affiliation approval (student ID + document upload) is retired. Institution is profile
 * information; recognised institutional emails fill it in automatically. Historical requests stay
 * readable and pending ones are retired by `legacy-affiliation-retirement.service.ts`.
 */
export const affiliationVerificationService = {
  async submit(_userId: string, _input: VerificationRequestInput, _file?: EvidenceFile): Promise<never> {
    throw AppError.badRequest(AFFILIATION_MANUAL_APPROVAL_RETIRED_MESSAGE);
  },
};

export const studentAffiliationService = affiliationVerificationService;
