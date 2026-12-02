import type { AcademicProfileCase, AcademicReportInput, AcademicCaseDecisionInput } from "@trend/shared-types";
import { api } from "@/services/api-client";

const base = "/profile-reports", adminBase = "/admin/profile-reports";
export const academicSafetyApi = {
  async report(input: AcademicReportInput): Promise<AcademicProfileCase> { return (await api.post(base, input)).data.data; },
  async list(params: { view?: string; status?: string; page?: number; targetUserId?: string; category?: string }, admin = false): Promise<{ data: AcademicProfileCase[]; meta: { total: number; totalPages: number; statusCounts: Record<string, number> } }> { const response = await api.get(admin ? adminBase : base, { params }); return { data: response.data.data, meta: response.data.meta }; },
  async details(id: string, admin = false): Promise<AcademicProfileCase> { return (await api.get(`${admin ? adminBase : base}/${id}`)).data.data; },
  async claim(id: string, expectedVersion: number, assignedToId?: string) { return (await api.post(`${adminBase}/${id}/claim`, { expectedVersion, assignedToId })).data.data; },
  async decide(id: string, input: AcademicCaseDecisionInput) { return (await api.post(`${adminBase}/${id}/decision`, input)).data.data; },
  async respond(id: string, expectedVersion: number, message: string, evidenceLinks: string[]) { return (await api.post(`${base}/${id}/respond`, { expectedVersion, message, evidenceLinks })).data.data; },
  async appeal(id: string, expectedVersion: number, reason: string, evidenceLinks: string[]) { return (await api.post(`${base}/${id}/appeal`, { expectedVersion, reason, evidenceLinks })).data.data; },
  async decideAppeal(id: string, expectedVersion: number, decision: "UPHELD" | "OVERTURNED", reason: string, soleAdminReason?: string) { return (await api.post(`${adminBase}/appeals/${id}/decision`, { expectedVersion, decision, reason, soleAdminReason })).data.data; },
};
