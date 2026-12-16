import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ShieldCheck, RefreshCw, Download } from "lucide-react";
import type { IntegrityAiDeclarationInput, IntegrityEthicsDeclarationInput, IntegrityRightsInput, IntegrityReadiness, IntegritySimilarityReportInput, IntegrityStoredRecord, IntegrityPolicyInput, IntegrityEvidenceState, IntegrityToolCheckRun } from "@trend/shared-types";
import { integrityAiCategories } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth-store";
import { manuscriptIntegrityApi as api } from "./manuscript-integrity.api";
import { manuscriptsApi, saveDownload } from "./manuscripts.api";
import { ManuscriptAttributionDialog } from "./components/manuscript-attribution-dialog";
import { canLeaveWorkspace, useUnsavedWorkspace } from "@/features/projects/components/workspace-common";

const tabs = ["Pre-submission review", "Citation audit", "AI disclosure", "Authorship and contributions", "Mentorship and rights", "Integrity history"] as const;
type Tab = typeof tabs[number];
const integrityLabelKey = (value: string) => `integrity.${value}`;
function readinessReason(reason: string, t: (key: string, values?: Record<string, string | number>) => string) {
  return t(reason)
    .replace("Save an ordered author list and CRediT contribution roles before internal submission.", t("Save an ordered author list and CRediT contribution roles before internal submission."))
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
type Save = (input: unknown) => Promise<IntegrityStoredRecord>;
function Acknowledge({ record, save, permitted, busy, viewerId }: { record?: IntegrityStoredRecord; save: Save; permitted: boolean; busy: boolean; viewerId?: string }) {
  const { t } = useI18n(), user = useAuthStore(state => state.user?.id);
  const [confirmed, setConfirmed] = useState(false);
  if (!record || !permitted) return null;
  const did = record.acknowledgedBy.some(ack => ack.userId === (viewerId ?? user));
  return <div className="space-y-3 border-t pt-4"><p className="text-xs text-muted-foreground">{t("Author acknowledgments")}: {record.acknowledgedBy.length}</p>{did ? <p className="text-sm">{t("You acknowledged this declaration.")}</p> : <><label className="flex items-start gap-2 text-sm leading-6"><input type="checkbox" className="mt-1.5" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} />{t("I reviewed this snapshot's declaration and accept responsibility for checking its accuracy, claims, citations, methods and conclusions.")}</label><Button disabled={!confirmed || busy} onClick={() => void save({ kind: "ACKNOWLEDGE", recordId: record.id, evidenceDigest: record.evidenceDigest, confirmed: true }).catch(() => {})}>{t("Acknowledge as myself")}</Button></>}</div>;
}
function AiDeclarationForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const { t } = useI18n(); const record = view.records.AI_DECLARATION;
  const [draft, setDraft] = useState<IntegrityAiDeclarationInput>(() => record?.content as IntegrityAiDeclarationInput ?? { disclosure: "", venuePolicy: "", externalUsage: [] });
  const [dirty, setDirty] = useState(false); useUnsavedWorkspace(dirty);
  const [baseVersion, setBaseVersion] = useState(record?.version ?? 0);
  const change = (next: IntegrityAiDeclarationInput) => { setDraft(next); setDirty(true); };
  const key = useRef(crypto.randomUUID());
  return <form className="space-y-5 border-t pt-5" onSubmit={event => { event.preventDefault(); void save({ kind: "AI_DECLARATION", clientKey: key.current, expectedVersion: baseVersion, content: { disclosure: draft.disclosure, venuePolicy: draft.venuePolicy, externalUsage: draft.externalUsage } }).then(row => { setBaseVersion(row.version); setDirty(false); key.current = crypto.randomUUID(); }).catch(() => {}); }}>
    {baseVersion !== (record?.version ?? 0) && <p role="status" className="text-sm text-amber-700">{t("A newer declaration exists. Your draft is kept; reload the current declaration before saving.")} <Button type="button" variant="ghost" size="sm" onClick={() => void canLeaveWorkspace().then(allowed => { if (allowed && record) { setDraft(record.content as IntegrityAiDeclarationInput); setBaseVersion(record.version); setDirty(false); key.current = crypto.randomUUID(); } })}>{t("Load current declaration")}</Button></p>}
    <fieldset disabled={busy || !view.permissions.canWrite} className="space-y-4">
      <Field label="AI disclosure wording" value={draft.disclosure} onChange={disclosure => change({ ...draft, disclosure })} required maxLength={5000} />
      <Field label="Venue or institutional AI policy" value={draft.venuePolicy} onChange={venuePolicy => change({ ...draft, venuePolicy })} maxLength={1000} />
      <h3 className="font-semibold">{t("External AI use (self-declared)")}</h3>
      {draft.externalUsage.map((usage, index) => <div key={index} className="space-y-3 border-b pb-4">
        <label className="block space-y-1.5 text-sm"><span>{t("Tool name")}</span><input className={control} value={usage.tool} maxLength={120} required onChange={event => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, tool: event.target.value } : row) })} /></label>
        <label className="block space-y-1.5 text-sm"><span>{t("Assistance category")}</span><select className={control} value={usage.category} onChange={event => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, category: event.target.value as typeof usage.category } : row) })}>{integrityAiCategories.map(category => <option key={category} value={category}>{t(integrityLabelKey(category))}</option>)}</select></label>
        <Field label="Purpose of assistance" value={usage.purpose} onChange={purpose => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, purpose } : row) })} required maxLength={2000} />
        <Field label="Affected manuscript sections" value={usage.affectedSections} onChange={affectedSections => change({ ...draft, externalUsage: draft.externalUsage.map((row, i) => i === index ? { ...row, affectedSections } : row) })} maxLength={1000} />
        <Button type="button" variant="ghost" onClick={() => change({ ...draft, externalUsage: draft.externalUsage.filter((_, i) => i !== index) })}>{t("Remove declared tool")}</Button>
      </div>)}
      <Button type="button" variant="outline" disabled={draft.externalUsage.length >= 30} onClick={() => change({ ...draft, externalUsage: [...draft.externalUsage, { tool: "", category: "OTHER", purpose: "", affectedSections: "" }] })}>{t("Declare external AI use")}</Button>
      <p className="max-w-prose text-xs leading-5 text-muted-foreground">{t("Not all external AI use can be detected. Pasted text is not evidence of AI use, and AI is never an author.")}</p>
      <Button type="submit" disabled={draft.disclosure.trim().length < 10}>{t("Save AI declaration for this snapshot")}</Button>
    </fieldset>
  </form>;
}
function RightsForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const { t } = useI18n(), record = view.records.RIGHTS_DECLARATION;
  const [draft, setDraft] = useState<IntegrityRightsInput>(() => record?.content as IntegrityRightsInput ?? { holders: [], basis: "UNDETERMINED", basisExplanation: "", institutionalArrangement: "", thirdPartyContent: "", restrictions: "", unresolvedQuestions: "", supportingReferences: [], prohibitsInternalSubmission: false });
  const [holders, setHolders] = useState(draft.holders.join("\n")), [references, setReferences] = useState(draft.supportingReferences.join("\n"));
  const [dirty, setDirty] = useState(false); useUnsavedWorkspace(dirty); const key = useRef(crypto.randomUUID());
  const [baseVersion, setBaseVersion] = useState(record?.version ?? 0);
  const change = (value: Partial<IntegrityRightsInput>) => { setDraft({ ...draft, ...value }); setDirty(true); };
  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save({ kind: "RIGHTS_DECLARATION", expectedVersion: baseVersion, clientKey: key.current, content: { ...draft, holders: holders.split("\n").map(s => s.trim()).filter(Boolean), supportingReferences: references.split("\n").map(s => s.trim()).filter(Boolean) } }).then(row => { setBaseVersion(row.version); setDirty(false); key.current = crypto.randomUUID(); }).catch(() => {}); }}>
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
      <Button type="submit" disabled={!holders.trim() || draft.basisExplanation.trim().length < 10}>{t("Save rights declaration")}</Button>
    </fieldset>
  </form>;
}
function EthicsForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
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
    <form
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
            <option value="NOT_APPLICABLE">{vi ? "Không áp dụng (nghiên cứu lý thuyết / không dùng đối tượng nhạy cảm)" : "Not applicable"}</option>
            <option value="EXEMPT">{vi ? "Được miễn trừ phê duyệt" : "Exempt"}</option>
            <option value="APPROVED">{vi ? "Đã có phê duyệt đạo đức (IRB / Hội đồng)" : "Approved"}</option>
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
        <Button type="submit" size="sm">
          {vi ? "Lưu khai báo đạo đức nghiên cứu" : "Save ethics declaration"}
        </Button>
      </fieldset>
    </form>
  );
}

function SimilarityReportForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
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
    <section className="space-y-4 border-t pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {vi ? "Báo cáo tương đồng bên ngoài (Turnitin / iThenticate)" : "External similarity report (Turnitin / iThenticate)"}
          </h3>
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
      <form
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
          <div className="grid gap-3 sm:grid-cols-4">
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
          <Button type="submit" size="sm" variant="outline">
            {vi ? "Lưu báo cáo tương đồng cho bản chụp này" : "Save external similarity report"}
          </Button>
        </fieldset>
      </form>
    </section>
  );
}

function ToolCheckSummaryPanel({ run, busy, canWrite, onRun }: { run: IntegrityToolCheckRun | null | undefined; busy: boolean; canWrite: boolean; onRun: () => void }) {
  const { language } = useI18n();
  const vi = language === "vi";
  return (
    <section className="rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">
            {vi ? "Kiểm tra liêm chính có hỗ trợ công cụ" : "Tool-assisted integrity checks"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {run
              ? `${vi ? "Trạng thái" : "Status"}: ${run.executionStatus} · ${new Date(run.checkedAt).toLocaleString()} · ${run.coverage.completedChecks}/${run.coverage.totalChecks} ${vi ? "công cụ hoàn thành" : "checks completed"} · ${run.coverage.blockerFindings} ${vi ? "chặn" : "blockers"} · ${run.coverage.warningFindings} ${vi ? "cảnh báo" : "warnings"}`
              : (vi ? "Chạy kiểm tra tự động trích dẫn, DOI/thu hồi, minh chứng dữ liệu, quyền tác giả, AI và đạo đức cho bản chụp này." : "Run deterministic and metadata checks across citations, DOIs/retractions, provenance, authorship, AI disclosure, and ethics.")}
          </p>
        </div>
        <Button size="sm" disabled={busy || !canWrite} onClick={onRun}>
          <ShieldCheck size={14} className="mr-1.5" aria-hidden="true" />
          {vi ? "Kiểm tra liêm chính" : "Run integrity checks"}
        </Button>
      </div>
      {run && (
        <div className="space-y-2 border-t border-border/70 pt-3">
          {run.findings.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {vi ? "Chưa ghi nhận cảnh báo kỹ thuật nào trong phạm vi kiểm tra. Kết quả này không thay thế xác minh chuyên môn của giảng viên." : "No technical findings detected within checked scope. This does not replace human review."}
            </p>
          ) : (
            <details open={run.coverage.blockerFindings > 0 || run.coverage.warningFindings > 0} className="space-y-2">
              <summary className="cursor-pointer text-xs font-medium text-foreground">
                {vi ? `Xem ${run.findings.length} phát hiện & lưu ý cần rà soát` : `View ${run.findings.length} finding(s) & advisory notes`}
              </summary>
              <ul className="mt-2 divide-y divide-border/60 rounded-lg border border-border/70 bg-background">
                {run.findings.slice(0, 20).map(finding => (
                  <li key={finding.id} className="px-3 py-2.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{finding.title}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px]">{finding.criterionKey}</Badge>
                        <Badge
                          variant="outline"
                          className={
                            finding.severity === "BLOCKER"
                              ? integrityStateColors.DISPUTED
                              : finding.severity === "WARNING"
                                ? integrityStateColors.NEEDS_REVIEW
                                : integrityStateColors.UNAVAILABLE
                          }
                        >
                          {finding.severity}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-muted-foreground leading-relaxed">{finding.description}</p>
                    <p className="text-[11px] text-muted-foreground/85">
                      {finding.sourceProvider}
                      {finding.locator ? ` · ${finding.locator}` : ""}
                      {finding.recommendedAction ? ` · ${finding.recommendedAction}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
              {vi ? `Chi tiết độ phủ ${run.checkers.length} nhóm kiểm tra` : `Coverage across ${run.checkers.length} checker groups`}
            </summary>
            <ul className="mt-2 divide-y divide-border/60 rounded-lg border border-border/70 bg-background">
              {run.checkers.map(c => (
                <li key={c.checkerId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{c.checkerId}</p>
                    <p className="text-[11px] text-muted-foreground">{c.summary}</p>
                  </div>
                  <Badge variant="outline" className="text-[10px]">{c.executionStatus}</Badge>
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}

function PolicyForm({ view, save, busy }: { view: IntegrityReadiness; save: Save; busy: boolean }) {
  const { t } = useI18n(), [draft, setDraft] = useState<IntegrityPolicyInput>({ ...view.policy, reason: "" }), key = useRef(crypto.randomUUID());
  const [baseVersion, setBaseVersion] = useState(view.records.POLICY?.version ?? 0), [dirty, setDirty] = useState(false); useUnsavedWorkspace(dirty);
  return <details className="border-t pt-4"><summary className="cursor-pointer text-sm font-medium">{t("Submission policy for this snapshot")}</summary><form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void save({ kind: "POLICY", clientKey: key.current, expectedVersion: baseVersion, content: draft }).then(row => { setBaseVersion(row.version); setDirty(false); key.current = crypto.randomUUID(); }).catch(() => {}); }}>{baseVersion !== (view.records.POLICY?.version ?? 0) && <p role="status" className="text-sm text-amber-700">{t("A newer declaration exists. Your draft is kept; reload the current declaration before saving.")} <Button type="button" variant="ghost" onClick={() => void canLeaveWorkspace().then(allowed => { if (allowed) { setDraft({ ...view.policy, reason: "" }); setBaseVersion(view.records.POLICY?.version ?? 0); setDirty(false); key.current = crypto.randomUUID(); } })}>{t("Load current declaration")}</Button></p>}<fieldset disabled={busy || !view.permissions.canManagePolicy || !view.permissions.canWrite} className="space-y-3">
    {([['requireAiAcknowledgement', 'Require every author to acknowledge AI use'], ['requireRightsAcknowledgement', 'Require every author to acknowledge rights declarations'], ['requireCitationAudit', 'Require current citation analysis'], ['requireCurrentSnapshot', 'Require snapshot to match the working manuscript']] as const).map(([field, label]) => <label key={field} className="flex items-start gap-2 text-sm"><input type="checkbox" checked={draft[field]} onChange={event => { setDraft({ ...draft, [field]: event.target.checked }); setDirty(true); }} />{t(label)}</label>)}
    <Field label="Reason for policy change" value={draft.reason} onChange={reason => { setDraft({ ...draft, reason }); setDirty(true); }} required maxLength={1000} />
    <p className="text-xs text-muted-foreground">{t("Authorship consent and authorization always remain mandatory. This policy cannot override them.")}</p><Button type="submit" disabled={draft.reason.trim().length < 5}>{t("Save snapshot policy")}</Button></fieldset></form></details>;
}
function SnapshotWorkspace({ projectId, manuscriptId, snapshotId }: { projectId: string; manuscriptId: string; snapshotId: string }) {
  const { t } = useI18n(), user = useAuthStore(state => state.user?.id), cache = useQueryClient();
  const [params, setParams] = useSearchParams(), [findingLimit, setFindingLimit] = useState(20); const tab: Tab = tabs.find(label => label === params.get("panel")) ?? tabs[0];
  const key = ["manuscript-integrity", user, projectId, manuscriptId, snapshotId];
  const query = useQuery({ queryKey: key, queryFn: () => api.overview(projectId, manuscriptId, snapshotId), retry: false, refetchInterval: 30000 });
  const mutation = useMutation({ mutationFn: (input: unknown) => api.command(projectId, manuscriptId, snapshotId, input), onSuccess: async () => { await cache.invalidateQueries({ queryKey: key }); } });
  const save = mutation.mutateAsync;
  const [exportError, setExportError] = useState<unknown>();
  if (query.isLoading) return <Skeleton className="h-80" />;
  if (query.isError || !query.data) return <div className="space-y-3"><Failure error={query.error} /><Button variant="outline" onClick={() => void query.refetch()}>{t("Try again")}</Button></div>;
  const view = query.data, record = view.records.READINESS_REPORT;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5"><div className="space-y-2"><State state={view.state} /><p className="text-sm">{t("Saved snapshot")} · {t("Source revision")} {view.snapshotVersion}</p><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t(view.notice)}</p></div><Button variant="ghost" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={15} />{t("Refresh evidence")}</Button></div>
    {!view.currentSnapshot && <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200">{t("The working manuscript has changed. This center describes the selected saved snapshot, not the latest draft.")}</p>}
    <nav aria-label={t("Research integrity sections")} className="flex gap-1 overflow-x-auto border-b">{tabs.map(label => <button key={label} className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm ${tab === label ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground"}`} aria-current={tab === label ? "page" : undefined} onClick={() => void canLeaveWorkspace().then(allowed => { if (allowed) setParams(current => { const next = new URLSearchParams(current); next.set("snapshot", snapshotId); next.set("panel", label); return next; }); })}>{t(label)}</button>)}</nav>
    {mutation.isError && <Failure error={mutation.error} />}
    {tab === "Pre-submission review" && <div className="space-y-6">
      <ToolCheckSummaryPanel
        run={view.toolCheckRun}
        busy={mutation.isPending}
        canWrite={view.permissions.canWrite}
        onRun={() => void save({ kind: "TOOL_CHECK_RUN", clientKey: crypto.randomUUID(), includeExternalLookups: true }).catch(() => {})}
      />
      <ol className="divide-y">{view.checks.map(check => <li key={check.area} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between"><div className="max-w-prose space-y-2"><h3 className="text-base font-semibold">{t(integrityLabelKey(check.area))}</h3><p className="text-sm leading-6 text-muted-foreground">{readinessReason(check.reason, t)}</p><Link className="text-sm text-primary underline underline-offset-4" to={check.href}>{t("Open related workflow")}</Link></div><div className="flex shrink-0 items-center gap-2"><State state={check.state} />{check.blocking && <span className="text-xs font-medium text-destructive">{t("Blocks internal submission")}</span>}</div></li>)}</ol>
      <section className="space-y-4 border-t pt-5"><h2 className="text-lg font-semibold">{t("Internal integrity report")}</h2><p className="max-w-prose text-sm leading-6">{t("The report records this snapshot and evaluated evidence. It is an accountability record, not a certificate.")}</p><div className="flex flex-wrap gap-3"><Button disabled={mutation.isPending || !view.permissions.canWrite} onClick={() => void save({ kind: "READINESS_REPORT", clientKey: crypto.randomUUID() }).catch(() => {})}>{t("Generate integrity report")}</Button>{record && <Button variant="outline" disabled={!view.permissions.canExport} onClick={() => { setExportError(undefined); void api.export(projectId, manuscriptId, snapshotId, record.id).then(blob => saveDownload(blob, "lumigap-integrity-report.json")).catch(setExportError); }}><Download size={15} />{t("Export internal report")}</Button>}</div>{record && <div className="flex flex-wrap items-center gap-2 text-sm"><span>{t("Report version")} {record.version}</span><State state={record.evidenceDigest === view.evidenceDigest ? "VERIFIED" : "STALE"} /></div>}{Boolean(exportError) && <Failure error={exportError} />}<ManuscriptAttributionDialog projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} snapshotLabel={view.authorship.snapshotLabel} sourceVersion={view.snapshotVersion} canWrite={view.permissions.canWrite} /><PolicyForm view={view} save={save} busy={mutation.isPending} /></section>
      {(view.adoptedEvidence?.length ?? 0) > 0 && (
        <section className="space-y-3 border-t pt-5" aria-label={t("Adopted research evidence provenance")}>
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
    </div>}
    {tab === "Citation audit" && <section className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{t("Citation audit")}</h2><Button disabled={mutation.isPending || !view.permissions.canWrite} onClick={() => void save({ kind: "CITATION_AUDIT", clientKey: crypto.randomUUID() }).catch(() => {})}>{t("Analyze saved citations")}</Button></div><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Metadata and source identity checks do not establish that a citation supports a scientific claim. Retraction coverage depends on available provider records.")}</p>{view.citations ? <><p className="text-sm">{t("Cited keys")}: {view.citations.citedKeys.length} · {t("Bibliography entries")}: {view.citations.entries.length}</p><ul className="divide-y">{view.citations.findings.slice(0, findingLimit).map((finding, index) => <li key={index} className="space-y-1 py-3 text-sm"><p className="font-medium">{t(integrityLabelKey(finding.code))}{finding.key ? ` · ${finding.key}` : ""}</p><p className="max-w-prose leading-6 text-muted-foreground">{t(finding.message)}</p>{finding.file && <code className="text-xs">{finding.file}</code>}</li>)}</ul>{findingLimit < view.citations.findings.length && <Button variant="outline" onClick={() => setFindingLimit(findingLimit + 30)}>{t("Show more findings")}</Button>}<ul className="divide-y">{view.citations.entries.map((entry, index) => <li key={index} className="space-y-1 py-3 text-sm [overflow-wrap:anywhere]"><p className="font-medium">{entry.title || entry.key}</p><p className="text-xs text-muted-foreground">{entry.key} · {entry.file} · {t(entry.metadata === "VERIFIED" ? "Metadata compared" : "Manual verification needed")}</p>{entry.evidence && <><a href={`https://doi.org/${encodeURIComponent(entry.evidence.doi)}`} target="_blank" rel="noopener noreferrer" className="text-primary underline">{t("Open DOI source")}</a>{Boolean(entry.verifiedFields?.length) && <p className="text-xs">{t("Compared fields")}: {entry.verifiedFields!.map(field => t(field === "title" ? "Reference title" : field === "year" ? "Publication year" : "Reference authors")).join(" · ")}</p>}{entry.evidence.statusNoticeDoi && <a href={`https://doi.org/${encodeURIComponent(entry.evidence.statusNoticeDoi)}`} target="_blank" rel="noopener noreferrer" className="block text-primary underline">{t("Open source status notice")}</a>}<p className="text-xs text-muted-foreground">{entry.evidence.provider} · {new Date(entry.evidence.observedAt).toLocaleString()} · {t(integrityLabelKey(entry.evidence.status))}</p></>}</li>)}</ul></> : <p className="text-sm text-muted-foreground">{t("Run a citation audit to inspect the saved source files.")}</p>}<SimilarityReportForm view={view} save={save} busy={mutation.isPending} /></section>}
    {tab === "AI disclosure" && <section className="space-y-5"><h2 className="text-lg font-semibold">{t("Responsible AI usage")}</h2><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Later edits may change or remove AI-assisted text. Acceptance records do not prove that every generated word remains in this snapshot.")}</p><ul className="divide-y">{view.aiOperations.map(operation => <li key={operation.id} className="space-y-1 py-3 text-sm"><p className="font-medium">{operation.actorName} · {t(integrityLabelKey(operation.category))} · {t(operation.status)}</p><p className="text-xs text-muted-foreground">{new Date(operation.createdAt).toLocaleString()}</p><p>{t("Recorded accepted edits")}: {operation.acceptedEdits.length} · {t("Exact accepted source captured")}: {operation.acceptedEdits.filter(edit => edit.exactSourceCaptured).length}</p></li>)}</ul>{view.legacyExternalAi.length > 0 && <div><h3 className="font-semibold">{t("Existing project AI declarations")}</h3>{view.legacyExternalAi.map(usage => <p className="py-2 text-sm" key={usage.id}>{usage.tool} · {t(usage.purpose)}</p>)}</div>}<AiDeclarationForm view={view} save={save} busy={mutation.isPending} /><Acknowledge key={view.records.AI_DECLARATION?.id} record={view.records.AI_DECLARATION} viewerId={view.viewerId} save={save} permitted={view.permissions.canAcknowledge && view.permissions.canWrite} busy={mutation.isPending} /></section>}
    {tab === "Authorship and contributions" && <section className="space-y-5"><h2 className="text-lg font-semibold">{t("Authorship and contributions")}</h2><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Project administration, writing statistics, CRediT roles and mentorship do not automatically confer authorship or copyright.")}</p><ol className="divide-y">{view.authorship.proposedAuthors.map(author => <li className="py-3 text-sm" key={author.userId}><p className="font-medium">{author.order}. {author.name || author.userId} · {t(author.confirmed ? "Confirmed" : "Pending confirmation")}</p><p className="mt-1 text-muted-foreground">{author.creditRoles.map(role => t(role)).join(" · ")}</p></li>)}</ol>{view.authorOrcidEvidence && view.authorOrcidEvidence.length > 0 && <div className="space-y-2.5 rounded-lg border border-border/80 bg-muted/15 p-4"><div className="space-y-1"><h3 className="text-sm font-semibold">{t("Author ORCID identity context")}</h3><p className="text-xs leading-5 text-muted-foreground">{t("ORCID is optional contextual identity evidence, never an integrity score or submission requirement.")}</p></div><ul className="divide-y divide-border/70">{view.authorOrcidEvidence.map(item => <li key={item.userId} className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"><div className="min-w-0 space-y-0.5"><p className="font-medium text-foreground">{item.order}. {item.authorName}</p><p className="text-muted-foreground">{t(item.note)}</p>{item.profileUrl && item.snapshotOrcid && <a href={item.profileUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-primary underline">{item.profileUrl}</a>}</div><Badge variant="outline" className="text-[10px]">{t(`orcidEvidence.${item.status}`)}</Badge></li>)}</ul></div>}<ManuscriptAttributionDialog projectId={projectId} manuscriptId={manuscriptId} snapshotId={snapshotId} snapshotLabel={view.authorship.snapshotLabel} sourceVersion={view.snapshotVersion} canWrite={view.permissions.canWrite} /><Link to={`/projects/${projectId}?tab=contributions`} className="block text-sm text-primary underline">{t("Open contribution evidence")}</Link></section>}
    {tab === "Mentorship and rights" && <div className="space-y-8"><section className="space-y-3"><h2 className="text-lg font-semibold">{t("Mentorship accountability")}</h2>{view.mentors.length ? <ul className="divide-y">{view.mentors.map(mentor => <li key={mentor.id} className="space-y-1 py-3 text-sm"><p className="font-medium">{mentor.name} · {t(mentor.role === "PRIMARY" ? "Primary mentor" : "Secondary mentor")}</p><p>{t(mentor.status === "ACTIVE" ? "Active" : "Ended")} · {t(mentor.accessRevoked ? "No active resource access" : "Access follows the approved policy")}</p><p className="text-xs text-muted-foreground">{t("Accepted contribution references")}: {mentor.acceptedAgreementIds.length + mentor.acceptedFeedbackRefs.length}</p></li>)}</ul> : <p className="text-sm text-muted-foreground">{t("No mentorship relationship is recorded.")}</p>}<Link to={`/projects/${projectId}?tab=support`} className="text-sm text-primary underline">{t("Review mentor permissions and agreements")}</Link></section><section className="space-y-4 border-t pt-6"><h2 className="text-lg font-semibold">{t("Research ethics & sensitive data")}</h2><EthicsForm view={view} save={save} busy={mutation.isPending} /></section><section className="space-y-4 border-t pt-6"><h2 className="text-lg font-semibold">{t("Manuscript rights declaration")}</h2><p className="max-w-prose text-sm leading-6 text-muted-foreground">{t("Rights statements are claims by the declarant. Reading, editing, exporting or administering a project does not establish legal ownership.")}</p><RightsForm view={view} save={save} busy={mutation.isPending} /><Acknowledge key={view.records.RIGHTS_DECLARATION?.id} record={view.records.RIGHTS_DECLARATION} viewerId={view.viewerId} save={save} permitted={view.permissions.canAcknowledge && view.permissions.canWrite} busy={mutation.isPending} /></section></div>}
    {tab === "Integrity history" && <section className="space-y-5"><h2 className="text-lg font-semibold">{t("Integrity history")}</h2><ul className="divide-y">{view.history.map(item => <li key={item.id} className="py-3 text-sm"><p className="font-medium">{t(integrityLabelKey(item.kind))} · {t("Version")} {item.version}</p><time className="text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleString()}</time></li>)}</ul>{view.cases.map(item => <p className="text-sm" key={item.id}>{t(integrityLabelKey(item.kind))} · {t(item.status)}</p>)}<Link to={`/projects/${projectId}?tab=settings`} className="text-sm text-primary underline">{t("Open integrity cases and security history")}</Link></section>}
    <details className="border-t pt-4 text-xs text-muted-foreground"><summary className="cursor-pointer">{t("Snapshot and evidence identifiers")}</summary><dl className="mt-3 space-y-2 [overflow-wrap:anywhere]"><dt>{t("Snapshot")}</dt><dd>{snapshotId}</dd><dt>{t("Snapshot checksum")}</dt><dd>{view.snapshotChecksum}</dd><dt>{t("Evidence checksum")}</dt><dd>{view.evidenceDigest}</dd><dt>{t("Evaluated at")}</dt><dd>{new Date(view.evaluatedAt).toLocaleString()}</dd></dl></details>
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
  const { projectId = "", id = "" } = useParams(), { t } = useI18n(), [params, setParams] = useSearchParams(), user = useAuthStore(state => state.user?.id);
  const declaration = params.get("declaration"), requestedSnapshot = params.get("snapshot");
  const versions = useQuery({ queryKey: ["integrity-snapshots", user, projectId, id], queryFn: () => manuscriptsApi.snapshots(projectId, id), enabled: !declaration, retry: false });
  const snapshotId = requestedSnapshot ?? versions.data?.[0]?.id;
  if (params.get("panel") === "Overview") {
    const next = new URLSearchParams(params);
    next.set("panel", tabs[0]);
    return <Navigate replace to={{ search: next.toString() }} />;
  }
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8"><Link to={`/projects/${projectId}/manuscripts/${id}`} className="inline-flex items-center gap-2 text-sm text-muted-foreground"><ArrowLeft size={16} />{t("Back to manuscript")}</Link><header className="flex flex-wrap items-center justify-between gap-4"><div><p className="mb-2 flex items-center gap-2 text-sm font-medium text-primary"><ShieldCheck size={17} />LumiGap</p><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("Research Integrity Center")}</h1></div>{!declaration && versions.data?.length ? <label className="space-y-1 text-sm"><span className="block text-muted-foreground">{t("Saved snapshot")}</span><select aria-label={t("Saved snapshot")} className={control} value={snapshotId} onChange={event => { const snapshot = event.target.value; void canLeaveWorkspace().then(allowed => { if (allowed) setParams({ snapshot }); }); }}>{versions.data.map(snapshot => <option key={snapshot.id} value={snapshot.id}>{snapshot.label} · v{snapshot.sourceVersion}</option>)}</select></label> : null}</header>
    {declaration && snapshotId ? <DeclarationPacket key={`${user}:${declaration}`} projectId={projectId} manuscriptId={id} snapshotId={snapshotId} recordId={declaration} /> : versions.isLoading ? <Skeleton className="h-64" /> : versions.isError ? <div className="space-y-3"><Failure error={versions.error} /><Button onClick={() => void versions.refetch()}>{t("Try again")}</Button></div> : snapshotId ? <SnapshotWorkspace key={`${user}:${projectId}:${id}:${snapshotId}`} projectId={projectId} manuscriptId={id} snapshotId={snapshotId} /> : <p className="max-w-prose rounded-md border border-dashed p-6 text-sm leading-6 text-muted-foreground">{t("Create a saved snapshot from manuscript version history before checking research integrity.")}</p>}
  </main>;
}
