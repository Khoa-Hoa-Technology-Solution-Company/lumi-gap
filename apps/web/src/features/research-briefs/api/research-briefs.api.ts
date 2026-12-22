import type {
  AddResearchBriefPaperRequest,
  ComputeBriefCoverageResponse,
  CreateProjectFromBriefRequest,
  CreateProjectFromBriefResponse,
  CreateResearchBriefRequest,
  GenerateBriefQuestionsResponse,
  ResearchBrief,
  ResearchBriefStatus,
  ResearchBriefSummary,
  UpdateResearchBriefRequest,
} from "@trend/shared-types";
import { api } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

export interface ResearchBriefListParams {
  status?: ResearchBriefStatus;
  page?: number;
  pageSize?: number;
}

export interface ResearchBriefListResult {
  data: ResearchBriefSummary[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export const researchBriefsApi = {
  async create(body: CreateResearchBriefRequest): Promise<ResearchBrief> {
    const res = await api.post(API_ROUTES.researchBriefs.list, body);
    return res.data.data;
  },
  async list(params: ResearchBriefListParams = {}): Promise<ResearchBriefListResult> {
    const res = await api.get(API_ROUTES.researchBriefs.list, { params });
    return { data: res.data.data ?? [], meta: res.data.meta ?? { page: 1, pageSize: params.pageSize ?? 20, total: 0, totalPages: 1 } };
  },
  async get(id: string): Promise<ResearchBrief> {
    const res = await api.get(API_ROUTES.researchBriefs.detail(id));
    return res.data.data;
  },
  async update(id: string, body: UpdateResearchBriefRequest): Promise<ResearchBrief> {
    const res = await api.patch(API_ROUTES.researchBriefs.detail(id), body);
    return res.data.data;
  },
  async createProject(id: string, body: CreateProjectFromBriefRequest): Promise<CreateProjectFromBriefResponse> {
    const res = await api.post(API_ROUTES.researchBriefs.project(id), body);
    return res.data.data;
  },
  async computeCoverage(id: string): Promise<ComputeBriefCoverageResponse> {
    const res = await api.post(API_ROUTES.researchBriefs.coverage(id));
    return res.data.data;
  },
  async requestSeeds(id: string): Promise<ResearchBrief> {
    const res = await api.post(API_ROUTES.researchBriefs.seeds(id));
    return res.data.data;
  },
  async addPaper(id: string, body: AddResearchBriefPaperRequest): Promise<ResearchBrief> {
    const res = await api.post(API_ROUTES.researchBriefs.papers(id), body);
    return res.data.data;
  },
  async generateQuestions(id: string): Promise<GenerateBriefQuestionsResponse> {
    const res = await api.post(API_ROUTES.researchBriefs.questions(id));
    return res.data.data;
  },
};
