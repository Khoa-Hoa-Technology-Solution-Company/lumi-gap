// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ repositories: vi.fn(), disconnect: vi.fn(), start: vi.fn(), createRepository: vi.fn() }));
vi.mock("../github-connection.api", () => ({ githubConnectionApi: mocks }));
vi.mock("../manuscripts.api", () => ({ manuscriptsApi: { createRepository: mocks.createRepository } }));
vi.mock("@/stores/auth-store", () => ({ useAuthStore: { getState: () => ({ user: { id: "original-user" } }) } }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
import { GithubConnectionFields, type GithubConnection } from "../github-connection";
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });
const connection: GithubConnection = { userId: "original-user", connectedUser: "original-user", status: { connected: true, configured: true, login: "researcher", expiresAt: null, installUrl: "https://github.com/apps/lumigap/installations/new" }, error: false, refresh: vi.fn() };
it("loads the authorized repositories on the initial StrictMode mount", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.repositories.mockResolvedValue({ repositories: [{ fullName: "team/paper", defaultBranch: "main", private: true, writable: true }], page: 1, hasMore: false });
  const host = document.createElement("div"), root = createRoot(host);
  document.body.append(host);
  try {
    await act(async () => root.render(<StrictMode><MemoryRouter><GithubConnectionFields connection={connection} repository="" disabled={false} onRepository={vi.fn()} onBranch={vi.fn()} onCredentialChange={vi.fn()} /></MemoryRouter></StrictMode>));
    expect(host.querySelector("select")?.disabled).toBe(false);
    expect(host.querySelector("select")?.textContent).toContain("team/paper");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it("selects an authorized repo/default branch and requires confirmation before disconnecting", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.repositories.mockResolvedValue({ repositories: [{ fullName: "team/paper", defaultBranch: "research", private: true, writable: true }], page: 1, hasMore: false });
  mocks.disconnect.mockResolvedValue({ disconnected: true, revoked: true });
  const host = document.createElement("div"), root = createRoot(host), repo = vi.fn(), branch = vi.fn(), changed = vi.fn(); document.body.append(host);
  const button = (text: string) => [...document.querySelectorAll("button")].find(node => node.textContent === text)!;
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={connection} repository="" disabled={false} onRepository={repo} onBranch={branch} onCredentialChange={changed} /></MemoryRouter>));
    expect(host.textContent).toContain("@researcher");
    expect(host.textContent).not.toContain("Enter a repository manually");
    expect(host.textContent).not.toContain("Source branch");
    expect(host.querySelector("input")).toBeNull();
    const select = host.querySelector("select")!;
    expect(select).not.toBeNull();
    await act(async () => { select.value = "team/paper"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(repo).toHaveBeenCalledWith("team/paper"); expect(branch).toHaveBeenCalledWith("research"); expect(mocks.repositories).toHaveBeenCalledWith("original-user", 1, expect.any(AbortSignal));
    await act(async () => button("Disconnect GitHub").click()); expect(mocks.disconnect).not.toHaveBeenCalled();
    await act(async () => button("Confirm disconnect").click()); expect(mocks.disconnect).toHaveBeenCalledWith("original-user"); expect(changed).toHaveBeenCalledOnce();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it("shows honest unavailable configuration when GitHub is not configured", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); const host = document.createElement("div"), root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={{ ...connection, connectedUser: undefined, status: { ...connection.status!, configured: false, connected: false } }} repository="" disabled={false} onRepository={vi.fn()} onBranch={vi.fn()} onCredentialChange={vi.fn()} /></MemoryRouter>));
    expect([...host.querySelectorAll("button")].find(node => node.textContent === "Connect GitHub")?.disabled).toBe(true);
    expect(host.textContent).toContain("GitHub connection is not configured"); expect(host.querySelector('input[type="password"]')).toBeNull(); expect(mocks.start).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});

it("reloads from page one for a repository created on GitHub without showing an exhausted load-more action", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.repositories.mockResolvedValueOnce({ repositories: [{ fullName: "team/old", defaultBranch: "main", private: true, writable: true }], page: 1, hasMore: false });
  const host = document.createElement("div"), root = createRoot(host); document.body.append(host);
  const button = (text: string) => [...document.querySelectorAll("button")].find(node => node.textContent === text)!;
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={connection} repository="team/old" disabled={false} onRepository={vi.fn()} onBranch={vi.fn()} onCredentialChange={vi.fn()} /></MemoryRouter>));
    expect(button("Load more repositories")).toBeUndefined();
    expect(host.querySelector(".writing-github-manual")).toBeNull();
    mocks.repositories.mockResolvedValueOnce({ repositories: [{ fullName: "team/new", defaultBranch: "main", private: true, writable: true }], page: 1, hasMore: false });
    await act(async () => button("Reload repository list").click());
    expect(mocks.repositories).toHaveBeenLastCalledWith("original-user", 1, expect.any(AbortSignal));
    expect(host.querySelector("select")?.textContent).toContain("team/new");
    expect(host.querySelector("select")?.textContent).not.toContain("team/old");
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("immediately selects a newly created repository and adds it to the chooser", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.repositories.mockResolvedValue({ repositories: [], page: 1, hasMore: false });
  mocks.createRepository.mockResolvedValue({ fullName: "team/new-paper", defaultBranch: "research", private: true, writable: true });
  const host = document.createElement("div"), root = createRoot(host), repo = vi.fn(), branch = vi.fn(); document.body.append(host);
  const button = (text: string) => [...document.querySelectorAll("button")].find(node => node.textContent === text)!;
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={connection} projectId="project" repository="" disabled={false} onRepository={repo} onBranch={branch} onCredentialChange={vi.fn()} /></MemoryRouter>));
    await act(async () => button("Create new GitHub repository").click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Create new GitHub repository");
    expect(host.querySelector('input[placeholder="research-paper"]')).toBeNull();
    await act(async () => {
      const name = document.querySelector<HTMLInputElement>('input[placeholder="research-paper"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "new-paper");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Create repository").click());
    expect(mocks.createRepository).toHaveBeenCalledWith({ name: "new-paper", isPrivate: true, projectId: "project" }, "original-user");
    expect(repo).toHaveBeenCalledWith("team/new-paper"); expect(branch).toHaveBeenCalledWith("research");
    expect(host.querySelector("select")?.textContent).toContain("team/new-paper");
    expect(host.textContent).toContain("Repository selected. Connect it to the manuscript below.");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(button("Load more repositories")).toBeUndefined();
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("keeps repository controls hidden and does not fetch the list until replacement is requested", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"), root = createRoot(host); document.body.append(host);
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={connection} projectId="project" showRepositories={false} repository="team/paper" disabled={false} onRepository={vi.fn()} onBranch={vi.fn()} onCredentialChange={vi.fn()} /></MemoryRouter>));
    expect(host.querySelector("select")).toBeNull();
    expect(host.textContent).not.toContain("Create new GitHub repository");
    expect(mocks.repositories).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("retains the new repository name inside the popup after a failure and allows a deliberate retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.repositories.mockResolvedValue({ repositories: [], page: 1, hasMore: false });
  mocks.createRepository.mockRejectedValueOnce(new Error("GitHub unavailable"));
  const host = document.createElement("div"), root = createRoot(host); document.body.append(host);
  const button = (text: string) => [...document.querySelectorAll("button")].find(node => node.textContent === text)!;
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={connection} projectId="project" repository="" disabled={false} onRepository={vi.fn()} onBranch={vi.fn()} onCredentialChange={vi.fn()} /></MemoryRouter>));
    expect([...host.querySelectorAll("button")].findIndex(node => node.textContent === "Create new GitHub repository")).toBeLessThan([...host.querySelectorAll("button")].findIndex(node => node.textContent === "Reload repository list"));
    await act(async () => button("Create new GitHub repository").click());
    await act(async () => {
      const name = document.querySelector<HTMLInputElement>('input[placeholder="research-paper"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "my-paper");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Create repository").click());
    expect(document.querySelector('[role="dialog"] [role="alert"]')).not.toBeNull();
    expect(document.querySelector<HTMLInputElement>('input[placeholder="research-paper"]')?.value).toBe("my-paper");
    expect(mocks.createRepository).toHaveBeenCalledOnce();
    mocks.createRepository.mockResolvedValueOnce({ fullName: "team/my-paper", defaultBranch: "main", private: true });
    await act(async () => button("Create repository").click());
    expect(mocks.createRepository).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("shows inline red format validation and applies a one-click valid suggestion for invalid repository names", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.repositories.mockResolvedValue({ repositories: [], page: 1, hasMore: false });
  const host = document.createElement("div"), root = createRoot(host); document.body.append(host);
  const button = (text: string) => [...document.querySelectorAll("button")].find(node => node.textContent === text)!;
  const setInput = async (value: string) => {
    await act(async () => {
      const name = document.querySelector<HTMLInputElement>('input[placeholder="research-paper"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, value);
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(<MemoryRouter><GithubConnectionFields connection={connection} projectId="project" repository="" disabled={false} onRepository={vi.fn()} onBranch={vi.fn()} onCredentialChange={vi.fn()} /></MemoryRouter>));
    await act(async () => button("Create new GitHub repository").click());
    // Fresh open should not show red error before input/blur
    expect(document.querySelector("#github-repo-name-error")).toBeNull();

    // Typing spaces triggers red error + one-click suggestion
    await setInput("my research paper");
    const inputEl = document.querySelector<HTMLInputElement>('input[placeholder="research-paper"]')!;
    expect(inputEl.getAttribute("aria-invalid")).toBe("true");
    expect(document.querySelector("#github-repo-name-error")?.textContent).toContain("Repository name cannot contain spaces");
    expect(button("Create repository").disabled).toBe(true);

    // Typing Vietnamese accents triggers non-ASCII message + sanitized suggestion
    await setInput("bản-thảo-2026");
    expect(document.querySelector("#github-repo-name-error")?.textContent).toContain("Use unaccented Latin letters");
    const suggestionBtn = button("ban-thao-2026");
    expect(suggestionBtn).toBeDefined();

    // Clicking suggestion populates valid name, clears red error, and enables submit
    await act(async () => suggestionBtn.click());
    expect(inputEl.value).toBe("ban-thao-2026");
    expect(inputEl.getAttribute("aria-invalid")).toBeNull();
    expect(document.querySelector("#github-repo-name-error")).toBeNull();
    expect(button("Create repository").disabled).toBe(false);

    // 403 GITHUB_CREATE_REPO_NOT_ALLOWED shows actionable message + pre-filled github.com/new link
    mocks.createRepository.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 403, data: { error: { message: "Forbidden", details: { reason: "GITHUB_CREATE_REPO_NOT_ALLOWED" } } } },
    });
    await act(async () => button("Create repository").click());
    const alert = document.querySelector('[role="dialog"] [role="alert"]');
    expect(alert?.textContent).toContain("GitHub App cannot create repositories directly");
    const newRepoLink = alert?.querySelector<HTMLAnchorElement>('a[href^="https://github.com/new"]');
    expect(newRepoLink?.href).toBe("https://github.com/new?name=ban-thao-2026&visibility=private");
  } finally { await act(async () => root.unmount()); host.remove(); }
});
