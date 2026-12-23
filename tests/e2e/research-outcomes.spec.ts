import { expect, test, type Page } from "@playwright/test";

test.setTimeout(90_000);

const projectId = "10000000-0000-4000-8000-000000000701";
const manuscriptId = "10000000-0000-4000-8000-000000000702";
const snapshotId = "10000000-0000-4000-8000-000000000703";
const conference = {
  id: "10000000-0000-4000-8000-000000000704",
  acronym: "RWC", edition: 2027, name: "Research Workshop Conference",
  submissionDeadline: "2027-08-15T12:00:00Z", datesConfirmed: true, cfpUrl: "https://example.org/cfp",
};
const user = {
  id: "20000000-0000-4000-8000-000000000701", fullName: "Project owner", email: "outcomes@example.org",
  systemRole: "USER", role: "user", emailVerifiedAt: "2026-10-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"],
};

async function fixture(page: Page) {
  const project = {
    _id: projectId, title: "Experiment project", description: "", visibility: "PRIVATE", status: "ACTIVE",
    ownerId: user.id, accessRole: "OWNER", version: 6, memberCount: 1, paperCount: 0, members: [], papers: [],
    updatedAt: "2026-10-17T08:00:00Z", createdAt: "2026-10-01T08:00:00Z",
  };
  const calls: { resource: string; data: Record<string, unknown> }[] = [];
  const attempts: Record<string, unknown>[] = [];
  const outputs: Record<string, unknown>[] = [];
  let publicationTarget: typeof conference | null = null;
  await page.addInitScript(authUser => {
    localStorage.setItem("lumigap.uiLanguage", "vi");
    localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user: authUser, tokens: { accessToken: "ui-outcomes-fixture", refreshToken: "ui-outcomes-fixture" } } }));
  }, user);
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/auth/me")) data = { user };
    else if (path === `/api/v1/projects/${projectId}`) data = project;
    else if (path.endsWith("/team")) data = { members: [], invitations: [], memberMeta: { totalPages: 1 }, invitationMeta: { totalPages: 1 } };
    else if (path.endsWith("/workspace")) data = { project: { ...project, id: projectId }, capabilities: { manageProject: true }, mentors: [] };
    else if (path === "/api/v1/conferences") {
      return route.fulfill({ json: { success: true, data: [conference], meta: { totalPages: 1 } } });
    } else if (path.endsWith("/publication-target")) {
      if (request.method() === "PUT") {
        const input = request.postDataJSON() as { conferenceId: string | null };
        calls.push({ resource: "publication-target", data: input });
        publicationTarget = input.conferenceId === conference.id ? conference : null;
      }
      data = publicationTarget;
    }
    else if (path.endsWith("/outcome-references")) data = {
      manuscripts: [{ id: manuscriptId, name: "Bản thảo thực nghiệm" }],
      snapshots: [{ id: snapshotId, workspaceId: manuscriptId, label: "v1" }],
      members: [{ id: user.id, name: user.fullName }], outputVersions: [], tasks: [], questions: [], reports: [], milestones: [], evidence: [], contributions: [],
    };
    else if (path.endsWith("/research-outputs") && request.method() === "POST") {
      const input = request.postDataJSON() as Record<string, unknown>;
      calls.push({ resource: "output", data: input });
      const timestamp = "2026-12-07T09:00:00Z";
      const actor = { id: user.id, name: user.fullName };
      const version = { versionNumber: 1, versionLabel: "v1", storageKind: "EXTERNAL_LINK", referenceState: "VERSIONED_UNVERIFIED",
        doi: input.doi, addedBy: actor, createdAt: timestamp };
      data = { ...input, id: "output-one", addedBy: actor, currentVersion: version, versions: [version], updatedAt: timestamp };
      outputs.push(data as Record<string, unknown>);
    } else if (path.endsWith("/research-outputs")) data = outputs;
    else if (path.endsWith("/publication-attempts") && request.method() === "POST") {
      const record = request.postDataJSON() as Record<string, unknown>;
      calls.push({ resource: "attempt", data: record });
      const result = { ...record, id: "submission-one", verificationState: "SELF_DECLARED", version: 1, canManage: true, history: [] };
      attempts.push(result);
      data = result;
    } else if (path.endsWith("/publication-attempts")) data = attempts;
    else if (path.endsWith("/completion-readiness")) data = { projectId, projectStatus: project.status, incompleteTaskCount: 2, pendingContributionCount: 0, openIntegrityCaseCount: 0 };
    else if (path.endsWith("/complete") && request.method() === "POST") {
      const record = request.postDataJSON() as Record<string, unknown>;
      calls.push({ resource: "completion", data: record });
      project.status = "COMPLETED";
      project.version += 1;
      data = { ...record, projectId, projectStatusAfter: "COMPLETED" };
    }
    return route.fulfill({ json: { success: true, data } });
  });
  return calls;
}

test("records an external dataset without counting it as team-created", async ({ page }) => {
  const calls = await fixture(page);
  await page.goto(`/projects/${projectId}?tab=outcomes`);
  await page.getByRole("button", { name: "Thêm sản phẩm", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Thêm sản phẩm nghiên cứu", exact: true });
  await form.getByLabel("Tên sản phẩm").fill("Bộ dữ liệu tham chiếu");
  await form.getByLabel("Nguồn gốc").selectOption("EXTERNAL_SOURCE");
  await form.getByLabel("DOI", { exact: true }).fill("10.1234/reference");
  await form.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Bộ dữ liệu tham chiếu", exact: true })).toBeVisible();
  await expect(page.getByText("0 sản phẩm do nhóm tạo")).toBeVisible();
  expect(calls).toContainEqual({ resource: "output", data: expect.objectContaining({
    provenance: "EXTERNAL_SOURCE", doi: "10.1234/reference", accessLevel: "PROJECT_PRIVATE",
  }) });
});

test("tracks a manuscript submission without requiring a DOI", async ({ page }) => {
  const calls = await fixture(page);
  await page.goto(`/projects/${projectId}?tab=outcomes`);
  await expect(page.getByRole("heading", { name: "Sản phẩm & công bố", exact: true })).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Sản phẩm & công bố", exact: true });
  await expect(navigation.getByRole("button")).toHaveCount(2, { timeout: 30_000 });
  await expect(navigation.getByRole("button", { name: "Sản phẩm nghiên cứu", exact: true })).toBeVisible();
  await navigation.getByRole("button", { name: "Nộp bài & công bố", exact: true }).click();
  await expect(page).toHaveURL(/tab=outcomes&outcomeTab=publications/);
  await page.getByRole("button", { name: "Ghi nhận lần nộp", exact: true }).click();
  await page.getByLabel("Bản thảo đã nộp").selectOption(manuscriptId);
  await page.getByLabel("Phiên bản đã nộp").selectOption(snapshotId);
  await page.getByLabel("Tên nơi nộp").fill("Journal of Experiments");
  await page.getByLabel("Mã bài nộp").fill("JOE-001");
  await expect(page.getByRole("button", { name: "Tra metadata Crossref" })).toHaveCount(0);
  await page.getByRole("button", { name: "Lưu lần nộp" }).click();
  await expect(page.getByRole("heading", { name: "Journal of Experiments" })).toBeVisible();
  expect(calls).toContainEqual({ resource: "attempt", data: expect.objectContaining({
    manuscriptId, snapshotId, doi: null, status: "SUBMITTED", externalSubmissionId: "JOE-001",
  }) });
});

test("selects a planned conference and prefills a real submission separately", async ({ page }) => {
  const calls = await fixture(page);
  await page.goto(`/projects/${projectId}?tab=outcomes&outcomeTab=publications`);
  await page.getByRole("button", { name: "Chọn hội thảo", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Chọn hội thảo" });
  await picker.getByRole("textbox", { name: "Tìm hội thảo" }).fill("RWC");
  await picker.getByRole("button", { name: /Research Workshop Conference/ }).click();

  await expect(page.getByRole("link", { name: "Thông báo mời viết bài" })).toHaveAttribute("href", conference.cfpUrl);
  await expect(page.getByText("Chưa có lần nộp bài nào được ghi nhận.")).toBeVisible();
  expect(calls).toEqual([{ resource: "publication-target", data: { conferenceId: conference.id } }]);

  await page.reload();
  await page.getByRole("button", { name: "Ghi nhận lần nộp", exact: true }).click();
  await expect(page.getByLabel("Tên nơi nộp")).toHaveValue(conference.name);
  await expect(page.getByLabel("Loại nơi nộp")).toHaveValue("CONFERENCE");
  await page.getByRole("button", { name: "Hủy", exact: true }).click();
  await page.getByRole("button", { name: "Đổi hội thảo", exact: true }).click();
  await page.getByRole("button", { name: "Bỏ lựa chọn", exact: true }).click();
  await expect(page.getByText("Chưa chọn hội thảo", { exact: true })).toBeVisible();
  expect(calls).toContainEqual({ resource: "publication-target", data: { conferenceId: null } });
});

test("opens the project lifecycle from a legacy closeout link and records completion", async ({ page }) => {
  const calls = await fixture(page);
  await page.goto(`/projects/${projectId}?tab=outcomes&outcomeTab=closeout`);
  await expect(page).toHaveURL(/tab=members.*section=lifecycle/);
  await page.getByRole("button", { name: "Ghi nhận hoàn tất" }).click();
  await expect(page.getByText("2 công việc chưa hoàn thành")).toBeVisible();
  await page.getByLabel("Tổng kết nghiên cứu").fill("Nhóm đã hoàn thành phân tích chính.");
  await page.getByRole("button", { name: "Xác nhận hoàn tất" }).click();
  await expect.poll(() => calls).toContainEqual({ resource: "completion", data: expect.objectContaining({
    outcome: "COMPLETED", summary: "Nhóm đã hoàn thành phân tích chính.", expectedVersion: 6,
  }) });
});
