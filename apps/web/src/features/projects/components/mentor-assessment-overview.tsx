import type { AvailableMentor, LecturerMatchEvidence } from "@trend/shared-types";
import { ArrowRight, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { comparisonAvailability, comparisonAvailabilityLabel, comparisonCondition, comparisonSafeHref } from "./mentor-comparison-model";
import { comparisonOriginLabel } from "./mentor-comparison-relevance";
import { AssessmentEvidenceItem, groupAssessmentEvidence } from "./mentor-assessment-evidence";
import { assessmentProfileSections, assessmentPublications } from "./mentor-assessment-profile";
import { buildMentorAssessment } from "./mentor-assessment-model";
import { deduplicateStrings, formatPublicationAttribution, formatPublicationProvider, formatPublicationScope, formatSupportType } from "./mentor-recommendation-helpers";

export function MentorAssessmentOverview({ mentor, detail, isVi, onAlignment }: { mentor: AvailableMentor; detail?: LecturerMatchEvidence; isVi: boolean; onAlignment: () => void }) {
  const unknown = isVi ? "Chưa có thông tin" : "No information shared";
  const publications = assessmentPublications(mentor, detail);
  const activity = groupAssessmentEvidence((detail?.evidenceItems ?? []).filter(item => item.source === "PLATFORM_RECORDED_ACTIVITY"), detail?.publications ?? [], isVi);
  const support = deduplicateStrings([...(mentor.supportTypes ?? []), ...(detail?.mentoringNeeds ?? [])].map(value => formatSupportType(value, isVi)));
  const rec = mentor.recommendation, state = comparisonAvailability(mentor);
  const conditions = [
    [isVi ? "Nhận hướng dẫn" : "Availability", comparisonAvailabilityLabel(state, isVi)],
    [isVi ? "Nhóm đang hướng dẫn" : "Active teams", rec?.eligibility.activeProjectCount ?? mentor.activeProjectCount],
    [isVi ? "Giới hạn nhận nhóm" : "Team capacity", rec?.eligibility.maxActiveProjects ?? mentor.maxActiveProjects],
    [isVi ? "Có thể nhận thêm" : "Remaining capacity", rec?.eligibility.remainingSlots ?? mentor.remainingSlots],
    [isVi ? "Tần suất trao đổi" : "Meeting cadence", comparisonCondition(mentor.expectedFrequency, isVi)],
    [isVi ? "Thời gian đồng hành" : "Duration", comparisonCondition(mentor.expectedDuration, isVi)],
    [isVi ? "Hình thức trao đổi" : "Communication mode", comparisonCondition(mentor.communicationMode, isVi)],
  ];
  const missing = conditions.filter(([, value]) => value == null);
  return <div className="mentor-first-overview">
    <p className="mentor-first-banner-note">{isVi ? "Thông tin chuyên môn và phạm vi dưới đây do giảng viên khai báo, trừ những nguồn được ghi rõ." : "Expertise and scope below are lecturer declarations unless a different source is identified."}</p>
    <section className="mentor-first-section mentor-first-expertise" aria-labelledby="mentor-first-expertise-heading">
      <h3 id="mentor-first-expertise-heading">{isVi ? "Chuyên môn và hướng nghiên cứu" : "Expertise and research interests"}</h3>
      <div className="mentor-first-expertise-grid">
        {assessmentProfileSections(mentor).map(section => <section key={section.id} data-profile-section={section.id} className="mentor-first-expertise-group">
          <h4>{section.title[isVi ? 0 : 1]}</h4>
          {section.terms.length ? <ul className="mentor-first-terms">{section.terms.map(term => <li key={term.text} data-original-fields={JSON.stringify(term.origins)} data-profile-term={term.text} className={term.relevance ? "is-relevant" : undefined}>
            <span className={term.relevance ? "mentor-first-relevant-term" : undefined}>{term.text}</span>
            <span className="sr-only">{`: ${term.origins.map(origin => origin === "researchKeywords" ? (isVi ? "Từ khóa trên hồ sơ" : "Profile keywords") : comparisonOriginLabel(origin, isVi)).join(", ")}`}</span>
          </li>)}</ul> : <p className="mentor-first-empty">{unknown}</p>}
        </section>)}
      </div>
    </section>
    <div className="mentor-first-conditions-grid">
      <section className="mentor-first-section"><h3>{isVi ? "Phạm vi nhận hướng dẫn" : "Declared mentoring scope"}</h3>
        {support.length ? <ul className="mentor-first-terms">{support.map(item => <li key={item}><span>{item}</span></li>)}</ul> : <p className="mentor-first-empty">{unknown}</p>}
        <p className="mentor-first-note">{isVi ? "Phạm vi tự khai, chưa phải cam kết với dự án này." : "Declared scope, not a commitment to this project."}</p>
      </section>
    <section className="mentor-first-section"><h3>{isVi ? "Điều kiện đồng hành" : "Working conditions"}</h3>
      <dl className="mentor-first-conditions">{conditions.filter(([, value]) => value != null).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {missing.length > 0 && <p className="mentor-first-note">{isVi ? "Chưa có thông tin: " : "Not shared: "}{missing.map(([label]) => label).join(" · ")}</p>}
    </section>
    </div>
    <section className="mentor-first-section" aria-labelledby="mentor-first-publications-heading"><h3 id="mentor-first-publications-heading">{isVi ? "Công trình nghiên cứu tiêu biểu" : "Selected research publications"}</h3>
      {publications.length ? <ol className="mentor-first-publications">{publications.map((pub, index) => <li key={`${pub.paperId ?? pub.title}:${index}`} data-publication-id={pub.paperId} data-attribution={pub.attribution} data-scope={pub.evidenceScope ?? "METADATA"}>
        <h4>{comparisonSafeHref(pub.href) ? <a href={comparisonSafeHref(pub.href)} target="_blank" rel="noopener noreferrer">{pub.title}<ExternalLink size={13} aria-hidden="true" /></a> : pub.title}</h4>
        <p className="mentor-first-note">{[pub.year, pub.venue, formatPublicationProvider(pub.source, isVi), formatPublicationScope(pub.evidenceScope ?? "METADATA", isVi), formatPublicationAttribution(pub.attribution, isVi)].filter(Boolean).join(" · ")}</p>
        {pub.matchedTerms.length > 0 && <p className="mentor-first-note">{isVi ? "Chủ đề liên quan: " : "Related topics: "}{deduplicateStrings(pub.matchedTerms).join(" · ")}</p>}
        {pub.evidenceExcerpt && ["ABSTRACT", "FULLTEXT_EXCERPT"].includes(pub.evidenceScope ?? "") && <blockquote>{pub.evidenceExcerpt}</blockquote>}
      </li>)}</ol> : <p className="mentor-first-empty">{isVi ? "Chưa có công trình liên kết. Thông tin công bố chưa đầy đủ không phản ánh năng lực hướng dẫn." : "No linked publications. Incomplete publication records do not indicate mentoring ability."}</p>}
    </section>
    <section className="mentor-first-section"><h3>{isVi ? "Kinh nghiệm nghiên cứu và hướng dẫn" : "Research and mentoring experience"}</h3>
      {activity.length ? <ul className="mentor-first-activity">{activity.map(group => <AssessmentEvidenceItem key={group.items[0]!.id} group={group} isVi={isVi} expanded />)}</ul> : <p className="mentor-first-empty">{isVi ? "Chưa có thông tin kinh nghiệm được chia sẻ trong dữ liệu hiện có." : "No experience information is shared in the available records."}</p>}
    </section>
    <section className="mentor-first-section mentor-first-project-bridge">
      <div className="mentor-first-bridge-copy">
        <h3>{isVi ? "Liên quan đến đề tài của nhóm" : "Connection to your project"}</h3>
        <p>{buildMentorAssessment(mentor, detail, isVi).headline}</p>
      </div>
      <Button variant="outline" onClick={onAlignment}>{isVi ? "Đối chiếu với đề tài" : "Compare with project needs"}<ArrowRight size={15} aria-hidden="true" /></Button>
    </section>
  </div>;
}
