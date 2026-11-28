import { config } from "dotenv";
import { expand } from "dotenv-expand";
import { Client } from "pg";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

// Forward-only migrations run exclusively against this dedicated local test database.
const backend = fileURLToPath(new URL("../", import.meta.url));
const root = fileURLToPath(new URL("../../../", import.meta.url));
const values = { ...process.env };
const flag = process.argv.indexOf("--env-file");
const envFile = flag >= 0 ? process.argv[flag + 1] : resolve(root, ".env");
if (!envFile) throw new Error("--env-file requires a local environment file");
expand({ ...config({ path: envFile, processEnv: values, quiet: true }), processEnv: values });
const original = new URL(values.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(original.hostname)) throw new Error("Only local PostgreSQL is allowed");
const database = "lumigap_identity_matching_test";
if (original.pathname === `/${database}`) throw new Error("Provide the application URL; the runner derives its isolated database");
const adminUrl = new URL(original); adminUrl.pathname = "/postgres";
const admin = new Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 10000 });
try {
  await admin.connect();
  if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [database])).rowCount) await admin.query('CREATE DATABASE "lumigap_identity_matching_test"');
} finally { await admin.end(); }
const testUrl = new URL(original); testUrl.pathname = `/${database}`;
const redisUrl = new URL(values.REDIS_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(redisUrl.hostname)) throw new Error("Local Redis is required for isolated OAuth tests");
redisUrl.pathname = "/14";
const env = { ...values, REDIS_URL: redisUrl.href, DATABASE_URL: testUrl.href, NODE_ENV: "test", ORCID_INTEGRATION: "1", STUDENT_AFFILIATION_INTEGRATION: "1", MENTOR_APPLICATION_INTEGRATION: "1", MENTOR_PLAN_INTEGRATION: "1", MENTOR_ACCESS_INTEGRATION: "1", MENTORSHIP_INTEGRATION: "1", RATE_LIMIT_STORE: "memory", EMAIL_DELIVERY_MODE: "disabled", LOG_LEVEL: "error" };
async function run(args) {
  const child = spawn(process.execPath, args, { cwd: backend, env, stdio: "inherit", shell: false, windowsHide: true });
  await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", code => code === 0 ? resolve() : reject(new Error(`Verification failed (${code})`))); });
}
await run(["../../node_modules/prisma/build/index.js", "migrate", "deploy", "--config", "prisma7.config.ts"]);
await run(["../../node_modules/vitest/vitest.mjs", "run", "src/modules/academic-profiles/__tests__/orcid-oauth.persistence.test.ts", "src/modules/academic-profiles/__tests__/orcid-end-to-end.persistence.test.ts", "src/modules/academic-profiles/__tests__/lecturer-expertise.persistence.test.ts", "src/modules/auth/__tests__/open-academic-onboarding.persistence.test.ts", "src/modules/projects/__tests__/mentorship-workflow.persistence.test.ts", "src/modules/projects/__tests__/lecturer-match-evidence.test.ts", "--maxWorkers=1", "--minWorkers=1"]);
