// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrcidImportPreviewResponse } from "@trend/shared-types";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (key: string) => key,
  }),
}));

const mocks = vi.hoisted(() => ({
  preview: vi.fn<() => Promise<OrcidImportPreviewResponse>>(),
  confirm: vi.fn(),
}));

vi.mock("../api/academic-profile.api", () => ({
  academicProfileApi: {
    orcidImportPreview: () => mocks.preview(),
    orcidConfirmImport: (input: unknown) => mocks.confirm(input),
  },
}));

import { OrcidImportDialog } from "../components/orcid-import-dialog";

const samplePreview: OrcidImportPreviewResponse = {
  previewToken: "synthetic-preview-token-1234567890",
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  orcid: "0000-0002-1825-0097",
  profileUrl: "https://orcid.org/0000-0002-1825-0097",
  environment: "PRODUCTION",
  fetchedAt: new Date().toISOString(),
  partialWarnings: [],
  biography: {
    available: true,
    value: "ORCID biography about distributed ML systems.",
    hasExistingProfileBiography: true,
    existingProfileBiographyPreview: "Existing bio.",
  },
  keywords: [
    { sourceKey: "kw:graph ml", value: "Graph ML", assertionOrigin: "ORCID_RECORD_HOLDER", alreadyInProfile: false },
  ],
  websites: [],
  educations: [
    {
      sourceKey: "put:10",
      putCode: "10",
      recordType: "EDUCATION",
      organizationName: "FPT University",
      roleTitle: "PhD",
      startYear: 2019,
      endYear: 2023,
      assertionOrigin: "ORGANIZATION_ASSERTED",
      alreadyImported: false,
      previouslyRemovedByUser: false,
    },
  ],
  employments: [],
  works: [
    {
      sourceKey: "put:501",
      putCode: "501",
      title: "Explainable Mentor Discovery in Academic Networks",
      publicationYear: 2025,
      isPreprint: false,
      journalTitle: "Journal of Research Systems",
      doi: "10.1000/mentor-2025",
      externalIds: [],
      assertionOrigin: "ORGANIZATION_ASSERTED",
      reconciliationStatus: "MATCHED_LUMIGAP_PAPER",
      matchedPaperId: "paper-1",
      alreadyImported: false,
      previouslyRemovedByUser: false,
    },
  ],
  summary: {
    worksCount: 1,
    matchedWorksCount: 1,
    educationsCount: 1,
    employmentsCount: 0,
    keywordsCount: 1,
    websitesCount: 0,
    hasBiography: true,
  },
  nonCommercialNotice: "Public API non-commercial notice.",
};

describe("OrcidImportDialog", () => {
  let root: Root;
  let host: HTMLDivElement;
  let cache: QueryClient;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    cache.clear();
    vi.unstubAllGlobals();
  });

  async function mountDialog(onOpenChange = vi.fn()) {
    await act(async () => {
      root.render(
        <QueryClientProvider client={cache}>
          <MemoryRouter>
            <OrcidImportDialog open onOpenChange={onOpenChange} defaultVisibility="PRIVATE" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    return onOpenChange;
  }

  it("renders preview items, defaults to keeping existing biography, and submits selected items", async () => {
    mocks.preview.mockResolvedValueOnce(samplePreview);
    mocks.confirm.mockResolvedValueOnce({
      orcid: samplePreview.orcid,
      environment: "PRODUCTION",
      importedAt: new Date().toISOString(),
      biographyAction: "SKIPPED",
      addedInterestsCount: 1,
      importedWebsitesCount: 0,
      importedEducationsCount: 1,
      importedEmploymentsCount: 0,
      importedWorksCount: 1,
      featuredWorksAddedCount: 1,
      syncStatus: {
        connected: true,
        orcid: samplePreview.orcid,
        environment: "PRODUCTION",
        status: "SYNCED",
        importedWorksCount: 1,
        importedEducationCount: 1,
        importedEmploymentCount: 0,
        importedKeywordsCount: 1,
        withdrawnCount: 0,
      },
    });

    const onOpenChange = await mountDialog();
    const dialog = document.body;
    expect(dialog.textContent).toContain("Explainable Mentor Discovery in Academic Networks");
    expect(dialog.textContent).toContain("Matched in LumiGap");
    expect(dialog.textContent).toContain("FPT University");

    // Existing biography must default to SKIP ("Keep current biography")
    const radios = [...dialog.querySelectorAll<HTMLInputElement>('input[name="orcid-bio-mode"]')];
    expect(radios[0]?.checked).toBe(true);

    const submitBtn = [...dialog.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("Confirm import"),
    );
    expect(submitBtn).toBeDefined();

    await act(async () => {
      submitBtn!.click();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    expect(mocks.confirm).toHaveBeenCalledTimes(1);
    expect(mocks.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        previewToken: samplePreview.previewToken,
        importBiography: "SKIP",
        selectedWorkKeys: ["put:501"],
        selectedEducationKeys: ["put:10"],
        selectedKeywordKeys: ["kw:graph ml"],
        visibility: "PRIVATE",
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("handles preview fetch failures gracefully without breaking the dialog", async () => {
    mocks.preview.mockRejectedValueOnce(new Error("Upstream timeout"));
    await mountDialog();
    const alert = document.body.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Could not load your public ORCID record right now.");
  });
});
