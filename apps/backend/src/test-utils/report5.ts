/**
 * Shared helpers for the Report 5 committed test cases (TC-Fxx, TC-STxx, TC-Nx).
 *
 * The suites talk to a real PostgreSQL and Redis through the real Express app and
 * services. They only run with REPORT5_INTEGRATION=1 against an isolated database
 * whose name ends in "_test", because they create users, credits and orders.
 */
import type { Server } from "node:http";
import { Queue } from "bullmq";
import { createApp } from "../app.js";
import { getPrisma, disconnectPostgres } from "../infrastructure/database/prisma.js";
import { disconnectRedis } from "../infrastructure/redis.js";
import * as queues from "../infrastructure/queue.js";
import { tokenService, hashOpaqueToken } from "../modules/auth/token.service.js";

export const report5Enabled = process.env.REPORT5_INTEGRATION === "1";
if (report5Enabled && !new URL(process.env.DATABASE_URL ?? "postgresql://x/x").pathname.endsWith("_test")) {
  throw new Error("Report 5 integration suites need an isolated database whose name ends in _test");
}

export interface TestUser { id: string; token: string; email: string }

export interface ApiResult<T = any> { status: number; body: any; data: T; error?: { code?: string; message?: string } }

export class Report5Harness {
  readonly db = getPrisma();
  readonly marker = crypto.randomUUID().slice(0, 8);
  private server?: Server;
  origin = "";
  readonly userIds: string[] = [];

  async start() {
    this.server = createApp().listen(0, "127.0.0.1");
    await new Promise<void>(resolve => this.server!.once("listening", resolve));
    this.origin = `http://127.0.0.1:${(this.server.address() as { port: number }).port}`;
    return this;
  }

  async stop() {
    if (this.server) await new Promise<void>((resolve, reject) => this.server!.close(error => (error ? reject(error) : resolve())));
    await Promise.all(Object.values(queues).filter((q): q is Queue => q instanceof Queue).map(q => q.close().catch(() => undefined)));
    await disconnectRedis().catch(() => undefined);
    await disconnectPostgres().catch(() => undefined);
  }

  /** Creates an active, e-mail-verified, onboarded user with a live session and returns a signed access token. */
  /** Mailbox ownership proof that main 471cffb1 requires for the standard lecturer path: a consumed e-mail verification token for the account e-mail. */
  async proveMailbox(user: TestUser): Promise<void> {
    await this.db.emailVerificationToken.create({ data: { userId: user.id, email: user.email, purpose: "PRIMARY_EMAIL_VERIFICATION", tokenHash: `r5-${crypto.randomUUID()}`, expiresAt: new Date(Date.now() + 3_600_000), consumedAt: new Date() } });
  }

  async user(label: string, options: { credits?: number; systemRole?: "USER" | "ADMIN"; academicRole?: "STUDENT" | "RESEARCHER" | "LECTURER"; lecturerVerified?: boolean; emailDomain?: string } = {}): Promise<TestUser> {
    const email = `r5-${label}-${this.marker}-${crypto.randomUUID().slice(0, 6)}@${options.emailDomain ?? "report5.invalid"}`;
    const user = await this.db.user.create({
      data: {
        fullName: `R5 ${label}`,
        email,
        emailVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
        credits: options.credits ?? 1000,
        systemRole: options.systemRole ?? "USER",
      },
    });
    if (options.academicRole) {
      const verified = options.academicRole === "LECTURER" && options.lecturerVerified;
      await this.db.academicProfile.create({
        data: {
          userId: user.id,
          academicRole: options.academicRole,
          primaryPosition: options.academicRole === "LECTURER" ? "LECTURER" : "STUDENT",
          positionTitle: options.academicRole,
          positionStatus: verified ? "VERIFIED" : "NOT_SUBMITTED",
          roleVerificationStatus: verified ? "VERIFIED" : "SELF_DECLARED",
        },
      });
    }
    const familyId = crypto.randomUUID();
    await this.db.refreshToken.create({ data: { userId: user.id, familyId, tokenHash: hashOpaqueToken(crypto.randomUUID()), expiresAt: new Date(Date.now() + 3_600_000) } });
    const token = tokenService.signAccessToken({ sub: user.id, systemRole: options.systemRole ?? "USER", sessionId: familyId }).token;
    this.userIds.push(user.id);
    return { id: user.id, token, email };
  }

  async api<T = any>(who: TestUser | null, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<ApiResult<T>> {
    const response = await fetch(`${this.origin}/api/v1${path}`, {
      method,
      headers: { ...(who ? { Authorization: `Bearer ${who.token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed: any = undefined;
    try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = text; }
    return { status: response.status, body: parsed, data: parsed?.data, error: parsed?.error };
  }

  async balance(userId: string) {
    return (await this.db.user.findUniqueOrThrow({ where: { id: userId }, select: { credits: true } })).credits;
  }

  async ledger(userId: string) {
    return this.db.creditTransaction.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  }
}
