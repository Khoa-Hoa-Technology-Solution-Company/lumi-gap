import type { AvailableMentor, LecturerMatchEvidence, MentorEvidenceItem } from "@trend/shared-types";
import { classifyComparisonExpertise, comparisonTermKey, type ComparisonTerm } from "./mentor-comparison-relevance";
import { groupAssessmentEvidence } from "./mentor-assessment-evidence";
import { buildMentorAssessment } from "./mentor-assessment-model";

/** Fresh authorized declarations supersede the discovery snapshot, including empty fields. */
export function assessmentMentor(mentor: AvailableMentor, detail?: LecturerMatchEvidence): AvailableMentor {
  const hidden = detail?.profileVisible === false;
  return { ...mentor, verifiedLecturer: detail?.verifiedLecturer ?? mentor.verifiedLecturer, ...(hidden ? { expertiseAreas: [], researchSpecializations: [], researchInterests: [], researchMethods: [], skills: [], researchKeywords: [] } : detail?.profile), recommendationEvidence: detail?.evidenceItems ?? mentor.recommendationEvidence, recommendation: detail?.recommendation ?? mentor.recommendation };
}

export function assessmentProfileSections(mentor: AvailableMentor) {
  const buckets = classifyComparisonExpertise(mentor);
  const sections = [
    { id: "expertise", title: ["Chuyên môn và chuyên ngành", "Expertise and specializations"], terms: [...buckets.areas, ...buckets.specializations] },
    { id: "interests", title: ["Hướng nghiên cứu và chủ đề quan tâm", "Research directions and interests"], terms: [...buckets.interests, ...(mentor.researchKeywords ?? []).map(text => ({ text, origins: ["researchKeywords"] }))] },
    { id: "methods", title: ["Phương pháp nghiên cứu và kỹ năng", "Research methods and skills"], terms: [...buckets.methods, ...buckets.skills, ...buckets.tools] },
  ];
  // Prefer the canonical method classification when a term is also a generic interest/field.
  const methodKeys = new Set([...buckets.methods, ...buckets.skills, ...buckets.tools].map(term => comparisonTermKey(term.text)));
  const all = new Map<string, ComparisonTerm>();
  for (const section of sections) for (const term of section.terms) {
    const key = comparisonTermKey(term.text), existing = all.get(key);
    if (existing) existing.origins = [...new Set([...existing.origins, ...term.origins])];
    else all.set(key, { ...term, origins: [...term.origins] });
  }
  const seen = new Set<string>();
  return sections.map(section => ({ ...section, terms: section.terms.flatMap(term => {
    const key = comparisonTermKey(term.text);
    if (seen.has(key) || section.id !== "methods" && methodKeys.has(key)) return [];
    seen.add(key); return [all.get(key)!];
  }) }));
}

export function assessmentPublications(mentor: AvailableMentor, detail?: LecturerMatchEvidence) {
  const publications: LecturerMatchEvidence["publications"] = detail?.publications ?? (mentor.representativePublications ?? []).map(pub => ({ ...pub, source: pub.source ?? "", attribution: pub.attributionStatus, matchedTerms: [], relatedNeedIds: pub.relatedNeedIds }));
  const seen = new Set<string>();
  return publications.filter(pub => {
    const key = JSON.stringify([pub.paperId ?? comparisonTermKey(pub.title), pub.year, pub.attribution, pub.href]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 5);
}

type Row = ReturnType<typeof buildMentorAssessment>["rows"][number];
export function assessmentRelevance(row: Row): "direct" | "partial" | "unknown" {
  if (row.need.relationship === "LECTURER_CONFIRMED") return "direct";
  if (!row.linked.length) return "unknown";
  if (row.broadOnly || !row.supported) return "partial";
  return row.linked.some(item => !item.source.startsWith("PUBLICATION_") || ["ABSTRACT", "FULLTEXT_EXCERPT"].includes(item.scope ?? "")) ? "direct" : "partial";
}

/** Shared cells consolidate display only; exact IDs, source fields and per-need scope stay intact. */
export function assessmentAlignmentGroups(rows: Row[], publications: LecturerMatchEvidence["publications"], isVi: boolean) {
  const groups = new Map<string, { rows: Row[]; evidence: MentorEvidenceItem[] }>();
  for (const row of rows) {
    const key = row.linked.length ? JSON.stringify(groupAssessmentEvidence(row.linked, publications, isVi).map(group => JSON.stringify([
      group.items[0]!.source, group.items[0]!.scope, group.items[0]!.attribution, group.items[0]!.href,
      comparisonTermKey(group.name), group.details.map(comparisonTermKey).sort(), group.items[0]!.matches?.map(match => match.sourceField).sort(),
    ])).sort()) : `missing:${row.need.needId}`;
    const group = groups.get(key) ?? { rows: [], evidence: [] };
    group.rows.push(row);
    for (const item of row.linked) if (!group.evidence.some(other => other.id === item.id)) group.evidence.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}
