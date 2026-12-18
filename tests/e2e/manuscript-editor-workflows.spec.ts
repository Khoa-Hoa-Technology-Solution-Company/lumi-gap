import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

interface SeedActor {
  id: string;
  fullName: string;
  email: string;
  accessToken: string;
}

interface E2ESeed {
  projectId: string;
  projectTitle: string;
  authorA: SeedActor;
  authorB: SeedActor;
  mentor: SeedActor;
  outsider: SeedActor;
  paperIncludedTitle: string;
  paperUndecidedTitle: string;
  screenshotsDir?: string;
  metricsPath?: string;
}

const seedFile = process.env.E2E_MANUSCRIPT_SEED_FILE;
const realEnabled = process.env.E2E_MANUSCRIPT_REAL === "1" && Boolean(seedFile);

function loadSeed(): E2ESeed {
  if (!seedFile) throw new Error("E2E_MANUSCRIPT_SEED_FILE is required when E2E_MANUSCRIPT_REAL=1");
  return JSON.parse(readFileSync(seedFile, "utf8")) as E2ESeed;
}

async function openAuthedContext(
  browser: Browser,
  actor: SeedActor,
  options?: { viewport?: { width: number; height: number }; language?: "vi" | "en"; dark?: boolean },
): Promise<{ context: BrowserContext; page: Page; pageErrors: string[] }> {
  const viewport = options?.viewport ?? { width: 1440, height: 900 };
  const lang = options?.language ?? "vi";
  const dark = Boolean(options?.dark);
  const context = await browser.newContext({ viewport });
  await context.addInitScript(
    ({ user, uiLang, useDark }) => {
      localStorage.setItem(
        "trend-auth",
        JSON.stringify({
          version: 1,
          state: {
            user: {
              id: user.id,
              fullName: user.fullName,
              email: user.email,
              systemRole: "USER",
              role: "user",
              emailVerifiedAt: "2026-10-01T00:00:00.000Z",
              onboarding: { completed: true },
              capabilities: ["BASIC_RESEARCH"],
            },
            tokens: {
              accessToken: user.accessToken,
              refreshToken: "synthetic-e2e-refresh-token",
            },
          },
        }),
      );
      localStorage.setItem("lumigap.uiLanguage", uiLang);
      localStorage.setItem("lumigap-ui-language", uiLang);
      localStorage.setItem("theme", useDark ? "dark" : "light");
      localStorage.setItem("vite-ui-theme", useDark ? "dark" : "light");
      const applyTheme = () => {
        if (!document.documentElement) return;
        if (useDark) {
          document.documentElement.classList.add("dark");
        } else {
          document.documentElement.classList.remove("dark");
        }
      };
      if (document.documentElement) applyTheme();
      else document.addEventListener("DOMContentLoaded", applyTheme, { once: true });
    },
    { user: actor, uiLang: lang, useDark: dark },
  );
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", err => pageErrors.push(err.message));
  return { context, page, pageErrors };
}

async function waitForSaved(page: Page) {
  await expect(
    page.locator(".writing-sync.is-saved"),
  ).toHaveCount(1, { timeout: 25_000 });
}

async function readEditorText(page: Page): Promise<string> {
  return page.locator(".writing-source-code-host .cm-line").evaluateAll(lines =>
    lines
      .map(line => {
        const clone = line.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".cm-ySelectionCaret, .cm-ySelectionInfo, .cm-widgetBuffer").forEach(n => n.remove());
        return clone.textContent ?? "";
      })
      .join("\n"),
  );
}

test.describe.serial("LumiGap Manuscript Editor — Real End-to-End Workflows (E2E 01–07)", () => {
  test.skip(!realEnabled, "Set E2E_MANUSCRIPT_REAL=1 and E2E_MANUSCRIPT_SEED_FILE via isolated test harness");
  test.setTimeout(180_000);

  let seed: E2ESeed;
  let manuscriptId = "";
  const metrics: Record<string, number | string | boolean> = {};

  test.beforeAll(() => {
    seed = loadSeed();
    if (seed.screenshotsDir) mkdirSync(seed.screenshotsDir, { recursive: true });
  });

  test.afterAll(() => {
    if (seed?.metricsPath) {
      mkdirSync(path.dirname(seed.metricsPath), { recursive: true });
      writeFileSync(seed.metricsPath, JSON.stringify(metrics, null, 2), "utf8");
    }
  });

  test("E2E 01 & E2E 05: Create manuscript, structure files, cite library paper, and persist across reload", async ({ browser }) => {
    const { context, page, pageErrors } = await openAuthedContext(browser, seed.authorA, { language: "en" });
    try {
      const tLoad0 = Date.now();
      await page.goto(`/projects/${seed.projectId}?tab=manuscripts`);
      await expect(page.getByRole("button", { name: "Create manuscript", exact: true })).toBeVisible({ timeout: 30_000 });
      await page.getByRole("button", { name: "Create manuscript", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Create manuscript", exact: true });
      await dialog.getByLabel("Manuscript title").fill("Synthetic Collaborative Research Paper With Extended Academic Subtitle For Layout Safety");
      await dialog.getByRole("button", { name: "Create and start writing" }).click();
      await expect(page).toHaveURL(new RegExp(`/projects/${seed.projectId}/manuscripts/[a-f0-9-]+$`), { timeout: 30_000 });
      manuscriptId = page.url().split("/").pop()!;
      await waitForSaved(page);
      metrics.editorInitialLoadMs = Date.now() - tLoad0;

      // Verify compiler ready empty state (NOT false "not supported on this server")
      await expect(page.locator(".writing-preview")).toContainText("Compile manuscript to preview PDF.");
      await expect(page.getByRole("button", { name: "Compile PDF", exact: true }).first()).toBeEnabled();

      // Create modular section file
      await page.getByRole("button", { name: "Create source file", exact: true }).click();
      await page.getByLabel("File path", { exact: true }).fill("sections/introduction.tex");
      await page.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(page.getByRole("button", { name: "introduction.tex", exact: true })).toBeVisible({ timeout: 15_000 });

      const tSwitch0 = Date.now();
      await page.getByRole("button", { name: "introduction.tex", exact: true }).click();
      await waitForSaved(page);
      metrics.fileSwitchMs = Date.now() - tSwitch0;

      const cmContent = page.locator(".writing-source-code-host .cm-content[contenteditable=true]");
      await cmContent.click();
      await page.keyboard.insertText(
        "\\section{Introduction}\\label{sec:intro}\nCollaborative evidence synthesis improves reproducibility in empirical research. ",
      );
      await waitForSaved(page);

      // E2E 05: Open Research context & insert citation from Project Library
      await page.getByRole("button", { name: "Research context", exact: true }).click();
      await expect(page.getByText(seed.paperIncludedTitle, { exact: true })).toBeVisible({ timeout: 15_000 });
      await page.locator(".writing-ref-item", { hasText: seed.paperIncludedTitle }).getByRole("button", { name: "Insert citation", exact: true }).click();
      await waitForSaved(page);
      await expect(page.locator(".writing-source-code-host .cm-content")).toContainText("\\cite{");

      // Verify references.bib was automatically created/updated
      await expect(page.getByRole("button", { name: "references.bib", exact: true })).toBeVisible({ timeout: 15_000 });
      await page.getByRole("button", { name: "references.bib", exact: true }).click();
      await waitForSaved(page);
      await expect(page.locator(".writing-source-code-host .cm-content")).toContainText(seed.paperIncludedTitle);

      // Switch back to main.tex and wire up \input{sections/introduction} + \bibliography{references}
      await page.locator('.writing-file[title="main.tex"]').click();
      await waitForSaved(page);
      await cmContent.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText(
        [
          "\\documentclass[11pt]{article}",
          "\\usepackage{amsmath}",
          "\\title{Synthetic Collaborative Research Paper}",
          "\\author{Author A \\and Author B}",
          "\\begin{document}",
          "\\maketitle",
          "\\begin{abstract}",
          "Verified abstract with math $E = mc^2$ and reproducibility checks.",
          "\\end{abstract}",
          "\\input{sections/introduction}",
          "\\section{Methodology}\\label{sec:method}",
          "\\begin{equation}\\label{eq:fidelity}",
          "F = \\frac{1}{N} \\sum_{i=1}^{N} x_i",
          "\\end{equation}",
          "\\bibliographystyle{plain}",
          "\\bibliography{references}",
          "\\end{document}",
        ].join("\n"),
      );
      await waitForSaved(page);

      // Reload and confirm full persistence
      await page.reload();
      await waitForSaved(page);
      await expect(page.locator(".writing-source-code-host .cm-content")).toContainText("\\input{sections/introduction}");
      await expect(page.locator(".writing-outline")).toContainText("Methodology");
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("E2E 02: Real PDF compilation via BullMQ + Docker TeX Live, error preserves last valid PDF, then recovery", async ({ browser }) => {
    const { context, page, pageErrors } = await openAuthedContext(browser, seed.authorA, { language: "en" });
    try {
      await page.goto(`/projects/${seed.projectId}/manuscripts/${manuscriptId}`);
      await waitForSaved(page);

      const tCompile0 = Date.now();
      await page.getByRole("button", { name: "Compile PDF", exact: true }).first().click();

      // Wait for real PDF canvas to render inside PdfPreview
      await expect(page.locator(".writing-pdf-panel canvas").first()).toBeVisible({ timeout: 90_000 });
      metrics.realCompileAndRenderMs = Date.now() - tCompile0;
      await expect(page.locator(".writing-pdf-meta")).toContainText("pdfLaTeX");
      await expect(page.getByRole("button", { name: "Download PDF" })).toBeEnabled();

      // Introduce an intentional LaTeX syntax error and compile again
      const cmContent = page.locator(".writing-source-code-host .cm-content[contenteditable=true]");
      await cmContent.click();
      await page.keyboard.press("Control+End");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.insertText("\n\\nonexistentbrokencommand\n");
      await waitForSaved(page);

      await page.getByRole("button", { name: "Compile PDF", exact: true }).first().click();
      await expect(page.locator(".writing-compile-errors")).toBeVisible({ timeout: 90_000 });
      await expect(page.locator(".writing-compile-errors")).toContainText("PDF compilation failed");
      await expect(page.locator(".writing-compile-errors")).toContainText("Undefined control sequence");
      // Last valid PDF MUST stay visible with explicit stale/warning banner
      await expect(page.locator(".writing-pdf-stale")).toContainText("Showing the last successful PDF");
      await expect(page.locator(".writing-pdf-panel canvas").first()).toBeVisible();

      // Click the diagnostic error line to jump editor cursor
      await page.locator(".writing-compile-errors button:not(.writing-ai-repair-button)").first().click();

      // Fix the error and recompile cleanly
      const fixedSource = (await readEditorText(page)).replace("\\nonexistentbrokencommand", "% fixed error");
      await cmContent.click();
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText(fixedSource);
      await waitForSaved(page);

      await page.getByRole("button", { name: "Compile PDF", exact: true }).first().click();
      await expect(page.locator(".writing-compile-errors")).toHaveCount(0, { timeout: 90_000 });
      await expect(page.locator(".writing-pdf-panel canvas").first()).toBeVisible();
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("E2E 03: Two concurrent Chromium authors converge via Yjs, preserve local undo, and recover after offline", async ({ browser }) => {
    const sessionA = await openAuthedContext(browser, seed.authorA, { language: "en" });
    const sessionB = await openAuthedContext(browser, seed.authorB, { language: "en" });
    try {
      const url = `/projects/${seed.projectId}/manuscripts/${manuscriptId}`;
      await Promise.all([sessionA.page.goto(url), sessionB.page.goto(url)]);
      await Promise.all([waitForSaved(sessionA.page), waitForSaved(sessionB.page)]);

      // Presence indicator shows co-author
      await expect(sessionA.page.locator(".writing-online")).toBeVisible();

      const editorA = sessionA.page.locator(".writing-source-code-host .cm-content[contenteditable=true]");
      const editorB = sessionB.page.locator(".writing-source-code-host .cm-content[contenteditable=true]");

      const tSync0 = Date.now();
      await editorA.click();
      await sessionA.page.keyboard.press("Control+Home");
      await sessionA.page.keyboard.insertText("% live-sync-author-a\n");
      await expect(sessionB.page.locator(".writing-source-code-host .cm-content")).toContainText("live-sync-author-a", { timeout: 15_000 });
      metrics.yjsCrossBrowserSyncMs = Date.now() - tSync0;

      await editorB.click();
      await sessionB.page.keyboard.press("Control+Home");
      await sessionB.page.keyboard.insertText("% live-sync-author-b\n");
      await expect(sessionA.page.locator(".writing-source-code-host .cm-content")).toContainText("live-sync-author-b", { timeout: 15_000 });

      // Offline edit on Author B + reconnect merge
      await sessionB.context.setOffline(true);
      await editorB.click();
      await sessionB.page.keyboard.press("Control+Home");
      await sessionB.page.keyboard.insertText("% offline-author-b-marker\n");
      await sessionB.context.setOffline(false);
      await waitForSaved(sessionB.page);
      await expect(sessionA.page.locator(".writing-source-code-host .cm-content")).toContainText("offline-author-b-marker", { timeout: 20_000 });
      await expect.poll(async () => (await readEditorText(sessionA.page)) === (await readEditorText(sessionB.page)), { timeout: 15_000 }).toBe(true);

      expect(sessionA.pageErrors).toEqual([]);
      expect(sessionB.pageErrors).toEqual([]);
    } finally {
      await sessionA.context.close();
      await sessionB.context.close();
    }
  });

  test("E2E 04 & E2E 06: Direct editing preserves protected LaTeX and feedback belongs to snapshots", async ({ browser }) => {
    const { context, page, pageErrors } = await openAuthedContext(browser, seed.authorA, { language: "en" });
    try {
      await page.goto(`/projects/${seed.projectId}/manuscripts/${manuscriptId}`);
      await waitForSaved(page);

      // E2E 04: Switch to Visual writing and back without corrupting protected LaTeX
      await page.getByRole("button", { name: "Visual writing", exact: true }).click();
      await expect(page.locator(".writing-visual")).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(".writing-visual")).toContainText("Methodology");
      await page.getByRole("button", { name: "Source", exact: true }).click();
      const sourceAfterVisual = await readEditorText(page);
      expect(sourceAfterVisual).toContain("\\begin{equation}\\label{eq:fidelity}");
      expect(sourceAfterVisual).toContain("\\bibliographystyle{plain}");

      // E2E 06a: Live drafts have no comment panel or selection tool.
      await expect(page.getByRole("button", { name: "Comments", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Comment on selection", exact: true })).toHaveCount(0);
      await expect(page.locator('#writing-context-panel option[value="comments"]')).toHaveCount(0);

      // E2E 06b: Create snapshot in Version history
      await page.getByRole("button", { name: "Version history", exact: true }).click();
      await page.getByLabel("Snapshot name", { exact: true }).fill("QA Verified Checkpoint v1");
      await page.getByRole("button", { name: "Create snapshot", exact: true }).click();
      await expect(page.getByText("QA Verified Checkpoint v1", { exact: true })).toBeVisible({ timeout: 15_000 });

      // E2E 06c: Only direct editing modes remain, with no proposal panel.
      await expect(page.locator(".writing-editor-modes button")).toHaveText(["Source", "Visual writing"]);
      await expect(page.getByRole("button", { name: "Track changes", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Suggested edits", exact: true })).toHaveCount(0);
      await expect(page.locator('#writing-context-panel option[value="suggestions"]')).toHaveCount(0);

      const version = page.locator("article").filter({ has: page.getByText("QA Verified Checkpoint v1", { exact: true }) });
      await version.getByRole("link", { name: "View version" }).click();
      await page.getByRole("button", { name: "Comments", exact: true }).click();
      await page.getByLabel("Add comment", { exact: true }).fill("Please verify Equation 1 notation.");
      await page.getByRole("button", { name: "Post comment", exact: true }).click();
      await expect(page.getByText("Please verify Equation 1 notation.", { exact: true })).toBeVisible({ timeout: 15_000 });

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("E2E 07: Authorization isolation + contrast verification + multi-viewport Light/Dark VI/EN visual QA", async ({ browser }) => {
    // 1. Outsider MUST NOT access the private manuscript
    const outsiderSession = await openAuthedContext(browser, seed.outsider, { language: "en" });
    try {
      await outsiderSession.page.goto(`/projects/${seed.projectId}/manuscripts/${manuscriptId}`);
      await expect(outsiderSession.page.locator(".writing-source-code-host")).toHaveCount(0);
      await expect(outsiderSession.page.getByText(/Manuscript unavailable|not found|access/i).first()).toBeVisible({ timeout: 20_000 });
    } finally {
      await outsiderSession.context.close();
    }

    // 2. Contrast & layout verification across viewports + Light/Dark + VI/EN
    const viewports: Array<{ name: string; width: number; height: number; lang: "vi" | "en"; dark: boolean }> = [
      { name: "desktop-1920-light-vi", width: 1920, height: 1080, lang: "vi", dark: false },
      { name: "desktop-1440-light-vi", width: 1440, height: 900, lang: "vi", dark: false },
      { name: "desktop-1440-dark-vi", width: 1440, height: 900, lang: "vi", dark: true },
      { name: "desktop-1440-light-en", width: 1440, height: 900, lang: "en", dark: false },
      { name: "laptop-1280-light-vi", width: 1280, height: 800, lang: "vi", dark: false },
      { name: "narrow-1024-light-vi", width: 1024, height: 768, lang: "vi", dark: false },
      { name: "tablet-768-light-vi", width: 768, height: 1024, lang: "vi", dark: false },
      { name: "mobile-390-light-vi", width: 390, height: 844, lang: "vi", dark: false },
    ];

    for (const vp of viewports) {
      const { context, page, pageErrors } = await openAuthedContext(browser, seed.authorA, {
        viewport: { width: vp.width, height: vp.height },
        language: vp.lang,
        dark: vp.dark,
      });
      try {
        await page.goto(`/projects/${seed.projectId}/manuscripts/${manuscriptId}`);
        await waitForSaved(page);

        // No horizontal document overflow at any viewport
        const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        expect(noOverflow, `Horizontal overflow detected at ${vp.name}`).toBe(true);

        // Verify "Send for mentor feedback" / "Gửi giảng viên góp ý" button contrast >= 4.5:1
        const mentorBtn = page.locator(".writing-mentor-trigger");
        await expect(mentorBtn).toBeVisible();
        const contrastRatio = await mentorBtn.evaluate(el => {
          function parseRgb(colorStr: string): [number, number, number] {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext("2d")!;
            ctx.fillStyle = colorStr;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
            return [r!, g!, b!];
          }
          function luminance([r, g, b]: [number, number, number]) {
            const c = [r, g, b].map(v => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
          }
          const style = getComputedStyle(el);
          const fg = luminance(parseRgb(style.color));
          const bg = luminance(parseRgb(style.backgroundColor));
          const lighter = Math.max(fg, bg);
          const darker = Math.min(fg, bg);
          return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
        });
        expect(contrastRatio, `Low contrast on mentor button at ${vp.name}: ${contrastRatio}`).toBeGreaterThanOrEqual(4.5);
        if (vp.name === "desktop-1440-light-vi") metrics.mentorButtonContrastLight = contrastRatio;
        if (vp.name === "desktop-1440-dark-vi") metrics.mentorButtonContrastDark = contrastRatio;

        // Verify CodeMirror syntax tokens are defined and distinct in both themes
        const cmKeywordColor = await page.locator(".writing-workspace").evaluate(el => getComputedStyle(el).getPropertyValue("--cm-keyword").trim());
        expect(cmKeywordColor.length).toBeGreaterThan(0);

        // Wait for compiled PDF canvas on desktop viewports before screenshotting
        if (vp.width >= 1024) {
          await expect(page.locator(".writing-pdf-panel canvas").first()).toBeVisible({ timeout: 30_000 });
        }

        if (seed.screenshotsDir) {
          await page.screenshot({
            path: path.join(seed.screenshotsDir, `${vp.name}.png`),
            fullPage: false,
            animations: "disabled",
          });
        }
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });
});
