export function googleAuthOutcome(code: string | null): string | undefined {
  const messages: Record<string, string> = {
    GOOGLE_LINK_REQUIRED: "identity.google.linkingRequired",
    GOOGLE_ACCOUNT_CONFLICT: "identity.google.conflict",
    GOOGLE_OAUTH_CANCELLED: "identity.google.cancelled",
    GOOGLE_OAUTH_EXPIRED: "identity.google.expired",
    GOOGLE_OAUTH_FAILED: "identity.google.signInFailed",
    GoogleLoginFailed: "identity.google.signInFailed",
  };
  return code ? messages[code] ?? "identity.google.signInFailed" : undefined;
}
