import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MENTOR_MAX_ACTIVE_PROJECTS,
  MAX_MENTOR_ACTIVE_PROJECTS,
  assertMentorHasCapacity,
  countLiveActiveMentoredProjects,
  effectiveMaxActiveProjects,
  readMaxActiveProjects,
} from "../academic-relationship-access.js";
import { UpdateAcademicProfileDetailsSchema } from "../../academic-profiles/dto/academic-profile.schema.js";

function makeMockDb(activeRelations: Array<{ projectId: string }>, liveProjects: Array<{ id: string; status: string; deletedAt: Date | null }>) {
  const projectCount = vi.fn(async ({ where }: { where: { id: { in: string[] }; deletedAt: null; status: { notIn: string[] } } }) =>
    liveProjects.filter(
      project =>
        where.id.in.includes(project.id) &&
        project.deletedAt === null &&
        !where.status.notIn.includes(project.status),
    ).length,
  );
  return {
    db: {
      mentorRelationship: {
        findMany: vi.fn(async () => activeRelations),
      },
      project: {
        count: projectCount,
      },
      academicProfile: {
        findUnique: vi.fn(async () => ({ supportAvailability: {} })),
      },
    } as never,
    projectCount,
  };
}

describe("Mentor capacity hard cap (10) and automatic release on project completion/archive", () => {
  it("caps explicit limits at 10 and defaults unset limits to 10", () => {
    expect(MAX_MENTOR_ACTIVE_PROJECTS).toBe(10);
    expect(DEFAULT_MENTOR_MAX_ACTIVE_PROJECTS).toBe(10);
    expect(readMaxActiveProjects(null)).toBeNull();
    expect(readMaxActiveProjects({ maxActiveProjects: 3 })).toBe(3);
    expect(readMaxActiveProjects({ maxActiveProjects: 20 })).toBe(10);
    expect(effectiveMaxActiveProjects(null)).toBe(10);
    expect(effectiveMaxActiveProjects({ maxActiveProjects: null })).toBe(10);
    expect(effectiveMaxActiveProjects({ maxActiveProjects: 4 })).toBe(4);
    expect(effectiveMaxActiveProjects({ maxActiveProjects: 18 })).toBe(10);
  });

  it("validates maxActiveProjects in academicProfileSchema between 1 and 10", () => {
    expect(
      UpdateAcademicProfileDetailsSchema.safeParse({
        supportAvailability: { enabled: true, types: [], preferredTopics: [], maxActiveProjects: 10 },
      }).success,
    ).toBe(true);
    expect(
      UpdateAcademicProfileDetailsSchema.safeParse({
        supportAvailability: { enabled: true, types: [], preferredTopics: [], maxActiveProjects: 11 },
      }).success,
    ).toBe(false);
  });

  it("excludes COMPLETED, ARCHIVED, and trashed projects from live active mentored project count", async () => {
    const relations = [
      { projectId: "p-active" },
      { projectId: "p-planning" },
      { projectId: "p-hold" },
      { projectId: "p-completed" },
      { projectId: "p-archived" },
      { projectId: "p-trashed" },
    ];
    const projects = [
      { id: "p-active", status: "ACTIVE", deletedAt: null },
      { id: "p-planning", status: "PLANNING", deletedAt: null },
      { id: "p-hold", status: "ON_HOLD", deletedAt: null },
      { id: "p-completed", status: "COMPLETED", deletedAt: null },
      { id: "p-archived", status: "ARCHIVED", deletedAt: null },
      { id: "p-trashed", status: "ACTIVE", deletedAt: new Date("2026-12-30T00:00:00Z") },
    ];
    const { db, projectCount } = makeMockDb(relations, projects);

    const count = await countLiveActiveMentoredProjects(db, "mentor-1");
    expect(count).toBe(3);
    expect(projectCount).toHaveBeenCalledWith({
      where: {
        id: { in: ["p-active", "p-planning", "p-hold", "p-completed", "p-archived", "p-trashed"] },
        deletedAt: null,
        status: { notIn: ["COMPLETED", "ARCHIVED"] },
      },
    });
  });

  it("enforces default hard cap of 10 when unset and immediately reopens capacity when one project completes", async () => {
    const tenRelations = Array.from({ length: 10 }, (_, i) => ({ projectId: `p-${i + 1}` }));
    const tenActiveProjects = Array.from({ length: 10 }, (_, i) => ({
      id: `p-${i + 1}`,
      status: "ACTIVE",
      deletedAt: null,
    }));
    const fullMock = makeMockDb(tenRelations, tenActiveProjects);

    await expect(
      assertMentorHasCapacity(fullMock.db, "mentor-1", { supportAvailability: { enabled: true } }),
    ).rejects.toMatchObject({ statusCode: 409 });

    // Once project 10 is marked COMPLETED, live count drops to 9/10 and mentor can accept again
    tenActiveProjects[9]!.status = "COMPLETED";
    await expect(
      assertMentorHasCapacity(fullMock.db, "mentor-1", { supportAvailability: { enabled: true } }),
    ).resolves.toBeUndefined();
  });
});
