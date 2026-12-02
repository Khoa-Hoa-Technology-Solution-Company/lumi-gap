// UI redesign strings (home). English source keys; Vietnamese below.
// Add each new t() key to the list AND to the vi map (other locales fall back to English).
const redesignHomeKeys = [
  "Good to see you, {{name}}",
  "Good questions. Great discoveries.",
  "Library context",
  "Topics you follow",
  "Loading",
  "Follow a topic on the Trends page to see its verdict here.",
  "Papers in library",
  "Searches run",
  "Researchers",
  "Papers in {{from}}–{{to}}",
  "Research tools",
  "Field momentum",
  "Guided reading",
  "Quick guide",
] as const;

// Typed loosely: listing every key in `en`'s inferred type overflows the compiler (TS7056).
export const redesignHomeStrings: Record<string, string> = Object.fromEntries(redesignHomeKeys.map((key) => [key, key]));

export const redesignHomeViStrings: Record<(typeof redesignHomeKeys)[number], string> = {
  "Field momentum": "Đà phát triển của lĩnh vực",
  "Guided reading": "Đọc có hướng dẫn",
  "Quick guide": "Hướng dẫn nhanh",
  "Good to see you, {{name}}": "Rất vui được gặp lại, {{name}}",
  "Good questions. Great discoveries.": "Câu hỏi hay. Khám phá lớn.",
  "Library context": "Bối cảnh thư viện",
  "Topics you follow": "Chủ đề bạn theo dõi",
  "Loading": "Đang tải",
  "Follow a topic on the Trends page to see its verdict here.": "Theo dõi một chủ đề ở trang Xu hướng để xem kết luận xu hướng tại đây.",
  "Papers in library": "Bài báo trong thư viện",
  "Searches run": "Lượt tìm kiếm",
  "Researchers": "Nhà nghiên cứu",
  "Papers in {{from}}–{{to}}": "Bài báo {{from}}–{{to}}",
  "Research tools": "Công cụ nghiên cứu",
};
