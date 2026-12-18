import type { ISODateString } from "./common.js";

export type AcademicReportCategory = "IMPERSONATION" | "FALSE_LECTURER_POSITION" | "INCORRECT_AFFILIATION" | "FRAUDULENT_CREDENTIALS" | "MISATTRIBUTED_OUTPUTS" | "OTHER";
export type AcademicReportStatus = "SUBMITTED" | "UNDER_REVIEW" | "AWAITING_CLARIFICATION" | "RESOLVED" | "DISMISSED";
export type AcademicReportAction = "DISMISS" | "CLARIFY" | "REVERIFY" | "RESTRICT" | "REVOKE" | "ESCALATE" | "RESOLVE";
export interface AcademicReportInput {
  targetUserId: string; category: AcademicReportCategory; claimScope: "PROFILE" | "POSITION" | "AFFILIATION" | "OUTPUT";
  claimRecordId?: string; description: string; evidenceLinks?: string[];
}
export interface AcademicClaimSnapshot { name: string; institution?: string; position?: string; academicRole?: string; capturedAt: ISODateString; provenance: "AUTHORIZED_PUBLIC_PROFILE" | "ADMIN_VERIFICATION_REVIEW"; outputTitle?: string }
export interface AcademicProfileCase {
  id: string; targetUserId: string; category: AcademicReportCategory; claimScope: AcademicReportInput["claimScope"]; claimRecordId?: string;
  status: AcademicReportStatus; version: number; createdAt: ISODateString; updatedAt: ISODateString;
  decision?: AcademicReportAction; adverseDecision?: AcademicReportAction; publicReason?: string; snapshot?: AcademicClaimSnapshot;
  description?: string; evidenceLinks?: string[]; assignedToId?: string; verificationRequestId?: string;
  assignedToMe?: boolean; canInvestigate?: boolean;
  assignedReviewerName?: string;
  currentSnapshot?: AcademicClaimSnapshot; relatedCount?: number;
  viewerRole: "ADMIN" | "REPORTER" | "SUBJECT";
  events: Array<{ id: string; kind: string; message: string; createdAt: ISODateString; evidenceLinks?: string[]; internalNote?: string }>;
  appeals: Array<{ id: string; status: "SUBMITTED" | "UPHELD" | "OVERTURNED"; reason: string; evidenceLinks: string[]; version: number; createdAt: ISODateString; reviewedAt?: ISODateString; reviewerName?: string; soleAdminReason?: string; decisionReason?: string }>;
  canRespond: boolean; canAppeal: boolean;
}
export interface AcademicCaseDecisionInput { expectedVersion: number; action: AcademicReportAction; reason: string; findings?: string; internalNote?: string }
