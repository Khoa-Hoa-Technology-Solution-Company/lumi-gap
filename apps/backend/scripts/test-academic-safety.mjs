import { spawn } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

// Reuse the local-only identity harness and its disabled outbound delivery settings.
const backend = fileURLToPath(new URL("../", import.meta.url));
const suites = [
  "src/modules/academic-safety/__tests__/academic-safety.persistence.test.ts",
  "src/modules/academic-profiles/__tests__/adaptive-lecturer.persistence.test.ts",
  "src/modules/academic-profiles/__tests__/academic-verification.policy.test.ts",
  "src/modules/auth/__tests__/unified-identity.persistence.test.ts",
  "src/modules/auth/__tests__/open-academic-onboarding.persistence.test.ts",
  "src/modules/auth/__tests__/identity-account.persistence.test.ts",
  "src/modules/authorization/__tests__/capability.service.test.ts",
  "src/modules/forum/__tests__/forum.moderation.test.ts",
  "src/modules/projects/__tests__/academic-relationships.persistence.test.ts",
  "src/modules/reviews/__tests__/peer-review.persistence.test.ts",
];
const child = spawn(process.execPath, ["scripts/test-unified-identity.mjs", ...(process.argv.length > 2 ? process.argv.slice(2) : suites)], {
  cwd: backend, env: { ...process.env, LUMIGAP_TEST_DATABASE: "lumigap_academic_safety_test" }, stdio: "inherit", shell: false, windowsHide: true,
});
child.once("error", error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
child.once("exit", code => { process.exitCode = code ?? 1; });
