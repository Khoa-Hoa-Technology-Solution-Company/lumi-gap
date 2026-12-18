import type { AvailableMentor, LecturerMatchEvidence } from "@trend/shared-types";
import { researchContextText } from "@trend/shared-types";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buildMentorAssessment } from "./mentor-assessment-model";
import { assessmentAlignmentGroups, assessmentRelevance } from "./mentor-assessment-profile";
import { groupAssessmentEvidence } from "./mentor-assessment-evidence";
import { comparisonSafeHref } from "./mentor-comparison-model";
import { deduplicateStrings, formatConciseEvidenceSource, formatPublicationAttribution, formatPublicationProvider, formatPublicationScope, NEED_PRIORITY_LABELS } from "./mentor-recommendation-helpers";

export function MentorAssessmentAlignment({ mentor, detail, isVi, onAi }: { mentor: AvailableMentor; detail?: LecturerMatchEvidence; isVi: boolean; onAi: () => void }) {
  const assessment = buildMentorAssessment(mentor, detail, isVi), context = detail?.assessmentContext;
  const groups = assessmentAlignmentGroups(assessment.rows, detail?.publications ?? [], isVi);
  const confirmed = assessment.rows.filter(row => row.need.status === "CONFIRMED").length;
  const proposals = deduplicateStrings(assessment.opportunities.map(row => researchContextText(row.supportRequest) || row.tasks[0]?.text));
  const stage = context?.stage;
  const stageLabels: Record<string, [string, string]> = { SCREENING: ["Sàng lọc tài liệu", "Literature screening"], EXTRACTION: ["Trích xuất dữ liệu", "Data extraction"], GAP_VALIDATION: ["Thẩm định khoảng trống", "Gap validation"], DESIGN: ["Thiết kế nghiên cứu", "Research design"], REVIEW: ["Đánh giá nghiên cứu", "Research review"], DISCOVERY: ["Khám phá đề tài", "Discovery"], PLANNING: ["Lên kế hoạch", "Planning"], LITERATURE_REVIEW: ["Tổng quan tài liệu", "Literature review"], METHODOLOGY: ["Phương pháp nghiên cứu", "Methodology"], DATA_COLLECTION: ["Thu thập dữ liệu", "Data collection"], ANALYSIS: ["Phân tích dữ liệu", "Data analysis"], WRITING: ["Viết bản thảo", "Writing"], COMPLETED: ["Hoàn thành", "Completed"] };
  return <div className="mentor-first-alignment">
    <header className="mentor-first-card mentor-first-alignment-context">
      <div className="mentor-first-alignment-top">
        <h3 id="assessment-alignment-heading">{researchContextText(context?.title) || (isVi ? "Đối chiếu nhu cầu nghiên cứu" : "Research needs comparison")}</h3>
        <div className="mentor-first-alignment-pills">
          {stage && <span className="mentor-first-meta-pill">{stageLabels[stage]?.[isVi ? 0 : 1] ?? stage}</span>}
          <span className="mentor-first-meta-pill is-strong">{isVi ? `${confirmed}/${assessment.rows.length} nhu cầu đã xác nhận` : `${confirmed}/${assessment.rows.length} needs confirmed`}</span>
        </div>
      </div>
      <p className="mentor-first-note">{isVi ? "Mức độ liên quan mô tả kết nối với nhiệm vụ, không xác minh năng lực hay cam kết hướng dẫn. Nguồn căn cứ được ghi riêng." : "Relevance describes a connection to a task, not verified competence or a mentoring commitment. Evidence provenance is shown separately."}</p>
    </header>
    {assessment.rows.length ? <div className="mentor-first-table-wrap"><table className="mentor-first-table">
      <caption className="sr-only">{isVi ? "Đối chiếu nhu cầu và căn cứ của giảng viên" : "Team needs and lecturer evidence"}</caption>
      <thead><tr><th scope="col">{isVi ? "Nhu cầu của nhóm" : "Team need"}</th><th scope="col">{isVi ? "Chuyên môn / minh chứng của mentor" : "Mentor expertise / evidence"}</th><th scope="col">{isVi ? "Mức độ liên quan" : "Relevance"}</th></tr></thead>
      {groups.map((group, groupIndex) => <tbody key={groupIndex}>{group.rows.map((row, index) => <tr key={row.need.needId} data-assessment-need={row.need.needId} data-relationship={row.need.relationship} data-status={row.need.relationship === "LECTURER_CONFIRMED" ? "confirmed" : row.supported ? "related" : "unresolved"}>
        <th scope="row"><span className="mentor-first-need-priority" data-priority={row.need.priority}>{NEED_PRIORITY_LABELS[row.need.priority][isVi ? "vi" : "en"]}</span><span className="mentor-first-need-title">{row.need.needTitle}</span>{row.need.status !== "CONFIRMED" && <small>{isVi ? "Nhu cầu chưa xác nhận" : "Unconfirmed need"}</small>}</th>
        {index === 0 && <td rowSpan={group.rows.length} className="mentor-first-evidence-cell"><ul>{groupAssessmentEvidence(group.evidence, detail?.publications ?? [], isVi).map(source => {
          const ev = source.items[0]!, href = comparisonSafeHref(ev.href ?? source.publication?.href), publication = ev.source.startsWith("PUBLICATION_");
          return <li key={ev.id} data-evidence-id={ev.id} data-evidence-ids={JSON.stringify(source.items.map(item => item.id))} data-source={ev.source} data-scope={ev.scope} data-attribution={ev.attribution} data-provenance={JSON.stringify(source.items.map(item => ({ id: item.id, source: item.source, matches: item.matches, relatedNeedIds: item.relatedNeedIds })))}>
            <span className="mentor-first-source-label">{formatConciseEvidenceSource(ev.source, isVi)}</span>
            <p className="mentor-first-source-name">{href ? <a href={href} target="_blank" rel="noopener noreferrer">{source.name}<ExternalLink size={12} aria-hidden="true" /></a> : source.name}</p>
            {source.details.length > 0 && !publication && <p className="mentor-first-note">{source.details.join(" · ")}</p>}
            {publication && <p className="mentor-first-note">{[source.publication && formatPublicationProvider(source.publication.source, isVi), ev.year ?? source.publication?.year, ev.venue ?? source.publication?.venue, ev.scope && formatPublicationScope(ev.scope, isVi), formatPublicationAttribution(ev.attribution ?? source.publication?.attribution, isVi)].filter(Boolean).join(" · ")}</p>}
            {ev.matches?.map((match, matchIndex) => <p key={matchIndex} className="mentor-first-note" data-original-field={match.sourceField}>{match.sourceValue}{match.specificity === "BROAD_DOMAIN" ? ` · ${isVi ? "Giao thoa lĩnh vực rộng" : "Broad domain overlap"}` : ""}</p>)}
          </li>;
        })}{!group.evidence.length && <li className="mentor-first-empty">{isVi ? "Chưa có căn cứ trực tiếp" : "No direct evidence available"}</li>}</ul></td>}
        <td><span className="mentor-first-relevance" data-relevance={assessmentRelevance(row)}>{assessmentRelevance(row) === "direct" ? (isVi ? "Trực tiếp" : "Direct") : assessmentRelevance(row) === "partial" ? (isVi ? "Một phần" : "Partial") : (isVi ? "Chưa đủ thông tin" : "Insufficient information")}</span>{row.need.relationship === "LECTURER_CONFIRMED" && <small className="mentor-first-confirmed">{isVi ? "Phạm vi đã xác nhận" : "Scope confirmed"}</small>}</td>
      </tr>)}</tbody>)}
    </table></div> : <p className="mentor-first-card mentor-first-empty">{isVi ? "Chưa có nhu cầu nghiên cứu để đối chiếu. Nhóm có thể xác định nhu cầu trong Hỗ trợ nghiên cứu." : "No research needs to compare. Define your needs in Research support."}</p>}
    {(proposals.length > 0 || assessment.unresolved.some(row => row.need.priority === "ESSENTIAL")) && <div className="mentor-first-card-grid">
      {proposals.length > 0 && <section className="mentor-first-card"><h3>{isVi ? "Những nội dung có thể trao đổi" : "Possible discussion tasks"}</h3><ul className="mentor-first-discussion">{proposals.map(text => <li key={text}>{text}</li>)}</ul></section>}
      {assessment.unresolved.some(row => row.need.priority === "ESSENTIAL") && <section className="mentor-first-card mentor-first-card-warning"><h3>{isVi ? "Nhu cầu thiết yếu chưa đủ căn cứ" : "Essential needs without sufficient evidence"}</h3><ul className="mentor-first-discussion">{assessment.unresolved.filter(row => row.need.priority === "ESSENTIAL").map(row => <li key={row.need.needId}>{row.need.needTitle}</li>)}</ul></section>}
    </div>}
    {assessment.clarify.length > 0 && <p className="mentor-first-banner-note">{assessment.clarify.join(" ")}</p>}
    {assessment.rec?.complementaryNote && <section className="mentor-first-card"><h3>{isVi ? "Bổ trợ phạm vi mentor hiện tại" : "Complementing current mentoring scope"}</h3><p>{assessment.rec.complementaryNote}</p></section>}
    <div className="mentor-first-alignment-footer">
      <Button variant="outline" onClick={onAi}>{isVi ? "Phân tích chuyên sâu bằng AI" : "Explore with AI analysis"}</Button>
    </div>
  </div>;
}
