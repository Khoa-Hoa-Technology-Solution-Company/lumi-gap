import { createHash } from "node:crypto";
import type {
  MentorAcademicEvidenceSource,
  MentorAcademicRelevance,
  MentorAcademicRelevanceClass,
} from "@trend/shared-types";

export type MentorTaxonomyNode = {
  id: string;
  level: string;
  name: string;
  labelVi?: string | null;
  parentId: string | null;
  aliases?: string[];
};

export interface ProjectAcademicContext {
  specificTopicIds: string[];
  subfieldIds: string[];
  primarySubfieldIds?: string[];
  primaryFieldIds: string[];
  relatedFieldIds: string[];
}

export interface LecturerAcademicEvidence {
  declaredTopicIds: string[];
  declaredSubfieldIds: string[];
  declaredFieldIds: string[];
  linkedPublicationTopicIds: string[];
}

export interface MentorAcademicCandidate {
  lecturerId: string;
  publicLecturerId: string;
  relevance: MentorAcademicRelevance;
  /** Distinct count of project-declared supportTypes matched by the lecturer. */
  matchedSupportTypeCount?: number;
  /** Distinct count of project-wanted research methods and technical skills matched by the lecturer. */
  matchedMethodSkillCount?: number;
  remainingSlots: number | null;
  capacityVisible: boolean;
}

const relevanceOrder: Record<MentorAcademicRelevanceClass, number> = {
  DIRECTLY_RELATED: 3,
  CLOSELY_RELATED: 2,
  SAME_FIELD: 1,
  INSUFFICIENT_EVIDENCE: 0,
};

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function intersection(left: string[], right: string[]): string[] {
  const rightSet = new Set(right);
  return unique(left).filter(value => rightSet.has(value)).sort();
}

function mapNodes(ids: string[], nodes: ReadonlyMap<string, MentorTaxonomyNode>) {
  return unique(ids)
    .map(id => nodes.get(id))
    .filter((node): node is MentorTaxonomyNode => Boolean(node))
    .map(node => ({ id: node.id, name: node.name }));
}

export function classifyMentorAcademicRelevance(
  project: ProjectAcademicContext,
  lecturer: LecturerAcademicEvidence,
  taxonomyNodes: ReadonlyMap<string, MentorTaxonomyNode>,
  eligibleForSuggestion: boolean,
): MentorAcademicRelevance {
  const projectTopics = unique(project.specificTopicIds).filter(id => taxonomyNodes.get(id)?.level === "topic");
  const declaredTopics = unique(lecturer.declaredTopicIds).filter(id => taxonomyNodes.get(id)?.level === "topic");
  const linkedPublicationTopics = unique(lecturer.linkedPublicationTopicIds).filter(id => taxonomyNodes.get(id)?.level === "topic");
  const profileTopicMatches = intersection(projectTopics, declaredTopics);
  const publicationTopicMatches = intersection(projectTopics, linkedPublicationTopics);
  const directTopicIds = unique([...profileTopicMatches, ...publicationTopicMatches]).sort();

  if (directTopicIds.length) {
    const matchedTopics = directTopicIds.map(id => ({
      id,
      name: taxonomyNodes.get(id)!.name,
      sources: [
        ...(profileTopicMatches.includes(id) ? ["PROFILE_DECLARATION" as const] : []),
        ...(publicationTopicMatches.includes(id) ? ["LINKED_PUBLICATION" as const] : []),
      ] satisfies MentorAcademicEvidenceSource[],
    }));
    return {
      relevanceClass: "DIRECTLY_RELATED",
      reasonCodes: [
        ...(profileTopicMatches.length ? ["DIRECT_PROFILE_TOPIC" as const] : []),
        ...(publicationTopicMatches.length ? ["DIRECT_LINKED_PUBLICATION_TOPIC" as const] : []),
      ],
      matchedTopics,
      matchedSubfields: [],
      matchedFields: [],
      eligibleForSuggestion,
    };
  }

  const projectSubfields = unique(project.subfieldIds).filter(id => taxonomyNodes.get(id)?.level === "subfield");
  const declaredSubfields = unique(lecturer.declaredSubfieldIds).filter(id => taxonomyNodes.get(id)?.level === "subfield");
  const sharedSubfields = intersection(projectSubfields, declaredSubfields);
  const topicSubfieldMatches = projectTopics.filter(topicId => {
    const parentId = taxonomyNodes.get(topicId)?.parentId;
    return Boolean(parentId && declaredSubfields.includes(parentId));
  });

  if (sharedSubfields.length || topicSubfieldMatches.length) {
    const closeTopicIds = unique(topicSubfieldMatches).sort();
    const primarySubfieldSet = new Set(project.primarySubfieldIds ?? []);
    const matchedSubfieldIds = sharedSubfields.length
      ? [...sharedSubfields].sort((a, b) => Number(primarySubfieldSet.has(b)) - Number(primarySubfieldSet.has(a)) || a.localeCompare(b))
      : declaredSubfields.filter(id => closeTopicIds.some(topicId => taxonomyNodes.get(topicId)?.parentId === id));
    const hasPrimarySubfield = matchedSubfieldIds.some(id => primarySubfieldSet.has(id));
    return {
      relevanceClass: "CLOSELY_RELATED",
      reasonCodes: [
        ...(hasPrimarySubfield ? ["PRIMARY_FIELD_MATCH" as const] : []),
        ...(sharedSubfields.length ? ["SHARED_SUBFIELD" as const] : []),
        ...(closeTopicIds.length ? ["PROJECT_TOPIC_IN_DECLARED_SUBFIELD" as const] : []),
      ],
      matchedTopics: closeTopicIds.map(id => ({
        id,
        name: taxonomyNodes.get(id)!.name,
        sources: ["PROFILE_DECLARATION"],
      })),
      matchedSubfields: mapNodes(matchedSubfieldIds, taxonomyNodes),
      matchedFields: [],
      eligibleForSuggestion,
    };
  }

  const declaredFields = unique(lecturer.declaredFieldIds).filter(id => taxonomyNodes.get(id)?.level === "field");
  const primaryFieldMatches = intersection(project.primaryFieldIds, declaredFields);
  const relatedFieldMatches = intersection(project.relatedFieldIds, declaredFields);
  const fieldMatches = primaryFieldMatches.length ? primaryFieldMatches : relatedFieldMatches;

  if (fieldMatches.length) {
    const isPrimary = primaryFieldMatches.length > 0;
    return {
      relevanceClass: "SAME_FIELD",
      reasonCodes: [isPrimary ? "PRIMARY_FIELD_MATCH" : "RELATED_FIELD_MATCH"],
      matchedTopics: [],
      matchedSubfields: [],
      matchedFields: mapNodes(fieldMatches, taxonomyNodes).map(field => ({
        ...field,
        matchType: isPrimary ? "PRIMARY_FIELD_MATCH" as const : "RELATED_FIELD_MATCH" as const,
      })),
      eligibleForSuggestion,
    };
  }

  return {
    relevanceClass: "INSUFFICIENT_EVIDENCE",
    reasonCodes: ["NO_SUPPORTED_RELATIONSHIP"],
    matchedTopics: [],
    matchedSubfields: [],
    matchedFields: [],
    eligibleForSuggestion,
  };
}

function baseRankKey(candidate: MentorAcademicCandidate): string {
  const relevance = candidate.relevance;
  const primaryRank = relevance.reasonCodes.includes("PRIMARY_FIELD_MATCH") ? 1 : 0;
  const linkedPublicationRank = relevance.relevanceClass === "DIRECTLY_RELATED" &&
      relevance.matchedTopics.some(topic => topic.sources.includes("LINKED_PUBLICATION"))
    ? 1
    : 0;
  return [
    relevanceOrder[relevance.relevanceClass],
    primaryRank,
    linkedPublicationRank,
    new Set(relevance.matchedTopics.map(topic => topic.id)).size,
    new Set(relevance.matchedSubfields.map(subfield => subfield.id)).size,
    Math.max(0, candidate.matchedSupportTypeCount ?? 0),
    Math.max(0, candidate.matchedMethodSkillCount ?? 0),
  ].join(":");
}

function compareBaseRank(a: MentorAcademicCandidate, b: MentorAcademicCandidate): number {
  const aRelevance = relevanceOrder[a.relevance.relevanceClass];
  const bRelevance = relevanceOrder[b.relevance.relevanceClass];
  if (aRelevance !== bRelevance) return bRelevance - aRelevance;

  const aPrimary = a.relevance.reasonCodes.includes("PRIMARY_FIELD_MATCH") ? 1 : 0;
  const bPrimary = b.relevance.reasonCodes.includes("PRIMARY_FIELD_MATCH") ? 1 : 0;
  if (aPrimary !== bPrimary) return bPrimary - aPrimary;

  const aLinked = a.relevance.relevanceClass === "DIRECTLY_RELATED" &&
    a.relevance.matchedTopics.some(topic => topic.sources.includes("LINKED_PUBLICATION")) ? 1 : 0;
  const bLinked = b.relevance.relevanceClass === "DIRECTLY_RELATED" &&
    b.relevance.matchedTopics.some(topic => topic.sources.includes("LINKED_PUBLICATION")) ? 1 : 0;
  if (aLinked !== bLinked) return bLinked - aLinked;

  const aTopicCount = new Set(a.relevance.matchedTopics.map(topic => topic.id)).size;
  const bTopicCount = new Set(b.relevance.matchedTopics.map(topic => topic.id)).size;
  if (aTopicCount !== bTopicCount) return bTopicCount - aTopicCount;

  const aSubfieldCount = new Set(a.relevance.matchedSubfields.map(subfield => subfield.id)).size;
  const bSubfieldCount = new Set(b.relevance.matchedSubfields.map(subfield => subfield.id)).size;
  if (aSubfieldCount !== bSubfieldCount) return bSubfieldCount - aSubfieldCount;

  const aSupportCount = Math.max(0, a.matchedSupportTypeCount ?? 0);
  const bSupportCount = Math.max(0, b.matchedSupportTypeCount ?? 0);
  if (aSupportCount !== bSupportCount) return bSupportCount - aSupportCount;

  const aMethodSkillCount = Math.max(0, a.matchedMethodSkillCount ?? 0);
  const bMethodSkillCount = Math.max(0, b.matchedMethodSkillCount ?? 0);
  return bMethodSkillCount - aMethodSkillCount;
}

function stableHash(projectId: string, lecturerId: string): string {
  return createHash("sha256").update(projectId + ":" + lecturerId, "utf8").digest("hex");
}

function compareStableHash(projectId: string, a: MentorAcademicCandidate, b: MentorAcademicCandidate): number {
  const aHash = stableHash(projectId, a.lecturerId);
  const bHash = stableHash(projectId, b.lecturerId);
  return aHash.localeCompare(bHash)
    || a.lecturerId.localeCompare(b.lecturerId)
    || a.publicLecturerId.localeCompare(b.publicLecturerId);
}

/** Sorts base-key cohorts as a whole so nullable capacity never makes a pairwise comparator non-transitive. */
export function rankMentorAcademicCandidates<T extends MentorAcademicCandidate>(
  projectId: string,
  candidates: T[],
): T[] {
  const baseSorted = [...candidates].sort(compareBaseRank);
  const ranked: T[] = [];

  for (let start = 0; start < baseSorted.length;) {
    const key = baseRankKey(baseSorted[start]!);
    let end = start + 1;
    while (end < baseSorted.length && baseRankKey(baseSorted[end]!) === key) end += 1;
    const cohort = baseSorted.slice(start, end);
    const capacityComparable = cohort.every(candidate =>
      candidate.capacityVisible && candidate.remainingSlots !== null,
    );
    cohort.sort((a, b) => {
      if (capacityComparable && a.remainingSlots !== b.remainingSlots) {
        return (b.remainingSlots ?? 0) - (a.remainingSlots ?? 0);
      }
      return compareStableHash(projectId, a, b);
    });
    ranked.push(...cohort);
    start = end;
  }

  return ranked;
}
