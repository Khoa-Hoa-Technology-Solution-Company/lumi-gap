import type { DossierFeaturedWork, DossierPublicLink, DossierStudentProfile, DossierTeamMemberSummary, InvitationDossier } from "@trend/shared-types";
import { BadgeCheck, BookOpen, ExternalLink, Lock, MessageSquarePlus, ShieldCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";
import { useI18n } from "@/i18n";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function AvatarBadge({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/70 bg-muted text-xs font-semibold text-muted-foreground"
    >
      <AvatarImage src={avatarUrl} alt={name} fallback={initials(name)} />
    </span>
  );
}

function FeaturedWorksList({ works, label }: { works: DossierFeaturedWork[]; label: string }) {
  const { language } = useI18n();
  if (!works.length) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <ul className="space-y-1">
        {works.map(work => (
          <li key={work.id} className="flex items-start gap-2 text-xs leading-5 text-foreground/90">
            <BookOpen className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {work.doi ? <a className="font-medium text-primary hover:underline" href={`https://doi.org/${encodeURIComponent(work.doi)}`} target="_blank" rel="noopener noreferrer">{work.title}</a> : <span className="font-medium">{work.title}</span>}
              {work.year ? <span className="text-muted-foreground"> ({work.year})</span> : null}
              {work.doi ? <span className="text-muted-foreground"> · DOI: {work.doi}</span> : null}
              <span className="block text-xs text-muted-foreground">{work.provenance === "PUBLIC_WORK" ? (language === "vi" ? "Công trình công khai" : "Public work") : (language === "vi" ? "Công trình tự khai" : "Self-declared work")}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PublicLinksList({ links, label }: { links: DossierPublicLink[]; label: string }) {
  if (!links.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {links.map((link, idx) => (
          <a
            key={`${link.provider}-${idx}`}
            href={link.profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <span>{link.label || link.provider}</span>
            {link.verified && <BadgeCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />}
            <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
          </a>
        ))}
      </div>
    </div>
  );
}

export function MemberProfileRow({
  fullName,
  avatarUrl,
  roleLabel,
  roleNote,
  institutionLine,
  profileUrl,
  affiliationVerified,
  redacted,
  hideEmptyDetails = false,
  headline,
  shortBio,
  skills,
  researchInterests,
  featuredWorks,
  publicLinks,
  researchMethods = [],
  expertiseAreas = [],
}: {
  fullName: string;
  avatarUrl?: string;
  roleLabel: string;
  roleNote?: string;
  institutionLine?: string;
  profileUrl?: string;
  affiliationVerified?: boolean;
  redacted?: boolean;
  hideEmptyDetails?: boolean;
  headline?: string;
  shortBio?: string;
  skills: string[];
  researchInterests: string[];
  featuredWorks: DossierFeaturedWork[];
  publicLinks: DossierPublicLink[];
  researchMethods?: string[];
  expertiseAreas?: string[];
}) {
  const { t } = useI18n();
  const hasAnyDetail = Boolean(
    institutionLine
    || headline
    || shortBio
    || skills.length
    || researchMethods.length
    || expertiseAreas.length
    || researchInterests.length
    || featuredWorks.length
    || publicLinks.length,
  );

  return (
    <article className="mentor-team-member-row py-5 first:pt-0" data-testid="team-dossier-member">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <AvatarBadge name={fullName} avatarUrl={avatarUrl} />
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                {!redacted && profileUrl ? (
                  <a
                    href={profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                  >
                    {fullName}
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  fullName
                )}
              </h4>
              <span className="text-xs font-medium text-muted-foreground">
                {roleLabel}
              </span>
              {roleNote && (
                <span className="text-xs text-muted-foreground">· {roleNote}</span>
              )}
              {affiliationVerified && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400"
                  title="Verified affiliation"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              )}
            </div>
            {!redacted && (institutionLine || !hideEmptyDetails) && (
              <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                {institutionLine || t("supervisor.notProvided")}
              </p>
            )}
          </div>
        </div>
      </div>

      {redacted ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t("supervisor.memberProfilePrivate")}</span>
        </p>
      ) : (
        <div className="mt-3 space-y-3 sm:pl-[60px] text-sm leading-relaxed">
          {(headline || shortBio) && (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{t("supervisor.experienceBioLabel")}</p>
              {headline && <p className="text-xs font-medium text-foreground/90">{headline}</p>}
              {shortBio && <p className="whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{shortBio}</p>}
            </div>
          )}

          {skills.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("supervisor.skillsLabel")}</p>
              <div className="flex flex-wrap gap-1.5">
                {skills.map(skill => (
                  <span
                    key={skill}
                    className="rounded-md bg-muted/70 px-2 py-0.5 text-xs text-foreground/90"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {researchInterests.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("supervisor.interestsLabel")}</p>
              <p className="text-xs leading-5 text-foreground/85">{researchInterests.join(" · ")}</p>
            </div>
          )}

          {expertiseAreas.length > 0 && <p className="text-sm leading-relaxed"><span className="text-muted-foreground">{t("supervisor.expertiseLabel")}: </span>{expertiseAreas.join(" · ")}</p>}
          {researchMethods.length > 0 && <p className="text-sm leading-relaxed"><span className="text-muted-foreground">{t("supervisor.methodsLabel")}: </span>{researchMethods.join(" · ")}</p>}

          <FeaturedWorksList works={featuredWorks} label={t("supervisor.featuredWorksLabel")} />
          <PublicLinksList links={publicLinks} label={t("supervisor.externalLinksLabel")} />

          {!hasAnyDetail && !hideEmptyDetails && (
            <p className="text-xs text-muted-foreground">{t("supervisor.notProvided")}</p>
          )}
        </div>
      )}
    </article>
  );
}

function buildInstitutionLine(person: Pick<DossierStudentProfile | DossierTeamMemberSummary, "institutionName" | "department" | "programName" | "academicYearLabel" | "positionTitle">): string | undefined {
  const parts = [
    person.institutionName,
    person.department,
    person.programName,
    person.academicYearLabel,
    person.positionTitle,
  ].map(v => v?.trim()).filter((v): v is string => Boolean(v));
  const deduped = [...new Set(parts)];
  return deduped.length ? deduped.join(" · ") : undefined;
}

export function MentorshipInvitationTeamTab({
  dossier,
  fallbackTeamCount,
  canRequestInfo,
  onRequestTeamInfo,
  compact = false,
  showConsentDetails = false,
}: {
  dossier?: InvitationDossier;
  fallbackRepresentativeName?: string;
  fallbackTeamCount?: number;
  canRequestInfo?: boolean;
  onRequestTeamInfo?: (prefill: string) => void;
  compact?: boolean;
  showConsentDetails?: boolean;
}) {
  const { t } = useI18n();
  const team = dossier?.team;
  const totalMembers = team?.teamMemberCount ?? dossier?.project.teamMemberCount ?? fallbackTeamCount ?? 1;
  const representative = team?.representative && !team.representative.redacted ? team.representative : null;
  const sharedMembers = team?.sharedMembers ?? [];
  const privacyRedactedCount = Math.max(team?.privacyRedactedCount ?? 0, totalMembers - (representative ? 1 : 0) - sharedMembers.length);

  const sharedProfileCount = (representative && !representative.redacted ? 1 : 0) + sharedMembers.length;

  // Factual aggregation directly from shared member fields — no inference or scoring.
  const declaredSkills = (() => {
    if (team?.sharedSkillSummary?.length) return team.sharedSkillSummary;
    const seen = new Set<string>();
    const list: string[] = [];
    const pool = [
      ...(representative && !representative.redacted ? [...representative.skills, ...representative.expertiseAreas] : []),
      ...sharedMembers.flatMap(m => [...m.skills, ...(m.expertiseAreas ?? [])]),
    ];
    for (const raw of pool) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(cleaned);
    }
    return list;
  })();

  const declaredRoles = (() => {
    if (team?.sharedRoleSummary?.length) return team.sharedRoleSummary;
    const owners = (representative ? 1 : 0) + sharedMembers.filter(m => m.projectRole === "OWNER").length;
    const members = sharedMembers.filter(m => m.projectRole === "MEMBER").length;
    const out: Array<{ role: "OWNER" | "MEMBER"; count: number }> = [];
    if (owners > 0) out.push({ role: "OWNER", count: owners });
    if (members > 0) out.push({ role: "MEMBER", count: members });
    return out;
  })();

  const hasAnyTeamSnapshot = Boolean(representative || sharedMembers.length > 0);


  return (
    <div className="space-y-6" data-testid="invitation-team-tab">
      {/* Factual Team Summary */}
      {(showConsentDetails || hasAnyTeamSnapshot || team?.teamOverviewNote) && <section className="space-y-3 border-b border-border/70 pb-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("supervisor.teamComposition")}</span>
          </h3>
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{totalMembers}</span> {t("supervisor.members")}
            {showConsentDetails && <>{" · "}<span className="font-medium text-foreground">{sharedProfileCount}</span> {t("supervisor.teamSharedCount")}</>}
          </p>
        </div>

        {showConsentDetails && declaredRoles.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="font-medium">{t("supervisor.teamRolesSummary")}:</span>
            <span>
              {declaredRoles
                .map(r => `${r.count} ${r.role === "OWNER" ? t("supervisor.teamLeadRole") : t("supervisor.teamMemberRole")}`)
                .join(" · ")}
            </span>
          </div>
        )}

        {showConsentDetails && declaredSkills.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">{t("supervisor.teamSkillsSummary")}</p>
            <div className="flex flex-wrap gap-1.5">
              {declaredSkills.map(skill => (
                <span
                  key={skill}
                  className="rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-xs text-foreground/90"
                >
                  {skill}
                </span>
              ))}
            </div>
          </div>
        )}

        {team?.teamOverviewNote && (
          <div className="space-y-1">
            <h4 className="text-xs font-medium">{t("supervisor.teamOverviewTitle")}</h4>
            <p className="whitespace-pre-wrap break-words text-sm leading-6">{team.teamOverviewNote}</p>
          </div>
        )}

        {showConsentDetails && declaredSkills.length > 0 && <p className="text-[11px] leading-5 text-muted-foreground">{t("supervisor.teamIntegrityShort")}</p>}
      </section>}

      {/* Member Profiles */}
      {!hasAnyTeamSnapshot ? (
        showConsentDetails && <section className="rounded-lg border border-border/80 bg-muted/20 p-4 space-y-2" data-testid="legacy-team-missing-notice">
          <p className="text-xs leading-5 text-muted-foreground">{t(dossier?.presentation === "BRIEF" ? "supervisor.noAttachedProfiles" : "supervisor.legacyTeamMissing")}</p>
        </section>
      ) : (
        <div className="divide-y divide-border/70">
          {representative && (
            <MemberProfileRow
              fullName={representative.fullName}
              avatarUrl={representative.avatarUrl}
              roleLabel={t("supervisor.teamLeadRole")}
              hideEmptyDetails={!showConsentDetails}
              institutionLine={buildInstitutionLine(representative)}
              profileUrl={representative.profileUrl}
              affiliationVerified={representative.affiliationVerified}
              redacted={representative.redacted}
              headline={representative.headline}
              shortBio={representative.shortBio}
              skills={[...new Set([...representative.skills, ...representative.expertiseAreas])]}
              researchMethods={representative.researchMethods}
              researchInterests={representative.researchInterests}
              featuredWorks={representative.featuredWorks}
              publicLinks={representative.publicLinks}
            />
          )}

          {sharedMembers.map(member => (
            <MemberProfileRow
              key={member._id}
              fullName={member.fullName}
              avatarUrl={member.avatarUrl}
              roleLabel={member.projectRole === "OWNER" ? t("supervisor.teamLeadRole") : t("supervisor.teamMemberRole")}
              roleNote={member.roleNote}
              hideEmptyDetails={!showConsentDetails}
              institutionLine={buildInstitutionLine(member)}
              profileUrl={member.profileUrl}
              affiliationVerified={member.affiliationVerified}
              headline={member.headline}
              shortBio={member.shortBio}
              skills={[...new Set([...member.skills, ...(member.expertiseAreas ?? [])])]}
              researchMethods={member.researchMethods}
              researchInterests={member.researchInterests}
              featuredWorks={member.featuredWorks ?? []}
              publicLinks={member.publicLinks ?? []}
            />
          ))}
        </div>
      )}

      {/* Privacy-redacted / unshared members */}
      {showConsentDetails && privacyRedactedCount > 0 && (hasAnyTeamSnapshot || dossier?.presentation !== "BRIEF") && (
        <section
          className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-3 text-xs text-muted-foreground"
          data-testid="unshared-members-notice"
        >
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-medium text-foreground/85">
              {privacyRedactedCount} {t("supervisor.unsharedMembersTitle")}
            </p>
            <p className="leading-5">{t("supervisor.unsharedMembersDesc")}</p>
          </div>
        </section>
      )}

      {/* Request additional team information CTA */}
      {!compact && canRequestInfo && onRequestTeamInfo && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
          <p className="text-xs text-muted-foreground">
            {t("supervisor.waitingMentor")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => onRequestTeamInfo(t("supervisor.requestInfoTemplate"))}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            {t("supervisor.requestTeamInfoCta")}
          </Button>
        </div>
      )}
    </div>
  );
}
