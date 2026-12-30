import { expect, test, type Page } from "@playwright/test";

const projectId = "10000000-0000-4000-8000-000000000001";
const suggestedTitle = "Tìm cố vấn về Computer Science";
const beginnerSummary = "Nhóm em chưa có đề tài cụ thể và muốn được hướng dẫn cách chọn một hướng nghiên cứu để bắt đầu.";
const approvedMember = {
  userId: "approved-member", fullName: "Trần Minh Anh", projectRole: "MEMBER",
  institutionName: "FPT University", programName: "Kỹ thuật phần mềm",
  shortBio: "Có kinh nghiệm làm đồ án nghiên cứu về khả năng bảo trì phần mềm.",
  profileUrl: "/academics/approved-member",
  skills: ["Python"], researchInterests: [], featuredWorks: [],
};
const approvedLeader = { userId: "approved-lead", fullName: "Nguyễn Đình Thanh", projectRole: "OWNER",
  profileUrl: "/academics/approved-lead", skills: [], researchInterests: [], featuredWorks: [] };
const team = { teamMemberCount: 2, consentedMembers: [approvedMember, approvedLeader], unsharedMemberCount: 0 };

async function fixture(page: Page, owner = true, available = true, limited = false, beginner = false, privateOwner = false, includeTopicSummary = false) {
  const user = { id: "20000000-0000-4000-8000-000000000001", fullName: "Nguyễn Đình Thanh", email: "preview@example.org", systemRole: "USER", role: "user", emailVerifiedAt: "2026-10-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"] };
  const project = { _id: projectId, title: beginner ? "12" : "LumiGap", description: "Private research context", visibility: "PRIVATE", status: "PLANNING", ownerId: owner ? user.id : "another-owner", accessRole: owner ? "OWNER" : "MEMBER", version: 1, memberCount: 2, paperCount: 0, members: [], papers: [], updatedAt: "2026-10-17T08:00:00Z", createdAt: "2026-10-14T08:00:00Z" };
  let preview = { id: projectId, title: project.title, summary: beginner ? "" : "Approved research summary for mentors", researchAreas: beginner ? [] : ["Computer Science"], expertise: beginner ? [] : ["Machine Learning"], supportTypes: [] as string[], stage: "PLANNING", mentoringNeeds: beginner ? "" : "Study design and evaluation", mentorshipProfile: beginner ? { progressSummary: { challenges: "Nhóm cần làm rõ cách lấy mẫu." } } : {}, teamMemberCount: 2 };
  if (includeTopicSummary) {
    Object.assign(project, { researchField: "Computer Science", researchAreas: ["Artificial Intelligence", "Data Science"], keywords: ["Bảo trì phần mềm"] });
    preview.researchAreas = ["Data Science", "Software Engineering"];
  }
  const legacyFile = { id: "legacy-brief", fileName: "Gioi-thieu.pdf", mimeType: "application/pdf", byteSize: 128 };
  let settingsVersion = 1, discovery = includeTopicSummary ? "SEEKING_MENTOR" : "CLOSED", settingsReads = 0;
  const sender = { _id: user.id, fullName: user.fullName, academicRole: "STUDENT", institutionName: "FPT University", positionTitle: "Sinh viên" };
  const scopedNeed = { id: "sampling", scopeId: "specific-" + "a".repeat(64), title: "Chọn cách lấy mẫu", description: "Đánh giá độ đại diện của mẫu." };
  const invitationContext = {
    token: "fixture-preview-token", detailsToken: "fixture-details-token", title: project.title, researchAreas: ["Computer Science"], senderDisplayName: sender.fullName, memberCount: 2,
    details: { researchStage: "DESIGN", sharedNeeds: [scopedNeed], supportTypes: ["DATA_ANALYSIS"], mentoringNeeds: "Góp ý thiết kế nghiên cứu", sharedCollaboration: "Hai buổi trực tuyến mỗi tháng" },
  };
  const settingsPayload = () => ({ ...preview, discovery, version: settingsVersion, invitationSender: sender, invitationContext, projectResearchAreas: ["Artificial Intelligence", "Data Science"], projectResearchField: "Computer Science", projectResearchStage: "DISCOVERY", sharedAttachments: [legacyFile],
    ...(privateOwner ? { memberConsentSummary: { totalMembers: 2, consentedCount: 1, members: [
      { userId: user.id, fullName: user.fullName, role: "OWNER", consented: true, effectiveVisibleToLecturers: false, profileVisibility: "PRIVATE" },
    ] } } : {}),
  });
  let invitationDraft: { version: number; mentorRole: string; message: string; attachments: unknown[]; dossier?: unknown } =
    { version: 0, mentorRole: "UNASSIGNED", message: "", attachments: [] };
  const mentor = { _id: "30000000-0000-4000-8000-000000000001", fullName: "TS. Trần Minh Anh", institutionName: "FPT University", positionTitle: "Giảng viên", academicRole: "LECTURER", verifiedLecturer: true, acceptingMentorships: true, expertiseAreas: ["Machine Learning", "Computer Science"], researchInterests: ["Research methods"], matchedTerms: ["Machine Learning"], sameInstitution: true };
  const anotherMentor = { ...mentor, _id: "30000000-0000-4000-8000-000000000002", fullName: "TS. Nguyễn Hoàng Phúc", institutionName: "Đại học Quốc gia TP. HCM", expertiseAreas: ["Data Science"], researchInterests: ["Applied statistics"], matchedTerms: [], sameInstitution: false };
  const meta = { page: 1, pageSize: 20, total: 0, totalPages: 1 };
  const relationships: unknown[] = [];
  const requests: unknown[] = [], suggestions: unknown[] = [], saved: Record<string, unknown>[] = [], sent: { path: string; body: Record<string, unknown> }[] = [], filters: URLSearchParams[] = [], errors: string[] = [], classifierRequests: unknown[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(user => {
    localStorage.setItem("lumigap.uiLanguage", "vi");
    localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user, tokens: { accessToken: "ui-fixture-token", refreshToken: "ui-fixture-refresh" } } }));
  }, user);
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (request.method() === "PUT" && path.endsWith("/mentorship-discovery")) {
      const input = request.postDataJSON();
      if (!owner) return route.fulfill({ status: 403, json: {} });
      if (input.expectedVersion !== settingsVersion) return route.fulfill({ status: 409, json: {} });
      saved.push(input);
      preview = { ...preview, summary: input.summary, researchAreas: input.researchAreas, expertise: input.expertise, supportTypes: input.supportTypes ?? preview.supportTypes, mentoringNeeds: input.mentoringNeeds, mentorshipProfile: { ...preview.mentorshipProfile, ...input.mentorshipProfile } };
      invitationContext.details.supportTypes = preview.supportTypes;
      invitationContext.details.mentoringNeeds = preview.mentoringNeeds;
      invitationContext.researchAreas = preview.researchAreas;
      discovery = input.discovery;
      settingsVersion++;
      return route.fulfill({ json: { success: true, data: settingsPayload() } });
    }
    if (request.method() === "POST" && path.endsWith("/mentorship-topic-suggestions")) {
      classifierRequests.push(request.postDataJSON());
      return route.fulfill({ status: 503, json: { success: false } });
    }
    if (request.method() === "PUT" && path.endsWith("/academic-support/content/draft")) {
      const input = request.postDataJSON();
      invitationDraft = { ...invitationDraft, message: input.message, dossier: input.dossier, attachments: input.attachmentIds.includes(legacyFile.id) ? [legacyFile] : [], version: invitationDraft.version + 1 };
      return route.fulfill({ json: { success: true, data: invitationDraft } });
    }
    if (request.method() === "POST" && path.endsWith("/mentorships/dossier-preview")) {
      const { dossier, message } = request.postDataJSON();
      return route.fulfill({ json: { success: true, data: {
        presentation: "BRIEF", project: { title: project.title, abstract: dossier.researchSummary, researchAreas: invitationContext.researchAreas,
          details: dossier.discoveryProfileToken ? invitationContext.details : undefined },
        team: { teamMemberCount: 2, sharedMembers: [], representative: null, sharedMembersCount: 0 },
        whyThisLecturer: { message }, expectations: dossier.expectations,
      } } });
    }
    // Exercise real UI requests with isolated fixtures; never contact a lecturer.
    if (request.method() === "POST" && (path.endsWith("/mentorships") || path.endsWith("/mentor-suggestions"))) {
      const body = request.postDataJSON(); sent.push({ path, body });
      if (path.endsWith("/mentor-suggestions")) suggestions.push({ id: "suggestion-1", mentorUser: mentor, suggestedBy: { fullName: user.fullName }, message: body.message });
      else requests.push({ id: "invitation-1", kind: "REQUEST", direction: "PROJECT_TO_LECTURER", status: "PENDING", projectId, project: preview, mentorUser: mentor, requestedBy: { fullName: user.fullName }, message: body.message, createdAt: project.createdAt, actions: { cancel: true } });
      return route.fulfill({ status: 201, json: { success: true, data: {} } });
    }
    if (request.method() !== "GET") return route.fulfill({ status: 405, json: {} });
    let data: unknown = [];
    if (path.endsWith("/auth/me")) data = { user };
    else if (path.endsWith("/academic-profiles/me")) data = { userId: user.id, profileVisibility: privateOwner ? "PRIVATE" : "PUBLIC" };
    else if (path === "/api/v1/projects") data = [project];
    else if (path === `/api/v1/projects/${projectId}`) data = project;
    else if (path.endsWith("/academic-support/content/draft")) data = invitationDraft;
    else if (path.endsWith("/academic-support")) data = { project: preview, canManage: owner, canProvideFeedback: true, accessRole: "TEAM", guidance: [], context: { description: project.description, inclusionCriteria: [], exclusionCriteria: [], items: [], counts: { papers: 0, gaps: 0, evidence: 0, reports: 0, members: 2 }, meta } };
    else if (path.endsWith("/available-mentors")) { filters.push(url.searchParams); data = { items: available ? preview.expertise.includes("Data Science") ? [{ ...anotherMentor, matchedTerms: ["Data Science"] }, mentor] : [mentor, anotherMentor] : [], meta: { ...meta, total: available ? 2 : 0 } }; }
    else if (path.endsWith("/mentorships")) data = { relationships, requests, counts: { active: limited ? 2 : relationships.length, pending: requests.length, incoming: 0 }, policy: { maxActiveMentors: 2, maxPendingRequests: 5 }, requestMeta: meta, relationshipMeta: meta };
    else if (path.endsWith("/mentor-suggestions")) data = { items: suggestions, meta };
    else if (path.endsWith("/mentor-access")) data = { projectId, viewerId: user.id, title: project.title, canManage: owner, policies: [] };
    else if (path.endsWith("/mentor-recommendation/needs")) data = { needs: [], selectedChallenges: [], missingContextHints: [], projectVersion: settingsVersion, aiPolicyAllowed: false };
    else if (path.endsWith("/mentorship-discovery/preview")) data = {
      overview: { title: project.title, summary: preview.summary, researchAreas: preview.researchAreas },
      needs: { mentoringNeeds: preview.mentoringNeeds, supportTypes: preview.supportTypes }, collaborationTerms: {},
      team: privateOwner ? { ...team, consentedMembers: [approvedMember], unsharedMemberCount: 1 } : team };
    else if (path.endsWith("/mentorship-discovery")) { settingsReads++; data = settingsPayload(); }
    else if (path.endsWith("/research-catalog")) data = url.searchParams.get("q") === "Robotics"
      ? [{ id: "40000000-0000-4000-8000-000000000002", name: "Robotics", context: "Engineering", source: "LOCAL" }]
      : [{ id: "40000000-0000-4000-8000-000000000001", name: "Computer Science", context: "Physical Sciences", source: "LOCAL" }];
    else if (path.endsWith("/academic-onboarding/options")) data = { researchAreas: ["Computer Science"] };
    else if (path.endsWith("/workspace")) data = { project: { ...project, id: projectId }, capabilities: { manageProject: owner }, mentors: [] };
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto(`/projects/${projectId}?tab=support${includeTopicSummary ? "&view=find" : ""}`);
  await expect(page).toHaveURL(/tab=support/);
  return { sent, saved, filters, errors, relationships, mentor, classifierRequests, settingsReads: () => settingsReads };
}

for (const { name, width, height, colorScheme, sideBySide } of [
  { name: "desktop light", width: 1440, height: 1000, colorScheme: "light", sideBySide: true },
  { name: "mobile dark", width: 390, height: 844, colorScheme: "dark", sideBySide: false },
] as const) {
  test(`keeps the mentor search summary compact on ${name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    const state = await fixture(page, true, true, false, false, false, true);
    const summary = page.getByRole("region", { name: "Thiết lập tìm cố vấn", exact: true });
    await expect(summary).toHaveCount(1, { timeout: 15_000 });
    await expect(summary.getByText("Đang mở tìm cố vấn")).toBeVisible();
    await expect(summary.getByRole("heading", { name: "Nhóm cần hỗ trợ" })).toBeVisible();
    await expect(summary.getByText("Study design and evaluation")).toBeVisible();
    await expect(summary.getByRole("heading", { name: "Lĩnh vực và chủ đề chia sẻ" })).toBeVisible();
    await expect(summary.getByText("Data Science", { exact: true })).toHaveCount(1);
    await expect(summary.getByText("Software Engineering")).toBeVisible();
    await expect(summary).not.toContainText("Bảo trì phần mềm");
    await expect(summary).not.toContainText("Artificial Intelligence");
    await expect(summary).not.toContainText("taxonomy");
    await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
    expect(await summary.locator(".mentor-discovery-summary-grid").evaluate(node =>
      getComputedStyle(node).gridTemplateColumns.split(" ").length,
    )).toBe(1);
    const results = await page.locator(".mentor-discovery-main").boundingBox();
    const profile = await summary.boundingBox();
    if (sideBySide) {
      expect(profile!.x).toBeGreaterThan(results!.x + results!.width);
      expect(Math.abs(profile!.y - results!.y)).toBeLessThan(4);
    } else {
      expect(profile!.y + profile!.height).toBeLessThanOrEqual(results!.y);
    }
    await page.screenshot({ path: testInfo.outputPath("mentor-search-layout.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await summary.getByRole("heading", { name: "Hồ sơ tìm cố vấn" }).evaluate(node =>
      node.getBoundingClientRect().height <= parseFloat(getComputedStyle(node).lineHeight) * 1.1)).toBe(true);
    await summary.screenshot({ path: testInfo.outputPath("mentor-search-summary.png") });

    await summary.getByRole("button", { name: "Xem như giảng viên" }).click();
    const view = page.getByTestId("mentor-discovery-profile");
    await expect(view).toContainText("Study design and evaluation");
    await expect(view).toContainText("Software Engineering");
    await expect(view).not.toContainText("Private research context");
    await expect(view).not.toContainText("Artificial Intelligence");
    await page.getByRole("button", { name: "Đóng hồ sơ" }).click();
    await summary.getByRole("button", { name: "Chỉnh sửa thiết lập tìm cố vấn" }).click();
    const settings = page.getByRole("dialog", { name: "Thiết lập tìm cố vấn" });
    await expect(settings).toBeVisible();
    await expect(settings.getByRole("tablist")).toHaveCount(0);
    await expect(settings.getByRole("heading", { name: "Giới thiệu nhóm" })).toBeVisible();
    await settings.screenshot({ path: testInfo.outputPath("mentor-wizard-intro.png") });
    await settings.getByRole("searchbox", { name: "Tìm thêm lĩnh vực hoặc chủ đề" }).fill("Robotics");
    await settings.getByRole("button", { name: /Robotics Engineering/ }).click();
    await expect(settings.getByRole("button", { name: "Robotics", exact: true })).toHaveAttribute("aria-pressed", "true");
    const topic = settings.getByRole("button", { name: "Artificial Intelligence", exact: true });
    await expect(topic).toHaveAttribute("aria-pressed", "false");
    await topic.click();
    await settings.getByRole("button", { name: "Tiếp tục" }).click();
    await settings.getByRole("textbox", { name: /Ghi chú bổ sung cho cố vấn/ }).fill("Hai buổi trực tuyến mỗi tháng");
    await settings.getByRole("button", { name: "Tiếp tục" }).click();
    await expect(view).toContainText("Artificial Intelligence");
    await expect(view).toContainText("Robotics");
    await expect(view).toContainText("Hai buổi trực tuyến mỗi tháng");
    expect(await settings.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await settings.screenshot({ path: testInfo.outputPath("mentor-profile-review.png") });
    expect(state.saved).toHaveLength(0);
    expect(state.errors).toEqual([]);
  });
}

test("owner finds mentors directly from the project, filters and sends an invitation", async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const state = await fixture(page);
  await expect(page.getByRole("tab", { name: "Hướng dẫn nghiên cứu", exact: true })).toHaveAttribute("aria-selected", "true", { timeout: 15000 });
  await expect(page.getByRole("heading", { name: "Giảng viên đang nhận hướng dẫn", exact: true })).toBeInViewport({ timeout: 12000 });
  await expect(page.locator(".mentor-result")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Quyền chia sẻ hồ sơ", exact: true })).toHaveCount(0);
  await expect(page.locator(".mentor-result").first().getByLabel("Chuyên môn & lĩnh vực")).toContainText("Machine Learning");
  await expect(page.getByRole("combobox", { name: "Lĩnh vực nghiên cứu", exact: true })).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Thêm hướng dẫn", exact: true })).not.toBeVisible();
  await expect(page.getByText("TS. Trần Minh Anh", { exact: true })).toBeVisible();
  const discoveryProfile = page.getByRole("region", { name: "Thiết lập tìm cố vấn", exact: true });
  await expect(discoveryProfile).toBeVisible();
  await expect(discoveryProfile.getByRole("link", { name: /bật công khai/ })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("student-finder.png") });
  await page.getByRole("button", { name: /^Bộ lọc/ }).click();
  await page.getByRole("combobox", { name: "Lĩnh vực nghiên cứu", exact: true }).selectOption("Computer Science");
  await expect.poll(() => state.filters.at(-1)?.get("area")).toBe("Computer Science");
  await page.getByRole("button", { name: /^Bộ lọc/ }).click();
  await expect(page.getByRole("button", { name: "Bỏ bộ lọc: Computer Science", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Bộ lọc/ }).click();
  await page.getByRole("combobox", { name: "Kỹ năng hoặc phương pháp", exact: true }).fill("Phân tích định tính");
  await expect.poll(() => state.filters.at(-1)?.get("technology")).toBe("Phân tích định tính");
  await page.getByRole("button", { name: /^Bộ lọc/ }).click();
  await page.locator(".mentor-result").first().getByRole("button", { name: "Mời giảng viên hướng dẫn", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Mời giảng viên hướng dẫn" });
  await expect(dialog.locator("#invite-summary")).toHaveValue("Approved research summary for mentors");
  const projectDetails = dialog.getByRole("checkbox", { name: "Đính kèm hồ sơ tìm cố vấn" });
  await expect(projectDetails).toBeChecked();
  await expect(dialog).toContainText("Chọn cách lấy mẫu");
  await expect(dialog).toContainText("Hai buổi trực tuyến mỗi tháng");
  await expect(dialog).toContainText("Góp ý thiết kế nghiên cứu");
  await projectDetails.uncheck();
  await expect(dialog).not.toContainText("Góp ý thiết kế nghiên cứu");
  await projectDetails.check();
  await expect(dialog).not.toContainText("Private research context");
  await expect(dialog).not.toContainText("preview@example.org");
  await expect(dialog).not.toContainText("Gioi-thieu.pdf");
  await dialog.locator("#invite-message").fill("Nhóm em cần hướng dẫn về thiết kế nghiên cứu.");
  await dialog.getByRole("button", { name: "Xem trước lời mời", exact: true }).click();
  const preview = page.getByTestId("invitation-composer-preview-dialog");
  await expect(preview).toContainText("Chọn cách lấy mẫu");
  await expect(preview).toContainText("Hai buổi trực tuyến mỗi tháng");
  await expect(preview).not.toContainText("Private research context");
  await preview.screenshot({ path: testInfo.outputPath("invitation-preview.png") });
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await dialog.getByRole("button", { name: "Gửi lời mời hướng dẫn", exact: true }).click();
  await expect(dialog).not.toBeVisible({ timeout: 20000 });
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0]!.path).toBe(`/api/v1/projects/${projectId}/mentorships`);
  expect(state.sent[0]!.body).toMatchObject({ mentorUserId: "30000000-0000-4000-8000-000000000001", message: "Nhóm em cần hướng dẫn về thiết kế nghiên cứu.", expectedPreviewToken: "fixture-details-token", attachmentIds: [], dossier: { discoveryProfileToken: "fixture-details-token", sharedNeedScopeIds: ["specific-" + "a".repeat(64)], expectations: { supportAreas: ["DATA_ANALYSIS"] }, researchSummary: "Approved research summary for mentors", shareProjectDetails: true } });
  expect(state.sent[0]!.body.idempotencyKey).toBeTruthy();
  expect(state.errors).toEqual([]);
});

test("member suggests a mentor without sending an official invitation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page, false);
  await expect(page.getByRole("button", { name: "Chỉnh sửa nhu cầu", exact: true })).toHaveCount(0);
  expect(state.settingsReads()).toBe(0);
  await expect(page.getByRole("button", { name: "Mời giảng viên hướng dẫn", exact: true })).toHaveCount(0);
  await page.locator(".mentor-result").first().getByRole("button", { name: "Đề xuất cố vấn", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("textarea").fill("Cô có chuyên môn phù hợp với hướng nghiên cứu của nhóm.");
  await dialog.getByRole("button", { name: "Gửi đề xuất", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(state.sent[0]!.path).toBe(`/api/v1/projects/${projectId}/mentor-suggestions`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(state.errors).toEqual([]);
});


test("guided mentor discovery keeps drafts private until the team publishes the brief", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const state = await fixture(page, true, true, false, true, true);
  const privacyLink = page.getByRole("region", { name: "Thiết lập tìm cố vấn", exact: true }).getByRole("link", { name: "Mở cài đặt để bật công khai (tab mới)" });
  await expect(privacyLink).toHaveAttribute("href", "/settings/security#academic-profile-visibility");
  await expect(privacyLink).toHaveAttribute("target", "_blank");
  await page.getByRole("button", { name: "Chỉnh sửa thiết lập tìm cố vấn", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Thiết lập tìm cố vấn" });
  await expect(form.getByRole("heading", { name: "Giới thiệu nhóm" })).toBeVisible();
  await expect(form).not.toContainText("Private research context");
  await expect(form.getByRole("searchbox")).toHaveCount(1);
  await expect(form).toContainText("12 · Chưa xác định giai đoạn");
  await expect(form.getByRole("radio")).toHaveCount(0);
  const projectField = form.getByRole("button", { name: "Computer Science", exact: true });
  await expect(projectField).toHaveAttribute("aria-pressed", "false");
  await projectField.click();
  await expect(projectField).toHaveAttribute("aria-pressed", "true");
  await expect(form.getByText("Lĩnh vực và chủ đề chia sẻ")).toBeVisible();
  await projectField.click();
  await expect(projectField).toHaveAttribute("aria-pressed", "false");
  await expect(form.getByRole("button", { name: "Artificial Intelligence", exact: true })).toHaveAttribute("aria-pressed", "false");
  await projectField.click();
  await page.screenshot({ path: testInfo.outputPath("desktop-idea.png") });
  await form.getByRole("button", { name: /Dùng tiêu đề gợi ý/ }).click();
  await expect(form.getByRole("textbox", { name: "Tiêu đề giới thiệu nghiên cứu" })).toHaveValue(suggestedTitle);
  await form.getByRole("button", { name: "Dùng gợi ý" }).click();
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await form.getByRole("checkbox", { name: "Chưa xác định nhu cầu cụ thể, mong được cố vấn định hướng thêm" }).check();
  const topicHelp = form.getByRole("checkbox", { name: "Giúp nhóm chọn hoặc làm rõ đề tài" });
  await expect(topicHelp).not.toBeChecked();
  await topicHelp.check();
  const extraGuidance = form.getByRole("checkbox", { name: "Mong được cố vấn định hướng thêm", exact: true });
  await expect(extraGuidance).toBeChecked();
  await extraGuidance.uncheck();
  await extraGuidance.check();
  await expect(topicHelp).toBeChecked();
  await topicHelp.uncheck();
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(form.getByRole("heading", { name: "Xem lại hồ sơ tìm cố vấn" })).toBeVisible();
  const profile = form.getByTestId("mentor-discovery-profile");
  await expect(profile).toContainText("Computer Science");
  await expect(profile).toContainText(suggestedTitle);
  await expect(profile).toContainText(beginnerSummary);
  await expect(profile).toContainText("Trần Minh Anh");
  await expect(profile).not.toContainText("Khám phá đề tài");
  await expect(profile).not.toContainText("chưa chia sẻ");
  await expect(profile.getByTestId("team-dossier-member")).toHaveCount(1);
  await expect(profile.getByTestId("team-dossier-member")).not.toContainText(approvedLeader.fullName);
  await expect(form.getByRole("link", { name: "Mở cài đặt để bật công khai (tab mới)" })).toHaveAttribute("href", "/settings/security#academic-profile-visibility");
  await profile.getByRole("button", { name: "Sửa mong muốn được hướng dẫn" }).click();
  await expect(form.getByRole("heading", { name: "Nhóm muốn cố vấn giúp gì?" })).toBeVisible();
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  expect(state.saved).toHaveLength(0);
  await expect(form.getByRole("checkbox")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("student-after.png") });
  await form.getByRole("button", { name: "Lưu nháp" }).click();
  await expect.poll(() => state.saved.length).toBe(1);
  expect(state.saved[0]).toMatchObject({ discovery: "CLOSED", researchAreas: ["Computer Science"], supportTypes: [], mentorshipProfile: { supportUndecided: true, discoveryTitle: suggestedTitle } });
  expect(state.saved[0]).not.toHaveProperty("researchClassification");
  expect(state.saved[0]).not.toHaveProperty("title");
  expect(state.saved[0]?.mentorshipProfile).not.toHaveProperty("prospectiveAccess");
  await expect(form.getByText("Bổ sung hồ sơ", { exact: true })).toHaveCount(0);
  await expect(form.getByText("Tinh chỉnh chuyên môn tìm kiếm", { exact: true })).toHaveCount(0);
  await expect(form.getByText("Lĩnh vực và chủ đề (tùy chọn)", { exact: true })).toHaveCount(0);
  await expect(form.getByText("Lĩnh vực và chủ đề nghiên cứu", { exact: true })).toHaveCount(0);
  await expect(form.getByText("Gợi ý chủ đề nghiên cứu", { exact: true })).toHaveCount(0);
  expect(state.classifierRequests).toHaveLength(0);
  await expect(profile).toContainText("Computer Science");
  await expect(profile).toContainText("Kỹ thuật phần mềm");
  await form.evaluate(element => { element.scrollTop = 0; });
  await expect(form.getByRole("button", { name: "Lưu và mở tìm cố vấn" })).toBeInViewport();
  await form.getByRole("button", { name: "Lưu và mở tìm cố vấn" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText("TS. Trần Minh Anh", { exact: true })).toBeVisible();
  expect(state.saved[1]).toMatchObject({
    discovery: "SEEKING_MENTOR",
    researchAreas: ["Computer Science"],
    mentorshipProfile: { prospectiveAccess: { preset: "ADVISOR" } },
  });
  expect(state.saved[1]).not.toHaveProperty("researchClassification");
  expect(state.sent).toEqual([]);
  await page.getByRole("button", { name: "Chỉnh sửa thiết lập tìm cố vấn", exact: true }).click();
  await expect(form.getByRole("heading", { name: "Giới thiệu nhóm" })).toBeVisible();
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(form.getByRole("checkbox", { name: /Chưa xác định nhu cầu cụ thể/ })).toBeChecked();
  await form.getByRole("button", { name: "Quay lại", exact: true }).click();
  await form.getByRole("button", { name: "Ẩn hồ sơ", exact: true }).click();
  await expect(form).toContainText("Đang ẩn khỏi khám phá");
  expect(state.saved[2]).toMatchObject({ discovery: "CLOSED", researchAreas: ["Computer Science"] });
  expect(state.errors).toEqual([]);
});

test("empty mentor search keeps filters available and explains the result", async ({ page }) => {
  await fixture(page, true, false);
  await expect(page.getByText("Chưa tìm thấy giảng viên phù hợp đang nhận lời mời.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Xóa bộ lọc", exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Tìm cố vấn đang nhận nhóm", exact: true }).fill("No match");
  await expect(page.getByText("Không có mentor đang nhận nhóm phù hợp với bộ lọc.", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Tìm cố vấn đang nhận nhóm", exact: true })).toBeVisible();
  await page.locator(".mentor-empty-state").getByRole("button", { name: "Xóa bộ lọc", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Tìm cố vấn đang nhận nhóm", exact: true })).toHaveValue("");
});

test("mentor limit keeps lecturer profiles available while preventing new invitations", async ({ page }) => {
  await fixture(page, true, true, true);
  await expect(page.locator(".mentor-result")).toHaveCount(2, { timeout: 15000 });
  await expect(page.locator(".mentor-result").first().getByRole("button", { name: "Mời giảng viên hướng dẫn", exact: true })).toBeDisabled();
  await expect(page.locator(".mentor-result").first().getByRole("link", { name: "TS. Trần Minh Anh", exact: true })).toHaveAttribute("href", /\/academics\//);
});


test("guided mentor discovery keeps mobile dark-mode input after a failed save", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const state = await fixture(page, true, true, false, true);
  let fail = true;
  await page.route("**/mentorship-discovery", async route => {
    if (route.request().method() === "PUT" && fail) return route.fulfill({ status: 500, json: { success: false } });
    return route.fallback();
  });
  await page.getByRole("button", { name: "Chỉnh sửa thiết lập tìm cố vấn", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Thiết lập tìm cố vấn" });
  await form.getByRole("textbox", { name: /^Nhóm đang nghiên cứu gì/ }).fill("Nhóm muốn tìm hiểu cách hỗ trợ sinh viên học tập bằng AI.");
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await form.getByRole("checkbox", { name: "Hướng dẫn cách thực hiện nghiên cứu" }).check();
  const needs = form.getByRole("textbox", { name: /Ghi chú bổ sung cho cố vấn/ });
  await expect(needs).toHaveValue("");
  await form.getByRole("button", { name: "Thêm ghi chú hỗ trợ đã lưu" }).click();
  await expect(needs).toHaveValue("Nhóm cần làm rõ cách lấy mẫu.");
  await expect(form.getByRole("button", { name: "Thêm ghi chú hỗ trợ đã lưu" })).toHaveCount(0);
  await needs.fill("Cần cố vấn góp ý phương pháp mỗi tuần.");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(form.getByRole("button", { name: "Tiếp tục" })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("mobile-dark-needs.png") });
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(form.getByRole("checkbox")).toHaveCount(0);
  await expect(form.getByRole("checkbox", { name: "Nhận đề nghị hướng dẫn trực tiếp" })).toHaveCount(0);
  await form.getByRole("button", { name: "Lưu và mở tìm cố vấn" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form).toContainText("Cần cố vấn góp ý phương pháp mỗi tuần.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  fail = false;
  await form.getByRole("button", { name: "Lưu và mở tìm cố vấn" }).click();
  await expect(form).toBeHidden();
  expect(state.saved[0]).toMatchObject({ discovery: "SEEKING_MENTOR", mentoringNeeds: "Cần cố vấn góp ý phương pháp mỗi tuần.", mentorshipProfile: { prospectiveAccess: { preset: "ADVISOR" } } });
  expect(state.sent).toEqual([]);
  expect(state.errors).toEqual([]);
});

test("keeps catalogue and specific needs in one draft until the final save", async ({ page }, testInfo) => {
  const state = await fixture(page);
  await page.getByRole("button", { name: "Chỉnh sửa thiết lập tìm cố vấn" }).click();
  const form = page.getByRole("dialog", { name: "Thiết lập tìm cố vấn" });
  await form.getByRole("searchbox").fill("Robotics");
  await form.getByRole("button", { name: /Robotics Engineering/ }).click();
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await form.getByRole("button", { name: "Phân tích & thêm nhu cầu cụ thể" }).click();
  await form.getByRole("button", { name: "Thêm nhu cầu khác" }).click();
  await form.getByLabel("Tên nhu cầu", { exact: true }).fill("Đánh giá mẫu");
  await form.getByLabel(/Cần góp ý việc gì/).fill("Đánh giá độ đại diện của mẫu khảo sát");
  await form.getByRole("button", { name: "Thêm để rà soát" }).click();
  const task = form.locator("[data-research-need]");
  await task.screenshot({ path: testInfo.outputPath("specific-need-actions.png") });
  await task.getByRole("button", { name: "Xác nhận và chia sẻ", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(task.getByRole("button", { name: "Giữ riêng" })).toBeVisible();
  await expect(task.locator(".research-needs-task-actions")).toHaveCSS("display", "grid");
  expect(await form.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await task.screenshot({ path: testInfo.outputPath("specific-need-mobile.png") });
  await expect(task.getByRole("checkbox")).toHaveCount(0);
  await expect(task).toContainText("Có trong hồ sơ tìm cố vấn");
  await form.getByRole("button", { name: "Áp dụng vào bản nháp" }).click();
  await expect(form.getByText("Đánh giá mẫu", { exact: true })).toBeVisible();
  await form.getByRole("button", { name: "Quay lại", exact: true }).click();
  await expect(form.getByRole("button", { name: "Robotics", exact: true })).toHaveAttribute("aria-pressed", "true");
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await form.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(form.getByTestId("mentor-discovery-profile")).toContainText("Đánh giá mẫu");
  expect(state.saved).toHaveLength(0);
  await form.getByRole("button", { name: "Lưu để mời trực tiếp" }).click();
  await expect(form).toBeHidden();
  expect(state.saved).toHaveLength(1);
  expect(state.saved[0]).toMatchObject({
    researchClassification: { nodeIds: ["40000000-0000-4000-8000-000000000002"] },
    researchNeeds: { needs: [{ title: "Đánh giá mẫu", status: "CONFIRMED", sharedWithMentors: true }] }, expectedVersion: 1,
  });
});

test("declares three areas once, saves for a direct invitation, and opens with those areas selected", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const state = await fixture(page);
  await page.getByRole("button", { name: "Chỉnh sửa thiết lập tìm cố vấn", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Thiết lập tìm cố vấn" });
  await dialog.getByRole("button", { name: "Tiếp tục" }).click();
  const labels = ["Giúp nhóm tìm và hiểu tài liệu", "Hướng dẫn cách thực hiện nghiên cứu", "Góp ý và hoàn thiện bài nghiên cứu"];
  for (const label of labels) await dialog.getByRole("checkbox", { name: label, exact: true }).check();
  await dialog.getByRole("button", { name: "Tiếp tục" }).click();
  for (const label of labels) await expect(dialog.getByTestId("mentor-discovery-profile")).toContainText(label);
  await dialog.getByRole("button", { name: "Lưu để mời trực tiếp" }).click();
  await expect(dialog).toBeHidden();
  expect(state.saved[0]).toMatchObject({ discovery: "CLOSED", supportTypes: ["LITERATURE_REVIEW", "RESEARCH_METHODOLOGY", "ACADEMIC_WRITING"] });
  await page.locator(".mentor-result").first().getByRole("button", { name: "Mời giảng viên hướng dẫn", exact: true }).click();
  const invite = page.getByRole("dialog", { name: "Mời giảng viên hướng dẫn" });
  await expect(invite.getByRole("checkbox", { name: "Đính kèm hồ sơ tìm cố vấn" })).toBeChecked();
  for (const label of labels) await expect(invite.getByText(label, { exact: true })).toHaveCount(1);
  expect(state.sent).toEqual([]);
  await invite.getByRole("button", { name: "Hủy", exact: true }).click();
  state.relationships.push({
    kind: "RELATIONSHIP", id: "active-mentor", status: "ACTIVE", projectId, mentorRole: "UNASSIGNED",
    mentorUser: state.mentor, actions: {}, startedAt: "2026-10-14T08:00:00Z",
    initialAgreement: {
      agreedSupportAreas: ["LITERATURE_REVIEW"],
      sharedSupportAreas: ["LITERATURE_REVIEW", "ACADEMIC_WRITING"],
      sharedNeeds: [{ id: "specific-task", scopeId: "specific-task-v1", title: "Rà soát quy tắc lấy mẫu" }],
      needConfirmations: [{ needId: "specific-task-v1", needTitle: "Rà soát quy tắc lấy mẫu", response: "NEEDS_DISCUSSION" }],
    },
  });
  await page.goto(`/projects/${projectId}?tab=support&view=mentors`);
  const active = page.getByRole("tabpanel", { name: /Cố vấn của nhóm/ });
  await expect(active.getByText("Có thể hỗ trợ", { exact: false }).first()).toBeVisible();
  await expect(active.getByText("Cần trao đổi thêm", { exact: false }).first()).toBeVisible();
  await expect(active.getByText("Chưa thống nhất", { exact: false }).first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("active-mentorship.png") });
});

test("verified lecturer sees the same approved discovery profile with academic data only by consent", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const lecturer = { id: "lecturer", fullName: "TS. Phạm Bảo Ngọc", academicRole: "LECTURER", lecturerWorkspaceEligible: true, accountStatus: "ACTIVE", email: "lecturer@example.org", role: "user", systemRole: "USER", emailVerifiedAt: "2026-10-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"] };
  await page.addInitScript(user => {
    localStorage.setItem("lumigap.uiLanguage", "vi");
    localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user, tokens: { accessToken: "lecturer-fixture", refreshToken: "lecturer-refresh" } } }));
  }, lecturer);
  const preview = { id: projectId, title: "12", discoveryTitle: suggestedTitle, summary: beginnerSummary, researchAreas: ["Computer Science"], teamMemberCount: 2, sharedProfileCount: 1, supportUndecided: true, stage: "PLANNING", hasProspectiveAccessPolicy: true };
  const specific = { id: "method-detail", scopeId: "specific-approved-method", title: "Rà soát tiêu chí chọn tài liệu", description: "Góp ý quy tắc đưa vào và loại trừ." };
  const submitted: unknown[] = [];
  let teamProfilesAvailable = false;
  const dossier = {
    projectId, overview: preview, team, discoveryVersion: 2,
    needs: { sharedCollaboration: "Hai buổi trực tuyến mỗi tháng", supportTypes: [], supportUndecided: true, availableRoles: ["UNASSIGNED"], researchSupportNeeds: [specific] },
    collaborationTerms: { canDirectPropose: true, prospectiveAccess: { policyHash: "a".repeat(64), preset: "ADVISOR",
      permissions: ["OVERVIEW_VIEW"], expiresAt: null } },
    viewerState: { canPropose: true },
  };
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = [];
    if (path.endsWith("/auth/me")) data = { user: lecturer };
    if (path.endsWith("/academic-profiles/me")) data = { academicRole: "LECTURER", academicRoleVerificationStatus: "VERIFIED", verificationStatuses: { position: "VERIFIED" } };
    if (path.endsWith("/academic-support/preferences")) data = { acceptingMentorships: true };
    if (path.endsWith("/academic-support/opportunities")) data = { items: [preview], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } };
    if (path.endsWith("/academic-support/opportunities/" + projectId)) {
      data = teamProfilesAvailable ? dossier : {
        ...dossier,
        team: { teamMemberCount: 2, consentedMembers: [], unsharedMemberCount: 2 },
      };
    }
    if (route.request().method() === "POST" && path.endsWith("/mentorship-proposals")) {
      submitted.push(route.request().postDataJSON());
      data = { id: "proposal", status: "PENDING" };
    }
    if (path.endsWith("/academic-support/workspace")) data = { summary: {}, projects: [], work: { items: [] } };
    if (path.endsWith("/academic-support/mine")) data = { requests: [], relationships: [], counts: { active: 0, incoming: 0 } };
    return route.fulfill({ json: { success: true, data } });
  });
  await page.goto("/mentor-workspace?view=discover");
  const list = page.getByTestId("mentor-discovery-profile");
  await expect(list).toContainText(suggestedTitle);
  await expect(list).not.toContainText("hồ sơ chia sẻ");
  await page.getByRole("button", { name: "Xem hồ sơ nhóm và thành viên" }).click();
  const dialog = page.getByRole("dialog", { name: suggestedTitle });
  const profile = dialog.getByTestId("mentor-discovery-profile");
  await expect(profile.getByText("Hiện chưa có hồ sơ học thuật nào để xem.")).toBeVisible();
  await expect(profile.getByTestId("team-dossier-member")).toHaveCount(0);
  await expect(profile).not.toContainText(approvedLeader.fullName);
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  teamProfilesAvailable = true;
  await page.getByRole("button", { name: "Xem hồ sơ nhóm và thành viên" }).click();
  for (const value of [specific.title, "Hai buổi trực tuyến mỗi tháng", suggestedTitle, "Computer Science", "2 thành viên", beginnerSummary, "Mong được cố vấn định hướng thêm.", approvedMember.fullName, approvedMember.programName, "Python"]) {
    await expect(profile).toContainText(value);
  }
  await expect(profile.getByRole("heading", { name: "Hồ sơ học thuật của thành viên" })).toBeVisible();
  const profiles = profile.getByTestId("team-dossier-member");
  await expect(profiles).toHaveCount(2);
  await expect(profile.getByText("Hiện chưa có hồ sơ học thuật nào để xem.")).toHaveCount(0);
  await expect(profiles.first()).toContainText(approvedLeader.fullName);
  await expect(profiles.first().getByRole("link")).toHaveAttribute("href", approvedLeader.profileUrl);
  await expect(profiles.last().getByRole("link")).toHaveAttribute("href", approvedMember.profileUrl);
  await expect(profile).not.toContainText(/chưa chia sẻ|chấp thuận|Khám phá đề tài|Quyền truy cập/);
  await expect(dialog.getByRole("button", { name: "Đề nghị hướng dẫn" })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("lecturer-after.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(dialog.getByRole("button", { name: "Đề nghị hướng dẫn" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("lecturer-mobile-dark.png") });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog.getByRole("button", { name: "Đề nghị hướng dẫn" }).click();
  const offer = page.getByRole("dialog");
  await offer.getByLabel(specific.title, { exact: false }).selectOption("NEEDS_DISCUSSION");
  await offer.locator("#formal-proposal-message").fill("Cô muốn trao đổi thêm với nhóm về quy tắc lựa chọn tài liệu trước khi thống nhất.");
  const consent = offer.locator('input[type="checkbox"]').last();
  await consent.check();
  await page.screenshot({ path: testInfo.outputPath("lecturer-proposal.png") });
  await offer.locator('button[type="submit"]').click();
  await expect.poll(() => submitted.length).toBe(1);
  expect(submitted[0]).toMatchObject({ expectedDiscoveryVersion: 2, expectedPolicyHash: "a".repeat(64), supportAreas: [],
    needConfirmations: [{ needId: specific.scopeId, response: "NEEDS_DISCUSSION" }] });
  expect(errors).toEqual([]);
});
