// UI redesign strings (reports). English source keys; Vietnamese below.
// Add each new t() key to the list AND to the vi map (other locales fall back to English).
const redesignReportsKeys = [
  "{{n}} credits",
  "Refunded {{n}}",
  "PDF page {{n}}",
  "The integration of Large Language Models (LLMs) into educational frameworks has seen an exponential rise between 2020 and 2024. Early adoption focused heavily on automated grading and basic tutoring systems [1].",
  "{{n}} Days",
  "Workspace",
] as const;

// Typed loosely: listing every key in `en`'s inferred type overflows the compiler (TS7056).
export const redesignReportsStrings: Record<string, string> = Object.fromEntries(redesignReportsKeys.map((key) => [key, key]));

export const redesignReportsViStrings: Record<(typeof redesignReportsKeys)[number], string> = {
  "{{n}} credits": "{{n}} tín dụng",
  "Refunded {{n}}": "Đã hoàn {{n}}",
  "PDF page {{n}}": "Trang PDF {{n}}",
  "The integration of Large Language Models (LLMs) into educational frameworks has seen an exponential rise between 2020 and 2024. Early adoption focused heavily on automated grading and basic tutoring systems [1].": "Việc tích hợp các mô hình ngôn ngữ lớn (LLM) vào khung giáo dục đã tăng mạnh từ năm 2020 đến 2024. Giai đoạn đầu tập trung vào chấm điểm tự động và các hệ thống dạy kèm cơ bản [1].",
  "{{n}} Days": "{{n}} ngày",
  "Workspace": "Không gian làm việc",
};
