import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { redis } from "../../infrastructure/redis.js";

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

export interface EmailResendRateLimitStatus {
  allowed: boolean;
  reason?: "COOLDOWN" | "HOURLY_LIMIT" | "DAILY_LIMIT";
  retryAfterSeconds: number;
  remainingHourly: number;
  remainingDaily: number;
  nextAllowedAt?: string;
}

interface MemoryBucket {
  lastAcceptedAt?: number;
  attempts: number[];
}

const memoryBuckets = new Map<string, MemoryBucket>();

function targetHash(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase(), "utf8").digest("hex").slice(0, 32);
}

function pruneAttempts(attempts: number[], now: number): number[] {
  return attempts.filter((ts) => now - ts < DAY_MS);
}

function computeStatusFromWindow(
  attempts: number[],
  lastAcceptedAt: number | undefined,
  now: number,
): EmailResendRateLimitStatus {
  const cooldownMs = env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS * 1_000;
  const maxHour = env.EMAIL_VERIFICATION_RESEND_MAX_PER_HOUR;
  const maxDay = env.EMAIL_VERIFICATION_RESEND_MAX_PER_DAY;

  const recentDay = pruneAttempts(attempts, now);
  const recentHour = recentDay.filter((ts) => now - ts < HOUR_MS);
  const remainingHourly = Math.max(0, maxHour - recentHour.length);
  const remainingDaily = Math.max(0, maxDay - recentDay.length);

  if (recentDay.length >= maxDay) {
    const oldest = Math.min(...recentDay);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + DAY_MS - now) / 1_000));
    return {
      allowed: false,
      reason: "DAILY_LIMIT",
      retryAfterSeconds,
      remainingHourly,
      remainingDaily: 0,
      nextAllowedAt: new Date(now + retryAfterSeconds * 1_000).toISOString(),
    };
  }

  if (recentHour.length >= maxHour) {
    const oldest = Math.min(...recentHour);
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + HOUR_MS - now) / 1_000));
    return {
      allowed: false,
      reason: "HOURLY_LIMIT",
      retryAfterSeconds,
      remainingHourly: 0,
      remainingDaily,
      nextAllowedAt: new Date(now + retryAfterSeconds * 1_000).toISOString(),
    };
  }

  if (lastAcceptedAt !== undefined && now - lastAcceptedAt < cooldownMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((lastAcceptedAt + cooldownMs - now) / 1_000));
    return {
      allowed: false,
      reason: "COOLDOWN",
      retryAfterSeconds,
      remainingHourly,
      remainingDaily,
      nextAllowedAt: new Date(now + retryAfterSeconds * 1_000).toISOString(),
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remainingHourly,
    remainingDaily,
  };
}

function mergeStatuses(a: EmailResendRateLimitStatus, b: EmailResendRateLimitStatus): EmailResendRateLimitStatus {
  const remainingHourly = Math.min(a.remainingHourly, b.remainingHourly);
  const remainingDaily = Math.min(a.remainingDaily, b.remainingDaily);
  if (a.allowed && b.allowed) {
    return { allowed: true, retryAfterSeconds: 0, remainingHourly, remainingDaily };
  }
  const blocking = a.retryAfterSeconds >= b.retryAfterSeconds ? a : b;
  return {
    allowed: false,
    reason: blocking.reason,
    retryAfterSeconds: Math.max(a.retryAfterSeconds, b.retryAfterSeconds),
    remainingHourly,
    remainingDaily,
    nextAllowedAt: blocking.nextAllowedAt,
  };
}

async function readBucket(key: string, now: number): Promise<MemoryBucket> {
  if (env.RATE_LIMIT_STORE === "redis") {
    try {
      const [cooldownRaw, attemptsRaw] = await Promise.all([
        redis.get(`evrl:cd:${key}`),
        redis.zrangebyscore(`evrl:att:${key}`, now - DAY_MS, "+inf"),
      ]);
      const lastAcceptedAt = cooldownRaw ? Number(cooldownRaw) : undefined;
      const attempts = attemptsRaw
        .map((item) => Number(item.split(":")[0]))
        .filter((n) => Number.isFinite(n));
      return { lastAcceptedAt: Number.isFinite(lastAcceptedAt) ? lastAcceptedAt : undefined, attempts };
    } catch {
      // Fail open to memory fallback if Redis is temporarily unavailable.
    }
  }
  const existing = memoryBuckets.get(key);
  if (!existing) return { attempts: [] };
  existing.attempts = pruneAttempts(existing.attempts, now);
  return existing;
}

async function writeBucket(
  key: string,
  now: number,
  setCooldown: boolean,
): Promise<void> {
  const cooldownSeconds = env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS;
  if (env.RATE_LIMIT_STORE === "redis") {
    try {
      const member = `${now}:${crypto.randomBytes(6).toString("hex")}`;
      const pipe = redis.pipeline();
      pipe.zremrangebyscore(`evrl:att:${key}`, "-inf", now - DAY_MS);
      pipe.zadd(`evrl:att:${key}`, now, member);
      pipe.expire(`evrl:att:${key}`, Math.ceil(DAY_MS / 1_000));
      if (setCooldown) {
        pipe.set(`evrl:cd:${key}`, String(now), "EX", cooldownSeconds);
      }
      await pipe.exec();
      return;
    } catch {
      // Fall through to memory bucket.
    }
  }
  const bucket = memoryBuckets.get(key) ?? { attempts: [] };
  bucket.attempts = pruneAttempts(bucket.attempts, now);
  bucket.attempts.push(now);
  if (setCooldown) bucket.lastAcceptedAt = now;
  memoryBuckets.set(key, bucket);
}

export const emailVerificationRateLimitService = {
  async inspect(normalizedEmail: string, userId?: string, now = Date.now()): Promise<EmailResendRateLimitStatus> {
    const emailKey = `email:${targetHash(normalizedEmail)}`;
    const emailBucket = await readBucket(emailKey, now);
    const emailStatus = computeStatusFromWindow(emailBucket.attempts, emailBucket.lastAcceptedAt, now);
    if (!userId) return emailStatus;
    const userKey = `user:${targetHash(userId)}`;
    const userBucket = await readBucket(userKey, now);
    const userStatus = computeStatusFromWindow(userBucket.attempts, userBucket.lastAcceptedAt, now);
    return mergeStatuses(emailStatus, userStatus);
  },

  async record(
    normalizedEmail: string,
    userId: string | undefined,
    outcome: "SENT" | "DISABLED" | "FAILED",
    now = Date.now(),
  ): Promise<EmailResendRateLimitStatus> {
    // Do not burn the 60-second cooldown when SMTP definitively failed so the user can retry
    // after recovery, while still counting every attempt toward hourly and daily abuse caps.
    const setCooldown = outcome !== "FAILED";
    const emailKey = `email:${targetHash(normalizedEmail)}`;
    await writeBucket(emailKey, now, setCooldown);
    if (userId) {
      const userKey = `user:${targetHash(userId)}`;
      await writeBucket(userKey, now, setCooldown);
    }
    return this.inspect(normalizedEmail, userId, now);
  },

  resetForTests(): void {
    memoryBuckets.clear();
  },
};
