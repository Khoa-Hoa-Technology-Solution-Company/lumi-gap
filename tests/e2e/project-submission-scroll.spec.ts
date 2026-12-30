import { expect, test } from "@playwright/test";
import { dirname, resolve } from "node:path";

const projectId = "10000000-0000-4000-8000-000000000001";
const submissionId = "30000000-0000-4000-8000-000000000001";
const createdAt = "2026-10-01T10:00:00Z";

test("scrolls project submission feedback separately from the PDF reader", async ({ page }, testInfo) => {
  const user = {
    id: "20000000-0000-4000-8000-000000000001",
    fullName: "Researcher",
    email: "researcher@example.test",
    systemRole: "USER",
    role: "user",
    emailVerifiedAt: createdAt,
    onboarding: { completed: true },
    capabilities: ["BASIC_RESEARCH"],
  };
  const project = {
    _id: projectId, title: "Research workspace", status: "ACTIVE", visibility: "PRIVATE",
    ownerId: user.id, accessRole: "OWNER", version: 1, papers: [], members: [], memberCount: 1,
    paperCount: 0, createdAt, updatedAt: createdAt,
  };
  const versions = Array.from({ length: 18 }, (_, index) => ({
    id: `revision-${18 - index}`, revisionNumber: 18 - index, originalFileName: "manuscript.pdf",
    hasPdf: true, contentType: "PDF", reports: [], reviews: [], createdAt,
  }));
  const history = { canManage: true, currentRevisionNumber: 18, currentRevisionId: versions[0]!.id, versions };

  await page.addInitScript((actor) => {
    localStorage.setItem("lumigap.uiLanguage", "en");
    localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user: actor, tokens: { accessToken: "ui-fixture", refreshToken: "ui-fixture" } } }));
  }, user);
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/auth/me")) data = { user };
    else if (path === "/api/v1/projects") data = [project];
    else if (path === `/api/v1/projects/${projectId}`) data = project;
    else if (path === `/api/v1/submissions/${submissionId}/history`) data = history;
    else if (path === `/api/v1/submissions/${submissionId}`) data = {
      _id: submissionId, projectId, title: "Example submission", status: "revised",
      submissionType: "RESEARCH_PAPER", currentRevisionNumber: 18, createdAt, updatedAt: createdAt,
    };
    else if (path.startsWith(`/api/v1/submissions/${submissionId}/revisions/`) && path.endsWith("/download")) {
      return route.fulfill({ contentType: "application/pdf", path: resolve(dirname(testInfo.file), "../../docs/assets/pdf-structured/multipage-compiled.pdf") });
    }
    return route.fulfill({ json: { success: true, data } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/projects/${projectId}?tab=submissions&submission=${submissionId}`);
  const pdf = page.getByRole("region", { name: "PDF pages" });
  const feedback = page.getByRole("complementary", { name: "Lecturer feedback" });
  const projectPanel = page.locator(".project-browser-panel");
  const versionHistory = feedback.getByText(/Version history \(/);
  await expect(pdf.locator("canvas, [role=img], img").first()).toBeVisible();
  await versionHistory.click();

  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await feedback.evaluate((element) => { element.scrollTop = 0; });
    const pdfTop = await pdf.evaluate((element) => element.getBoundingClientRect().top);
    const panelScroll = await projectPanel.evaluate((element) => element.scrollTop);

    await feedback.hover();
    await page.mouse.wheel(0, 2500);
    await expect.poll(() => feedback.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => feedback.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThanOrEqual(1);
    await page.mouse.wheel(0, 500);
    await expect.poll(() => projectPanel.evaluate((element) => element.scrollTop)).toBe(panelScroll);
    expect(await pdf.evaluate((element) => element.getBoundingClientRect().top)).toBeCloseTo(pdfTop, 0);
    expect(await pdf.evaluate((element) => element.scrollTop)).toBe(0);
    expect((await pdf.boundingBox())!.height).toBeGreaterThan(160);
  }

  await feedback.press("Home");
  await expect.poll(() => feedback.evaluate((element) => element.scrollTop)).toBe(0);
  expect(await pdf.evaluate((element) => element.scrollTop)).toBe(0);

  await pdf.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => pdf.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Expand reader" }).click();
  await expect(feedback).toBeHidden();
  await page.getByRole("button", { name: "Show feedback panel" }).click();
  await expect(feedback).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(feedback).toBeHidden();
  await page.getByRole("tab", { name: "Feedback", exact: true }).click();
  await expect(pdf).toBeHidden();
  await expect(feedback).toBeVisible();
  expect(await feedback.evaluate((element) => getComputedStyle(element).overflowY)).toBe("visible");
});
