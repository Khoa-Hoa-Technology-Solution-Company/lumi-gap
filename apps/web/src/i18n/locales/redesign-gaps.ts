// UI redesign strings (gaps). English source keys; Vietnamese below.
// Add each new t() key to the list AND to the vi map (other locales fall back to English).
const redesignGapsKeys = [
  "All opportunities",
  "Already responded",
  "Any",
  "Corpus workspace views",
  "Could not add this paper",
  "Evidence dimensions",
  "Evidence-grounded discovery",
  "Expert review",
  "ID",
  "Included with evidence",
  "On this page",
  "Opportunities",
  "Opportunity views",
  "Paper added to corpus",
  "Select an opportunity to see its evidence, counter-evidence and actions.",
  "Waiting for validation",
  "confidence",
  "evidence",
] as const;

// Typed loosely: listing every key in `en`'s inferred type overflows the compiler (TS7056).
export const redesignGapsStrings: Record<string, string> = Object.fromEntries(redesignGapsKeys.map((key) => [key, key]));

export const redesignGapsViStrings: Record<(typeof redesignGapsKeys)[number], string> = {
  "All opportunities": "Tất cả cơ hội",
  "Already responded": "Đã phản hồi",
  "Any": "Bất kỳ",
  "Corpus workspace views": "Các chế độ xem của kho tài liệu",
  "Could not add this paper": "Không thể thêm bài báo này",
  "Evidence dimensions": "Chiều bằng chứng",
  "Evidence-grounded discovery": "Khám phá dựa trên bằng chứng",
  "Expert review": "Thẩm định chuyên gia",
  "ID": "ID",
  "Included with evidence": "Đã đưa vào kèm bằng chứng",
  "On this page": "Trên trang này",
  "Opportunities": "Cơ hội",
  "Opportunity views": "Chế độ xem cơ hội",
  "Paper added to corpus": "Đã thêm bài báo vào kho tài liệu",
  "Select an opportunity to see its evidence, counter-evidence and actions.": "Chọn một cơ hội để xem bằng chứng, bằng chứng phản bác và các thao tác.",
  "Waiting for validation": "Đang chờ thẩm định",
  "confidence": "độ tin cậy",
  "evidence": "bằng chứng",
};
