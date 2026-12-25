import type { SaveManuscriptAttributionInput, ProposedManuscriptAcknowledgement, ManuscriptPublicationPolicy } from "@trend/shared-types";
import { ArrowUp, ArrowDown } from "lucide-react";
import { CreditRolePicker } from "@/features/projects/components/credit-role-picker";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
type Author = SaveManuscriptAttributionInput["proposedAuthors"][number];
function normalizeOrcidInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const hyphenated = trimmed.match(/(\d{4}-\d{4}-\d{4}-\d{3}[\dXx])/);
  if (hyphenated) return hyphenated[1]!.toUpperCase();
  const compact = trimmed.match(/(?:^|[^0-9])(\d{15}[\dXx])(?:$|[^0-9])/);
  if (compact) {
    const d = compact[1]!.toUpperCase();
    return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8, 12)}-${d.slice(12, 16)}`;
  }
  return trimmed;
}
export function AttributionAuthorFields({ authors, onAuthors, acknowledgements, onAcknowledgements, disabled }: {
  authors: Author[]; onAuthors: (value: Author[]) => void; acknowledgements: ProposedManuscriptAcknowledgement[];
  onAcknowledgements: (value: ProposedManuscriptAcknowledgement[]) => void; policy?: ManuscriptPublicationPolicy;
  onPolicy?: (value: ManuscriptPublicationPolicy) => void; disabled: boolean;
}) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const inputClass = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm";
  const update = (id: string, patch: Partial<Author>) => onAuthors(authors.map(author => author.userId === id ? { ...author, ...patch } : author));
  function move(index: number, offset: number) { const next = [...authors], target = index + offset; if (target < 0 || target >= next.length) return; [next[index], next[target]] = [next[target]!, next[index]!]; onAuthors(next.map((author,i) => ({ ...author, order: i + 1 }))); }
  return <section data-no-i18n className="space-y-4"><h3 className="font-semibold">{t("Ordered Authors & CRediT Roles")}</h3>
    <p className="text-xs leading-5 text-muted-foreground">{t("CRediT describes work, allocation records a separate team agreement, and authorship needs individual approval under the venue policy.")}</p>
    <p className="text-xs leading-5 text-muted-foreground">{t("Proposed authors can review the compiled PDF of this exact snapshot. This does not grant project membership, source editing or access to other files.")}</p>
    {authors.map((author,index) => <fieldset key={author.userId} disabled={disabled} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <legend className="text-sm font-semibold text-foreground">{index+1}. {author.displayName || t("Author")}</legend>
        <div className="flex items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border/80 bg-muted/30 px-2.5 py-1 text-xs font-medium text-foreground">
            <input type="radio" name="attribution-corresponding-author" checked={author.corresponding===true} onChange={() => onAuthors(authors.map(a=>({...a,corresponding:a.userId===author.userId})))} />
            {t("Corresponding author")}
          </label>
          <Button type="button" variant="outline" size="sm" className="h-7 w-7 p-0" disabled={disabled || index===0} onClick={() => move(index,-1)} aria-label={t("Move author up")}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></Button>
          <Button type="button" variant="outline" size="sm" className="h-7 w-7 p-0" disabled={disabled || index===authors.length-1} onClick={() => move(index,1)} aria-label={t("Move author down")}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{([['displayName','Author display name'],['email','Author email'],['affiliation','Author affiliation'],['orcid','ORCID (optional)']] as const).map(([key,label]) => <label key={key} className="text-xs font-medium text-muted-foreground">{t(label)}<input className={inputClass} value={author[key] ?? ''} type={key==='email'?'email':'text'} maxLength={key==='orcid'?120:240} placeholder={key==='orcid' ? (isVi ? '0000-0000-0000-0000 (có thể dán link orcid.org)' : '0000-0000-0000-0000 (or paste orcid.org URL)') : undefined} onChange={event => { const raw = event.target.value; const val = key === 'orcid' ? normalizeOrcidInput(raw) : raw; update(author.userId, { [key]: val || undefined }); }} /></label>)}</div>
      <label className="block text-xs font-medium text-muted-foreground">{t("Contribution rationale (optional)")}<textarea rows={2} className={inputClass} value={author.rationale ?? ''} maxLength={1000} placeholder={isVi ? "VD: Thiết kế thực nghiệm, cài đặt thuật toán và viết mục Phương pháp" : "e.g., Experimental design, implementation, and drafting Methodology"} onChange={event=>update(author.userId,{rationale:event.target.value})} /></label>
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-muted-foreground">{t("CRediT roles")}</span>
        <CreditRolePicker compact value={author.creditRoles} disabled={disabled} onChange={creditRoles=>update(author.userId,{creditRoles})} />
      </div>
    </fieldset>)}
    <details open={acknowledgements.length>0}><summary className="cursor-pointer font-medium">{t("Acknowledged contributors")}</summary><div className="mt-3 space-y-3">{acknowledgements.map((ack,index)=><fieldset key={ack.userId || index} disabled={disabled} className="space-y-3 rounded-lg border border-border bg-card p-3.5"><label className="block text-xs font-medium text-muted-foreground">{t("Name")}<input className={inputClass} value={ack.name} maxLength={200} onChange={event=>onAcknowledgements(acknowledgements.map((a,i)=>i===index?{...a,name:event.target.value}:a))}/></label><label className="block text-xs font-medium text-muted-foreground">{t("Contribution summary")}<textarea rows={2} className={inputClass} value={ack.contributionSummary} maxLength={1000} placeholder={isVi ? "VD: góp ý phương pháp nghiên cứu và phản biện bản thảo (dùng để viết lời cảm ơn)" : "e.g., helpful feedback on methodology and manuscript review"} onChange={event=>onAcknowledgements(acknowledgements.map((a,i)=>i===index?{...a,contributionSummary:event.target.value}:a))}/></label>{!ack.userId&&<label className="block text-xs font-medium text-muted-foreground">{t("Documented permission (user-provided)")}<textarea rows={2} className={inputClass} value={ack.permissionNote ?? ''} maxLength={1000} onChange={event=>onAcknowledgements(acknowledgements.map((a,i)=>i===index?{...a,permissionNote:event.target.value}:a))}/></label>}<CreditRolePicker compact value={ack.creditRoles} disabled={disabled} onChange={creditRoles=>onAcknowledgements(acknowledgements.map((a,i)=>i===index?{...a,creditRoles}:a))}/><Button type="button" variant="ghost" size="sm" onClick={()=>onAcknowledgements(acknowledgements.filter((_,i)=>i!==index))}>{t("Remove")}</Button></fieldset>)}{!disabled&&<Button type="button" variant="outline" size="sm" onClick={()=>onAcknowledgements([...acknowledgements,{name:'',contributionSummary:'',creditRoles:[]}])}>{t("Add external acknowledgement")}</Button>}</div></details>
  </section>;
}
