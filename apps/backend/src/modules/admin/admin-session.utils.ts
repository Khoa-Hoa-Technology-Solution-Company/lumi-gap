import type {
  AccountInvitationStatus,
  AdminLogicalSessionStatus,
  AdminUserActivationState,
  AdminUserSession,
  AdminUserSessionSummary,
} from "@trend/shared-types";

export interface RawRefreshTokenRow {
  id: string;
  familyId: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastUsedAt: Date | null;
  expiresAt: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
  createdAt: Date;
}

export interface ParsedUserAgent {
  device: string;
  browser: string;
  os: string;
}

const SECURITY_TERMINATION_REASONS = new Set([
  "SYSTEM_ROLE_CHANGED",
  "EMAIL_CHANGED_BY_ADMIN",
  "PASSWORD_RESET",
  "PASSWORD_CHANGED",
  "REUSE_DETECTED",
  "SUSPENDED",
  "DISABLED",
  "UNTRUSTED_PRE_VERIFICATION_REVOKED",
  "ACCOUNT_ACTIVATED",
]);

export function maskIpAddress(ip?: string | null): string | undefined {
  if (!ip) return undefined;
  const trimmed = ip.trim();
  if (!trimmed) return undefined;
  if (trimmed === "::1" || trimmed === "127.0.0.1" || trimmed === "::ffff:127.0.0.1") {
    return "127.0.x.x";
  }
  const normalized = trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
  if (normalized.includes(":")) {
    return `${normalized.split(":").slice(0, 3).join(":")}:…`;
  }
  const parts = normalized.split(".");
  return parts.length === 4 ? `${parts[0]}.${parts[1]}.x.x` : undefined;
}

export function parseUserAgentSummary(userAgent?: string | null): ParsedUserAgent {
  const ua = (userAgent ?? "").trim();
  if (!ua) {
    return { device: "Unknown device", browser: "Unknown client", os: "Unknown OS" };
  }

  let os = "Unknown OS";
  if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Unknown client";
  if (/Dart\/|Flutter/i.test(ua)) browser = "LumiGap Mobile";
  else if (/Edg\//i.test(ua)) browser = "Microsoft Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";
  else if (/curl\/|PostmanRuntime|node|undici/i.test(ua)) browser = "API Client";

  let device = "Desktop";
  if (/iPad|Tablet/i.test(ua)) device = "Tablet";
  else if (/Mobile|iPhone|Android|Dart\/|Flutter/i.test(ua)) device = "Mobile";
  else if (browser === "API Client") device = "Automated / CLI";

  return { device, browser, os };
}

function resolveLogicalSessionStatus(
  tokens: RawRefreshTokenRow[],
  now: Date,
): { status: AdminLogicalSessionStatus; endedAt?: Date; revocationReason?: string } {
  const activeToken = tokens.find((t) => !t.revokedAt && t.expiresAt > now);
  if (activeToken) {
    return { status: "ACTIVE" };
  }

  // Prefer the terminal (non-ROTATED) token to determine why the family ended.
  const sortedDesc = [...tokens].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const terminal = sortedDesc.find((t) => t.revocationReason !== "ROTATED") ?? sortedDesc[0]!;

  if (!terminal.revokedAt && terminal.expiresAt <= now) {
    return { status: "EXPIRED", endedAt: terminal.expiresAt };
  }

  const reason = terminal.revocationReason ?? undefined;
  const endedAt = terminal.revokedAt ?? terminal.expiresAt;

  if (reason === "LOGOUT") {
    return { status: "LOGGED_OUT", endedAt, revocationReason: reason };
  }
  if (reason === "ADMIN_REVOKED" || reason === "ADMIN_SESSION_REVOKED") {
    return { status: "REVOKED_BY_ADMIN", endedAt, revocationReason: reason };
  }
  if (reason && SECURITY_TERMINATION_REASONS.has(reason)) {
    return { status: "TERMINATED_SECURITY", endedAt, revocationReason: reason };
  }
  if (terminal.expiresAt <= now) {
    return { status: "EXPIRED", endedAt: terminal.expiresAt, revocationReason: reason };
  }
  return { status: "TERMINATED_SECURITY", endedAt, revocationReason: reason };
}

export function groupRefreshTokensIntoLogicalSessions(
  tokens: RawRefreshTokenRow[],
  lastLoginAt: Date | null | undefined,
  now = new Date(),
): {
  summary: AdminUserSessionSummary;
  active: AdminUserSession[];
  history: AdminUserSession[];
  all: AdminUserSession[];
} {
  const byFamily = new Map<string, RawRefreshTokenRow[]>();
  for (const token of tokens) {
    const bucket = byFamily.get(token.familyId);
    if (bucket) bucket.push(token);
    else byFamily.set(token.familyId, [token]);
  }

  const sessions: AdminUserSession[] = [];
  for (const [familyId, familyTokens] of byFamily.entries()) {
    familyTokens.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const oldest = familyTokens[0]!;
    const latest = familyTokens[familyTokens.length - 1]!;
    const activeToken = [...familyTokens].reverse().find((t) => !t.revokedAt && t.expiresAt > now);
    const representative = activeToken ?? latest;
    const { status, endedAt, revocationReason } = resolveLogicalSessionStatus(familyTokens, now);
    const parsedUa = parseUserAgentSummary(representative.userAgent ?? oldest.userAgent);
    const lastUsed = representative.lastUsedAt ?? latest.lastUsedAt ?? latest.createdAt;

    sessions.push({
      id: familyId,
      status,
      device: parsedUa.device,
      browser: parsedUa.browser,
      os: parsedUa.os,
      userAgent: (representative.userAgent ?? oldest.userAgent) ?? undefined,
      ipAddress: maskIpAddress(representative.ipAddress ?? oldest.ipAddress),
      startedAt: oldest.createdAt.toISOString(),
      lastUsedAt: lastUsed.toISOString(),
      expiresAt: representative.expiresAt.toISOString(),
      endedAt: endedAt?.toISOString(),
      revocationReason,
      rotationCount: Math.max(0, familyTokens.length - 1),
      createdAt: oldest.createdAt.toISOString(),
    });
  }

  // Sort active sessions first (by most recent refresh/start), then historical sessions by most recent activity.
  sessions.sort((a, b) => {
    if (a.status === "ACTIVE" && b.status !== "ACTIVE") return -1;
    if (a.status !== "ACTIVE" && b.status === "ACTIVE") return 1;
    const aTime = new Date(a.lastUsedAt ?? a.startedAt).getTime();
    const bTime = new Date(b.lastUsedAt ?? b.startedAt).getTime();
    return bTime - aTime;
  });

  const active = sessions.filter((s) => s.status === "ACTIVE");
  const history = sessions.filter((s) => s.status !== "ACTIVE");
  const latestByStart = [...sessions].sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  )[0];

  return {
    summary: {
      activeSessionCount: active.length,
      totalSessionCount: sessions.length,
      lastLoginAt: lastLoginAt?.toISOString(),
      latestSessionStartedAt: latestByStart?.startedAt,
      latestSessionDevice: latestByStart
        ? [latestByStart.browser, latestByStart.os].filter(Boolean).join(" · ")
        : undefined,
    },
    active,
    history,
    all: sessions,
  };
}

export function effectiveInvitationStatus(
  invitation: {
    status: string;
    expiresAt: Date | null;
    consumedAt: Date | null;
    revokedAt: Date | null;
  },
  now = new Date(),
): AccountInvitationStatus {
  if (invitation.status === "REVOKED" || invitation.revokedAt) return "REVOKED";
  if (invitation.status === "COMPLETED") return "COMPLETED";
  if (invitation.status === "AWAITING_ADMIN_CONFIRMATION") return "AWAITING_ADMIN_CONFIRMATION";
  if (invitation.consumedAt) return "COMPLETED";
  if (invitation.expiresAt && invitation.expiresAt <= now) return "EXPIRED";
  return "PENDING";
}

export function deriveUserActivationState(
  user: { passwordHash: string | null; googleId: string | null },
  latestInvitation: {
    status: string;
    expiresAt: Date | null;
    consumedAt: Date | null;
    revokedAt: Date | null;
  } | null | undefined,
  now = new Date(),
): AdminUserActivationState {
  const hasCredentials = Boolean(user.passwordHash || user.googleId);
  const invStatus = latestInvitation ? effectiveInvitationStatus(latestInvitation, now) : undefined;
  if (invStatus === "AWAITING_ADMIN_CONFIRMATION") return "AWAITING_ADMIN_CONFIRMATION";
  if (hasCredentials) return "ACTIVATED";
  if (!invStatus) return "NOT_INVITED";
  if (invStatus === "PENDING") return "INVITED_PENDING";
  if (invStatus === "EXPIRED") return "INVITATION_EXPIRED";
  if (invStatus === "REVOKED") return "INVITATION_REVOKED";
  return "NOT_INVITED";
}
