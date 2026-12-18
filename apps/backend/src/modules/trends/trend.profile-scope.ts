import { normalizeResearchTerm, type TrendPersonalGroup, type TrendPersonalScope } from "@trend/shared-types";
import { getPrisma } from "../../infrastructure/database/prisma.js";
import { logger } from "../../infrastructure/logger.js";
import { readResearchClassification } from "../taxonomy/research-classification.service.js";
import { PROFILE_AREA_RULES, PROFILE_COMMON_RULES, PROFILE_INTEREST_RULES, SUBFIELD_NOISE_TOPIC_IDS, type ProfileTopicRule } from "./trend.profile-map.js";
import { itScopeTopics, type ScopeTopic } from "./trend.scope.js";
import { findUserId } from "./trend.service.js";

/** With fewer topics than this the list is too short to read a trend from: the whole scope is shown instead. */
export const MIN_PERSONAL_TOPICS = 5;

export interface ProfileResearchTerms {
  areas: string[];
  interests: string[];
  specializations: string[];
  /** Free text: matched by exact topic name only, and never reported as unmatched. */
  keywords: string[];
  /** Catalogue entries the user picked (not their ancestors). */
  nodes: Array<{ level: string; name: string; externalId: string | null }>;
}

const RULES = new Map<string, ProfileTopicRule>(
  [...PROFILE_AREA_RULES, ...PROFILE_INTEREST_RULES, ...PROFILE_COMMON_RULES].flatMap((rule) => rule.names.map((name) => [normalizeResearchTerm(name), rule] as const)),
);

/** Pure. The scope topics a profile stands for; see the rules in the mapping document. */
export function resolvePersonalTopics(profile: ProfileResearchTerms, scopeTopics: readonly ScopeTopic[]): TrendPersonalScope {
  const inScope = new Set(scopeTopics.map((topic) => topic.id));
  const bySubfield = (subfieldId: string | undefined) =>
    scopeTopics.filter((topic) => topic.taxonomy.subfieldId === subfieldId && !SUBFIELD_NOISE_TOPIC_IDS.has(topic.id)).map((topic) => topic.id);
  const topicByName = new Map(scopeTopics.map((topic) => [normalizeResearchTerm(topic.name), topic.id]));
  const subfieldByName = new Map(scopeTopics.flatMap(({ taxonomy }) => (taxonomy.subfieldName && taxonomy.subfieldId ? [[normalizeResearchTerm(taxonomy.subfieldName), taxonomy.subfieldId] as const] : [])));

  const applyRule = (rule: ProfileTopicRule) => [...(rule.subfieldIds ?? []).flatMap(bySubfield), ...(rule.topicIds ?? []).filter((id) => inScope.has(id))];
  /** A curated rule wins; otherwise the term must be the exact name of a topic or subfield of the scope. */
  const byName = (name: string): { ids: string[]; broad: boolean } => {
    const term = normalizeResearchTerm(name);
    const rule = RULES.get(term);
    if (rule) return { ids: applyRule(rule), broad: rule.broad === true };
    const topicId = topicByName.get(term);
    return { ids: topicId ? [topicId] : bySubfield(subfieldByName.get(term) ?? "none"), broad: false };
  };

  const seen = new Set<string>();
  const unmatched: string[] = [];
  const specific: Array<{ name: string; ids: string[] }> = [];
  const broad: Array<{ name: string; ids: string[] }> = [];
  const add = (name: string, found: { ids: string[]; broad: boolean }, report = true) => {
    const term = normalizeResearchTerm(name);
    if (!term || seen.has(term)) return;
    if (found.ids.length === 0) {
      if (!report) return;
      unmatched.push(name.trim());
    } else (found.broad ? broad : specific).push({ name: name.trim(), ids: found.ids });
    seen.add(term);
  };

  for (const name of [...profile.areas, ...profile.interests, ...profile.specializations]) add(name, byName(name));
  for (const node of profile.nodes) {
    const id = node.externalId?.toUpperCase() ?? "";
    if (node.level === "topic") add(node.name, { ids: inScope.has(id) ? [id] : [], broad: false });
    else if (node.level === "subfield") add(node.name, { ids: bySubfield(id), broad: false });
    else add(node.name, byName(node.name));
  }
  for (const name of profile.keywords) {
    const id = topicByName.get(normalizeResearchTerm(name));
    add(name, { ids: id ? [id] : [], broad: false }, false);
  }

  if (specific.length + broad.length + unmatched.length === 0) return emptyScope("no_profile");
  const collect = (groups: typeof specific) => [...new Set(groups.flatMap((group) => group.ids))].sort();
  let used = specific;
  let topicIds = collect(used);
  if (topicIds.length < MIN_PERSONAL_TOPICS && broad.length > 0) {
    used = [...broad, ...specific];
    topicIds = collect(used);
  }
  const fields = used.map((group) => group.name);
  if (topicIds.length < MIN_PERSONAL_TOPICS) return { status: "too_few", fields, groups: [], unmatched, topicIds: [] };
  const groups: TrendPersonalGroup[] = used.map((group) => ({ name: group.name, topicIds: [...new Set(group.ids)].sort() }));
  return { status: "matched", fields, groups, unmatched, topicIds };
}

function emptyScope(status: TrendPersonalScope["status"]): TrendPersonalScope {
  return { status, fields: [], groups: [], unmatched: [], topicIds: [] };
}

async function loadProfile(subject: string): Promise<ProfileResearchTerms | null> {
  const userId = await findUserId(subject);
  if (!userId) return null;
  const prisma = getPrisma();
  const [user, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { researchInterests: true } }),
    prisma.academicProfile.findUnique({ where: { userId }, select: { expertiseAreas: true, researchSpecializations: true, researchKeywords: true, researchClassification: true } }),
  ]);
  const classification = readResearchClassification(profile?.researchClassification);
  const picked = new Set(classification?.nodeIds ?? []);
  return {
    areas: profile?.expertiseAreas ?? [],
    interests: user?.researchInterests ?? [],
    specializations: profile?.researchSpecializations ?? [],
    keywords: profile?.researchKeywords ?? [],
    nodes: (classification?.nodes ?? []).filter((node) => picked.has(node.id)).map(({ level, name, externalId }) => ({ level, name, externalId })),
  };
}

/** The "my fields" scope of the caller. Only `matched` narrows a list; every other status shows the whole IT scope. */
export async function getPersonalScope(subject: string | undefined): Promise<TrendPersonalScope> {
  if (!subject) return emptyScope("anonymous");
  const profile = await loadProfile(subject);
  if (!profile) return emptyScope("no_profile");
  let scopeTopics: ScopeTopic[];
  try {
    scopeTopics = await itScopeTopics();
  } catch (err) {
    logger.warn({ err }, "personal trends: scope topics unavailable; showing the whole scope");
    return emptyScope("unavailable");
  }
  return resolvePersonalTopics(profile, scopeTopics);
}
