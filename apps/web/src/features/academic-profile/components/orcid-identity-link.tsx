import { BadgeCheck } from "lucide-react";
import { useI18n } from "@/i18n";
import type { OrcidPresentation } from "../utils/academic-identity-presentation";

export function OrcidIdIcon({ authenticated = true, className = "h-6 w-6" }: { authenticated?: boolean; className?: string }) {
  if (!authenticated) return <span role="img" aria-label="ORCID iD" className={`relative inline-block shrink-0 overflow-hidden rounded-full ${className}`}>
    {/* The official publication strip contains three colorways. Show its unchanged green icon. */}
    <img src="/orcid/id-unauthenticated.png" alt="" width={512} height={158} className="absolute h-auto max-w-none" style={{ width: "656.410256%", left: "-51.282051%", top: "-51.282051%" }} />
  </span>;
  return <img src="/orcid/id-authenticated.png" alt="ORCID iD" width={24} height={24} className={`shrink-0 ${className}`} />;
}

export function OrcidIdentityLink({ identity, owner = false }: { identity: OrcidPresentation; owner?: boolean }) {
  const { t } = useI18n();
  return <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 text-xs">
    <a href={identity.href} target="_blank" rel="noopener noreferrer" aria-label={`${t("academicIdentity.viewOrcid")} ${identity.identifier}`} className="inline-flex min-w-0 items-center gap-1.5 rounded-sm text-foreground/85 outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring">
      <OrcidIdIcon authenticated={identity.authenticated} />
      <span className="break-all">{identity.identifier}</span>
    </a>
    {identity.authenticated ? (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/35 dark:text-emerald-300">
        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <span>{t(identity.sandbox ? "academicIdentity.orcidSandbox" : "academicIdentity.orcidAuthenticated")}</span>
      </span>
    ) : (
      <span className="text-muted-foreground">({t("academicIdentity.unauthenticated")})</span>
    )}
    {identity.sandbox && !identity.authenticated ? <span className="text-muted-foreground">(Sandbox)</span> : null}
    {owner && identity.visibility !== "PUBLIC" ? <span className="text-muted-foreground">· {t(identity.visibility === "PRIVATE" ? "Private" : "LumiGap members")}</span> : null}
  </span>;
}
