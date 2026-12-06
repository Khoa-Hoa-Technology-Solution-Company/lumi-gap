# Tình trạng các mục chưa đạt — LumiGap, 01/12/2026

Đối chiếu hai file `LumiGap_Review_Checklist_2026-11-30.md` và `LumiGap_Diagram_Review_2026-11-30.md`. Code: main 7e66d811. Bản report mới nằm trong `D:\K9\Reports_Output`.

## A. Đã hoàn thành

### Report
| Mục | Đã làm |
|---|---|
| R1 – Context diagram | Thêm hệ thống ngoài ccf-deadlines và Push services (FCM, Expo); chú thích "eleven external systems" |
| R1 – Phạm vi mobile, LI-10 | Cập nhật theo app mobile mới (Google sign-in, onboarding, conferences, submissions, public profile, credits, push) |
| R2 – Task P04 "Jenkins" | Giữ tên baseline đã duyệt, thêm ghi chú: triển khai thật dùng GitHub Actions lên Azure VM |
| R3 – Mỗi BR một câu | Tách thành BR-34..BR-46, mỗi BR một quy tắc; FR-73 có BR-46 |
| R3 – Ma trận phân quyền | Đã sửa đủ 5 cột vai trò (từ 30/11) |
| R3 – Màn hình mobile mới | UI-63..UI-67; UI-38 (Google sign-in), UI-53 (For you) |
| R3 – External Interfaces | Thêm ccf-deadlines, Push services (FCM); khớp Context diagram và component diagram |
| R3 – FR mới | FR-72..FR-77; AC-34.2 (push), AC-74.4 (KNOWLEDGE_EMBED) |
| R4 – Activity WF-01..05 | Mã BR ở mọi điểm rẽ (render lại bằng PlantUML) |
| R4 – Baseline | main 7e66d811, 187 migration; Entity Dictionary 1.4, 849 kiểm tra vẫn đạt |
| R5 – Workbook Test Cases v2.3 | 139 case; RUN-05 + RUN-06 (01/12) chạy 30 case mới: 28 đạt, 2 lỗi (DFID-02, DFID-03); pass rate 127/139 = 91% |
| R5 – TODO và case thiếu | Đã viết và chạy TC-F04-07, TC-F12-06, TC-F13-07; 11 luồng thay thế (-04) chạy qua API |
| R5 – Thang severity | Theo mẫu v2 (Critical = show-stopper, Major, Minor, Cosmetic) |
| R5 – Ma trận | Kết quả ghi đúng số case đã chạy |
| R6 – Biến môi trường | Thêm PUBLIC_WEB_ORIGIN, API key pool, conference discovery, tag suggestions, FCM |
| R7 – References | Chương IV dùng chung danh sách [6]–[11]; một kiểu trích dẫn |
| R7 – VIII.1 minh chứng | Thêm link workbook trong repo |
| R7 – VIII.4 đóng góp | Số commit lấy lại từ git trên main 7e66d811 |

### Sơ đồ
| Sơ đồ | Đã làm |
|---|---|
| Gantt | Tên thanh theo mục tiêu demo; mốc R1, R2, R3, R4 + RC phần 1–4, R5–R7 + RC kết quả |
| Use case | Thêm sơ đồ 5 cho UC-57..UC-68, có actor «time» Scheduler |
| Screen flow (9) | Mỗi hộp có mã UI-xx; chấm đen điểm vào; điều kiện vai trò [ ] theo route guard (app-routes.tsx); màn hình ở sơ đồ khác dùng màu tím thay nét đứt; thêm UI-59 (/conferences), UI-60, UI-61, UI-62; mobile thêm 5 màn hình mới |
| State machine | Guard có BR-12, BR-13; VerificationEvidence và Submission có choice pseudostate sau initial; Submission ghi rõ vì sao không có final state |
| Activity WF (9) | Guard có mã BR |
| Context, component, deployment | Thêm ccf-deadlines và FCM; baseline 7e66d811; component có interface lollipop (REST /api/v1, WSS /collab, BullMQ queues), PostgreSQL hình trụ, phụ thuộc nét đứt |
| ERD khái niệm | Chú thích ghi đã kiểm lại trên main 15d04066 |
| RC Evaluation Flow | Có baseline A, metric precision với khoảng tin cậy, tiêu chí quyết định và nhánh không đạt |
| .drawio | Mọi sơ đồ có file .drawio khớp SVG |

## B. Cần bạn hoặc nhóm làm (không tự làm được)

| # | Việc | Ai | Ghi chú |
|---|---|---|---|
| 1 | Lớp; R1 mục 10 (tên tiếng Việt đã điền 02/12) (thay đổi so với phiếu, ngày GVHD đồng ý) | Bạn + GVHD | Cần phiếu đăng ký đã duyệt |
| 2 | Chốt mục tiêu OBJ-01 và ngưỡng NFR-08, AI-01..AI-06 | Nhóm + GVHD | |
| 3 | Minh chứng cho PB-01..PB-03 (phỏng vấn, khảo sát) | Nhóm | |
| 4 | Người phụ trách WP5 và owner của các task TBD ở R2 | Trưởng nhóm | |
| 5 | Ngày thật của từng iteration, tuần GVHD xác nhận RC | Trưởng nhóm | Theo Student Guide |
| 6 | Khai báo công cụ AI từng người (R2 mục 8, R7 VIII.3) | Mỗi thành viên | |
| 7 | Link Jira, thư mục biên bản họp (R2 mục 11); số PR review và issue đã đóng (R7 VIII.4) | Trưởng nhóm | Máy chưa cài GitHub CLI |
| 8 | Kiểm tra branch protection của main; tạo tag release-1.0 cho bản bảo vệ | Trưởng nhóm | |
| 9 | Merge bản sửa DFID-01; quyết định DFID-02 (CHECK 10 MiB và giới hạn upload 50 MiB) và DFID-03 (e-mail cơ quan) | Dev (Thanh) | Sau khi sửa, chạy lại test |
| 10 | Owner xác nhận 34 case do AI soạn (đã đối chiếu code và chạy 30 case; TODO và TC-F04-07 đã xong) | Owner từng case | |
| 11 | Dựng staging: chạy 5 test E2E, TC-N4, 10 kịch bản demo, NFR-03, NFR-06, NFR-08, buổi validation | Nhóm | |
| 12 | 4 luồng thay thế còn lại: TC-F03-04 (worker retry), TC-F04-04 (LLM cache), TC-F08-04 (e-mail mời), TC-F13-04 (trang PayOS); 11 case đã chạy qua API nên có thể chạy lại qua giao diện | Owner từng case | System level hiện 10/40 |
| 13 | Điền số use case đã hoàn thành (Test Statistics) | Nhóm | |
| 14 | Xác nhận ADR-01..ADR-03; viết ADR kết luận RQ-1 sau khi chạy thí nghiệm | Nhóm + bạn | |
| 15 | Sinh OpenAPI tự động (hoặc GVHD chấp nhận bản viết tay) | Dev | |
| 16 | Cài đặt thử trên máy sạch và ghi ngày (R6) | Bạn | |
| 17 | Chụp ORCID recovery khi production đã deploy bản có trang này (conferences, admin conferences, API keys đã chụp 02/12 và đưa vào R4/R6) | Bạn | Production 02/12 chưa có /admin/orcid-recovery |
| 18 | Diễn tập khôi phục backup database | Hòa | |

## C. Còn có thể làm thêm (tuỳ chọn, mình làm được nếu bạn muốn)
- Context diagram vẽ hệ thống hình elip (chỉ khi hội đồng yêu cầu đúng kiểu Wiegers).
- Tách ERD khái niệm theo miền để dễ đọc khi in; note BR gắn class; bảng alt → TC cho sequence.
- Commit nhánh test `test/report5-v2-cases` (4 file test mới + helper) và các thay đổi trong `docs/review2-cleanup`.
