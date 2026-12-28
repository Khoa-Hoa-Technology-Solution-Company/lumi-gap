import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  authorFieldIssue, chooseMember, normalizeAuthorOrcid,
  type EmailVisibility, type LayoutAuthor, type MemberContact,
} from "../author-contacts";

const field = "mt-1 block h-9 w-full min-w-0 rounded-md border bg-background px-2.5 text-sm text-foreground";
const small = "text-xs text-muted-foreground";

export function AuthorEmailVisibility({ value, onChange, vi, label }: {
  value: EmailVisibility; onChange: (value: EmailVisibility) => void; vi: boolean; label?: string;
}) {
  return <label className="block min-w-0 text-xs font-medium">
    {label ?? (vi ? "Email hiển thị trên bản thảo" : "Emails shown in the manuscript")}
    <select className={field} value={value} onChange={e => onChange(e.target.value as EmailVisibility)}>
      <option value="corresponding">{vi ? "Chỉ tác giả liên hệ" : "Corresponding author only"}</option>
      <option value="all">{vi ? "Tất cả tác giả" : "All authors"}</option>
      <option value="none">{vi ? "Không hiển thị email" : "Hide all emails"}</option>
    </select>
  </label>;
}

export function AuthorContactFields({ rows, members, onChange, vi, visibility, onVisibility }: {
  rows: LayoutAuthor[]; members: MemberContact[]; onChange: (rows: LayoutAuthor[]) => void;
  vi: boolean; visibility: EmailVisibility; onVisibility: (mode: EmailVisibility) => void;
}) {
  const [open, setOpen] = useState(0);
  const update = (index: number, patch: Partial<LayoutAuthor>) =>
    onChange(rows.map((person, i) => i === index ? { ...person, ...patch } : person));
  const move = (index: number, to: number) => {
    const next = [...rows];
    next.splice(to, 0, ...next.splice(index, 1));
    onChange(next); setOpen(to);
  };
  const corresponding = rows.filter(row => row.corresponding);
  const missing = rows.filter(row => row.name.trim() && !row.email?.trim());
  return <div className="min-w-0 space-y-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-medium">{vi ? "Danh sách tác giả" : "Authors"} ({rows.length})</span>
      <Button type="button" size="sm" variant="outline" onClick={() => {
        setOpen(rows.length); onChange([...rows, { name: "" }]);
      }}><Plus />{vi ? "Thêm tác giả" : "Add author"}</Button>
    </div>
    <div className="divide-y rounded-lg border">
      {rows.map((row, index) => {
        const expanded = index === open;
        const issue = authorFieldIssue(row);
        const member = members.find(candidate => candidate.userId === row.userId);
        const number = index + 1;
        return <div key={index} className="min-w-0">
          <div className="flex items-center gap-1 px-2 py-1.5">
            <button type="button" aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left" onClick={() => setOpen(expanded ? -1 : index)}>
              {expanded ? <ChevronDown className="size-4 shrink-0" /> : <ChevronRight className="size-4 shrink-0" />}
              <span className="min-w-0">
                <span className="block truncate font-medium">{number}. {row.name.trim() || (vi ? "Tác giả mới" : "New author")}</span>
                {row.corresponding && <span className="text-xs text-primary">{vi ? "Tác giả liên hệ" : "Corresponding author"}</span>}
                {!expanded && row.email && <span className="block truncate text-xs text-muted-foreground">{row.email}</span>}
              </span>
            </button>
            {([-1, 1] as const).map(step => <Button key={step} type="button" variant="ghost" size="icon" className="size-8 shrink-0"
              aria-label={(step < 0 ? (vi ? "Đưa lên" : "Move up") : (vi ? "Đưa xuống" : "Move down")) + " " + number}
              disabled={index + step < 0 || index + step >= rows.length} onClick={() => move(index, index + step)}>
              {step < 0 ? <ArrowUp /> : <ArrowDown />}
            </Button>)}
            <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" disabled={rows.length === 1}
              aria-label={(vi ? "Xóa tác giả " : "Remove author ") + number}
              onClick={() => { onChange(rows.filter((_, i) => i !== index)); setOpen(Math.min(index, rows.length - 2)); }}><Trash2 /></Button>
          </div>
          {expanded && <div className="space-y-3 px-3 pb-3">
            {members.length > 0 && <label className="block text-xs">{vi ? "Thành viên dự án" : "Project member"}
              <select className={field} value={member?.userId ?? ""} onChange={e => onChange(chooseMember(rows, index, members.find(person => person.userId === e.target.value)))}>
                <option value="">{vi ? "Nhập thủ công / Tác giả bên ngoài" : "Manual entry / External author"}</option>
                {members.map(person => <option key={person.userId} value={person.userId} disabled={rows.some((other, i) => i !== index && other.userId === person.userId)}>
                  {[person.name, person.affiliation, person.email].filter(Boolean).join(" · ")}
                </option>)}
              </select>
            </label>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {([["name", vi ? "Họ và tên" : "Full name"], ["email", "Email"], ["affiliation", vi ? "Đơn vị công tác" : "Affiliation"], ["orcid", vi ? "ORCID (tùy chọn)" : "ORCID (optional)"]] as const).map(([key, label]) =>
                <label key={key} className="min-w-0 text-xs">{label}
                  <input type={key === "email" ? "email" : "text"} autoComplete="off" className={field}
                    placeholder={key === "orcid" ? "0000-0000-0000-0000" : undefined}
                    maxLength={key === "email" ? 254 : 250} value={row[key] ?? ""}
                    aria-invalid={key !== "name" && issue === key}
                    onChange={e => update(index, { [key]: e.target.value })}
                    onBlur={key === "orcid" ? e => { const value = normalizeAuthorOrcid(e.target.value); if (value !== e.target.value) update(index, { orcid: value }); } : undefined} />
                </label>)}
            </div>
            {issue && issue !== "name" && <p className="text-xs text-destructive">{issue === "email"
              ? (vi ? "Email chưa đúng định dạng." : "Invalid email address.") : (vi ? "Mã ORCID không hợp lệ." : "Invalid ORCID.")}</p>}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="layout-corresponding" checked={!!row.corresponding}
                onChange={() => onChange(rows.map((author, i) => ({ ...author, corresponding: i === index })))} />
              {vi ? "Tác giả liên hệ" : "Corresponding author"}
            </label>
          </div>}
        </div>;
      })}
    </div>
    <AuthorEmailVisibility value={visibility} onChange={onVisibility} vi={vi} />
    {visibility === "corresponding" && corresponding.length !== 1 && <p className={small}>{vi
      ? "Chọn một tác giả liên hệ để hiển thị email. Nếu chưa chọn, bản thảo sẽ không có email."
      : "Choose a corresponding author to include their email. Otherwise emails are omitted."}</p>}
    {visibility === "corresponding" && corresponding.length === 1 && !corresponding[0]?.email?.trim() &&
      <p className={small}>{vi ? "Tác giả liên hệ chưa có email." : "The corresponding author has no email."}</p>}
    {visibility === "all" && missing.length > 0 && <p className={small}>{vi ? "Chưa có email của " : "No email for "}{missing.map(a => a.name).join(", ")}.</p>}
  </div>;
}
