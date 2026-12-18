# Review sơ đồ theo prompt 13 loại — LumiGap, 30/11/2026

Phạm vi: 50 sơ đồ có trong Reports 1–7 và Research Component (thư mục `docs/diagrams`, bản 30/11/2026). Sơ đồ cùng loại được chấm chung; các điểm lệch riêng được ghi tên file. Nguồn của nhóm là draw.io và SVG sinh bằng script, không phải PlantUML/Mermaid; phần sửa giữ đúng công cụ gốc (sửa trực tiếp trong `.drawio` và `.svg`).

Thang điểm: 1 Đúng câu hỏi · 2 Ký pháp · 3 Đầy đủ · 4 Nhất quán · 5 Dễ đọc · 6 Minh bạch (mỗi mục 0–2).

## Tổng hợp

| Loại (số sơ đồ) | Điểm | Kết luận | Vấn đề chính |
|---|---|---|---|
| 1 Context diagram (1) | 10/12 | Đạt | Hệ thống vẽ hình chữ nhật bo góc, Wiegers dùng hình tròn/elip |
| 2 Gantt (1) | 7/12 | Phải sửa | Thiếu mốc R1 và từng mốc R5, R6, R7; thiếu mốc GVHD xác nhận RC; chưa có ngày thật |
| 3 Use case (7) | 10/12 | Đạt | Không có actor «time» (Scheduler); 3(a) còn 4 đường cắt (3 không tránh được) |
| 4 Activity có swimlane (1 tổng thể + 11 WF) | 9/12 | Đạt (WF cần sửa) | Sơ đồ tổng thể có BR ở mọi điểm rẽ; activity WF-01..05 ở R4 không ghi mã BR trên guard |
| 5 State machine (4) | 9/12 → 10/12 sau sửa | Đạt | Đã thêm BR-12, BR-13 vào guard; còn: initial có 2 chuyển đi ra (VerificationEvidence, Submission) |
| 6 Screen flow (9) | 6/12 | Phải sửa | Không có mã UI-xx, không có điểm vào (chấm đen), không ghi điều kiện vai trò, không gắn FR |
| 7 Component (1) | 9/12 | Đạt | Không có interface lollipop; CSDL không vẽ hình trụ; phụ thuộc vẽ nét liền |
| 8 Deployment (1) | 11/12 | Đạt | Không có môi trường staging (thực tế chưa có) |
| 9 ERD khái niệm + logic (2) | 9/12 | Đạt | Chen dùng nhất quán; ERD khái niệm có 137 giao cắt, khó đọc khi in; chú thích còn ghi main 019749f |
| 10 Class (2) | 10/12 | Đạt | BR ghi trong bảng R4 Table 12 thay vì note gắn class trên hình |
| 11 Sequence (5) | 10/12 | Đạt | Có alt/opt và tên hàm thật; chưa có bảng alt → TC ở R5 |
| 12 Flowchart thuật toán | – | Không áp dụng | R4 mục 3.3 dùng pseudocode, không có flowchart |
| 13 Flowchart thiết kế đánh giá (1) | 7/12 | Phải sửa | Không ghi metric, tiêu chí quyết định chốt trước, nhánh không đạt; nhãn "yes" đè mũi tên |

## 1. Context diagram — R1_Context_Diagram

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a1 | Hệ thống một hình duy nhất ở giữa | Cần sửa | Hộp "LumiGap [System, one black box]" bo góc | Đổi thành elip nếu hội đồng yêu cầu đúng kiểu Wiegers. |
| a2 | Thực thể ngoài xuất hiện một lần | Đạt | 4 vai trò + 10 hệ thống, mỗi cái một hộp | |
| a3 | Mũi tên một chiều, nhãn dữ liệu | Đạt | "works, authors, topics metadata", "conference deadlines, CORE / CCF ranks" | |
| a4 | Không nối hai thực thể ngoài; không có Scheduler | Đạt | | |
| e | Nhất quán R3 mục 2, 6; R4 component | Đạt | ccf-deadlines có ở cả ba sau cập nhật | |
| C5 | Chú thích là câu kết luận | Đạt | "LumiGap exchanges research data with four user roles and ten external systems" | |

## 2. Gantt — R2_Gantt (Phải sửa)

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Trục tuần, mốc hình thoi | Đạt | W1..W12, mốc đỏ hình thoi | |
| a | Tên thanh nêu thứ demo được + WF | Cần sửa | "It1 Scope baseline and platform skeleton", "It2 Access control, migrations and CI" | Đặt tên theo mục tiêu demo ở R2 Table 4 ("Users sign in and search the corpus"). |
| b | Mốc nộp Report 1–7 | Không đạt | Chỉ có "M1 R2 + technical baseline", "M2 R3 SRS", "M3 R4 SDD", "M5 release, R5-R7" | Thêm mốc R1 (tuần 1, theo R2 Table 9) và tách R5, R6, R7. |
| b | Mốc GVHD xác nhận RC phần 1–4 | Không đạt | Không có | TODO: tuần GVHD xác nhận RC (nhóm bổ sung). |
| e | Khớp bảng iteration R2 mục 3 | Đạt | 6 iteration 2 tuần | |

## 3. Use case — R3_UseCase_1a..4

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Actor ngoài ranh giới; hệ thống ngoài có stereotype | Đạt | "«external system»" | |
| a | Association không mũi tên; include nét đứt | Đạt | 1(a) có một «include» | |
| b | Mã UC-xx, tên động-tân | Đạt | "UC-33 Review lecturer verification" | |
| b | Tác nhân thời gian | Cần sửa | Không có actor «time»; Scheduler là actor ở R3 Table 2 | Thêm actor «time» Scheduler cho UC có job định kỳ (ví dụ topic watch, discovery). |
| c | ≤15–20 UC mỗi sơ đồ | Đạt | Nhiều nhất 10 UC | |
| e | UC-57..UC-68 chưa có trên sơ đồ | Cần sửa | Bảng UC có 68 UC, sơ đồ chỉ vẽ tới UC-56 | Vẽ thêm sơ đồ 5 cho UC-57..UC-68. |

## 4. Activity diagram

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Swimlane, initial, final | Đạt | R3_Overall_Business_Flow: 5 lane, 1 initial, 1 final | |
| b | Mã BR ở mọi điểm rẽ | Đạt (tổng thể) / Cần sửa (R4 WF) | Tổng thể: "Enough credits? (BR-03, BR-04)"; R4_WF01..05_Activity: guard không có mã BR | Ghi mã BR vào guard của activity WF ở R4 theo R3 mục 3. |
| b | Nhánh ngoại lệ | Đạt | "[refine / rejected]", "[no: choose another reviewer]" | |

## 5. State machine (đã sửa một phần)

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Tên trạng thái trùng enum | Đạt | "PENDING", "NEEDS_MORE_INFORMATION", "ready_for_review" | |
| a | Initial có đúng một chuyển | Cần sửa | VerificationEvidence: 2 chuyển từ initial (tới PENDING và VERIFIED); Submission: 2 chuyển | Thêm choice pseudostate sau initial. |
| a | Nhãn event [guard] / action | Đạt | "decideVerification() [approve; BR-13]" | |
| b | Guard ghi mã BR | Đạt (sau sửa) | Đã thêm BR-13 (6 chuyển VerificationEvidence), BR-12 (ReviewRequest, Submission) theo R3 mục 4.4 | |
| b | Final state | Cần sửa | Submission không có final state | Thêm final sau trạng thái đóng nếu nghiệp vụ có kết thúc. |
| b | Bảng chuyển bị cấm | Đạt | R3 mục 4.4 "Forbidden: …" | |

## 6. Screen flow (Phải sửa)

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Mỗi hộp có mã UI-xx | Không đạt | "Reports /reports" (không có UI-16) | Thêm mã UI theo R3 mục 5 vào từng hộp. |
| a | Điểm vào là chấm đen | Không đạt | Không có | Thêm chấm đen ở login / deep link. |
| a | Điều kiện vai trò trong [ ] | Không đạt | Nhãn chỉ có hành động ("open report") | Ghi [Admin], [verified lecturer]… theo ma trận phân quyền. |
| b | Popup phân biệt | Cần sửa | Nét đứt đang dùng cho "screen drawn in another diagram" | Dùng nét đứt cho dialog; dùng màu khác cho màn hình ở sơ đồ khác. |
| e | Màn hình mới UI-59..62 | Không đạt | Chưa có trong ScreenFlow_4_Admin và không có /conferences | Vẽ bổ sung. |

## 7. Component — R4_Component_Diagram

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Tên, công nghệ, trách nhiệm | Đạt | "REST API — Express 5, /api/v1…" | |
| a | Interface lollipop; phụ thuộc nét đứt | Cần sửa | Mũi tên nét liền, không có interface | Thêm interface được cung cấp (REST /api/v1, BullMQ queues) và đổi phụ thuộc sang nét đứt. |
| a | CSDL hình trụ | Cần sửa | PostgreSQL vẽ hộp «database» | Vẽ hình trụ. |
| b | Nhãn giao thức, sync/async | Đạt | "HTTPS JSON, sync", "enqueue jobs, async" | |

## 8. Deployment — Đạt (11/12). Node 3D, container trong node, cổng "HTTPS 443", "SSH (forced command: deploy.sh)"; khớp R6 mục 2.2 D.

## 9. ERD — Đạt (9/12). Chen nhất quán; 849 kiểm tra đạt trên main 15d04066; cần cập nhật chú thích "main 019749f" của ERD khái niệm và cân nhắc tách theo miền để đọc được khi in.

## 10–11. Class, Sequence — Đạt (10/12). Tên hàm thật (runRagPipeline, decideVerification); thiếu note BR gắn class trên hình và bảng alt → TC.

## 13. RC_Evaluation_Flow (Phải sửa)

| # | Mục kiểm tra | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| a | Bắt đầu từ dữ liệu (nguồn, kích thước) | Cần sửa | "Fix topic list and evidence packs" | Ghi nguồn và số topic (TODO: số topic do nhóm chốt). |
| a | Phương án và baseline song song | Đạt | A: LLM only, B: + local test, C: + global veto | |
| b | Metric, tiêu chí chốt trước, nhánh không đạt | Không đạt | "Precision per configuration + decision" | Ghi metric precision và tiêu chí chọn ở RC mục 4; thêm nhánh "không phương án nào đạt". |
| — | Dễ đọc | Cần sửa | Nhãn "yes" đè mũi tên | Dời nhãn. |

## Đã sửa trong lần này
- R4_State_VerificationEvidence (.drawio, .svg): `[approve]` → `[approve; BR-13]`, `[reject]` → `[reject; BR-13]`, `[more_info]` → `[more_info; BR-13]`, hai guard invalidate thêm `; BR-13`, chuyển submit thêm `[BR-13]` — mục a/b state machine, nguồn R3 mục 4.4.
- R4_State_ReviewRequest_a, R4_State_Submission: `reviewRequestService.create()` → `… [BR-12]`; guard "external invitation accepted" thêm `; BR-12`.

## Cần nhóm bổ sung
- Tuần GVHD xác nhận RC phần 1–4 (Gantt); ngày thật của iteration.
- Số topic và kích thước tập đánh giá (RC flow); tiêu chí quyết định đã chốt.

## Việc nhóm tự xác nhận
- File nguồn nằm trong /docs/diagrams (đã có đủ .drawio và .svg); đã qua review pull request; đã khai báo dùng AI ở Report 2 mục 8.

## 5 việc nên sửa trước
1. Screen flow: thêm mã UI-xx, điểm vào, điều kiện vai trò và màn hình mới.
2. Gantt: thêm mốc R1, R5, R6, R7, mốc RC; đổi tên thanh theo mục tiêu demo.
3. RC flow: metric, tiêu chí quyết định, nhánh không đạt.
4. Activity WF ở R4: mã BR trên guard.
5. Use case: sơ đồ cho UC-57..UC-68 và actor «time».
