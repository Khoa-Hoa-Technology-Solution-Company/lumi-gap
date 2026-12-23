// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AxiosError } from "axios";
import type { SyncChange } from "../remote-sync-plan";

const mocks = vi.hoisted(() => ({
  remote: vi.fn(),
  detail: vi.fn(),
  syncSource: vi.fn(),
  bindRemote: vi.fn(),
  unbindRemote: vi.fn(),
  importBundle: vi.fn(),
  head: vi.fn(),
  pull: vi.fn(),
  push: vi.fn(),
  changes: vi.fn(),
  branches: vi.fn(),
  plan: vi.fn(),
  prepare: vi.fn(),
  changed: vi.fn(),
  remoteHistory: vi.fn(),
  createConflictBranch: vi.fn(),
  commonBase: vi.fn(),
  recentCommits: vi.fn(),
  initializeRepository: vi.fn(),
  disconnect: vi.fn(),
  startOAuth: vi.fn(),
  connected: true,
  configured: true,
  login: "researcher" as string | null,
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    language: "en",
    t: (value: string, values?: Record<string, string | number>) =>
      values ? value.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k] ?? "")) : value,
  }),
}));

vi.mock("../manuscripts.api", () => ({ manuscriptsApi: mocks }));
vi.mock("../github-connection.api", () => ({
  githubConnectionApi: {
    initializeRepository: mocks.initializeRepository,
    disconnect: mocks.disconnect,
  },
}));
vi.mock("../github-connection", () => ({
  useGithubConnection: () => ({
    userId: "member",
    connectedUser: mocks.connected ? "member" : undefined,
    status: {
      configured: mocks.configured,
      connected: mocks.connected,
      login: mocks.connected ? mocks.login : null,
      expiresAt: null,
      installUrl: null,
    },
    error: false,
    refresh: vi.fn(),
  }),
  useGithubDialogOpen: () => [false, vi.fn()] as const,
  startGithubOAuth: mocks.startOAuth,
  GithubConnectionFields: ({
    repository,
    onRepository,
    onBranch,
    disabled,
    showRepositories = true,
  }: {
    repository: string;
    onRepository: (value: string) => void;
    onBranch: (value: string) => void;
    disabled: boolean;
    showRepositories?: boolean;
  }) =>
    showRepositories ? (
      <div>
        <input
          aria-label="Repository"
          value={repository}
          disabled={disabled}
          onChange={event => onRepository(event.target.value)}
        />
        <button type="button" onClick={() => onBranch("develop")}>
          Switch to develop
        </button>
      </div>
    ) : null,
}));

vi.mock("../manuscript-github-client", () => ({
  validateRepository: vi.fn(),
  decodeRepositoryContent: (val: string) => Buffer.from(val, "base64"),
  ManuscriptGithubClient: class {
    authenticated = true;
    head = mocks.head;
    pull = mocks.pull;
    push = mocks.push;
    changes = mocks.changes;
    branches = mocks.branches;
    createConflictBranch = mocks.createConflictBranch;
    commonBase = mocks.commonBase;
    recentCommits = mocks.recentCommits;
  },
}));

vi.mock("../remote-sync-plan", async original => ({
  ...(await original<typeof import("../remote-sync-plan")>()),
  planSync: mocks.plan,
  fingerprints: async () => [],
}));

import { ManuscriptRemoteSync } from "../manuscript-remote-sync";
import { ManuscriptGithub } from "../manuscript-github";
import { GithubRecentCommits } from "../github-recent-commits";
import { GithubSourceDiff } from "../github-source-diff";

const sha = "a".repeat(40);
const file = { path: "main.tex", content: "dGV4" };
const changedFile = { path: "main.tex", content: "bmV3dGV4" };
const binding = {
  repository: "team/paper",
  branch: "main",
  head: sha,
  baseline: [{ path: file.path, sha }],
  revision: 1,
  isPrivate: true,
};

let clean: (() => Promise<void>) | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.connected = true;
  mocks.configured = true;
  mocks.login = "researcher";
  mocks.remote.mockResolvedValue(binding);
  mocks.detail.mockResolvedValue({ canWrite: true, canManageGithub: true, version: 4 });
  mocks.head.mockResolvedValue({
    sha,
    tree: sha,
    private: true,
    writable: true,
    entries: [{ path: "main.tex", mode: "100644", type: "blob", sha, size: 12 }],
  });
  mocks.pull.mockResolvedValue({ files: [file], skipped: [] });
  mocks.prepare.mockResolvedValue({ files: [file], sourceVersion: 4, mainFile: "main.tex" });
  mocks.plan.mockResolvedValue([
    { path: file.path, kind: "REMOTE", local: file, remote: changedFile },
  ] satisfies SyncChange[]);
  mocks.syncSource.mockResolvedValue({ version: 5 });
  mocks.bindRemote.mockResolvedValue({});
  mocks.unbindRemote.mockResolvedValue({ unlinked: true });
  mocks.changes.mockResolvedValue([changedFile]);
  mocks.branches.mockResolvedValue(["main", "develop"]);
  mocks.push.mockResolvedValue(`https://github.com/team/paper/commit/${sha}`);
  mocks.remoteHistory.mockResolvedValue([]);
  mocks.commonBase.mockResolvedValue({ sha, tree: sha, private: true, writable: true, entries: [] });
  mocks.recentCommits.mockResolvedValue([]);
  mocks.disconnect.mockResolvedValue({ disconnected: true, revoked: true });
  mocks.importBundle.mockResolvedValue({ id: "ms-imported", version: 1, ignoredFiles: [] });
  mocks.createConflictBranch.mockResolvedValue({
    branch: "lumigap/conflict-12345",
    commitUrl: "https://github.com/team/paper/commit/12345",
    compareUrl: "https://github.com/team/paper/compare/main...lumigap%2Fconflict-12345?expand=1",
    repository: "team/paper",
    target: "main",
  });
});

afterEach(async () => {
  await clean?.();
  clean = undefined;
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function render(canWrite = true, canManageGithub = true) {
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  const show = (active = true, writable = canWrite) =>
    root.render(
      <ManuscriptRemoteSync
        project="project"
        manuscript="draft"
        active={active}
        canWrite={writable}
        canManageGithub={canManageGithub}
        prepare={mocks.prepare}
        onChanged={mocks.changed}
      />,
    );
  await act(async () => show());
  clean = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  return {
    host,
    show,
    button: (label: string) =>
      [...host.querySelectorAll<HTMLButtonElement>("button")].find(
        node => node.textContent?.trim() === label || node.getAttribute("aria-label") === label,
      )!,
  };
}

it("renders State A when not connected and not linked, with no 3-tab bar", async () => {
  mocks.connected = false;
  mocks.remote.mockResolvedValue(null);
  const { host, button } = await render();
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.textContent).toContain("Connect manuscript to GitHub");
  expect(host.textContent).toContain("Not required to use the editor.");
  expect(button("Connect GitHub")).toBeDefined();
  expect(button("Receive changes from GitHub")).toBeUndefined();
});

it("renders State B when connected but unlinked, allows choosing repo/branch and links without transferring source", async () => {
  mocks.remote.mockResolvedValue(null);
  const { host, button } = await render();
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.textContent).toContain("@researcher");
  expect(host.textContent).toContain("Linking does not overwrite or send source automatically.");
  expect(button("Link manuscript").disabled).toBe(true);

  await act(async () => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "my-team/my-paper",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Switch to develop").click());
  await act(async () => button("Link manuscript").click());

  expect(mocks.bindRemote).toHaveBeenCalledWith(
    "project",
    "draft",
    expect.objectContaining({
      repository: "my-team/my-paper",
      branch: "develop",
      head: sha,
      baseline: [],
      isPrivate: true,
      direction: "LINK",
      expectedRevision: 0,
      expectedVersion: 4,
    }),
  );
  expect(mocks.prepare).not.toHaveBeenCalled();
  expect(mocks.syncSource).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(host.textContent).toContain("my-team/my-paper");
  expect(button("Receive changes from GitHub")).toBeDefined();
  expect(button("Send changes to GitHub")).toBeDefined();
});

it("renders State C cleanly with only linked status, Receive, Send, gear settings and history link", async () => {
  const { host, button } = await render();
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.textContent).toContain("Linked");
  expect(host.textContent).toContain("team/paper");
  expect(host.textContent).toContain("main");
  expect(host.textContent).toContain("Private repository");
  expect(button("Receive changes from GitHub")).toBeDefined();
  expect(button("Send changes to GitHub")).toBeDefined();
  expect(button("GitHub settings")).toBeDefined();
  expect(button("Synchronization history")).toBeDefined();
  expect(button("Inspect synchronization")).toBeUndefined();
});

it.each(["pull", "push"] as const)(
  "shows preview and requires explicit user confirmation before applying %s",
  async direction => {
    const { host, button } = await render();
    await act(async () =>
      button(
        direction === "pull" ? "Receive changes from GitHub" : "Send changes to GitHub",
      ).click(),
    );

    // Preview shown; nothing written yet.
    expect(host.textContent).toContain("Preview changes");
    if (direction === "push") {
      expect(host.textContent).toContain("save the merged result in LumiGap");
    } else {
      expect(host.textContent).toContain("without pushing to GitHub");
    }
    expect(mocks.syncSource).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.bindRemote).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalledWith(true);

    // Confirm applies via existing pipeline.
    await act(async () =>
      button(direction === "pull" ? "Confirm receive" : "Confirm send").click(),
    );
    expect(mocks.syncSource).toHaveBeenCalledOnce();
    expect(mocks.push).toHaveBeenCalledTimes(direction === "push" ? 1 : 0);
    expect(mocks.bindRemote).toHaveBeenCalledWith(
      "project",
      "draft",
      expect.objectContaining({ direction: direction === "pull" ? "PULL" : "PUSH" }),
    );
    expect(mocks.changed).toHaveBeenCalledOnce();
  },
);

it("skips unnecessary local syncSource when pushing local-only changes", async () => {
  mocks.plan.mockResolvedValue([
    { path: file.path, kind: "LOCAL", local: changedFile, remote: file },
  ] satisfies SyncChange[]);
  const { host, button } = await render();
  await act(async () => button("Send changes to GitHub").click());
  expect(host.textContent).toContain("send your LumiGap changes to GitHub");
  await act(async () => button("Confirm send").click());
  expect(mocks.syncSource).not.toHaveBeenCalled();
  expect(mocks.push).toHaveBeenCalledOnce();
  expect(mocks.bindRemote).toHaveBeenCalledOnce();
});

it("reports a local merge without claiming a GitHub write when the remote already matches", async () => {
  mocks.changes.mockResolvedValue([]);
  const { host, button } = await render();
  await act(async () => button("Send changes to GitHub").click());
  await act(async () => button("Confirm send").click());
  expect(mocks.syncSource).toHaveBeenCalledOnce();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Merged source saved in LumiGap. GitHub already has these changes.");
});

it.each(["SAME", "LOCAL"] as const)(
  "shows short status without writes when receiving %s-only source",
  async kind => {
    mocks.plan.mockResolvedValue([{ path: file.path, kind, local: file, remote: file }]);
    const { host, button } = await render();
    await act(async () => button("Receive changes from GitHub").click());
    expect(host.textContent).toContain(
      kind === "SAME" ? "No new changes between LumiGap and GitHub." : "No new changes on GitHub. 1 edited file on LumiGap (main.tex)",
    );
    expect(mocks.syncSource).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.bindRemote).not.toHaveBeenCalled();
  },
);

it("lets Receive repair a stale baseline after a partial merge while keeping local-only files", async () => {
  const verifiedHead = "b".repeat(40);
  const localFile = { path: "references.bib", content: btoa("Additional bibliography") };
  mocks.head.mockResolvedValue({ sha: verifiedHead, tree: sha, private: true, writable: true, entries: [] });
  mocks.plan.mockResolvedValue([
    { path: file.path, kind: "SAME", local: file, remote: file },
    { path: localFile.path, kind: "LOCAL", local: localFile },
  ] satisfies SyncChange[]);
  const { host, button } = await render();
  await act(async () => button("Receive changes from GitHub").click());
  expect(host.textContent).toContain("Confirm receive");
  await act(async () => button("Confirm receive").click());
  expect(mocks.bindRemote).toHaveBeenCalledWith("project", "draft", expect.objectContaining({ head: verifiedHead, direction: "PULL" }));
  expect(mocks.syncSource).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.prepare).not.toHaveBeenCalledWith(true);
});

it("requires an explicit replacement when GitHub removes the main LaTeX file", async () => {
  const replacement = { path: "paper.tex", content: changedFile.content };
  mocks.pull.mockResolvedValue({ files: [replacement], skipped: [] });
  mocks.plan.mockResolvedValue([
    { path: file.path, kind: "REMOTE", local: file },
    { path: replacement.path, kind: "REMOTE", remote: replacement },
  ] satisfies SyncChange[]);
  const { host, button } = await render();
  await act(async () => button("Receive changes from GitHub").click());
  expect(button("Confirm receive").disabled).toBe(true);
  const select = [...host.querySelectorAll("select")].find(control => control.closest("label")?.textContent?.includes("Choose a new main LaTeX file"));
  expect(select).toBeDefined();
  await act(async () => {
    select!.value = replacement.path;
    select!.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(button("Confirm receive").disabled).toBe(false);
  await act(async () => button("Confirm receive").click());
  expect(mocks.syncSource.mock.calls[0]?.[3]).toBe(replacement.path);
});

it("shows Choose content to keep for conflicts with no default selection and blocks confirmation until resolved", async () => {
  mocks.plan.mockResolvedValue([
    { path: file.path, kind: "CONFLICT", local: file, remote: undefined },
  ] satisfies SyncChange[]);
  const { host, button } = await render();
  await act(async () => button("Send changes to GitHub").click());

  expect(host.textContent).toContain("Choose content to keep");
  expect(host.textContent).toContain("Content on LumiGap");
  expect(host.textContent).toContain("Content on GitHub");
  expect(host.textContent).toContain("Deleted");

  const radios = host.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  expect(radios).toHaveLength(2);
  expect(radios[0]!.getAttribute("aria-checked")).toBe("false");
  expect(radios[1]!.getAttribute("aria-checked")).toBe("false");
  expect(button("Confirm send").disabled).toBe(true);

  await act(async () => radios[0]!.click());
  expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
  expect(button("Confirm send").disabled).toBe(false);
});

it("offers conflict branch creation under Advanced options when common base is verified", async () => {
  mocks.plan.mockResolvedValue([
    { path: file.path, kind: "CONFLICT", local: file, remote: changedFile },
  ] satisfies SyncChange[]);
  const { host, button } = await render();
  await act(async () => button("Send changes to GitHub").click());
  expect(host.querySelector("details")?.textContent).toContain("Advanced options");
  await act(async () => button("Create conflict branch").click());
  expect(mocks.createConflictBranch).not.toHaveBeenCalled();
  await act(async () => button("Confirm and create branch").click());
  expect(mocks.createConflictBranch).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("lumigap/conflict-12345");
  expect(mocks.syncSource).not.toHaveBeenCalled();
});

it("rejects stale comparison when local source, remote head, binding revision, or ownership changes before confirm", async () => {
  for (const kind of ["local", "remote", "binding", "ownership"] as const) {
    vi.clearAllMocks();
    mocks.remote.mockResolvedValue(binding);
    mocks.detail.mockResolvedValue({ canWrite: true, canManageGithub: true, version: 4 });
    mocks.head.mockResolvedValue({ sha, tree: sha, private: true, writable: true, entries: [] });
    mocks.pull.mockResolvedValue({ files: [file], skipped: [] });
    mocks.prepare.mockResolvedValue({ files: [file], sourceVersion: 4, mainFile: "main.tex" });
    mocks.plan.mockResolvedValue([{ path: file.path, kind: "REMOTE", local: file, remote: changedFile }]);
    mocks.remoteHistory.mockResolvedValue([]);

    const { host, button } = await render();
    await act(async () => button("Receive changes from GitHub").click());

    if (kind === "local") {
      mocks.prepare.mockResolvedValue({
        files: [{ ...file, content: "ZWRpdGVk" }],
        sourceVersion: 4,
        mainFile: "main.tex",
      });
    } else if (kind === "remote") {
      mocks.head.mockResolvedValue({ sha: "b".repeat(40), tree: sha, private: true, writable: true, entries: [] });
    } else if (kind === "binding") {
      mocks.remote.mockResolvedValue({ ...binding, revision: 2 });
    } else if (kind === "ownership") {
      mocks.detail.mockResolvedValue({ canWrite: true, canManageGithub: false, version: 4 });
    }

    await act(async () => button("Confirm receive").click());
    expect(mocks.syncSource).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.bindRemote).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await clean?.();
    clean = undefined;
  }
});

it("reports partial failure honestly and refreshes editor when local merge succeeds but GitHub push fails", async () => {
  mocks.push.mockRejectedValueOnce(new Error("GitHub branch changed or is protected"));
  const { host, button } = await render();
  await act(async () => button("Send changes to GitHub").click());
  await act(async () => button("Confirm send").click());

  expect(mocks.syncSource).toHaveBeenCalledOnce();
  expect(mocks.changed).toHaveBeenCalledOnce();
  expect(mocks.bindRemote).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Merged changes were saved in LumiGap",
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("protected or changed");
});

it("rejects push when GitHub account has read-only access without writing anything", async () => {
  mocks.head.mockResolvedValue({ sha, tree: sha, private: true, writable: false, entries: [] });
  const { host, button } = await render();
  await act(async () => button("Send changes to GitHub").click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("read-only access");
  expect(mocks.syncSource).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it("separates Unlink manuscript from Disconnect GitHub account in Settings without deleting files", async () => {
  const { host, button } = await render();
  await act(async () => button("GitHub settings").click());
  expect(host.textContent).toContain("@researcher");
  expect(host.textContent).toContain("team/paper");

  await act(async () => button("Unlink manuscript").click());
  expect(mocks.unbindRemote).not.toHaveBeenCalled();
  await act(async () => button("Confirm unlink").click());

  expect(mocks.unbindRemote).toHaveBeenCalledWith("project", "draft", 1);
  expect(mocks.disconnect).not.toHaveBeenCalled();
  expect(mocks.changed).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("Manuscript unlinked from GitHub");
  expect(button("Link manuscript")).toBeDefined();
});

it("allows disconnecting GitHub account from Settings with confirmation", async () => {
  const { button } = await render();
  await act(async () => button("GitHub settings").click());
  await act(async () => button("Disconnect GitHub account").click());
  expect(mocks.disconnect).not.toHaveBeenCalled();
  await act(async () => button("Confirm disconnect").click());
  expect(mocks.disconnect).toHaveBeenCalledWith("member");
  expect(mocks.unbindRemote).not.toHaveBeenCalled();
});

it("requires confirmation before replacing repository in Settings", async () => {
  const { host, button } = await render();
  await act(async () => button("GitHub settings").click());
  await act(async () => button("Change repository").click());
  await act(async () => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "other/paper",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(button("Change connected repository").disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await act(async () => button("Change connected repository").click());
  expect(mocks.bindRemote).toHaveBeenCalledWith(
    "project",
    "draft",
    expect.objectContaining({
      repository: "other/paper",
      baseline: [],
      expectedRevision: 1,
      expectedVersion: 4,
    }),
  );
  expect(mocks.prepare).not.toHaveBeenCalled();
});

it("handles empty repository initialization explicitly during linking", async () => {
  mocks.remote.mockResolvedValue(null);
  const { host, button } = await render();
  await act(async () => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "team/empty-paper",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const empty = new AxiosError("empty");
  empty.response = {
    data: { error: { details: { reason: "EMPTY_REPOSITORY" } } },
  } as typeof empty.response;
  mocks.head.mockRejectedValueOnce(empty);
  await act(async () => button("Link manuscript").click());
  expect(button("Initialize README and connect")).toBeDefined();

  mocks.initializeRepository.mockResolvedValue({ head: sha });
  await act(async () => button("Initialize README and connect").click());
  expect(mocks.initializeRepository).toHaveBeenCalledWith("member", {
    repository: "team/empty-paper",
    branch: "main",
    projectId: "project",
  });
  expect(mocks.bindRemote).toHaveBeenCalledOnce();
});

it("lets non-owner members view linked repository and history without disabled sync buttons or settings", async () => {
  mocks.remoteHistory.mockResolvedValue([
    {
      id: "ev-1",
      eventType: "MANUSCRIPT_REMOTE_BOUND",
      currentVersionRef: sha,
      createdAt: "2026-10-30T10:00:00Z",
      actor: { id: "u-1", name: "Alice" },
      metadata: { repository: "team/previous-paper", direction: "PUSH" },
    },
  ]);
  const { host, button } = await render(true, false);
  expect(host.textContent).toContain("team/paper");
  expect(host.textContent).toContain("Only the project owner");
  expect(button("Receive changes from GitHub")).toBeUndefined();
  expect(button("Send changes to GitHub")).toBeUndefined();
  expect(button("GitHub settings")).toBeUndefined();

  await act(async () => button("Synchronization history").click());
  expect(host.textContent).toContain("GitHub sync baseline recorded");
  expect(host.textContent).toContain("Alice");
  expect(host.querySelector(".writing-gh-commit-link")?.getAttribute("href")).toBe(
    `https://github.com/team/previous-paper/commit/${sha}`,
  );
});

it.each(["owner imports", "owner links", "member imports"] as const)("runs GitHub import with source inspection when %s", async mode => {
  mocks.head.mockResolvedValue({
    sha,
    tree: sha,
    private: true,
    writable: true,
    entries: [
      { path: "main.tex", mode: "100644", type: "blob", sha, size: 12 },
      { path: "notes.docx", mode: "100644", type: "blob", sha, size: 50 },
    ],
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  const onImported = vi.fn();
  clean = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ManuscriptGithub project="project" open hideTrigger canLink={mode !== "member imports"} onImported={onImported} />
      </MemoryRouter>,
    ),
  );
  const findBtn = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      node => node.textContent?.trim() === label,
    )!;

  // Step 2: select repository
  await act(async () => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Repository"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "lab/android-paper",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => findBtn("Continue").click());

  // Step 3: shows files to import and skipped files
  expect(document.body.textContent).toContain("1 source files will be imported.");
  expect(document.body.textContent).toContain("1 unsupported files will be skipped.");
  await act(async () => findBtn("Continue").click());

  // Step 4: title pre-filled, optional link checkbox unchecked by default
  const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (mode === "member imports") expect(checkbox).toBeNull();
  else expect(checkbox?.checked).toBe(false);
  if (mode === "owner links") await act(async () => checkbox?.click());
  await act(async () => findBtn("Import manuscript").click());

  expect(mocks.importBundle).toHaveBeenCalledOnce();
  expect(mocks.bindRemote).toHaveBeenCalledTimes(mode === "owner links" ? 1 : 0);
  expect(onImported).toHaveBeenCalledWith("ms-imported");
});

it("focuses diff on a change after a long unchanged prefix and escapes source markup", async () => {
  const prefix = "unchanged line\n".repeat(100);
  const encode = (value: string) => Buffer.from(value).toString("base64");
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  clean = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  await act(async () =>
    root.render(
      <GithubSourceDiff
        change={{
          path: "page.tex",
          kind: "LOCAL",
          local: { path: "page.tex", content: encode(prefix + "<script>new title</script>\n") },
          remote: { path: "page.tex", content: encode(prefix + "old title\n") },
        }}
      />,
    ),
  );
  expect(host.querySelector(".writing-source-added")?.textContent).toContain(
    "<script>new title</script>",
  );
  expect(host.querySelector(".writing-source-removed")?.textContent).toContain("old title");
  expect(host.querySelector("script")).toBeNull();
});

it("ignores commit responses from a previous account or repository", async () => {
  let previous!: (value: unknown) => void;
  mocks.recentCommits
    .mockReturnValueOnce(
      new Promise(resolve => {
        previous = resolve;
      }),
    )
    .mockResolvedValue([
      { sha, message: "Current repository", author: "Researcher", date: "2026-10-31T10:00:00Z" },
    ]);
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  clean = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  const show = (repository: string, userId: string) =>
    root.render(
      <GithubRecentCommits
        repository={repository}
        branch="main"
        userId={userId}
        project="project"
        active
        revision={0}
        disabled={false}
      />,
    );
  await act(async () => show("old/paper", "previous-user"));
  await act(async () => show("new/paper", "current-user"));
  await act(async () =>
    previous([{ sha, message: "Private previous repository", author: "Other", date: "" }]),
  );
  expect(host.textContent).toContain("Current repository");
  expect(host.textContent).not.toContain("Private previous repository");
});
