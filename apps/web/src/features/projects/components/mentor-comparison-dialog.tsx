import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { AvailableMentor } from "@trend/shared-types";
import { ArrowUpRight, FileSearch, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/user-avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import {
  formatPublicationAttribution, formatPublicationProvider, formatPublicationScope,
  getLecturerInitials, isDemoLecturer, NEED_PRIORITY_LABELS,
} from "./mentor-recommendation-helpers";
import {
  buildMentorComparison, comparisonAvailability, comparisonAvailabilityLabel, comparisonCanInvite, comparisonSafeHref, comparisonVisibleRows,
  type ComparisonRow, type ComparisonValue, type SharedComparisonNote,
} from "./mentor-comparison-model";
import { comparisonOriginLabel, comparisonTermKey, relevanceLabel, type ComparisonTerm } from "./mentor-comparison-relevance";
import "../mentor-discovery.css";

interface MentorComparisonDialogProps {
  mentors: AvailableMentor[];
  canInvite: boolean;
  onRemove: (mentorId: string) => void;
  onAssess: (mentor: AvailableMentor) => void;
  onInvite: (mentor: AvailableMentor) => void;
  onClose: () => void;
}

function Term({ term, isVi, sharedAcrossCandidates = false }: { term: ComparisonTerm; isVi: boolean; sharedAcrossCandidates?: boolean }) {
  const source = term.origins.map(origin => comparisonOriginLabel(origin, isVi)).join(" · ");
  if (!term.relevance) {
    return (
      <span
        className={sharedAcrossCandidates ? "is-shared-term" : "is-distinct-term"}
        title={source}
      >
        {term.text}
      </span>
    );
  }
  const label = relevanceLabel(term.relevance.kind, isVi);
  return <mark className={`mentor-comparison-term is-${term.relevance.kind}`} data-relevance={term.relevance.kind} title={[label, ...term.relevance.needTitles, source].filter(Boolean).join(" · ")}>
    {term.text}<span className="sr-only"> ({label})</span>
  </mark>;
}

function EvidenceText({ text, terms, isVi }: { text: string; terms: ComparisonTerm[]; isVi: boolean }) {
  return <>{text.split(/([,;·|\n])/).map((part, index) => {
    const term = terms.find(t => t.relevance && comparisonTermKey(t.text) === comparisonTermKey(part));
    return term ? <Term key={index} term={{ ...term, text: part }} isVi={isVi} /> : part;
  })}</>;
}

function ComparisonCell({
  value,
  isVi,
  sharedTermKeys,
  rowKind,
}: {
  value: ComparisonValue;
  isVi: boolean;
  sharedTermKeys?: ReadonlySet<string>;
  rowKind?: "metric" | "default";
}) {
  const termList = !value.relationship && Boolean(value.terms?.length);
  return <div className={`mentor-comparison-value ${value.missing ? "is-missing" : ""} ${rowKind === "metric" && !value.missing ? "is-metric" : ""}`}>
    {value.relevance && <p className={`mentor-comparison-relation is-${value.relevance}`}>{relevanceLabel(value.relevance, isVi)}</p>}
    {termList && <ul className="mentor-comparison-terms">{value.terms!.map(term => {
      const key = comparisonTermKey(term.text);
      return <li key={key}><Term term={term} isVi={isVi} sharedAcrossCandidates={Boolean(sharedTermKeys?.has(key))} /></li>;
    })}</ul>}
    {!termList && value.lines.length > 0 && <ul className="mentor-comparison-lines">{value.lines.map(line => <li key={line}>{line}</li>)}</ul>}
    {Boolean(value.evidence?.length) && <ul className="mentor-comparison-lines">{value.evidence!.map(item => <li key={item.id}>
      <p title={item.sourceLabel}><EvidenceText text={item.label} terms={item.isPublication ? [] : value.terms ?? []} isVi={isVi} /></p>
      {item.detail && <p className="mentor-comparison-provenance">{item.detail}</p>}
      {(item.isPublication || item.scopeLabel) && <p className="mentor-comparison-provenance">{[item.sourceLabel, item.scopeLabel].filter(Boolean).join(" · ")}</p>}
    </li>)}</ul>}
    {value.publications && <ul className="mentor-comparison-publications">{value.publications.map((pub, index) => {
      const href = comparisonSafeHref(pub.href);
      return <li key={`${pub.title}:${index}`}>
        {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="mentor-comparison-publication-link">{pub.title}<ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /></a> : <p className="font-medium">{pub.title}</p>}
        <p className="mentor-comparison-provenance">{[pub.year, pub.venue, `${isVi ? "Nguồn" : "Source"}: ${pub.source ? formatPublicationProvider(pub.source, isVi) : (isVi ? "Chưa cung cấp" : "Not supplied")}`].filter(Boolean).join(" · ")}</p>
        <p className="mentor-comparison-provenance">{formatPublicationScope(pub.evidenceScope, isVi)} · {formatPublicationAttribution(pub.attributionStatus, isVi)}</p>
      </li>;
    })}</ul>}
  </div>;
}

const METRIC_ROW_IDS = new Set(["capacity", "workload"]);

function DataRow({ row, mentors, isVi }: { row: ComparisonRow; mentors: AvailableMentor[]; isVi: boolean }) {
  const sharedCell = { ...row.cells[0]!, terms: row.cells[0]?.terms?.map(term => ({ ...term,
    origins: [...new Set(row.cells.flatMap(cell => cell.terms?.find(other => comparisonTermKey(other.text) === comparisonTermKey(term.text))?.origins ?? []))],
  })) };
  const rowKind = METRIC_ROW_IDS.has(row.id) ? "metric" : "default";
  const sharedTermKeys = useMemo(() => {
    if (row.shared || row.cells.length < 2) return undefined;
    const termSets = row.cells.map(cell => new Set((cell.terms ?? []).map(term => comparisonTermKey(term.text))));
    if (termSets.some(set => set.size === 0)) return undefined;
    const common = new Set<string>();
    for (const key of termSets[0]!) {
      if (termSets.every(set => set.has(key))) common.add(key);
    }
    return common.size > 0 ? common : undefined;
  }, [row.shared, row.cells]);
  const isMissingSummaryRow = row.id.endsWith(":missing");

  return <tr
    data-comparison-row={row.id}
    className={[
      row.shared ? "mentor-comparison-shared-row" : "mentor-comparison-different-row",
      isMissingSummaryRow ? "is-missing-summary-row" : "",
    ].filter(Boolean).join(" ")}
  >
    <th scope="row" className="mentor-comparison-label">
      <div className="mentor-comparison-label-inner">
        {row.priority && <span className="mentor-comparison-priority" data-priority={row.priority}>{NEED_PRIORITY_LABELS[row.priority][isVi ? "vi" : "en"]}</span>}
        <span>{row.label}</span>
      </div>
    </th>
    {row.shared ? <td colSpan={mentors.length}>
      <span className="sr-only">{isVi ? "Giống nhau giữa các ứng viên: " : "Same across candidates: "}</span>
      <ComparisonCell value={sharedCell} isVi={isVi} rowKind={rowKind} />
    </td> : row.cells.map((cell, index) => <td key={mentors[index]!._id}><ComparisonCell value={cell} isVi={isVi} sharedTermKeys={sharedTermKeys} rowKind={rowKind} /></td>)}
  </tr>;
}

export function MentorComparisonDialog({ mentors, canInvite, onRemove, onAssess, onInvite, onClose }: MentorComparisonDialogProps) {
  const { t, language } = useI18n();
  const isVi = language === "vi";
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const comparison = useMemo(() => buildMentorComparison(mentors, isVi), [mentors, isVi]);
  const groups = comparison.groups.map(group => ({ ...group, rows: comparisonVisibleRows(group, differencesOnly) }));
  const sharedUncertainties = comparison.sharedUncertainties;
  const sharedQuestions = comparison.sharedQuestions;
  const renderNotes = (id: string, title: string, notes: SharedComparisonNote[]) => notes.length > 0 && <tr className="mentor-comparison-shared-row" key={id}>
    <th scope="row" className="mentor-comparison-label">{title}</th>
    <td colSpan={mentors.length}><ul className="mentor-comparison-lines">{notes.map(note => <li key={note.text}>
      {note.mentorIds.length !== mentors.length && <span className="font-medium">{mentors.filter(m => note.mentorIds.includes(m._id)).map(m => m.fullName).join(" / ")}: </span>}
      {note.text}
    </li>)}</ul></td>
  </tr>;

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="mentor-comparison-dialog" data-no-i18n>
      <DialogHeader className="mentor-comparison-heading text-left">
        <DialogTitle className="text-lg font-semibold">{isVi ? `So sánh ứng viên cố vấn (${mentors.length})` : `Compare Lecturer Candidates (${mentors.length})`}</DialogTitle>
        <DialogDescription className="text-sm leading-6">{isVi
          ? "Ưu tiên nhu cầu thiết yếu, căn cứ liên quan và điều kiện hướng dẫn."
          : "Focus on essential needs, related evidence and mentoring conditions."}</DialogDescription>
      </DialogHeader>

      <div className="mentor-comparison-toolbar">
        <label className="mentor-comparison-filter-toggle">
          <input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)} className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <span>{isVi ? "Chỉ xem khác biệt" : "Differences only"}</span>
        </label>
        <div className="mentor-comparison-summary-counts" role="status">
          <span className="mentor-comparison-count-diff">
            {isVi ? `${comparison.differenceCount} mục khác nhau` : `${comparison.differenceCount} differing dimensions`}
          </span>
          <span aria-hidden="true" className="mentor-comparison-count-sep">·</span>
          <span className="mentor-comparison-count-shared">
            {isVi ? `${comparison.sharedCount} mục chung` : `${comparison.sharedCount} shared dimensions`}
          </span>
        </div>
      </div>

      <div className="mentor-comparison-scroll" role="region" aria-label={isVi ? "Bảng so sánh cố vấn, cuộn ngang để xem các ứng viên" : "Mentor comparison, scroll horizontally to view candidates"} tabIndex={0}>
        <section className="mentor-comparison-highlights" aria-label={isVi ? "Khác biệt đáng chú ý" : "Notable differences"}>
          <h3>{isVi ? "Khác biệt đáng chú ý" : "Notable differences"}</h3>
          {comparison.notableDifferences.length > 0 && <ul>{comparison.notableDifferences.map(item => <li key={item.id}>{item.text}</li>)}</ul>}
          {comparison.insufficient && <p className="mentor-comparison-verdict">{isVi ? "Chưa đủ căn cứ để ưu tiên một ứng viên." : "There is not enough evidence to prioritize one candidate."}</p>}
          <div className="mentor-comparison-legend">{(["declared", "academic", "confirmed", "unresolved"] as const).map(kind => <span key={kind} className={`is-${kind}`}>{relevanceLabel(kind, isVi)}</span>)}</div>
        </section>
        <table className="mentor-comparison-table">
          <caption className="sr-only">{isVi ? "Năm nhóm đối chiếu ứng viên cố vấn theo nhu cầu dự án" : "Five groups comparing mentor candidates against project needs"}</caption>
          <colgroup><col className="mentor-comparison-label-col" />{mentors.map(m => <col key={m._id} className="mentor-comparison-candidate-col" />)}</colgroup>
          <thead><tr>
            <th scope="col" className="mentor-comparison-corner">{isVi ? "Tiêu chí đối chiếu" : "Comparison dimension"}<p className="mentor-comparison-scroll-hint">{isVi ? "Cuộn ngang để xem đủ ứng viên" : "Scroll horizontally to see all candidates"}</p></th>
            {mentors.map(mentor => {
              const availability = comparisonAvailability(mentor);
              return <th scope="col" key={mentor._id}>
                <div className="mentor-comparison-candidate">
                  <span className="mentor-comparison-initials overflow-hidden" aria-hidden="true"><AvatarImage src={mentor.avatarUrl} fallback={getLecturerInitials(mentor.fullName)} /></span>
                  <div className="min-w-0 flex-1">
                    <Link to={`/academics/${encodeURIComponent(mentor._id)}`} target="_blank" rel="noopener noreferrer" className="font-semibold leading-5 hover:underline">{mentor.fullName}</Link>
                    {isDemoLecturer(mentor) && !/\bdemo\b/i.test(mentor.fullName ?? "") && <p className="mentor-comparison-provenance">{t("supervisor.demo")}</p>}
                    <p className="mentor-comparison-provenance">{[mentor.positionTitle, mentor.institutionName].filter(Boolean).join(" · ")}</p>
                  </div>
                  <button type="button" className="mentor-comparison-remove" aria-label={isVi ? `Bỏ ${mentor.fullName} khỏi so sánh` : `Remove ${mentor.fullName} from comparison`} onClick={() => { if (mentors.length <= 2) onClose(); onRemove(mentor._id); }}><X className="h-4 w-4" aria-hidden="true" /></button>
                </div>
                <p className={`mentor-comparison-availability ${availability === "ACCEPTING" ? "is-accepting" : ""}`}>{comparisonAvailabilityLabel(availability, isVi)}</p>

              </th>;
            })}
          </tr></thead>
          <tbody className="mentor-comparison-action-row"><tr>
            <th scope="row" className="mentor-comparison-label">{isVi ? "Tìm hiểu & liên hệ" : "Explore & contact"}</th>
            {mentors.map(mentor => {
              const inviteAllowed = comparisonCanInvite(mentor, canInvite);
              const availability = comparisonAvailability(mentor);
              return <td key={mentor._id}>
                <div className="mentor-comparison-actions">
                  <Button type="button" size="sm" variant="outline" onClick={() => { onClose(); onAssess(mentor); }} aria-label={`${isVi ? "Đánh giá" : "Assess"}: ${mentor.fullName}`}><FileSearch className="h-3.5 w-3.5" aria-hidden="true" />{isVi ? "Đánh giá" : "Assess"}</Button>
                  {canInvite && <Button type="button" size="sm" disabled={!inviteAllowed} onClick={() => { if (inviteAllowed) { onClose(); onInvite(mentor); } }} aria-label={`${isVi ? "Mời hướng dẫn" : "Invite"}: ${mentor.fullName}`}><Send className="h-3.5 w-3.5" aria-hidden="true" />{isVi ? "Mời hướng dẫn" : "Invite"}</Button>}
                  <Link to={`/academics/${encodeURIComponent(mentor._id)}`} target="_blank" rel="noopener noreferrer" className="mentor-comparison-profile-link">{isVi ? "Hồ sơ học thuật" : "Academic profile"}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
                </div>
                {canInvite && !inviteAllowed && availability === "ACCEPTING" && <p className="mentor-comparison-provenance">{isVi ? "Hiện chưa thể gửi lời mời" : "Invitations currently unavailable"}</p>}
              </td>;
            })}
          </tr></tbody>
          {groups.map((group, index) => {
            const diffInGroup = comparison.groups[index]!.rows.filter(r => !r.shared).length;
            return <tbody key={group.id} data-comparison-group={group.id}>
              <tr className="mentor-comparison-group">
                <th colSpan={mentors.length + 1} scope="rowgroup">
                  <div className="mentor-comparison-group-bar">
                    <div className="mentor-comparison-group-title">
                      <span className="mentor-comparison-group-index">{String(index + 1).padStart(2, "0")}</span>
                      <strong>{group.title}</strong>
                    </div>
                    <span className={`mentor-comparison-group-meta ${diffInGroup > 0 ? "has-diff" : ""}`}>
                      {diffInGroup > 0
                        ? (isVi ? `${diffInGroup} khác biệt` : `${diffInGroup} differing`)
                        : (isVi ? "Không khác biệt" : "No differences")}
                    </span>
                  </div>
                  {group.id === "expertise" && <p className="mentor-comparison-group-note">{isVi ? "Thông tin do giảng viên khai báo; chỉ tô màu thuật ngữ có liên kết với nhu cầu dự án." : "Lecturer-declared information; only terms linked to project needs are highlighted."}</p>}
                </th>
              </tr>
              {group.rows.map(row => <DataRow key={row.id} row={row} mentors={mentors} isVi={isVi} />)}
              {group.id === "decision" && <>
                {renderNotes("shared-uncertainties", isVi ? "Điểm cần xác nhận chung" : "Shared uncertainties", sharedUncertainties)}
                {renderNotes("shared-questions", isVi ? "Câu hỏi trao đổi chung" : "Shared discussion questions", sharedQuestions)}
              </>}
              {group.rows.length === 0 && <tr className="mentor-comparison-empty-group"><td colSpan={mentors.length + 1}>{isVi ? "Không có khác biệt trong dữ liệu hiện có của nhóm này." : "No differences in the available data for this group."}</td></tr>}
            </tbody>;
          })}
        </table>
      </div>
      <div className="mentor-comparison-footer"><p>{isVi ? "Thiếu dữ liệu không phản ánh năng lực hướng dẫn. Xác nhận phạm vi trước khi mời." : "Missing information does not indicate mentoring competence. Confirm scope before inviting."}</p><Button type="button" variant="outline" size="sm" onClick={onClose}>{t("Close")}</Button></div>
    </DialogContent>
  </Dialog>;
}
