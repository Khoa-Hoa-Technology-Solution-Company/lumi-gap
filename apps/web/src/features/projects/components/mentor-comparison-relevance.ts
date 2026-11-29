import { normalizeResearchTerm, normalizeTechnicalSkill, TECHNICAL_SKILLS } from "@trend/shared-types";
import type { AvailableMentor, MentorEvidenceItem, MentorNeedCoverageItem } from "@trend/shared-types";
import { isKnownResearchMethodTerm } from "@/features/academic-profile/utils/expertise-normalization";

export type RelevanceKind = "declared" | "academic" | "confirmed" | "unresolved";
export interface ComparisonTerm {
  text: string;
  origins: string[];
  relevance?: { kind: RelevanceKind; needIds: string[]; needTitles: string[]; sources: string[] };
}
export type ExpertiseBucket = "areas" | "specializations" | "skills" | "tools" | "methods" | "interests";

/** Exact catalogue aliases only. Never fuzzy-match a name, paper title or keyword substring. */
export function comparisonTermKey(value: string): string {
  const normalized = normalizeResearchTerm(value);
  if (normalized === "systematic literature review") return "systematic-review";
  if (normalized === "meta analysis") return "meta-analysis";
  return normalizeTechnicalSkill(normalized);
}

export function uniqueComparisonTerms(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter(value => {
    const key = comparisonTermKey(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function linkedNeedEvidence(mentor: AvailableMentor, need: MentorNeedCoverageItem): MentorEvidenceItem[] {
  return (mentor.recommendationEvidence ?? []).filter(e =>
    e.relatedNeedIds.includes(need.needId) || need.evidenceIds.includes(e.id));
}

/** A term must occur as a complete structured declaration, not merely inside prose. */
function containsDeclaredTerm(evidence: MentorEvidenceItem, term: string): boolean {
  const parts = [evidence.label, ...evidence.detail.split(/[,;·|\n]/)];
  return parts.some(part => comparisonTermKey(part) === comparisonTermKey(term));
}

export function comparisonTermRelevance(mentor: AvailableMentor, term: string): ComparisonTerm["relevance"] {
  const matches: Array<{ kind: RelevanceKind; need: MentorNeedCoverageItem; source: string }> = [];
  for (const need of mentor.recommendation?.needs ?? []) {
    for (const evidence of linkedNeedEvidence(mentor, need)) {
      // Publication titles are not a basis for declaring a profile term relevant.
      if (!containsDeclaredTerm(evidence, term)) continue;
      if (evidence.source === "LECTURER_CONFIRMED_SCOPE" && need.relationship === "LECTURER_CONFIRMED") {
        matches.push({ kind: "confirmed", need, source: evidence.source });
      } else if (["PROFILE_DECLARATION", "MENTORING_PREFERENCE", "APPLICATION_DECLARATION"].includes(evidence.source)) {
        matches.push({ kind: ["NEEDS_DISCUSSION", "INSUFFICIENT_INFORMATION"].includes(need.relationship) ? "unresolved" : "declared", need, source: evidence.source });
      }
    }
  }
  const order: RelevanceKind[] = ["confirmed", "declared", "unresolved"];
  const kind = order.find(item => matches.some(m => m.kind === item));
  if (!kind) return undefined;
  return {
    kind, needIds: [...new Set(matches.map(m => m.need.needId))],
    needTitles: [...new Set(matches.map(m => m.need.needTitle))], sources: [...new Set(matches.map(m => m.source))],
  };
}

/** Correct legacy placement for known methods/tools while retaining each original field. */
export function classifyComparisonExpertise(mentor: AvailableMentor): Record<ExpertiseBucket, ComparisonTerm[]> {
  const result: Record<ExpertiseBucket, ComparisonTerm[]> = { areas: [], specializations: [], skills: [], tools: [], methods: [], interests: [] };
  const fields = [
    ["areas", "expertiseAreas"], ["specializations", "researchSpecializations"], ["skills", "skills"],
    ["methods", "researchMethods"], ["interests", "researchInterests"],
  ] as const;
  const entries = new Map<string, { bucket: ExpertiseBucket; term: ComparisonTerm }>();
  for (const [originalBucket, field] of fields) for (const raw of mentor[field] ?? []) {
    const text = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (!text) continue;
    const key = comparisonTermKey(text);
    const skill = TECHNICAL_SKILLS.find(s => s.id === key);
    const tool = skill && ["LANGUAGE", "LIBRARY", "TOOL"].includes(skill.kind);
    const method = isKnownResearchMethodTerm(text) || ["statistics", "qualitative-analysis", "systematic-review", "experimental-design"].includes(key);
    const bucket: ExpertiseBucket = tool ? "tools" : method ? "methods" : originalBucket;
    const entryKey = `${bucket}:${key}`;
    const existing = entries.get(entryKey);
    if (existing) {
      if (!existing.term.origins.includes(field)) existing.term.origins.push(field);
      continue;
    }
    entries.set(entryKey, { bucket, term: { text, origins: [field], relevance: comparisonTermRelevance(mentor, text) } });
  }
  for (const entry of entries.values()) result[entry.bucket].push(entry.term);
  return result;
}

export function relevanceLabel(kind: RelevanceKind, isVi: boolean): string {
  const labels: Record<RelevanceKind, [string, string]> = {
    declared: ["Khai báo liên quan", "Relevant declaration"], academic: ["Công trình liên quan", "Related academic evidence"],
    confirmed: ["Hỗ trợ đã xác nhận", "Confirmed support"], unresolved: ["Cần xác nhận", "Needs confirmation"],
  };
  return labels[kind][isVi ? 0 : 1];
}

export function comparisonOriginLabel(origin: string, isVi: boolean): string {
  const fields: Record<string, [string, string]> = {
    expertiseAreas: ["Lĩnh vực trên hồ sơ", "Profile research areas"], researchSpecializations: ["Chuyên môn chuyên sâu trên hồ sơ", "Profile specializations"],
    skills: ["Kỹ năng trên hồ sơ", "Profile skills"], researchMethods: ["Phương pháp trên hồ sơ", "Profile research methods"],
    researchInterests: ["Hướng quan tâm trên hồ sơ", "Profile research interests"],
  };
  return fields[origin]?.[isVi ? 0 : 1] ?? origin;
}

export function materialNeedKind(need: MentorNeedCoverageItem): RelevanceKind {
  if (need.relationship === "LECTURER_CONFIRMED") return "confirmed";
  if (need.relationship === "RELATED_EVIDENCE") return "academic";
  if (need.relationship === "DECLARED_SUPPORT") return "declared";
  return "unresolved";
}
