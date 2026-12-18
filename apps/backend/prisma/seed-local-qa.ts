import "../src/config/load-env.js";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { env } from "../src/config/env.js";
import { getPrisma, disconnectPostgres } from "../src/infrastructure/database/prisma.js";
import { passwordService } from "../src/modules/auth/password.service.js";
import { capabilityService } from "../src/modules/authorization/capability.service.js";
import { DEMO_ACCOUNTS, demoId, runLecturerWorkspaceSeed } from "./seed-lecturer-workspace.js";
import { runMentorWorkQueueSeed } from "./seed-mentor-work-queue-demo.js";
import { runMentorshipHistorySeed } from "./seed-mentorship-history-demo.js";

// Additive fixtures only. Never reset existing passwords, decisions or user edits.
const directory = new URL("../.cache/local-qa/", import.meta.url);
const fixtureId = (namespace: string, key: string) => {
  const h = createHash("sha256").update(`${namespace}:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const id = (key: string) => fixtureId("lumigap-local-qa-v1", key);
const queueId = (key: string) => fixtureId("lumigap-workqueue-demo-v1", key);
const historyId = (key: string) => fixtureId("lumigap-mentorship-history-qa-v1", key);
const extraAccounts = [
  { key: "admin", name: "Quản trị kiểm thử (Demo)", verified: true, onboarded: true },
  { key: "unverified", name: "Tài khoản chưa xác thực email (Demo)", verified: false, onboarded: false },
  { key: "onboarding", name: "Tài khoản chưa hoàn tất hồ sơ (Demo)", verified: true, onboarded: false },
];
const accounts = [
  ...DEMO_ACCOUNTS.map(a => ({ id: demoId(`user:${a.key}`), email: `${a.key}@lumigap.test` })),
  ...[["lecturer", "lecturer.queue"], ["owner-a", "thanh.queue"], ["owner-b", "vy.queue"], ["member-a", "quan.queue"]]
    .map(([key, email]) => ({ id: queueId(`user:${key}`), email: `${email}@lumigap-workqueue.test` })),
  ...[["lecturer.history.qa", "history.mentor"], ["owner.history.qa", "history.owner"], ["member.history.qa", "history.member"]]
    .map(([key, email]) => ({ id: historyId(key!), email: `${email}@lumigap-history.test` })),
  ...extraAccounts.map(a => ({ id: id(`user:${a.key}`), email: `qa.${a.key}@lumigap.test` })),
];

async function privateJson(name: string, value: unknown) {
  await writeFile(new URL(name, directory), `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

async function main() {
  const url = new URL(env.DATABASE_URL ?? "");
  if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Local QA seed requires a non-production loopback PostgreSQL database.");
  }
  await mkdir(directory, { recursive: true });
  // Save before database writes so an interrupted seed never loses new credentials.
  let password: string;
  try {
    password = JSON.parse(await readFile(new URL("credentials.json", directory), "utf8")).password;
    if (typeof password !== "string" || password.length < 16) throw new Error("Invalid local credential file");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    password = `${randomBytes(18).toString("base64url")}aA1!`;
    await writeFile(new URL("credentials.json", directory), JSON.stringify({ password }, null, 2), { flag: "wx", mode: 0o600 });
  }

  const prisma = getPrisma();
  // Check the full allowlist before any seed is allowed to reuse deterministic IDs.
  const existing = await prisma.user.findMany({ where: { OR: [
    { id: { in: accounts.map(a => a.id) } }, { email: { in: accounts.map(a => a.email) } },
  ] }, select: { id: true, email: true } });
  for (const user of existing) {
    if (!accounts.some(a => a.id === user.id && a.email === user.email)) throw new Error("QA account namespace collision; no account changed.");
  }
  await runLecturerWorkspaceSeed(password);
  await runMentorWorkQueueSeed(password);
  await runMentorshipHistorySeed(password);

  const passwordHash = await passwordService.hash(password);
  await prisma.$transaction(async tx => {
    for (const a of extraAccounts) {
      const userId = id(`user:${a.key}`);
      if (await tx.user.findUnique({ where: { id: userId } })) continue;
      const now = new Date();
      await tx.user.create({ data: {
        id: userId, email: `qa.${a.key}@lumigap.test`, fullName: a.name, passwordHash,
        role: a.key === "admin" ? "admin" : "user", systemRole: a.key === "admin" ? "ADMIN" : "USER",
        academicProfileType: "student", emailVerifiedAt: a.verified ? now : null,
        onboardingCompletedAt: a.onboarded ? now : null,
      } });
      await tx.userEmail.create({ data: {
        userId, normalizedEmail: `qa.${a.key}@lumigap.test`, purpose: "ACCOUNT", isPrimary: true, verifiedAt: a.verified ? now : null,
      } });
      await tx.academicProfile.create({ data: {
        userId, publicHandle: `demo.qa.${a.key}`, academicRole: "STUDENT", primaryPosition: "STUDENT",
        positionCategory: "STUDENT", emailStatus: a.verified ? "VERIFIED" : "NOT_SUBMITTED",
        profileVisibility: "PRIVATE", showInResearcherSearch: false, mentorshipEmailEnabled: false,
        onboardingCompletedAt: a.onboarded ? now : null,
      } });
    }
  });

  const users = await prisma.user.findMany({ where: { id: { in: accounts.map(a => a.id) } }, orderBy: { email: "asc" } });
  const profiles = await prisma.academicProfile.findMany({ where: { userId: { in: users.map(u => u.id) } } });
  const projects = await prisma.project.findMany({ where: { ownerId: { in: users.map(u => u.id) } }, orderBy: { title: "asc" }, select: { id: true, title: true, status: true, ownerId: true } });
  const catalogue = [];
  for (const user of users) {
    await capabilityService.evaluate(user.id);
    const profile = profiles.find(p => p.userId === user.id)!;
    const knownPassword = Boolean(user.passwordHash && (await passwordService.verify(user.passwordHash, password)).valid);
    catalogue.push({ id: user.id, email: user.email, name: user.fullName, role: user.systemRole === "ADMIN" ? "ADMIN" : profile.academicRole,
      verification: profile.roleVerificationStatus, emailVerified: Boolean(user.emailVerifiedAt), onboarded: Boolean(user.onboardingCompletedAt), knownPassword });
  }
  if (users.length !== accounts.length || profiles.length !== accounts.length) throw new Error("Incomplete QA account/profile fixtures");
  const projectIds = projects.map(p => p.id);
  const counts = {
    accounts: users.length, mentorProfiles: profiles.filter(p => p.academicRole === "LECTURER").length, projects: projects.length,
    mentorships: await prisma.mentorRelationship.count({ where: { projectId: { in: projectIds } } }),
    invitations: await prisma.mentorshipRequest.count({ where: { projectId: { in: projectIds } } }),
    tasks: await prisma.projectTask.count({ where: { projectId: { in: projectIds } } }),
    submissions: await prisma.submission.count({ where: { projectId: { in: projectIds } } }),
    reviewRounds: await prisma.humanReview.count({ where: { reviewerId: { in: users.map(u => u.id) } } }),
  };
  await privateJson("catalogue.json", { generatedAt: new Date().toISOString(), database: { host: url.hostname, port: url.port, database: url.pathname.slice(1) }, counts, accounts: catalogue, projects });
  const lines = [
    "# LumiGap — tài khoản kiểm thử LOCAL", "", "Mở http://localhost:8080. Dữ liệu giả lập, không phải hồ sơ thực.", "",
    `Mật khẩu dùng cho tài khoản có cột Đăng nhập = OK: \`${password}\``, "",
    "Tài khoản đã đổi mật khẩu từ trước được giữ nguyên; không tự đặt lại.", "",
    "| Email | Tên | Vai trò | Xác minh vai trò | Đăng nhập |", "|---|---|---|---|---|",
    ...catalogue.map(a => `| ${a.email} | ${a.name} | ${a.role} | ${a.verification} | ${a.knownPassword ? "OK" : "Giữ mật khẩu hiện tại"} |`),
    "", "## Tình huống nên thử", "",
    "- lw.student.ai@lumigap.test: chủ dự án AI, thành viên, mời cố vấn, đóng góp và phản biện.",
    "- lw.mentor.lead@lumigap.test: mentor đã xác minh; dự án, lời mời, phản biện và ghi nhận đóng góp.",
    "- lecturer.queue@lumigap-workqueue.test: nhiều nhiệm vụ, phân trang, quá hạn, bị chặn, đã hoàn tất; phản biện vòng 1/vòng 2.",
    "- history.mentor@lumigap-history.test: lịch sử chấp nhận/từ chối/hết hạn, nhiều đợt hướng dẫn và quyền truy cập đã thu hồi.",
    "- lw.mentor.fresh / lw.mentor.unavailable / lw.lecturer.pending / lw.lecturer.unverified @lumigap.test: mentor mới, tạm ngưng nhận, chờ xác minh, chưa xác minh.",
    "- lw.student.private@lumigap.test: hồ sơ riêng tư. lw.mentor.outsider@lumigap.test: kiểm tra quyền ngoài dự án.",
    "- qa.admin@lumigap.test: quản trị. qa.unverified@lumigap.test: bị chặn xác thực email. qa.onboarding@lumigap.test: chưa hoàn tất hồ sơ.",
    "", "## Dự án", "",
    ...projects.map(p => `- [${p.title}](http://localhost:8080/projects/${p.id}) — ${p.status}; chủ: ${users.find(u => u.id === p.ownerId)?.email}`),
    "", "## Chạy lại", "", "`pnpm --filter backend db:seed:local-qa`", "",
    "Chạy lại bổ sung phần thiếu, giữ mật khẩu và các quyết định hiện có. Không reset database. Không tạo token OAuth, gửi email hoặc gọi AI.", "",
  ];
  await writeFile(new URL("accounts.md", directory), lines.join("\n"), { mode: 0o600 });
  console.log("Local QA fixtures ready:", counts);
  console.log("Account catalogue (contains local passwords, do not commit):", fileURLToPath(new URL("accounts.md", directory)));
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("seed-local-qa.ts")) {
  main().catch(async error => {
    await privateJson("last-error.json", { message: error instanceof Error ? error.message : "Unknown failure" }).catch(() => undefined);
    // Prisma errors can echo passwords/hashes in query arguments. Keep CLI output safe.
    console.error("Local QA seed failed. Existing data was preserved; check schema compatibility and local credential files.");
    process.exitCode = 1;
  }).finally(disconnectPostgres);
}
