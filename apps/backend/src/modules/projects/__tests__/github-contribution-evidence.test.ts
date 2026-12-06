import { beforeEach, expect, it, vi } from "vitest";
import { githubService } from "../../github/github.service.js";
import { verifyGithubContributionEvidence } from "../github-contribution-evidence.js";

vi.mock("../../github/github.service.js", () => ({ githubService: { request: vi.fn() } }));

beforeEach(() => vi.resetAllMocks());

it("checks commit and PR references under the declarer's connection and keeps evidence without access unverified", async () => {
  const sha = "a".repeat(40);
  vi.mocked(githubService.request).mockResolvedValueOnce({ sha }).mockRejectedValueOnce(new Error("GitHub repository access denied"));
  const result = await verifyGithubContributionEvidence("project", "declarer", [
    { kind: "COMMIT", label: "Method update", url: `https://github.com/group/paper/commit/${sha}`, scope: "methods.tex" },
    { kind: "PULL_REQUEST", label: "Data checks", url: "https://github.com/group/private/pull/3/files" },
    { kind: "LINK", label: "Dataset", url: "https://example.org/dataset" },
  ]);
  expect(result).toMatchObject([
    { githubVerification: "VERIFIED", scope: "methods.tex" },
    { githubVerification: "UNVERIFIED" },
    { kind: "LINK", label: "Dataset" },
  ]);
  expect(githubService.request).toHaveBeenNthCalledWith(1, "declarer", { projectId: "project", repository: "group/paper", path: `/git/commits/${sha}`, method: "GET" });
  expect(githubService.request).toHaveBeenNthCalledWith(2, "declarer", { projectId: "project", repository: "group/private", path: "/pulls/3", method: "GET" });
  expect(githubService.request).toHaveBeenCalledTimes(2);
});

it("does not verify GitHub URLs containing credentials or a different origin", async () => {
  const result = await verifyGithubContributionEvidence("project", "declarer", [
    { kind: "LINK", label: "Credentialed", url: "https://user@github.com/group/paper" },
    { kind: "LINK", label: "Lookalike host", url: "https://github.com.evil.example/group/paper" },
  ]);
  expect(result.every(item => !item.githubVerification)).toBe(true);
  expect(githubService.request).not.toHaveBeenCalled();
});
