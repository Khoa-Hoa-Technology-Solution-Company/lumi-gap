import { AppError } from "../../common/exceptions/app-error.js";
import type { Prisma } from "../../generated/prisma/client.js";

/** A manuscript synchronizes all supported files in a branch, so bindings cannot share it. */
export async function githubManuscriptScopeConflict(tx: Prisma.TransactionClient, workspaceId: string, repository: string, branch: string, lock = false) {
  const name = repository.toLowerCase();
  if (lock) await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`github-manuscript:${name}:${branch}`}, 0))`;
  const [result] = await tx.$queryRaw<Array<{ conflict: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM manuscript_remote_bindings r
      JOIN draft_workspaces w ON w.id = r.workspace_id
      WHERE lower(r.repository) = ${name} AND r.branch = ${branch}
        AND r.workspace_id <> ${workspaceId}::uuid AND w.deleted_at IS NULL
    ) AS conflict`;
  return result?.conflict ?? false;
}

export async function assertExclusiveGithubManuscriptScope(tx: Prisma.TransactionClient, workspaceId: string, repository: string, branch: string) {
  if (await githubManuscriptScopeConflict(tx, workspaceId, repository, branch, true)) {
    throw AppError.conflict("This GitHub branch is linked to another manuscript. Choose a different branch or unlink the overlapping binding.", { reason: "GITHUB_BINDING_OVERLAP" });
  }
}
