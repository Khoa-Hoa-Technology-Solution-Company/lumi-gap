import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Business rules of accounts that had no test (Report 3):
 * BR-60 only the roles USER and ADMIN exist in the access token,
 * BR-61 the last active administrator cannot be demoted or disabled,
 * BR-62 a new user receives INITIAL_USER_CREDITS (1000) credits.
 */
const prisma = vi.hoisted(() => {
  const client = {
    user: { findUnique: vi.fn(), count: vi.fn(), update: vi.fn(), create: vi.fn() },
    userEmail: { findUnique: vi.fn(), create: vi.fn() },
    accountInvitation: { findFirst: vi.fn() },
    emailVerificationToken: { findFirst: vi.fn() },
    refreshToken: { findFirst: vi.fn(), updateMany: vi.fn() },
    academicProfile: { findUnique: vi.fn(), create: vi.fn() },
    userCapability: { create: vi.fn() },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $transaction: vi.fn(),
  };
  client.$transaction.mockImplementation(async (work: (tx: typeof client) => Promise<unknown>) => work(client));
  return client;
});

vi.mock("../../../infrastructure/database/prisma.js", () => ({ getPrisma: () => prisma }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { log: vi.fn(), logRequired: vi.fn() } }));
vi.mock("../../authorization/capability.service.js", () => ({ capabilityService: { evaluate: vi.fn(async () => undefined) } }));
vi.mock("../../identity/admission-policy.service.js", () => ({
  admissionPolicyService: { evaluateRegistration: vi.fn(async () => ({ basis: "OPEN_ACCESS", sourceId: null })) },
}));
vi.mock("../../auth/password.service.js", () => ({ passwordService: { hash: vi.fn(async () => "hashed"), verify: vi.fn() } }));
vi.mock("../../user-ai/user-ai.runtime.js", () => ({ withUserAi: async (_id: string, work: () => unknown) => work() }));

const { env, EnvSchema } = await import("../../../config/env.js");
const { tokenService } = await import("../../auth/token.service.js");
const { requireAuth } = await import("../../../common/middleware/auth.js");
const { adminService } = await import("../admin.service.js");
const { authService } = await import("../../auth/auth.service.js");

const ADMIN_A = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const ADMIN_B = "7a2e3d4c-5b6f-4071-9b8c-0d1e2f3a4b5c";
const SESSION = "8b3f4e5d-6c70-4182-8c9d-1e2f3a4b5c6d";

function account(id: string, systemRole: string, accountStatus = "ACTIVE") {
  return { id, systemRole, accountStatus, isActive: accountStatus === "ACTIVE", email: `${id}@example.edu`, legacyMongoId: null };
}

function runRequireAuth(token: string): Promise<{ status?: number; user?: unknown }> {
  const req = { headers: { authorization: `Bearer ${token}` } } as Parameters<typeof requireAuth>[0];
  return new Promise((resolve) => {
    void requireAuth(req, {} as Parameters<typeof requireAuth>[1], (error?: unknown) => {
      resolve(error ? { status: (error as { statusCode?: number }).statusCode } : { user: req.user });
    });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  prisma.$transaction.mockImplementation(async (work: (tx: typeof prisma) => Promise<unknown>) => work(prisma));
});

describe("BR-60 roles in the access token", () => {
  it("accepts a token whose role USER or ADMIN matches the account", async () => {
    for (const role of ["USER", "ADMIN"] as const) {
      prisma.user.findUnique.mockResolvedValueOnce({ ...account(ADMIN_A, role), academicProfileType: null, emailVerifiedAt: new Date() });
      prisma.refreshToken.findFirst.mockResolvedValueOnce({ id: "session" });
      prisma.academicProfile.findUnique.mockResolvedValueOnce(null);
      const { token } = tokenService.signAccessToken({ sub: ADMIN_A, systemRole: role, sessionId: SESSION });
      const result = await runRequireAuth(token);
      expect(result.status).toBeUndefined();
      expect((result.user as { systemRole: string }).systemRole).toBe(role);
    }
  });

  it("refuses a token that carries a retired role such as SUPER_ADMIN", async () => {
    // The users table only allows USER and ADMIN, so the claim never matches the account.
    prisma.user.findUnique.mockResolvedValueOnce({ ...account(ADMIN_A, "ADMIN"), academicProfileType: null, emailVerifiedAt: new Date() });
    const { token } = tokenService.signAccessToken({ sub: ADMIN_A, systemRole: "SUPER_ADMIN" as "ADMIN", sessionId: SESSION });
    expect((await runRequireAuth(token)).status).toBe(401);
    expect(prisma.refreshToken.findFirst).not.toHaveBeenCalled();
  });

  it("refuses a token with an unknown role before reading the account", async () => {
    const { token } = tokenService.signAccessToken({ sub: ADMIN_A, systemRole: "MODERATOR" as "ADMIN", sessionId: SESSION });
    expect((await runRequireAuth(token)).status).toBe(401);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});

describe("BR-61 last active administrator", () => {
  const roleChange = (reason: string) => ({ reason, confirmEmail: `${ADMIN_A}@example.edu` });

  function accounts(actor: ReturnType<typeof account>, target: ReturnType<typeof account>) {
    prisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === actor.id ? actor : target));
  }

  it("refuses to demote the last active admin", async () => {
    accounts(account(ADMIN_A, "ADMIN"), account(ADMIN_B, "ADMIN"));
    prisma.user.count.mockResolvedValue(1);
    await expect(adminService.updateRole(ADMIN_A, ADMIN_B, "USER", roleChange("rotation"))).rejects.toMatchObject({ statusCode: 400, message: "Cannot demote the last active admin" });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("refuses to disable the last active admin", async () => {
    accounts(account(ADMIN_A, "ADMIN"), account(ADMIN_B, "ADMIN"));
    prisma.user.count.mockResolvedValue(1);
    await expect(adminService.updateStatus(ADMIN_A, ADMIN_B, "SUSPENDED", "leave")).rejects.toMatchObject({ statusCode: 400, message: "Cannot disable the last active admin" });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("counts only active admins and takes the user-management lock first", async () => {
    accounts(account(ADMIN_A, "ADMIN"), account(ADMIN_B, "ADMIN"));
    prisma.user.count.mockResolvedValue(1);
    await expect(adminService.updateRole(ADMIN_A, ADMIN_B, "USER", roleChange("rotation"))).rejects.toThrow();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.user.count).toHaveBeenCalledWith({ where: { systemRole: "ADMIN", accountStatus: "ACTIVE", isActive: true } });
    expect(prisma.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(prisma.user.count.mock.invocationCallOrder[0]!);
  });

  it("demotes an admin while another active admin remains", async () => {
    accounts(account(ADMIN_A, "ADMIN"), account(ADMIN_B, "ADMIN"));
    prisma.user.count.mockResolvedValue(2);
    prisma.user.update.mockResolvedValue({ ...account(ADMIN_B, "USER"), role: "user", fullName: "B", createdAt: new Date(), updatedAt: new Date() });
    await expect(adminService.updateRole(ADMIN_A, ADMIN_B, "USER", roleChange("rotation"))).resolves.toMatchObject({ role: "USER" });
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ADMIN_B }, data: { systemRole: "USER", role: "user" } }));
  });

  it("does not let an admin demote themselves", async () => {
    accounts(account(ADMIN_A, "ADMIN"), account(ADMIN_A, "ADMIN"));
    prisma.user.count.mockResolvedValue(5);
    await expect(adminService.updateRole(ADMIN_A, ADMIN_A, "USER", roleChange("self"))).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe("BR-62 initial credits", () => {
  it("defaults INITIAL_USER_CREDITS to 1000", () => {
    // EnvSchema is z.object(...).transform(...).superRefine(...): unwrap to the object schema.
    let schema = EnvSchema as unknown as { _def: { schema?: unknown }; shape?: Record<string, { parse: (value: unknown) => unknown }> };
    while (!schema.shape && schema._def.schema) schema = schema._def.schema as typeof schema;
    expect(schema.shape!.INITIAL_USER_CREDITS!.parse(undefined)).toBe(1000);
  });

  it("creates a registered account with INITIAL_USER_CREDITS credits", async () => {
    const stop = new Error("stop after the account row");
    prisma.userEmail.findUnique.mockResolvedValue(null);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockRejectedValueOnce(stop);
    await expect(authService.register({ email: "new.student@example.edu", password: "Str0ng!Passw0rd", fullName: "New Student" } as Parameters<typeof authService.register>[0])).rejects.toBe(stop);
    const data = prisma.user.create.mock.calls[0]![0].data as { credits: number; systemRole: string };
    expect(data.credits).toBe(env.INITIAL_USER_CREDITS);
    expect(data.systemRole).toBe("USER");
  });
});
