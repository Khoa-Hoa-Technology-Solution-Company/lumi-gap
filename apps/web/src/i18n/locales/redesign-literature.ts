// UI redesign strings (literature). English source keys; Vietnamese below.
// Add each new t() key to the list AND to the vi map (other locales fall back to English).
const redesignLiteratureKeys = [
  "Removed from library",
  "Failed to remove from library",
  "Saved to library",
  "Failed to save to library",
  "Direct",
  "Source language: {{language}}",
  "Deterministic academic impact score: {{score}}",
  "LumiGap score",
  "Match",
  "Remove paper from library",
  "Save paper to library",
  "Remove from library",
  "Save to library",
  "TLDR",
  "Metadata completeness: {{present}} of 7 fields present (title, abstract, DOI, venue, year, authors, open-access link). Not a judgment of scientific quality.",
  "AI ordinal relevance score: {{score}}. This is a ranking signal, not a probability or confidence.",
  "Vector",
] as const;

// Typed loosely: listing every key in `en`'s inferred type overflows the compiler (TS7056).
export const redesignLiteratureStrings: Record<string, string> = Object.fromEntries(redesignLiteratureKeys.map((key) => [key, key]));

export const redesignLiteratureViStrings: Record<(typeof redesignLiteratureKeys)[number], string> = {
  "Removed from library": "Đã xóa khỏi thư viện",
  "Failed to remove from library": "Không thể xóa khỏi thư viện",
  "Saved to library": "Đã lưu vào thư viện",
  "Failed to save to library": "Không thể lưu vào thư viện",
  "Direct": "Trực tiếp",
  "Source language: {{language}}": "Ngôn ngữ gốc: {{language}}",
  "Deterministic academic impact score: {{score}}": "Điểm tác động học thuật xác định: {{score}}",
  "LumiGap score": "Điểm LumiGap",
  "Match": "Độ khớp",
  "Remove paper from library": "Xóa bài báo khỏi thư viện",
  "Save paper to library": "Lưu bài báo vào thư viện",
  "Remove from library": "Xóa khỏi thư viện",
  "Save to library": "Lưu vào thư viện",
  "TLDR": "Tóm tắt nhanh",
  "Metadata completeness: {{present}} of 7 fields present (title, abstract, DOI, venue, year, authors, open-access link). Not a judgment of scientific quality.": "Độ đầy đủ siêu dữ liệu: có {{present}}/7 trường (tiêu đề, tóm tắt, DOI, nơi đăng, năm, tác giả, liên kết truy cập mở). Không phải đánh giá chất lượng khoa học.",
  "AI ordinal relevance score: {{score}}. This is a ranking signal, not a probability or confidence.": "Điểm liên quan thứ bậc do AI: {{score}}. Đây là tín hiệu xếp hạng, không phải xác suất hay độ tin cậy.",
  "Vector": "Vector",
};
