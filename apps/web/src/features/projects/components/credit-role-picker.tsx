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
  return <div className="contribution-compact-roles" data-no-i18n>
    <ul className="contribution-role-chips" aria-label={t("Selected CRediT roles")}>{value.map(role => <li key={role}><span>{name(role)}</span>{!disabled && <button type="button" aria-label={`${t("Remove role")}: ${name(role)}`} onClick={() => onChange(value.filter(item => item !== role))}>×</button>}</li>)}</ul>
    {!disabled && <Button type="button" variant="ghost" size="sm" aria-expanded={open} aria-controls={`${id}-choices`} onClick={() => setOpen(current => !current)}>{t(open ? "Done choosing roles" : "+ Choose roles")}</Button>}
    {open && !disabled && <div id={`${id}-choices`} className="contribution-role-menu">
      <label htmlFor={`${id}-search`} className="sr-only">{t("Search CRediT roles")}</label><Input id={`${id}-search`} type="search" autoFocus placeholder={t("Search CRediT roles")} value={search} maxLength={100} onChange={event => setSearch(event.target.value)} />
      <div className="contribution-role-choices" role="group" aria-label={t("CRediT roles")}>{visible.map(role => <div key={role}><label><input type="checkbox" checked={value.includes(role)} onChange={event => onChange(event.target.checked ? [...value, role] : value.filter(item => item !== role))} /><span>{name(role)}<small>{language === "vi" ? creditRoleMetadata[role].name : creditRoleMetadata[role].nameVi}</small></span></label><button type="button" aria-label={`${t("Role definition")}: ${name(role)}`} aria-pressed={help === role} onClick={() => setHelp(help === role ? undefined : role)}>?</button></div>)}</div>
      {!visible.length && <p className="text-sm text-muted-foreground">{t("No roles match your search.")}</p>}
      {helpMeta && <aside className="contribution-role-help"><strong>{helpMeta.nameVi} · {helpMeta.name}</strong><p>{language === "vi" ? helpMeta.explanationVi : helpMeta.definition}</p><p>{language === "vi" ? helpMeta.exampleVi : helpMeta.example}</p>{language === "vi" && <p lang="en">{helpMeta.definition}</p>}<a href={helpMeta.source} target="_blank" rel="noopener noreferrer">{t("Official CRediT definition")}</a></aside>}
    </div>}
  </div>;
}
