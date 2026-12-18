import { env } from "../../config/env.js";

const LOCAL_LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export interface OriginValidationOptions {
  /** Reject paths other than "/" (e.g. "/home"), query strings, and hashes. */
  strictOriginOnly?: boolean;
}

/**
 * Validates a configured public web origin used in outbound transactional emails.
 * - Requires HTTPS outside explicit local development/test loopback hosts.
 * - Rejects embedded credentials and (when strict) non-root paths like /home.
 */
export function validatePublicWebOrigin(
  configuredOrigin: string,
  nodeEnv: string,
  options: OriginValidationOptions = {},
): string {
  const trimmed = configuredOrigin.trim();
  if (!trimmed) {
    throw new Error("PUBLIC_WEB_ORIGIN must not be empty");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("PUBLIC_WEB_ORIGIN must be a valid URL");
  }

  if (parsed.username || parsed.password) {
    throw new Error("PUBLIC_WEB_ORIGIN must not contain credentials");
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = LOCAL_LOOPBACK_HOSTS.has(hostname);
  const isLocalHttp = nodeEnv !== "production" && parsed.protocol === "http:" && isLoopback;

  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw new Error("PUBLIC_WEB_ORIGIN must use HTTPS outside local development");
  }

  if (nodeEnv === "production" && isLoopback) {
    throw new Error("PUBLIC_WEB_ORIGIN must not use localhost in production");
  }

  if (options.strictOriginOnly) {
    if ((parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      throw new Error("PUBLIC_WEB_ORIGIN must be a bare origin without a path, query, or hash (do not append /home)");
    }
  }

  return parsed.origin;
}

/**
 * Returns the canonical public web origin for all outbound transactional email links.
 * Never derives from Host headers, X-Forwarded-Host, or user-provided redirect URLs.
 * Never falls back to localhost in production.
 */
export function getCanonicalWebOrigin(): string {
  const explicit = env.PUBLIC_WEB_ORIGIN?.trim();
  if (explicit) {
    return validatePublicWebOrigin(explicit, env.NODE_ENV, { strictOriginOnly: true });
  }

  if (env.NODE_ENV === "production") {
    throw new Error("PUBLIC_WEB_ORIGIN is required in production to build canonical email links");
  }

  return validatePublicWebOrigin("http://localhost:8080", env.NODE_ENV, { strictOriginOnly: true });
}

export function validateWebUrl(rawUrl: string, label = "Email URL"): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`${label} must be a valid HTTP(S) URL`);
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password) {
    throw new Error(`${label} must use HTTP(S) and must not contain credentials`);
  }
  return parsed.toString();
}

function buildRoute(
  origin: string,
  pathname: string,
  params?: Record<string, string | undefined>,
): string {
  const base = validatePublicWebOrigin(origin, env.NODE_ENV);
  const url = new URL(pathname, base);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, value);
      }
    }
  }
  return url.toString();
}

/**
 * Canonical application route builders verified against apps/web/src/routes/app-routes.tsx.
 * Every outbound transactional email CTA should be constructed through these helpers.
 */
export const emailUrls = {
  home(origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/home");
  },

  verifyEmail(token: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/verify-email", { token });
  },

  activateAccount(token: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/activate-account", { token });
  },

  resetPassword(token: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/reset-password", { token });
  },

  onboardingAcademicProfile(origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/onboarding/academic-profile");
  },

  academicSettings(origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/settings/academic");
  },

  lecturerVerification(requestId: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/settings/verification/lecturer", { requestId });
  },

  projectInvitation(token: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, `/invitations/${encodeURIComponent(token)}`);
  },

  copyrightVerify(token: string, claimId: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/copyright/verify", { token, claim: claimId });
  },

  mentorshipIncoming(
    projectId?: string,
    requestId?: string,
    origin = getCanonicalWebOrigin(),
  ): string {
    return buildRoute(origin, "/academic-support", {
      view: "incoming",
      ...(requestId && projectId ? { invitationProjectId: projectId, requestId } : {}),
    });
  },

  mentorshipActive(origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, "/academic-support", { view: "active" });
  },

  mentorshipHistory(origin = getCanonicalWebOrigin(), projectId?: string, requestId?: string): string {
    return buildRoute(origin, "/academic-support", {
      view: "history",
      ...(requestId && projectId ? { invitationProjectId: projectId, requestId } : {}),
    });
  },

  projectSupport(projectId: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, `/projects/${encodeURIComponent(projectId)}`, { tab: "support" });
  },

  reviewRequest(requestId: string, origin = getCanonicalWebOrigin()): string {
    return buildRoute(origin, `/review-requests/${encodeURIComponent(requestId)}`);
  },

  contributionReview(
    projectId: string,
    entityId: string,
    evaluation = false,
    origin = getCanonicalWebOrigin(),
  ): string {
    return buildRoute(
      origin,
      `/projects/${encodeURIComponent(projectId)}/contribution-review`,
      evaluation ? { evaluation: entityId } : { record: entityId },
    );
  },

  contributionAllocation(
    projectId: string,
    revisionId: string,
    origin = getCanonicalWebOrigin(),
  ): string {
    return buildRoute(
      origin,
      `/projects/${encodeURIComponent(projectId)}/allocation`,
      { revision: revisionId },
    );
  },
};
