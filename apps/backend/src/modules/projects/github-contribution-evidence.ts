import type { ContributionExternalEvidence, WorkContribution } from "@trend/shared-types";
import { z } from "zod";
import { githubRepository, githubSha } from "../github/github.schema.js";
import { githubService } from "../github/github.service.js";

function githubLink(item: ContributionExternalEvidence) {
  if (!URL.canParse(item.url)) return;
  const url = new URL(item.url);
  if (url.hostname !== "github.com" || url.protocol !== "https:" || url.port || !url.href.startsWith("https://github.com/")) return;
  const [owner, name, kind, ref, ...rest] = url.pathname.split("/").filter(Boolean);
  const repository = githubRepository.safeParse(`${owner}/${name}`);
  if (!repository.success) return { repository: "", path: "" };
  if (kind === "commit" && githubSha.safeParse(ref).success && !rest.length) return { repository: repository.data, path: `/git/commits/${ref}`, ref };
  if (kind === "pull" && ref && /^[1-9][0-9]{0,9}$/.test(ref) && (rest.length === 0 || rest.length === 1 && rest[0] === "files")) return { repository: repository.data, path: `/pulls/${ref}`, ref };
  if (!kind) return { repository: repository.data, path: "" };
  return { repository: "", path: "" };
}

/** Checks object existence with the declarer's account. Roles and descriptions remain self-reported. */
export async function verifyGithubContributionEvidence(projectId: string, actorId: string, items: ContributionExternalEvidence[]): Promise<NonNullable<WorkContribution["externalEvidence"]>> {
  let budget = 4;
  return Promise.all(items.map(async item => {
    const link = githubLink(item);
    if (!link) return item;
    if (!link.repository || budget-- <= 0) return { ...item, githubVerification: "UNVERIFIED" as const };
    try {
      const result = await githubService.request(actorId, { repository: link.repository, projectId, method: "GET", path: link.path });
      const matched = link.path.startsWith("/git/")
        ? z.object({ sha: z.literal(link.ref) }).safeParse(result).success
        : link.path.startsWith("/pulls/")
          ? z.object({ number: z.literal(Number(link.ref)) }).safeParse(result).success
          : z.object({ full_name: z.string() }).safeParse(result).data?.full_name.toLowerCase() === link.repository.toLowerCase();
      return { ...item, githubVerification: matched ? "VERIFIED" as const : "UNVERIFIED" as const };
    } catch {
      return { ...item, githubVerification: "UNVERIFIED" as const };
    }
  }));
}
