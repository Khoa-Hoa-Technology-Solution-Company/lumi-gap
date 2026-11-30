import type { ISODateString } from "./common.js";

/** OpenAlex taxonomy levels, broadest first. */
export type TaxonomyLevel = "domain" | "field" | "subfield" | "topic";

export type TaxonomyNodeStatus = "active" | "hidden";

/** One node of the OpenAlex taxonomy tree (domain > field > subfield > topic). */
export interface TaxonomyNode {
  id: string;
  level: TaxonomyLevel;
  name: string;
  description: string | null;
  /** Short OpenAlex id, unique within a level (e.g. "T10028" or "17"). */
  openalexId: string | null;
  parentId: string | null;
  aliases: string[];
  /** Works in the whole of OpenAlex. */
  worksCount: number;
  /** Local papers classified under this node. */
  paperCount: number;
  status: TaxonomyNodeStatus;
  childCount: number;
  syncedAt: ISODateString | null;
}

export interface TaxonomyNodeDetail extends TaxonomyNode {
  /** Root first: domain, field, subfield... down to the parent of this node. */
  ancestors: TaxonomyNode[];
  /** Direct children, top 50 by local paper count. */
  children: TaxonomyNode[];
  openalexKeywords: string[];
}

export type KeywordStatus = "active" | "hidden" | "merged";

export interface CatalogKeyword {
  id: string;
  keywordName: string;
  normalizedName: string;
  aliases: string[];
  status: KeywordStatus;
  mergedIntoId: string | null;
  paperCount: number;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export type TagStatus = "active" | "archived";

export interface Tag {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: TagStatus;
  color: string | null;
  paperCount: number;
  ruleCount: number;
  createdById: string | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export type TagRuleKind = "topic" | "keyword";
export type TagRuleEffect = "include" | "exclude";

/** What a rule points at, resolved for display. */
export interface TagRuleTarget {
  id: string;
  name: string;
  /** Taxonomy level for topic rules; absent for keyword rules. */
  level?: TaxonomyLevel;
}

export interface TagRule {
  id: string;
  tagId: string;
  ruleKind: TagRuleKind;
  effect: TagRuleEffect;
  researchTopicId: string | null;
  keywordId: string | null;
  target: TagRuleTarget | null;
  createdAt: ISODateString;
}

export interface TagDetail extends Tag {
  rules: TagRule[];
}

export type TagRuleInput =
  | { ruleKind: "topic"; researchTopicId: string; effect?: TagRuleEffect }
  | { ruleKind: "keyword"; keywordId: string; effect?: TagRuleEffect };

export interface TagPreview {
  matchedPapers: number;
  /** Up to 10 matches, most cited first. */
  sample: Array<{ id: string; title: string; publicationYear: number }>;
}

/** How a paper got into a tag. `blocked` = an admin took it out; automatic tagging leaves it out. */
export type PaperTagSource = "rule" | "embedding" | "manual" | "blocked";

export interface TaggedPaper {
  paperId: string;
  title: string;
  publicationYear: number;
  citationCount: number;
  source: PaperTagSource;
  /** Cosine similarity to the tag centroid for `embedding` rows; null otherwise. */
  confidence: number | null;
  taggedAt: ISODateString;
}

/** Outcome of applying one tag's rules (and embedding expansion) to the corpus. */
export interface TagApplyResult {
  tagId: string;
  ruleTagged: number;
  embeddingTagged: number;
  manual: number;
  blocked: number;
  /** Active papers now carrying the tag (rule + embedding + manual). */
  paperCount: number;
  /** Why embedding expansion did not run, when it did not (disabled, too few seed papers with embeddings). */
  embeddingSkippedReason: string | null;
}

/** 202 body of the apply endpoints: the work runs in the tagging worker. */
export interface TagApplyJob {
  jobId: string;
  tagId: string | null;
}

export type TopicBackfillTargetKind = "topic" | "subfield" | "keyword" | "tag";
export type TopicBackfillState = "queued" | "running" | "completed" | "failed";
/** admin: started from the catalogue. search: a signed-in user asked from a thin search result. */
export type TopicBackfillTrigger = "admin" | "search";

/** One on-demand OpenAlex import for a catalogue entry. */
export interface TopicBackfillRun {
  id: string;
  targetKind: TopicBackfillTargetKind;
  targetId: string;
  targetName: string;
  state: TopicBackfillState;
  trigger: TopicBackfillTrigger;
  /** Budget: the run stops after importing this many new papers. */
  maxNewPapers: number;
  /** Local papers under the entry when the run was requested. */
  paperCountBefore: number;
  fetchedCount: number;
  /** New papers imported so far. */
  insertedCount: number;
  /** Works already in the corpus, left untouched. */
  skippedCount: number;
  rejectedCount: number;
  pagesFetched: number;
  /** Admin responses only; always null for other users. */
  errorMessage: string | null;
  startedAt: ISODateString | null;
  finishedAt: ISODateString | null;
  createdAt: ISODateString;
}

/** Body of the request endpoints. */
export interface TopicBackfillRequestResult {
  run: TopicBackfillRun;
  /** False when the request attached to a live run, or (search only) a run finished within the cooldown. */
  created: boolean;
}

/** What the admin sync page may offer. GET /admin/sync/options. */
export interface SyncOptions {
  /** Sync by free search text (debug only, SYNC_FREE_TEXT_ENABLED). Off means imports go through the catalogue. */
  freeTextSyncEnabled: boolean;
}

/** backlog: reading the entry's older works, a little each day. tracking: following newly published works. */
export type TopicWatchPhase = "backlog" | "tracking";

/** A catalogue entry the daily OpenAlex job keeps following. */
export interface TopicWatch {
  id: string;
  targetKind: TopicBackfillTargetKind;
  targetId: string;
  targetName: string;
  enabled: boolean;
  phase: TopicWatchPhase;
  /** This entry's own daily cap on new papers; null means only the shared daily budget applies. */
  dailyMaxNewPapers: number | null;
  /** New papers to import before moving on to tracking. */
  backlogTargetPapers: number;
  backlogInserted: number;
  insertedToday: number;
  totalInserted: number;
  /** Works read that the corpus already had. */
  totalSkipped: number;
  /** Day (YYYY-MM-DD) the entry was last fully caught up with new works; null before the first time. */
  lastWindowCompletedOn: string | null;
  lastRunAt: ISODateString | null;
  lastError: string | null;
  createdAt: ISODateString;
}

export interface TopicWatchList {
  watches: TopicWatch[];
  /** New papers the daily job may import across all entries. */
  dailyBudget: number;
  usedToday: number;
}

export interface TopicWatchUpsertResult {
  watch: TopicWatch;
  created: boolean;
}

/** A planned OpenAlex campaign that samples one tag's works. Start, pause and cancel live on the pipeline page. */
export interface TagCampaign {
  id: string;
  campaignKey: string;
  /** planned | running | paused | completed | cancelled | failed */
  state: string;
  targetUniqueWorks: number;
  /** Works stored so far, counting those already in the corpus. */
  uniqueWorks: number;
  plannedPartitions: number;
  completedPartitions: number;
  createdAt: ISODateString;
  startedAt: ISODateString | null;
  completedAt: ISODateString | null;
}

/** One OpenAlex request a campaign would sample from. */
export interface TagCampaignQuery {
  filterExpression: string;
  /** Works in OpenAlex matching the filter. */
  population: number;
}

/** What a campaign from this tag would draw on. Planning it creates nothing and downloads no works. */
export interface TagCampaignPreflight {
  tag: { id: string; name: string; paperCount: number };
  planningAsOf: ISODateString;
  queries: TagCampaignQuery[];
  /** Sum over the queries: an upper bound, because one work can match several of them. */
  population: number;
  /** Include rules on keywords that get no query: hidden keywords, or past the per-tag limit. */
  keywordRulesSkipped: number;
  /** Exclude rules OpenAlex cannot apply: such works may be imported, and are then left untagged. */
  excludeRuleCount: number;
  maxTarget: number;
  openAlexKeyConfigured: boolean;
  ingestWorkerOnline: boolean;
  /** Active papers still waiting for an embedding, and how many get one per nightly run. */
  embeddingBacklog: { pendingPapers: number; papersPerDay: number };
  /** Blocks planning another campaign until it finishes or is cancelled. */
  liveCampaign: TagCampaign | null;
}

/** State of the taxonomy catalogue loaded from OpenAlex. */
export interface TaxonomySyncStatus {
  /** False on a new database: there are no topics to follow or tag yet. */
  loaded: boolean;
  running: boolean;
  lastSyncedAt: ISODateString | null;
  /** Why the latest load failed, when no load has succeeded since. */
  lastError: string | null;
}

export interface TaxonomyStats {
  /** Active papers. */
  papers: number;
  /** Active papers with at least one classified topic. */
  withTopic: number;
  /** Active papers with at least one catalogue keyword. */
  withKeyword: number;
  nodesByLevel: Record<TaxonomyLevel, number>;
  keywords: { active: number; merged: number; hidden: number };
  tags: { active: number; archived: number };
  topDomains: Array<{ id: string; name: string; paperCount: number }>;
  topTopics: Array<{ id: string; name: string; paperCount: number }>;
}

/** Why one taxonomy node got no tag in POST /admin/tags/from-taxonomy. */
export type TagFromTaxonomySkipReason = "NOT_FOUND" | "ALREADY_COVERED" | "SLUG_TAKEN";

/** Body of POST /admin/tags/from-taxonomy: one tag per selected node, each with one include rule. */
export interface TagFromTaxonomyResult {
  created: Tag[];
  skipped: Array<{ nodeId: string; name: string | null; reason: TagFromTaxonomySkipReason; tagId?: string }>;
}

export type TagSuggestionKind = "topic" | "subfield" | "keyword";
export type TagSuggestionStatus = "pending" | "accepted" | "dismissed";

/**
 * A candidate tag found by the tagging worker: a taxonomy node or keyword with many local papers that no active tag
 * covers. It changes nothing until an admin accepts it or merges it into an existing tag.
 */
export interface TagSuggestion {
  id: string;
  kind: TagSuggestionKind;
  /** The taxonomy node (topic, subfield) or keyword the tag would include. */
  targetId: string;
  name: string;
  status: TagSuggestionStatus;
  /** Active in-scope papers under the target. */
  paperCount: number;
  /** Of those, papers that no active tag carries. */
  uncoveredCount: number;
  /** Papers published in the last two calendar years, and in the two years before. */
  recentCount: number;
  priorCount: number;
  /** (recent - prior) / max(prior, 1); 1.8 means +180%. */
  growthRate: number;
  score: number;
  /** Active tag that already holds the most of the target's papers, and the share it holds (0..1). */
  overlapTag: { id: string; name: string } | null;
  overlapShare: number | null;
  createdTagId: string | null;
  decidedAt: ISODateString | null;
  updatedAt: ISODateString;
}

export interface TagSuggestionList {
  suggestions: TagSuggestion[];
  /** When the generator last wrote the queue; null before its first run. */
  generatedAt: ISODateString | null;
  /** The settings the generator ran with (TAG_SUGGEST_*). */
  settings: { fieldIds: string[]; minPapers: number; max: number };
}

/** Why a tag cannot be deleted permanently right now. */
export type TagDeleteBlocker = "NOT_ARCHIVED" | "LIVE_CAMPAIGN" | "LIVE_BACKFILL";

/**
 * What permanently deleting a tag would remove or change. GET /admin/tags/:id/delete-impact.
 * Deleting is only allowed for an archived tag with no blockers; archiving stays the reversible option.
 */
export interface TagDeleteImpact {
  tag: { id: string; name: string; slug: string; status: TagStatus };
  /** Rows removed from paper_tags, by source (blocked rows included). */
  papers: { rule: number; embedding: number; manual: number; blocked: number };
  rules: number;
  /** Ingest campaigns planned from this tag; finished ones only lose the link. */
  campaigns: { live: number; total: number };
  /** Daily topic watches following this tag; deleted with it. */
  watches: { enabled: number; total: number };
  /** On-demand OpenAlex imports for this tag; finished ones are deleted with it. */
  backfillRuns: { live: number; total: number };
  /** Accepted suggestions that created or were merged into this tag; they go back to pending. */
  suggestions: number;
  blockers: TagDeleteBlocker[];
  canDelete: boolean;
}

export interface TagDeleteResult {
  id: string;
  name: string;
  removedPaperTags: number;
  removedWatches: number;
  removedBackfillRuns: number;
  reopenedSuggestions: number;
}
