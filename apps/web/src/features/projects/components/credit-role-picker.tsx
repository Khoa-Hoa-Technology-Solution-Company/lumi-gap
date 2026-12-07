import { useId, useState } from "react";
import { creditRoles, creditRoleMetadata, type CreditRole } from "@trend/shared-types";
import { useI18n } from "@/i18n";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function CreditRolePicker({ value, onChange, disabled = false, compact = false }: { value: CreditRole[]; onChange: (roles: CreditRole[]) => void; disabled?: boolean; compact?: boolean }) {
  const { t, language } = useI18n(), id = useId();
  const [search, setSearch] = useState("");
  if (compact) return <CompactCreditRoles value={value} onChange={onChange} disabled={disabled} />;
  if (disabled) return <div data-no-i18n className="space-y-2"><p className="text-sm font-medium">{t("CRediT roles")}</p><ul className="flex flex-wrap gap-2">{creditRoles.filter(role => value.includes(role)).map(role => <li key={role}><a className="inline-block rounded-md border px-2 py-1 text-sm underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2" href={creditRoleMetadata[role].source} target="_blank" rel="noreferrer">{language === "vi" ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name}</a></li>)}</ul></div>;
  const visible = creditRoles.filter(role => `${creditRoleMetadata[role].name} ${creditRoleMetadata[role].nameVi} ${creditRoleMetadata[role].definition}`.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()));
  return <fieldset data-no-i18n disabled={disabled} className="min-w-0 space-y-3"><legend className="text-sm font-medium">{t("CRediT roles")}</legend>
    <label className="sr-only" htmlFor={id}>{t("Search CRediT roles")}</label><Input id={id} type="search" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} placeholder={t("Search CRediT roles")} />
    <p className="text-xs text-muted-foreground">{t("Choose only roles supported by the actual work. Multiple people may share a role.")}</p>
    {value.length > 0 && <p className="text-xs font-medium">{value.map(role => language === "vi" ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name).join(" · ")}</p>}
    <div className="max-h-64 space-y-2 overflow-y-auto pr-2">{visible.map(role => { const meta = creditRoleMetadata[role]; return <div key={role} className="rounded-md border p-3"><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={value.includes(role)} onChange={e => onChange(e.target.checked ? [...value, role] : value.filter(item => item !== role))} /><span><strong>{language === "vi" ? meta.nameVi : meta.name}</strong><span className="mt-1 block text-xs leading-5 text-muted-foreground">{language === "vi" ? meta.explanationVi : meta.definition}</span></span></label><details className="ml-5 mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">{t("Example and official definition")}</summary><p className="my-2">{language === "vi" ? meta.exampleVi : meta.example}</p><p>{meta.definition}</p><a className="mt-2 inline-block text-primary underline" href={meta.source} target="_blank" rel="noreferrer">NISO CRediT</a></details></div>; })}{!visible.length && <p className="text-sm text-muted-foreground">{t("No roles match your search.")}</p>}</div>
  </fieldset>;
}

function CompactCreditRoles({ value, onChange, disabled }: { value: CreditRole[]; onChange: (roles: CreditRole[]) => void; disabled: boolean }) {
  const { t, language } = useI18n(), id = useId();
  const [open, setOpen] = useState(false), [search, setSearch] = useState(""), [help, setHelp] = useState<CreditRole>();
  const visible = creditRoles.filter(role => `${creditRoleMetadata[role].name} ${creditRoleMetadata[role].nameVi} ${creditRoleMetadata[role].definition}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const name = (role: CreditRole) => language === "vi" ? creditRoleMetadata[role].nameVi : creditRoleMetadata[role].name;
  const helpMeta = help ? creditRoleMetadata[help] : undefined;
  return <div className="contribution-compact-roles space-y-2" data-no-i18n>
    <div className="flex flex-wrap items-center gap-1.5">
      <ul className="contribution-role-chips flex flex-wrap gap-1.5" aria-label={t("Selected CRediT roles")}>
        {value.map(role => (
          <li key={role} className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-medium text-foreground">
            <span>{name(role)}</span>
            {!disabled && (
              <button
                type="button"
                className="ml-0.5 rounded-full text-muted-foreground hover:text-foreground"
                aria-label={`${t("Remove role")}: ${name(role)}`}
                onClick={() => onChange(value.filter(item => item !== role))}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && <Button type="button" variant="outline" size="sm" className="h-7 text-xs" aria-expanded={open} aria-controls={`${id}-choices`} onClick={() => setOpen(current => !current)}>{t(open ? "Done choosing roles" : "+ Choose roles")}</Button>}
    </div>
    {open && !disabled && <div id={`${id}-choices`} className="contribution-role-menu space-y-2 rounded-lg border border-border bg-background p-3 shadow-xs">
      <label htmlFor={`${id}-search`} className="sr-only">{t("Search CRediT roles")}</label><Input id={`${id}-search`} type="search" autoFocus placeholder={t("Search CRediT roles")} value={search} maxLength={100} onChange={event => setSearch(event.target.value)} />
      <div className="contribution-role-choices grid max-h-56 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2" role="group" aria-label={t("CRediT roles")}>{visible.map(role => <div key={role} className="flex items-center justify-between gap-1.5 rounded-md border border-border/70 px-2.5 py-1.5 text-xs"><label className="flex min-w-0 cursor-pointer items-center gap-2"><input type="checkbox" checked={value.includes(role)} onChange={event => onChange(event.target.checked ? [...value, role] : value.filter(item => item !== role))} /><span className="truncate font-medium text-foreground">{name(role)}</span></label><button type="button" className="shrink-0 rounded-full border border-border px-1.5 text-[10px] text-muted-foreground hover:text-foreground" aria-label={`${t("Role definition")}: ${name(role)}`} aria-pressed={help === role} onClick={() => setHelp(help === role ? undefined : role)}>?</button></div>)}</div>
      {!visible.length && <p className="text-sm text-muted-foreground">{t("No roles match your search.")}</p>}
      {helpMeta && <aside className="contribution-role-help rounded-md border border-border/80 bg-muted/30 p-2.5 text-xs space-y-1"><strong>{helpMeta.nameVi} · {helpMeta.name}</strong><p className="text-muted-foreground">{language === "vi" ? helpMeta.explanationVi : helpMeta.definition}</p><p className="text-muted-foreground">{language === "vi" ? helpMeta.exampleVi : helpMeta.example}</p>{language === "vi" && <p lang="en" className="text-[11px] text-muted-foreground">{helpMeta.definition}</p>}<a className="inline-block text-primary underline" href={helpMeta.source} target="_blank" rel="noopener noreferrer">{t("Official CRediT definition")}</a></aside>}
    </div>}
  </div>;
}
