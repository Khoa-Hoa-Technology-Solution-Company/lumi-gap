# Review theo checklist SEP490 (template mới) — LumiGap, 30/11/2026

Phạm vi: bản build ngày 30/11/2026 trong `D:\K9\Reports_Output` (template `new template report`, code main 15d04066). Kết quả: Đạt / Cần sửa / Không đạt / Không đủ thông tin / Không áp dụng. Bằng chứng trích nguyên văn từ report.

## Report 1 – Project Introduction

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Tên đề tài đúng phiếu; link mở được | Cần sửa | Mục 1: "Project name (Vietnamese) \| TBD (copy exactly from the approved Capstone Project Register)"; "class TBD" | Chép tên tiếng Việt và lớp đúng phiếu đã duyệt. |
| 2 | Mỗi thành viên một mảng chính | Đạt | Mục 2, Table 2: mỗi người một dòng "Main area" lấy từ commit trên main 15d04066 | |
| 3 | 2–4 PB-xx có nguyên nhân, hậu quả, minh chứng | Cần sửa | Table 3: PB-02 "Evidence: TBD (team to attach intervi…" | Gắn minh chứng thật (phỏng vấn, khảo sát) cho PB-01..PB-03. |
| 4 | Context diagram hộp đen, mũi tên ghi dữ liệu | Đạt | Figure 1: "data flows only; LumiGap is one black box", 10 hệ thống ngoài | |
| 5 | Mỗi PB có giải pháp và giá trị | Đạt | Table 4: PB-01..PB-03 đều có "Solution" và "Expected value" | |
| 6 | MVP, 2–4 WF lõi, phần không làm có lý do | Đạt | Mục 5.1: "core workflows WF-01..WF-04"; Table 8 LI-01..LI-10 có "Reason" | |
| 7 | 3–5 OBJ gắn PB, có chỉ số, mục tiêu, cách đo | Cần sửa | Table 9: OBJ-01 "Target \| TBD" | Chốt giá trị mục tiêu của OBJ-01 với GVHD. |
| 8 | Bảng Deliverable · Format · Location · Due | Đạt | Mục 7, Table 10 đủ 4 cột | |
| 9 | 4–6 gói theo sản phẩm, mỗi gói có lead | Cần sửa | Table 11: "WP5 … \| TBD (team to confirm)" | Ghi người phụ trách WP5. |
| 10 | Khác biệt với phiếu có lý do và ngày GVHD | Không đạt | Table 12: "TBD \| TBD \| TBD \| TBD \| TBD" | Điền thay đổi so với phiếu hoặc ghi "No changes from the approved register". |
| C1 | Đã xóa hướng dẫn xanh, <<Sample>> | Đạt | Không còn chữ màu 0000FF và "<<" trong file | |
| C2 | Record of Changes ghi lần nộp này | Đạt | "30 Nov 2026 … Code re-checked on main 15d04066" | |
| C3 | Mã nhất quán trong report | Đạt | PB-01..03, OBJ-01..04, WF-01..04, WP1..6 dùng thống nhất | |
| C4 | Hình, bảng có số, chú thích; nguồn trong repo | Đạt | Figure 1–4, Table 1–12 liên tục; "docs/diagrams/report1/R1_Context_Diagram.drawio" | |
| C5 | Dùng AI khai báo theo R2 mục 8 | Cần sửa | R2 Table 8: "AI tool \| TBD" | Từng thành viên khai báo công cụ AI. |

**Sửa trước:** (1) mục 10 thay đổi so với phiếu; (2) tên tiếng Việt, lớp; (3) mục tiêu OBJ-01; (4) minh chứng PB; (5) lead WP5.

## Report 2 – Project Management Plan

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Dẫn OBJ của R1; QO có ngưỡng và nguồn | Đạt | "OBJ-01..OBJ-04 are defined in Report 1, section 6"; Table 1 QO-01..05 có "Data source" | |
| 2 | Task từ WP, có phương pháp, so năng lực | Cần sửa | Table 3: nhiều dòng "Owner \| TBD"; P04 còn ghi "Jenkins deployment pipeline" | Gán owner cho từng task; sửa P04 thành deploy workflow Azure. |
| 3 | Iteration có ngày bắt đầu/kết thúc; Gantt có mốc nộp | Cần sửa | Table 4: "Weeks 1-2"; "calendar dates are TBD" | Ghi ngày thật theo lịch kỳ. |
| 4 | Mỗi dòng một D; R khác D | Đạt | Table 5: mỗi dòng đúng một "D", "R" là người khác | |
| 5 | Chỉ công cụ dùng thật; AI có tên, mục đích | Cần sửa | Table 6: "AI assistant (team) \| TBD" | Ghi tên công cụ AI đã dùng. |
| 6 | ≤8 rủi ro, đủ cột, có rủi ro AI | Đạt | "The eight risks…; R-02 and R-03 come from AI use" | |
| 7 | DoD, review, cổng CI đúng thực tế | Đạt | Mục 7 mô tả ci.yml và deploy-azure.yml (có thật trong repo) | |
| 8 | Bảng AI có người và cách kiểm chứng; danh sách không dùng AI | Cần sửa | Table 8 cột "AI tool" TBD; "Not used (to confirm)" | Chốt công cụ và danh sách không dùng AI. |
| 9 | Nhánh, bảo vệ main, tag là tên thật | Cần sửa | "Whether main is protected by branch rules: TBD"; tag thật chỉ có review-2 | Kiểm tra branch protection trên GitHub; tạo tag cho lần nộp. |
| 10 | Mục 10 khớp R1 mục 7; mục 11 là link do công cụ sinh | Cần sửa | Table 10: "Progress status … TBD (Jira board URL)" | Dán link Jira và thư mục biên bản họp. |
| C1–C4 | | Đạt | Không còn hướng dẫn; RoC "30 Nov 2026"; mã khớp R1; Figure 1–3, Table 1–10 | |
| C5 | Khai báo AI | Cần sửa | Như mục 8 | |

**Sửa trước:** (1) link bản ghi mục 11; (2) owner task và dòng Jenkins; (3) ngày iteration; (4) công cụ AI; (5) branch protection, tag.

## Report 3 – SRS

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Phạm vi dẫn R1 mục 5; thuật ngữ nghiệp vụ; dẫn Context diagram | Đạt | Mục 1: "defined in Report 1, section 5"; "The context diagram in Report 1, Figure 1" | |
| 2 | Actor là vai trò, có hệ thống ngoài và tác nhân thời gian | Đạt | Table 2: "Scheduler \| Time actor"; hệ thống ngoài gồm cả ccf-deadlines; "Stakeholders who are not actors: the supervisor…" | |
| 3 | Mỗi BR một câu, có số, nguồn, loại | Cần sửa | BR-34: "…CLOSED after its paper deadline and CLOSING_SOON…; conference advice covers at most 5…" (nhiều quy tắc trong một BR, BR-35/37/38 tương tự) | Tách BR gộp nhiều quy tắc thành các BR riêng. |
| 4 | Activity diagram có swimlane, BR ở điểm rẽ, nhánh ngoại lệ | Đạt | Mục 4.1, Overall business flow: 5 swimlane, "Enough credits? (BR-03, BR-04)", nhánh [no]/[refine / rejected] | |
| 5 | Tên UC động-tân; đặc tả UC lõi; không tách CRUD | Đạt | "Use case specifications (core workflows)" UC-12, UC-13, UC-14, UC-40..42, UC-37/33, UC-26 | |
| 6 | FR một ý, có UC, BR; Must có GWT; có ma trận phân quyền | Cần sửa | FR-73 "BR \| –"; 24 FR không có BR (được giải thích ở mục 9); ma trận phân quyền đã sửa đủ 5 cột | Xem lại FR gộp nhiều ý (FR-74, FR-75) nếu hội đồng yêu cầu. |
| 7 | Trạng thái nghiệp vụ, guard là BR, danh sách cấm | Đạt | Mục 4.4: "Guard (BR)"; "Forbidden: EXPIRED -> ACCEPTED…" | |
| 8 | NS có trigger; AI có ngưỡng và xử lý lỗi (khi có) | Cần sửa | NS-01..21 có Trigger; AI-01..06 có ngưỡng "TBD" | Đặt ngưỡng AI sau khi chạy thí nghiệm RQ-1. |
| 9 | Mỗi UI gắn ≥1 FR; screen flow khớp phân quyền | Đạt | UI-59..62 có FR-72..75; ma trận phân quyền đã sửa | |
| 10 | External Interfaces khớp Context diagram | Đạt | Mục 6 có ccf-deadlines, ORCID, OpenAlex… khớp Figure 1 R1 | |
| 11 | 4–8 NFR có chỉ số, ngưỡng, điều kiện, cách đo | Cần sửa | NFR-08 "PROPOSED p95 <= 3 s" | Chốt ngưỡng NFR-08 với GVHD. |
| 12 | Ràng buộc có nguồn; không ghi lựa chọn công nghệ | Đạt | Table 29 C-01..C-07 có "Source"; "Technology choices… are not constraints" | |
| 13 | Mỗi BR ≥1 lần; Must có UC; ô trống giải thích | Đạt | "Empty UI cells: BR-16 is enforced by a non-screen function…"; "Every Must requirement has a use case" | |
| C1–C5 | | Đạt (C5 Cần sửa) | Không còn hướng dẫn; RoC 30/11; Figure 1–31, Table 1–30 liên tục; mã khớp R1 | Khai báo AI như R2. |

**Sửa trước:** (1) tách BR gộp; (2) ngưỡng AI và NFR-08; (3) FR-73 thiếu BR (có thể gắn BR-34 hoặc thêm BR riêng cho discovery).

## Report 4 – SDD

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Component diagram: khối chạy riêng, giao thức, sync/async; khớp Context | Đạt | Figure 1: "sync = request/response; async = queued job"; External services có ccf-deadlines | |
| 2 | Deployment khớp triển khai thật và R6 mục 2 | Đạt | "production on one Azure VM", deploy/vps khớp R6 mục 2.2 D | |
| 3 | 2–5 ADR đủ bối cảnh, quyết định, phương án loại, hệ quả; kết luận nghiên cứu vào ADR | Cần sửa | "ADR-01..ADR-03 were reconstructed from the code and must be confirmed by the team"; chưa có ADR ghi kết luận RQ-1 | Nhóm xác nhận ADR-01..03; thêm ADR khi có kết quả RQ-1. |
| 4 | Công nghệ khớp code; package sinh từ code có công cụ, ngày | Đạt | "read from the repository with a Python script (os.listdir) on main 15d04066, 30/11/2026" | |
| 5 | ERD khái niệm không kiểu dữ liệu, khóa | Đạt | "without data types, keys or join tables… Cardinalities read as business sentences" | |
| 6 | Bảng cho thực thể; PK, FK, UNIQUE; giải thích khác biệt | Đạt | "849 checks… 56 of the 125 foreign keys… not drawn… ENTITY_DICTIONARY.md" | |
| 7 | Class diagram lõi, tên khớp code, BR ở class | Đạt | Table 12 cột "BR implemented" (reportService BR-03, BR-06) | |
| 8 | 3–5 sequence, message là API thật, có alt | Đạt | Mục 3.2 có 5 sequence diagram | |
| 9 | Thuật toán: pseudocode đánh số, độ phức tạp (khi có) | Đạt | A1 "1  load report r…", A2 "1  input: corpus size N…" | |
| 10 | Endpoint có FR, quyền, link đặc tả sinh tự động; UI có empty/loading/error; AI guardrail | Cần sửa | "It is hand-maintained, not generated from the code" | Sinh OpenAPI từ Zod schema hoặc ghi rõ là ngoại lệ được GVHD chấp nhận. |
| 11 | Ma trận mở rộng R3 mục 9 với Class/Service, Entity | Đạt | "extends Report 3, section 9, with the class or service and the entity for every Must requirement" | |
| C1–C4 | | Đạt | Figure 1–15, Table 1–15; nguồn trong docs/diagrams (mọi SVG đã có .drawio) | |
| C5 | | Cần sửa | Như R2 | |

**Sửa trước:** (1) OpenAPI sinh tự động; (2) xác nhận ADR-01..03.

## Report 5 – Test Documentation (và workbook Test Cases v2)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Môi trường, công cụ, lệnh chạy, reset, không dữ liệu thật, phạm vi không test | Cần sửa | Mục 1 đủ các ý; "k6 (version TBD)"; "Staging: not provisioned" | Ghi phiên bản k6. |
| 2 | Mỗi TC có ID, Covers, loại, level, kỹ thuật, owner; khớp workbook | Đạt | Workbook `LumiGap_Report5_Test_Cases.xlsx` sheet Test Cases có đủ các cột; 79 TC cùng ID với report | |
| 3 | TC cho workflow lõi, mọi BR, mọi chuyển trạng thái kể cả bị cấm | Không đạt | Mục 7: "business rules 10 of 38 (26%)"; "forbidden transitions… must be given explicit cases" | Viết case cho BR còn thiếu và chuyển bị cấm. |
| 4 | Kỹ thuật đúng loại điều kiện; test AI đã rà soát | Đạt | Technique: Use case testing, Boundary value, Equivalence partitioning, State transition | |
| 5 | Commitment: mỗi tính năng đủ 7 test… | Không đạt | Mục 3: "Committed items covered 34 of 49 (69%)… course minimum is 139 test cases, while the Review 2 Commitment has 79" | Bổ sung alternative flow và 2 rule case cho 15 tính năng (≈60 case). |
| 6 | Workbook Unit Test mỗi hàm một sheet, đủ normal/boundary/abnormal | Đạt | `LumiGap_Report5_Unit_Test.xls`: Guideline, Cover, Functions, Statistics, UT01..UT22 | |
| 7 | Hai workbook nộp kèm và lưu trong repo; Cover ghi phiên bản, ngày | Cần sửa | Cover v2: "Software version … branch test/report5-committed-cases"; repo docs chưa có file .xlsx/.xls | Commit hai workbook vào repo (ví dụ docs/testing/). |
| 8 | Ngưỡng từ Test Statistics, nêu lần chạy có ngày, version, link CI | Cần sửa | "runs RUN-01..RUN-04… no CI link because the test branch is not merged" | Merge nhánh test và chạy lại trên CI để có link. |
| 9 | Số TC ≥ cam kết; ≥75% đạt; ≥75% main path đạt; ≥50% Auto; UC hoàn thành | Cần sửa | "79 against 79 committed (met); 73 of 79 (92%)… 15 of 15… use cases completed… (TBD)" | Điền số UC hoàn thành. |
| 10 | Định nghĩa severity theo v2; ≤1 Critical, ≤3 Major mở | Cần sửa | "Critical = data or money wrong, security bypass or system down" (khác định nghĩa v2: show-stopper); 1 Critical mở (DFID-01) | Dùng định nghĩa severity của v2; merge fix DFID-01. |
| 11 | Mọi NFR có kết quả; điều kiện khớp R3 | Không đạt | "NFR-03 … Not tested", "NFR-06 … Not tested", NFR-08 "Not tested on the required condition" | Chạy NFR-03, NFR-06 và NFR-08 trên staging. |
| 12 | Demo chính/ngoại lệ trên staging; validation với người dùng | Không đạt | Mục 6: "No validation session with real users has been held yet"; Demo Scenarios 0/10 | Dựng staging, chạy DS-01a..DS-05b và buổi validation. |
| 13 | Ma trận có TC và kết quả, khớp Commitment; ô trống giải thích | Đạt | Mục 7: cột "Test cases", "Result"; "Empty cells are gaps to close…" | |
| C1–C4 | | Đạt | RoC 30/11/2026; Table 1–7 | |
| C5 | | Cần sửa | Như R2 | |

**Sửa trước:** (1) merge fix DFID-01 và chạy lại trên CI; (2) staging, demo, NFR-03/06/08; (3) thêm case để đủ tối thiểu v2; (4) case cho BR và chuyển bị cấm; (5) đưa workbook vào repo.

## Report 6 – User Guides

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Artefact có tag; tag trùng bản bảo vệ | Cần sửa | "The release tag is not created yet… every artefact refers to main 15d04066" | Tạo tag release-1.0 cho bản bảo vệ. |
| 2 | Yêu cầu hệ thống, bước đánh số, lệnh chạy được | Đạt | Mục 2.2 A–D: các bước đánh số, lệnh dạng text | |
| 3 | Biến môi trường có giải thích, không bí mật; tài khoản demo; reset | Đạt | Table 3 "values are never written"; Table 4 demo accounts; "pnpm docker:reset" | |
| 4 | Kiểm tra cài đặt; thử trên máy sạch có ngày | Cần sửa | "A test on a clean machine has not been recorded yet; the date of that test is TBD" | Cài trên máy sạch và ghi ngày. |
| 5 | Khớp deployment diagram R4 | Đạt | Mục 2.2 D deploy/vps khớp R4 Figure 2 | |
| 6 | Mỗi WF lõi một mục đủ ý | Đạt | 3.1–3.4 WF-01..04 + 3.5 credit; mỗi mục có "Common errors" | |
| 7 | Ngôn ngữ người dùng; ảnh dữ liệu demo | Đạt | Figure 1–10 từ dữ liệu demo | |
| 8 | Vận hành: giám sát, sao lưu, khôi phục (khi có) | Cần sửa | Table 11: backup-db.sh; "a restore has not been rehearsed" (R2) | Diễn tập khôi phục và ghi kết quả. |
| 9 | Lỗi thật đã gặp (khi có) | Đạt | Table 12: lỗi port 5432, image cũ thiếu migration, Dart < 3.12 | |
| C1–C4 | | Đạt | RoC 30/11/2026; Figure 1–10, Table 1–12 | |
| C5 | | Cần sửa | Như R2 | |

## Report 7 – Final Report và Software Product

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Abstract đủ 4 ý, có số, không trích dẫn | Đạt | "77 functional requirements… 127 of 127 unit cases and 73 of 73 integration cases… experiment has not been run yet" | |
| 2 | Thứ tự chương I–VII | Đạt | I, II, III, IV Research Component, V, VI, VII, VIII | |
| 3 | Cập nhật theo sản phẩm cuối | Đạt | Baseline 15d04066 ở mọi chương | |
| 4 | Bỏ RoC từng report; đánh số xuyên suốt | Đạt | Không còn "Record of Changes"; Figure 1–64, Table 1–97 liên tục | |
| 5 | Chương IV phần 6 trả lời câu hỏi phần 1 | Không đủ thông tin | "its design is complete and the experiment has not been run yet" | Chạy thí nghiệm RQ-1 rồi viết phần 6. |
| 6 | VIII.1 mỗi OBJ có kết quả, đánh giá, minh chứng | Cần sửa | Table 94: OBJ-01 "Not met (not measured)", evidence là số chương thay vì link | Thêm link minh chứng (log, CI, workbook). |
| 7 | VIII.2 2–3 giới hạn nối kết quả, có bước tiếp | Đạt | Table 95: DFID-01, staging, thí nghiệm RQ-1 | |
| 8 | VIII.3 khai báo AI theo phần việc, người kiểm chứng | Cần sửa | Table 96: "Requirements, tests and other work \| TBD" | Các thành viên khai báo. |
| 9 | VIII.4 bảng đóng góp từ repo và issue tracker, có công cụ, ngày | Cần sửa | "Generated with git on 30/11/2026…"; "PRs reviewed… Issues closed… TBD" | Lấy số PR review và issue từ GitHub/Jira. |
| 10 | References chỉ tài liệu đã trích, một kiểu | Cần sửa | [7]–[11] không được trích trong thân bài; "in chapter IV the sources keep their own numbering [1]-[6]" | Đánh số lại trích dẫn chương IV theo danh sách chung. |
| 11 | Tag trùng bản bảo vệ; bản chạy dùng dữ liệu demo | Cần sửa | Chưa có tag release-1.0 | Tạo tag trước bảo vệ. |
| 12 | Mã định danh thống nhất | Đạt | FR-72..77, UC-63..68, BR-34..38 giống nhau giữa chương III, VI | |
| 13 | Thuật ngữ hợp nhất khớp III.1 | Đạt | Glossary chương III dùng chung | |
| 14 | Phạm vi, WF lõi khớp UC/FR, hướng dẫn, demo | Đạt | WF-01..04 ở chương I, III, VII, DS-01a..05b | |
| 15 | Deliverables I.7 = II.10 = VII.1 | Đạt | Repo, running system, reports, release package có ở cả ba | |
| 16 | OBJ ở I có trong VIII.1; khớp VI và Abstract | Đạt | OBJ-01..04 ở cả I, VI mục 6, VIII.1 | |
| 17 | NFR ở III khớp kết quả VI | Đạt | NFR-01..08 cùng ngưỡng ở III mục 7 và VI mục 5 | |
| 18 | External Interfaces = Context = component | Đạt | ccf-deadlines có ở cả ba sau cập nhật | |
| 19 | State machine khớp ERD, class, test chuyển trạng thái | Đạt | ReviewRequest/Submission/VerificationEvidence ↔ TC-ST01..24 | |
| 20 | Screen flow, UI-xx khớp UI Design, ảnh màn hình | Cần sửa | UI-59..UI-62 mới chưa có trong screen flow web của chương III và chưa có ảnh ở chương VII | Vẽ thêm vào screen flow admin và chụp màn hình. |
| 21 | Mỗi nhánh alt sequence có TC | Không đủ thông tin | Lần review này chưa đối chiếu từng nhánh alt của 5 sequence diagram với TC | Lập bảng alt → TC trong chương VI. |
| 22 | Deployment = cài đặt; stack = công cụ II = code | Đạt | Azure VM, Caddy, Compose khớp ở II, V, VII | |
| 23 | Kết luận IV khớp ADR và TC | Không đủ thông tin | Thí nghiệm chưa chạy | |
| 24 | Khai báo AI khớp chính sách II.8 và rủi ro AI | Cần sửa | II.8 và VIII.3 đều còn TBD | Điền đồng bộ. |
| 25 | Ma trận đi đủ BR → … → TC | Cần sửa | BR-34..38 chưa có TC; Class/Service chỉ cho FR Must | Bổ sung TC và Class/Service cho FR mới nếu đưa vào cam kết. |

**Sửa trước (toàn bộ hồ sơ):**
1. Merge fix DFID-01, chạy lại test trên CI, tạo tag release-1.0.
2. Dựng staging: chạy 5 test E2E, 10 kịch bản demo, NFR-03/06/08 và buổi validation.
3. Điền các TBD cần nhóm và GVHD: mục 10 R1, công cụ AI (R2 mục 8, R7 VIII.3), link Jira, ngày iteration, owner task.
4. Thêm test để đạt mức tối thiểu của workbook v2 (7 test mỗi tính năng bắt buộc, case cho BR và chuyển bị cấm).
5. Thống nhất trích dẫn chương IV với References; chạy thí nghiệm RQ-1.
