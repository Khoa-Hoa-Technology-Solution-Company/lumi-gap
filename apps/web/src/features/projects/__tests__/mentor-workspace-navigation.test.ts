import { expect, it } from "vitest";
import { buildMentorReviewsReturn, canonicalMentorProjectQuery, legacyAcademicSupportDestination, mentorWorkspaceDestination, researchProjectDirectoryDestination, resolveManuscriptDestination, safeMentorWorkReturn, withMentorWorkReturn } from "../utils/mentor-workspace-navigation";

it("canonicalizes a legacy overview link into the project guidance tab while preserving its destination", () => {
  const original = new URLSearchParams({ view: "project", projectId: "project-1", tab: "overview", guidance: "1", guidanceSection: "proposals", returnTo: "/mentor-workspace?view=projects", mentorAccess: "access-1" });
  const canonical = canonicalMentorProjectQuery(original);
  expect(Object.fromEntries(canonical)).toMatchObject({ tab: "chat", channel: "mentors", guidanceSection: "proposals", returnTo: "/mentor-workspace?view=projects", mentorAccess: "access-1" });
  expect(canonicalMentorProjectQuery(canonical)).toBe(canonical);
});

it("keeps filtered global and project request lists as safe return destinations", () => {
  expect(mentorWorkspaceDestination("/reviews?reviewFilter=completed")).toBe("/mentor-workspace?view=reviews&reviewFilter=completed");
  expect(safeMentorWorkReturn("/mentor-workspace?view=reviews&reviewFilter=sent&next=https://example.invalid"))
    .toBe("/mentor-workspace?view=reviews&reviewFilter=sent");
  const project = "11111111-1111-4111-8111-111111111111";
  const scoped = buildMentorReviewsReturn(new URLSearchParams({ reviewFilter: "progress" }), project);
  expect(safeMentorWorkReturn(scoped)).toBe(`/mentor-workspace?view=project&projectId=${project}&tab=submissions&reviewFilter=progress`);
  expect(safeMentorWorkReturn(`/mentor-workspace?view=project&projectId=${project}&tab=papers&q=scoped`))
    .toBe(`/mentor-workspace?view=project&projectId=${project}&tab=papers&q=scoped`);
});

it("preserves the exact conversation selector through lecturer and student invitation redirects", () => {
  const params = new URLSearchParams({ view: "incoming", invitationProjectId: "project-a", requestId: "request-a", invitationTab: "conversation" });
  expect(legacyAcademicSupportDestination(params, true)).toBe("/mentor-workspace?view=incoming&invitationProjectId=project-a&requestId=request-a&invitationTab=conversation");
  expect(legacyAcademicSupportDestination(params, false)).toBe("/projects/project-a?tab=support&view=requests&requestId=request-a&invitationTab=conversation");
});

it.each([
  ["/projects", ""],
  ["/projects/?q=education&scope=OWNED&status=ACTIVE&sort=NAME&create=1#list", ""],
  ["/projects?view=trash", "trash"],
  ["/projects?view=invitations", "invitations"],
])("leaves personal project directory links in the research workspace: %s", (path) => {
  expect(mentorWorkspaceDestination(path)).toBe(path);
});

it("keeps the plan revision and discussion when opening a plan question from mentor work", () => {
  for (const path of [
    "/projects/project/plan-review?discussion=thread&revision=revision-1",
    "/projects/project?tab=tasks&discussion=thread&revision=revision-1",
  ]) {
    const result = new URL(mentorWorkspaceDestination(path), "http://localhost");
    expect(Object.fromEntries(result.searchParams)).toMatchObject({
      view: "project", projectId: "project", tab: "papers", plan: "1",
      discussion: "thread", revision: "revision-1",
    });
  }
});

it.each([
  ["view=research-projects", "/projects"],
  ["view=research-projects&directory=trash", "/projects?view=trash"],
  ["view=research-projects&directory=invitations", "/projects?view=invitations"],
  ["view=research-projects&q=study&scope=OWNED&create=1&projectId=wrong", "/projects?q=study&scope=OWNED&create=1"],
])("moves an old embedded directory link outside without retaining mentor selectors: %s", (query, target) => {
  expect(researchProjectDirectoryDestination(new URLSearchParams(query), "#list")).toBe(`${target}#list`);
});

it("keeps mentor project, invitations, resources and notification links in the shell", () => {
  expect(mentorWorkspaceDestination("/notifications")).toBe("/mentor-workspace?view=notifications");
  expect(mentorWorkspaceDestination("/academic-support?view=incoming&requestId=request")).toBe("/mentor-workspace?view=incoming&requestId=request");
  expect(mentorWorkspaceDestination("/academic-support?view=discover")).toBe("/mentor-workspace?view=discover");
  expect(mentorWorkspaceDestination("/academic-support?view=active")).toBe("/mentor-workspace?view=projects");
  const project = new URL(mentorWorkspaceDestination("/projects/a%2Fb?tab=chat&channel=mentors&workItem=TASK%3Aitem"), "http://localhost");
  expect(project.pathname).toBe("/mentor-workspace");
  expect(Object.fromEntries(project.searchParams)).toEqual({ view: "project", projectId: "a/b", tab: "chat", channel: "mentors", workItem: "TASK:item" });
  const resources = new URL(mentorWorkspaceDestination("/academic-support/projects/project?view=resources"), "http://localhost");
  expect(Object.fromEntries(resources.searchParams)).toEqual({ view: "project", projectId: "project", section: "resources" });
});

it.each([
  ["/projects/project?tab=manuscripts", "MANUSCRIPT_REPORT"],
  ["/projects/project/plan-review", "RESEARCH_PLAN"],
  ["/academic-support/projects/project?section=gaps", "RESEARCH_GAP"],
])("opens old project links at the corresponding shared document list: %s", (path, category) => {
  const result = new URL(mentorWorkspaceDestination(path), "http://localhost");
  expect(result.pathname).toBe("/mentor-workspace");
  expect(Object.fromEntries(result.searchParams)).toMatchObject({
    view: "project", projectId: "project", tab: "papers", category,
  });
});

it.each(["/profile", "/projects/project/manuscripts/draft", "https://example.test/projects/project", "//example.test/projects/project", "/projects/%zz", "/reviews/%zz"])("preserves unrelated destinations without inventing access: %s", path => {
  expect(mentorWorkspaceDestination(path)).toBe(path);
});

it.each([
  ["/reviews", "/mentor-workspace?view=reviews"],
  ["/review-templates", "/mentor-workspace?view=templates"],
  ["/review-templates/new", "/mentor-workspace?view=template-builder"],
  ["/review-templates/rubric/edit", "/mentor-workspace?view=template-builder&templateId=rubric"],
  ["/reviews/assignment", "/mentor-workspace?view=review&assignmentId=assignment"],
  ["/review-requests/request", "/mentor-workspace?view=review-request&requestId=request"],
  ["/reviews/mentor-entry/submission", "/mentor-workspace?view=review-entry&submissionId=submission"],
])("keeps the exact review/template selector for %s", (path, expected) => {
  expect(mentorWorkspaceDestination(path)).toBe(expected);
});
it("preserves reader, historical review and safe work context without accepting an external return URL", () => {
  const back = "/mentor-workspace?view=work&workPage=2&workStatus=WAITING&workQ=method&workKind=REVIEW&workGroup=status";
  const result = new URL(withMentorWorkReturn(mentorWorkspaceDestination("/review-requests/request?reader=1&reviewId=round-one&revisionId=v1"), back), "http://localhost");
  expect(Object.fromEntries(result.searchParams)).toMatchObject({ view: "review-request", requestId: "request", reader: "1", reviewId: "round-one", revisionId: "v1" });
  expect(result.searchParams.get("returnTo")).toBe(safeMentorWorkReturn(back));
  expect(result.searchParams.get("returnTo")).toContain("workGroup=status");
  for (const unsafe of ["https://evil.example/mentor-workspace?view=work", "//evil.example/mentor-workspace?view=work", "/mentor-workspace?view=review&assignmentId=other", "/mentor-workspace?view=project&projectId=../private", "/mentor-workspace?view=work#unexpected"]) expect(safeMentorWorkReturn(unsafe)).toBeUndefined();
});

it("resolves manuscript destination by actor role without leaking project workspace URLs to reviewers", () => {
  const workReturn = "/mentor-workspace?view=work&workPage=1&workStatus=ACTIONABLE&workSort=priority";
  const mentorUrl = resolveManuscriptDestination({
    actorRole: "REVIEWER",
    requestId: "req-1",
    projectId: "proj-1",
    submissionId: "sub-1",
    revisionId: "rev-2",
    returnTo: workReturn,
  });
  expect(mentorUrl).not.toBeNull();
  const parsed = new URL(mentorUrl!, "http://localhost");
  expect(parsed.pathname).toBe("/mentor-workspace");
  expect(parsed.searchParams.get("view")).toBe("manuscript");
  expect(parsed.searchParams.get("requestId")).toBe("req-1");
  expect(parsed.searchParams.get("revisionId")).toBe("rev-2");
  expect(parsed.searchParams.get("reader")).toBe("1");
  expect(parsed.searchParams.get("returnTo")).toBe(safeMentorWorkReturn(workReturn));
  expect(mentorUrl).not.toContain("/projects/");

  const requesterUrl = resolveManuscriptDestination({
    actorRole: "REQUESTER",
    requestId: "req-1",
    projectId: "proj-1",
    submissionId: "sub-1",
    revisionId: "rev-2",
    returnTo: workReturn,
  });
  expect(requesterUrl).toBe("/projects/proj-1?tab=submissions&submission=sub-1");
});

it("strips unsafe or nested returnTo parameters while allowing reviews, overview and resources returns with sanitized filters", () => {
  expect(safeMentorWorkReturn("/mentor-workspace?view=reviews")).toBe("/mentor-workspace?view=reviews");
  expect(safeMentorWorkReturn("/mentor-workspace?view=overview")).toBe("/mentor-workspace?view=overview");
  expect(safeMentorWorkReturn("/mentor-workspace?view=work&returnTo=%2Fmentor-workspace%3Fview%3Dwork")).not.toContain("returnTo=");
  expect(safeMentorWorkReturn("javascript:alert(1)")).toBeUndefined();
  expect(safeMentorWorkReturn("/projects/proj-1?tab=submissions")).toBeUndefined();

  const resBack = safeMentorWorkReturn(
    "/mentor-workspace?view=resources&q=clinical&projectId=11111111-1111-4111-8111-111111111111&category=MANUSCRIPT_REPORT&sort=title&page=2&returnTo=evil&unknown=1",
  );
  expect(resBack).toBeDefined();
  const parsed = new URL(resBack!, "http://localhost");
  expect(Object.fromEntries(parsed.searchParams)).toEqual({
    view: "resources",
    q: "clinical",
    projectId: "11111111-1111-4111-8111-111111111111",
    category: "MANUSCRIPT_REPORT",
    sort: "title",
    page: "2",
  });
  // Drops invalid projectId/category/sort safely
  const sanitized = safeMentorWorkReturn("/mentor-workspace?view=resources&projectId=../etc&category=INVALID&sort=hack&page=0");
  expect(sanitized).toBe("/mentor-workspace?view=resources");

  // Preserves sanitized projects directory filters & page in returnTo
  const projBack = safeMentorWorkReturn(
    "/mentor-workspace?view=projects&projectSearch=clinical&projectFilter=ATTENTION&projectSort=name&projectPage=2&returnTo=evil&extra=1",
  );
  expect(projBack).toBeDefined();
  const parsedProj = new URL(projBack!, "http://localhost");
  expect(Object.fromEntries(parsedProj.searchParams)).toEqual({
    view: "projects",
    projectPage: "2",
    projectSearch: "clinical",
    projectFilter: "ATTENTION",
    projectSort: "name",
  });
  expect(safeMentorWorkReturn("/mentor-workspace?view=projects&projectFilter=INVALID&projectSort=bad&projectPage=0")).toBe(
    "/mentor-workspace?view=projects",
  );
});
it.each([
  ["view=history", true, "/mentor-workspace?view=history"],
  ["view=active", true, "/mentor-workspace?view=projects"],
  ["view=discover", true, "/mentor-workspace?view=discover"],
  ["view=outgoing", true, "/mentor-workspace?view=outgoing"],
  ["view=https://example.test", true, "/mentor-workspace?view=incoming"],
  ["view=history", false, "/projects"],
  ["projectId=project", false, "/projects/project?tab=support&view=requests"],
  ["view=active&projectId=project", false, "/projects/project?tab=support&view=mentors"],
  ["view=active&projectId=project", true, "/mentor-workspace?view=project&projectId=project"],
  ["invitationProjectId=project&requestId=request", false, "/projects/project?tab=support&view=requests&requestId=request"],
  ["projectId=project&section=gaps", true, "/mentor-workspace?view=project&projectId=project&tab=papers&category=RESEARCH_GAP"],
  ["view=incoming&invitationProjectId=project&requestId=request", true, "/mentor-workspace?view=incoming&invitationProjectId=project&requestId=request"],
] as const)("retires standalone support links without losing their actor or context: %s", (query, lecturer, target) => {
  expect(legacyAcademicSupportDestination(new URLSearchParams(query), lecturer)).toBe(target);
});
it("keeps the mentor preferences shortcut while refusing arbitrary redirect parameters", () => {
  expect(legacyAcademicSupportDestination(new URLSearchParams("returnTo=https://example.test"), true, "#mentoring-settings"))
    .toBe("/mentor-workspace?view=incoming#mentoring-settings");
});
