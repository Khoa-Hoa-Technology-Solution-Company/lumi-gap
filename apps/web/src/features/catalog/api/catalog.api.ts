import type {
  CatalogKeyword,
  KeywordStatus,
  PaperTagSource,
  TaggedPaper,
  Tag,
  TagApplyJob,
  TagCampaign,
  TagCampaignPreflight,
  TagDeleteImpact,
  TagDeleteResult,
  TagDetail,
  TagFromTaxonomyResult,
  TagPreview,
  TagSuggestion,
  TagSuggestionList,
  TagSuggestionStatus,
  TagRuleInput,
  TagStatus,
  TaxonomyLevel,
  TaxonomyNode,
  TaxonomyNodeDetail,
  TaxonomyNodeStatus,
  TaxonomyStats,
  TaxonomySyncStatus,
  TopicBackfillTargetKind,
  TopicWatch,
  TopicWatchList,
  TopicWatchUpsertResult,
} from "@trend/shared-types";
import { API_ROUTES } from "@/constants";
import { api } from "@/services/api-client";

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export interface NodeListParams {
  level?: TaxonomyLevel;
  parentId?: string;
  q?: string;
  status?: TaxonomyNodeStatus;
  sort?: "paperCount" | "worksCount" | "name";
  page?: number;
  pageSize?: number;
}

export interface UpdateNodeInput {
  aliases?: string[];
  status?: TaxonomyNodeStatus;
  description?: string | null;
}

export interface KeywordListParams {
  q?: string;
  status?: KeywordStatus;
  sort?: "paperCount" | "name";
  page?: number;
  pageSize?: number;
}

export interface UpdateKeywordInput {
  keywordName?: string;
  aliases?: string[];
  status?: "active" | "hidden";
}

export interface TagListParams {
  q?: string;
  status?: TagStatus;
  page?: number;
  pageSize?: number;
}

export interface CreateTagInput {
  name: string;
  slug?: string;
  description?: string | null;
  color?: string | null;
  rules?: TagRuleInput[];
}

export interface UpdateTagInput {
  name?: string;
  description?: string | null;
  color?: string | null;
  status?: TagStatus;
}

export interface TagPapersParams {
  source?: PaperTagSource;
  q?: string;
  page?: number;
  pageSize?: number;
}

function paged<T>(res: { data: { data: T[]; meta: PageMeta } }): Paginated<T> {
  return { data: res.data.data, meta: res.data.meta };
}

/** Drop empty filters so they are not sent as `?q=`. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== "" && value !== null),
  ) as Partial<T>;
}

export const taxonomyApi = {
  async syncStatus(): Promise<TaxonomySyncStatus> {
    const res = await api.get(API_ROUTES.admin.taxonomy.sync);
    return res.data.data as TaxonomySyncStatus;
  },
  async requestSync(): Promise<{ queued: boolean }> {
    const res = await api.post(API_ROUTES.admin.taxonomy.sync);
    return res.data.data as { queued: boolean };
  },
  async stats(): Promise<TaxonomyStats> {
    const res = await api.get(API_ROUTES.admin.taxonomy.stats);
    return res.data.data as TaxonomyStats;
  },
  async listNodes(params: NodeListParams = {}): Promise<Paginated<TaxonomyNode>> {
    return paged(await api.get(API_ROUTES.admin.taxonomy.nodes, { params: clean(params) }));
  },
  async getNode(id: string): Promise<TaxonomyNodeDetail> {
    const res = await api.get(API_ROUTES.admin.taxonomy.node(id));
    return res.data.data as TaxonomyNodeDetail;
  },
  async updateNode(id: string, input: UpdateNodeInput): Promise<TaxonomyNode> {
    const res = await api.patch(API_ROUTES.admin.taxonomy.node(id), input);
    return res.data.data as TaxonomyNode;
  },
  async listKeywords(params: KeywordListParams = {}): Promise<Paginated<CatalogKeyword>> {
    return paged(await api.get(API_ROUTES.admin.taxonomy.keywords, { params: clean(params) }));
  },
  async updateKeyword(id: string, input: UpdateKeywordInput): Promise<CatalogKeyword> {
    const res = await api.patch(API_ROUTES.admin.taxonomy.keyword(id), input);
    return res.data.data as CatalogKeyword;
  },
  async mergeKeyword(id: string, targetId: string): Promise<unknown> {
    const res = await api.post(API_ROUTES.admin.taxonomy.mergeKeyword(id), { targetId });
    return res.data.data;
  },
};

export const tagsApi = {
  async list(params: TagListParams = {}): Promise<Paginated<Tag>> {
    return paged(await api.get(API_ROUTES.admin.tags.root, { params: clean(params) }));
  },
  async create(input: CreateTagInput): Promise<TagDetail> {
    const res = await api.post(API_ROUTES.admin.tags.root, input);
    return res.data.data as TagDetail;
  },
  async get(id: string): Promise<TagDetail> {
    const res = await api.get(API_ROUTES.admin.tags.tag(id));
    return res.data.data as TagDetail;
  },
  async update(id: string, input: UpdateTagInput): Promise<TagDetail> {
    const res = await api.patch(API_ROUTES.admin.tags.tag(id), input);
    return res.data.data as TagDetail;
  },
  async replaceRules(id: string, rules: TagRuleInput[]): Promise<TagDetail> {
    const res = await api.put(API_ROUTES.admin.tags.rules(id), { rules });
    return res.data.data as TagDetail;
  },
  async archive(id: string): Promise<unknown> {
    const res = await api.delete(API_ROUTES.admin.tags.tag(id));
    return res.data.data;
  },
  async deleteImpact(id: string): Promise<TagDeleteImpact> {
    const res = await api.get(API_ROUTES.admin.tags.deleteImpact(id));
    return res.data.data as TagDeleteImpact;
  },
  async deletePermanently(id: string, confirmName: string): Promise<TagDeleteResult> {
    const res = await api.delete(API_ROUTES.admin.tags.permanent(id), { data: { confirmName } });
    return res.data.data as TagDeleteResult;
  },
  async preview(id: string): Promise<TagPreview> {
    const res = await api.get(API_ROUTES.admin.tags.preview(id));
    return res.data.data as TagPreview;
  },
  async apply(id: string): Promise<TagApplyJob> {
    const res = await api.post(API_ROUTES.admin.tags.apply(id));
    return res.data.data as TagApplyJob;
  },
  async applyAll(): Promise<TagApplyJob> {
    const res = await api.post(API_ROUTES.admin.tags.applyAll);
    return res.data.data as TagApplyJob;
  },
  async createFromTaxonomy(nodeIds: string[]): Promise<TagFromTaxonomyResult> {
    const res = await api.post(API_ROUTES.admin.tags.fromTaxonomy, { nodeIds });
    return res.data.data as TagFromTaxonomyResult;
  },
  async suggestions(status: TagSuggestionStatus = "pending"): Promise<TagSuggestionList> {
    const res = await api.get(API_ROUTES.admin.tags.suggestions, { params: { status } });
    return res.data.data as TagSuggestionList;
  },
  async refreshSuggestions(): Promise<{ jobId: string }> {
    const res = await api.post(API_ROUTES.admin.tags.suggestionsRefresh);
    return res.data.data as { jobId: string };
  },
  async acceptSuggestion(id: string, name?: string): Promise<{ suggestion: TagSuggestion; tag: TagDetail }> {
    const res = await api.post(API_ROUTES.admin.tags.suggestion(id, "accept"), name ? { name } : {});
    return res.data.data as { suggestion: TagSuggestion; tag: TagDetail };
  },
  async mergeSuggestion(id: string, tagId: string): Promise<{ suggestion: TagSuggestion; tag: TagDetail }> {
    const res = await api.post(API_ROUTES.admin.tags.suggestion(id, "merge"), { tagId });
    return res.data.data as { suggestion: TagSuggestion; tag: TagDetail };
  },
  async dismissSuggestion(id: string): Promise<TagSuggestion> {
    const res = await api.post(API_ROUTES.admin.tags.suggestion(id, "dismiss"));
    return res.data.data as TagSuggestion;
  },
  async restoreSuggestion(id: string): Promise<TagSuggestion> {
    const res = await api.post(API_ROUTES.admin.tags.suggestion(id, "restore"));
    return res.data.data as TagSuggestion;
  },
  async papers(id: string, params: TagPapersParams = {}): Promise<Paginated<TaggedPaper>> {
    return paged(await api.get(API_ROUTES.admin.tags.papers(id), { params: clean(params) }));
  },
  async addPapers(id: string, paperIds: string[]): Promise<TaggedPaper[]> {
    const res = await api.post(API_ROUTES.admin.tags.papers(id), { paperIds });
    return res.data.data as TaggedPaper[];
  },
  async removePaper(id: string, paperId: string): Promise<{ paperId: string; source: "blocked" | null }> {
    const res = await api.delete(API_ROUTES.admin.tags.paper(id, paperId));
    return res.data.data as { paperId: string; source: "blocked" | null };
  },
  async unblockPaper(id: string, paperId: string): Promise<TagApplyJob> {
    const res = await api.post(API_ROUTES.admin.tags.unblock(id, paperId));
    return res.data.data as TagApplyJob;
  },
};

export const tagCampaignsApi = {
  async preflight(tagId: string): Promise<TagCampaignPreflight> {
    const res = await api.post(API_ROUTES.admin.tagCampaigns.preflight, { tagId });
    return res.data.data as TagCampaignPreflight;
  },
  async plan(tagId: string, targetUniqueWorks: number): Promise<TagCampaign> {
    const res = await api.post(API_ROUTES.admin.tagCampaigns.list, { tagId, targetUniqueWorks });
    return res.data.data as TagCampaign;
  },
  async list(tagId: string): Promise<TagCampaign[]> {
    const res = await api.get(API_ROUTES.admin.tagCampaigns.list, { params: { tagId } });
    return res.data.data as TagCampaign[];
  },
};

export interface TopicWatchListParams {
  targetKind?: TopicBackfillTargetKind;
  targetId?: string;
}

export interface TopicWatchUpsertInput {
  targetKind: TopicBackfillTargetKind;
  targetId: string;
  dailyMaxNewPapers?: number | null;
  backlogTargetPapers?: number;
}

export interface TopicWatchPatch {
  enabled?: boolean;
  dailyMaxNewPapers?: number | null;
  backlogTargetPapers?: number;
}

export const topicWatchesApi = {
  async list(params: TopicWatchListParams = {}): Promise<TopicWatchList> {
    const res = await api.get(API_ROUTES.admin.topicWatches.list, { params });
    return res.data.data as TopicWatchList;
  },
  async upsert(input: TopicWatchUpsertInput): Promise<TopicWatchUpsertResult> {
    const res = await api.post(API_ROUTES.admin.topicWatches.list, input);
    return res.data.data as TopicWatchUpsertResult;
  },
  async update(id: string, patch: TopicWatchPatch): Promise<TopicWatch> {
    const res = await api.patch(API_ROUTES.admin.topicWatches.item(id), patch);
    return res.data.data as TopicWatch;
  },
  async remove(id: string): Promise<void> {
    await api.delete(API_ROUTES.admin.topicWatches.item(id));
  },
  async run(): Promise<{ queued: boolean }> {
    const res = await api.post(API_ROUTES.admin.topicWatches.run);
    return res.data.data as { queued: boolean };
  },
};
