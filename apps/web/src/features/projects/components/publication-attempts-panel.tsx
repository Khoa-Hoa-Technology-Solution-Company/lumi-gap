import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { publicationStatusTransitions, type Conference, type PublicationAttemptItem, type PublicationAttemptStatus } from "@trend/shared-types";
import { Check, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { UserAvatar, getAvatarToneClass } from "@/components/ui/user-avatar";
import { cn } from "@/utils/cn";
import { useI18n } from "@/i18n";
import { formatSnapshotLabel } from "@/features/manuscripts/manuscript-version-history";
import { researchOutcomesApi, type AttemptDetails } from "../api/research-outcomes.api";
import { useWorkspaceResource } from "../hooks/use-workspace";
import { PublicationTarget } from "./publication-target";
import { projectSectionHref, useUnsavedWorkspace, WorkspaceError, WorkspaceLoading } from "./workspace-common";

const statuses = {
  NOT_SUBMITTED: ["Chưa nộp", "Not submitted"], SUBMITTED: ["Đã nộp", "Submitted"],
  UNDER_REVIEW: ["Đang phản biện", "Under review"], REVISION_REQUESTED: ["Yêu cầu chỉnh sửa", "Revision requested"],
  RESUBMITTED: ["Đã nộp lại", "Resubmitted"], ACCEPTED: ["Được chấp nhận", "Accepted"],
  REJECTED: ["Bị từ chối", "Rejected"], WITHDRAWN: ["Đã rút bài", "Withdrawn"], PUBLISHED: ["Đã công bố", "Published"],
} satisfies Record<PublicationAttemptStatus, [string, string]>;
const venues = {
  JOURNAL: ["Tạp chí", "Journal"], CONFERENCE: ["Hội nghị", "Conference"],
  WORKSHOP: ["Workshop", "Workshop"], PREPRINT: ["Kho preprint", "Preprint server"], OTHER: ["Khác", "Other"],
};
const verification = {
  SELF_DECLARED: ["Tự khai báo", "Self-declared"], EVIDENCE_ATTACHED: ["Có minh chứng", "Evidence attached"],
  EXTERNAL_METADATA: ["Khớp metadata Crossref", "Crossref metadata matched"], VERIFIED: ["Đã xác minh", "Verified"],
};
const preprintStates = new Set<PublicationAttemptStatus>(["NOT_SUBMITTED", "SUBMITTED", "PUBLISHED", "WITHDRAWN"]);
const label = "block space-y-1.5 text-sm font-medium text-foreground";
const select = "project-form-select h-9 w-full font-normal";
const inputDate = (value?: string | null) => value && /^\d{4}-\d\d-\d\d/.test(value) ? value.slice(0, 10) : "";
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

function PublicationEditor({ projectId, item, conference, isOwner, close, saved }: {
  projectId: string; item?: PublicationAttemptItem; conference?: Conference | null; isOwner: boolean; close: () => void; saved: () => void;
}) {
  const { language } = useI18n();
  const vi = language === "vi", ix = vi ? 0 : 1;
  const tr = (v: string, en: string) => vi ? v : en;
  const [venueName, setVenueName] = useState(item?.venueName ?? conference?.name ?? "");
  const [venueType, setVenueType] = useState<keyof typeof venues>(item?.venueType ?? (conference ? "CONFERENCE" : "JOURNAL"));
  const [status, setStatus] = useState<PublicationAttemptStatus>(item?.status ?? "SUBMITTED");
  const [manuscriptId, setManuscript] = useState(item?.manuscriptId ?? "");
  const [snapshotId, setSnapshot] = useState(item?.snapshotId ?? "");
  const [externalId, setExternalId] = useState(item?.externalSubmissionId ?? "");
  const [portal, setPortal] = useState(item?.externalUrl ?? "");
  const [submittedAt, setSubmitted] = useState(inputDate(item?.submittedAt) || today());
  const [author, setAuthor] = useState(item?.correspondingAuthorId ?? "");
  const [deadline, setDeadline] = useState(inputDate(item?.revisionDeadline));
  const [feedback, setFeedback] = useState(item?.publisherFeedback ?? "");
  const [acceptedAt, setAcceptedAt] = useState(inputDate(item?.acceptedAt));
  const [doi, setDoi] = useState(item?.doi ?? "");
  const [publicationUrl, setPublicationUrl] = useState(item?.publicationUrl ?? "");
  const [publishedAt, setPublished] = useState(inputDate(item?.publishedAt));
  const [publishedTitle, setPublishedTitle] = useState(item?.publishedTitle ?? "");
  const [authors, setAuthors] = useState(item?.publishedAuthors?.join("\n") ?? "");
  const [evidence, setEvidence] = useState(item?.evidenceVersionIds ?? []);
  const [correction, setCorrection] = useState(false);
  const [note, setNote] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [lookedUpDoi, setLookedUpDoi] = useState("");
  const [dirty, setDirty] = useState(false);
  const [clientKey] = useState(() => crypto.randomUUID());
  useUnsavedWorkspace(dirty);
  const references = useWorkspaceResource(projectId, "outcome-references", () => researchOutcomesApi.references(projectId));
  const referenceData = references.isError ? undefined : references.data;

  const currentTransitions = item?.status === "PUBLISHED" && venueType === "PREPRINT" ? ["WITHDRAWN" as const] : item ? publicationStatusTransitions[item.status] : [];
  const statusChoices = (item && !correction ? [item.status, ...currentTransitions] : Object.keys(statuses) as PublicationAttemptStatus[])
    .filter(value => venueType === "PREPRINT" ? preprintStates.has(value) : !(item?.status === "SUBMITTED" && value === "PUBLISHED" && !correction));
  const snapshots = referenceData?.snapshots.filter(snapshot => snapshot.workspaceId === manuscriptId) ?? [];
  const needsNewSnapshot = status === "RESUBMITTED" && item?.status !== status;
  const lookup = useMutation({
    mutationFn: () => researchOutcomesApi.lookupDoi(projectId, doi.trim()),
    onSuccess: metadata => {
      setLookedUpDoi(metadata.doi);
      setDoi(metadata.doi);
      if (!publishedTitle && metadata.title) setPublishedTitle(metadata.title);
      if (!publishedAt && metadata.publishedAt) setPublished(inputDate(metadata.publishedAt));
      if (!publicationUrl) setPublicationUrl(metadata.url);
      if (!authors.trim()) setAuthors(metadata.authors.join("\n"));
      setDirty(true);
    },
  });
  const mutation = useMutation({
    mutationFn: () => {
      const details: AttemptDetails = {
        status, snapshotId: snapshotId || undefined, externalSubmissionId: externalId.trim() || null,
        externalUrl: portal.trim() || null, publicationUrl: publicationUrl.trim() || null, revisionDeadline: deadline || null,
        publisherFeedback: feedback.trim() || null, doi: doi.trim() || null, acceptedAt: acceptedAt || null, publishedTitle: publishedTitle.trim() || null,
        publishedAt: publishedAt || null, publishedAuthors: authors.split("\n").map(name => name.trim()).filter(Boolean),
        evidenceVersionIds: evidence, clientKey, occurredAt: occurredAt || undefined,
        checkDoiMetadata: Boolean(lookedUpDoi && lookedUpDoi === doi.trim()),
        ...(isOwner ? { correspondingAuthorId: author || null } : {}),
      };
      return item ? researchOutcomesApi.updateAttempt(projectId, item.id, { ...details, expectedVersion: item.version, correction, note: note.trim() }) :
        researchOutcomesApi.createAttempt(projectId, { ...details, manuscriptId, venueName: venueName.trim(), venueType, submittedAt });
    },
    onSuccess: saved,
  });
  const formatSnap = (rawLabel: string) => formatSnapshotLabel(rawLabel, language).displayTitle;
  const missingCreateManuscript = !item && !manuscriptId;
  const missingVenueName = !item && venueName.trim().length < 2;
  const missingResubmitSnapshot = needsNewSnapshot && (!snapshotId || snapshotId === item?.snapshotId);
  const saveBlockedHint = missingCreateManuscript
    ? tr("Chọn bản thảo đã nộp để lưu.", "Choose a submitted manuscript to save.")
    : missingVenueName
      ? tr("Nhập tên nơi nộp (tối thiểu 2 ký tự).", "Enter a venue name (at least 2 characters).")
      : missingResubmitSnapshot
        ? tr("Chọn một phiên bản bản thảo mới hơn cho lần nộp lại.", "Choose a newer manuscript snapshot for resubmission.")
        : "";
  const toggleEvidence = (versionId: string) => {
    setEvidence(prev => (prev.includes(versionId) ? prev.filter(id => id !== versionId) : [...prev, versionId]));
    setDirty(true);
  };
  function submit(event: FormEvent) { event.preventDefault(); if (!mutation.isPending) mutation.mutate(); }

  return <form className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5" onChange={() => setDirty(true)} onSubmit={submit}>
    <div className="space-y-0.5">
      <h3 className="text-base font-semibold text-foreground">{item ? tr("Cập nhật lần nộp", "Update submission") + " · " + item.venueName : tr("Ghi nhận lần nộp bài", "Record a submission")}</h3>
      {!item && (
        <p className="text-xs text-muted-foreground">
          {tr("Điền các mục có dấu * để lưu tiến độ nộp bài của nhóm. Các thông tin còn lại là tùy chọn.", "Complete required (*) fields to record this submission. All other details are optional.")}
        </p>
      )}
    </div>

    <div className="grid gap-3 sm:grid-cols-2">
      {!item && <>
        <label className={label}>
          <span>{tr("Bản thảo đã nộp", "Submitted manuscript")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span>
          <select
            required
            className={select}
            value={manuscriptId}
            onChange={event => {
              const nextMs = event.target.value;
              setManuscript(nextMs);
              const latestSnap = referenceData?.snapshots.find(s => s.workspaceId === nextMs);
              setSnapshot(latestSnap?.id ?? "");
            }}
          >
            <option value="">{referenceData ? tr("Chọn bản thảo", "Choose a manuscript") : tr("Đang tải bản thảo…", "Loading manuscripts…")}</option>
            {referenceData?.manuscripts.map(manuscript => <option key={manuscript.id} value={manuscript.id}>{manuscript.name}</option>)}
          </select>
        </label>
        <label className={label}>
          <span>{tr("Phiên bản đã nộp", "Submitted snapshot")}{needsNewSnapshot ? <span className="ml-0.5 text-destructive" aria-hidden="true">*</span> : <span className="ml-1 text-xs font-normal text-muted-foreground">{tr("(tùy chọn)", "(optional)")}</span>}</span>
          <select
            required={needsNewSnapshot}
            disabled={!manuscriptId}
            className={select}
            value={snapshotId}
            onChange={event => setSnapshot(event.target.value)}
          >
            <option value="">{manuscriptId ? tr("Mặc định / Chọn phiên bản", "Default / Choose a snapshot") : tr("Chọn bản thảo trước", "Choose a manuscript first")}</option>
            {snapshots.map((snapshot, idx) => (
              <option key={snapshot.id} value={snapshot.id}>
                {idx === 0 ? `${formatSnap(snapshot.label)} (${tr("Mới nhất", "Latest")})` : formatSnap(snapshot.label)}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          <span>{tr("Loại nơi nộp", "Venue type")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span>
          <select className={select} value={venueType} onChange={event => {
            const value = event.target.value as keyof typeof venues;
            setVenueType(value);
            if (value === "PREPRINT" && !preprintStates.has(status)) setStatus("SUBMITTED");
          }}>
            {Object.entries(venues).map(([key, pair]) => <option key={key} value={key}>{pair[ix]}</option>)}
          </select>
        </label>
        <label className={label}>
          <span>{tr("Tên nơi nộp", "Venue name")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span>
          <Input
            value={venueName}
            placeholder={tr("VD: ACM SIGIR 2026, IEEE Access…", "e.g., ACM SIGIR 2026, IEEE Access…")}
            onChange={event => setVenueName(event.target.value)}
            required
            minLength={2}
            maxLength={300}
          />
        </label>
        <label className={label}>
          <span>{tr("Ngày nộp", "Submission date")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span>
          <Input required type="date" value={submittedAt} onChange={event => setSubmitted(event.target.value)} />
        </label>
      </>}
      {item && manuscriptId && (
        <label className={label}>
          <span>{tr("Phiên bản đã nộp", "Submitted snapshot")}{needsNewSnapshot ? <span className="ml-0.5 text-destructive" aria-hidden="true">*</span> : null}</span>
          <select required={needsNewSnapshot} className={select} value={snapshotId} onChange={event => setSnapshot(event.target.value)}>
            <option value="">{tr("Chọn phiên bản", "Choose a snapshot")}</option>
            {snapshots.map((snapshot, idx) => (
              <option key={snapshot.id} value={snapshot.id}>
                {idx === 0 ? `${formatSnap(snapshot.label)} (${tr("Mới nhất", "Latest")})` : formatSnap(snapshot.label)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={label}>
        <span>{tr("Trạng thái", "Status")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span>
        <select className={select} value={status} onChange={event => setStatus(event.target.value as PublicationAttemptStatus)}>
          {statusChoices.map(value => <option key={value} value={value}>
            {venueType === "PREPRINT" && value === "PUBLISHED" ? tr("Đã đăng preprint", "Preprint posted") : statuses[value][ix]}
          </option>)}
        </select>
      </label>
      {item && <label className={label}><span>{tr("Ngày thay đổi trạng thái", "Status change date")}</span><Input type="date" value={occurredAt} onChange={event => setOccurredAt(event.target.value)} /></label>}
    </div>

    {status === "REVISION_REQUESTED" && <div className="grid gap-3 border-t border-border/70 pt-3">
      <label className={label}><span>{tr("Hạn chỉnh sửa", "Revision deadline")}</span><Input type="date" value={deadline} onChange={event => setDeadline(event.target.value)} /></label>
      <label className={label}><span>{tr("Phản hồi từ nơi nộp", "Venue feedback")}</span><textarea className="project-form-textarea" value={feedback} maxLength={5000} onChange={event => setFeedback(event.target.value)} /></label>
    </div>}
    {status === "ACCEPTED" && <label className={label}><span>{tr("Ngày chấp nhận", "Acceptance date")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span><Input type="date" required value={acceptedAt} onChange={event => setAcceptedAt(event.target.value)} /></label>}
    {status === "PUBLISHED" && <fieldset className="grid gap-3 border-t border-border/70 pt-3 sm:grid-cols-2">
      <legend className="pr-2 text-sm font-semibold">{tr("Thông tin đã công bố", "Published details")}</legend>
      <label className={label}><span>DOI</span><Input value={doi} placeholder="10.1145/..." maxLength={200} onChange={event => setDoi(event.target.value)} /></label>
      <div className="self-end">
        <Button type="button" variant="outline" disabled={!doi.trim() || lookup.isPending} onClick={() => lookup.mutate()}>{tr("Tra metadata Crossref", "Look up Crossref metadata")}</Button>
      </div>
      {lookup.isError && <div className="sm:col-span-2"><WorkspaceError error={lookup.error} /></div>}
      {lookedUpDoi && <p role="status" className="text-xs text-muted-foreground sm:col-span-2">{tr("Đã lấy metadata. Hãy đối chiếu loại tài liệu, tiêu đề, tác giả và nơi công bố trước khi lưu.", "Metadata retrieved. Check the document type, title, authors, and venue before saving.")}</p>}
      <label className={label}><span>{tr("Đường dẫn công bố", "Publication URL")}</span><Input type="url" required={!doi.trim()} placeholder="https://..." value={publicationUrl} onChange={event => setPublicationUrl(event.target.value)} /></label>
      <label className={label}><span>{tr("Ngày công bố", "Publication date")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span><Input required type="date" value={publishedAt} onChange={event => setPublished(event.target.value)} /></label>
      <label className={label + " sm:col-span-2"}><span>{tr("Tiêu đề chính thức", "Published title")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span><Input required maxLength={400} value={publishedTitle} onChange={event => setPublishedTitle(event.target.value)} /></label>
      <label className={label + " sm:col-span-2"}><span>{tr("Tác giả chính thức, mỗi người một dòng", "Published authors, one per line")}<span className="ml-0.5 text-destructive" aria-hidden="true">*</span></span><textarea className="project-form-textarea" required value={authors} onChange={event => setAuthors(event.target.value)} /></label>
    </fieldset>}

    <div className="space-y-3 border-t border-border/70 pt-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {tr("Thông tin theo dõi bổ sung (tùy chọn)", "Optional tracking details")}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          <span>{tr("Mã bài nộp", "External submission ID")} <span className="text-xs font-normal text-muted-foreground">{tr("(tùy chọn)", "(optional)")}</span></span>
          <Input value={externalId} placeholder={tr("VD: SIGIR-2026-0142", "e.g., SIGIR-2026-0142")} maxLength={160} onChange={event => setExternalId(event.target.value)} />
        </label>
        <label className={label}>
          <span>{tr("Cổng nộp bài", "Submission portal")} <span className="text-xs font-normal text-muted-foreground">{tr("(tùy chọn)", "(optional)")}</span></span>
          <Input type="url" placeholder="https://openreview.net/…" value={portal} onChange={event => setPortal(event.target.value)} />
        </label>
        {isOwner && (
          <div className="space-y-2 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {tr("Tác giả liên hệ / người phụ trách", "Corresponding author / publication delegate")}{" "}
                <span className="text-xs font-normal text-muted-foreground">{tr("(tùy chọn)", "(optional)")}</span>
              </span>
              {author && (
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => { setAuthor(""); setDirty(true); }}
                >
                  {tr("Bỏ chọn", "Clear")}
                </button>
              )}
            </div>
            <div
              className="flex flex-wrap gap-2"
              role="radiogroup"
              aria-label={tr("Tác giả liên hệ / người phụ trách", "Corresponding author / publication delegate")}
            >
              {(referenceData?.members ?? []).map(person => {
                const selected = author === person.id;
                const hasDuplicateName =
                  (referenceData?.members ?? []).filter(m => m.name.trim().toLowerCase() === person.name.trim().toLowerCase()).length > 1;
                return (
                  <button
                    key={person.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setAuthor(selected ? "" : person.id);
                      setDirty(true);
                    }}
                    className={cn(
                      "inline-flex max-w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                      selected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background text-foreground hover:bg-muted/60",
                    )}
                  >
                    <UserAvatar
                      src={person.avatarUrl}
                      name={person.name}
                      className={cn(
                        "h-6 w-6 shrink-0 text-[10px]",
                        !person.avatarUrl && getAvatarToneClass(person.id),
                      )}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium leading-tight">{person.name}</span>
                      {(person.email && (hasDuplicateName || selected)) && (
                        <span className="block truncate text-[11px] leading-tight text-muted-foreground">{person.email}</span>
                      )}
                    </span>
                    {selected && <Check className="ml-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {referenceData?.outputVersions.length ? (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">
              {tr("Minh chứng và sản phẩm liên quan", "Related outputs & evidence")}{" "}
              <span className="text-xs font-normal text-muted-foreground">{tr("(tùy chọn)", "(optional)")}</span>
            </span>
            {evidence.length > 0 && (
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={() => { setEvidence([]); setDirty(true); }}
              >
                {tr(`Bỏ chọn (${evidence.length})`, `Clear (${evidence.length})`)}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("Phiên bản sản phẩm làm minh chứng", "Output versions used as evidence")}>
            {referenceData.outputVersions.map(option => {
              const active = evidence.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleEvidence(option.id)}
                  className={
                    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors " +
                    (active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-foreground hover:bg-muted/60")
                  }
                >
                  {active && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span className="max-w-[16rem] truncate">{option.title} · {option.versionLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>

    {item && <div className="space-y-2 border-t border-border/70 pt-3">
      {isOwner && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={correction} onChange={event => {
        setCorrection(event.target.checked);
        if (!event.target.checked) setStatus(item.status);
      }} />{tr("Sửa thông tin lịch sử", "Correct historical information")}</label>}
      <label className={label}><span>{correction ? tr("Lý do sửa", "Correction reason") : tr("Ghi chú", "Note")}{correction ? <span className="ml-0.5 text-destructive" aria-hidden="true">*</span> : null}</span>
        <textarea className="project-form-textarea" value={note} onChange={event => setNote(event.target.value)} required={correction} minLength={correction ? 5 : undefined} maxLength={2000} />
      </label>
    </div>}
    {references.isError && <WorkspaceError error={references.error} retry={() => void references.refetch()} />}
    {mutation.isError && <WorkspaceError error={mutation.error} />}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
      <span className="text-xs text-muted-foreground">{saveBlockedHint}</span>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close} disabled={mutation.isPending}>{tr("Hủy", "Cancel")}</Button>
        <Button type="submit" disabled={mutation.isPending || missingCreateManuscript || missingVenueName || missingResubmitSnapshot}>{mutation.isPending ? tr("Đang lưu…", "Saving…") : tr("Lưu lần nộp", "Save submission")}</Button>
      </div>
    </div>
  </form>;
}

export function PublicationAttemptsPanel({ projectId, isOwner, canEdit }: { projectId: string; isOwner: boolean; canEdit: boolean }) {
  const { language } = useI18n();
  const vi = language === "vi", ix = vi ? 0 : 1;
  const tr = (v: string, en: string) => vi ? v : en;
  const client = useQueryClient();
  const [editor, setEditor] = useState<"new" | PublicationAttemptItem | null>(null);
  const [deletingAttempt, setDeletingAttempt] = useState<PublicationAttemptItem | null>(null);
  const query = useWorkspaceResource(projectId, "publication-attempts", () => researchOutcomesApi.listAttempts(projectId));
  const target = useWorkspaceResource(projectId, "publication-target", () => researchOutcomesApi.getPublicationTarget(projectId));
  const deleteMutation = useMutation({
    mutationFn: (attempt: PublicationAttemptItem) => researchOutcomesApi.deleteAttempt(projectId, attempt.id),
    onSuccess: () => {
      setDeletingAttempt(null);
      toast.success(tr("Đã xóa bản ghi lần nộp bài", "Submission record deleted"));
      refresh();
    },
  });
  const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString(language) : value;
  const status = (value: PublicationAttemptStatus, preprint: boolean) => preprint && value === "PUBLISHED"
    ? tr("Đã đăng preprint", "Preprint posted") : statuses[value]?.[ix] ?? value;
  const projectPath = `/projects/${encodeURIComponent(projectId)}`;
  function refresh() {
    setEditor(null);
    void client.invalidateQueries({ predicate: query => query.queryKey[2] === projectId &&
      (query.queryKey[0] === "project" || ["publication-attempts", "completion-readiness"].includes(String(query.queryKey[3]))) });
    void client.invalidateQueries({ predicate: query => query.queryKey[0] === "academic-profile" &&
      ["me", "public", "handle", "portfolio"].includes(String(query.queryKey[1])) });
  }

  return <section className="space-y-4">
    {target.isLoading ? <WorkspaceLoading /> : target.isError ? <WorkspaceError error={target.error} retry={() => void target.refetch()} /> :
      <PublicationTarget projectId={projectId} conference={target.data ?? null} canManage={isOwner && canEdit && !editor} onChanged={() => target.refetch()} />}
    {isOwner && canEdit && !editor && <div className="flex justify-end"><Button size="sm" disabled={target.isLoading} onClick={() => setEditor("new")}><Plus size={15} />{tr("Ghi nhận lần nộp", "Record submission")}</Button></div>}
    {editor && <PublicationEditor key={editor === "new" ? "new" : editor.id} projectId={projectId} item={editor === "new" ? undefined : editor} conference={editor === "new" ? target.data : undefined} isOwner={isOwner} close={() => setEditor(null)} saved={refresh} />}
    {query.isLoading ? <WorkspaceLoading /> : query.isError ? <WorkspaceError error={query.error} retry={() => void query.refetch()} /> :
      !query.data?.length ? <p className="border-y py-6 text-sm text-muted-foreground">{tr("Chưa có lần nộp bài nào được ghi nhận.", "No publication submissions have been recorded.")}</p> :
      <ul className="divide-y border-y">
        {query.data.map(item => <li key={item.id} className="space-y-2 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 break-words">
              <h3 className="font-semibold">{item.publishedTitle || item.venueName}</h3>
              <p className="text-xs text-muted-foreground">{item.publishedTitle ? item.venueName + " · " : ""}{item.venueType ? venues[item.venueType][ix] + " · " : ""}{status(item.status, item.venueType === "PREPRINT")}</p>
              <p className="text-xs text-muted-foreground">{tr("Ngày nộp", "Submitted")} {date(item.submittedAt)} · {verification[item.verificationState][ix]}{item.externalSubmissionId ? ` · ${item.externalSubmissionId}` : ""}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {canEdit && (isOwner || item.canManage) && (
                <Button size="sm" variant="outline" disabled={Boolean(editor) || deleteMutation.isPending} onClick={() => setEditor(item)}>
                  {tr("Cập nhật", "Update")}
                </Button>
              )}
              {canEdit && isOwner && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={Boolean(editor) || deleteMutation.isPending}
                  onClick={() => {
                    deleteMutation.reset();
                    setDeletingAttempt(item);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{tr("Xóa", "Delete")}</span>
                </Button>
              )}
            </div>
          </div>
          {item.venueType === "PREPRINT" && <p className="text-xs text-muted-foreground">{tr("Preprint là bản đăng trước phản biện.", "This record tracks a preprint posting.")}</p>}
          {item.authorshipComparison?.status === "MISMATCH" && <p role="note" className="text-sm text-muted-foreground">{tr("Danh sách tác giả khác hồ sơ bản thảo. Hãy đối chiếu trước khi cập nhật ghi nhận tác giả.", "The published author list and manuscript attribution differ. Review both records before updating attribution.")}</p>}
          {item.publishedAuthors?.length ? <p className="text-sm">{item.publishedAuthors.join(", ")}</p> : null}
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-primary">
            {item.manuscriptId && <Link to={`${projectPath}/manuscripts/${item.manuscriptId}${item.snapshotId ? `?snapshot=${item.snapshotId}` : ""}`}>{tr("Bản thảo đã nộp", "Submitted manuscript")}</Link>}
            {item.externalUrl && <a href={item.externalUrl} target="_blank" rel="noreferrer">{tr("Cổng nộp bài", "Submission portal")}</a>}
            {(item.publicationUrl || item.doi) && <a href={item.publicationUrl ?? `https://doi.org/${encodeURI(item.doi!)}`} target="_blank" rel="noreferrer">{item.doi || tr("Bài đã công bố", "Published work")}</a>}
            {item.corpusPaperId && <Link to={`/papers/${item.corpusPaperId}`}>{tr("Đã có trong thư viện LumiGap", "Already in LumiGap corpus")}</Link>}
            {item.suggestAcademicProfile && <Link to="/profile">{tr("Xem xét ghi vào hồ sơ học thuật", "Review for academic profile")}</Link>}
            {Boolean(item.evidenceVersionIds?.length) && <Link to={projectSectionHref(projectId, "outcomes", { outcomeTab: "outputs" })}>{tr("Sản phẩm làm minh chứng", "Related research outputs")}</Link>}
          </div>
          {item.revisionDeadline && <p className="text-sm">{tr("Hạn chỉnh sửa", "Revision deadline")} · {date(item.revisionDeadline)}</p>}
          {item.publisherFeedback && <details className="text-sm"><summary className="cursor-pointer">{tr("Phản hồi từ nơi nộp", "Venue feedback")}</summary><p className="whitespace-pre-wrap pt-2">{item.publisherFeedback}</p></details>}
          {Boolean(item.history?.length) && <details className="text-sm">
            <summary className="cursor-pointer font-medium">{tr("Lịch sử lần nộp", "Submission history")} · {item.history?.length}</summary>
            <ol className="mt-2 space-y-2 border-t pt-2">
              {[...(item.history ?? [])].reverse().map(entry => <li key={entry.version}>
                <p>{status(entry.status, item.venueType === "PREPRINT")} · {date(entry.occurredAt)} · {entry.recordedBy.name}</p>
                {entry.note && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{entry.note}</p>}
              </li>)}
            </ol>
          </details>}
        </li>)}
      </ul>}

    <Dialog
      open={Boolean(deletingAttempt)}
      onOpenChange={open => {
        if (!open && !deleteMutation.isPending) setDeletingAttempt(null);
      }}
    >
      <DialogContent closeLabel={tr("Đóng", "Close")} data-no-i18n>
        <DialogHeader>
          <DialogTitle>{tr("Xóa bản ghi lần nộp bài", "Delete submission record")}</DialogTitle>
          <DialogDescription>
            {deletingAttempt
              ? tr(
                  `Bản ghi nộp bài tại "${deletingAttempt.publishedTitle || deletingAttempt.venueName}" sẽ bị xóa khỏi danh sách lần nộp, trang công khai và không gian cố vấn.`,
                  `The submission record for "${deletingAttempt.publishedTitle || deletingAttempt.venueName}" will be removed from the submissions list, public page, and mentor workspace.`,
                )
              : ""}
          </DialogDescription>
        </DialogHeader>
        {deleteMutation.isError && <WorkspaceError error={deleteMutation.error} />}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={deleteMutation.isPending}
            onClick={() => setDeletingAttempt(null)}
          >
            {tr("Hủy", "Cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!deletingAttempt || deleteMutation.isPending}
            onClick={() => deletingAttempt && deleteMutation.mutate(deletingAttempt)}
          >
            {deleteMutation.isPending ? tr("Đang xóa…", "Deleting…") : tr("Xóa bản ghi", "Delete record")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
