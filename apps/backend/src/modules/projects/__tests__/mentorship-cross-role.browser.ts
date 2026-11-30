import { expect } from "vitest";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright";

type Session = { user: { id: string; systemRole: string; fullName: string }; tokens: { accessToken: string; refreshToken: string } };
export async function runCrossRoleMentorship(input: { base: string; projectId: string; accessId: string; paperId: string; gapId: string; owner: Session; member: Session; mentor: Session; mentorB: Session; outsider: Session }) {
  const browser = await chromium.launch({ headless: true, channel: process.env.E2E_CHROME_CHANNEL ?? "chrome" });
  const output = resolve(process.cwd(), "../../docs/audits/2026-11-30-cross-role-mentorship");
  await mkdir(output, { recursive: true });
  const ui = process.env.CROSS_ROLE_BROWSER_URL ?? "http://127.0.0.1:8091";
  const errors: string[] = [];
  const project = `/projects/${input.projectId}`;
  const guidance = `${project}?tab=chat&channel=mentors&guidance=1&mentorAccess=${input.accessId}`;
  const setup = async (role: "owner" | "member" | "mentor" | "mentorB" | "outsider") => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await context.addInitScript(session => { (globalThis as unknown as { localStorage: { setItem(key: string, value: string): void } }).localStorage.setItem("lumigap.uiLanguage", "en"); (globalThis as unknown as { localStorage: { setItem(key: string, value: string): void } }).localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: session })); }, input[role]);
    const page = await context.newPage(); page.on("pageerror", error => errors.push(error.message));
    // Transport only: every response comes from the real authenticated HTTP API and PostgreSQL.
    await page.route("**/api/v1/**", async route => { const url = new URL(route.request().url()); const response = await route.fetch({ url: input.base + url.pathname + url.search }); await route.fulfill({ response }); });
    return page;
  };
  const visit = (page: Page, path: string) => page.goto(ui + path);
  const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
  const waitText = async (page: Page, text: string) => { await page.getByText(text, { exact: false }).first().waitFor(); };
  const compose = async (page: Page, title: string, text: string, kind = "QUESTION") => {
    await button(page, input.mentor.user.id === (await page.evaluate(() => JSON.parse((globalThis as unknown as { localStorage: { getItem(key: string): string } }).localStorage.getItem("trend-auth")).state.user.id)) ? "Suggest research work" : "Ask a question / update progress").click();
    await page.getByLabel("Type of guidance", { exact: true }).selectOption(kind);
    await page.getByLabel("Topic", { exact: true }).fill(title);
    if (kind === "CHECK_IN") await page.getByLabel("Completed work", { exact: true }).fill(text);
    else await page.getByLabel("Research context and support needed", { exact: true }).fill(text);
  };
  try {
    const owner = await setup("owner"), member = await setup("member"), mentor = await setup("mentor"), mentorB = await setup("mentorB"), outsider = await setup("outsider");
    await visit(member, `${project}?tab=support&view=mentors&mentorAccess=${input.accessId}`);
    await compose(member, "Progress on research sources", "Compared the selected research protocols.", "CHECK_IN");
    await button(member, "Send to conversation").click(); await waitText(member, "Progress on research sources");
    await visit(mentor, "/notifications");
    await mentor.getByRole("button").filter({ hasText: "Research guidance update" }).first().click(); await waitText(mentor, "Progress on research sources");
    expect(new URL(mentor.url()).searchParams.get("mentorAccess")).toBe(input.accessId);
    expect(new URL(mentor.url()).searchParams.has("feedback")).toBe(true);
    await mentor.getByLabel("Response or follow-up", { exact: true }).fill("Please describe the comparison controls."); await button(mentor, "Send response").click(); await waitText(mentor, "Please describe the comparison controls.");
    const threadPath = new URL(mentor.url()).pathname + new URL(mentor.url()).search;
    await visit(member, threadPath); await waitText(member, "Please describe the comparison controls.");
    await member.screenshot({ path: resolve(output, "member-progress-response.png"), fullPage: true });
    await visit(mentorB, threadPath); await pageHasNoText(mentorB, "Compared the selected research protocols.");
    await visit(outsider, threadPath); await pageHasNoText(outsider, "Compared the selected research protocols.");
    await visit(owner, guidance); await compose(owner, "How should we compare the methods?", "Which control conditions should our research record?"); await button(owner, "Send to conversation").click(); await waitText(owner, "How should we compare the methods?");
    await visit(mentor, `/mentor-workspace?view=work&workProjectId=${input.projectId}&workStatus=ACTIONABLE`); await waitText(mentor, "How should we compare the methods?");
    await visit(mentor, guidance); await mentor.getByText("How should we compare the methods?", { exact: true }).click(); await mentor.getByLabel("Response or follow-up", { exact: true }).fill("Record the same dataset and evaluation criteria."); await button(mentor, "Send response").click(); await waitText(mentor, "Record the same dataset and evaluation criteria.");
    await visit(owner, new URL(mentor.url()).pathname + new URL(mentor.url()).search); await owner.getByLabel("Response or follow-up", { exact: true }).fill("We agreed on the controls and recorded them."); await button(owner, "Respond and resolve").click(); await waitText(owner, "Resolved");
    await visit(mentor, guidance); await compose(mentor, "Implement the comparison protocol", "Draft and test the controlled comparison.", "SUGGESTION"); await mentor.getByLabel("LumiGap paper link or ID (optional)", { exact: true }).fill(input.paperId); await button(mentor, "Send to conversation").click(); await waitText(mentor, "Implement the comparison protocol");
    await visit(owner, guidance); await owner.getByText("Implement the comparison protocol", { exact: true }).click();
    await owner.getByLabel("Response or follow-up", { exact: true }).fill("We accept and will implement this protocol."); await button(owner, "Accept suggestion").click(); await waitText(owner, "Accepted by the team");
    await button(owner, "Add to literature for screening").click(); await waitText(owner, "View in project literature");
    const suggestionPath = new URL(owner.url()).pathname + new URL(owner.url()).search;
    await owner.getByRole("link", { name: "Prepare a task from this suggestion", exact: true }).click();
    await owner.getByLabel("Task title", { exact: true }).fill("Implement comparison from mentor feedback");
    await owner.screenshot({ path: resolve(output, "task-before-result.png"), fullPage: true });
    const expandTask = button(owner, "Add description, assignee and details"); if (await expandTask.count()) await expandTask.click();
    await owner.locator(".task-properties select").first().selectOption("DONE"); await button(owner, "Save task").click();
    await visit(owner, suggestionPath); await waitText(owner, "Linked task: Implement comparison from mentor feedback");
    await owner.getByLabel("Response or follow-up", { exact: true }).fill("We implemented the comparison protocol and recorded the results."); await button(owner, "Report result and resolve").click(); await waitText(owner, "Resolved");
    await visit(mentor, suggestionPath); await waitText(mentor, "We implemented the comparison protocol and recorded the results.");
    expect(await mentor.getByRole("link", { name: /Linked task/ }).count()).toBe(0);
    await mentor.screenshot({ path: resolve(output, "mentor-result-desktop.png"), fullPage: true });
    await member.setViewportSize({ width: 390, height: 844 }); await visit(member, suggestionPath); await member.evaluate(() => (globalThis as unknown as { document: { documentElement: { classList: { add(name: string): void } } } }).document.documentElement.classList.add("dark")); await waitText(member, "We implemented the comparison protocol and recorded the results.");
    expect(await member.evaluate(() => { const view = globalThis as unknown as { document: { documentElement: { scrollWidth: number } }; innerWidth: number }; return view.document.documentElement.scrollWidth <= view.innerWidth; })).toBe(true);
    const surface = await member.locator('.project-conversation').boundingBox(), result = await member.locator('.research-guidance-response').boundingBox();
    expect(Boolean(surface && result && result.y + result.height <= surface.y + surface.height)).toBe(true);
    await member.screenshot({ path: resolve(output, "member-result-mobile-dark.png"), fullPage: true });
    await visit(owner, `${project}?tab=gaps&gap=${input.gapId}`);
    await owner.getByLabel("Mentor", { exact: true }).selectOption(input.accessId);
    await button(owner, "Share this candidate with the selected mentor").click();
    await owner.getByRole("link", { name: "Ask about this shared candidate", exact: true }).click();
    await owner.getByLabel("Topic", { exact: true }).fill("Please challenge the gap assumptions");
    await owner.getByLabel("Research context and support needed", { exact: true }).fill("Which control assumptions need stronger evidence?");
    await button(owner, "Send to conversation").click(); await waitText(owner, "Please challenge the gap assumptions");
    await visit(mentor, guidance); await mentor.getByText("Please challenge the gap assumptions", { exact: true }).click();
    await waitText(mentor, "Related shared artifact (optional): Controls in reproducible research");
    await mentor.getByLabel("Response or follow-up", { exact: true }).fill("Review the source populations before claiming a gap."); await button(mentor, "Send response").click();
    const gapThread = new URL(mentor.url()).pathname + new URL(mentor.url()).search;
    await visit(member, gapThread); await waitText(member, "Review the source populations before claiming a gap.");
    await visit(mentorB, gapThread); await pageHasNoText(mentorB, "Which control assumptions need stronger evidence?");
    // Revoke the exact share through the existing owner sharing UI, not a test-only endpoint.
    await visit(owner, `${project}?tab=support&view=access&mentorAccess=${input.accessId}`);
    const sharing = owner.getByRole("dialog");
    await sharing.getByRole("button", { name: "Ngừng chia sẻ", exact: true }).click();
    const revoke = owner.getByRole("dialog").filter({ hasText: "Ngừng chia sẻ tài liệu với" });
    await revoke.getByRole("checkbox").check(); await revoke.getByRole("button", { name: "Xác nhận ngừng chia sẻ", exact: true }).click();
    await visit(mentor, gapThread); await pageHasNoText(mentor, "Which control assumptions need stronger evidence?");
    await visit(owner, gapThread); await waitText(owner, "Which control assumptions need stronger evidence?");
    expect(errors).toEqual([]);
  } finally { await browser.close(); }
}
async function pageHasNoText(page: Page, text: string) { await page.waitForLoadState("networkidle"); expect(await page.getByText(text, { exact: true }).count()).toBe(0); }
