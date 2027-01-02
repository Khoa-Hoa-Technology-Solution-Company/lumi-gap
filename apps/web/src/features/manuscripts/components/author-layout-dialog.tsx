import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Copy, Download } from "lucide-react";
import {
  readLatexAuthorEntries, formatAuthorLatexSnippet, formatAcknowledgementsLatexSnippet,
  extractAcknowledgementsText, hasLatexInputs, resolveAuthorSources, type AuthorLayoutMode, type ManuscriptAttributionCheckView,
} from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { extractAcknowledgementExcerptForPerson, type AttributionDraftCarryOver, type PendingAttributionLatexProposal } from "../attribution-latex-insert";
import type { AuthorPdfIdentity } from "../attribution-pdf-check";
import { checkAuthorOrder, inspectAuthorSource, proposeAuthorFiles, titleLayout, type AuthorFileChange } from "../author-layout-proposal";
import { buildRepairDiffHunks } from "../latex-repair-diff";
import { manuscriptsApi, saveDownload } from "../manuscripts.api";
import { projectsApi } from "@/features/projects/api/projects.api";
import { authorFieldIssue, normalizeAuthorOrcid, visibleAuthorContacts, type EmailVisibility, type LayoutAuthor, type MemberContact } from "../author-contacts";
import { AuthorContactFields, AuthorEmailVisibility } from "./author-contact-fields";
import { AttributionAuthorFields } from "./attribution-author-fields";
import { AttributionContributors } from "./attribution-contributors";
import { AttributionWorkRecords } from "./attribution-work-records";
import { AuthorLayoutOptions } from "./author-layout-options";

const field = "mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm";
const hint = "text-xs leading-relaxed text-muted-foreground";
type Props = {
  project: string; manuscript: string; viewer: string; path: string; title: string;
  source: string; sequence: number; snapshot?: string; pending?: { draft: AttributionDraftCarryOver; sourceSnapshotId?: string } | null;
  collaborators?: { id: string; name: string }[];
  canApply: boolean; unavailable: string; onClose: () => void;
  onCompile?: (identity: AuthorPdfIdentity) => void;
  syncFromDeclaration?: boolean;
  onApply: (before: string, after: string, sequence: number, proposal?: PendingAttributionLatexProposal,
    batch?: { version: number; changes: AuthorFileChange[] }) => boolean | Promise<boolean>;
};

interface Preview {
  before: string;
  sequence: number;
  snapshot?: string;
  version?: number;
  changes: AuthorFileChange[];
}

function teamDraft(check: ManuscriptAttributionCheckView): AttributionDraftCarryOver {
  const prior = check.checkId ? check : check.inheritedDraft ?? check;
  return {
    proposedAuthors: prior.proposedAuthors.map((author, index) => ({
      userId: author.userId, order: index + 1, displayName: author.displayName || author.name,
      email: author.email, affiliation: author.affiliation, orcid: author.orcid,
      corresponding: author.corresponding, creditRoles: author.creditRoles, rationale: author.rationale,
    })),
    acknowledgements: prior.acknowledgements,
    omittedContributors: prior.omittedContributors.map(({ userId, justification }) => ({ userId, justification })),
    publicationPolicy: prior.publicationPolicy ?? check.publicationPolicy ??
      { name: "Team publication policy", version: "1", requireAcknowledgementPermission: true },
  };
}

export function AuthorLayoutDialog(props: Props) {
  const { project, manuscript, viewer, path, source, sequence, snapshot, pending, canApply, unavailable, onClose } = props;
  const vi = useI18n().language === "vi";
  const linked = canApply && hasLatexInputs(source);
  const sources = useQuery({
    queryKey: ["author-layout-sources", viewer, project, manuscript, path, sequence],
    queryFn: () => manuscriptsApi.authorLayoutSources(project, manuscript),
    enabled: linked && !unavailable, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  const bundle = linked ? sources.data : undefined;
  const mainMatches = !linked || (bundle?.main === path && bundle.files.some(file => file.path === path && file.text === source));
  const layout = useMemo(() => resolveAuthorSources({ path, text: source }, bundle?.files ?? []), [path, source, bundle]);
  const { facts, traits, names } = useMemo(() => inspectAuthorSource(layout.combined), [layout]);
  const [chosenMode, setMode] = useState<AuthorLayoutMode>();
  const [title, setTitle] = useState(props.title);
  const [manual, setManual] = useState<LayoutAuthor[]>();
  const initialRows = useMemo<LayoutAuthor[]>(() => {
    const initial = readLatexAuthorEntries(layout.combined);
    return initial.length ? initial : [{ name: "" }];
  }, [layout]);
  const [editedDraft, setEditedDraft] = useState<AttributionDraftCarryOver>();
  const [chosenVisibility, setVisibility] = useState<EmailVisibility>();
  const visibility = chosenVisibility ?? (props.syncFromDeclaration && !initialRows.some(a => a.email) ? "none"
    : props.syncFromDeclaration && initialRows.every(a => a.email) && initialRows.length > 1 ? "all" : "corresponding");
  const [useManual, setUseManual] = useState(false);
  const [ackName, setAckName] = useState("");
  const [contribution, setContribution] = useState("");
  const heading = useMemo(() => titleLayout(layout.combined), [layout]);
  const [applying, setApplying] = useState(false);
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const declaration = useQuery({
    queryKey: ["author-layout-declaration", viewer, project, manuscript, snapshot],
    queryFn: () => manuscriptsApi.attributionCheck(project, manuscript, snapshot!),
    enabled: canApply && !!snapshot, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  const fallback = useQuery({
    queryKey: ["author-layout-members", viewer, project, manuscript],
    queryFn: () => projectsApi.detail(project),
    enabled: canApply && (!snapshot || declaration.isError), gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  // The last snapshot can be read-only while its owner edits a newer live draft.
  const check = canApply && (declaration.data?.viewerCanManage || declaration.data?.viewerIsProjectOwner)
    && !declaration.data.attributionLockSnapshotId ? declaration.data : undefined;
  const prior = check?.checkId ? check : check?.inheritedDraft;
  const initialDraft = useMemo(() => check && teamDraft(check), [check]);
  const draft = editedDraft ?? pending?.draft ?? initialDraft;
  const team = !!check && !!draft && !useManual;
  const mode = chosenMode ?? (facts.anonymous || (team && draft.publicationPolicy.doubleBlind) ? "anonymous" : "identified");
  const people = [...(check?.detectedContributors ?? []), ...(check?.eligibleProjectParticipants ?? [])];
  const peopleById = Object.fromEntries(people.map(person => [person.userId, person]));
  const saved: LayoutAuthor[] = (draft?.proposedAuthors ?? []).map(a => ({
    userId: a.userId, name: a.displayName ?? "", email: a.email, affiliation: a.affiliation,
    orcid: a.orcid, corresponding: a.corresponding,
  }));
  const thanks = team ? draft.acknowledgements : [];
  const latexThanks = useMemo(() => extractAcknowledgementsText(layout.combined), [layout]);
  const byId = new Map<string, MemberContact>();
  for (const person of props.collaborators ?? []) byId.set(person.id, { userId: person.id, name: person.name });
  for (const participant of fallback.data?.members ?? []) {
    if ((participant.status && participant.status !== "ACTIVE") || typeof participant.targetId === "string") continue;
    const user = participant.targetId;
    if (user.fullName) byId.set(user._id, { userId: user._id, name: user.fullName, email: user.email });
  }
  for (const person of people) {
    if (person.membershipStatus !== "OWNER" && person.membershipStatus !== "ACTIVE") continue;
    const match = saved.find(entry => entry.userId === person.userId);
    byId.set(person.userId, {
      userId: person.userId, name: match?.name || person.name, email: match?.email || person.email,
      affiliation: match?.affiliation || person.affiliation, orcid: match?.orcid,
    });
  }
  const rows: LayoutAuthor[] = team ? saved : manual ?? initialRows;
  const writeAuthors = team ? saved.length > 0 : !!manual || !names.length || initialRows.some(row => row.email && !row.corresponding);
  const authors = visibleAuthorContacts(rows.map(row => ({ ...row, orcid: normalizeAuthorOrcid(row.orcid ?? "") })), visibility);
  const sync = team && saved.length ? checkAuthorOrder(layout.combined, saved.map(a => a.name)) : undefined;
  const anonymous = mode === "anonymous", separate = mode === "separate";
  const manualThanks = ackName.trim() || contribution.trim() ? [{ name: ackName.trim(), contributionSummary: contribution }] : [];
  const acks = mode === "identified" ? (team ? thanks : manualThanks) : [];
  const conflictingThanks = acks.filter(ack => {
    const summary = ack.contributionSummary.trim().toLowerCase();
    if (!summary) return false;
    const existing = extractAcknowledgementExcerptForPerson(latexThanks, ack.name);
    return existing && !existing.toLowerCase().includes(summary);
  });
  const needsTitle = !anonymous && !separate && heading.supported && heading.addTitle;
  const syntax = anonymous
    ? traits.documentClass === "acmart" ? "\\documentclass[review,anonymous]{acmart}" : "\\author{Anonymous Authors}"
    : formatAuthorLatexSnippet(authors.some(a => a.name) ? authors : ["An Nguyen", "Binh Tran"], true, separate ? "article" : traits.documentClass);
  const example = anonymous || separate ? syntax : syntax + "\n\n" + formatAcknowledgementsLatexSnippet(
    thanks.length ? thanks : [{ name: ackName.trim() || "Minh Tran", contributionSummary: contribution || (vi ? "góp ý về phương pháp" : "methodological feedback") }],
    { language: vi ? "vi" : "en", documentClass: traits.documentClass });
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setNotice(vi ? "Đã sao chép." : "Copied."); }
    catch { setNotice(vi ? "Hãy chọn và sao chép đoạn mã thủ công." : "Select and copy the code manually."); }
  };
  const propose = () => {
    if (acks.some(a => !a.name.trim())) {
      setNotice(vi ? "Nhập tên người cần cảm ơn." : "Enter the name of the person to thank."); return;
    }
    if (!anonymous && (writeAuthors || separate)) {
      const ackOnly = !separate && acks.length > 0 && rows.length === 1 &&
        !rows[0]?.name.trim() && !rows[0]?.email && !rows[0]?.affiliation && !rows[0]?.orcid;
      const invalid = rows.findIndex(person => authorFieldIssue(person));
      if (!ackOnly && invalid >= 0) {
        const issue = authorFieldIssue(rows[invalid]!);
        const label = issue === "name" ? (vi ? "họ và tên" : "name") : issue === "email" ? "email" : "ORCID";
        setNotice(vi ? "Kiểm tra " + label + " của tác giả thứ " + (invalid + 1) + "." : "Check the " + label + " of author " + (invalid + 1) + ".");
        return;
      }
    }
    if ((separate || (needsTitle && authors.some(a => a.name))) && !title.trim()) {
      setNotice(vi ? "Nhập tên bài để hiển thị trên trang đầu." : "Enter the paper title for the first page.");
      return;
    }
    const result = proposeAuthorFiles(layout, {
      mode, title, authors: authors.filter(a => a.name), acknowledgements: acks, writeAuthors, contacts: true,
      makeTitle: !anonymous && !separate, language: traits.isVietnamese ? "vi" : "en",
    });
    if (result.reason) {
      const reasons = vi ? {
        ambiguous: "Không xác định được tệp cần sửa. Hãy kiểm tra các lệnh nhập tệp và chỉnh thủ công theo mẫu.",
        custom: "Chưa nhận diện được mẫu chuẩn. Hãy xem hướng dẫn và sửa thủ công theo mẫu nơi nộp.",
        complex: "Khối tác giả có cấu trúc riêng. Hãy đối chiếu mã mẫu và sửa thủ công để giữ nguyên thông tin.",
        empty: "Nhập tên tác giả và tiêu đề nếu cần tạo trang riêng.",
        same: "Chưa có thay đổi. Kiểm tra các lựa chọn và mã hiện tại.",
      } : {
        ambiguous: "Could not identify a unique target file. Check includes and edit the template manually.",
        custom: "Unknown document layout. Consult the venue template and edit manually.",
        complex: "Custom author block detected. Review the example and edit manually to preserve details.",
        empty: "Enter author names and a title for a separate page.",
        same: "No changes. Check your choices and the current source.",
      };
      setNotice(reasons[result.reason]); return;
    }
    if (!team && !result.changes.length && !props.onCompile) {
      setNotice(vi ? "LaTeX đã khớp với thông tin vừa nhập." : "The source already matches these details.");
      return;
    }
    setNotice("");
    setPreview({ before: source, changes: result.changes, sequence, snapshot, version: bundle?.version });
  };
  const stale = preview && (preview.sequence !== sequence || preview.before !== source || preview.snapshot !== snapshot || preview.version !== bundle?.version);
  const diffs = useMemo(() => preview && !separate ? preview.changes.map(change => ({
    path: change.path, hunks: buildRepairDiffHunks(change.before, change.content, 1, 1),
  })) : [], [preview, separate]);
  const choose = (value: AuthorLayoutMode) => { setMode(value); setNotice(""); };
  const loading = (canApply && !!snapshot && declaration.isLoading) || (linked && sources.isLoading);
  const previewStarted = useRef(false);
  useEffect(() => {
    if (!props.syncFromDeclaration || previewStarted.current || !pending?.draft || !team ||
        loading || unavailable || !mainMatches || anonymous || !canApply) return;
    previewStarted.current = true;
    propose();
  }, [props.syncFromDeclaration, pending, team, loading, unavailable, mainMatches, anonymous, canApply, propose]);
  async function apply(keepSource = false) {
    const change: Preview | undefined = keepSource ? { before: source, changes: [], sequence } : preview;
    if (!change || applying) return;
    const proposal = team ? {
      projectId: project, manuscriptId: manuscript, sourceSnapshotId: pending?.sourceSnapshotId ?? check.snapshotId,
      authors: saved, authorNames: saved.map(a => a.name),
      acknowledgements: thanks.map(({ name, contributionSummary }) => ({ name, contributionSummary })),
      draft: { ...draft, publicationPolicy: separate ? draft.publicationPolicy : { ...draft.publicationPolicy, doubleBlind: anonymous } },
      preparedBy: viewer, createdAt: Date.now(),
    } : undefined;
    const mainAfter = change.changes.find(file => file.path === path)?.content ?? change.before;
    setApplying(true);
    try {
      const success = change.version !== undefined && change.changes.length
        ? await props.onApply(change.before, mainAfter, change.sequence, proposal, { version: change.version, changes: change.changes })
        : await props.onApply(change.before, mainAfter, change.sequence, proposal);
      if (success && !keepSource) {
        props.onCompile?.({
          anonymous,
          declared: team ? draft.proposedAuthors : undefined,
          authors: anonymous ? [...new Set([...names, ...rows.map(a => a.name)].filter(Boolean))] : rows.map(a => a.name).filter(Boolean),
          acknowledged: (team ? thanks : manualThanks).map(a => a.name).filter(Boolean),
          affiliations: rows.flatMap(a => a.affiliation?.trim() ? [a.affiliation.trim()] : []),
        });
      }
      if (!success) setNotice(vi ? "Kiểm tra đồng bộ và quyền chỉnh sửa trước khi áp dụng." : "Check synchronization and editing access.");
    } catch (error) {
      setPreview(undefined);
      setNotice(error instanceof Error && error.message === "DRAFT_CONFLICT"
        ? (vi ? "Bản khai đã thay đổi ở nơi khác. Hãy tải lại trang để xem bản mới nhất." : "The draft changed elsewhere. Reload to see the latest version.")
        : error instanceof Error && error.message === "DRAFT_SAVE_FAILED"
          ? (vi ? "Chưa lưu được bản khai. Hãy kiểm tra kết nối và thử lại." : "Could not save the draft. Check your connection and try again.")
          : (vi ? "Chưa thể áp dụng. Hãy kiểm tra lại nguồn mới nhất và xem trước lần nữa." : "Could not apply. Check the latest source and preview again."));
      if (linked) void sources.refetch();
    } finally {
      setApplying(false);
    }
  }
  return <Dialog open onOpenChange={open => { if (!open && !applying) onClose(); }}>
    <DialogContent data-no-i18n className="max-w-3xl grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-4 sm:p-6" closeLabel={vi ? "Đóng" : "Close"}>
      <DialogHeader className="pr-7 text-left">
        <DialogTitle>{preview ? (vi ? "Xem trước thay đổi" : "Preview changes") : (vi ? "Tác giả & đóng góp" : "Authors & contributions")}</DialogTitle>
        <DialogDescription className="break-words">
          {path} · {facts.template || (vi ? "Chưa rõ mẫu" : "Unknown template")} · {facts.authorCount} {vi ? "tác giả trong bản thảo" : "authors in the manuscript"}
          {facts.hasAcknowledgements && (vi ? " · Có lời cảm ơn" : " · Acknowledgments found")}
        </DialogDescription>
      </DialogHeader>
      <div key={preview ? "preview" : "form"} className="min-h-0 overflow-y-auto overscroll-contain pr-1 [overflow-wrap:anywhere]">
      {loading ? <p role="status" className={hint}>{vi ? "Đang tải danh sách đóng góp…" : "Loading contributors…"}</p>
        : !preview ? <div className="min-w-0 space-y-4 text-sm">
        <fieldset className="space-y-2">
          <AuthorLayoutOptions name="author-layout" vi={vi} mode={mode} onChange={choose} includeTitlePage />
          {!team && <p className={hint}>{vi ? "Chế độ thủ công chỉ cập nhật LaTeX." : "Manual mode only updates LaTeX."}</p>}
        </fieldset>
        <div className="space-y-1.5 rounded-md bg-muted/60 px-3 py-2 text-xs leading-relaxed">
          {!facts.supported && <p>{vi ? "Mẫu riêng. Chỉ dùng ví dụ để tham khảo và đối chiếu với nơi nộp." : "Custom class. Check examples against the venue template."}</p>}
          {anonymous ? <p>{vi ? "Kiểm tra cả đơn vị, email, lời cảm ơn, hình ảnh và thuộc tính PDF. Không chia sẻ ZIP gốc." : "Review affiliations, email, acknowledgments, images and PDF properties. Do not share the original ZIP."}</p>
            : separate ? <p>{vi ? "Tạo tệp title-page.tex độc lập. Tệp chính giữ nguyên, hãy kiểm tra xem có cần ẩn tên trong đó không." : "Create a standalone title-page.tex. Check whether the unchanged main file must be anonymous."}</p>
            : heading.supported ? <p>{heading.cover
              ? (vi ? "Bản thảo dựng từ PDF. Hệ thống sẽ thêm trang tiêu đề có tên tác giả trước các trang gốc." : "A title page with the authors will precede the original PDF pages.")
              : heading.addHeading ? (vi ? "Tiêu đề và tên tác giả sẽ xuất hiện ở đầu bài." : "The title and authors will appear at the start of the paper.")
              : (vi ? "Giữ bố cục tiêu đề hiện tại và cập nhật danh sách tác giả." : "Keep the current title layout and update the author list.")}</p>
            : facts.supported && <p>{vi ? "Trang tiêu đề tùy chỉnh. Hãy sửa trực tiếp theo mẫu để giữ bố cục." : "Custom title page. Edit it directly to preserve its layout."}</p>}
          {facts.anonymous && !anonymous && <p>{vi ? "Mã nguồn có dấu hiệu ẩn danh. Kiểm tra tùy chọn của mẫu trước khi công khai tên." : "The source uses anonymous markers. Check class options before identifying authors."}</p>}
          {team && !anonymous && names.length > 0 && (!sync || !sync.authorsInSync) && <p className="font-medium">
            {vi ? "Thứ tự hiện tại trong LaTeX: " : "Current LaTeX order: "}{names.join(" · ")}
          </p>}
        </div>
        {declaration.isError && <div className="flex flex-wrap items-center gap-2 text-xs">
          {vi ? "Chưa tải được thông tin đóng góp." : "Could not load contributions."}
          <Button type="button" variant="outline" size="sm" onClick={() => void declaration.refetch()}>{vi ? "Thử lại" : "Retry"}</Button>
        </div>}
        {!mainMatches && !separate && !unavailable && <div role="alert" className="flex flex-wrap items-center gap-2 text-xs">
          {vi ? "Chưa đọc được các tệp LaTeX cùng phiên bản." : "Could not load matching LaTeX files."}
          <Button type="button" size="sm" variant="outline" disabled={sources.isFetching} onClick={() => void sources.refetch()}>
            {vi ? "Tải lại" : "Reload"}
          </Button>
        </div>}
        {canApply && !snapshot && <p className={hint}>{vi ? "Lưu phiên bản đầu tiên để phân loại người đóng góp và chọn vai trò CRediT." : "Save a first version to classify contributors and select CRediT roles."}</p>}
        {(separate || needsTitle) && <label className="block">{vi ? "Tên bài" : "Paper title"}<input className={field} value={title} onChange={e => setTitle(e.target.value)} /></label>}
        {check && <div className="flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
          {[false, true].map(manualMode => <Button key={String(manualMode)} type="button"
            variant={useManual === manualMode ? "outline" : "ghost"} size="sm" aria-pressed={useManual === manualMode}
            onClick={() => { setUseManual(manualMode); setNotice(""); }}>
            {manualMode ? (vi ? "Nhập thủ công" : "Manual entry") : (vi ? "Khai báo theo nhóm" : "Team declaration")}
          </Button>)}
        </div>}
        {team && <>
          <p className={hint}>
            {pending ? (vi ? "Đang dùng bản khai nháp của bạn. " : "Using your draft. ")
              : prior?.sourceVersion ? (vi ? `Đã điền từ khai báo v${prior.sourceVersion}. ` : `Prefilled from v${prior.sourceVersion}. `) : null}
            {vi ? `Danh sách đóng góp dựa trên v${check.sourceVersion}. Lưu bản khai nháp hoặc áp dụng vào LaTeX, rồi chọn “Kiểm tra PDF và gửi”.`
              : `Contributors are based on v${check.sourceVersion}. Save the draft or apply changes to LaTeX, then select “Review PDF and send”.`}
          </p>
          <AttributionWorkRecords key={check.snapshotId} projectId={project} check={check} />
          <AttributionContributors compact detected={check.detectedContributors} participants={check.eligibleProjectParticipants}
            viewerId={viewer} peopleById={peopleById} draft={draft}
            onChange={next => { setEditedDraft(next); setNotice(""); }} />
          <AttributionAuthorFields authors={draft.proposedAuthors} acknowledgements={draft.acknowledgements}
            onAuthors={proposedAuthors => { setEditedDraft({ ...draft, proposedAuthors }); setNotice(""); }}
            onAcknowledgements={acknowledgements => { setEditedDraft({ ...draft, acknowledgements }); setNotice(""); }}
            disabled={false} viewerId={viewer} peopleById={peopleById} policy={draft.publicationPolicy}
            latexAcknowledgementsText={latexThanks} />
          {!anonymous && <AuthorEmailVisibility vi={vi} value={visibility} onChange={setVisibility} />}
        </>}
        {!anonymous && <>
          {!team && <AuthorContactFields vi={vi} rows={rows}
            members={[...byId.values()]} visibility={visibility}
            onVisibility={value => { setManual(rows); setVisibility(value); setNotice(""); }}
            onChange={next => { setManual(next); setNotice(""); }} />}
          {!separate && <>
            {!team && <fieldset className="space-y-2">
              <legend className="font-medium">{vi ? "Lời cảm ơn (tùy chọn)" : "Acknowledgments (optional)"}</legend>
              <label className="block">{vi ? "Người được cảm ơn" : "Person to thank"}<input className={field} maxLength={160} value={ackName} onChange={e => setAckName(e.target.value)} /></label>
              <label className="block">{vi ? "Đóng góp (không ghi tên)" : "Contribution (omit names)"}<input className={field} maxLength={600} value={contribution} onChange={e => setContribution(e.target.value)} /></label>
            </fieldset>}
          </>}
        </>}
        {conflictingThanks.length > 0 && <p role="status" className="text-xs leading-relaxed text-muted-foreground">
          {vi ? "Lời cảm ơn trong LaTeX có nội dung khác. Hãy sửa trực tiếp nếu cần cập nhật cho "
            : "The existing wording differs. Edit the LaTeX directly to update the acknowledgment for "}
          {conflictingThanks.map(ack => ack.name).join(", ")}.
        </p>}
        <details className="rounded-lg border px-3 py-2.5">
          <summary className="cursor-pointer font-medium">{vi ? "Hướng dẫn cú pháp" : "Syntax guide"}</summary>
          <p className="my-2 text-xs leading-relaxed">{anonymous
            ? (vi ? "Ưu tiên tùy chọn ẩn danh của mẫu. Tên thật vẫn được khai trong LumiGap." : "Prefer the venue’s anonymous option. Keep real names in LumiGap.")
            : traits.documentClass === "acmart" && !separate ? (vi ? "Mỗi người dùng một lệnh \\author, tiếp theo là \\affiliation và \\email." : "Use one \\author per person followed by \\affiliation and \\email.")
            : traits.documentClass === "IEEEtran" && !separate ? (vi ? "Dùng \\IEEEauthorblockN cho tên và \\IEEEauthorblockA cho đơn vị trong mẫu hội nghị." : "Use \\IEEEauthorblockN for names and \\IEEEauthorblockA for affiliations in the conference template.")
            : traits.documentClass === "llncs" && !separate ? (vi ? "Dùng \\inst để nối tác giả với đơn vị trong \\institute." : "Use \\inst to link authors to entries in \\institute.")
            : (vi ? "Với mẫu article, thường đặt \\author sau \\title và dùng \\and giữa các tác giả." : "In article, \\author usually follows \\title. Separate authors with \\and.")}</p>
          {!anonymous && !separate && <p className={hint}>{vi
            ? "Có thể khai báo trong tệp chính hoặc tệp con được gọi bằng \\input hay \\include. Lời cảm ơn thường đặt trước tài liệu tham khảo, tùy mẫu nơi nộp."
            : "Use the main file or a file loaded with \\input or \\include. Acknowledgments usually precede references. Follow the venue template."}</p>}
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{example}</pre>
          <Button size="sm" type="button" variant="ghost" onClick={() => void copy(example)}><Copy />{vi ? "Sao chép mẫu" : "Copy example"}</Button>
        </details>
      </div> : <div className="space-y-3 text-sm">
        {!preview.changes.length && <p>{vi ? "Mã LaTeX đã khớp với lựa chọn của bạn." : "The LaTeX source already matches your selection."}</p>}
        {!separate && !anonymous && heading.cover && authors.some(a => a.name) && <p className="font-medium">
          {vi ? "Thêm trang tiêu đề trước nội dung gốc" : "Add a title page before the original content"}
        </p>}
        {separate ? <pre className="whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{preview.changes[0]?.content}</pre> :
          diffs.map(diff => <section key={diff.path} className="min-w-0 space-y-2">
            <h3 className="break-all font-mono text-xs font-semibold">{diff.path}</h3>
            {diff.hunks.map(hunk => <pre key={hunk.id} className="overflow-x-auto rounded-md border py-2 text-xs">{hunk.lines.map((line, index) =>
            <span key={index} className={"block px-3 " + (line.kind === "removed" ? "bg-destructive/10 text-destructive" : line.kind === "added" ? "bg-primary/10 text-primary" : "text-muted-foreground")}>
              {line.kind === "removed" ? "− " : line.kind === "added" ? "+ " : "  "}{line.text || " "}
            </span>)}</pre>)}
          </section>)}
        <p className={hint}>{separate ? (vi ? "Biên dịch tệp riêng bằng XeLaTeX hoặc LuaLaTeX nếu có tên tiếng Việt." : "Use XeLaTeX or LuaLaTeX for Unicode names.")
          : props.onCompile ? (vi ? "PDF sẽ được biên dịch để bạn xem lại. Chưa gửi yêu cầu xác nhận." : "The PDF will be compiled for review. No confirmation request will be sent.")
          : (vi ? "Trình biên dịch chưa sẵn sàng. Bạn vẫn có thể lưu thay đổi và biên dịch sau." : "Compiler unavailable. You can still save the changes and compile later.")}</p>
      </div>}
      </div>
      <div className="space-y-2 border-t pt-3">
      {(!canApply || unavailable || stale || notice) && <p role="status" className="text-sm text-muted-foreground">
        {stale ? (vi ? "Nguồn đã thay đổi. Quay lại để xem trước phiên bản mới." : "Source changed. Go back and preview again.") : unavailable || notice ||
          (vi ? "Chỉ chủ dự án có thể chèn tự động. Bạn vẫn có thể xem và sao chép mẫu." : "Only the owner can insert automatically. You can still view and copy examples.")}
      </p>}
      <DialogFooter className="flex-wrap gap-2">
        <Button disabled={applying} className={preview ? undefined : "hidden sm:inline-flex"} variant="ghost" type="button" onClick={() => { if (preview) { setPreview(undefined); setNotice(""); } else onClose(); }}>
          {preview && <ArrowLeft />}{preview ? (vi ? "Quay lại" : "Back") : (vi ? "Đóng" : "Close")}
        </Button>
        {team && !preview && <Button type="button" variant="outline" disabled={!!unavailable || applying} onClick={() => apply(true)}>
          {vi ? "Lưu bản khai nháp" : "Save authorship draft"}
        </Button>}
        {!preview ? <Button type="button" disabled={!!unavailable || loading || (!separate && !mainMatches)} onClick={propose}>{vi ? "Xem trước thay đổi" : "Preview changes"}</Button>
          : separate ? <Button type="button" disabled={!!stale} onClick={() => saveDownload(new Blob([preview.changes[0]!.content], { type: "text/plain;charset=utf-8" }), "title-page.tex")}><Download />{vi ? "Tải trang tiêu đề" : "Download title page"}</Button>
          : canApply && <Button type="button" disabled={!!stale || !!unavailable || applying} onClick={() => apply()}>
            {props.onCompile ? (preview.changes.length ? (vi ? "Áp dụng và biên dịch PDF" : "Apply and compile PDF") : (vi ? "Biên dịch PDF" : "Compile PDF"))
              : !preview.changes.length ? (vi ? "Lưu bản khai nháp" : "Save authorship draft") : (vi ? "Áp dụng vào LaTeX" : "Apply to LaTeX")}
          </Button>}
      </DialogFooter>
      </div>
    </DialogContent>
  </Dialog>;
}
