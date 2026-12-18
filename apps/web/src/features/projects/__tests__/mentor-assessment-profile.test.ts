import { describe, expect, it } from "vitest";
import type { AvailableMentor, LecturerMatchEvidence, MentorEvidenceItem } from "@trend/shared-types";
import { assessmentAlignmentGroups, assessmentMentor, assessmentProfileSections, assessmentPublications, assessmentRelevance } from "../components/mentor-assessment-profile";
import { buildMentorAssessment } from "../components/mentor-assessment-model";
const mentor = { _id: "mentor", fullName: "Lecturer", verifiedLecturer: true, expertiseAreas: ["Data Analysis", "Software Engineering"], researchSpecializations: ["Systematic Review"], researchInterests: ["Data Analysis", "Unmatched research interest"], researchMethods: ["Data Analysis", "Systematic literature review", "Experimental Design"], skills: ["Data Analysis", "Python"], researchKeywords: ["Data Analysis", "Unmatched topic"], supportTypes: [], matchedTerms: [], sameInstitution: false, acceptingMentorships: true } as AvailableMentor;
describe("mentor-first presentation without ranking changes", () => {
  it("shows unmatched declarations once and retains all original source fields", () => {
    const sections = assessmentProfileSections(mentor), terms = sections.flatMap(section => section.terms);
    expect(terms.filter(term => term.text === "Data Analysis")).toHaveLength(1);
    expect(terms.find(term => term.text === "Data Analysis")?.origins).toEqual(expect.arrayContaining(["expertiseAreas", "researchInterests", "skills", "researchMethods", "researchKeywords"]));
    expect(terms.map(term => term.text)).toContain("Unmatched research interest");
    expect(sections.find(section => section.id === "methods")?.terms.map(term => term.text)).toEqual(expect.arrayContaining(["Systematic Review", "Experimental Design", "Python"]));
    expect(terms.filter(term => /systematic/i.test(term.text))).toHaveLength(1);
  });
  it("uses the fresh privacy-authorized profile rather than stale discovery declarations", () => {
    const profile = { expertiseAreas: [], researchInterests: [], skills: [], researchMethods: [], researchSpecializations: [], researchKeywords: [], supportTypes: [] };
    const resolved = assessmentMentor(mentor, { profile, profileVisible: true } as unknown as LecturerMatchEvidence);
    expect(assessmentProfileSections(resolved).flatMap(section => section.terms)).toEqual([]);
    expect(assessmentProfileSections(assessmentMentor(mentor, { profileVisible: false } as LecturerMatchEvidence)).flatMap(section => section.terms)).toEqual([]);
  });
  it("caps publications at five while preserving scope and uncertain attribution", () => {
    const publications = Array.from({ length: 8 }, (_, index) => ({ paperId: `paper-${index}`, title: `Paper ${index}`, source: "openalex", matchedTerms: [], attribution: "UNCERTAIN_ATTRIBUTION", evidenceScope: "TITLE" }));
    const result = assessmentPublications(mentor, { publications } as unknown as LecturerMatchEvidence);
    expect(result).toHaveLength(5); expect(result.every(pub => pub.attribution === "UNCERTAIN_ATTRIBUTION" && pub.evidenceScope === "TITLE")).toBe(true);
  });
  function rows(evidence: MentorEvidenceItem[]) {
    const needs = ["one", "two"].map(needId => ({ needId, needTitle: `Task ${needId}`, category: "RESEARCH_METHOD", priority: "ESSENTIAL", relationship: "DECLARED_SUPPORT", evidenceIds: evidence.filter(item => item.relatedNeedIds.includes(needId)).map(item => item.id), status: "SUGGESTED", source: "AI_SUGGESTED" }));
    return buildMentorAssessment(mentor, { recommendation: { needs, uncertainties: [] }, evidenceItems: evidence, publications: [] } as unknown as LecturerMatchEvidence, true).rows;
  }
  it("consolidates identical evidence across needs without losing IDs or original fields", () => {
    const evidence = ["one", "two"].map((id): MentorEvidenceItem => ({ id, source: "PROFILE_DECLARATION", label: "Data Analysis", detail: "Data Analysis", relatedNeedIds: [id], matches: [{ sourceValue: "Data Analysis", sourceField: "researchMethods", requirement: `Task ${id}`, reason: "EXACT_TERM", specificity: "SPECIFIC" }] }));
    const grouped = assessmentAlignmentGroups(rows(evidence), [], true);
    expect(grouped).toHaveLength(1); expect(grouped[0]?.rows).toHaveLength(2);
    expect(grouped[0]?.evidence.map(item => item.id)).toEqual(["one", "two"]);
    expect(grouped[0]?.evidence.every(item => item.matches?.[0]?.sourceField === "researchMethods")).toBe(true);
  });
  it("separates title-only, abstract, broad declarations and lecturer-confirmed support", () => {
    const evidence: MentorEvidenceItem[] = [{ id: "one", source: "PUBLICATION_TITLE", label: "Paper", detail: "Title only", relatedNeedIds: ["one"], scope: "TITLE" }, { id: "two", source: "PUBLICATION_ABSTRACT", label: "Paper", detail: "Abstract", relatedNeedIds: ["two"], scope: "ABSTRACT" }];
    const result = rows(evidence); for (const row of result) { row.need.relationship = "RELATED_EVIDENCE"; row.supported = true; }
    expect(assessmentRelevance(result[0]!)).toBe("partial"); expect(assessmentRelevance(result[1]!)).toBe("direct");
    expect(assessmentAlignmentGroups(result, [], true)).toHaveLength(2);
    result[1]!.broadOnly = true; expect(assessmentRelevance(result[1]!)).toBe("partial");
    result[1]!.need.relationship = "LECTURER_CONFIRMED"; expect(assessmentRelevance(result[1]!)).toBe("direct");
    expect(assessmentRelevance(rows([])[0]!)).toBe("unknown");
  });
});
