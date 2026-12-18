import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../common/exceptions/app-error.js";
import { githubBranch, githubRepository, githubSha } from "../github/github.schema.js";
import { githubService } from "../github/github.service.js";
import type { GithubWritingSource } from "./manuscript-writing.calculator.js";
import { isImportableSourcePath } from "./manuscript-import.js";

export const githubManuscriptSourceSchema = z.object({
  repository: githubRepository,
  branch: githubBranch,
  head: githubSha,
}).strict();
export type GithubManuscriptSource = z.infer<typeof githubManuscriptSourceSchema>;

/** Verify the current ref and its tree using the caller's GitHub connection. */
export async function verifyGithubManuscriptSource(projectId: string, actorId: string, source: GithubManuscriptSource) {
  const { repository, branch, head } = source;
  const request = (path: string) => githubService.request(actorId, { method: "GET", projectId, repository, path });
  const metadata = z.object({ private: z.boolean() }).safeParse(await request(""));
  if (!metadata.success) throw AppError.serviceUnavailable("GitHub returned invalid repository settings");
  const ref = z.object({ object: z.object({ sha: githubSha }) }).safeParse(await request(`/git/ref/heads/${encodeURIComponent(branch)}`));
  if (!ref.success) throw AppError.serviceUnavailable("GitHub returned an invalid branch reference");
  if (ref.data.object.sha !== head) throw AppError.conflict("GitHub branch changed. Review the latest source.");
  const commit = z.object({ tree: z.object({ sha: githubSha }) }).safeParse(await request(`/git/commits/${head}`));
  if (!commit.success) throw AppError.serviceUnavailable("GitHub returned an invalid commit");
  const tree = z.object({
    truncated: z.literal(false),
    tree: z.array(z.object({ path: z.string(), sha: githubSha, type: z.string(), mode: z.string() })).max(10000),
  }).safeParse(await request(`/git/trees/${commit.data.tree.sha}?recursive=1`));
  if (!tree.success) throw AppError.serviceUnavailable("GitHub did not return a complete source tree");
  const blobs = new Map(tree.data.tree.filter(file => file.type === "blob" && ["100644", "100755"].includes(file.mode)).map(file => [file.path, file.sha]));
  return {
    isPrivate: metadata.data.private,
    blobs,
    sourceFiles: [...blobs.keys()].filter(isImportableSourcePath),
    match(path: string, bytes: Uint8Array): GithubWritingSource | undefined {
      // Git's object ID confirms that the exact uploaded bytes match the authenticated tree.
      const stored = blobs.get(path);
      if (!stored) return;
      const blobId = createHash("sha1").update(`blob ${bytes.byteLength}\0`).update(bytes).digest("hex");
      if (stored === blobId) return { kind: "GITHUB", repository, branch, commitSha: head, path, syncActorId: actorId };
    },
  };
}
