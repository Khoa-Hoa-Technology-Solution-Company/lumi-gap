import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const workflowPath = fileURLToPath(new URL("../../../../../.github/workflows/deploy-azure.yml", import.meta.url));
const workflow = readFileSync(workflowPath, "utf8").replace(/\r\n/g, "\n");
const smokeStep = workflow.split("      - name: Smoke test")[1]!.split("      - name: Remove SSH key")[0]!;
const smokeScript = smokeStep.split("        run: |\n")[1]!.replace(/^ {10}/gm, "");
const bash = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "/bin/bash";

// Shell functions replace network access and delay, while executing the workflow's actual Bash logic.
const stubs = `
api_calls=0
web_calls=0
curl() {
  case "$*" in
    *"/ready"*)
      api_calls=$((api_calls + 1))
      echo "SMOKE_API_CALL=$api_calls"
      if [ "$api_calls" -le "$API_FAILURES" ]; then return 28; fi
      ;;
    *)
      web_calls=$((web_calls + 1))
      echo "SMOKE_WEB_CALL=$web_calls"
      if [ "$web_calls" -le "$WEB_FAILURES" ]; then return 28; fi
      ;;
  esac
  return 0
}
sleep() { :; }
`;

function smoke(apiFailures: number, webFailures: number) {
  const result = spawnSync(bash, ["-e", "-c", stubs + smokeScript], {
    env: { ...process.env, API_FAILURES: String(apiFailures), WEB_FAILURES: String(webFailures), API_URL: "https://api.example.test", WEB_URL: "https://web.example.test" },
    encoding: "utf8",
    timeout: 10_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout,
    apiCalls: [...result.stdout.matchAll(/^SMOKE_API_CALL=/gm)].length,
    webCalls: [...result.stdout.matchAll(/^SMOKE_WEB_CALL=/gm)].length,
  };
}

describe("Azure deployment smoke test", () => {
  it("retries a web timeout after the API is already ready", () => {
    const result = smoke(0, 1);
    expect(result.status).toBe(0);
    expect(result.apiCalls).toBe(2);
    expect(result.webCalls).toBe(2);
    expect(result.stdout).toContain("API and web are ready.");
  });
  it("requires both endpoints to be ready in the same attempt", () => {
    const result = smoke(2, 0);
    expect(result.status).toBe(0);
    expect(result.apiCalls).toBe(3);
    expect(result.webCalls).toBe(3);
  });
  it("still fails after the bounded retry budget if the web remains unavailable", () => {
    const result = smoke(0, 30);
    expect(result.status).toBe(1);
    expect(result.apiCalls).toBe(30);
    expect(result.webCalls).toBe(30);
    expect(result.stdout).toContain("API or web did not become ready after 30 attempts");
    expect(result.stdout).not.toContain("API and web are ready.");
  });
});
