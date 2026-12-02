import { z } from "zod";
import { normalizedInstitutionHost } from "../identity/institution-domain.service.js";

const safeLink = z.string().trim().max(1000).url().refine(value => {
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash && Boolean(normalizedInstitutionHost(url.hostname)); } catch { return false; }
}, "Use a public HTTPS evidence link without credentials or fragments. Links are never fetched by LumiGap.");
const publicUserId = z.string().regex(/^(?:[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i);
const links = z.array(safeLink).max(3).default([]);
const text = z.string().trim().min(20).max(3000);
export const academicReportSchema = z.object({
  targetUserId: publicUserId, category: z.enum(["IMPERSONATION", "FALSE_LECTURER_POSITION", "INCORRECT_AFFILIATION", "FRAUDULENT_CREDENTIALS", "MISATTRIBUTED_OUTPUTS", "OTHER"]),
  claimScope: z.enum(["PROFILE", "POSITION", "AFFILIATION", "OUTPUT"]), claimRecordId: z.string().uuid().optional(), description: text, evidenceLinks: links,
}).strict();
export const caseParams = z.object({ id: z.string().uuid() });
export const caseQuery = z.object({ targetUserId: z.string().uuid().optional(), category: academicReportSchema.shape.category.optional(), status: z.enum(["ALL", "SUBMITTED", "UNDER_REVIEW", "AWAITING_CLARIFICATION", "RESOLVED", "DISMISSED"]).default("ALL"), page: z.coerce.number().int().min(1).default(1), view: z.enum(["reported", "received"]).default("reported") });
export const claimCaseSchema = z.object({ expectedVersion: z.number().int().positive(), assignedToId: publicUserId.optional() }).strict();
export const decisionSchema = z.object({ expectedVersion: z.number().int().positive(), action: z.enum(["DISMISS", "CLARIFY", "REVERIFY", "RESTRICT", "REVOKE", "ESCALATE", "RESOLVE"]), reason: z.string().trim().min(10).max(2000), findings: z.string().trim().max(2000).optional(), internalNote: z.string().trim().max(2000).optional() }).strict();
export const responseSchema = z.object({ expectedVersion: z.number().int().positive(), message: text, evidenceLinks: links }).strict();
export const appealSchema = z.object({ expectedVersion: z.number().int().positive(), reason: text, evidenceLinks: links }).strict();
export const appealDecisionSchema = z.object({ expectedVersion: z.number().int().positive(), decision: z.enum(["UPHELD", "OVERTURNED"]), reason: z.string().trim().min(10).max(2000), soleAdminReason: z.string().trim().min(10).max(1000).optional() }).strict();
