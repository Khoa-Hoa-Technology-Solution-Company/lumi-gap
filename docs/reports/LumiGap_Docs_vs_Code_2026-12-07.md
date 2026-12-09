# Đối chiếu docs với code và với mẫu trường, 07/12/2026

**Phạm vi.** 8 report trong `docs/reports` (R1–R7 và Research Component, bản docx ngày 05–06/12) đối chiếu với **origin/main `63a7ea51`** (07/12/2026 16:54). Mẫu trường: thư mục `new template report` (template v2, guideline, sample; file ngày 30/11). Chỉ báo cáo, chưa sửa gì.

## Kết luận

1. **Theo mẫu trường: đạt về cấu trúc.**
   - Tiêu đề cấp 1–3 của cả 8 report khớp template v2, đúng thứ tự.
   - Ba chỗ script báo "thiếu" chỉ là tiêu đề giữ chỗ đã được thay bằng tên thật: `WF-01 <workflow name>` và `Research component: <research topic>`.
   - Bảy điểm lệch về ký pháp hình và số hình (bản rà soát 05/12) đã sửa xong.
2. **Theo code: chưa đồng nhất.**
   - Docs đang ghi baseline main `35f91428` (06/12). Từ đó đến `63a7ea51` có 31 commit, sửa 656 file (+67.899 / −11.506 dòng), thêm 11 migration và 5 model mới (264 → 269).
   - Nhiều tính năng mới chưa có trong report nào. Một luật cũ trong R3 nay đã sai (L1).

## Lệch giữa docs và code (main 63a7ea51)

| # | Mức | Nội dung code mới | Docs hiện tại | Phải sửa ở |
|---|---|---|---|---|
| L1 | **Cao** | Giảng viên đã xác minh được tự cấp `GAP_VALIDATION`: `policyCapabilities` và `assertGapValidation` (commit b2afb6e7). | R3 BR-09 ghi "No grant path for GAP_VALIDATION exists yet (known defect)"; actor "Gap validation expert" mô tả chưa đúng. | R3 BR-09, actor, UC-14, FR-20; R4 capabilityService; R5 TC-F06-xx (điều kiện trước); R7; WORKFLOWS.md M1 |
| L2 | **Cao** | Trang Trends chuyển sang **forecast-first, 3 tab**: dự báo chủ đề, giải thích cơ hội (`TrendForecastRun`, `TrendForecastTopic`, `GET /trends/forecast`, admin `POST /trends/forecast/refresh`, cron `TREND_FORECAST_CRON`, nhãn độ phủ). | FR-11, FR-70, UC-09, UC-61, UI-04 chỉ mô tả verdict, emerging keyword, theo dõi chủ đề. | R1 (nhóm tính năng), R3 FR-11/70, UC, UI, BR-33; R4 (module trends, ERD, worker); R6; R7 |
| L3 | **Cao** | Tính năng mới **Research Briefs** (Saved research directions): `/research-briefs`, `/research-briefs/:id`; tạo brief từ forecast, kiểm tra độ phủ tài liệu, câu hỏi nghiên cứu do AI sinh (**5 credit**, `generate_brief_questions`), tạo project từ brief. | Không có trong report nào. BR-03 thiếu giá 5 credit. | R1, R3 (FR, UC, BR-03, UI, screen flow), R4 (class, ERD `research_briefs`, API), R5 (test), R6, R7 |
| L4 | Trung bình | Gap: `POST /gaps/:id/request-validation`, `PATCH /gaps/:id/candidate` (sửa gap cá nhân), `GET /gaps/:id/evidence-options`, câu hỏi nghiên cứu trong gap analysis (migration `gap_analysis_research_question`), closure check theo phạm vi (`scope_gap_closure`). | FR-17..20 có luồng chính nhưng chưa có các endpoint và trường này. | R3 FR-17..20, UC-13/14; R4 sequence WF-02, API; R7 |
| L5 | Trung bình | Quản lý người dùng: admin tạo hoặc mời user (`AccountInvitation`), trang `/activate-account`, gửi lại hoặc thu hồi lời mời, mời admin cần xác nhận, đổi e-mail, gửi reset mật khẩu, xem và thu hồi phiên. | R3 có "invitation" (16 lần) cho review và dự án; chưa có vòng đời tài khoản do admin tạo. | R3 FR quản trị, UC-33.., UI; R4 admin module, ERD D1; R6 (admin); R7 |
| L6 | Trung bình | Mentoring: giao việc trực tiếp cho mentee (`/assignments`, rút lại, duyệt kết quả), hộp chat mentor (`MentorChatRead`, `/academic-support/messages`), phạm vi mentorship khi đã chấp nhận, closeout. | Chưa có giao việc, hộp chat, closeout. | R3 FR-66..77 (mentor), UC, UI; R4; R6; R7 |
| L7 | Trung bình | Vòng đời project: rời project, chuyển quyền chủ, xem lịch sử và tác động khi gỡ thành viên, điều kiện hoàn thành, hoàn thành và mở lại, research outputs có phiên bản, publication attempts và outcomes, tra DOI, kháng nghị integrity case. | R3 chỉ nhắc "transfer ownership" 1 lần, complete/reopen 5 lần; chưa có research outputs, publication. | R3 FR project, BR-10, UC, UI; R4 project module, ERD D5; R6; R7 |
| L8 | Thấp | Manuscript: gắn nguồn từ xa, import bundle, sync source, research sources. | Chưa có. | R3 FR manuscript; R4; R7 |
| L9 | Thấp | Số liệu: 269 model Prisma (docs ghi 264); 11 migration mới; env mới `TREND_FORECAST_*`. | R4, R7 ghi 264. | R4 2.x, phụ lục env; R7 |
| L10 | Thấp | Baseline: docs ghi main `35f91428`. | — | Record of Changes của mọi report |

## Lệch giữa docs và production

Verity xác nhận ngày 07/12/2026: production (lumigap.io.vn) đang chạy `63a7ea51`. Đã kiểm tra trên production (khách, chỉ đọc): trang Trends mở tab Forecast; bản dự báo tạo ngày 07/12/2026, năm quyết định 2026, xếp hạng 309 chủ đề. Trang validation queue từ chối admin là đúng với code mới: admin cần được cấp quyền thủ công.

## Đề xuất thứ tự sửa

1. **L1** (một luật sai, sửa ít chỗ) và **L9, L10** (số liệu, baseline).
2. **L3 Research Briefs** và **L2 Trends forecast**: tính năng mới, ảnh hưởng nhiều report.
3. **L4** gap, rồi **L5–L8**.
4. Build lại R1–R7 và RC từ generator, chạy kiểm tra cấu trúc theo template v2, cập nhật Record of Changes, chụp lại màn hình R6 khi production đã deploy bản mới.

Mỗi mục sửa phải đọc code trên `63a7ea51` (hoặc main mới hơn lúc sửa), không lấy từ docs khác.

## Đã sửa (07/12/2026, chưa commit)

- L1–L8 đã đưa vào generator và build lại cả 8 report từ code main `63a7ea51`. Tiêu đề cấp 1–3 giữ nguyên như bản đạt template v2 (so từng report, không lệch).
- R3:
  - Thêm FR-85 (Research Briefs), FR-86 (Trend forecast), FR-87 (kích hoạt tài khoản từ lời mời), FR-88 (research outputs, publication attempts), FR-89 (hoàn thành và mở lại project).
  - Mở rộng FR-11, 17, 20, 21, 23, 24, 27, 36, 56, 68, 77.
  - Thêm UC-76..81, UI-74..77, BR-86..92, NS-26..27, MSG52..55, 7 dòng ma trận quyền.
  - BR-03 thêm giá 5 credit; BR-09 và FR-20 theo quyền GAP_VALIDATION tự cấp.
  - **FR-20 đổi Partial → Implemented** vì code đã làm xong; cần nhóm xác nhận.
- R4: 52 module, 14 worker, 215 migration, 269 model; thêm module research-briefs và academic-safety, 15 dòng API, 2 dòng thiết kế AI (forecast, câu hỏi brief).
- R1: nhóm G1, G4, G5. R2: task X33, X34 (1 commit-day mỗi task, đo bằng git; tổng 183 MD). R5: danh sách chưa test. R6: 215 migration, biến TREND_FORECAST_*, WF-02, 6 dòng hướng dẫn. R7: 89 FR.
- Workbook R5 (`LumiGap_Report5_Test_Cases.xlsx`): điều kiện trước của TC FR-20.
- Chưa làm:
  - Ảnh R6: đã chụp 7 ảnh trên production (Forecast, Saved research directions, Research Outcomes, Closeout, Add / Invite user), chỉ xem, không tạo hay sửa dữ liệu. Chưa chụp: rời project, giao việc mentor, kích hoạt tài khoản.
  - Sơ đồ use case cho UC-76..81.
  - Logical ERD chưa vẽ 5 bảng mới. Đã ghi chú trong R4.
  - Chưa có test case cho FR-85..89.
