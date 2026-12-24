import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, CircleCheck, CircleAlert, ChevronRight, Copy, ScanSearch, RefreshCw, Download, FileText, Users, BookOpen, History, Scale, ClipboardList, FileCheck2, Bot, GraduationCap } from "lucide-react";
import type { IntegrityAiDeclarationInput, IntegrityEthicsDeclarationInput, IntegrityRightsInput, IntegrityReadiness, IntegritySimilarityReportInput, IntegrityStoredRecord, IntegrityPolicyInput, IntegrityEvidenceState, IntegrityToolCheckRun } from "@trend/shared-types";
import { creditRoleMetadata, integrityAiCategories } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { manuscriptIntegrityApi as api } from "./manuscript-integrity.api";
import { manuscriptsApi, saveDownload } from "./manuscripts.api";
import { ManuscriptAttributionDialog } from "./components/manuscript-attribution-dialog";
import { canLeaveWorkspace, useUnsavedWorkspace } from "@/features/projects/components/workspace-common";

const tabs = ["Pre-submission review", "Declarations and checks", "Research ethics", "Similarity report", "Mentor agreements", "Citation audit", "AI disclosure", "Authorship and contributions", "Mentorship and rights", "Integrity history", "Check history", "Saved manuscript version", "Saved report", "Submission rules", "Review evidence"] as const;
type Tab = typeof tabs[number];
const panelSlugs: Record<Tab, string> = {
  "Pre-submission review": "overview",
  "Declarations and checks": "checks",
  "Research ethics": "ethics",
  "Similarity report": "similarity",
  "Mentor agreements": "mentors",
  "Citation audit": "citations",
  "AI disclosure": "ai",
  "Authorship and contributions": "authors",
  "Mentorship and rights": "rights",
  "Integrity history": "reports",
  "Check history": "history",
  "Saved manuscript version": "version",
  "Saved report": "saved-report",
  "Submission rules": "rules",
  "Review evidence": "evidence",
};
const slugToPanel = Object.fromEntries(Object.entries(panelSlugs).map(([panel, slug]) => [slug, panel as Tab])) as Record<string, Tab>;
function resolvePanel(raw: string | null): Tab {
  if (!raw) return tabs[0];
  if (raw === "Overview" || raw === "checks" || raw === "Declarations and checks") return tabs[0];
  return slugToPanel[raw] ?? tabs.find(label => label === raw) ?? tabs[0];
}
function formatSnapshotLabel(label: string, language: string): string {
  const locale = language === "vi" ? "vi-VN" : "en-US";
  return label.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, iso => {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(parsed);
  });
}
const isDetail = (panel: Tab) => panel !== "Pre-submission review" && panel !== "Integrity history";
const integrityLabelKey = (value: string) => `integrity.${value}`;
function readinessReason(reason: string, t: (key: string, values?: Record<string, string | number>) => string) {
  const messages = [
    "Select exactly one corresponding author in Manuscript Attribution.",
    "Each proposed author must review their display name, email and affiliation in Manuscript Attribution.",
    "Acknowledged contributors must confirm permission, or documented permission is required for people without an account.",
    "Save an ordered author list and CRediT contribution roles before internal submission.",
    "Manuscript LaTeX author list does not match declared attribution:",
  ];
  return messages.reduce((text, message) => text.replace(message, t(message)), t(reason))
    .replace(/(\d+) detected scope contributor\(s\) have not been reviewed as author, acknowledged contributor, or justified non-author\./g, (_, count: string) => t("Contributors awaiting a recorded authorship or acknowledgment decision: {{count}}.", { count }))
    .replace(/(\d+) proposed author\(s\) have not confirmed authorship and author order yet\./g, (_, count: string) => t("Proposed authors awaiting authorship and author-order confirmation: {{count}}.", { count }))
    .replace(/(\d+) unresolved contribution or attribution dispute\/clarification item\(s\) must be resolved before submission\./g, (_, count: string) => t("Contribution or attribution issues to resolve before submission: {{count}}.", { count }));
}
export const integrityStateColors: Record<IntegrityEvidenceState, string> = {
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  NEEDS_REVIEW: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  PENDING: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200",
  DISPUTED: "border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  UNAVAILABLE: "border-border bg-muted text-muted-foreground",
  STALE: "border-amber-300 bg-amber-50/90 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200",
};
const states = { VERIFIED: "Evidence reviewed", NEEDS_REVIEW: "Needs review", PENDING: "Pending confirmation", DISPUTED: "Disputed or restricted", UNAVAILABLE: "Evidence unavailable", STALE: "Re-evaluation needed" } as const;
function State({ state }: { state: IntegrityEvidenceState }) { const { t } = useI18n(); return <Badge variant="outline" className={integrityStateColors[state]}>{t(states[state])}</Badge>; }
const control = "w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
function Field({ label, value, onChange, required = false, maxLength = 3000 }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; maxLength?: number }) {
  const { t } = useI18n(); return <label className="block space-y-1.5 text-sm"><span className="font-medium">{t(label)}</span><textarea className={`${control} min-h-24`} value={value} onChange={event => onChange(event.target.value)} required={required} maxLength={maxLength} /></label>;
}
function Failure({ error }: { error: unknown }) {
  const { t } = useI18n(); const reason = (error as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message;
  return <p role="alert" className="text-sm text-destructive">{t(reason ?? "Integrity evidence could not be loaded or saved. Your input is retained.")}</p>;
}
// Keep validation with the form while its submit button stays in the visible footer.
const FormFooter = createContext<HTMLElement | null>(null);
function FormSubmit({ formId, disabled, children }: { formId: string; disabled: boolean; children: ReactNode }) {
  const footer = useContext(FormFooter);
  return footer ? createPortal(
    <Button form={formId} type="submit" size="sm" disabled={disabled}>{children}</Button>, footer,
  ) : null;
}

type Save = (input: unknown) => Promise<IntegrityStoredRecord>;
function Acknowledge({ record, save, permitted, busy, viewerId }: { record?: IntegrityStoredRecord; save: Save; permitted: boolean; busy: boolean; viewerId?: string }) {
  const { t } = useI18n(), user = useAuthStore(state => state.user?.id);
  const [confirmed, setConfirmed] = useState(false);
  if (!record || !permitted) return null;
  const did = record.acknowledgedBy.some(ack => ack.userId === (viewerId ?? user));
  return <div className="space-y-3 border-t pt-4"><p className="text-xs text-muted-foreground">{t("Author acknowledgments")}: {record.acknowledgedBy.length}</p>{did ? <p className="text-sm">{t("You acknowledged this declaration.")}</p> : <><label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} />{t("I reviewed this snapshot's declaration and accept responsibility for checking its accuracy, claims, citations, methods and conclusions.")}</label><Button disabled={!confirmed || busy} onClick={() => void save({ kind: "ACKNOWLEDGE", recordId: record.id, evidenceDigest: record.evidenceDigest, confirmed: true }).catch(() => {})}>{t("Acknowledge as myself")}</Button></>}</div>;
}
function buildAiDisclosureLatex(draft: IntegrityAiDeclarationInput): string {
  const escapeTex = (text: string) =>
    text
      .replace(/\\/g, "\\textbackslash{}")
      .replace(/([#$%&_{}])/g, "\\$1");
  const lines = [
    "\\section*{Declaration of Generative AI and AI-Assisted Technologies}",
    escapeTex(draft.disclosure.trim()),
  ];
  const tools = draft.externalUsage.filter(u => u.tool.trim() && u.purpose.trim());
  if (tools.length > 0) {
    lines.push(
      tools
        .map(u => {
          const scope = u.affectedSections?.trim() ? ` (${escapeTex(u.affectedSections.trim())})` : "";
          return `\\textit{${escapeTex(u.tool.trim())}}: ${escapeTex(u.purpose.trim())}${scope}.`;
        })
        .join(" "),
    );
  }
  return lines.join("\n\n");
}

function AiDeclarationForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const formId = useId();
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const record = view.records.AI_DECLARATION;
  const [draft, setDraft] = useState<IntegrityAiDeclarationInput>(() => record?.content as IntegrityAiDeclarationInput ?? { disclosure: "", venuePolicy: "", externalUsage: [] });
  const [dirty, setDirty] = useState(false); useUnsavedWorkspace(dirty);
  const [copiedMode, setCopiedMode] = useState<"latex" | "text" | null>(null);
  const [baseVersion, setBaseVersion] = useState(record?.version ?? 0);
  const change = (next: IntegrityAiDeclarationInput) => { setDraft(next); setDirty(true); };
  const key = useRef(crypto.randomUUID());
  const copyStatement = (mode: "latex" | "text") => {
    if (!navigator.clipboard || draft.disclosure.trim().length < 10) return;
    const text = mode === "latex"
      ? buildAiDisclosureLatex(draft)
      : [
          draft.disclosure.trim(),
          ...draft.externalUsage
            .filter(u => u.tool.trim() && u.purpose.trim())
            .map(u => `${u.tool.trim()}: ${u.purpose.trim()}${u.affectedSections?.trim() ? ` (${u.affectedSections.trim()})` : ""}.`),
        ].join("\n");
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode(null), 1800);
    });
  };
  return <form id={formId} className="space-y-5" onSubmit={event => { event.preventDefault(); void save({ kind: "AI_DECLARATION", clientKey: key.current, expectedVersion: baseVersion, content: { disclosure: draft.disclosure, venuePolicy: draft.venuePolicy, externalUsage: draft.externalUsage } }).then(row => { setBaseVersion(row.version); setDirty(false); key.current = crypto.randomUUID(); }).catch(() => {}); }}>
    {baseVersion !== (record?.version ?? 0) && <p role="status" className="text-sm text-amber-700">{t("A newer declaration exists. Your draft is kept; reload the current declaration before saving.")} <Button type="button" variant="ghost" size="sm" onClick={() => void canLeaveWorkspace().then(allowed => { if (allowed && record) { setDraft(record.content as IntegrityAiDeclarationInput); setBaseVersion(record.version); setDirty(false); key.current = crypto.randomUUID(); } })}>{t("Load current declaration")}</Button></p>}
    <fieldset disabled={busy || !view.permissions.canWrite} className="space-y-4">
      <Field label="AI disclosure wording" value={draft.disclosure} onChange={disclosure => change({ ...draft, disclosure })} required maxLength={5000} />
      <Field label="Venue or institutional AI policy" value={draft.venuePolicy} onChange={venuePolicy => change({ ...draft, venuePolicy })} maxLength={1000} />
      {draft.externalUsage.length > 0 && <h3 className="font-semibold">{t("External AI use (self-declared)")}</h3>}
      {draft.externalUsage.map((usage, index) => <div key={index} className="space-y-3 border-b pb-4">
        <label className="block space-y-1.5 text-sm"><span>{t("Tool name")}</span><input className={control} value={usage.tool} maxLength={120} required onChange={event => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, tool: event.target.value } : row) })} /></label>
        <label className="block space-y-1.5 text-sm"><span>{t("Assistance category")}</span><select className={control} value={usage.category} onChange={event => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, category: event.target.value as typeof usage.category } : row) })}>{integrityAiCategories.map(category => <option key={category} value={category}>{t(integrityLabelKey(category))}</option>)}</select></label>
        <Field label="Purpose of assistance" value={usage.purpose} onChange={purpose => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, purpose } : row) })} required maxLength={2000} />
        <Field label="Affected manuscript sections" value={usage.affectedSections} onChange={affectedSections => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, affectedSections } : row) })} maxLength={1000} />
        <Button type="button" variant="ghost" onClick={() => change({ ...draft, externalUsage: draft.externalUsage.filter((_, i) => i !== index) })}>{t("Remove declared tool")}</Button>
      </div>)}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={draft.externalUsage.length >= 30} onClick={() => change({ ...draft, externalUsage: [...draft.externalUsage, { tool: "", category: "OTHER", purpose: "", affectedSections: "" }] })}>{t("Declare external AI use")}</Button>
        {draft.disclosure.trim().length >= 10 && (
          <>
            <Button type="button" variant="outline" size="sm" onClick={() => copyStatement("latex")}>
              {copiedMode === "latex" ? <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
              {copiedMode === "latex"
                ? (isVi ? "Đã chép LaTeX" : "Copied LaTeX")
                : (isVi ? "Sao chép đoạn AI (LaTeX)" : "Copy LaTeX AI statement")}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => copyStatement("text")}>
              {copiedMode === "text" ? <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
              {copiedMode === "text"
                ? (isVi ? "Đã chép văn bản" : "Copied text")
                : (isVi ? "Sao chép văn bản" : "Copy plain text")}
            </Button>
          </>
        )}
      </div>
      <p className="max-w-prose text-xs leading-5 text-muted-foreground">{t("Not all external AI use can be detected. Pasted text is not evidence of AI use, and AI is never an author.")}</p>
      {view.permissions.canWrite && <FormSubmit formId={formId} disabled={busy || draft.disclosure.trim().length < 10}>{t("Save AI declaration for this snapshot")}</FormSubmit>}
    </fieldset>
  </form>;
}
function RightsForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const formId = useId();
  const { t } = useI18n(), record = view.records.RIGHTS_DECLARATION;
  const [draft, setDraft] = useState<IntegrityRightsInput>(() => record?.content as IntegrityRightsInput ?? { holders: [], basis: "UNDETERMINED", basisExplanation: "", institutionalArrangement: "", thirdPartyContent: "", restrictions: "", unresolvedQuestions: "", supportingReferences: [], prohibitsInternalSubmission: false });
  const [holders, setHolders] = useState(draft.holders.join("\n")), [references, setReferences] = useState(draft.supportingReferences.join("\n"));
  const [dirty, setDirty] = useState(false); useUnsavedWorkspace(dirty); const key = useRef(crypto.randomUUID());
  const [baseVersion, setBaseVersion] = useState(record?.version ?? 0);
  const change = (value: Partial<IntegrityRightsInput>) => { setDraft({ ...draft, ...value }); setDirty(true); };
  return <form id={formId} className="space-y-4" onSubmit={event => { event.preventDefault(); void save({ kind: "RIGHTS_DECLARATION", expectedVersion: baseVersion, clientKey: key.current, content: { ...draft, holders: holders.split("\n").map(s => s.trim()).filter(Boolean), supportingReferences: references.split("\n").map(s => s.trim()).filter(Boolean) } }).then(row => { setBaseVersion(row.version); setDirty(false); key.current = crypto.randomUUID(); }).catch(() => {}); }}>
    {baseVersion !== (record?.version ?? 0) && <p role="status" className="text-sm text-amber-700">{t("A newer declaration exists. Your draft is kept; reload the current declaration before saving.")} <Button type="button" variant="ghost" size="sm" onClick={() => void canLeaveWorkspace().then(allowed => { if (allowed && record) { const next = record.content as IntegrityRightsInput; setDraft(next); setHolders(next.holders.join("\n")); setReferences(next.supportingReferences.join("\n")); setBaseVersion(record.version); setDirty(false); key.current = crypto.randomUUID(); } })}>{t("Load current declaration")}</Button></p>}
    <fieldset disabled={busy || !view.permissions.canWrite || !view.permissions.canDeclareRights} className="space-y-4">
      <Field label="Claimed rights holders (one per line)" value={holders} onChange={value => { setHolders(value); setDirty(true); }} required maxLength={6000} />
      <label className="block space-y-1.5 text-sm"><span>{t("Basis of the rights claim")}</span><select className={control} value={draft.basis} onChange={event => change({ basis: event.target.value as typeof draft.basis })}>{["INDIVIDUAL_AUTHORS", "JOINT_CLAIM", "INSTITUTIONAL_AGREEMENT", "EMPLOYMENT", "LICENSE_OR_ASSIGNMENT", "UNDETERMINED"].map(basis => <option key={basis} value={basis}>{t(integrityLabelKey(basis))}</option>)}</select></label>
      <Field label="Explanation and basis" value={draft.basisExplanation} onChange={basisExplanation => change({ basisExplanation })} required />
      <Field label="Institutional or contractual arrangement" value={draft.institutionalArrangement} onChange={institutionalArrangement => change({ institutionalArrangement })} maxLength={2000} />
      <Field label="Third-party content and licenses" value={draft.thirdPartyContent} onChange={thirdPartyContent => change({ thirdPartyContent })} />
      <Field label="Sharing or publication restrictions" value={draft.restrictions} onChange={restrictions => change({ restrictions })} maxLength={2000} />
      <Field label="Unresolved ownership questions" value={draft.unresolvedQuestions} onChange={unresolvedQuestions => change({ unresolvedQuestions })} maxLength={2000} />
      <Field label="Supporting reference links (one per line)" value={references} onChange={value => { setReferences(value); setDirty(true); }} maxLength={10000} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={draft.prohibitsInternalSubmission} onChange={event => change({ prohibitsInternalSubmission: event.target.checked })} />{t("A documented restriction prohibits internal submission of this snapshot.")}</label>
      {view.permissions.canWrite && view.permissions.canDeclareRights && <FormSubmit formId={formId} disabled={busy || !holders.trim() || draft.basisExplanation.trim().length < 10}>{t("Save rights declaration")}</FormSubmit>}
    </fieldset>
  </form>;
}
function EthicsForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const formId = useId();
  const { language } = useI18n();
  const vi = language === "vi";
  const record = view.records.ETHICS_DECLARATION;
  const [draft, setDraft] = useState<IntegrityEthicsDeclarationInput>(() =>
    (record?.content as IntegrityEthicsDeclarationInput) ?? {
      status: "NOT_APPLICABLE",
      involvesHumanSubjects: false,
      involvesAnimals: false,
      involvesSensitiveData: false,
      committeeName: "",
      approvalReference: "",
      approvedAt: "",
      approvalScope: "",
      consentAndPrivacySummary: "",
      supportingReferences: [],
      notes: "",
    },
  );
  const [refsText, setRefsText] = useState(draft.supportingReferences.join("\n"));
  const [dirty, setDirty] = useState(false);
  useUnsavedWorkspace(dirty);
  const key = useRef(crypto.randomUUID());
  const [baseVersion, setBaseVersion] = useState(record?.version ?? 0);
  const change = (patch: Partial<IntegrityEthicsDeclarationInput>) => {
    setDraft(prev => ({ ...prev, ...patch }));
    setDirty(true);
  };

  return (
    <form id={formId}
      className="space-y-4"
      onSubmit={event => {
        event.preventDefault();
        void save({
          kind: "ETHICS_DECLARATION",
          clientKey: key.current,
          expectedVersion: baseVersion,
          content: {
            ...draft,
            supportingReferences: refsText.split("\n").map(s => s.trim()).filter(Boolean),
          },
        })
          .then(row => {
            setBaseVersion(row.version);
            setDirty(false);
            key.current = crypto.randomUUID();
          })
          .catch(() => {});
      }}
    >
      <fieldset disabled={busy || !view.permissions.canWrite} className="space-y-3.5">
        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">{vi ? "Trạng thái phê duyệt đạo đức nghiên cứu" : "Research ethics approval status"}</span>
          <select
            className={control}
            value={draft.status}
            onChange={e => change({ status: e.target.value as IntegrityEthicsDeclarationInput["status"] })}
          >
            <option value="NOT_APPLICABLE">{vi ? "Không áp dụng" : "Not applicable"}</option>
            <option value="EXEMPT">{vi ? "Được miễn trừ phê duyệt" : "Exempt"}</option>
            <option value="APPROVED">{vi ? "Đã được phê duyệt" : "Approved"}</option>
            <option value="PENDING">{vi ? "Đang chờ phê duyệt" : "Pending approval"}</option>
          </select>
        </label>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft.involvesHumanSubjects} onChange={e => change({ involvesHumanSubjects: e.target.checked })} />
            {vi ? "Có đối tượng con người / khảo sát" : "Involves human subjects"}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft.involvesAnimals} onChange={e => change({ involvesAnimals: e.target.checked })} />
            {vi ? "Có động vật thí nghiệm" : "Involves animals"}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={draft.involvesSensitiveData} onChange={e => change({ involvesSensitiveData: e.target.checked })} />
            {vi ? "Có dữ liệu cá nhân / nhạy cảm" : "Involves sensitive / personal data"}
          </label>
        </div>
        {(draft.status === "APPROVED" || draft.status === "EXEMPT" || draft.involvesHumanSubjects || draft.involvesAnimals || draft.involvesSensitiveData) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Đơn vị / Hội đồng phê duyệt" : "Approving board / committee"}</span>
              <input className={control} value={draft.committeeName} maxLength={300} onChange={e => change({ committeeName: e.target.value })} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Mã hồ sơ / Số phê duyệt" : "Approval reference ID"}</span>
              <input className={control} value={draft.approvalReference} maxLength={200} onChange={e => change({ approvalReference: e.target.value })} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Ngày phê duyệt" : "Approval date"}</span>
              <input type="date" className={control} value={draft.approvedAt} onChange={e => change({ approvedAt: e.target.value })} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Phạm vi phê duyệt" : "Approval scope"}</span>
              <input className={control} value={draft.approvalScope} maxLength={1500} onChange={e => change({ approvalScope: e.target.value })} />
            </label>
          </div>
        )}
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{vi ? "Tóm tắt đồng thuận & bảo vệ dữ liệu nhạy cảm" : "Consent & sensitive data handling summary"}</span>
          <textarea className={`${control} min-h-20`} value={draft.consentAndPrivacySummary} maxLength={3000} onChange={e => change({ consentAndPrivacySummary: e.target.value })} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">{vi ? "Liên kết tài liệu minh chứng (mỗi dòng 1 URL, không tải dữ liệu cá nhân)" : "Supporting evidence links (one URL per line)"}</span>
          <textarea className={`${control} min-h-16`} value={refsText} onChange={e => { setRefsText(e.target.value); setDirty(true); }} />
        </label>
        <p className="text-xs text-muted-foreground">
          {vi
            ? "Thông tin do nhóm khai báo dùng làm minh chứng để giảng viên rà soát; hệ thống không tự động xác thực pháp lý hay xác thực hội đồng đạo đức."
            : "Ethics records are human declarations for reviewer inspection; LumiGap does not automatically verify IRB approvals."}
        </p>
        {view.permissions.canWrite && <FormSubmit formId={formId} disabled={busy}>{vi ? "Lưu khai báo" : "Save ethics declaration"}</FormSubmit>}
      </fieldset>
    </form>
  );
}

function SimilarityReportForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const formId = useId();
  const { language } = useI18n();
  const vi = language === "vi";
  const record = view.records.SIMILARITY_REPORT;
  const [draft, setDraft] = useState<IntegritySimilarityReportInput>(() =>
    (record?.content as IntegritySimilarityReportInput) ?? {
      toolName: "Turnitin",
      similarityPercent: 0,
      checkedAt: new Date().toISOString().slice(0, 10),
      snapshotVersionChecked: view.snapshotVersion,
      provenance: "USER_DECLARED",
      reportId: "",
      reportUrl: "",
      attachmentReference: "",
      exclusionSettings: "",
      notes: "",
    },
  );
  const [dirty, setDirty] = useState(false);
  useUnsavedWorkspace(dirty);
  const key = useRef(crypto.randomUUID());
  const [baseVersion, setBaseVersion] = useState(record?.version ?? 0);
  const change = (patch: Partial<IntegritySimilarityReportInput>) => {
    setDraft(prev => ({ ...prev, ...patch }));
    setDirty(true);
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p>{vi ? "Nhập kết quả từ Turnitin, iThenticate hoặc công cụ bạn đã dùng." : "Enter results from Turnitin, iThenticate or another tool."}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {vi
              ? "Tỷ lệ tương đồng không đồng nghĩa với tỷ lệ đạo văn và không dùng để kết luận vi phạm tự động."
              : "Similarity percentage is not a plagiarism percentage and never triggers automatic misconduct findings."}
          </p>
        </div>
        {view.similarityReport && (
          <Badge variant="outline" className={view.similarityReport.matchesCurrentSnapshot ? integrityStateColors.NEEDS_REVIEW : integrityStateColors.STALE}>
            {view.similarityReport.toolName} · {view.similarityReport.similarityPercent}% · {view.similarityReport.provenance}
          </Badge>
        )}
      </div>
      {view.similarityReport && !view.similarityReport.matchesCurrentSnapshot && (
        <p role="status" className="rounded-md border border-amber-300 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200">
          {vi
            ? `Báo cáo hiện lưu thuộc phiên bản v${view.similarityReport.snapshotVersionChecked}, không khớp với bản chụp hiện tại v${view.snapshotVersion}. Không dùng báo cáo cũ làm kết quả cho phiên bản mới.`
            : `Stored report was run on snapshot v${view.similarityReport.snapshotVersionChecked}, not current v${view.snapshotVersion}. Do not reuse older reports as current.`}
        </p>
      )}
      <form id={formId}
        className="space-y-3.5"
        onSubmit={event => {
          event.preventDefault();
          const provenance = draft.reportUrl?.trim() || draft.attachmentReference?.trim()
            ? (draft.provenance === "HUMAN_VERIFIED" ? "HUMAN_VERIFIED" : "DOCUMENT_ATTACHED")
            : (draft.provenance === "HUMAN_VERIFIED" ? "HUMAN_VERIFIED" : "USER_DECLARED");
          void save({
            kind: "SIMILARITY_REPORT",
            clientKey: key.current,
            expectedVersion: baseVersion,
            content: {
              ...draft,
              provenance,
              reportUrl: draft.reportUrl?.trim() || undefined,
              reportId: draft.reportId?.trim() || undefined,
              attachmentReference: draft.attachmentReference?.trim() || undefined,
              exclusionSettings: draft.exclusionSettings?.trim() || undefined,
              notes: draft.notes?.trim() || undefined,
            },
          })
            .then(row => {
              setBaseVersion(row.version);
              setDirty(false);
              key.current = crypto.randomUUID();
            })
            .catch(() => {});
        }}
      >
        <fieldset disabled={busy || !view.permissions.canWrite} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Công cụ kiểm tra" : "Tool"}</span>
              <select className={control} value={draft.toolName} onChange={e => change({ toolName: e.target.value as IntegritySimilarityReportInput["toolName"] })}>
                <option value="Turnitin">Turnitin</option>
                <option value="iThenticate">iThenticate</option>
                <option value="Other">{vi ? "Khác" : "Other"}</option>
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Tỷ lệ tương đồng (%)" : "Similarity (%)"}</span>
              <input type="number" min={0} max={100} step={0.1} required className={control} value={draft.similarityPercent} onChange={e => change({ similarityPercent: Number(e.target.value) })} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Ngày kiểm tra" : "Checked date"}</span>
              <input type="date" required className={control} value={draft.checkedAt} onChange={e => change({ checkedAt: e.target.value })} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Phiên bản bản thảo" : "Snapshot version"}</span>
              <input type="number" min={1} required className={control} value={draft.snapshotVersionChecked} onChange={e => change({ snapshotVersionChecked: Number(e.target.value) })} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Mã báo cáo / Tham chiếu PDF (tuỳ chọn)" : "Report ID / PDF reference (optional)"}</span>
              <input className={control} value={draft.reportId ?? ""} maxLength={200} onChange={e => change({ reportId: e.target.value })} placeholder="TRN-2026-..." />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">{vi ? "Đường dẫn báo cáo (tuỳ chọn)" : "Report URL (optional)"}</span>
              <input type="url" className={control} value={draft.reportUrl ?? ""} maxLength={1000} onChange={e => change({ reportUrl: e.target.value })} placeholder="https://..." />
            </label>
          </div>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">{vi ? "Cấu hình loại trừ & ghi chú giải trình (tuỳ chọn)" : "Exclusion settings & review notes (optional)"}</span>
            <input className={control} value={draft.exclusionSettings ?? ""} maxLength={1000} onChange={e => change({ exclusionSettings: e.target.value })} placeholder={vi ? "VD: Loại trừ tài liệu tham khảo, trích dẫn trực tiếp..." : "e.g., Excluded bibliography, quoted text..."} />
          </label>
          {view.permissions.canWrite && <FormSubmit formId={formId} disabled={busy}>{vi ? "Lưu báo cáo" : "Save report"}</FormSubmit>}
        </fieldset>
      </form>
    </section>
  );
}

const findingPriority = { BLOCKER: 0, WARNING: 1, INFO: 2 };
const findingSeverityTone = {
  BLOCKER: "text-destructive",
  WARNING: "text-amber-700 dark:text-amber-400",
  INFO: "text-muted-foreground",
} as const;

type TranslateFn = (key: string, values?: Record<string, string | number>) => string;

function translateFindingTitle(finding: IntegrityToolCheckRun["findings"][number], t: TranslateFn): string {
  const citation = finding.checker === "CITATION_CHECKER" || finding.checker === "SCREENING_INTEGRITY";
  const titleKey = integrityLabelKey(finding.code);
  if (citation && t(titleKey) !== titleKey) return t(titleKey);

  const missingProv = finding.title.match(/^Missing version\/origin provenance on (dataset|code|experiment|output) "(.+)"$/i);
  if (missingProv) {
    const rawKind = missingProv[1]!.toLowerCase();
    const kindKey = rawKind === "output" ? "research output" : rawKind;
    return t("Missing version or origin provenance on {{kind}} “{{title}}”", { kind: t(kindKey), title: missingProv[2]! });
  }
  const updatedAfter = finding.title.match(/^Research output "(.+)" updated after manuscript snapshot$/);
  if (updatedAfter) {
    return t("Research output “{{title}}” was updated after this snapshot", { title: updatedAfter[1]! });
  }
  const omitted = finding.title.match(/^(\d+) contributor\(s\) not listed as authors or acknowledged$/);
  if (omitted) {
    return t("{{count}} contributor(s) not listed as authors or acknowledged", { count: omitted[1]! });
  }
  const simMismatch = finding.title.match(/^Similarity report is from snapshot v(\d+), not current v(\d+)$/);
  if (simMismatch) {
    return t("Similarity report is from v{{checked}}, not current v{{current}}", { checked: simMismatch[1]!, current: simMismatch[2]! });
  }
  const simPending = finding.title.match(/^(.+) report \(([\d.]+)%\) is (?:user-declared|document-attached) — pending human verification$/);
  if (simPending) {
    return t("{{tool}} report ({{percent}}%) is pending human verification", { tool: simPending[1]!, percent: simPending[2]! });
  }
  return t(finding.title);
}

function translateFindingDescription(description: string, t: TranslateFn): string {
  const noProv = description.match(/^Research output "(.+)" has no immutable commit SHA, release tag, DOI, or file checksum recorded\.$/);
  if (noProv) {
    return t("Research output “{{title}}” has no version tag, commit SHA, DOI, or file checksum recorded.", { title: noProv[1]! });
  }
  return readinessReason(description, t);
}

function findingDestination(finding: IntegrityToolCheckRun["findings"][number]): { panel?: Tab; label: string; outcomesLink?: boolean } | null {
  switch (finding.checker) {
    case "AUTHORSHIP_CHECKER":
      return { panel: "Authorship and contributions", label: "Review authors" };
    case "AI_DISCLOSURE":
      return { panel: "AI disclosure", label: "Review AI disclosure" };
    case "CITATION_CHECKER":
    case "REFERENCE_VALIDATOR":
    case "RETRACTION_CHECKER":
    case "SCREENING_INTEGRITY":
      return { panel: "Citation audit", label: "Review citations" };
    case "EXTERNAL_SIMILARITY":
      return { panel: "Similarity report", label: "View similarity report" };
    case "ETHICS_CONFIDENTIALITY":
      return finding.code === "RIGHTS_PROHIBIT_SUBMISSION"
        ? { panel: "Mentorship and rights", label: "Review rights" }
        : { panel: "Research ethics", label: "Review research ethics" };
    case "DATA_PROVENANCE":
      return { outcomesLink: true, label: "Open Research Outcomes" };
    default:
      return null;
  }
}

type GroupedFinding = {
  key: string;
  primary: IntegrityToolCheckRun["findings"][number];
  descriptions: string[];
};

function groupToolFindings(findings: IntegrityToolCheckRun["findings"]): GroupedFinding[] {
  const sorted = [...findings].sort((a, b) => findingPriority[a.severity] - findingPriority[b.severity]);
  const groups = new Map<string, GroupedFinding>();
  for (const finding of sorted) {
    const key = `${finding.checker}:${finding.code}:${finding.severity}:${finding.title}:${finding.locator ?? ""}`;
    const existing = groups.get(key);
    if (existing) {
      if (finding.description && !existing.descriptions.includes(finding.description)) {
        existing.descriptions.push(finding.description);
      }
    } else {
      groups.set(key, {
        key,
        primary: finding,
        descriptions: finding.description ? [finding.description] : [],
      });
    }
  }
  return [...groups.values()];
}

function ToolCheckSummaryPanel({ run, busy, canWrite, onRun, openPanel, projectId }: {
  run?: IntegrityToolCheckRun | null; busy: boolean; canWrite: boolean; onRun: () => void; openPanel: OpenPanel; projectId: string;
}) {
  const { t, language } = useI18n();
  const [resultsOpen, setResultsOpen] = useState(false);
  const active = busy || run?.executionStatus === "RUNNING" || run?.executionStatus === "QUEUED";
  const notRunCount = (run?.checkers ?? []).filter(checker => checker.executionStatus === "NOT_RUN").length;
  const groupedFindings = run ? groupToolFindings(run.findings) : [];
  const priorityCount = run
    ? (groupedFindings.length > 0
        ? groupedFindings.filter(item => item.primary.severity === "BLOCKER").length
        : run.coverage.blockerFindings)
    : 0;
  return (
    <section className="flex flex-col gap-3 border-t py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ScanSearch className="size-4 text-muted-foreground" aria-hidden />
          {t("Technical checks (optional)")}
        </h2>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          {t("Check references and missing declarations. These checks do not replace a reviewer's assessment.")}
        </p>
        {run && (
          <div role="status" className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
            <span>
              {t(integrityLabelKey(run.executionStatus))} · {t("{{completed}} of {{total}} checks completed", { completed: run.coverage.completedChecks, total: run.coverage.totalChecks })}
              {notRunCount > 0 && <span className="text-muted-foreground"> ({t("{{count}} not applicable", { count: notRunCount })})</span>}
            </span>
            {priorityCount > 0 && <span className="font-medium">{t("Priority findings: {{count}}", { count: priorityCount })}</span>}
            <Dialog open={resultsOpen} onOpenChange={setResultsOpen}>
              <DialogTrigger asChild>
                <Button variant="link" size="sm" className="h-auto whitespace-normal p-0 text-left">
                  {t("View results ({{count}} findings)", { count: groupedFindings.length })}
                </Button>
              </DialogTrigger>
              <DialogContent data-no-i18n className="max-w-2xl grid-cols-1 [overflow-wrap:anywhere]" closeLabel={t("Close")}>
                <DialogHeader>
                  <DialogTitle>{t("Technical check results")}</DialogTitle>
                  <DialogDescription>
                    v{run.snapshotVersion} · {new Date(run.checkedAt).toLocaleString(language === "vi" ? "vi-VN" : "en-US")} · {t(integrityLabelKey(run.executionStatus))}
                  </DialogDescription>
                </DialogHeader>
                <p className="text-sm text-muted-foreground">{t("Only required items on the overview determine whether you can submit.")}</p>
                {groupedFindings.length === 0 && <p className="text-sm text-muted-foreground">{t("No findings in the checks that ran.")}</p>}
                <ul className="min-w-0 divide-y">
                  {groupedFindings.map(({ key, primary: finding, descriptions }) => {
                    const title = translateFindingTitle(finding, t);
                    const action = findingDestination(finding);
                    return (
                      <li key={key} className="space-y-1.5 py-3.5 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`text-xs font-medium ${findingSeverityTone[finding.severity]}`}>{t(integrityLabelKey(finding.severity))}</span>
                          {action && (
                            action.outcomesLink ? (
                              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-primary" asChild>
                                <Link to={`/projects/${encodeURIComponent(projectId)}?tab=outcomes`}>{t(action.label)}<ArrowRight className="ml-1 size-3.5" aria-hidden /></Link>
                              </Button>
                            ) : action.panel ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs text-primary"
                                onClick={() => { setResultsOpen(false); openPanel(action.panel!); }}
                              >
                                {t(action.label)}<ArrowRight className="ml-1 size-3.5" aria-hidden />
                              </Button>
                            ) : null
                          )}
                        </div>
                        <h3 className="font-semibold text-foreground">{title}</h3>
                        {finding.locator && <p className="text-xs text-muted-foreground">{finding.locator}</p>}
                        {descriptions.length === 1 ? (
                          <p className="leading-6 text-foreground-2">{translateFindingDescription(descriptions[0]!, t)}</p>
                        ) : descriptions.length > 1 ? (
                          <ul className="list-disc space-y-1 pl-5 leading-6 text-foreground-2">
                            {descriptions.map((desc, idx) => (
                              <li key={idx}>{translateFindingDescription(desc, t)}</li>
                            ))}
                          </ul>
                        ) : null}
                        {finding.recommendedAction && (
                          <p className="text-xs leading-5 text-muted-foreground">{t(finding.recommendedAction)}</p>
                        )}
                        <details className="text-xs leading-5 text-muted-foreground">
                          <summary className="cursor-pointer">{t("Technical details")}</summary>
                          <p>{finding.sourceProvider} · {finding.criterionKey}</p>
                        </details>
                      </li>
                    );
                  })}
                </ul>
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold">{t("Checks performed")}</summary>
                  <ul className="mt-2 divide-y">
                    {run.checkers.map(checker => (
                      <li key={checker.checkerId} className="space-y-1 py-2">
                        <p className="font-medium">{t(integrityLabelKey(checker.checkerId))} · {t(integrityLabelKey(checker.executionStatus))}</p>
                        <p className="text-xs leading-5 text-muted-foreground">{t(checker.summary)}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>
      {canWrite && <Button variant="outline" size="sm" className="shrink-0 self-start sm:self-center" disabled={active} onClick={onRun}>
        {t(active ? "Checking…" : run ? "Run checks again" : "Run technical checks")}
      </Button>}
    </section>
  );
}

function PolicyForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const formId = useId();
  const { t } = useI18n(), [draft, setDraft] = useState<IntegrityPolicyInput>({ ...view.policy, reason: "" }), key = useRef(crypto.randomUUID());
  const [baseVersion, setBaseVersion] = useState(view.records.POLICY?.version ?? 0), [dirty, setDirty] = useState(false); useUnsavedWorkspace(dirty);
  return <form id={formId} className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void save({ kind: "POLICY", clientKey: key.current, expectedVersion: baseVersion, content: draft }).then(row => { setBaseVersion(row.version); setDirty(false); key.current = crypto.randomUUID(); }).catch(() => {}); }}>{baseVersion !== (view.records.POLICY?.version ?? 0) && <p role="status" className="text-sm text-amber-700">{t("A newer declaration exists. Your draft is kept; reload the current declaration before saving.")} <Button type="button" variant="ghost" onClick={() => void canLeaveWorkspace().then(allowed => { if (allowed) { setDraft({ ...view.policy, reason: "" }); setBaseVersion(view.records.POLICY?.version ?? 0); setDirty(false); key.current = crypto.randomUUID(); } })}>{t("Load current declaration")}</Button></p>}<fieldset disabled={busy || !view.permissions.canManagePolicy || !view.permissions.canWrite} className="space-y-3">
    {([['requireAiAcknowledgement', 'Require every author to acknowledge AI use'], ['requireRightsAcknowledgement', 'Require every author to acknowledge rights declarations'], ['requireCitationAudit', 'Require current citation analysis'], ['requireCurrentSnapshot', 'Require snapshot to match the working manuscript']] as const).map(([field, label]) => <label key={field} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={draft[field]} onChange={event => { setDraft({ ...draft, [field]: event.target.checked }); setDirty(true); }} />{t(label)}</label>)}
    {view.permissions.canManagePolicy && view.permissions.canWrite && <Field label="Reason for policy change" value={draft.reason} onChange={reason => { setDraft({ ...draft, reason }); setDirty(true); }} required maxLength={1000} />}
    <p className="text-xs text-muted-foreground">{t("Authorship consent and authorization always remain mandatory. This policy cannot override them.")}</p>{view.permissions.canManagePolicy && view.permissions.canWrite && <FormSubmit formId={formId} disabled={busy || draft.reason.trim().length < 5}>{t("Save snapshot policy")}</FormSubmit>}</fieldset></form>;
}
const checkSections = [
  { area: "AUTHORSHIP", panel: "Authorship and contributions", label: "Authorship and contributions", icon: Users, action: "Review authors" },
  { area: "CITATIONS", panel: "Citation audit", label: "Citation audit", icon: BookOpen, action: "Review citations" },
  { area: "AI", panel: "AI disclosure", label: "AI disclosure", icon: Bot, action: "Review AI disclosure" },
  { area: "RIGHTS", panel: "Mentorship and rights", label: "Manuscript rights declaration", icon: Scale, action: "Review rights" },
  { area: "ETHICS", panel: "Research ethics", label: "Research ethics & sensitive data", icon: ClipboardList, action: "Review research ethics" },
  { area: "SIMILARITY", panel: "Similarity report", label: "Similarity report", icon: FileCheck2, action: "View similarity report" },
  { area: "MENTORSHIP", panel: "Mentor agreements", label: "Mentor agreements", icon: GraduationCap, action: "View mentor agreements" },
] as const;

type OpenPanel = (panel: Tab) => void;

function SubmissionOverview({ view, openPanel, refresh }: {
  view: IntegrityReadiness; openPanel: OpenPanel; refresh: () => void;
}) {
  const { t } = useI18n();
  const canWrite = view.permissions.canWrite;
  const readOnlyVersion = !canWrite && view.checks.find(check => check.area === "SNAPSHOT" && check.blocking);
  const blockers = view.checks.filter(check => check.blocking && check !== readOnlyVersion);
  const ready = view.maySubmit;
  const submitted = view.authorship.officialSubmissionId;
  const StatusIcon = ready ? CircleCheck : CircleAlert;
  const authors = (label: string, primary: boolean) => (
    <ManuscriptAttributionDialog
      projectId={view.projectId} manuscriptId={view.manuscriptId} snapshotId={view.snapshotId}
      snapshotLabel={view.authorship.snapshotLabel} sourceVersion={view.snapshotVersion} canWrite={canWrite}
      onClose={refresh}
      trigger={<Button variant={primary ? "default" : "outline"} size="sm">{t(label)}<ArrowRight aria-hidden /></Button>}
    />
  );
  return (
    <div className="space-y-6">
      <section aria-labelledby="submission-status" className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div className="flex items-start gap-3" role="status">
            <StatusIcon className={`mt-0.5 size-5 shrink-0 ${ready ? "text-success" : "text-warning"}`} aria-hidden />
            <div className="space-y-1">
              <h2 id="submission-status" className="font-display text-lg font-semibold leading-6">
                {t(ready ? "This version is eligible for internal submission" : "Not ready for internal submission")}
              </h2>
              <p className="text-sm leading-6 text-muted-foreground">
                {ready && submitted ? t("This version has already been sent for review.")
                  : ready ? t("This version meets the integrity requirements. It has not been submitted by this check.")
                  : !canWrite ? t("You can only view this version. Contact the project owner about submitting it.")
                  : t("Required items remaining for this version: {{count}}.", { count: blockers.length })}
              </p>
            </div>
          </div>
          {readOnlyVersion ? (
            <Button variant="outline" asChild size="sm"><Link to={readOnlyVersion.href}>{t("Open manuscript")}<ArrowRight aria-hidden /></Link></Button>
          ) : ready && submitted ? (
            <Button asChild size="sm"><Link to={`/submissions/${encodeURIComponent(submitted)}`}>{t("Open submitted version")}<ArrowRight aria-hidden /></Link></Button>
          ) : ready && canWrite && authors("View author list", true)}
        </div>
        {blockers.length > 0 && (
          <ol className="divide-y border-t">
            {blockers.map((check, index) => {
              const section = checkSections.find(item => item.area === check.area);
              const Icon = section?.icon ?? FileText;
              const primary = canWrite && index === 0;
              const label = section?.label ?? integrityLabelKey(check.area);
              const action = canWrite && section ? section.action : "View details";
              return (
                <li key={check.area} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5">
                  <div className="flex min-w-0 gap-3">
                    <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold">{t(label)}</h3>
                      <p className="max-w-prose text-sm leading-6 text-foreground-2">{readinessReason(check.reason, t)}</p>
                    </div>
                  </div>
                  <div className="ml-8 min-w-0 sm:ml-0 sm:shrink-0 [&_button]:h-auto [&_button]:min-h-10 [&_button]:whitespace-normal sm:[&_button]:min-h-8">
                    {check.area === "AUTHORSHIP" ? authors(canWrite ? "Review authors" : "View author list", primary)
                      : section ? <Button variant={primary ? "default" : "outline"} size="sm" onClick={() => openPanel(section.panel)}>{t(action)}<ArrowRight aria-hidden /></Button>
                      : <Button variant={primary ? "default" : "outline"} size="sm" asChild><Link to={check.href}>{t(check.area === "SNAPSHOT" ? "Open manuscript" : "View details")}<ArrowRight aria-hidden /></Link></Button>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
      {view.adoptedEvidence?.some(item => item.stale) && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm">
          {t("Some evidence used in this version has changed.")}
          <Button size="sm" variant="link" className="p-0" onClick={() => openPanel("Review evidence")}>{t("Review evidence")}</Button>
        </p>
      )}
    </div>
  );
}

function checkLabel(view: IntegrityReadiness, area: IntegrityReadiness["checks"][number]["area"]) {
  const check = view.checks.find(item => item.area === area);
  if (check?.blocking) return "Required before submission";
  if (area === "SNAPSHOT") return view.currentSnapshot ? "Matches the draft" : "Draft has changed";
  if (area === "CASES") return view.cases.length ? "Open issues" : "View activity";
  if (area === "MENTORSHIP") return view.mentors.length ? "View mentors" : "No mentor recorded";
  if (area === "AI" && !view.records.AI_DECLARATION) return "Not declared";
  if (area === "RIGHTS" && !view.records.RIGHTS_DECLARATION) return "Not declared";
  if (area === "CITATIONS" && !view.citations && check?.state !== "VERIFIED") return "Not checked";
  if (!check) return "Not provided";
  if (check.state === "VERIFIED") {
    if (area === "CITATIONS") return "Checked";
    if (area === "ETHICS") return "Declared";
    return "Confirmed";
  }
  return states[check.state];
}

const coreDirectoryAreas = new Set<string>(["AUTHORSHIP", "CITATIONS", "AI"]);

function CheckDirectory({ view, openPanel }: { view: IntegrityReadiness; openPanel: OpenPanel }) {
  const { t } = useI18n();
  const allRows = [
    ...checkSections,
    { area: "CASES", label: "Check history", panel: "Check history", icon: History },
    { area: "SNAPSHOT", label: "Saved manuscript version", panel: "Saved manuscript version", icon: FileText },
  ] as const;
  const required = new Set(view.checks.filter(item => item.blocking).map(item => item.area));
  const coreRows = allRows.filter(row => coreDirectoryAreas.has(row.area) || required.has(row.area));

  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t("Select an item to view or update it. Only required items must be completed before submission.")}
      </p>
      <ul className="divide-y rounded-lg border bg-card">
        {[...coreRows].sort((a, b) => Number(required.has(b.area)) - Number(required.has(a.area))).map(({ area, label, panel, icon: Icon }) => (
          <li key={area}>
            <button type="button" aria-haspopup="dialog" onClick={() => openPanel(panel)}
              className="flex w-full items-center gap-3 rounded-md px-4 py-3.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-medium">{t(label)}</span>
                <span className={`text-[13px] ${required.has(area) ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                  {t(checkLabel(view, area))}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function recordedTime(at: string, language: string) {
  return new Date(at).toLocaleString(language === "vi" ? "vi-VN" : "en-US", { dateStyle: "short", timeStyle: "medium" });
}

function CheckHistory({ view }: { view: IntegrityReadiness }) {
  const { t, language } = useI18n();
  const [showAll, setShowAll] = useState(false);
  // The API returns the most recent 200 events, newest first. A record's
  // version counts saves of that kind, independently of the manuscript.
  const latest = view.history.filter((event, index, events) => events.findIndex(item => item.kind === event.kind) === index);
  return <div className="space-y-4">
    {view.history.length === 0 ? <p>{t("No checks or declarations have been saved yet.")}</p> : <>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold">{t(showAll ? "Recent activity" : "Last activity by item")}</h3>
        {latest.length < view.history.length && <Button size="sm" variant="link" className="px-0" onClick={() => setShowAll(!showAll)}>
          {t(showAll ? "Show latest only" : "View each save")}
        </Button>}
      </div>
      <ul className="divide-y">
        {(showAll ? view.history : latest).map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
          <span>{t(integrityLabelKey(item.kind))}</span>
          <time className="text-[13px] tabular-nums text-muted-foreground" dateTime={item.createdAt}>{recordedTime(item.createdAt, language)}</time>
        </li>)}
      </ul>
    </>}
    {view.cases.map(item => <p key={item.id}>{t(integrityLabelKey(item.kind))} · {t(item.status)}</p>)}
    <Link to={`/projects/${view.projectId}?tab=settings`} className="block text-primary underline">{t("Open integrity cases and security history")}</Link>
  </div>;
}

function ReportSummary({ record }: { record: IntegrityStoredRecord }) {
  const { t, language } = useI18n();
  const content = record.content as Partial<Pick<IntegrityReadiness, "checks" | "maySubmit">> | null;
  const checks = Array.isArray(content?.checks) ? content.checks : [];
  return <div className="space-y-4">
    <p className="text-muted-foreground">{t("Results recorded on {{date}}", { date: recordedTime(record.createdAt, language) })}</p>
    {typeof content?.maySubmit === "boolean" && <p className="font-semibold">{t(content.maySubmit ? "Eligible at the time of the report" : "Not eligible at the time of the report")}</p>}
    <ul className="divide-y">
      {checks.map(check => <li key={check.area} className="flex flex-wrap justify-between gap-2 py-3">
        <span>{t(checkSections.find(section => section.area === check.area)?.label ?? integrityLabelKey(check.area))}</span>
        <span className={check.blocking ? "font-medium text-destructive" : "text-muted-foreground"}>{t(check.blocking ? "Required before submission" : check.state === "VERIFIED" ? "Completed" : states[check.state])}</span>
        {check.blocking && <p className="basis-full text-foreground-2">{readinessReason(check.reason, t)}</p>}
      </li>)}
    </ul>
    <p className="text-xs leading-5 text-muted-foreground">{t("The report records this snapshot and evaluated evidence. It is an accountability record, not a certificate.")}</p>
  </div>;
}

function Reports({ view, openPanel, busy, save }: { view: IntegrityReadiness; openPanel: OpenPanel; busy: boolean; save: Save }) {
  const { t, language } = useI18n();
  const [exportError, setExportError] = useState<unknown>();
  const [downloading, setDownloading] = useState(false);
  const record = view.records.READINESS_REPORT;
  const stale = record && record.evidenceDigest !== view.evidenceDigest;
  const download = async () => {
    if (!record || !view.permissions.canExport || downloading) return;
    setExportError(undefined);
    setDownloading(true);
    try {
      const file = await api.export(view.projectId, view.manuscriptId, view.snapshotId, record.id);
      saveDownload(file, `lumigap-integrity-v${view.snapshotVersion}-report-${record.version}.json`);
    } catch (error) {
      setExportError(error);
    } finally {
      setDownloading(false);
    }
  };
  return <section className="space-y-4">
    <div className="space-y-4 rounded-lg border bg-card p-4 sm:p-5">
      <div className="space-y-1.5">
        <h2 className="font-display text-lg font-semibold">{t("Report for manuscript v{{version}}", { version: view.snapshotVersion })}</h2>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          {record ? t("Last saved on {{date}}", { date: recordedTime(record.createdAt, language) })
            : t("Save a copy of the checks and declarations for your team. You can submit without creating a report.")}
        </p>
        {stale && <p role="status" className="text-sm leading-6">{t("The checks or declarations have changed since this report was saved.")}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {view.permissions.canWrite && (!record || stale) && <Button size="sm" disabled={busy}
          onClick={() => void save({ kind: "READINESS_REPORT", clientKey: crypto.randomUUID() }).catch(() => {})}>
          {t(record ? "Update report" : "Generate integrity report")}
        </Button>}
        {record && <>
          <Button size="sm" variant={stale && view.permissions.canWrite ? "outline" : "default"} aria-haspopup="dialog" onClick={() => openPanel("Saved report")}>
            {t("View saved report")}
          </Button>
          <Button size="sm" variant="outline" disabled={downloading || !view.permissions.canExport} onClick={() => void download()}>
            <Download aria-hidden />{t("Download JSON")}
          </Button>
        </>}
      </div>
      {Boolean(exportError) && <Failure error={exportError} />}
    </div>
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => openPanel("Check history")}><History aria-hidden />{t("View check history")}</Button>
      {view.permissions.canManagePolicy && <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => openPanel("Submission rules")}><ClipboardList aria-hidden />{t("Submission rules")}</Button>}
      {Boolean(view.adoptedEvidence?.length) && <Button variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => openPanel("Review evidence")}><BookOpen aria-hidden />{t("Review evidence")}</Button>}
    </div>
  </section>;
}

function SnapshotWorkspace({ projectId, manuscriptId, snapshotId }: { projectId: string; manuscriptId: string; snapshotId: string }) {
  const { t, language } = useI18n(), user = useAuthStore(state => state.user?.id), cache = useQueryClient();
  const [params, setParams] = useSearchParams(), [findingLimit, setFindingLimit] = useState(20); const tab: Tab = resolvePanel(params.get("panel"));
  const key = ["manuscript-integrity", user, projectId, manuscriptId, snapshotId];
  const query = useQuery({ queryKey: key, queryFn: () => api.overview(projectId, manuscriptId, snapshotId), retry: false, refetchInterval: 30000 });
  const mutation = useMutation({ mutationFn: (input: unknown) => api.command(projectId, manuscriptId, snapshotId, input), onSuccess: async () => { await cache.invalidateQueries({ queryKey: key }); } });
  const save = mutation.mutateAsync;
  const origin = useRef<Tab>(["Submission rules", "Saved report", "Review evidence"].includes(tab) ? "Integrity history" : "Pre-submission review");
  const trigger = useRef<HTMLElement | null>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const closing = useRef(false);
  const [reviewingAuthors, setReviewingAuthors] = useState(
    () => tab === "Authorship and contributions" && params.get("openReview") === "1",
  );
  useEffect(() => {
    if (tab === "Authorship and contributions" && params.get("openReview") === "1") {
      setReviewingAuthors(true);
    }
  }, [tab, params]);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  if (query.isLoading) return <Skeleton className="h-80" />;
  if (!query.data) return <div className="space-y-3"><Failure error={query.error} /><Button variant="outline" onClick={() => void query.refetch()}>{t("Try again")}</Button></div>;
  const view = query.data, record = view.records.READINESS_REPORT;
  const openPanel = async (panel: Tab) => {
    if (panel === tab || mutation.isPending || !await canLeaveWorkspace()) return;
    const next = new URLSearchParams(params);
    next.set("snapshot", snapshotId);
    next.set("panel", panelSlugs[panel]);
    const openingDialog = isDetail(panel);
    if (openingDialog) {
      origin.current = page;
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    mutation.reset();
    setFindingLimit(20);
    setReviewingAuthors(false);
    setParams(next, { replace: openingDialog || modal, preventScrollReset: true });
  };
  const currentSection = checkSections.find(item => item.panel === tab);
  const sectionCheck = view.checks.find(item => item.area === currentSection?.area);
  const modal = isDetail(tab);
  const page = modal ? origin.current : tab;
  const closeDialog = async () => {
    if (closing.current || mutation.isPending) return;
    closing.current = true;
    try {
      await openPanel(page);
      if (reviewingAuthors) void query.refetch();
    } finally {
      closing.current = false;
    }
  };
  const navigation = [
    ["Pre-submission review", "Pre-submission review", "Review"],
    ["Integrity history", "Reports and history", "Reports"],
  ] as const;
  return <div className="space-y-5 [overflow-wrap:anywhere]">
    <div className="flex items-center justify-between gap-1 border-b">
      <nav aria-label={t("Research integrity sections")} className="flex min-w-0 gap-4 sm:gap-6">
        {navigation.map(([panel, label, shortLabel]) => {
          const active = panel === page;
          return <button type="button" key={panel}
            className={`min-h-11 border-b-2 py-2 text-[13px] leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm ${active ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            aria-label={t(label)} aria-current={active ? "page" : undefined} onClick={() => void openPanel(panel)}>
            {shortLabel ? <><span className="hidden sm:inline">{t(label)}</span><span className="sm:hidden">{t(shortLabel)}</span></> : t(label)}
          </button>;
        })}
      </nav>
      <Button variant="ghost" size="icon" className="shrink-0" aria-label={t("Refresh evidence")} title={t("Refresh evidence")} disabled={query.isFetching} onClick={() => void query.refetch()}>
        <RefreshCw className={query.isFetching ? "animate-spin motion-reduce:animate-none" : ""} />
      </Button>
    </div>
    {!view.currentSnapshot && <p role="status" className="flex items-start gap-2 rounded-md bg-warning/10 p-3 text-sm leading-6">
      <CircleAlert className="mt-1 size-4 shrink-0 text-warning" aria-hidden />
      {t("The working manuscript has changed. These results only apply to saved version v{{version}}.", { version: view.snapshotVersion })}
    </p>}
    {query.isError && <Failure error={query.error} />}
    {mutation.isError && !modal && <Failure error={mutation.error} />}
    {page === "Pre-submission review" && (
      <div className="space-y-6">
        <SubmissionOverview view={view} openPanel={openPanel} refresh={() => void query.refetch()} />
        <CheckDirectory view={view} openPanel={openPanel} />
        {(view.permissions.canWrite || view.toolCheckRun) && <ToolCheckSummaryPanel
          run={view.toolCheckRun} busy={mutation.isPending} canWrite={view.permissions.canWrite} openPanel={openPanel} projectId={view.projectId}
          onRun={() => void save({ kind: "TOOL_CHECK_RUN", clientKey: crypto.randomUUID(), includeExternalLookups: true }).catch(() => {})}
        />}
      </div>
    )}
    {page === "Integrity history" && <Reports view={view} openPanel={openPanel} busy={mutation.isPending} save={save} />}
    {modal && <Dialog open onOpenChange={open => { if (!open) void closeDialog(); }}>
      <DialogContent data-no-i18n closeLabel={t("Close")}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
          else document.querySelector<HTMLElement>("[data-content-layout] nav [aria-current]")?.focus({ preventScroll: true });
        }}
        onOpenAutoFocus={event => { event.preventDefault(); dialogTitle.current?.focus(); }}
        className={`grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:p-0 ${reviewingAuthors ? "max-w-3xl" : "max-w-2xl"}`}>
        <DialogHeader className="gap-1 border-b px-4 py-4 pr-14 text-left sm:px-6 sm:pr-14">
          <DialogTitle ref={dialogTitle} tabIndex={-1} className="leading-snug outline-none">{t(currentSection?.label ?? tab)}</DialogTitle>
          <DialogDescription className="text-[13px]">
            {t("Manuscript v{{version}}", { version: view.snapshotVersion })}
            {sectionCheck?.blocking && <span className="font-medium text-destructive"> · {t("Required before submission")}</span>}
          </DialogDescription>
        </DialogHeader>
        <FormFooter.Provider value={footer}>
        <div onChange={() => { if (mutation.isSuccess) mutation.reset(); }} className="min-h-0 min-w-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-5 text-sm leading-6 [overflow-wrap:anywhere] sm:px-6 [&_button]:max-w-full [&_button]:whitespace-normal [&_fieldset]:min-w-0 [&_input]:max-w-full [&_select]:max-w-full">
          {sectionCheck && (sectionCheck.blocking || sectionCheck.state === "STALE" || sectionCheck.state === "DISPUTED") && sectionCheck.area !== "SIMILARITY" &&
            <p className="text-foreground-2">{readinessReason(sectionCheck.reason, t)}</p>}
          {tab === "Check history" && <CheckHistory view={view} />}
          {tab === "Submission rules" && <PolicyForm view={view} save={save} busy={mutation.isPending} />}
          {tab === "Saved report" && (record ? <ReportSummary record={record} /> : <p>{t("No report has been saved for this version.")}</p>)}
          {tab === "Saved manuscript version" && <div className="space-y-4">
            <p className="font-medium">{formatSnapshotLabel(view.authorship.snapshotLabel, language)}</p>
            <p>{t(view.currentSnapshot ? "The saved version matches the current draft." : "Your draft has newer edits. Save a new version in the editor to check those edits.")}</p>
            <Button asChild size="sm"><Link to={view.checks.find(check => check.area === "SNAPSHOT")?.href ?? `/projects/${projectId}/manuscripts/${manuscriptId}`}>{t("Open manuscript")}<ArrowRight aria-hidden /></Link></Button>
            <details className="border-t pt-4 text-xs text-muted-foreground"><summary className="cursor-pointer">{t("Snapshot and evidence identifiers")}</summary><dl className="mt-3 space-y-2 [overflow-wrap:anywhere]"><dt>{t("Snapshot")}</dt><dd>{snapshotId}</dd><dt>{t("Snapshot checksum")}</dt><dd>{view.snapshotChecksum}</dd><dt>{t("Evidence checksum")}</dt><dd>{view.evidenceDigest}</dd><dt>{t("Evaluated at")}</dt><dd>{new Date(view.evaluatedAt).toLocaleString()}</dd></dl><p className="mt-4 max-w-prose leading-5">{t(view.notice)}</p></details>
          </div>}
      {tab === "Review evidence" && (view.adoptedEvidence?.length ?? 0) > 0 && (
        <section className="space-y-3" aria-label={t("Adopted research evidence provenance")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{t("Adopted research evidence provenance")}</h2>
            {view.adoptedEvidence!.some(e => e.stale) && <State state="STALE" />}
          </div>
          <p className="max-w-prose text-xs leading-5 text-muted-foreground">
            {t("Tracks verified project evidence revisions explicitly adopted into this manuscript. Stale warnings highlight evidence that changed or lost verification after adoption; they do not accuse authors of misconduct.")}
          </p>
          <ul className="divide-y">
            {view.adoptedEvidence!.map(ev => (
              <li key={`${ev.evidenceId}:${ev.adoptedVersion}:${ev.mode}`} className="py-3 text-sm space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link className="font-medium text-primary underline underline-offset-4" to={`/projects/${encodeURIComponent(projectId)}?tab=papers&view=evidence&evidence=${encodeURIComponent(ev.evidenceId)}`}>
                    {ev.paperTitle || ev.claim.slice(0, 80)} · v{ev.adoptedVersion}
                  </Link>
                  <State state={ev.stale ? "STALE" : "VERIFIED"} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {ev.citationKey ? `${ev.citationKey} · ` : ""}{ev.mode === "AI" ? t("AI-assisted (accepted)") : t("Manual")} · {ev.adoptedByName} · {new Date(ev.adoptedAt).toLocaleString()}
                </p>
                {ev.stale && ev.staleReasons.length > 0 && (
                  <p className="text-xs text-amber-800 dark:text-amber-300">{ev.staleReasons.join(" ")}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    {tab === "Citation audit" && <section className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><Button disabled={mutation.isPending || !view.permissions.canWrite} onClick={() => void save({ kind: "CITATION_AUDIT", clientKey: crypto.randomUUID() }).catch(() => {})}>{t("Analyze saved citations")}</Button></div><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Metadata and source identity checks do not establish that a citation supports a scientific claim. Retraction coverage depends on available provider records.")}</p>{view.citations ? <><p className="text-sm">{t("Cited keys")}: {view.citations.citedKeys.length} · {t("Bibliography entries")}: {view.citations.entries.length}</p><ul className="divide-y">{view.citations.findings.slice(0, findingLimit).map((finding, index) => <li key={index} className="space-y-1 py-3 text-sm"><p className="font-medium">{t(integrityLabelKey(finding.code))}{finding.key ? ` · ${finding.key}` : ""}</p><p className="max-w-prose leading-6 text-muted-foreground">{t(finding.message)}</p>{finding.file && <code className="text-xs">{finding.file}</code>}</li>)}</ul>{findingLimit < view.citations.findings.length && <Button variant="outline" onClick={() => setFindingLimit(findingLimit + 30)}>{t("Show more findings")}</Button>}<ul className="divide-y">{view.citations.entries.map((entry, index) => <li key={index} className="space-y-1 py-3 text-sm [overflow-wrap:anywhere]"><p className="font-medium">{entry.title || entry.key}</p><p className="text-xs text-muted-foreground">{entry.key} · {entry.file} · {t(entry.metadata === "VERIFIED" ? "Metadata compared" : "Manual verification needed")}</p>{entry.evidence && <><a href={`https://doi.org/${encodeURIComponent(entry.evidence.doi)}`} target="_blank" rel="noopener noreferrer" className="text-primary underline">{t("Open DOI source")}</a>{Boolean(entry.verifiedFields?.length) && <p className="text-xs">{t("Compared fields")}: {entry.verifiedFields!.map(field => t(field === "title" ? "Reference title" : field === "year" ? "Publication year" : "Reference authors")).join(" · ")}</p>}{entry.evidence.statusNoticeDoi && <a href={`https://doi.org/${encodeURIComponent(entry.evidence.statusNoticeDoi)}`} target="_blank" rel="noopener noreferrer" className="block text-primary underline">{t("Open source status notice")}</a>}<p className="text-xs text-muted-foreground">{entry.evidence.provider} · {new Date(entry.evidence.observedAt).toLocaleString()} · {t(integrityLabelKey(entry.evidence.status))}</p></>}</li>)}</ul></> : <p className="text-sm text-muted-foreground">{t("Run a citation audit to inspect the saved source files.")}</p>}</section>}
    {tab === "Similarity report" && <SimilarityReportForm view={view} save={save} busy={mutation.isPending} />}
    {tab === "AI disclosure" && <section className="space-y-5"><p className="text-muted-foreground">{t("Describe how your team used AI, or state that you did not use it. Enter at least 10 characters.")}</p>{view.aiOperations.length > 0 && <details><summary className="cursor-pointer font-medium">{t("View recorded AI activity")}</summary><p className="mt-2 text-xs text-muted-foreground">{t("Later edits may change or remove AI-assisted text. Acceptance records do not prove that every generated word remains in this snapshot.")}</p><ul className="divide-y">{view.aiOperations.map(operation => <li key={operation.id} className="space-y-1 py-3 text-sm"><p className="font-medium">{operation.actorName} · {t(integrityLabelKey(operation.category))} · {t(operation.status)}</p><p className="text-xs text-muted-foreground">{new Date(operation.createdAt).toLocaleString()}</p><p>{t("Recorded accepted edits")}: {operation.acceptedEdits.length} · {t("Exact accepted source captured")}: {operation.acceptedEdits.filter(edit => edit.exactSourceCaptured).length}</p></li>)}</ul></details>}{view.legacyExternalAi.length > 0 && <div><h3 className="font-semibold">{t("Existing project AI declarations")}</h3>{view.legacyExternalAi.map(usage => <p className="py-2 text-sm" key={usage.id}>{usage.tool} · {t(usage.purpose)}</p>)}</div>}<AiDeclarationForm view={view} save={save} busy={mutation.isPending} /><Acknowledge key={view.records.AI_DECLARATION?.id} record={view.records.AI_DECLARATION} viewerId={view.viewerId} save={save} permitted={view.permissions.canAcknowledge && view.permissions.canWrite} busy={mutation.isPending} /></section>}
    {tab === "Authorship and contributions" && !reviewingAuthors && <section className="space-y-5"><Button size="sm" onClick={() => setReviewingAuthors(true)}>{t("Edit author list")}<ArrowRight aria-hidden /></Button>{view.authorship.proposedAuthors.length === 0 && <p>{t("No authors have been listed yet.")}</p>}<p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Project administration, writing statistics, CRediT roles and mentorship do not automatically confer authorship or copyright.")}</p><ol className="divide-y">{view.authorship.proposedAuthors.map(author => <li className="py-3 text-sm" key={author.userId}><p className="font-medium">{author.order}. {author.name || author.userId} · {t(author.confirmed ? "Confirmed" : "Pending confirmation")}</p><p className="mt-1 text-muted-foreground">{author.creditRoles.map(role => { const meta = creditRoleMetadata[role as keyof typeof creditRoleMetadata]; return meta ? (language === "vi" ? meta.nameVi : meta.name) : t(role); }).join(" · ")}</p></li>)}</ol>{view.authorOrcidEvidence && view.authorOrcidEvidence.length > 0 && <div className="space-y-2.5 rounded-lg border border-border/80 bg-muted/15 p-4"><div className="space-y-1"><h3 className="text-sm font-semibold">{t("Author ORCID identity context")}</h3><p className="text-xs leading-5 text-muted-foreground">{t("ORCID is optional contextual identity evidence, never an integrity score or submission requirement.")}</p></div><ul className="divide-y divide-border/70">{view.authorOrcidEvidence.map(item => <li key={item.userId} className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"><div className="min-w-0 space-y-0.5"><p className="font-medium text-foreground">{item.order}. {item.authorName}</p><p className="text-muted-foreground">{t(item.note)}</p>{item.profileUrl && item.snapshotOrcid && <a href={item.profileUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-primary underline">{item.profileUrl}</a>}</div><Badge variant="outline" className="text-[10px]">{t(`orcidEvidence.${item.status}`)}</Badge></li>)}</ul></div>}<Link to={`/projects/${projectId}?tab=contributions`} className="block text-sm text-primary underline">{t("Open contribution evidence")}</Link></section>}
    {tab === "Authorship and contributions" && reviewingAuthors && <ManuscriptAttributionDialog inline projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} snapshotLabel={view.authorship.snapshotLabel} sourceVersion={view.snapshotVersion} canWrite={view.permissions.canWrite} />}
    {tab === "Mentor agreements" && <section className="space-y-3">{view.mentors.length ? <ul className="divide-y">{view.mentors.map(mentor => <li key={mentor.id} className="space-y-1 py-3 text-sm"><p className="font-medium">{mentor.name} · {t(mentor.role === "PRIMARY" ? "Primary mentor" : "Secondary mentor")}</p><p>{t(mentor.status === "ACTIVE" ? "Active" : "Ended")} · {t(mentor.accessRevoked ? "No active resource access" : "Access follows the approved policy")}</p><p className="text-xs text-muted-foreground">{t("Accepted contribution references")}: {mentor.acceptedAgreementIds.length + mentor.acceptedFeedbackRefs.length}</p></li>)}</ul> : <p className="text-sm text-muted-foreground">{t("No mentorship relationship is recorded.")}</p>}<Link to={`/projects/${projectId}?tab=support`} className="text-sm text-primary underline">{t("Review mentor permissions and agreements")}</Link></section>}
    {tab === "Research ethics" && <section className="space-y-4"><EthicsForm view={view} save={save} busy={mutation.isPending} /></section>}
    {tab === "Mentorship and rights" && <section className="space-y-4"><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Rights statements are claims by the declarant. Reading, editing, exporting or administering a project does not establish legal ownership.")}</p>{!view.permissions.canDeclareRights && <p className="text-sm text-muted-foreground">{t("Only the project owner can edit the rights declaration.")}</p>}<RightsForm view={view} save={save} busy={mutation.isPending} /><Acknowledge key={view.records.RIGHTS_DECLARATION?.id} record={view.records.RIGHTS_DECLARATION} viewerId={view.viewerId} save={save} permitted={view.permissions.canAcknowledge && view.permissions.canWrite} busy={mutation.isPending} /></section>}
        </div>
        </FormFooter.Provider>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3 sm:px-6">
          <div className={mutation.isError ? "basis-full text-sm" : "min-w-0 flex-1 text-sm"}>
            {mutation.isError && <Failure error={mutation.error} />}
            {mutation.isPending && <span role="status">{t("Processing…")}</span>}
            {mutation.isSuccess && <span role="status" className="flex items-center gap-2"><CircleCheck className="size-4 text-success" aria-hidden />{t("Saved successfully")}</span>}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={mutation.isPending} onClick={() => void closeDialog()}>{t("Close")}</Button>
          <div ref={setFooter} className="empty:hidden" />
        </div>
      </DialogContent>
    </Dialog>}
  </div>;
}

function DeclarationDetails({ record }: { record: IntegrityStoredRecord }) {
  const { t } = useI18n();
  const content = record.content as Partial<IntegrityRightsInput & IntegrityAiDeclarationInput> & { internalOperations?: IntegrityReadiness["aiOperations"] };
  const facts = record.kind === "AI_DECLARATION" ? [["AI disclosure wording", content.disclosure], ["Venue or institutional AI policy", content.venuePolicy]] : [["Claimed rights holders (one per line)", content.holders?.join("\n")], ["Basis of the rights claim", content.basis ? t(integrityLabelKey(content.basis)) : undefined], ["Explanation and basis", content.basisExplanation], ["Institutional or contractual arrangement", content.institutionalArrangement], ["Third-party content and licenses", content.thirdPartyContent], ["Sharing or publication restrictions", content.restrictions], ["Unresolved ownership questions", content.unresolvedQuestions]];
  return <div className="space-y-5"><dl className="space-y-4">{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-sm font-medium">{t(label!)}</dt><dd className="mt-1 max-w-prose whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{value}</dd></div>)}</dl>
    {content.prohibitsInternalSubmission && <p className="text-sm font-medium text-destructive">{t("A documented restriction prohibits internal submission of this snapshot.")}</p>}
    {content.externalUsage?.map((tool, index) => <div key={index} className="border-t pt-3 text-sm"><p className="font-medium">{tool.tool} · {t(integrityLabelKey(tool.category))}</p><p className="mt-1 whitespace-pre-wrap break-words leading-6">{tool.purpose}</p>{tool.affectedSections && <p className="mt-1 text-muted-foreground">{t("Affected manuscript sections")}: {tool.affectedSections}</p>}</div>)}
    {content.internalOperations?.map(operation => <p key={operation.id} className="border-t pt-3 text-sm">{operation.actorName} · {t(integrityLabelKey(operation.category))} · {t("Recorded accepted edits")}: {operation.acceptedEdits.length}</p>)}
    {content.supportingReferences?.map(href => <a key={href} className="block break-all text-sm text-primary underline" href={href} target="_blank" rel="noopener noreferrer">{href}</a>)}
  </div>;
}
function DeclarationPacket({ projectId, manuscriptId, snapshotId, recordId }: { projectId: string; manuscriptId: string; snapshotId: string; recordId: string }) {
  const { t } = useI18n(), cache = useQueryClient(), user = useAuthStore(state => state.user?.id);
  const key = ["integrity-declaration-packet", user, projectId, manuscriptId, snapshotId, recordId];
  const query = useQuery({ queryKey: key, queryFn: () => api.packet(projectId, manuscriptId, snapshotId, recordId), retry: false });
  const mutation = useMutation({ mutationFn: (input: unknown) => api.command(projectId, manuscriptId, snapshotId, input), onSuccess: () => cache.invalidateQueries({ queryKey: key }) });
  if (query.isLoading) return <Skeleton className="h-64" />;
  if (!query.data || query.isError) return <div className="space-y-3"><Failure error={query.error} /><Button variant="outline" onClick={() => void query.refetch()}>{t("Try again")}</Button></div>;
  return <section className="space-y-5"><h2 className="text-lg font-semibold">{t("Snapshot declaration for author review")}</h2><p className="text-sm text-muted-foreground">{t("This limited author packet does not grant access to manuscript sources or private project resources.")}</p><DeclarationDetails record={query.data.record} />{query.data.stale && <p role="status" className="text-sm text-amber-700">{t("This declaration no longer matches the current evidence. Review the latest version or ask the owner to update it.")}{query.data.latestRecordId !== recordId && <Link className="ml-2 text-primary underline" to={`?snapshot=${snapshotId}&declaration=${query.data.latestRecordId}`}>{t("Load current declaration")}</Link>}</p>}<p className="text-xs [overflow-wrap:anywhere]">{t("Snapshot checksum")}: {query.data.snapshotChecksum}</p><Acknowledge record={query.data.record} viewerId={query.data.viewerId} save={mutation.mutateAsync} permitted={!query.data.stale && query.data.canAcknowledge} busy={mutation.isPending} />{mutation.isError && <Failure error={mutation.error} />}<p className="text-sm text-muted-foreground">{t(query.data.notice)}</p></section>;
}
export function ManuscriptIntegrityPage() {
  const { projectId = "", id = "" } = useParams(), { t, language } = useI18n(), [params, setParams] = useSearchParams(), user = useAuthStore(state => state.user?.id);
  const declaration = params.get("declaration"), requestedSnapshot = params.get("snapshot");
  const versions = useQuery({ queryKey: ["integrity-snapshots", user, projectId, id], queryFn: () => manuscriptsApi.snapshots(projectId, id), enabled: !declaration, retry: false });
  // Collapse duplicate manual/auto snapshots that have the exact same source checksum
  // so users see one clean entry per unique manuscript revision instead of multiple identical v2 rows.
  const uniqueVersions = (() => {
    const list = versions.data ?? [];
    const byKey = new Map<string, typeof list>();
    for (const item of list) {
      const groupKey = item.checksum ? `sha:${item.checksum}` : `id:${item.id}`;
      const bucket = byKey.get(groupKey);
      if (bucket) bucket.push(item);
      else byKey.set(groupKey, [item]);
    }
    return [...byKey.values()].map(bucket =>
      (requestedSnapshot ? bucket.find(item => item.id === requestedSnapshot) : undefined) ?? bucket[0]!,
    );
  })();
  const snapshotId = requestedSnapshot ?? uniqueVersions[0]?.id;
  if (params.get("panel") === "Overview") {
    const next = new URLSearchParams(params);
    next.set("panel", panelSlugs[tabs[0]]);
    return <Navigate replace to={{ search: next.toString() }} />;
  }
  return <div data-no-i18n data-content-layout="contained" className="mx-auto w-full min-w-0 max-w-[1080px] space-y-4 px-4 py-4 sm:space-y-5 sm:px-6 sm:py-7">
    <Link to={`/projects/${projectId}/manuscripts/${id}`} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft size={16} aria-hidden />{t("Back to manuscript")}
    </Link>
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight">{t(declaration ? "Research Integrity Center" : "Pre-submission review")}</h1>
        {!declaration && <p className="text-sm leading-6 text-muted-foreground">{t("Check what your team needs to complete before sending a saved version for internal review.")}</p>}
      </div>
      {!declaration && uniqueVersions.length ? (
        <label className="min-w-0 space-y-1 text-sm sm:w-64 sm:shrink-0">
          <span className="block text-[13px] font-medium">{t("Version to review")}</span>
          <select aria-label={t("Version to review")} className={`${control} truncate bg-card`} value={snapshotId}
            onChange={event => {
              const snapshot = event.target.value;
              void canLeaveWorkspace().then(allowed => { if (allowed) setParams({ snapshot }); });
            }}>
            {requestedSnapshot && !uniqueVersions.some(item => item.id === requestedSnapshot) && <option value={requestedSnapshot} disabled>{t("Linked version")}</option>}
            {uniqueVersions.map(snapshot => <option key={snapshot.id} value={snapshot.id}>v{snapshot.sourceVersion} · {formatSnapshotLabel(snapshot.label, language)}</option>)}
          </select>
        </label>
      ) : null}
    </header>
    {declaration && snapshotId ? <DeclarationPacket key={`${user}:${declaration}`} projectId={projectId} manuscriptId={id} snapshotId={snapshotId} recordId={declaration} /> : versions.isLoading ? <Skeleton className="h-64" /> : versions.isError ? <div className="space-y-3"><Failure error={versions.error} /><Button onClick={() => void versions.refetch()}>{t("Try again")}</Button></div> : snapshotId ? <SnapshotWorkspace key={`${user}:${projectId}:${id}:${snapshotId}`} projectId={projectId} manuscriptId={id} snapshotId={snapshotId} /> : <section className="space-y-4 rounded-lg border bg-card p-5"><p className="max-w-prose text-sm leading-6">{t("Create a saved snapshot from manuscript version history before checking research integrity.")}</p><Button asChild size="sm"><Link to={`/projects/${projectId}/manuscripts/${id}`}>{t("Open manuscript")}<ArrowRight aria-hidden /></Link></Button></section>}
  </div>;
}
