// Trends "My fields": the topic list of the trends page narrowed to the caller's academic profile.
// Other languages fall back to English.
export const trendPersonalStrings = {
  "Trends scope label": "Topics to show",
  "Trends scope mine": "My fields",
  "Trends scope all": "All IT",
  "Trends scope mine summary": "Showing topics for: {{fields}}.",
  "Trends scope mine basis": "Trend verdicts and forecasts are still measured across all of IT.",
  "Trends scope unmatched": "Not linked to any Trends topic yet: {{fields}}.",
  "Trends scope too few": "Trends covers IT only and has too few topics for your fields, so all IT topics are shown.",
  "Trends scope no profile": "Add research fields to your profile to see the trends closest to your work.",
  "Trends scope unavailable": "Your fields could not be matched right now, so all IT topics are shown.",
  "Trends scope edit fields": "Edit research fields",
  "Trends scope show all": "Show all IT topics",
  "Trends scope keywords note": "These keywords cover Computer Science as a whole, not only your fields.",
  "Trends scope forecast overview note": "This overview covers all of IT, not only your fields.",
  "Trends scope forecast empty": "The latest forecast has no topics in your fields.",
  "Onboarding fields trends note": "Trends shows topics in these fields first. It covers IT topics only, so for other fields you may see all of IT.",
} as const;

export const trendPersonalViStrings: Record<keyof typeof trendPersonalStrings, string> = {
  "Trends scope label": "Chủ đề cần hiện",
  "Trends scope mine": "Lĩnh vực của tôi",
  "Trends scope all": "Toàn ngành CNTT",
  "Trends scope mine summary": "Đang hiện các chủ đề thuộc: {{fields}}.",
  "Trends scope mine basis": "Kết luận xu hướng và dự đoán vẫn tính trên toàn ngành CNTT.",
  "Trends scope unmatched": "Chưa liên kết được với chủ đề nào của trang này: {{fields}}.",
  "Trends scope too few": "Trends chỉ phủ ngành CNTT và có quá ít chủ đề thuộc lĩnh vực của bạn, nên đang hiện toàn ngành CNTT.",
  "Trends scope no profile": "Thêm lĩnh vực nghiên cứu vào hồ sơ để xem các xu hướng gần với bạn nhất.",
  "Trends scope unavailable": "Hiện chưa xác định được chủ đề theo lĩnh vực của bạn, nên đang hiện toàn ngành CNTT.",
  "Trends scope edit fields": "Sửa lĩnh vực nghiên cứu",
  "Trends scope show all": "Xem toàn ngành CNTT",
  "Trends scope keywords note": "Các từ khóa này thuộc toàn ngành Khoa học máy tính, không chỉ lĩnh vực của bạn.",
  "Trends scope forecast overview note": "Phần tổng quan này nói về toàn ngành CNTT, không chỉ lĩnh vực của bạn.",
  "Trends scope forecast empty": "Lần dự đoán gần nhất không có chủ đề nào thuộc lĩnh vực của bạn.",
  "Onboarding fields trends note": "Trang Xu hướng sẽ ưu tiên các chủ đề thuộc lĩnh vực này. Trang chỉ có chủ đề CNTT, nên với lĩnh vực khác bạn có thể thấy toàn ngành CNTT.",
};
