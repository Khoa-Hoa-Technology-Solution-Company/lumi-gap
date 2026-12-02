import { afterEach, expect, it, vi } from "vitest";
import { AppError } from "../../../common/exceptions/app-error.js";
import * as database from "../../../infrastructure/database/prisma.js";
import * as engine from "../mentor-recommendation.engine.js";
import { projectMentorshipService } from "../project-mentorship.service.js";
import * as access from "../academic-relationship-access.js";
import * as legacyEvidence from "../lecturer-match-evidence.js";

vi.mock("../../../infrastructure/queue.js", () => ({ notificationQueue: { add: vi.fn() }, aiJobsQueue: { add: vi.fn() } }));
afterEach(() => vi.restoreAllMocks());

function fixture() {
  const id = "11111111-1111-4111-8111-111111111111";
  vi.spyOn(database, "getPrisma").mockReturnValue({
    project: { findUnique: vi.fn().mockResolvedValue({ id, deletedAt: null }) },
    user: { findUnique: vi.fn().mockResolvedValue({ id, isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: new Date() }) },
  } as unknown as ReturnType<typeof database.getPrisma>);
  const detail = {
    recommendation: { lecturerId: id }, evidenceItems: [], publicationEvidence: [],
    assessmentContextHash: "original", canGenerateAiExplanation: true,
  } as unknown as Awaited<ReturnType<typeof projectMentorshipService.mentorEvidence>>;
  const read = vi.spyOn(projectMentorshipService, "mentorEvidence");
  read.mockResolvedValue(detail);
  const analysis = { kind: "NEED_EVIDENCE_ASSESSMENT", source: "AI_VALIDATED", summary: "Private project interpretation", needNotes: [], evidenceNotes: [], discussionQuestions: [], uncertainties: [], validated: true, contextHash: "original", promptVersion: "test", generatedAt: new Date().toISOString() } as const;
  vi.spyOn(engine, "generateValidatedMentorExplanation").mockResolvedValue({ ...analysis, needNotes: [], evidenceNotes: [], discussionQuestions: [], uncertainties: [] });
  return { id, detail, read };
}

it.each([403, 404])("does not return an AI response after access/profile revocation (%s)", async status => {
  const { id, detail, read } = fixture();
  read.mockReset().mockResolvedValueOnce(detail).mockRejectedValueOnce(status === 403 ? AppError.forbidden() : AppError.notFound());
  await expect(projectMentorshipService.explainMentorRecommendation(id, id, id)).rejects.toMatchObject({ statusCode: status });
  expect(read).toHaveBeenCalledTimes(2);
  expect(engine.generateValidatedMentorExplanation).toHaveBeenCalledTimes(1);
});

it("discards interpretation when source visibility, requirements or AI policy change during the call", async () => {
  const { id, detail, read } = fixture();
  read.mockReset().mockResolvedValueOnce(detail).mockResolvedValueOnce({ ...detail, assessmentContextHash: "changed", canGenerateAiExplanation: false });
  const result = await projectMentorshipService.explainMentorRecommendation(id, id, id);
  expect(result.source).toBe("DETERMINISTIC_TEMPLATE");
  expect(result.summary).toBe("");
  expect(result.needNotes).toEqual([]);
  expect(result.contextHash).toBe("changed");
});

it("returns an authorized unchanged analysis without making another synthesis call", async () => {
  const { id, read } = fixture();
  const result = await projectMentorshipService.explainMentorRecommendation(id, id, id);
  expect(result.source).toBe("AI_VALIDATED");
  expect(read).toHaveBeenCalledTimes(2);
  expect(engine.generateValidatedMentorExplanation).toHaveBeenCalledTimes(1);
});

it("retrieves bounded project-only gap context and included literature without treating it as lecturer evidence", async () => {
  const id = "11111111-1111-4111-8111-111111111111", gapId = "22222222-2222-4222-8222-222222222222";
  const project = { id, legacyMongoId: null, ownerId: id, deletedAt: null, status: "PLANNING", title: "Software question study", description: "Explore a feasible question for software quality.", researchField: "Software Engineering", researchAreas: [], researchKeywords: [], mentorshipResearchAreas: [], mentorshipExpertise: [], mentorshipMethodologies: [], mentorshipSupportTypes: [], mentorshipNeeds: "", mentorshipProfile: {}, aiDataPolicy: "ALLOW_PERSONAL_AI" };
  const gaps = vi.fn().mockResolvedValue([{ id: gapId, title: "Question to investigate", description: "Candidate gap, not verified novelty", assessmentStatus: "PROPOSED", validationStatus: "CANDIDATE", version: 1 }]);
  const library = vi.fn().mockResolvedValue([{ paperId: id }]);
  const papers = vi.fn().mockResolvedValue([{ id, title: "Project literature title", publicationYear: 2025 }]);
  vi.spyOn(database, "getPrisma").mockReturnValue({
    project: { findUnique: vi.fn().mockResolvedValue(project) },
    projectMember: { findUnique: vi.fn().mockResolvedValue(null) },
    user: { findUnique: vi.fn().mockResolvedValue({ id, fullName: "Synthetic lecturer", researchInterests: [], isActive: true, accountStatus: "ACTIVE", emailVerifiedAt: new Date() }) },
    researchPlan: { findUnique: vi.fn().mockResolvedValue({ problem: "Clarify the software research problem", objectives: [], questions: [{ text: "Which quality dimension?", sourceGapId: gapId }], methodology: "", scope: "Question scoping" }) },
    mentorRelationship: { findMany: vi.fn().mockResolvedValue([]), findFirst: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) },
    mentorshipRequest: { findFirst: vi.fn().mockResolvedValue(null) },
    researchGap: { findMany: gaps }, projectPaper: { findMany: library }, paper: { findMany: papers },
  } as unknown as ReturnType<typeof database.getPrisma>);
  vi.spyOn(access, "assertAcceptingNewMentorships").mockResolvedValue({ profileVisibility: "PUBLIC", showInResearcherSearch: true, expertiseAreas: ["Software Engineering", "Unmatched discipline"], researchSpecializations: [], skills: [], researchKeywords: [], privacySettings: {}, supportAvailability: { enabled: true }, allowCollaborationRequests: true } as unknown as Awaited<ReturnType<typeof access.assertAcceptingNewMentorships>>);
  vi.spyOn(legacyEvidence, "lecturerMatchEvidence").mockResolvedValue({ profileVisible: true, publications: [], topics: [], methodologies: [], mentoringNeeds: [], identities: [], missing: [], requestedTopics: [], requestedMethodologies: [], method: "STRUCTURED_TERMS_V1", verifiedLecturer: true });
  vi.spyOn(engine, "batchLoadLecturerPublications").mockResolvedValue(new Map([[id, [{ id: "unrelated-source", title: "Marine ecosystems", source: "openalex", attributionStatus: "SELF_DECLARED" }]]]));
  const result = await projectMentorshipService.mentorEvidence(id, id, id);
  expect(gaps).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [gapId] }, projectId: id, status: "active" }, take: 8 }));
  expect(library).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: id, screeningStatus: "INCLUDED" }, take: 8 }));
  expect(papers).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [id] }, dataStatus: "active" } }));
  expect(result.assessmentContext.researchQuestions).toContain("Which quality dimension?");
  expect(result.assessmentContext.researchGaps[0]?.validationStatus).toBe("CANDIDATE");
  expect(result.assessmentContext.literature[0]?.scope).toBe("TITLE");
  expect(result.publicationEvidence).toEqual([]);
  expect(result.profile?.expertiseAreas).toContain("Unmatched discipline");
  expect(result.publications).toContainEqual(expect.objectContaining({ title: "Marine ecosystems", evidenceScope: "METADATA", attribution: "SELF_DECLARED", relatedNeedIds: [] }));
  expect(result.evidenceItems.some(item => item.label === "Marine ecosystems")).toBe(false);
});
