// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcademicIdentityLink, AcademicProfile } from "@trend/shared-types";
import { AcademicIdentityManager } from "../components/academic-identity-manager";

const mocks = vi.hoisted(() => ({ links: [] as AcademicIdentityLink[], create: vi.fn(), update: vi.fn(), remove: vi.fn(), start: vi.fn(), redirect: vi.fn(), configured: false, failed: false, refetch: vi.fn(), disconnect: vi.fn() }));
vi.mock("../components/orcid-import-dialog", () => ({ OrcidImportDialog: () => null }));
vi.mock("../api/academic-profile.api", () => ({ academicProfileApi: { startOrcid: mocks.start } }));
vi.mock("../orcid-authorization", () => ({ redirectToOrcidAuthorization: mocks.redirect }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: (select: (value: unknown) => unknown) => select({ user: { id: "viewer" } }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../hooks/use-academic-profile", () => ({
  useOrcidAvailability: () => ({ data: { configured: mocks.configured, environment: "SANDBOX" }, isLoading: false, isError: mocks.failed, isFetching: false, refetch: mocks.refetch }),
  useOrcidSyncStatus: () => ({ data: undefined }),
  useRefreshOrcid: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDisconnectOrcid: () => ({ mutateAsync: mocks.disconnect, isPending: false }),
  useAcademicIdentityLinks: () => ({ data: mocks.links, isLoading: false, isError: false }),
  useCreateAcademicIdentity: () => ({ mutateAsync: mocks.create, isPending: false }),
  useUpdateAcademicIdentity: () => ({ mutateAsync: mocks.update, isPending: false }),
  useDeleteAcademicIdentity: () => ({ mutateAsync: mocks.remove, isPending: false }),
}));

let client: QueryClient;
let root: Root;
let container: HTMLDivElement;
const identity: AcademicIdentityLink = {
  id: "identity", provider: "ORCID", identifier: "0000-0002-1825-0097",
  visibility: "PUBLIC", connectionMethod: "OAUTH", status: "CONNECTED", verificationStatus: "PROVIDER_CONNECTED",
  createdAt: "2026-10-06T00:00:00Z", updatedAt: "2026-10-06T00:00:00Z",
};
const profile = { academicIdentityLinks: [] } as unknown as AcademicProfile;
const button = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === label)!;
async function click(label: string) { await act(async () => button(label).click()); }
async function choose(provider: string) {
  await act(async () => {
    const select = document.querySelector<HTMLSelectElement>("#academic-identity-provider")!;
    select.value = provider;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function mount(editable = true) { await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><AcademicIdentityManager profile={profile} editable={editable} /></MemoryRouter></QueryClientProvider>)); }

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  vi.clearAllMocks(); mocks.links = []; mocks.configured = false; mocks.failed = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); client.clear(); vi.unstubAllGlobals(); });

describe("Academic identity disclosure and ownership semantics", () => {
  it("keeps manual profiles usable when ORCID credentials are absent", async () => {
    await mount(); await click("identity.links.add");
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Connect ORCID to link your scholarly identifier with LumiGap.");
    expect(button("Connect ORCID").disabled).toBe(true);
    expect(dialog.querySelectorAll("input, select")).toHaveLength(0);
    expect(dialog.textContent).not.toContain("Google Scholar");
    expect(dialog.textContent).toContain("Add another academic profile");
  });

  it("requires a service selection and reveals just that provider's fields", async () => {
    await mount(); await click("identity.links.add"); await click("Add another academic profile");
    expect(document.querySelectorAll('[role="dialog"] input')).toHaveLength(0);
    expect(document.querySelector("#academic-identity-visibility")).toBeNull();
    expect(button("Add profile").disabled).toBe(true);
    const options = document.querySelector<HTMLSelectElement>("#academic-identity-provider")!.options;
    expect(Array.from(options).map((option) => option.text)).toEqual(["Choose a service", "Google Scholar", "Semantic Scholar", "OpenAlex", "Other"]);
    for (const provider of ["GOOGLE_SCHOLAR", "SEMANTIC_SCHOLAR", "OPENALEX", "OTHER"]) {
      await choose(provider);
      expect(document.querySelectorAll('[role="dialog"] input')).toHaveLength(provider === "OTHER" ? 2 : 1);
      expect(document.querySelector('[role="dialog"]')?.textContent).toContain("This profile is self-declared.");
      expect(document.querySelector("#academic-identity-visibility")).not.toBeNull();
    }
  });

  it("does not label manually entered or system linked ORCID as connected", async () => {
    mocks.links = [{ ...identity, status: "LINKED", connectionMethod: "MANUAL", verificationStatus: "UNVERIFIED" }];
    await mount();
    expect(container.textContent).toContain("identity.orcid.legacy");
    expect(container.textContent).not.toContain("Connected");
    expect(container.textContent).not.toContain("Verified Researcher");
    await click("identity.links.add");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(identity.identifier);
    expect(button("Connect ORCID").disabled).toBe(true);
  });

  it("changes only visibility for a connected ORCID and requires confirmation to disconnect", async () => {
    mocks.links = [identity];
    await mount();
    expect(container.textContent).toContain("Connected");
    expect(container.querySelector('a[href="https://orcid.org/0000-0002-1825-0097"]')).not.toBeNull();
    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>("#identity-visibility-identity")!;
      select.value = "PRIVATE"; select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(mocks.update).toHaveBeenCalledWith({ identityId: identity.id, input: { visibility: "PRIVATE" } });
    await click("Disconnect");
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Disconnect ORCID from LumiGap?");
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter((item) => item.textContent === "Disconnect").at(-1)!;
    await act(async () => confirm.click());
    expect(mocks.disconnect).toHaveBeenCalledWith({ removeImportedRecords: false });
  });

  it("shows no editing or disconnect controls to a public viewer", async () => {
    await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><AcademicIdentityManager profile={{ ...profile, academicIdentityLinks: [identity] }} editable={false} /></MemoryRouter></QueryClientProvider>));
    expect(button("Disconnect")).toBeUndefined();
    expect(button("identity.links.add")).toBeUndefined();
    expect(container.querySelector("select")).toBeNull();
  });
});

it("starts the authenticated provider redirect when configured, including upgrade of a manual claim", async () => {
  mocks.configured = true; mocks.links = [{ ...identity, connectionMethod: "MANUAL", verificationStatus: "UNVERIFIED" }];
  mocks.start.mockResolvedValue({ authorizationUrl: "https://sandbox.orcid.org/oauth/authorize", state: "test" });
  await mount(); await click("identity.links.add"); expect(button("Connect ORCID").disabled).toBe(false); await click("Connect ORCID");
  expect(mocks.redirect).toHaveBeenCalledWith({ authorizationUrl: "https://sandbox.orcid.org/oauth/authorize", state: "test" }, "viewer");
});
it("shows a start failure and leaves other profile functions available", async () => {
  mocks.configured = true; mocks.start.mockRejectedValue(new Error("provider unavailable")); await mount(); await click("identity.links.add"); await click("Connect ORCID");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("could not start"); expect(button("Add another academic profile").disabled).toBe(false);
});

it("explains why the inline connection is disabled when the server is not configured", async () => {
  await mount();
  expect(button("Connect ORCID").disabled).toBe(true);
  expect(container.querySelector('[role="status"]')?.textContent).toContain("ORCID connection is not configured yet.");
  expect(mocks.start).not.toHaveBeenCalled();
});

it("offers a retry when availability fails instead of leaving a silent disabled button", async () => {
  mocks.failed = true;
  await mount();
  expect(container.textContent).toContain("ORCID connection is temporarily unavailable.");
  await click("Try again");
  expect(mocks.refetch).toHaveBeenCalledOnce();
  expect(mocks.start).not.toHaveBeenCalled();
});

it("shows start errors beside the inline button and allows retry", async () => {
  mocks.configured = true;
  mocks.start.mockRejectedValue(new Error("provider unavailable"));
  await mount(); await click("Connect ORCID");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not start");
  expect(button("Connect ORCID").disabled).toBe(false);
});
