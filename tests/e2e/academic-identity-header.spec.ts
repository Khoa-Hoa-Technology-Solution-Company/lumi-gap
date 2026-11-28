import { expect, test } from "@playwright/test";
import { identityFixture, mountIdentityFixture } from "./academic-identity.fixture";

const phase = process.env.IDENTITY_QA_PHASE ?? "after";
const root = "docs/audits/2026-11-28-academic-identity-redesign/" + phase;

for (const [kind, width, language, dark, owner] of [
  ["student", 1440, "vi", false, true], ["lecturer", 1920, "vi", false, true],
  ["researcher-orcid", 1280, "en", false, false], ["unverified", 1024, "vi", false, true],
  ["lecturer", 390, "vi", true, true], ["long", 390, "en", false, false],
  ["demo", 1440, "vi", false, true], ["researcher-orcid-manual", 390, "en", false, false],
  ["student", 390, "vi", false, true], ["lecturer", 1440, "en", true, false],
  ["long", 320, "vi", false, false], ["researcher-orcid-manual", 390, "vi", true, false],
] as const) {
  test(`visual identity ${kind} ${width} ${language} ${dark ? "dark" : "light"}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1100 });
    const profile = identityFixture(kind);
    await mountIdentityFixture(page, profile, { language, dark, owner });
    const header = page.getByRole("heading", { name: profile.displayName, exact: true }).locator("xpath=ancestor::header[1]");
    await expect(header).toBeVisible();
    await page.screenshot({ path: `${root}/${kind}-${width}-${language}-${dark ? "dark" : "light"}.png`, fullPage: false });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    if (phase === "before") return;
    await expect(header.getByRole("tablist")).toBeVisible();
    if (kind === "unverified" || kind.startsWith("researcher")) await expect(header.getByRole("button", { name: /Xác minh học thuật|Academic verification/, exact: true })).toHaveCount(0);
    else {
      const badge = header.getByRole("button", { name: /Xác minh học thuật|Academic verification/, exact: true });
      await badge.click();
      const dialog = page.getByRole("dialog", { name: /Xác minh học thuật|Academic verification/ });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).not.toBeVisible();
      await expect(badge).toBeFocused();
    }
    if (kind.startsWith("researcher-orcid")) {
      const orcid = header.getByRole("link", { name: /ORCID.*0000-0002-1825-0097/ });
      await expect(orcid).toHaveAttribute("href", "https://orcid.org/0000-0002-1825-0097");
      await expect(orcid.locator("img")).toBeVisible();
      expect(await orcid.locator("img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
      if (kind.includes("manual")) await expect(header.getByText(language === "vi" ? "(chưa xác thực)" : "(unauthenticated)", { exact: true })).toBeVisible();
    }
  });
}

test("verification supports hover, focus, click, Escape, outside dismissal and preserves navigation and actions", async ({ page, context }) => {
  test.skip(phase === "before");
  const profile = identityFixture("lecturer");
  await mountIdentityFixture(page, profile, { language: "en" });
  const header = page.getByRole("heading", { name: profile.displayName, exact: true }).locator("xpath=ancestor::header[1]");
  const badge = header.getByRole("button", { name: "Academic verification", exact: true });
  await badge.hover();
  await expect(page.getByRole("tooltip")).toContainText("verified academic information");
  await page.keyboard.press("Escape");
  await badge.focus();
  await badge.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Academic verification", exact: true });
  await expect(dialog.getByText("FPT University", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Lecturer", { exact: true })).toBeVisible();
  await dialog.screenshot({ path: `${root}/verification-scopes.png` });
  await page.keyboard.press("Escape");
  await expect(badge).toBeFocused();
  await badge.click();
  await page.getByRole("heading", { name: profile.displayName, exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await header.getByRole("tab", { name: /Academic profile/i }).click();
  await expect(page).toHaveURL(/tab=academic/);
  await header.getByRole("tab", { name: "Overview", exact: true }).click();
  await header.getByRole("button", { name: "Edit profile", exact: true }).click();
  await expect(page).toHaveURL(/edit=basic/);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await header.getByRole("button", { name: "More profile actions" }).click();
  await page.getByRole("menuitem", { name: "Share profile" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("/u/ui-researcher");
  await header.getByRole("button", { name: "More profile actions" }).click();
  await page.getByRole("menuitem", { name: "Public view" }).click();
  await expect(page).toHaveURL(/\/u\/ui-researcher\?preview=public/);
});

test("public identity omits hidden ORCID and private verification details, and supports failed profile media", async ({ page }) => {
  test.skip(phase === "before");
  const profile = identityFixture("lecturer");
  profile.academicIdentityLinks = identityFixture("researcher-orcid").academicIdentityLinks.map(link => ({ ...link, visibility: "PRIVATE" }));
  profile.avatarUrl = "/ui-fixture-avatar.png";
  profile.coverUrl = "/ui-fixture-cover.png";
  profile.affiliation.institutionalEmail = "private-email@example.test";
  await page.route("**/ui-fixture-*.png", route => route.fulfill({ status: 404, body: "" }));
  await mountIdentityFixture(page, profile, { owner: false, language: "en" });
  const header = page.getByRole("heading", { name: profile.displayName, exact: true }).locator("xpath=ancestor::header[1]");
  await expect(header.locator('a[href*="orcid.org"]')).toHaveCount(0);
  await expect(header.locator("img")).toHaveCount(0);
  await expect(header.locator(".ap-research-network")).toBeVisible();
  await header.getByRole("button", { name: "Academic verification", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Academic verification", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText("private-email@example.test");
  await expect(dialog).not.toContainText("ui-profile-fixture");
  await expect(dialog).not.toContainText("ui-user-fixture");
});

test("verification details open by mobile tap and close with focus restored", async ({ browser }) => {
  test.skip(phase === "before");
  const context = await browser.newContext({ baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await mountIdentityFixture(page, identityFixture(), { language: "vi" });
    const badge = page.getByRole("button", { name: "Xác minh học thuật", exact: true });
    await badge.tap();
    const dialog = page.getByRole("dialog", { name: "Xác minh học thuật", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("FPT University", { exact: true })).toBeVisible();
    await dialog.screenshot({ path: `${root}/verification-mobile-tap.png` });
    await dialog.getByRole("button", { name: "Đóng", exact: true }).tap();
    await expect(dialog).not.toBeVisible();
    await expect(badge).toBeFocused();
  } finally { await context.close(); }
});
