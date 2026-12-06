import { describe, expect, it } from "vitest";
import {
  deriveUserActivationState,
  effectiveInvitationStatus,
  groupRefreshTokensIntoLogicalSessions,
  maskIpAddress,
  parseUserAgentSummary,
  type RawRefreshTokenRow,
} from "../admin-session.utils.js";

describe("admin session utilities", () => {
  it("masks IPv4 and IPv6 addresses while keeping local markers safe", () => {
    expect(maskIpAddress("203.0.113.42")).toBe("203.0.x.x");
    expect(maskIpAddress("::ffff:198.51.100.77")).toBe("198.51.x.x");
    expect(maskIpAddress("2001:db8:85a3:0:0:8a2e:370:7334")).toBe("2001:db8:85a3:…");
    expect(maskIpAddress("::1")).toBe("127.0.x.x");
    expect(maskIpAddress("127.0.0.1")).toBe("127.0.x.x");
    expect(maskIpAddress(null)).toBeUndefined();
  });

  it("parses browser, OS, and device type from User-Agent strings", () => {
    expect(
      parseUserAgentSummary(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      ),
    ).toEqual({ device: "Desktop", browser: "Chrome", os: "Windows" });

    expect(
      parseUserAgentSummary(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      ),
    ).toEqual({ device: "Mobile", browser: "Safari", os: "iOS" });

    expect(parseUserAgentSummary("Dart/3.4 (dart:io)")).toEqual({
      device: "Mobile",
      browser: "LumiGap Mobile",
      os: "Unknown OS",
    });
  });

  it("groups rotated refresh tokens into one logical session and counts accurately past 10 sessions", () => {
    const now = new Date("2026-12-04T12:00:00.000Z");
    const future = new Date("2026-12-18T12:00:00.000Z");
    const past = new Date("2026-12-01T12:00:00.000Z");

    const rows: RawRefreshTokenRow[] = [
      // Family 1 rotated twice -> still 1 active logical session with rotationCount=2
      {
        id: "t1",
        familyId: "fam-1",
        createdAt: new Date("2026-12-04T09:00:00.000Z"),
        lastUsedAt: new Date("2026-12-04T10:00:00.000Z"),
        expiresAt: future,
        revokedAt: new Date("2026-12-04T10:00:00.000Z"),
        revocationReason: "ROTATED",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0",
        ipAddress: "203.0.113.10",
      },
      {
        id: "t2",
        familyId: "fam-1",
        createdAt: new Date("2026-12-04T10:00:00.000Z"),
        lastUsedAt: new Date("2026-12-04T11:00:00.000Z"),
        expiresAt: future,
        revokedAt: new Date("2026-12-04T11:00:00.000Z"),
        revocationReason: "ROTATED",
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0",
        ipAddress: "203.0.113.10",
      },
      {
        id: "t3",
        familyId: "fam-1",
        createdAt: new Date("2026-12-04T11:00:00.000Z"),
        lastUsedAt: new Date("2026-12-04T11:30:00.000Z"),
        expiresAt: future,
        revokedAt: null,
        revocationReason: null,
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0",
        ipAddress: "203.0.113.10",
      },
      // Family 2 logged out
      {
        id: "t4",
        familyId: "fam-2",
        createdAt: new Date("2026-12-03T09:00:00.000Z"),
        lastUsedAt: new Date("2026-12-03T11:00:00.000Z"),
        expiresAt: future,
        revokedAt: new Date("2026-12-03T11:00:00.000Z"),
        revocationReason: "LOGOUT",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/605.1",
        ipAddress: "198.51.100.22",
      },
      // Family 3 revoked by admin
      {
        id: "t5",
        familyId: "fam-3",
        createdAt: new Date("2026-12-02T09:00:00.000Z"),
        lastUsedAt: null,
        expiresAt: future,
        revokedAt: new Date("2026-12-02T10:00:00.000Z"),
        revocationReason: "ADMIN_SESSION_REVOKED",
        userAgent: null,
        ipAddress: null,
      },
      // Family 4 terminated due to reuse detection
      {
        id: "t6",
        familyId: "fam-4",
        createdAt: new Date("2026-12-02T08:00:00.000Z"),
        lastUsedAt: null,
        expiresAt: future,
        revokedAt: new Date("2026-12-02T08:30:00.000Z"),
        revocationReason: "REUSE_DETECTED",
        userAgent: null,
        ipAddress: null,
      },
      // Family 5 expired naturally
      {
        id: "t7",
        familyId: "fam-5",
        createdAt: new Date("2026-11-15T08:00:00.000Z"),
        lastUsedAt: null,
        expiresAt: past,
        revokedAt: null,
        revocationReason: null,
        userAgent: null,
        ipAddress: null,
      },
    ];

    // Add 11 more active sessions (total 12 active) to verify no 10-item cap
    for (let i = 0; i < 11; i++) {
      rows.push({
        id: `extra-${i}`,
        familyId: `fam-extra-${i}`,
        createdAt: new Date(`2026-12-04T08:${String(i).padStart(2, "0")}:00.000Z`),
        lastUsedAt: null,
        expiresAt: future,
        revokedAt: null,
        revocationReason: null,
        userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile",
        ipAddress: `203.0.113.${50 + i}`,
      });
    }

    const { all, active, history, summary } = groupRefreshTokensIntoLogicalSessions(rows, now, now);

    expect(summary.activeSessionCount).toBe(12);
    expect(summary.totalSessionCount).toBe(16);
    expect(active).toHaveLength(12);
    expect(history).toHaveLength(4);
    expect(summary.lastLoginAt).toBe(now.toISOString());

    const fam1 = all.find((s) => s.id === "fam-1")!;
    expect(fam1.status).toBe("ACTIVE");
    expect(fam1.rotationCount).toBe(2);
    expect(fam1.ipAddress).toBe("203.0.x.x");

    expect(all.find((s) => s.id === "fam-2")?.status).toBe("LOGGED_OUT");
    expect(all.find((s) => s.id === "fam-3")?.status).toBe("REVOKED_BY_ADMIN");
    expect(all.find((s) => s.id === "fam-4")?.status).toBe("TERMINATED_SECURITY");
    expect(all.find((s) => s.id === "fam-5")?.status).toBe("EXPIRED");
  });

  it("derives effective invitation and activation states deterministically", () => {
    const now = new Date("2026-12-04T12:00:00.000Z");
    expect(
      effectiveInvitationStatus(
        { status: "PENDING", expiresAt: new Date("2026-12-03T12:00:00.000Z"), consumedAt: null, revokedAt: null },
        now,
      ),
    ).toBe("EXPIRED");
    expect(
      effectiveInvitationStatus(
        { status: "AWAITING_ADMIN_CONFIRMATION", expiresAt: new Date("2026-12-03T12:00:00.000Z"), consumedAt: now, revokedAt: null },
        now,
      ),
    ).toBe("AWAITING_ADMIN_CONFIRMATION");

    expect(
      deriveUserActivationState(
        { passwordHash: null, googleId: null },
        { status: "PENDING", expiresAt: new Date("2026-12-06T12:00:00.000Z"), consumedAt: null, revokedAt: null },
        now,
      ),
    ).toBe("INVITED_PENDING");

    expect(
      deriveUserActivationState(
        { passwordHash: "hash", googleId: null },
        { status: "AWAITING_ADMIN_CONFIRMATION", expiresAt: now, consumedAt: now, revokedAt: null },
        now,
      ),
    ).toBe("AWAITING_ADMIN_CONFIRMATION");

    expect(
      deriveUserActivationState(
        { passwordHash: "hash", googleId: null },
        null,
        now,
      ),
    ).toBe("ACTIVATED");
  });
});
