import { describe, expect, it } from "vitest";
import {
  classifyMentorAcademicRelevance,
  rankMentorAcademicCandidates,
  type LecturerAcademicEvidence,
  type MentorAcademicCandidate,
  type MentorTaxonomyNode,
  type ProjectAcademicContext,
} from "../mentor-academic-relevance.js";

const taxonomy: MentorTaxonomyNode[] = [
  { id: "domain", level: "domain", name: "Computing", parentId: null },
  { id: "field-main", level: "field", name: "Computer Science", parentId: "domain" },
  { id: "field-related", level: "field", name: "Education", parentId: "domain" },
  { id: "subfield", level: "subfield", name: "Computing Education", parentId: "field-main" },
  { id: "subfield-other", level: "subfield", name: "Computer Vision", parentId: "field-main" },
  { id: "topic", level: "topic", name: "Programming Education", parentId: "subfield" },
  { id: "topic-sibling", level: "topic", name: "Educational Technology", parentId: "subfield" },
  { id: "topic-other", level: "topic", name: "Image Segmentation", parentId: "subfield-other" },
];
const nodes = new Map(taxonomy.map(node => [node.id, node]));

const project: ProjectAcademicContext = {
  specificTopicIds: ["topic"],
  subfieldIds: ["subfield"],
  primaryFieldIds: ["field-main"],
  relatedFieldIds: ["field-related"],
};
const lecturer = (patch: Partial<LecturerAcademicEvidence> = {}): LecturerAcademicEvidence => ({
  declaredTopicIds: [],
  declaredSubfieldIds: [],
  declaredFieldIds: [],
  linkedPublicationTopicIds: [],
  ...patch,
});
const classify = (candidate: LecturerAcademicEvidence, context = project) =>
  classifyMentorAcademicRelevance(context, candidate, nodes, true);

function ranked(
  id: string,
  relevance: MentorAcademicCandidate["relevance"],
  remainingSlots: number | null = null,
  capacityVisible = true,
): MentorAcademicCandidate {
  return { lecturerId: id, publicLecturerId: id, relevance, remainingSlots, capacityVisible };
}

describe("mentor academic relevance classifier", () => {
  it("classifies exact declared topic and trusted structured publication matches as direct", () => {
    expect(classify(lecturer({ declaredTopicIds: ["topic"] })).relevanceClass).toBe("DIRECTLY_RELATED");
    const publicationOnly = classify(lecturer({ linkedPublicationTopicIds: ["topic"] }));
    expect(publicationOnly.relevanceClass).toBe("DIRECTLY_RELATED");
    expect(publicationOnly.reasonCodes).toEqual(["DIRECT_LINKED_PUBLICATION_TOPIC"]);
    expect(publicationOnly.matchedTopics[0]?.sources).toEqual(["LINKED_PUBLICATION"]);
  });

  it("supports exact subfield and topic-to-declared-subfield relationships", () => {
    const exactSubfield = classify(lecturer({ declaredSubfieldIds: ["subfield"] }));
    expect(exactSubfield.relevanceClass).toBe("CLOSELY_RELATED");
    expect(exactSubfield.reasonCodes).toContain("SHARED_SUBFIELD");

    const topicUnderSubfield = classify(lecturer({ declaredSubfieldIds: ["subfield"] }), {
      ...project,
      subfieldIds: [],
    });
    expect(topicUnderSubfield.relevanceClass).toBe("CLOSELY_RELATED");
    expect(topicUnderSubfield.reasonCodes).toContain("PROJECT_TOPIC_IN_DECLARED_SUBFIELD");
    expect(topicUnderSubfield.matchedTopics.map(item => item.id)).toEqual(["topic"]);
  });

  it("does not treat sibling topics or a shared domain as close relationships", () => {
    expect(classify(lecturer({ declaredTopicIds: ["topic-sibling"] })).relevanceClass).toBe("INSUFFICIENT_EVIDENCE");
    expect(classify(lecturer({ declaredFieldIds: ["domain"] })).relevanceClass).toBe("INSUFFICIENT_EVIDENCE");
  });

  it("uses canonical field evidence only after topic and subfield checks", () => {
    const main = classify(lecturer({ declaredFieldIds: ["field-main"] }));
    expect(main.relevanceClass).toBe("SAME_FIELD");
    expect(main.reasonCodes).toEqual(["PRIMARY_FIELD_MATCH"]);

    const related = classify(lecturer({ declaredFieldIds: ["field-related"] }));
    expect(related.relevanceClass).toBe("SAME_FIELD");
    expect(related.reasonCodes).toEqual(["RELATED_FIELD_MATCH"]);

    expect(classify(lecturer({ declaredFieldIds: ["field-main"], declaredTopicIds: ["topic"] })).relevanceClass)
      .toBe("DIRECTLY_RELATED");
  });

  it("orders direct evidence ahead of field overlap and uses a supporting linked work only inside Level 3", () => {
    const directProfile = classify(lecturer({ declaredTopicIds: ["topic"] }));
    const directPublication = classify(lecturer({ linkedPublicationTopicIds: ["topic"] }));
    const primaryField = classify(lecturer({ declaredFieldIds: ["field-main"] }));
    const order = rankMentorAcademicCandidates("project-a", [
      ranked("field", primaryField),
      ranked("profile", directProfile),
      ranked("publication", directPublication),
    ]);
    expect(order.map(item => item.lecturerId)).toEqual(["publication", "profile", "field"]);
  });

  it("counts distinct matched project topic IDs and never counts duplicate evidence twice", () => {
    const multiTopicProject = { ...project, specificTopicIds: ["topic", "topic", "topic-other"] };
    const result = classifyMentorAcademicRelevance(
      multiTopicProject,
      lecturer({ declaredTopicIds: ["topic", "topic"], linkedPublicationTopicIds: ["topic-other"] }),
      nodes,
      true,
    );
    expect(result.matchedTopics.map(item => item.id)).toEqual(["topic", "topic-other"]);
  });

  it("skips capacity for an entire tied cohort when any slot value is unknown", () => {
    const sameClass = classify(lecturer({ declaredTopicIds: ["topic"] }));
    const inputs = [
      ranked("a", sameClass, 1),
      ranked("b", sameClass, null),
      ranked("c", sameClass, 5),
    ];
    const sorted = rankMentorAcademicCandidates("project-a", inputs).map(item => item.lecturerId);
    const repeated = rankMentorAcademicCandidates("project-a", inputs).map(item => item.lecturerId);
    expect(repeated).toEqual(sorted);
    const changedSlots = rankMentorAcademicCandidates("project-a", [
      ranked("a", sameClass, 5),
      ranked("b", sameClass, null),
      ranked("c", sameClass, 1),
    ]).map(item => item.lecturerId);
    expect(changedSlots).toEqual(sorted);
  });

  it("uses remaining slots only when every candidate in the tied cohort has a visible finite value", () => {
    const sameClass = classify(lecturer({ declaredTopicIds: ["topic"] }));
    const sorted = rankMentorAcademicCandidates("project-a", [
      ranked("low", sameClass, 1),
      ranked("high", sameClass, 3),
    ]);
    expect(sorted.map(item => item.lecturerId)).toEqual(["high", "low"]);
  });

  it("breaks academic ties by matched supportTypes first, then matched research methods/skills", () => {
    const sameClass = classify(lecturer({ declaredTopicIds: ["topic"] }));
    const sorted = rankMentorAcademicCandidates("project-a", [
      { ...ranked("none", sameClass, 5), matchedSupportTypeCount: 0, matchedMethodSkillCount: 0 },
      { ...ranked("methods-only", sameClass, 1), matchedSupportTypeCount: 0, matchedMethodSkillCount: 2 },
      { ...ranked("support-1-methods-0", sameClass, 1), matchedSupportTypeCount: 1, matchedMethodSkillCount: 0 },
      { ...ranked("support-1-methods-2", sameClass, 1), matchedSupportTypeCount: 1, matchedMethodSkillCount: 2 },
      { ...ranked("support-2-methods-0", sameClass, 1), matchedSupportTypeCount: 2, matchedMethodSkillCount: 0 },
    ]);
    expect(sorted.map(item => item.lecturerId)).toEqual([
      "support-2-methods-0",
      "support-1-methods-2",
      "support-1-methods-0",
      "methods-only",
      "none",
    ]);
  });

  it("never lets supportTypes or methods/skills outrank a stronger academic relevance class", () => {
    const direct = classify(lecturer({ declaredTopicIds: ["topic"] }));
    const fieldOnly = classify(lecturer({ declaredFieldIds: ["field-main"] }));
    const sorted = rankMentorAcademicCandidates("project-a", [
      { ...ranked("field-rich", fieldOnly, 5), matchedSupportTypeCount: 4, matchedMethodSkillCount: 6 },
      { ...ranked("direct-minimal", direct, 1), matchedSupportTypeCount: 0, matchedMethodSkillCount: 0 },
    ]);
    expect(sorted.map(item => item.lecturerId)).toEqual(["direct-minimal", "field-rich"]);
  });
});
