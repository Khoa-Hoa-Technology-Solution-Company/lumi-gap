import { expect, test } from "@playwright/test";

test("keeps team chat primary and restores the selected private assistant on reload", async ({ page }) => {
  const projectId = "10000000-0000-4000-8000-000000000001";
  const user = { id: "20000000-0000-4000-8000-000000000001", fullName: "Researcher", email: "preview@example.org", systemRole: "USER", role: "user", emailVerifiedAt: "2026-10-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"] };
  const project = { _id: projectId, title: "Collaborative research", description: "Review research evidence", visibility: "PRIVATE", status: "PLANNING", ownerId: user.id, accessRole: "OWNER", version: 1, memberCount: 1, paperCount: 0, members: [], papers: [], updatedAt: "2026-10-15T08:00:00Z", createdAt: "2026-10-14T08:00:00Z" };
  const empty = { items: [], total: 0, page: 1, pageSize: 20, hasNext: false };
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.addInitScript(authUser => {
    localStorage.setItem("lumigap.uiLanguage", "en");
    localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user: authUser, tokens: { accessToken: "ui-fixture-token", refreshToken: "ui-fixture-refresh" } } }));
  }, user);
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    // This UI fixture never writes to the running backend.
    if (request.method() !== "GET") return route.fulfill({ status: 405, json: { success: false } });
    if (path.endsWith("/team-chat/events")) return route.fulfill({ contentType: "text/event-stream", body: 'data: {"type":"ready"}\n\n' });
    let data: unknown = [];
    if (path.endsWith("/auth/me")) data = { user };
    else if (path === "/api/v1/projects") data = [project];
    else if (path === `/api/v1/projects/${projectId}`) data = project;
    else if (path.endsWith("/workspace")) data = { project: { ...project, id: projectId, researchStage: null }, capabilities: { manageProject: true }, mentors: [] };
    else if (path.endsWith("/team-chat") || path.endsWith("/chat")) data = { messages: [] };
    else if (path.endsWith("/chat/sources")) data = { totalLibraryCount: 0, eligibleCount: 0, excludedCount: 0, coverage: { fullTextIndexed: 0, abstractAvailable: 0, metadataOnly: 0 } };
    else if (path.endsWith("/discussions") || path.endsWith("/decisions")) data = empty;
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto(`/projects/${projectId}?tab=chat`);
  const workspace = page.locator(".project-conversation");
  const team = workspace.getByRole("tab", { name: /Research Team Chat/ });
  const assistant = workspace.getByRole("tab", { name: "Research AI Assistant" });
  await expect(team).toHaveAttribute("aria-selected", "true");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await assistant.click();
    await expect(assistant).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/channel=private-ai/);
    await page.reload();
    await expect(assistant).toHaveAttribute("aria-selected", "true");
    await team.click();
    await expect(team).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/channel=team-chat/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `artifacts/chat-workspace/${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});
