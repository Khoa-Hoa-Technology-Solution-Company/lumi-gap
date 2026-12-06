import { createHash } from "node:crypto";

type TreeEntry = { path: string; mode: string; type: "blob"; sha: string; size: number };
type Commit = { tree: { sha: string }; parents: { sha: string }[] };

export function githubBrowserFixture(repository: string, token: string) {
  const trees = new Map<string, Map<string, TreeEntry>>();
  const blobs = new Map<string, Buffer>();
  const commits = new Map<string, Commit>();
  let sequence = 0, head = "", refUpdates = 0, writeFailure = false, repositoryAccessible = true;
  const nextSha = () => createHash("sha1").update(String(++sequence)).digest("hex");
  const storeBlob = (content: Buffer) => {
    const sha = createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
    blobs.set(sha, content);
    return sha;
  };
  const entry = (path: string, sha: string, mode = "100644"): TreeEntry => ({ path, sha, mode, type: "blob", size: blobs.get(sha)!.length });
  const storeTree = (entries: Map<string, TreeEntry>) => {
    const sha = nextSha();
    trees.set(sha, entries);
    return sha;
  };
  const storeCommit = (treeSha: string, parents: string[]) => {
    const sha = nextSha();
    commits.set(sha, { tree: { sha: treeSha }, parents: parents.map(sha => ({ sha })) });
    return sha;
  };
  const files = () => trees.get(commits.get(head)?.tree.sha ?? "") ?? new Map<string, TreeEntry>();
  const externalChange = (path: string, content: string) => {
    const updated = new Map(files());
    updated.set(path, entry(path, storeBlob(Buffer.from(content))));
    head = storeCommit(storeTree(updated), head ? [head] : []);
  };
  externalChange("README.md", "# Test repository\n");
  const native = globalThis.fetch;
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== "api.github.com") return native(input, init);
    const method = init?.method ?? "GET";
    const reply = (value: unknown, status = 200) => Response.json(value, { status });
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${token}`) return reply({}, 403);
    const metadata = { full_name: repository, default_branch: "main", private: true, permissions: { push: true } };
    if (url.pathname === "/user/repos" && method === "GET") return reply([metadata]);
    const base = `/repos/${repository}`;
    if (!url.pathname.startsWith(base)) return reply({}, 404);
    if (!repositoryAccessible) return reply({}, 403);
    const path = url.pathname.slice(base.length);
    if (method === "GET") {
      if (!path) return reply(metadata);
      if (path === "/git/ref/heads/main") return reply({ object: { sha: head } });
      if (path.startsWith("/git/commits/")) return reply(commits.get(path.split("/").at(-1)!) ?? {});
      if (path.startsWith("/git/trees/")) return reply({ truncated: false, tree: [...(trees.get(path.split("/").at(-1)!)?.values() ?? [])] });
      if (path.startsWith("/git/blobs/")) {
        const blob = blobs.get(path.split("/").at(-1)!);
        return blob ? reply({ encoding: "base64", content: blob.toString("base64") }) : reply({}, 404);
      }
      if (path.startsWith("/compare/")) return reply({ merge_base_commit: { sha: path.slice(9, 49) } });
    }
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (method === "POST" && path === "/git/blobs") return reply({ sha: storeBlob(Buffer.from(body.content, "base64")) });
    if (method === "POST" && path === "/git/trees") {
      const updated = new Map(trees.get(body.base_tree));
      for (const file of body.tree as { path: string; sha: string | null; mode: string }[]) {
        if (file.sha) updated.set(file.path, entry(file.path, file.sha, file.mode));
        else updated.delete(file.path);
      }
      return reply({ sha: storeTree(updated) });
    }
    if (method === "POST" && path === "/git/commits") return reply({ sha: storeCommit(body.tree, body.parents) });
    if (method === "PATCH" && path === "/git/refs/heads/main") {
      if (writeFailure) { writeFailure = false; return reply({}, 422); }
      if (body.force !== false || commits.get(body.sha)?.parents[0]?.sha !== head) return reply({}, 422);
      head = body.sha;
      refUpdates++;
      return reply({ object: { sha: head } });
    }
    throw new Error(`Unexpected GitHub fixture operation ${method} ${path}`);
  };
  return {
    fetcher,
    externalChange,
    source: (path: string) => {
      const blob = files().get(path);
      return blob ? blobs.get(blob.sha)?.toString("utf8") ?? "" : "";
    },
    failNextRefUpdate: () => { writeFailure = true; },
    revokeRepositoryAccess: () => { repositoryAccessible = false; },
    get head() { return head; },
    get refUpdates() { return refUpdates; },
  };
}
