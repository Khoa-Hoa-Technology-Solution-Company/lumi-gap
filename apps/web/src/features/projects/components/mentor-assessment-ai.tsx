import type { LecturerMatchEvidence, ValidatedMentorAiExplanation } from "@trend/shared-types";
import { formatConciseEvidenceSource, deduplicateStrings } from "./mentor-recommendation-helpers";
import { AssessmentEvidenceItem, groupAssessmentEvidence } from "./mentor-assessment-evidence";

/** Paid interpretation stays beside its exact, unmodified sources. */
export function MentorAssessmentAi({ analysis, detail, isVi }: { analysis: ValidatedMentorAiExplanation; detail: LecturerMatchEvidence; isVi: boolean }) {
  const evidence = detail.evidenceItems ?? [];
  const groups = (ids: string[]) => groupAssessmentEvidence(evidence.filter(item => ids.includes(item.id)), detail.publications ?? [], isVi);
  const used = new Set(analysis.needNotes.flatMap(note => note.evidenceIds));
  const counts = new Map<string, number>();
  for (const note of analysis.needNotes) if (note.uncertainty) counts.set(note.uncertainty, (counts.get(note.uncertainty) ?? 0) + 1);
  const isMethodOrActivity = (item: NonNullable<ValidatedMentorAiExplanation["researchProfile"]>[number]) => item.evidenceIds.some(id => {
    const source = evidence.find(entry => entry.id === id);
    return source?.source === "PLATFORM_RECORDED_ACTIVITY" || source?.matches?.some(match => match.sourceField === "researchMethods");
  });
  const background = analysis.researchProfile?.filter(item => !isMethodOrActivity(item)) ?? [];
  const methods = analysis.researchProfile?.filter(isMethodOrActivity) ?? [];
  const sharedUncertainties = [...new Set([...analysis.uncertainties, ...[...counts].filter(([, count]) => count > 1).map(([text]) => text)])];
  return <div className="mentor-assessment-ai-workspace space-y-7">
    <p className="text-xs text-muted-foreground">{isVi ? "Diễn giải AI · Đối chiếu với minh chứng gốc · Quyết định thuộc về nhóm" : "AI interpretation · Check original evidence · The team decides"}</p>
    <section><h3>{isVi ? "Nhận định tổng quan" : "Overview"}</h3><p className="mt-2 leading-7">{analysis.summary}</p></section>
    <section><h3>{isVi ? "Nền tảng và thế mạnh nghiên cứu có căn cứ" : "Evidence-grounded research background"}</h3>
      {background.length ? <ul className="mentor-first-ai-profile">{background.map((item, index) => <li key={index}><p>{item.text}</p>{item.uncertainty && <p className="mentor-first-note">{item.uncertainty}</p>}<p className="mentor-first-note">{groups(item.evidenceIds).map(group => group.publication?.title || group.items[0]?.label).join(" · ")}</p></li>)}</ul> : <p className="mentor-first-note">{isVi ? "Dữ liệu hiện có chưa cung cấp thêm diễn giải độc lập về nền tảng nghiên cứu." : "Available evidence does not support an additional research-background interpretation."}</p>}
    </section>
    <section><h3>{isVi ? "Phương pháp, kinh nghiệm và giới hạn dữ liệu" : "Methods, experience and evidence limits"}</h3>
      {methods.length ? <ul className="mentor-first-ai-profile">{methods.map((item, index) => <li key={index}><p>{item.text}</p>{item.uncertainty && <p className="mentor-first-note">{item.uncertainty}</p>}<p className="mentor-first-note">{groups(item.evidenceIds).map(group => group.name).join(" · ")}</p></li>)}</ul> : <p className="mentor-first-note">{isVi ? "Chỉ diễn giải phương pháp hoặc kinh nghiệm khi nguồn ghi nhận trực tiếp. Tên bài báo và chuyên môn tự khai không chứng minh kinh nghiệm thực hành hay cam kết hướng dẫn." : "Methods and experience require explicit source support. Paper titles and declared expertise do not establish practical experience or mentoring commitments."}</p>}
    </section>
    <section><h3>{isVi ? "Khả năng hỗ trợ từng nhu cầu" : "Support to discuss for each need"}</h3><ul className="mentor-assessment-needs">{analysis.needNotes.map(note => {
      const need = detail.recommendation?.needs.find(item => item.needId === note.needId);
      const sourceLabels = deduplicateStrings(evidence.filter(item => note.evidenceIds.includes(item.id)).map(item => formatConciseEvidenceSource(item.source, isVi)));
      return <li key={note.needId} className="mentor-assessment-need" data-ai-need={note.needId} data-ai-cites={JSON.stringify(note.evidenceIds)}>
        <h4 className="font-semibold">{need?.needTitle ?? note.needId}</h4>
        <p className="mt-1 text-xs text-muted-foreground">{need?.relationship === "LECTURER_CONFIRMED" ? (isVi ? "Giảng viên đã xác nhận phạm vi này" : "Lecturer-confirmed scope") : note.evidenceIds.length ? `${sourceLabels.join(" · ")} · ${isVi ? "Chưa phải cam kết" : "Not a commitment"}` : (isVi ? "Chưa đủ căn cứ · Cần trao đổi" : "Insufficient evidence · Discuss")}</p>
        <p className="mt-2 leading-7">{note.note}</p>
        {note.supportRequest && <p className="mentor-assessment-request"><strong>{isVi ? "Việc có thể đề nghị: " : "Task to discuss: "}</strong>{note.supportRequest}</p>}
        {note.uncertainty && counts.get(note.uncertainty) === 1 && <p className="mentor-assessment-missing">{note.uncertainty}</p>}
        <ul className="mentor-assessment-need-evidence">{groups(note.evidenceIds).map(group => <AssessmentEvidenceItem key={group.items[0]!.id} group={group} isVi={isVi} expanded ai={analysis} />)}</ul>
      </li>;
    })}</ul></section>
    {analysis.evidenceNotes?.some(note => !used.has(note.evidenceId)) && <section><h3>{isVi ? "Minh chứng bổ sung" : "Additional evidence"}</h3>{analysis.evidenceNotes.filter(note => !used.has(note.evidenceId)).map(note => <div key={note.evidenceId}><p>{note.note}</p><ul>{groups([note.evidenceId]).map(group => <AssessmentEvidenceItem key={group.items[0]!.id} group={group} isVi={isVi} />)}</ul></div>)}</section>}
    {analysis.provisionalScope && <section><h3>{isVi ? "Phạm vi dự kiến · Cần xác nhận" : "Provisional scope · Confirm first"}</h3><p className="mt-2 leading-7">{analysis.provisionalScope}</p></section>}
    {sharedUncertainties.length > 0 && <section><h3>{isVi ? "Nội dung cần xác nhận" : "Unresolved requirements"}</h3><ul className="mt-2 list-disc space-y-2 pl-5">{sharedUncertainties.map(text => <li key={text}>{text}</li>)}</ul></section>}
    <section><h3>{isVi ? "Câu hỏi trao đổi trước khi mời" : "Questions before inviting"}</h3><ul className="mt-2 list-disc space-y-2 pl-5">{analysis.discussionQuestions.map(question => <li key={question}>{question}</li>)}</ul></section>
  </div>;
}
