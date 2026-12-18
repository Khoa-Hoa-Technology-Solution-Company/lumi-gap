import type { AcademicProfile, CompactAcademicProfile, PublicAcademicProfile } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { resolveAcademicIdentity, type VerifiedAcademicScope } from "../utils/academic-identity-presentation";
import { AcademicVerificationBadge } from "./academic-verification-badge";
import { InstitutionBrand } from "./institution-brand";
import type { InstitutionRef } from "../utils/institution-branding";

type IdentitySummary = Pick<CompactAcademicProfile, "academicRole" | "institutionName" | "programMajor" | "currentPosition" | "affiliationVerification" | "fptAffiliationVerified" | "positionVerification" | "institutionalEmailVerification"> & { scopes?: VerifiedAcademicScope[]; demo?: boolean; institutionRef?: InstitutionRef };

export function profileIdentity(profile: AcademicProfile | PublicAcademicProfile): IdentitySummary {
  const resolved = resolveAcademicIdentity(profile);
  const academicRole = resolved.role;
  return { academicRole, institutionName: resolved.institution, programMajor: academicRole === "STUDENT" ? profile.affiliation.programName : undefined, currentPosition: academicRole !== "STUDENT" ? profile.positionTitle ?? profile.affiliation.positionTitle : undefined, affiliationVerification: profile.affiliation.affiliationVerificationStatus, fptAffiliationVerified: resolved.fptAffiliationVerified, positionVerification: profile.verificationStatuses?.position, scopes: resolved.scopes, demo: resolved.demo, institutionRef: { institutionSlug: profile.affiliation.institutionSlug, institutionId: profile.affiliation.institutionId, rorId: profile.affiliation.rorId, hostInstitution: profile.affiliation.hostInstitution } };
}
export function AcademicIdentitySummary({ identity, showDetails = true, interactiveVerification = true }: { identity: IdentitySummary; showDetails?: boolean; interactiveVerification?: boolean }) {
  const { t } = useI18n();
  const role = identity.academicRole === "STUDENT" ? "Student" : identity.academicRole === "LECTURER" ? "Lecturer" : "Researcher";
  const detail = identity.academicRole === "STUDENT" ? identity.programMajor : identity.currentPosition;
  // Compact DTOs provide only the server's precise FPT-affiliation claim.
  const scopes = identity.scopes ?? [
    ...(identity.institutionalEmailVerification ? [{ kind: "email" as const, value: identity.institutionalEmailVerification.institutionName }] : []),
    ...(identity.fptAffiliationVerified ? [{ kind: "affiliation" as const, value: identity.institutionName || "FPT Education" }] : []),
  ];
  return <div className="min-w-0 space-y-1 text-sm text-muted-foreground"><div className="flex flex-wrap items-center gap-x-1.5 gap-y-1"><span>{t(role)}</span>{identity.institutionName && <><span aria-hidden>·</span><InstitutionBrand name={identity.institutionName} institution={identity.institutionRef} /></>}<AcademicVerificationBadge scopes={scopes} demo={identity.demo} compact interactive={interactiveVerification} /></div>{showDetails && detail && <p className="break-words text-slate-700 dark:text-slate-300">{t(detail)}</p>}</div>;
}
