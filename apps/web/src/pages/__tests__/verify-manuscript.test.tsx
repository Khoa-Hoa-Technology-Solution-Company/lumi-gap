// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ManuscriptPdfVerificationResult } from "@trend/shared-types";
import { VerifyManuscriptPage } from "../verify-manuscript";

const mockVerifyPdfHash = vi.fn<(sha256: string) => Promise<ManuscriptPdfVerificationResult>>();

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, language: "en" }) }));
vi.mock("@/features/manuscripts/manuscripts.api", () => ({
  manuscriptsApi: {
    verifyPdfHash: (sha256: string) => mockVerifyPdfHash(sha256),
  },
}));

let cleanup: (() => Promise<void>) | undefined;

afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.clearAllMocks();
});

async function renderPage(initialUrl: string) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[initialUrl]}>
          <Routes>
            <Route path="/verify-manuscript" element={<VerifyManuscriptPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
  });
  cleanup = async () => {
    await act(async () => root.unmount());
    client.clear();
    host.remove();
  };
  return host;
}

describe("VerifyManuscriptPage", () => {
  it("renders verified authors and CRediT roles for a confirmed SHA-256 hash", async () => {
    const sha = "a".repeat(64);
    mockVerifyPdfHash.mockResolvedValue({
      verified: true,
      status: "VERIFIED",
      sha256: sha,
      sourceVersion: 5,
      compiledAt: "2026-12-23T10:00:00.000Z",
      verifiedAt: "2026-12-23T10:15:00.000Z",
      authors: [
        { order: 1, name: "Nguyen Dinh Thanh", creditRoles: ["CONCEPTUALIZATION", "WRITING_ORIGINAL_DRAFT"] },
        { order: 2, name: "Thanh Dinh", creditRoles: ["METHODOLOGY"] },
      ],
    });

    const host = await renderPage(`/verify-manuscript?sha256=${sha}`);

    expect(mockVerifyPdfHash).toHaveBeenCalledWith(sha);
    expect(host.textContent).toContain("Verified LumiGap Manuscript");
    expect(host.textContent).toContain("1. Nguyen Dinh Thanh");
    expect(host.textContent).toContain("2. Thanh Dinh");
    expect(host.textContent).toContain("Writing Original Draft");
  });

  it("renders unverified draft status when compilation exists without co-author sign-off", async () => {
    const sha = "b".repeat(64);
    mockVerifyPdfHash.mockResolvedValue({
      verified: false,
      status: "UNVERIFIED_DRAFT",
      sha256: sha,
      sourceVersion: 2,
      compiledAt: "2026-12-23T10:00:00.000Z",
    });

    const host = await renderPage(`/verify-manuscript?sha256=${sha}`);

    expect(host.textContent).toContain("Unverified Draft Snapshot");
    expect(host.textContent).toContain("v2");
  });

  it("validates malformed manual hash input before calling the API", async () => {
    const host = await renderPage("/verify-manuscript");
    const input = host.querySelector<HTMLInputElement>("#verify-sha256-input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "short-invalid");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockVerifyPdfHash).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Please enter a valid 64-character SHA-256 hash.");
  });
});
