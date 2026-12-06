import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, expect as playwrightExpect, type Browser } from "@playwright/test";
import { Worker } from "bullmq";
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import * as Y from "yjs";
import { createApp } from "../../../app.js";
import { getPrisma } from "../../../infrastructure/database/prisma.js";
import { makeConnection, QUEUE_NAMES } from "../../../infrastructure/queue.js";
import { createProjectFixture } from "../../../test-utils/project-fixture.js";
import { tokenService, hashOpaqueToken } from "../../auth/token.service.js";
import { manuscriptService as writing } from "../manuscript.service.js";
import { MANUSCRIPT_WRITING_JOB, manuscriptWritingService } from "../manuscript-writing.service.js";
import { attachManuscriptCollaboration } from "../manuscript-collaboration.js";
import { sourceDocument } from "../manuscript-source.js";
import { manuscriptSync } from "../manuscript-sync.js";
import { sealGithubToken } from "../../github/github.crypto.js";
import { githubBrowserFixture } from "./github-browser-fixture.js";

const enabled = process.env.MANUSCRIPT_WRITING_BROWSER === "1";
const uiExpect = playwrightExpect.configure({ timeout: 20000 });
const auditScreenshots = "../../docs/audits/2026-12-03-manuscript-regression";
const screenshots = `${auditScreenshots}/layout`;
if (enabled && (!new URL(process.env.DATABASE_URL!).pathname.endsWith("_test") || !process.env.REDIS_URL?.endsWith(":16390/1"))) throw new Error("Writing browser test requires its isolated database and Redis DB1");

async function openSession(browser: Browser, userId: string, viewport: { width: number; height: number }, language = "en") {
  const sessionId = crypto.randomUUID();
  await getPrisma().refreshToken.create({ data: { userId, familyId: sessionId, tokenHash: hashOpaqueToken(crypto.randomUUID()), expiresAt: new Date(Date.now() + 3600000) } });
  const accessToken = tokenService.signAccessToken({ sub: userId, systemRole: "USER", sessionId }).token;
  const context = await browser.newContext({ viewport, baseURL: "http://127.0.0.1:13100" });
  context.setDefaultTimeout(20000);
  await context.addInitScript(({ userId, accessToken, language }) => {
    localStorage.setItem("trend-auth", JSON.stringify({ state: { user: { id: userId, systemRole: "USER" }, tokens: { accessToken, refreshToken: "isolated-browser-session" } }, version: 1 }));
    localStorage.setItem("lumigap.uiLanguage", language); localStorage.setItem("lumigap-ui-language", language);
  }, { userId, accessToken, language });
  return context;
}

describe.skipIf(!enabled)("writing evidence in a real browser", () => {
  let browser: Browser, server: Server, worker: Worker, closeGateway: () => Promise<void>;
  beforeAll(async () => {
    server = createServer(createApp()); closeGateway = attachManuscriptCollaboration(server); server.listen(14040, "127.0.0.1"); await once(server, "listening");
    worker = new Worker(QUEUE_NAMES.aiJobs, async job => { if (job.name !== MANUSCRIPT_WRITING_JOB) throw new Error("Unexpected job in isolated writing browser queue"); await manuscriptWritingService.process(job.data.runId as string); }, { connection: makeConnection() });
    browser = await chromium.launch({ headless: true });
  }, 30000);
  afterAll(async () => { if (browser) await browser.close(); if (worker) await worker.close(); if (closeGateway) await closeGateway(); if (server?.listening) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } });
  it("saves, queues, displays a report, creates a draft and stays usable on mobile", async () => {
    const db = getPrisma(), ids: string[] = [];
    for (const fullName of ["Nguyễn Minh An", "Trần Thanh Bình"]) {
      const row = await db.user.create({ data: { fullName, email: `writing-browser-${crypto.randomUUID()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: row.id, primaryPosition: "RESEARCH_STAFF", academicRole: "RESEARCHER" } }); ids.push(row.id);
    }
    const owner = ids[0]!, member = ids[1]!;
    const project = await createProjectFixture({ data: { title: "Đo lường đóng góp viết nghiên cứu", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: project.id, userId: member } });
    const manuscript = await writing.create(project.id, owner, { title: "Phân tích dữ liệu nghiên cứu cộng tác", description: "", template: "BLANK", documentType: "RESEARCH_PAPER", clientKey: crypto.randomUUID() });
    const fileId = (await writing.detail(project.id, owner, manuscript.id)).mainFileId!;
    for (const [actor, prose] of [[owner, "Thiết kế nghiên cứu và xây dựng phương pháp. "], [member, "Phân tích dữ liệu và kiểm tra kết quả. "]] as const) {
      const source = await writing.fileContent(project.id, actor, manuscript.id, fileId), doc = sourceDocument(Buffer.from(source.state!, "base64")), vector = Y.encodeStateVector(doc);
      doc.getText("source").insert(doc.getText("source").toString().indexOf("\\end{document}"), prose);
      await writing.applyUpdate(project.id, actor, manuscript.id, fileId, { clientSessionId: crypto.randomUUID(), clientSequence: 1, update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString("base64") }); doc.destroy();
    }
    const context = await openSession(browser, owner, { width: 1440, height: 900 });
    const page = await context.newPage(), errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    const editorUrl = `http://127.0.0.1:13100/projects/${project.id}/manuscripts/${manuscript.id}`;
    await mkdir(screenshots, { recursive: true });
    await page.goto(editorUrl);
    const attribution = page.getByRole("checkbox", { name: "Show writing attribution" });
    const legend = page.getByRole("list", { name: "Writing sources in this file" });
    await uiExpect(attribution).not.toBeChecked();
    await attribution.check();
    await uiExpect(legend).toContainText("Nguyễn Minh An");
    await uiExpect(legend).toContainText("Trần Thanh Bình");
    await uiExpect(page.locator(".cm-content .writing-source-origin-member").first()).toBeVisible();
    await page.screenshot({ path: `${screenshots}/inline-attribution-1440.png`, animations: "disabled" });
    await attribution.uncheck();
    await uiExpect(legend).toBeHidden();
    await page.locator("#writing-context-panel").selectOption("writing");
    await page.getByRole("button", { name: "View technical evidence", exact: true }).click();
    await page.getByRole("button", { name: "Save version and calculate writing", exact: true }).click();
    await uiExpect(page.locator(".writing-report-allocation li")).toHaveCount(2, { timeout: 30000 });
    await page.locator(".writing-contribution-result").evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${screenshots}/writing-report-1440.png`, animations: "disabled" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "By file", exact: true }).click();
    await page.locator(".writing-report-files").getByRole("button", { name: /^main\.tex/ }).click();
    await uiExpect(page.getByRole("button", { name: "Open saved source file" })).toBeVisible();
    await page.getByRole("button", { name: "Open saved source file" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${screenshots}/writing-file-1280.png`, animations: "disabled" });
    await page.getByRole("button", { name: "Create contribution draft from this report", exact: true }).click();
    await page.getByRole("button", { name: "Confirm and save draft", exact: true }).click();
    await uiExpect(page.getByRole("dialog", { name: "Edit contribution draft" })).toBeVisible({ timeout: 15000 });
    const evidenceLink = page.getByRole("link", { name: "Open saved source file" });
    await uiExpect(evidenceLink).toHaveAttribute("href", new RegExp(`snapshot=.*file=${fileId}`));
    await page.screenshot({ path: `${screenshots}/contribution-draft-1280.png`, animations: "disabled" });
    const records = await db.projectContributionProposal.findMany({ where: { projectId: project.id } }); expect(records).toHaveLength(1); expect(records[0]!.status).toBe("DRAFT");
    await evidenceLink.click();
    await uiExpect(page).toHaveURL(new RegExp(`snapshot=.*file=${fileId}`));
    await uiExpect(page.getByRole("tab", { name: "main.tex" })).toHaveAttribute("aria-selected", "true");
    await uiExpect(page.locator(".writing-draft-label")).toContainText("Immutable version");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(editorUrl);
    await page.getByRole("button", { name: "Manuscript actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Manuscript contributions", exact: true }).click();
    await page.getByRole("button", { name: "View technical evidence", exact: true }).click();
    await uiExpect(page.locator(".writing-report-allocation")).toBeVisible();
    await uiExpect(page.getByRole("menuitem", { name: "Manuscript contributions", exact: true })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator(".writing-contribution-result").evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: `${screenshots}/writing-report-390.png`, animations: "disabled" });
    await page.emulateMedia({ colorScheme: "dark" });
    await uiExpect(page.locator("html")).toHaveClass(/\bdark\b/);
    await uiExpect(page.locator(".writing-report-allocation")).toBeVisible();
    await page.screenshot({ path: `${screenshots}/writing-report-dark-390.png`, animations: "disabled" });
    expect(errors).toEqual([]); await context.close();
  }, 90000);

  it("keeps GitHub in a compact dialog with explicit conflict decisions and owner-only controls", async () => {
    const db = getPrisma();
    async function user(fullName: string) {
      const row = await db.user.create({ data: { fullName, email: `github-browser-${crypto.randomUUID()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: row.id, primaryPosition: "RESEARCH_STAFF", academicRole: "RESEARCHER" } });
      return row.id;
    }
    const owner = await user("An Nguyễn"), member = await user("Bình Trần");
    const project = await createProjectFixture({ data: { title: "Academic workspace", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.create({ data: { projectId: project.id, userId: member } });
    const manuscript = await writing.create(project.id, owner, { title: "Research manuscript", description: "", template: "BLANK", documentType: "RESEARCH_PAPER", clientKey: crypto.randomUUID() });
    const projectUrl = `http://127.0.0.1:13100/projects/${project.id}`, editorUrl = `${projectUrl}/manuscripts/${manuscript.id}`;
    const repository = `research-group/methods-paper-${crypto.randomUUID().slice(0, 8)}`, sha = "a".repeat(40), treeSha = "b".repeat(40);
    const remote = Buffer.from("\\documentclass{article}\n\\begin{document}\nResearch results from GitHub.\n\\end{document}\n");
    const blobSha = createHash("sha1").update(`blob ${remote.length}\0`).update(remote).digest("hex");
    const context = await openSession(browser, owner, { width: 1440, height: 900 });
    let connected = false;
    const providerMethods: string[] = [];
    await context.route("**/api/v1/integrations/github", route => route.fulfill({ json: { success: true, data: { configured: true, connected, login: connected ? "researcher" : null, expiresAt: null, installUrl: null } } }));
    await context.route("**/api/v1/integrations/github/repositories?*", route => route.fulfill({ json: { success: true, data: { repositories: [{ fullName: repository, private: true, defaultBranch: "main", writable: true }], hasMore: false, page: 1 } } }));
    await context.route("**/api/v1/integrations/github/repository", route => {
      const { path, method } = route.request().postDataJSON() as { path: string; method: string };
      providerMethods.push(method);
      const replies: Record<string, unknown> = {
        "": { private: true, permissions: { push: true } },
        "/branches?per_page=100": [{ name: "main" }],
        "/git/ref/heads/main": { object: { sha } },
        [`/git/commits/${sha}`]: { tree: { sha: treeSha } },
        [`/git/trees/${treeSha}?recursive=1`]: { truncated: false, tree: [{ path: "main.tex", sha: blobSha, type: "blob", mode: "100644", size: remote.length }] },
        [`/git/blobs/${blobSha}`]: { content: remote.toString("base64"), encoding: "base64" },
      };
      return route.fulfill({ status: method === "GET" && path in replies ? 200 : 400, json: { success: true, data: replies[path] } });
    });
    const page = await context.newPage();
    await mkdir(screenshots, { recursive: true });
    await page.goto(`${projectUrl}?tab=manuscripts`);
    await uiExpect(page.getByRole("button", { name: "Create manuscript", exact: true })).toBeVisible();
    await uiExpect(page.getByRole("button", { name: "GitHub", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Import manuscript", exact: true }).click();
    await uiExpect(page.getByRole("menuitem", { name: "Import from GitHub" })).toBeVisible();
    await page.screenshot({ path: `${screenshots}/manuscript-import-1440.png`, animations: "disabled" });
    await page.goto(editorUrl);
    await uiExpect(page.getByRole("dialog", { name: "GitHub" })).toBeHidden();
    await page.getByRole("button", { name: "Integrations", exact: true }).click();
    await page.getByRole("menuitem", { name: "GitHub", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "GitHub", exact: true });
    await uiExpect(dialog.getByRole("button", { name: "Connect GitHub", exact: true })).toBeVisible();
    await page.screenshot({ path: `${screenshots}/github-disconnected-1440.png`, animations: "disabled" });
    connected = true;
    await page.reload();
    await page.getByRole("button", { name: "Integrations", exact: true }).click();
    await page.getByRole("menuitem", { name: "GitHub", exact: true }).click();
    await uiExpect(dialog.getByRole("button", { name: "Link manuscript", exact: true })).toBeVisible();
    await page.screenshot({ path: `${screenshots}/github-unlinked-1440.png`, animations: "disabled" });
    // Seed the binding in the isolated database. Provider routes above only simulate reads.
    await manuscriptSync.bind(project.id, owner, manuscript.id, { repository, branch: "main", head: sha, baseline: [], expectedRevision: 0, expectedVersion: manuscript.version, isPrivate: true });
    await page.reload();
    await uiExpect(page.locator(".writing-sync")).toContainText("Saved to server");
    await page.getByRole("button", { name: "GitHub", exact: true }).click();
    const receive = dialog.getByRole("button", { name: "Receive changes from GitHub", exact: true });
    await uiExpect(receive).toBeVisible();
    await page.screenshot({ path: `${screenshots}/github-linked-1440.png`, animations: "disabled" });
    await receive.click();
    await uiExpect(dialog.getByText("Independent histories detected", { exact: true })).toBeVisible();
    const confirm = dialog.getByRole("button", { name: "Confirm receive", exact: true });
    await uiExpect(confirm).toBeDisabled();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `${screenshots}/github-conflict-390.png`, animations: "disabled" });
    await dialog.getByRole("radio", { name: "Content on GitHub", exact: true }).click();
    await uiExpect(confirm).toBeEnabled();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.keyboard.press("Escape");
    await uiExpect(dialog).toBeHidden();
    await uiExpect(page.getByRole("button", { name: "GitHub", exact: true })).toBeFocused();
    expect(await db.manuscriptSnapshot.count({ where: { workspaceId: manuscript.id } })).toBe(0);
    expect(providerMethods).not.toContain("PATCH");
    await context.close();

    const memberContext = await openSession(browser, member, { width: 1280, height: 800 }, "vi");
    const memberPage = await memberContext.newPage();
    await memberPage.goto(editorUrl);
    await memberPage.getByRole("button", { name: "GitHub", exact: true }).click();
    const memberDialog = memberPage.getByRole("dialog", { name: "GitHub", exact: true });
    await uiExpect(memberDialog.getByText(repository, { exact: true })).toBeVisible();
    await uiExpect(memberDialog.getByText(/Chỉ chủ dự án/)).toBeVisible();
    await uiExpect(memberDialog.getByRole("button", { name: "Nhận thay đổi từ GitHub", exact: true })).toHaveCount(0);
    await uiExpect(memberDialog.getByRole("button", { name: "Gửi thay đổi lên GitHub", exact: true })).toHaveCount(0);
    await memberPage.screenshot({ path: `${screenshots}/github-member-1280.png`, animations: "disabled" });
    await memberContext.close();
  }, 90000);

  it("writes in three browser sessions, pushes and pulls through the API fixture, then submits the writing evidence", async () => {
    const db = getPrisma(), ids: string[] = [];
    const names = ["Audit Owner", "Member Researcher A", "Member Researcher B"];
    for (const fullName of names) {
      const author = await db.user.create({ data: { fullName, email: `audit-manuscript-${crypto.randomUUID()}@example.org`, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date() } });
      await db.academicProfile.create({ data: { userId: author.id, primaryPosition: "RESEARCH_STAFF", academicRole: "RESEARCHER" } });
      ids.push(author.id);
    }
    const [owner, memberA, memberB] = ids as [string, string, string];
    const project = await createProjectFixture({ data: { title: "Manuscript regression project", ownerId: owner, status: "ACTIVE" } });
    const other = await createProjectFixture({ data: { title: "Isolated manuscript project", ownerId: owner, status: "ACTIVE" } });
    await db.projectMember.createMany({ data: [memberA, memberB].map(userId => ({ projectId: project.id, userId })) });
    const repository = `research-fixture/audit-${crypto.randomUUID().slice(0, 8)}`;
    const token = `synthetic-${crypto.randomUUID()}`;
    const provider = githubBrowserFixture(repository, token);
    await db.githubConnection.create({ data: { userId: owner, login: "fixture-owner", githubUserId: "973", encryptedAccessToken: sealGithubToken(token, owner) } });
    const contexts = await Promise.all(ids.map((id, index) => openSession(browser, id, index === 0 ? { width: 1440, height: 900 } : { width: 1280, height: 800 })));
    vi.stubGlobal("fetch", provider.fetcher);
    try {
      await mkdir(auditScreenshots, { recursive: true });
      const [page, peerA, peerB] = await Promise.all(contexts.map(context => context.newPage()));
      const projectUrl = `http://127.0.0.1:13100/projects/${project.id}`;
      await page!.goto(`${projectUrl}?tab=manuscripts`);
      await page!.getByRole("button", { name: "Create manuscript", exact: true }).click();
      await page!.getByLabel("Manuscript title").fill("Three-author retention audit");
      await page!.getByRole("radio", { name: /^Blank LaTeX document/ }).check();
      await page!.getByRole("button", { name: "Create and start writing" }).click();
      await uiExpect(page!).toHaveURL(/\/manuscripts\/[a-f0-9-]+$/);
      const editorUrl = page!.url(), manuscriptId = editorUrl.split("/").at(-1)!;
      const fileId = (await writing.detail(project.id, owner, manuscriptId)).mainFileId!;
      await uiExpect(page!.locator(".writing-sync")).toContainText("Saved to server");
      const ownerEditor = page!.locator(".cm-content[contenteditable=true]");
      const markers = ["% AUDIT OWNER SLOT", "% AUDIT MEMBER A SLOT", "% AUDIT MEMBER B SLOT"];
      await ownerEditor.press("Control+End");
      if (!(await ownerEditor.locator(".cm-line").last().innerText()).trim()) await ownerEditor.press("ArrowUp");
      await ownerEditor.press("Home");
      await page!.keyboard.insertText(`${markers.join("\n")}\n`);
      await uiExpect(page!.locator(".writing-sync")).toContainText("Saved to server");
      await Promise.all([peerA!.goto(editorUrl), peerB!.goto(editorUrl)]);
      const peers = [page!, peerA!, peerB!];
      const words = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => `${prefix}${index}`).join(" ");
      const prose = [words("originowner", 500), words("originmembera", 300), words("originmemberb", 200)];
      await Promise.all(peers.map(async (peer, index) => {
        await uiExpect(peer.locator(".writing-sync")).toContainText("Saved to server");
        const editor = peer.locator(".cm-content[contenteditable=true]");
        await editor.getByText(markers[index]!, { exact: true }).click();
        await editor.press("Home");
      }));
      await Promise.all(peers.map((peer, index) => peer.keyboard.insertText(`\n${prose[index]}\n`)));
      for (const peer of peers) await uiExpect(peer.locator(".writing-sync")).toContainText("Saved to server");
      await expect.poll(async () => {
        const file = await writing.fileContent(project.id, owner, manuscriptId, fileId);
        const doc = sourceDocument(Buffer.from(file.state!, "base64"));
        const source = doc.getText("source").toString();
        doc.destroy();
        return prose.every(text => source.includes(text) && source.indexOf(text) < source.indexOf("\\end{document}"));
      }, { timeout: 15000 }).toBe(true);
      await page!.getByRole("checkbox", { name: "Show writing attribution" }).check();
      const legend = page!.getByRole("list", { name: "Writing sources in this file" });
      for (const name of names) await uiExpect(legend).toContainText(name);
      await page!.screenshot({ path: `${auditScreenshots}/three-authors-1440.png`, animations: "disabled" });
      await page!.getByRole("checkbox", { name: "Show writing attribution" }).uncheck();

      const api = `/api/v1/projects/${project.id}/manuscripts/${manuscriptId}`;
      const providers = await Promise.all([page!, peerA!].map(async peer => peer.evaluate(() => JSON.parse(localStorage.getItem("trend-auth")!).state.tokens.accessToken as string)));
      const memberHeaders = { Authorization: `Bearer ${providers[1]}` };
      expect((await peerA!.request.get(`${api}/sync-preview`, { headers: memberHeaders })).status()).toBe(403);
      expect((await peerA!.request.put(`${api}/remote`, { headers: memberHeaders, data: { repository, branch: "main", head: provider.head, baseline: [], expectedRevision: 0, expectedVersion: 4 } })).status()).toBe(403);
      expect((await peerA!.request.post(`${api}/sync-source`, { headers: memberHeaders })).status()).toBe(403);
      expect((await page!.request.get(`/api/v1/projects/${other.id}/manuscripts/${manuscriptId}/files/${fileId}/writing-attribution?sequence=0`, { headers: { Authorization: `Bearer ${providers[0]}` } })).status()).toBe(404);
      expect(await db.githubConnection.count({ where: { userId: { in: [memberA, memberB] } } })).toBe(0);

      const dialog = page!.getByRole("dialog", { name: "GitHub", exact: true });
      const send = dialog.getByRole("button", { name: "Send changes to GitHub", exact: true });
      const receive = dialog.getByRole("button", { name: "Receive changes from GitHub", exact: true });
      const confirmSend = dialog.getByRole("button", { name: "Confirm send", exact: true });
      const confirmReceive = dialog.getByRole("button", { name: "Confirm receive", exact: true });
      await page!.getByRole("button", { name: "Integrations", exact: true }).click();
      await page!.getByRole("menuitem", { name: "GitHub", exact: true }).click();
      await dialog.getByLabel("Authorized repositories").selectOption(repository);
      await dialog.getByRole("button", { name: "Link manuscript", exact: true }).click();
      await uiExpect(send).toBeVisible();
      expect(await db.manuscriptRemoteBinding.findUnique({ where: { workspaceId: manuscriptId } })).toMatchObject({ repository, branch: "main" });
      expect(provider.refUpdates).toBe(0);

      // Let the provider write succeed and interrupt only the final binding receipt.
      await page!.route(`**${api}/remote`, async route => {
        if (route.request().method() !== "PUT") return route.fallback();
        await route.fulfill({ status: 503, json: { success: false, error: { message: "Simulated baseline outage" } } });
      });
      await send.click();
      await uiExpect(confirmSend).toBeVisible();
      await confirmSend.click();
      await uiExpect(dialog.getByText(/recording the sync baseline failed/)).toBeVisible();
      await page!.unroute(`**${api}/remote`);
      expect(provider.refUpdates).toBe(1);
      for (const text of prose) expect(provider.source("main.tex")).toContain(text);
      await send.click();
      await uiExpect(dialog.getByText(/Both sides are identical/)).toBeVisible();
      await confirmSend.click();
      await uiExpect(send).toBeVisible();
      expect(provider.refUpdates).toBe(1);
      expect((await db.manuscriptRemoteBinding.findUnique({ where: { workspaceId: manuscriptId } }))?.head).toBe(provider.head);

      const external = words("remoteaudit", 250);
      provider.externalChange("main.tex", provider.source("main.tex").replace("\\end{document}", `\n${external}\n\\end{document}`));
      await receive.click();
      await uiExpect(confirmReceive).toBeVisible();
      provider.externalChange("README.md", "# Updated after preview\n");
      await confirmReceive.click();
      await uiExpect(dialog.getByText(/Data changed on LumiGap or GitHub after preview/)).toBeVisible();
      await receive.click();
      await confirmReceive.click();
      await uiExpect(dialog.getByText(/Remote changes applied/)).toBeVisible();
      await uiExpect(send).toBeVisible();
      await receive.click();
      await uiExpect(dialog.getByText(/No new changes between LumiGap and GitHub/)).toBeVisible();
      expect(provider.refUpdates).toBe(1);

      // A protected ref can reject a push after the server has applied an independent remote file.
      const oldBaseline = (await db.manuscriptRemoteBinding.findUniqueOrThrow({ where: { workspaceId: manuscriptId } })).head;
      const draftFile = await page!.request.post(`${api}/files`, {
        headers: { Authorization: `Bearer ${providers[0]}` },
        data: { path: "local-draft.bib", kind: "TEXT", content: "% local bibliography fixture\n", clientKey: crypto.randomUUID() },
      });
      expect(draftFile.status()).toBe(201);
      provider.externalChange("remote-notes.txt", "An external file outside the manuscript's rendered source.");
      provider.failNextRefUpdate();
      await send.click();
      await confirmSend.click();
      await uiExpect(dialog.getByText(/Merged changes were saved in LumiGap.*GitHub rejected the push/)).toBeVisible();
      const merged = await writing.detail(project.id, owner, manuscriptId);
      expect(merged.files.map(file => file.path)).toEqual(expect.arrayContaining(["local-draft.bib", "remote-notes.txt"]));
      expect((await db.manuscriptRemoteBinding.findUniqueOrThrow({ where: { workspaceId: manuscriptId } })).head).toBe(oldBaseline);
      await receive.click();
      await uiExpect(dialog.getByText("Confirm the reviewed GitHub version. Your LumiGap source stays as it is.")).toBeVisible();
      await confirmReceive.click();
      await uiExpect(dialog.getByText(/Received GitHub status/)).toBeVisible();
      expect((await writing.detail(project.id, owner, manuscriptId)).version).toBe(merged.version);
      expect((await db.manuscriptRemoteBinding.findUniqueOrThrow({ where: { workspaceId: manuscriptId } })).head).toBe(provider.head);
      expect(provider.refUpdates).toBe(1);
      await dialog.getByRole("button", { name: "Synchronization history" }).click();
      await uiExpect(dialog.getByText("Source merged in LumiGap", { exact: true }).first()).toBeVisible();
      await uiExpect(dialog.getByText("Rejected", { exact: true })).toBeVisible();
      await page!.screenshot({ path: `${auditScreenshots}/sync-history-1440.png`, animations: "disabled" });
      await page!.keyboard.press("Escape");

      await page!.locator("#writing-context-panel").selectOption("writing");
      await page!.getByRole("button", { name: "View technical evidence" }).click();
      await page!.getByRole("button", { name: "Save version and calculate writing" }).click();
      await uiExpect(page!.locator(".writing-report-allocation li")).toHaveCount(4, { timeout: 30000 });
      const persistedReport = await db.manuscriptWritingReport.findFirstOrThrow({ where: { workspaceId: manuscriptId, status: "COMPLETED" } });
      const report = persistedReport.result as unknown as import("@trend/shared-types").ManuscriptWritingCalculation;
      expect(report).toMatchObject({ totalWords: 1250, externalWordUnits: 250000, unknownWordUnits: 0 });
      expect(new Map(report.members.map(person => [person.userId, person.retainedWordUnits]))).toEqual(new Map([[owner, 500000], [memberA, 300000], [memberB, 200000]]));
      await page!.locator(".writing-contribution-result").evaluate(element => element.scrollIntoView({ block: "center" }));
      await page!.screenshot({ path: `${auditScreenshots}/1250-word-report-1440.png`, animations: "disabled" });

      await page!.getByRole("button", { name: "Create contribution draft from this report" }).click();
      await page!.getByRole("button", { name: "Confirm and save draft" }).click();
      const declaration = page!.getByRole("dialog", { name: "Edit contribution draft" });
      await uiExpect(declaration).toBeVisible();
      const roles = declaration.locator(".contribution-selected-people > li");
      for (const name of names) {
        const person = roles.filter({ has: page!.getByText(name, { exact: true }) });
        await person.getByRole("button", { name: /Choose roles/i }).click();
        await person.getByRole("checkbox", { name: /Writing.*original draft/i }).check();
        await person.getByRole("button", { name: /Done choosing roles/i }).click();
      }
      await declaration.getByRole("button", { name: "Submit for acknowledgement" }).click();
      await uiExpect(declaration).toBeHidden();
      const record = await db.projectContributionProposal.findFirstOrThrow({ where: { projectId: project.id } });
      expect(record.status).toBe("SUBMITTED");
      await peerA!.goto(`${projectUrl}?tab=contributions&contributionTab=declarations&contributionId=${record.id}`);
      await peerA!.getByRole("button", { name: "Acknowledge my roles" }).click();
      await expect.poll(async () => (await db.contributionReview.count({ where: { proposalId: record.id, userId: memberA, decision: "ACKNOWLEDGE" } }))).toBe(1);
      await peerA!.screenshot({ path: `${auditScreenshots}/member-acknowledgement-1280.png`, animations: "disabled" });

      await page!.goto(editorUrl);
      await page!.getByRole("button", { name: "GitHub", exact: true }).click();
      await dialog.getByRole("button", { name: "Synchronization history" }).click();
      await uiExpect(dialog.getByText("GitHub sync baseline recorded", { exact: true }).first()).toBeVisible();
      await page!.keyboard.press("Escape");
      await page!.setViewportSize({ width: 390, height: 844 });
      provider.revokeRepositoryAccess();
      await page!.getByRole("button", { name: "GitHub", exact: true }).click();
      await receive.click();
      await uiExpect(dialog.getByText(/GitHub permission denied or authorization expired/)).toBeVisible();
      await page!.screenshot({ path: `${auditScreenshots}/github-permission-lost-390.png`, animations: "disabled" });
    } finally {
      vi.unstubAllGlobals();
      await Promise.all(contexts.map(context => context.close()));
    }
  }, 150000);
});
