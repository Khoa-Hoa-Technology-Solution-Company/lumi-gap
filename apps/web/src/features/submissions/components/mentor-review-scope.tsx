import type { MentorReviewScopeView } from "@trend/shared-types";
import { useI18n } from "@/i18n";

/** Public scope only. Never render internal source/snapshot identifiers for excerpt reviewers. */
export function MentorReviewScopeNote({ scope }: { scope?: MentorReviewScopeView }) {
  const { language } = useI18n(), vi = language === "vi";
  if (!scope) return null;
  const sectionExcerpt = scope.mode === "EXCERPT" && Boolean(scope.sections?.length);
  const excerptTitle = sectionExcerpt ? (vi ? "Bản trích các phần đã chọn" : "Selected-section excerpt") : (vi ? "Bản trích các trang đã chọn" : "Selected-page excerpt");
  return <aside className="border-b border-border bg-muted/30 px-4 py-3 text-xs leading-6" aria-label={vi ? "Phạm vi tài liệu được chia sẻ" : "Shared document scope"} data-review-scope={scope.mode}>
    <strong>{scope.mode === "EXCERPT" ? excerptTitle : scope.mode === "FOCUSED" ? (vi ? "Toàn bộ bản thảo, có trọng tâm góp ý" : "Full manuscript with feedback focus") : (vi ? "Toàn bộ bản thảo" : "Full manuscript")}</strong>
    {scope.sourceVersion !== undefined && <span> · {vi ? "Bản nguồn" : "Source version"} {scope.sourceVersion}</span>}
    {scope.mode === "EXCERPT" && <>
      <p>{sectionExcerpt ? scope.sections?.map(section => section.title).join(" · ") : `${vi ? "Trang gốc theo thứ tự trong PDF này: " : "Original pages in this PDF's order: "}${scope.pages?.join(", ") ?? ""}`}</p>
      <p>{vi ? "Kết luận chỉ áp dụng cho bản trích này, không xác nhận toàn bộ bản thảo." : "Findings apply only to this excerpt and do not certify the full manuscript."}</p>
    </>}
    {scope.mode === "FOCUSED" && <><p>{vi ? "Giảng viên được xem PDF đầy đủ. Nhóm đề nghị tập trung góp ý: " : "The full PDF is shared. Requested feedback focus: "}{scope.sections?.map(section => `${section.title} (${section.filePath}:${section.fromLine}–${section.toLine})`).join("; ")}{scope.locator ? ` · ${scope.locator}` : ""}</p></>}
  </aside>;
}
