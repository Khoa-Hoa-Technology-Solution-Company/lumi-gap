import type { AcademicIdentityLink, AcademicProfile, PublicAcademicProfile } from "@trend/shared-types";

type Profile = AcademicProfile | PublicAcademicProfile;
export interface VerifiedAcademicScope {
  kind: "email" | "affiliation" | "position";
  value: string;
}
export interface IdentityAudience { owner?: boolean; authenticated?: boolean }
export interface OrcidPresentation {
  identifier: string;
  href: string;
  authenticated: boolean;
  visibility: AcademicIdentityLink["visibility"];
  sandbox: boolean;
}

export function isDemoAcademicProfile(displayName: string, publicHandle?: string) {
  return /\(demo\)/i.test(displayName) || /^demo[._-]/i.test(publicHandle ?? "");
}

/** Only localize standard roles. Other titles are entered by the profile owner. */
export function localizedAcademicTitle(title: string | null | undefined, t: (key: string) => string) {
  switch (title?.trim().toLowerCase()) {
    case "lecturer": case "giảng viên": return t("Lecturer");
    case "researcher": case "nhà nghiên cứu": return t("Researcher");
    case "student": case "sinh viên": return t("Student");
    default: return title;
  }
}

function visible(setting: string, audience: IdentityAudience) {
  return audience.owner === true || setting === "PUBLIC" || setting === "REGISTERED_USERS" && audience.authenticated === true;
}

/** Validate the public identifier, not provider URLs or OAuth metadata supplied by callers. */
export function resolveOrcidIdentity(link: AcademicIdentityLink, audience: IdentityAudience = {}): OrcidPresentation | null {
  if (link.provider !== "ORCID" || !visible(link.visibility, audience) || link.status === "INVALID") return null;
  const authenticated = link.connectionMethod === "OAUTH" && link.status === "CONNECTED" && link.verificationStatus === "PROVIDER_CONNECTED";
  if (link.connectionMethod === "OAUTH" && !authenticated) return null;
  let identifier = link.identifier?.trim().toUpperCase();
  let sandbox = false;
  if (link.profileUrl) {
    try {
      const url = new URL(link.profileUrl);
      if (url.protocol !== "https:" || !["orcid.org", "sandbox.orcid.org"].includes(url.hostname) || url.username || url.password || url.search || url.hash) return null;
      sandbox = url.hostname === "sandbox.orcid.org";
      const pathId = url.pathname.replace(/^\/|\/$/g, "").toUpperCase();
      if (identifier && pathId !== identifier) return null;
      identifier ??= pathId;
    } catch { return null; }
  }
  if (!identifier || !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(identifier) || sandbox && !audience.owner) return null;
  const digits = identifier.replace(/-/g, "");
  let total = 0;
  for (const digit of digits.slice(0, 15)) total = (total + Number(digit)) * 2;
  const check = (12 - total % 11) % 11;
  if (digits[15] !== (check === 10 ? "X" : String(check))) return null;
  return { identifier, href: `https://${sandbox ? "sandbox." : ""}orcid.org/${identifier}`, authenticated, visibility: link.visibility, sandbox };
}

/** Presentation only. Backend verification and permission decisions remain authoritative. */
export function resolveAcademicIdentity(profile: Profile, audience: IdentityAudience = {}) {
  const role = profile.academicRole ?? (profile.academicType === "student" ? "STUDENT" : profile.academicType === "lecturer" ? "LECTURER" : "RESEARCHER");
  const roleKey = role === "STUDENT" ? "Student" : role === "LECTURER" ? "Lecturer" : role === "RESEARCHER" ? "Researcher" : "Academic profile";
  const institution = profile.affiliation.institutionName?.trim();
  const affiliationVerified = Boolean(institution && profile.affiliation.isCurrent === true && profile.affiliation.affiliationVerificationStatus === "VERIFIED");
  const positionVerified = role === "LECTURER" && profile.academicRoleVerificationStatus === "VERIFIED" && profile.verificationStatuses?.position === "VERIFIED";
  const scopes: VerifiedAcademicScope[] = [];
  const emailInstitution = profile.institutionalEmailVerification;
  if (emailInstitution?.institutionId && emailInstitution.institutionName.trim()) scopes.push({ kind: "email", value: emailInstitution.institutionName });
  if (affiliationVerified) scopes.push({ kind: "affiliation", value: institution! });
  if (positionVerified) scopes.push({ kind: "position", value: profile.positionTitle?.trim() || "Lecturer" });
  const privacy = "privacy" in profile ? profile.privacy : undefined;
  const orcidAllowed = !privacy || visible(privacy.orcid, audience);
  const orcid = orcidAllowed ? (profile.academicIdentityLinks ?? []).map(link => resolveOrcidIdentity(link, audience)).filter((value): value is OrcidPresentation => Boolean(value)).sort((a,b) => Number(b.authenticated) - Number(a.authenticated))[0] ?? null : null;
  const orcidStatus = orcid?.authenticated ? orcid.sandbox ? "ORCID_SANDBOX" : "ORCID_AUTHENTICATED" : orcid ? "SELF_DECLARED" : "NOT_SUBMITTED";
  return { role, roleKey, institution, scopes, affiliationVerified, positionVerified, orcidStatus,
    fptAffiliationVerified: affiliationVerified && profile.affiliation.hostInstitution === true,
    demo: isDemoAcademicProfile(profile.displayName, profile.publicHandle), orcid };
}

/** Caller supplies already-resolved operational availability, including capacity and permissions. */
export function resolveResearchAvailability(role: string, states: { collaboration: boolean; mentoring: boolean; review: boolean }) {
  const order = role === "LECTURER" ? ["mentoring", "review", "collaboration"] as const : ["collaboration", "mentoring", "review"] as const;
  return order.filter(key => states[key]);
}

export function reviewAvailabilityIsOpen(availability: { enabled: boolean; temporarilyUnavailableUntil?: string }, now: number) {
  return availability.enabled && !(availability.temporarilyUnavailableUntil && new Date(availability.temporarilyUnavailableUntil).getTime() > now);
}
