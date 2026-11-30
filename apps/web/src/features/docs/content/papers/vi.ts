import { DOCS_SECTIONS as S, docsPath } from "../../docs-section-ids";
import type { DocsModuleContent } from "../../docs.types";
import type { PaperScoresSectionId } from "./index";

export const paperScoresVi: DocsModuleContent<PaperScoresSectionId> = {
  groupHeading: "Điểm của bài báo",
  sections: {
    [S.paperQuality]: {
      heading: "Quality: độ đầy đủ metadata",
      summary: "Con số **Quality** trên thẻ kết quả tìm kiếm cho biết bản ghi của bài báo có đủ thông tin mô tả hay không. Nó **không** đánh giá chất lượng khoa học của bài.",
      body: [
        { kind: "heading", id: "fields", text: "Bảy trường được kiểm tra" },
        {
          kind: "table",
          columns: ["Trường", "Được tính là có khi"],
          rows: [
            ["Tiêu đề", "Không rỗng."],
            ["Tóm tắt (abstract)", "Dài ít nhất **250 ký tự**. Dòng trích dẫn ngắn mà OpenAlex đôi khi lưu thay cho abstract không được tính."],
            ["DOI", "Không rỗng."],
            ["Tạp chí / hội nghị", "Không rỗng."],
            ["Năm xuất bản", "Là số nguyên dương."],
            ["Tác giả", "Có ít nhất một tác giả."],
            ["Link truy cập mở", "Có đường dẫn open access."],
          ],
        },
        {
          kind: "formula",
          lines: ["Quality = (số trường có dữ liệu) / 7 × 100%"],
          legendHeading: "Trong đó:",
          legend: [{ symbol: "7", meaning: "Tổng số trường ở bảng trên. Mỗi trường có trọng số bằng nhau." }],
        },
        {
          kind: "example",
          heading: "Ví dụ",
          blocks: [
            { kind: "paragraph", text: "Một bài có tiêu đề, abstract 1.200 ký tự, DOI, tên tạp chí, năm 2021 và 4 tác giả, nhưng không có link truy cập mở: 6 / 7 trường, **Quality = 86%**." },
          ],
        },
        { kind: "heading", id: "colors", text: "Màu chấm bên cạnh" },
        {
          kind: "callout",
          tone: "convention",
          text: "Chấm **xanh** khi Quality ≥ 80% (tức 6 hoặc 7 trường), chấm **vàng** khi thấp hơn. Ngưỡng 80% do dự án chọn để tách bản ghi gần đầy đủ khỏi bản ghi thiếu nhiều thông tin.",
        },
        { kind: "heading", id: "when", text: "Khi nào điểm được tính" },
        {
          kind: "list",
          items: [
            "Bài nhập từ OpenAlex được tính lại **mỗi lần đồng bộ** (sync, nhập theo chủ đề, theo dõi chủ đề…).",
            "Bài do người dùng tải lên dùng một thang chấm riêng khi gửi yêu cầu (kiểm tra metadata, DOI, trùng lặp, phân loại chủ đề…). Thang đó còn quyết định số credit khi tải bài, nên hai loại bài không so sánh trực tiếp được với nhau.",
          ],
        },
        {
          kind: "callout",
          tone: "limitation",
          items: [
            "Chỉ kiểm tra trường **có hay không**, không kiểm tra nội dung đúng hay sai.",
            "Bài không có link truy cập mở vẫn có thể là bài rất tốt; nó chỉ mất 1 / 7 điểm.",
            "Quality cao **không** có nghĩa bài được trích dẫn nhiều. Xem [Tín hiệu nghiên cứu](" + docsPath(S.paperResearchSignal) + ") cho chỉ số về tác động.",
          ],
        },
      ],
    },
    [S.paperResearchSignal]: {
      heading: "Tín hiệu nghiên cứu (Overall Signal)",
      summary: "Điểm **Overall Signal** trong trang chi tiết bài báo tổng hợp tác động trích dẫn, độ mới và độ đầy đủ metadata. Điểm được tính bằng công thức cố định, **không dùng AI**.",
      body: [
        {
          kind: "formula",
          lines: ["Overall = 0,75 × Tác động trích dẫn + 0,20 × Độ mới + 0,05 × Metadata"],
          caption: "Mỗi thành phần nằm trong khoảng 0–1; kết quả hiển thị trên thang 100.",
          legendHeading: "Trong đó:",
          legend: [
            { symbol: "Tác động trích dẫn", meaning: "Xem [cách tính](" + docsPath(S.paperResearchSignal, "impact") + ") bên dưới." },
            { symbol: "Độ mới", meaning: "Xem [cách tính](" + docsPath(S.paperResearchSignal, "recency") + ") bên dưới." },
            { symbol: "Metadata", meaning: "Chính là [Quality](" + docsPath(S.paperQuality) + ") viết dưới dạng 0–1." },
          ],
        },
        {
          kind: "callout",
          tone: "convention",
          text: "Trọng số 75% / 20% / 5% là lựa chọn của dự án (phiên bản `paper-score-v3`): tác động trích dẫn là tín hiệu mạnh nhất, độ mới vẫn có ảnh hưởng, còn metadata chỉ trừ nhẹ những bản ghi thiếu thông tin.",
        },
        { kind: "heading", id: "impact", text: "Tác động trích dẫn" },
        { kind: "paragraph", text: "Hệ thống dùng chỉ số đã chuẩn hoá theo lĩnh vực của OpenAlex khi có, và chỉ dùng số trích dẫn thô khi không có:" },
        {
          kind: "table",
          columns: ["Dữ liệu có sẵn", "Tác động trích dẫn"],
          rows: [
            ["Percentile và FWCI", "0,7 × percentile + 0,3 × FWCI'"],
            ["Chỉ percentile", "percentile"],
            ["Chỉ FWCI", "FWCI'"],
            ["Không có cả hai", "log₁₀(trích dẫn mỗi năm + 1) / log₁₀(101)"],
          ],
        },
        {
          kind: "formula",
          lines: ["FWCI' = FWCI / (FWCI + 1)", "trích dẫn mỗi năm = số trích dẫn / max(1, năm hiện tại − năm xuất bản)"],
          legendHeading: "Trong đó:",
          legend: [
            { symbol: "percentile", meaning: "`citation_normalized_percentile` của OpenAlex (0–1): bài được trích dẫn nhiều hơn bao nhiêu phần trăm số bài cùng loại, cùng năm, cùng lĩnh vực." },
            { symbol: "FWCI", meaning: "Field-Weighted Citation Impact. FWCI = 1 là mức trung bình thế giới, khi đó FWCI' = 0,5. FWCI rất cao tiến gần 1 nhưng không vượt quá." },
            { symbol: "101", meaning: "Từ 100 trích dẫn mỗi năm trở lên thì đạt điểm tối đa 1. Chia theo năm để bài mới không bị thiệt so với bài đã có nhiều năm tích luỹ trích dẫn." },
          ],
        },
        { kind: "sources", ids: ["openalex-works"] },
        { kind: "heading", id: "recency", text: "Độ mới" },
        {
          kind: "formula",
          lines: ["Độ mới = max(0, 1 − (năm hiện tại − năm xuất bản) / 10)"],
          legendHeading: "Trong đó:",
          legend: [{ symbol: "10", meaning: "Cửa sổ 10 năm: bài năm nay được 1, bài cũ hơn 10 năm được 0. Bài ghi năm tương lai (in trước) được 1." }],
        },
        {
          kind: "example",
          heading: "Ví dụ tính tay (năm hiện tại 2026)",
          blocks: [
            { kind: "paragraph", text: "Bài năm 2021, 120 trích dẫn, OpenAlex không có percentile và FWCI, Quality = 6 / 7." },
            {
              kind: "formula",
              lines: [
                "Trích dẫn mỗi năm = 120 / 5 = 24",
                "Tác động = log₁₀(25) / log₁₀(101) = 1,398 / 2,004 ≈ 0,70",
                "Độ mới   = 1 − 5 / 10 = 0,50",
                "Metadata = 6 / 7 ≈ 0,86",
                "Overall  = 0,75 × 0,70 + 0,20 × 0,50 + 0,05 × 0,86 ≈ 0,67  →  67 / 100",
              ],
            },
            { kind: "paragraph", text: "Nếu bài đó có percentile 0,90 và FWCI 1,5 thì Tác động = 0,7 × 0,90 + 0,3 × 0,60 = **0,81**." },
          ],
        },
        {
          kind: "callout",
          tone: "limitation",
          items: [
            "Đây là tín hiệu từ metadata, **không** phải đánh giá tính đúng đắn khoa học của bài.",
            "Không phụ thuộc vào câu tìm kiếm: độ liên quan với truy vấn được tính riêng khi tìm kiếm.",
            "Điểm được tính lại khi bài được đồng bộ lại. Giữa hai lần đồng bộ, số trích dẫn và độ mới có thể đã cũ.",
          ],
        },
      ],
    },
  },
};
