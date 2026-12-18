import { config } from "dotenv";
import { expand } from "dotenv-expand";
import { Client } from "pg";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

const backend = fileURLToPath(new URL("../", import.meta.url));
const root = resolve(backend, "../..");
const values = { ...process.env };
expand({ ...config({ path: resolve(root, ".env"), processEnv: values, quiet: true }), processEnv: values });
const original = new URL(values.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(original.hostname)) throw new Error("Use local PostgreSQL for this isolated test runner.");
const name = process.env.LUMIGAP_TEST_DATABASE ?? "lumigap_unified_identity_test";
if (!/^[a-z][a-z0-9_]{0,50}_test$/.test(name)) throw new Error("Use a bounded local _test database name.");
if (original.pathname === `/${name}`) throw new Error("The runner requires the application URL and derives its own isolated database.");
const adminUrl = new URL(original); adminUrl.pathname = "/postgres";
const admin = new Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 10_000 });
try {
  await admin.connect();
  if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount) await admin.query(`CREATE DATABASE "${name}"`);
} finally { await admin.end(); }
const url = new URL(original); url.pathname = `/${name}`;
const redisUrl = new URL(values.REDIS_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(redisUrl.hostname)) throw new Error("Local Redis is required.");
redisUrl.pathname = "/14";
const env = { ...values, DATABASE_URL: url.href, REDIS_URL: redisUrl.href, NODE_ENV: "test", RATE_LIMIT_STORE: "memory", EMAIL_DELIVERY_MODE: "disabled", LOG_LEVEL: "error", ORCID_CLIENT_ID: "", ORCID_CLIENT_SECRET: "", BREVO_SMTP_KEY: "", SMTP_PASS: "" };
for (const key of Object.keys(env)) if (key.endsWith("_INTEGRATION")) delete env[key];
env.UNIFIED_IDENTITY_INTEGRATION = "1";
env.STUDENT_AFFILIATION_INTEGRATION = "1";
env.LECTURER_VERIFICATION_INTEGRATION = "1";
env.PROJECT_INVITATIONS_INTEGRATION = "1";
const run = args => new Promise((resolveRun, reject) => {
  const child = spawn(process.execPath, args, { cwd: backend, env, stdio: "inherit", shell: false, windowsHide: true });
  child.once("error", reject);
  child.once("exit", code => code === 0 ? resolveRun() : reject(new Error(`Identity verification failed (${code}).`)));
});
await run(["../../node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma7.config.ts"]);
const defaults = [
  "src/modules/auth/__tests__/unified-identity.persistence.test.ts",
  "src/modules/auth/__tests__/google-identity-token.test.ts",
  "src/modules/auth/__tests__/google-oidc.service.test.ts",
  "src/modules/auth/__tests__/google-browser-binding.test.ts",
  "src/infrastructure/__tests__/http-logging.test.ts",
  "src/modules/academic-profiles/__tests__/academic-identity.policy.test.ts",
  "src/modules/auth/__tests__/open-academic-onboarding.persistence.test.ts",
];
await run(["../../node_modules/vitest/vitest.mjs", "run", ...(process.argv.slice(2).length ? process.argv.slice(2) : defaults), "--maxWorkers=1", "--minWorkers=1"]);
