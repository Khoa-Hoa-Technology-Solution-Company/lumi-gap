import { expect, test } from "@playwright/test";
import type { ResearchGapItem } from "@trend/shared-types";

const user = {
  id: "3812469e-028b-4a1c-8482-d77acd2db7cf", fullName: "Research fixture", email: "discovery@example.org",
  systemRole: "USER", role: "user", emailVerifiedAt: "2026-10-01", onboarding: { completed: true }, capabilities: ["BASIC_RESEARCH"],
};
const corpus = {
  _id: "2605c966-bdef-49de-aedd-0a85445db259", name: "Replication corpus", topic: "Research replication",
  ownerId: user.id, picoc: {}, status: "ACTIVE", paperCount: 1,
};
const gapId = "5b5f6f0e-38f8-469a-a5bc-8bfa2468ff7f";
const paper = { id: "03b36baf-218b-4045-a870-9835cb2a9149", title: "Replication across research sites" };
const excerpt = "The findings were replicated in only one setting.";
const explanation = "The available result leaves between-site variation unexplained.";
const gapTitle = "Replication across institutions";

for (const theme of ["light", "dark"] as const) {
  test(`personal candidate reaches expert review with linked evidence in ${theme} mode`, async ({ page }) => {
    test.setTimeout(60_000);
    const mobile = theme === "dark";
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.addInitScript(({ user, theme }) => {
      localStorage.setItem("theme", theme);
      localStorage.setItem("lumigap.uiLanguage", "en");
      localStorage.setItem("trend-auth", JSON.stringify({
        version: 1, state: { user, tokens: { accessToken: "corpus-test", refreshToken: "corpus-test" } },
      }));
    }, { user, theme });

    let gap: ResearchGapItem | undefined;
    let links: unknown[] = [];
    const corpusPath = `/api/v1/literature/corpora/${corpus._id}`;
    await page.route("**/api/v1/**", async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      let data: unknown = [];
      if (request.method() === "POST") {
        if (path.endsWith("/gaps/candidates")) {
          const payload = request.postDataJSON();
          expect(payload.corpusId).toBe(corpus._id);
          gap = {
            ...payload, id: gapId, userId: user.id, version: 1, status: "active", validationStatus: "CANDIDATE",
            description: payload.observedLimitation, rationale: payload.significanceExplanation, normalizedTopic: corpus.topic.toLowerCase(),
            evidenceStatus: "weak", confidence: 0, source: "standalone", origin: "HUMAN", createdAt: "2026-10-01",
            supportingPapers: [], supportingPaperIds: [], evidencePapers: [], evidencePaperIds: [], canManage: true,
          };
          data = gap;
        } else if (path.endsWith(`/${gapId}/evidence`)) {
          const payload = request.postDataJSON();
          expect(payload).toMatchObject({ paperId: paper.id, evidenceKind: "SUPPORTING", evidenceType: "LIMITATION", excerpt, explanation, expectedVersion: 1 });
          links = [{ id: "link-one", ...payload, paperId: paper }];
          gap = { ...gap!, version: 2 };
        } else if (path.endsWith(`/${gapId}/request-validation`)) {
          expect(links).toHaveLength(1);
          expect(request.postDataJSON()).toEqual({ expectedVersion: 2 });
          gap = { ...gap!, validationStatus: "UNDER_VALIDATION" };
        } else return route.fulfill({ status: 405, json: {} });
      } else if (path.endsWith("/auth/me")) data = { user };
      else if (path.endsWith("/literature/corpora")) data = [corpus];
      else if (path === corpusPath) data = { corpus, papers: [] };
      else if (path === `${corpusPath}/evidence-map`) data = { corpusId: corpus._id, includedPaperCount: 1, includedWithEvidenceCount: 1, dimensions: {} };
      else if (path.endsWith("/gaps")) {
        return route.fulfill({ json: { success: true, data: gap ? [gap] : [], meta: { page: 1, pageSize: 20, total: gap ? 1 : 0, totalPages: gap ? 1 : 0 } } });
      } else if (path.endsWith(`/${gapId}/evidence`)) data = links;
      else if (path.endsWith(`/${gapId}/evidence-options`)) data = [{ paperId: paper.id, paperTitle: paper.title, evidenceType: "LIMITATION", excerpt }];
      else if (path.endsWith("/discussions") || path.endsWith("/directions") || path.endsWith("/analyze/active")) data = null;
      await route.fulfill({ json: { success: true, data } });
    });

    await page.goto(`/research-gap/discover?corpus=${corpus._id}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: corpus.name })).toBeVisible();
    await page.getByRole("button", { name: "Create candidate gap", exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill(gapTitle);
    await page.getByLabel("What is established").fill("One study reported a significant association.");
    await page.getByLabel("Observed limitation").fill("Existing studies use a single research setting.");
    await page.getByLabel("Missing evidence").fill("Independent replications across settings are missing.");
    await page.getByLabel("Why it matters").fill("The effect might depend on the local context.");
    await page.getByRole("button", { name: "Create candidate", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/research-gaps\\?gap=${gapId}`));

    const detail = mobile ? page.getByRole("dialog") : page.getByTestId("gap-detail-panel");
    await expect(detail.getByRole("heading", { name: gapTitle })).toBeVisible();
    const request = detail.getByRole("button", { name: "Request expert validation" });
    await expect(request).toBeDisabled();
    await detail.getByRole("button", { name: "Link evidence from corpus" }).click();
    await detail.getByRole("combobox", { name: "Choose evidence", exact: true }).selectOption(`${paper.id}:LIMITATION`);
    await expect(detail.getByText(excerpt, { exact: true })).toBeVisible();
    await detail.getByLabel("Why this source supports or challenges the claim").fill(explanation);
    await detail.getByRole("button", { name: "Link evidence", exact: true }).click();
    await expect(request).toBeEnabled();
    await expect(detail.getByText(excerpt, { exact: true })).toBeVisible();
    await request.click();
    await expect(detail.getByText("UNDER VALIDATION", { exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveClass(new RegExp(theme));
    expect(await detail.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
