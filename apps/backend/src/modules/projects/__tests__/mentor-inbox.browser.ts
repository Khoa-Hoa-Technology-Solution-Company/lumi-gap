import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, expect as baseExpect, type Page } from "@playwright/test";
import type { authService } from "../../auth/auth.service.js";

type Account = { user: Awaited<ReturnType<typeof authService.me>>; token: string };
type Conversation = { title: string; projectId: string; accessId: string };
const expect = baseExpect.configure({ timeout: 12_000 });

export async function runMentorInboxBrowser(input: {
  base: string;
  alpha: Conversation;
  beta: Conversation;
  gamma: Conversation;
  sharedPlan: { revisionId: string; discussionId: string; text: string; question: string };
  mentor: Account;
  student: Account;
}) {
  const { createServer } = await import("vite");
  const tailwind = (await import("tailwindcss")).default;
  const autoprefixer = (await import("autoprefixer")).default;
  const webRoot = resolve(process.cwd(), "../web");
  const config = (await import(pathToFileURL(resolve(webRoot, "tailwind.config.js")).href)).default;
  const vite = await createServer({
    root: webRoot,
    configFile: resolve(webRoot, "vite.config.ts"),
    cacheDir: resolve(webRoot, ".cache/mentor-inbox-test-vite"),
    css: { postcss: { plugins: [tailwind({ ...config, content: [`${webRoot}/index.html`, `${webRoot}/src/**/*.{ts,tsx}`] }), autoprefixer()] } },
    server: { host: "127.0.0.1", port: 0, proxy: { "/api": { target: input.base, changeOrigin: true } } },
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await vite.listen();
    const session = await chromium.launch();
    browser = session;
    const base = vite.resolvedUrls!.local[0]!;
    const inbox = new URL("/mentor-workspace?view=messages", base).href;
    const groupQuery = (group: Conversation) => new URLSearchParams({ projectId: group.projectId, mentorAccess: group.accessId });
    const conversationHref = (group: Conversation) => `${inbox}&${groupQuery(group)}`;
    const projectQuery = (group: Conversation) => new URLSearchParams({ tab: "chat", channel: "mentors", mentorAccess: group.accessId, guidance: "0", guidanceSection: "messages" });
    const errors: string[] = [];
    async function open(account: Account, language: string) {
      const context = await session.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      page.on("pageerror", error => errors.push(error.message));
      await context.addInitScript(({ user, token, language }) => {
        localStorage.setItem("trend-auth", JSON.stringify({ version: 1, state: { user, tokens: { accessToken: token, refreshToken: "isolated-inbox-test" } } }));
        localStorage.setItem("lumigap.uiLanguage", language);
      }, { ...account, language });
      return page;
    }
    const mentor = await open(input.mentor, "en");
    const student = await open(input.student, "vi");
    const list = mentor.locator(".mentor-inbox-list");
    const detail = mentor.locator(".mentor-inbox-detail");
    const row = (group: Conversation) => list.getByRole("link").filter({ hasText: group.title });
    const composer = mentor.getByRole("textbox", { name: "Message for the mentor and team" });
    const pageUrl = new URL(`/projects/${input.alpha.projectId}?${projectQuery(input.alpha)}`, base).href;
    await student.goto(pageUrl);
    const studentInput = student.getByRole("textbox", { name: "Tin nhắn với cố vấn và nhóm" });
    await studentInput.fill("A new message from team Alpha");
    await studentInput.press("Enter");
    await expect(student.getByRole("log").getByText("A new message from team Alpha", { exact: true })).toBeVisible();

    await mentor.bringToFront();
    await mentor.goto(inbox);
    await expect(row(input.alpha)).toHaveAttribute("data-unread", "true");
    await expect(row(input.beta)).toHaveAttribute("data-unread", "true");
    await expect(row(input.gamma)).toContainText("Start a conversation");
    const sidebar = mentor.locator(".mentor-shell-sidebar .app-single-sidebar");
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    await expect(sidebar.getByRole("link", { name: "Messages (2 Unread)" })).toBeVisible();
    await list.getByRole("button", { name: "Unread", exact: true }).click();
    await expect(row(input.beta)).toBeVisible();
    await expect(row(input.gamma)).toHaveCount(0);
    await list.getByRole("button", { name: "All", exact: true }).click();
    await list.getByRole("searchbox").fill("Gamma");
    await expect(row(input.gamma)).toBeVisible();
    await expect(row(input.alpha)).toHaveCount(0);
    await list.getByRole("searchbox").fill("");
    await row(input.alpha).click();
    await expect(mentor).toHaveURL(conversationHref(input.alpha));
    await expect(detail.getByRole("heading", { name: input.alpha.title })).toBeVisible();
    await expect(row(input.alpha)).toHaveAttribute("data-unread", "false");
    await expect(row(input.beta)).toHaveAttribute("data-unread", "true");
    await detail.getByRole("button", { name: "Load older messages" }).click();
    await expect(detail.getByRole("log")).toContainText("Older message 1 ");

    const message = detail.locator("[data-message-id]").filter({ hasText: "A new message from team Alpha" });
    await message.getByRole("button", { name: /Reply to/ }).click();
    await composer.fill("Inbox reply from mentor");
    await row(input.beta).click();
    await expect(composer).toHaveValue("");
    await expect(detail.locator(".mentor-message-reply")).toHaveCount(0);
    await mentor.goBack();
    await expect(composer).toHaveValue("Inbox reply from mentor");
    await expect(detail.getByRole("log")).toContainText("A new message from team Alpha");
    await expect(detail.locator(".mentor-message-reply")).toContainText("A new message from team Alpha");
    await mentor.goForward();
    await expect(detail.getByRole("heading", { name: input.beta.title })).toBeVisible();
    await expect(composer).toHaveValue("");
    await mentor.goBack();
    await expect(composer).toHaveValue("Inbox reply from mentor");

    for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 768], [1280, 720], [820, 1024], [390, 844]] as const) {
      await mentor.setViewportSize({ width, height });
      if (width >= 1024) {
        await expect(sidebar).toBeVisible();
        for (const expanded of [true, false]) {
          await sidebar.getByRole("button", { name: new RegExp(expanded ? "Expand sidebar" : "Collapse sidebar", "i") }).click();
          await expect(sidebar).toHaveAttribute("data-collapsed", String(!expanded));
          await expect(list).toBeVisible();
          await verifyBounds(mentor, width, height);
          await expect(composer).toHaveValue("Inbox reply from mentor");
        }
      } else {
        await expect(sidebar).toBeHidden();
        if (width >= 700) await expect(list).toBeVisible();
        else await expect(list).toBeHidden();
        await verifyBounds(mentor, width, height);
        await expect(composer).toHaveValue("Inbox reply from mentor");
      }
    }
    await detail.getByRole("link", { name: "Back to messages" }).click();
    await expect(list).toBeVisible();
    await expect(detail).toBeHidden();
    await row(input.alpha).click();
    await expect(composer).toHaveValue("Inbox reply from mentor");
    await expect(detail.locator(".mentor-message-reply")).toContainText("A new message from team Alpha");

    const attempts: string[] = [];
    let releaseBetaReply!: () => void;
    const betaReplyResponse = new Promise<void>(resolve => { releaseBetaReply = resolve; });
    await mentor.route("**/mentor-access/*/feedback", async route => {
      if (route.request().method() !== "POST") return route.continue();
      const { body, clientKey } = route.request().postDataJSON();
      if (body === "Reply to team Beta") {
        const accepted = await route.fetch();
        await betaReplyResponse;
        return route.fulfill({ response: accepted });
      }
      attempts.push(clientKey);
      if (attempts.length === 1) {
        const accepted = await route.fetch();
        expect(accepted.status()).toBe(201);
        await route.abort();
      } else await route.continue();
    });
    const send = detail.getByRole("button", { name: "Send", exact: true });
    await send.click();
    await expect(detail.getByRole("alert")).toContainText("Try sending it again");
    await expect(composer).toHaveValue("Inbox reply from mentor");
    await send.click();
    await expect(composer).toHaveValue("");
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toBe(attempts[1]);
    await student.reload();
    await expect(student.getByRole("log")).toContainText("Inbox reply from mentor");

    await mentor.setViewportSize({ width: 1440, height: 900 });
    await mentor.bringToFront();
    await row(input.beta).click();
    await expect(detail.getByRole("log")).toContainText("A new message from team Beta");
    await composer.fill("Reply to team Beta");
    try {
      await send.click();
      await expect(detail.getByRole("log")).toContainText("Reply to team Beta");
      await row(input.alpha).click();
      await expect(mentor).toHaveURL(conversationHref(input.alpha));
      await expect(detail.getByRole("log")).toContainText("Inbox reply from mentor");
      await expect(detail.getByRole("log")).not.toContainText("Reply to team Beta");
    } finally {
      releaseBetaReply();
    }
    await row(input.beta).click();
    await expect(composer).toHaveValue("");
    await expect(detail.getByRole("log")).toContainText("Reply to team Beta");
    await row(input.alpha).click();
    await expect(mentor).toHaveURL(conversationHref(input.alpha));
    await detail.getByRole("link", { name: "Open project" }).click();
    await expect(mentor).toHaveURL(/view=project/);
    await mentor.goto(new URL(`/projects/${input.alpha.projectId}?${projectQuery(input.alpha)}`, base).href);
    await expect(mentor).toHaveURL(/\/mentor-workspace\?.*view=project/);
    await expect(mentor.getByRole("log")).toContainText("Inbox reply from mentor");
    const planQuery = new URLSearchParams({ revision: input.sharedPlan.revisionId, discussion: input.sharedPlan.discussionId });
    await mentor.goto(new URL(`/projects/${input.alpha.projectId}/plan-review?${planQuery}`, base).href);
    await expect(mentor.getByText(input.sharedPlan.text, { exact: true })).toBeVisible();
    await expect(mentor.getByRole("heading", { name: input.sharedPlan.question })).toBeVisible();
    await expect(mentor.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    if (process.env.MENTOR_INBOX_SCREENSHOTS) {
      const dir = resolve(webRoot, ".cache/mentor-inbox-qa");
      await mkdir(dir, { recursive: true });
      await mentor.goto(conversationHref(input.alpha));
      await expect(composer).toBeVisible();
      await mentor.screenshot({ path: resolve(dir, "inbox-desktop.png") });
      await mentor.setViewportSize({ width: 390, height: 844 });
      await mentor.screenshot({ path: resolve(dir, "inbox-mobile.png") });
    }
    expect(errors).toEqual([]);
    console.log("Mentor Inbox checked at 1920×1080, 1440×900, 1366×768, 1280×720, 820×1024 and 390×844");
  } finally {
    await browser?.close();
    await vite.close();
  }
}

async function verifyBounds(page: Page, width: number, height: number) {
  await expect.poll(() => page.evaluate(`(() => {
    const shell = document.querySelector(".mentor-shell-main");
    const history = document.querySelector(".mentor-inbox-detail .project-chat-feed");
    const list = document.querySelector(".mentor-inbox-list-scroll");
    return {
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: document.querySelector(".mentor-workspace-shell").getBoundingClientRect().width,
      historyScrolls: Boolean(history && history.scrollHeight > history.clientHeight),
      shellScrolls: shell.scrollHeight > shell.clientHeight + 1,
      listScrolls: !list.clientHeight || list.scrollHeight > list.clientHeight,
    };
  })()`), { message: `Inbox scroll and bounds at ${width}×${height}` }).toMatchObject({
    pageWidth: width,
    viewportWidth: width,
    historyScrolls: true,
    shellScrolls: false,
    listScrolls: true,
  });
  const header = await page.locator(".mentor-inbox-detail-header").boundingBox();
  const composer = await page.locator(".mentor-collab-composer").boundingBox();
  expect(header!.y).toBeGreaterThanOrEqual(0);
  expect(composer!.y + composer!.height).toBeLessThanOrEqual(height + 1);
}
