# Chuẩn bị phản biện — Nguyễn Đức Hoàng (phụ trách tài liệu), LumiGap

Ngày soạn: 02/12/2026. Code đối chiếu: main `471cffb1`. Mọi con số dưới đây lấy từ git và từ các report đã build ngày 02/12/2026. Chỗ nào còn TBD được ghi rõ là TBD.

---

## 1. Câu trả lời 30 giây: "Em làm gì trong dự án?"

> Em phụ trách tài liệu và yêu cầu của dự án. Em viết và duy trì bộ 7 report SEP490 cùng Research Component. Em vẽ toàn bộ sơ đồ: use case, activity, state, screen flow, ERD, component, deployment. Em xây bộ test case Report 5 và tự viết, tự chạy 30 test tích hợp. Với mỗi lần code trên main thay đổi, em đối chiếu tài liệu với code thực tế, sửa những chỗ lệch và ghi lại trong Record of Changes. Bằng chứng nằm ở 34 commit của em trên main, các file trong `docs/` và kết quả chạy test.

Vai trò này khớp với bảng đóng góp ở R7 VIII.4: "Requirements, documentation (Reports 1-7, Research Component), diagrams, acceptance evidence".

---

## 2. Những gì đã làm, kèm bằng chứng

### 2.1 Số liệu tổng

| Hạng mục | Số liệu | Bằng chứng |
|---|---|---|
| Commit trên main | 34 commit không phải merge (14/10 – 02/12/2026), khoảng +38.000 / −32.100 dòng | `git log origin/main --author=Hoang` |
| Merge vào main | 17 lần merge từ các nhánh `docs/review2-cleanup` và `test/report5-*` (PR #150, #153, #154, …) | GitHub PR |
| Report | R1 14 trang, R2 17, R3 82, R4 31, R5 31, R6 18, RC 7, R7 (bản gộp) 176 | `D:\K9\Reports_Output\*.pdf` |
| Yêu cầu (R3) | 77 FR, 68 UC, 46 BR (mỗi BR một quy tắc), 67 màn hình UI, 21 chức năng không màn hình (NS), 45 thông báo (MSG), 8 NFR, 6 yêu cầu AI | R3 mục 3–7 |
| Sơ đồ | 183 file `.drawio`, 174 `.puml`, 167 `.svg` trong `docs/diagrams` | repo, nhánh `docs/review2-cleanup` |
| Dữ liệu | ERD logic ký pháp Chen v1.2, Entity Dictionary 1.4 (849 lần kiểm tra khớp schema) | `docs/diagrams/OVERALL_LOGICAL_ERD.drawio`, `ENTITY_DICTIONARY.md` |
| Test | Workbook Test Cases v2.3 có 139 case, đạt 127/139 (91%); workbook Unit Test | `docs/testing/` |
| Test tự viết | 4 file test tích hợp với 30 case cùng helper `Report5Harness`, chạy RUN-05, RUN-06, RUN-07 (28/30 đạt) | `apps/backend/src/modules/*/__tests__/report5-v2-*.ts`, commit `f63b015e`, `d36d1377` |
| Lỗi tìm ra | DFID-01 (Critical, đã có bản sửa), DFID-02 (Major), DFID-03 (Minor) | R5 mục 4 |
| Đối chiếu tài liệu với code | Báo cáo lệch giữa docs và code ngày 02/12; đổi baseline 8 lần (019749f → … → 7e66d811 → 471cffb1) | `LumiGap_Docs_vs_Code_2026-12-02.md`, Record of Changes |

### 2.2 Theo từng report

- **R1 Giới thiệu:**
  - Vấn đề PB-01..PB-03 kèm context diagram.
  - 8 nhóm tính năng, phạm vi web và mobile, mục tiêu OBJ-01..OBJ-04.
  - Giới hạn LI-01..LI-10.
- **R2 Kế hoạch:**
  - WBS theo WP1..WP6, 6 iteration có mục tiêu demo, Gantt.
  - 8 rủi ro, ma trận trách nhiệm.
  - Chính sách dùng AI, chiến lược quản lý phiên bản.
- **R3 SRS:**
  - Bảng actor, business rule có loại, nguồn và cách áp dụng.
  - Đặc tả use case cho các luồng chính WF-01..WF-04.
  - FR có ưu tiên MoSCoW và tiêu chí Given/When/Then.
  - Vòng đời entity, screen flow có mã UI, ma trận truy vết BR → UC → FR → UI.
- **R4 Thiết kế:**
  - Component diagram, deployment diagram (Azure VM).
  - ADR, ERD khái niệm và ERD logic, class diagram, sequence diagram.
  - Hợp đồng API, thiết kế thành phần AI.
- **R5 Test:**
  - Test case có cấp độ và kỹ thuật thiết kế.
  - Các lần chạy, tóm tắt lỗi, ma trận phủ FR/BR.
- **R6 Hướng dẫn:**
  - Cài đặt bằng Docker Compose, chạy native và mobile, cấu hình.
  - Hướng dẫn sử dụng theo từng workflow, vận hành và bảo trì.
- **RC:** câu hỏi nghiên cứu RQ-1, thiết kế thí nghiệm A/B/C, sơ đồ quy trình đánh giá.
- **R7:** bản gộp R1–R6 và RC theo template Final Report.

### 2.3 Cách đảm bảo tài liệu đúng với code

1. **Lấy code trên main làm chuẩn**, không dựa vào các file `docs/*.md` cũ. Mỗi FR đều ghi nguồn là file trong code.
2. **Mỗi khi main có merge lớn, đổi baseline** và kiểm lại số migration, số model, route và màn hình. Mọi thay đổi ghi vào Record of Changes.
3. **Test case lấy từ AC trong R3.** Lỗi tìm thấy khi chạy test được ghi thành DFID, kèm bước tái hiện và đề xuất sửa.
4. **Rà sơ đồ theo checklist ký pháp** (prompt 13 loại). Sơ đồ nào chưa đạt thì sửa, ví dụ:
   - screen flow có điểm vào và guard vai trò;
   - state machine có choice pseudostate;
   - component diagram có interface lollipop.

---

## 3. Câu hỏi hội đồng có thể hỏi và gợi ý trả lời

### A. Tài liệu và tính đúng đắn

**A1. "Tài liệu có khớp với code đang chạy không?"**
> Report được đối chiếu với main 471cffb1 (ngày 02/12). Em có làm báo cáo lệch giữa docs và code: chức năng đã bị xoá (ORCID recovery) đã được sửa lại trong report và sơ đồ. Những chỗ lệch còn lại em liệt kê công khai kèm mức độ, ví dụ giới hạn PDF 10 MB và 50 MiB, mobile đã nạp credit được, module báo cáo hồ sơ mới.

Mở file `LumiGap_Docs_vs_Code_2026-12-02.md` cho hội đồng xem.

**A2. "Vì sao R3 có 77 FR mà chỉ đặc tả đầy đủ 4 luồng?"**
> Template v2 yêu cầu đặc tả use case đầy đủ cho các luồng chính (WF-01..WF-04). Các FR còn lại có bảng FR với tiêu chí chấp nhận và ma trận truy vết. Nạp credit (trước đây là WF-05) được xếp thành luồng hỗ trợ từ ngày 16/11.

**A3. "Business rule lấy từ đâu?"**
> Mỗi BR ghi rõ nguồn (chính sách nhóm, hợp đồng PayOS, …) và file code áp dụng nó. Mỗi BR chỉ chứa một quy tắc (BR-34..BR-46 được tách ra ngày 01/12). Những luật đã bị bỏ trong code được đánh dấu Withdrawn chứ không xoá số, ví dụ BR-42, để giữ truy vết.

**A4. "Vì sao ERD dùng ký pháp Chen?"**
> Chen thể hiện rõ quan hệ, mức tham gia và entity yếu cho mô hình khái niệm và logic. Mô hình vật lý nằm ở Prisma schema và Entity Dictionary. Em kiểm 849 điểm khớp giữa ERD và schema.

**A5. "Có dùng AI để viết tài liệu không?"**
> Có, và đã khai báo trong R2 mục 8. AI hỗ trợ soạn và rà soát. Mọi số liệu em đều kiểm lại với code và git, và test do em tự chạy, có log. Phần khai báo AI của từng thành viên vẫn còn TBD, chờ các bạn điền.

### B. Test và chất lượng

**B1. "Pass rate bao nhiêu? Có đạt không?"**
> 127/139 case đạt (91%). Hai case lỗi là do lỗi thật trong code (DFID-02, DFID-03). 10 case chưa chạy được vì cần staging, worker, LLM cache, e-mail mời hoặc trang PayOS. Mục tiêu 15/15 tính năng bắt buộc có luồng chính đạt là đã đạt.

**B2. "Phần chưa đạt là gì?"** Nên tự nói trước:
- Mới có 10 case ở cấp system, so với yêu cầu tối thiểu 40.
- 10 kịch bản demo chưa chạy vì chưa có staging.
- Case Report 5 đã merge vào main nhưng CI bỏ qua chúng (chỉ chạy khi đặt `REPORT5_INTEGRATION=1`).
- DFID-01 có bản sửa nhưng chưa vào main.

**B3. "Lỗi em tìm được?"**
- **DFID-01 (Critical):** hoàn credit bị mất khi chạy đồng thời. Bản sửa là thử lại tối đa 10 lần.
- **DFID-02 (Major):** PDF lớn hơn 10 MiB trả lỗi 500, vì code cho upload 50 MiB nhưng DB chỉ nhận 10 MiB.
- **DFID-03 (Minor):** đổi e-mail cơ quan không làm minh chứng mất hiệu lực, trái với FR-44.

**B4. "Khi code thay đổi, test có bị vỡ không?"**
> Có. Main 471cffb1 thêm luật bắt buộc chứng minh hộp thư cơ quan và bắt admin gửi assessment khi duyệt, nên 6 case bị vỡ. Em cập nhật dữ liệu test cho đúng luật mới, RUN-07 lại đạt 28/30 (commit `d36d1377`).

### C. Research Component

**C1. "RQ-1 là gì, đã có kết quả chưa?"**
> RQ-1 hỏi: kiểm tra bằng chứng cục bộ (B) và veto toàn cục (C) có làm tăng độ chính xác (precision) của khoảng trống nghiên cứu so với chỉ dùng LLM (A) không. Thí nghiệm **chưa chạy**. Thiết kế, metric, tiêu chí quyết định và nhánh "không đạt" đã có trong RC và sơ đồ quy trình đánh giá. RC-5 và RC-6 chờ kết quả, và GVHD chưa xác nhận RC-1..RC-4 (TBD).

Đừng nói là đã có kết quả.

### D. Phạm vi và quyết định

**D1. "Vì sao bỏ ORCID recovery?"**
> Đây là quyết định của nhóm phát triển, thể hiện trong commit `7b0309b3` trên main. Giờ hệ thống từ chối ORCID iD đã gắn với tài khoản khác (HTTP 409). Tài liệu đã cập nhật theo: FR-75 chỉ còn phần import, BR-42 và UI-62 đánh dấu Withdrawn.

**D2. "Mobile làm được những gì?"**
> Mobile có Google sign-in, onboarding, khám phá, trends, report, gap, conferences, project và chat, community, review, thông báo push, credits.
>
> Những phần chỉ có trên web: trình soạn manuscript, tạo submission, viết review, nộp minh chứng giảng viên, AI connection, Gap Closure, literature matrix, mentor workspace.

Lưu ý: report còn ghi mobile "nạp credit thì mở web", trong khi code mới đã nạp được ngay trên app (mục A2 của báo cáo lệch).

**D3. "Kế hoạch ghi Jenkins nhưng triển khai thật dùng gì?"**
> Baseline R2 đã duyệt ghi Jenkins. Triển khai thật dùng GitHub Actions deploy lên Azure VM. R2 có ghi chú việc này ở task P04.

### E. Mục tiêu và bằng chứng còn thiếu (hội đồng hay hỏi, nên chuẩn bị)

| Mục | Trạng thái | Cần ai |
|---|---|---|
| Ngưỡng OBJ-01, NFR-08, AI-01..AI-06 | TBD | Nhóm + GVHD |
| Bằng chứng phỏng vấn, khảo sát cho PB-01..PB-03 | TBD | Nhóm |
| Ngày thật của iteration, tuần GVHD xác nhận RC | TBD | Trưởng nhóm |
| Khai báo AI của từng người (R2 mục 8, R7 VIII.3) | TBD | Từng thành viên |
| Link Jira, biên bản họp, số PR đã review | TBD | Trưởng nhóm |
| Staging, 10 kịch bản demo, NFR-03/06/08, buổi validation | Chưa làm | Nhóm |
| Lớp; R1 mục 10 (thay đổi so với phiếu) | TBD | Bạn + GVHD |

---

## 4. Những điểm yếu nên tự nhận trước khi bị hỏi

1. Số commit ở R7 VIII.4 (25/15) lấy theo main 7e66d811. Hiện bạn có 34 commit trên main. Cập nhật lại trước khi nộp.
2. Baseline trong report vẫn ghi 7e66d811 ở nhiều chỗ, trong khi code đã là 471cffb1.
3. Có module mới (báo cáo hồ sơ học thuật, `/profile-reports`) mà report chưa đặc tả.
4. Câu "ORCID recovery chưa có trên production" từng có trong R4/R6 ngày 02/12 là sai và **đã được sửa** cùng ngày.

Chi tiết 4 điểm trên nằm trong `LumiGap_Docs_vs_Code_2026-12-02.md`.

---

## 5. Mang vào buổi bảo vệ

- [ ] PDF R1–R7 và RC (`D:\K9\Reports_Output`), cùng bản tiếng Việt (`D:\K9\Reports_Output\vi`, đang dịch).
- [ ] Workbook Test Cases v2.3 và log RUN-07 (`D:\K9\Reports_Output\test_runs\report5_v2_run07.log`).
- [ ] Báo cáo lệch giữa docs và code (`LumiGap_Docs_vs_Code_2026-12-02.md`).
- [ ] File trạng thái các việc còn lại (`LumiGap_Review_Status_2026-12-01.md`).
- [ ] Mở sẵn repo trên GitHub: `docs/diagrams`, `docs/testing`, danh sách commit của bạn, PR #150, #153, #154.
- [ ] Trang https://lumigap.io.vn và tài khoản demo, để chỉ trực tiếp các màn hình có trong sơ đồ.
