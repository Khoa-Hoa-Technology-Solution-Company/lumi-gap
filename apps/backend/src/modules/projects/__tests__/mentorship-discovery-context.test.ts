import { describe, expect, it } from "vitest";
import { classifyMentorAcademicRelevance, type MentorTaxonomyNode } from "../mentor-academic-relevance.js";
import { projectAcademicContext } from "../mentorship-discovery.service.js";

const taxonomy: MentorTaxonomyNode[] = [
  { id: "domain-cs", level: "domain", name: "Computing", parentId: null },
  { id: "field-cs", level: "field", name: "Computer Science", labelVi: "Khoa học máy tính", parentId: "domain-cs" },
  { id: "field-ds", level: "field", name: "Data Science", labelVi: "Khoa học dữ liệu", parentId: "domain-cs" },
  { id: "subfield-ai", level: "subfield", name: "Artificial Intelligence", labelVi: "Trí tuệ nhân tạo", parentId: "field-cs" },
  { id: "topic-ed", level: "topic", name: "Programming Education", labelVi: "Giáo dục lập trình", parentId: "subfield-ai" },
];
const nodes = new Map(taxonomy.map(node => [node.id, node]));

describe("projectAcademicContext", () => {
  it("includes mentorshipResearchAreas in subfield, related field, and topic matching", () => {
    const context = projectAcademicContext(
      {
        researchClassification: null,
        mentorshipClassification: null,
        researchField: null,
        researchAreas: [],
        mentorshipResearchAreas: ["Artificial Intelligence", "Data Science", "Programming Education"],
        researchKeywords: [],
      },
      nodes,
    );

    expect(context.specificTopicIds).toEqual(["topic-ed"]);
    expect(context.subfieldIds).toEqual(["subfield-ai"]);
    expect(context.relatedFieldIds).toEqual(expect.arrayContaining(["field-ds", "field-cs"]));

    const directMentor = classifyMentorAcademicRelevance(
      context,
      {
        declaredTopicIds: ["topic-ed"],
        declaredSubfieldIds: [],
        declaredFieldIds: [],
        linkedPublicationTopicIds: [],
      },
      nodes,
      true,
    );
    expect(directMentor.relevanceClass).toBe("DIRECTLY_RELATED");

    const subfieldMentor = classifyMentorAcademicRelevance(
      context,
      {
        declaredTopicIds: [],
        declaredSubfieldIds: ["subfield-ai"],
        declaredFieldIds: ["field-cs"],
        linkedPublicationTopicIds: [],
      },
      nodes,
      true,
    );
    expect(subfieldMentor.relevanceClass).toBe("CLOSELY_RELATED");

    const fieldMentor = classifyMentorAcademicRelevance(
      context,
      {
        declaredTopicIds: [],
        declaredSubfieldIds: [],
        declaredFieldIds: ["field-ds"],
        linkedPublicationTopicIds: [],
      },
      nodes,
      true,
    );
    expect(fieldMentor.relevanceClass).toBe("SAME_FIELD");
  });

  it("matches Vietnamese labelVi terms and propagates grandparent field from topic-only selections", () => {
    const context = projectAcademicContext(
      {
        researchClassification: null,
        mentorshipClassification: null,
        researchField: null,
        researchAreas: [],
        mentorshipResearchAreas: ["Giáo dục lập trình"],
        researchKeywords: [],
      },
      nodes,
    );

    expect(context.specificTopicIds).toEqual(["topic-ed"]);
    expect(context.subfieldIds).toEqual(["subfield-ai"]);
    expect(context.relatedFieldIds).toEqual(["field-cs"]);

    const grandparentFieldMentor = classifyMentorAcademicRelevance(
      context,
      {
        declaredTopicIds: [],
        declaredSubfieldIds: [],
        declaredFieldIds: ["field-cs"],
        linkedPublicationTopicIds: [],
      },
      nodes,
      true,
    );
    expect(grandparentFieldMentor.relevanceClass).toBe("SAME_FIELD");
  });
});
