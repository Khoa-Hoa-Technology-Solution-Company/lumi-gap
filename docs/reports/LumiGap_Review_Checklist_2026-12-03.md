# Review Report 1–7 theo checklist SEP490 · SET490 — LumiGap, 03/12/2026

**Cập nhật 03/12/2026: đã sửa các mục không cần nhóm.**

| Report | Đã sửa |
|---|---|
| R1 | Điền lớp FA26SE004_GFA61; OBJ-04 dùng thang Critical / Major; LI-10 bỏ "credit top-up" |
| R3 | Tách BR-11, BR-12, BR-14 thành BR-47..BR-57; thêm FR-78, UC-69, UI-68, BR-58, BR-59 cho báo cáo hồ sơ học thuật; FR-43, FR-45, BR-13 theo luật xác minh của 471cffb1; UI-66 nạp credit qua PayOS |
| R4 | Baseline main 471cffb1, số liệu đếm tại đúng commit đó (193 migration, 254 model, 48 module); mục 3.3 có độ phức tạp và xử lý lỗi |
| R5 | Ghi RUN-07 (workbook 2.4); câu về CI; ma trận truy vết đủ chuỗi cho 22 FR Must; bảng nhánh alt → test case |
| R6 | Baseline 471cffb1, 193 migration |
| R7 | Abstract lấy số từ chương VI; OBJ-04 thang Major; VIII.4 tính lại tại 471cffb1 |

Các mục cần nhóm (cuối file) vẫn giữ nguyên.

**Phạm vi.** Bảy report trong `D:\K9\Reports_Output`, bản build ngày 03/12/2026, đối chiếu chéo giữa các report với nhau.

**Cách trích dẫn.** "R3:523" là dòng 523 trong `D:\K9\Reports_Output\text\R3.txt`. Đây là bản text của file docx; mỗi đoạn văn hoặc mỗi hàng bảng là một dòng.

**Quy tắc.**
- Chỉ dựa vào nội dung các report.
- Những mục cần tài liệu ngoài report (phiếu đăng ký đã duyệt, GitHub, Jira, Student Guide) ghi "Không đủ thông tin".

---

## Report 1 – Project Introduction

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Mục 1: tên đúng phiếu; link mở được | Cần sửa | Mục 1: "class TBD"; tên tiếng Việt đã điền; có link repo, bản chạy và thư mục tài liệu | Điền lớp; đối chiếu tên với phiếu đã duyệt (cần phiếu); thử mở link bằng tài khoản GVHD |
| 2 | Mục 2: mỗi thành viên một mảng chính | Đạt | Bảng 2: mỗi người một "Main area" | |
| 3 | Mục 3: 2–4 PB, có nguyên nhân, hậu quả, minh chứng; chưa nêu giải pháp | Cần sửa | PB-01..PB-03 có Cause và Impact; PB-02 ghi "TBD (team to attach intervie…"; PB-01 ghi "survey evidence: TBD" | Đính kèm minh chứng phỏng vấn hoặc khảo sát cho PB-01..PB-03 |
| 4 | Context diagram: một hộp đen, mũi tên ghi dữ liệu | Đạt | Hình 1: "LumiGap is one black box", hệ thống vẽ một elip, nhãn mũi tên là dữ liệu ("works, authors, topics metadata") | |
| 5 | Mục 4: mỗi PB có giải pháp và giá trị | Đạt | Bảng 4: PB-01..PB-03 đều có cột Solution và Expected value | |
| 6 | Mục 5: MVP, 2–4 WF, phần không làm có lý do, ngưỡng ở R3 mục 7 | Cần sửa | Bảng 6 ghi MVP và WF-01..WF-04; mục 5.2 dẫn R3 mục 7; LI-10 ghi mobile chưa có "credit top-up" trong khi app mobile hiện đã nạp credit qua PayOS | Bỏ "credit top-up" khỏi LI-10 (khớp code main d7e189bc) |
| 7 | Mục 6: 3–5 OBJ gắn PB, có chỉ số, mục tiêu, cách đo | Cần sửa | OBJ-01 "Target: TBD" | Chốt ngưỡng OBJ-01 với GVHD |
| 8 | Mục 7: bảng deliverable chỉ gồm thứ bàn giao thật | Đạt | Bảng 10: 8 dòng, có Format, Location, Due; bản build mobile "TBD" | |
| 9 | Mục 8: 4–6 WP theo phần sản phẩm, có lead | Cần sửa | Bảng 11: WP5 "Lead: TBD (team to confirm)" | Chọn người phụ trách WP5 |
| 10 | Mục 10: thay đổi so với phiếu có lý do và ngày GVHD đồng ý | Không đạt | Bảng 12 chỉ có "TBD" | Điền từng thay đổi kèm ngày GVHD đồng ý, hoặc ghi "No changes from the approved register" |
| 11 | Đã xoá hướng dẫn màu xanh và dòng <<Sample>> | Đạt | Không còn chữ mẫu nào (đã quét toàn file) | |
| 12 | Record of Changes ghi thay đổi lần nộp này | Đạt | R1:5–10, dòng mới nhất "30 Nov – 02 Dec 2026"; các dòng được gộp theo đợt | |
| 13 | Mã định danh khớp các report khác | Cần sửa | OBJ-04 dùng "0 open Critical / High defects", trong khi R2 QO-01 và R5 dùng thang Critical / Major | Đổi "High" thành "Major" trong OBJ-04 |
| 14 | Hình và bảng có số, chú thích; nguồn trong repo | Đạt | Bảng 1–12, Hình 1–4, mỗi hình có "Source: docs/diagrams/report1/…" | |
| 15 | Khai báo AI theo R2 mục 8 | Cần sửa | R2 mục 8: công cụ AI "TBD" | Từng thành viên khai báo công cụ AI |

**Nên sửa trước:**
1. Mục 10 (thay đổi so với phiếu).
2. Minh chứng cho PB.
3. Ngưỡng OBJ-01.
4. Lead của WP5.
5. LI-10 và OBJ-04 (đổi chữ cho khớp code và thang lỗi).

---

## Report 2 – Project Management Plan

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Mục 1: dẫn OBJ của R1; QO có ngưỡng và nguồn số liệu | Đạt | "The project objectives OBJ-01..OBJ-04 are defined in Report 1, section 6"; QO-01 có nguồn "Jira project TORI…" | |
| 2 | Mục 2: task từ WP, có phương pháp ước lượng, tổng so với năng lực | Cần sửa | "Expert judgement… 284 MD… Capacity… 300 MD"; cột Owner của task là "TBD"; đoạn "Not yet estimated" liệt kê nhiều tính năng chưa có task | Gán owner cho task; ước lượng hoặc gắn các tính năng chưa có task |
| 3 | Mục 3: iteration có ngày, mục tiêu demo; Gantt có mốc nộp report | Cần sửa | Bảng 4: "Weeks 1-2" và "calendar dates are TBD"; Hình 1 có mốc Report 1–7 | Điền ngày thật theo kick-off và Student Guide |
| 4 | Mục 4: mỗi dòng đúng một người chịu trách nhiệm; người review khác người làm | Cần sửa | Ma trận RACI có đúng một R mỗi dòng; 3 dòng chưa có A: "Project planning…", "Community, submission and human-review integration", "Independent system and security verification" | Chọn người duyệt (A) cho 3 dòng này |
| 5 | Mục 5: chỉ ghi công cụ dùng thật; công cụ AI có tên và mục đích | Cần sửa | "AI assistant (team) | TBD (team to declare…)" | Ghi tên công cụ AI và mục đích |
| 6 | Mục 6: tối đa 8 rủi ro, đủ cột, có rủi ro do AI | Đạt | R-01..R-08; "R-02 and R-03 come from AI use" | |
| 7 | Mục 7: DoD, quy tắc review, cổng CI mô tả cách làm thật | Đạt | "Definition of Done…", "Review rules…", "Automatic gates (CI)… deploy-azure.yml" | |
| 8 | Mục 8: bảng AI theo hoạt động, có người kiểm chứng; danh sách việc không dùng AI | Cần sửa | Cột AI tool "TBD"; "Not used (to confirm)" | Điền công cụ thật và xác nhận danh sách việc không dùng AI |
| 9 | Mục 9: tên nhánh, bảo vệ nhánh, tag là tên thật | Cần sửa | "Whether main is protected… TBD"; tag release-1.0 chỉ là kế hoạch ("Planned tags") | Kiểm tra branch protection; tạo tag cho mỗi lần nộp |
| 10 | Mục 10 khớp R1 mục 7 và Student Guide; mục 11 là link từ công cụ | Cần sửa | Mục 10 liệt kê report và gói release, khác bảng 10 của R1 (sản phẩm); mục 11: link Jira và biên bản họp "TBD" | Thống nhất danh sách deliverable giữa R1 và R2; dán link Jira và biên bản họp |
| 11 | Đã xoá hướng dẫn và dòng <<Sample>> | Đạt | Không còn chữ mẫu | |
| 12 | Record of Changes | Đạt | Có dòng "03 Dec 2026… RACI letters…" | |
| 13 | Mã định danh khớp | Cần sửa | QO-01 "Critical or Major" lệch với R1 OBJ-04 "Critical / High" | Sửa OBJ-04 ở R1 như trên |
| 14 | Hình và bảng có số, chú thích, nguồn | Đạt | Hình 1–3 có "Source: docs/diagrams/report2/…" | |
| 15 | Khai báo AI | Cần sửa | Như mục 8 | |

**Nên sửa trước:**
1. Owner của task và A trong RACI.
2. Ngày thật của các iteration.
3. Khai báo AI.
4. Link Jira và biên bản họp.
5. Branch protection và tag.

---

## Report 3 – Software Requirement Specification

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Mục 1: phạm vi dẫn R1 mục 5; thuật ngữ nghiệp vụ; dẫn lại Context diagram | Đạt | Mục 1 dẫn R1; bảng thuật ngữ nghiệp vụ; dẫn lại context diagram R1 | |
| 2 | Mục 2: actor là vai trò, có hệ thống ngoài và tác nhân thời gian | Đạt | Bảng 2: "Scheduler | Time actor", "OpenAlex | External system" | |
| 3 | Mục 3: mỗi BR một câu, có số, nguồn, loại | Cần sửa | BR-34..BR-46 mỗi BR một câu; BR-14 gồm nhiều câu ("…immediate (no join requests, PR #71); moderators cannot act…"); BR-11, BR-12 là chuỗi nhiều quy tắc | Tách BR-11, BR-12, BR-14 thành các BR một câu |
| 4 | Mục 4.1: activity có swimlane, BR ở mọi điểm rẽ, nhánh ngoại lệ | Đạt | Hình 1 có swimlane; Hình 2–11 có mã BR ở các điểm rẽ (vẽ lại 01/12) | |
| 5 | Mục 4.2: UC động từ + tân ngữ; đặc tả đầy đủ cho UC lõi; không tách CRUD | Đạt | "UC-12 Generate Research Report (WF-01)" với bảng Field / Content | |
| 6 | Mục 4.3: FR một ý, có UC và BR, Must có Given/When/Then, có ma trận phân quyền | Đạt | "FR-43… Given a PENDING verification request, when…"; có ma trận "Function \| Guest \| User…" | |
| 7 | Mục 4.4: trạng thái nghiệp vụ, guard là BR, có danh sách chuyển bị cấm | Đạt | R3:467 "Forbidden: EXPIRED -> ACCEPTED…"; guard ghi BR-12, BR-13 | |
| 8 | Mục 4.5 và 4.6: chức năng không màn hình có trigger; AI có ngưỡng và cách xử lý khi lỗi | Cần sửa | R3:523, 541, 550, 559, 568: "Acceptance threshold \| TBD"; có phần "On error / uncertainty / timeout" | Đặt ngưỡng AI-01..AI-06 |
| 9 | Mục 5: mỗi UI gắn FR; screen flow khớp ma trận phân quyền | Cần sửa | Screen flow có mã UI và guard vai trò; UI-66 ghi "top-up opens the web app" trong khi app mobile đã nạp credit được; route `/profile-reports` không có UI | Sửa UI-66; thêm UI cho `/profile-reports` |
| 10 | Mục 6: mỗi dòng External Interfaces khớp một mũi tên trên Context diagram | Đạt | Có 11 hệ thống ngoài, kể cả ccf-deadlines và "Push services (FCM, Expo)" | |
| 11 | Mục 7: 4–8 NFR, có chỉ số, ngưỡng, điều kiện, cách đo | Đạt | NFR-01..NFR-08; NFR-08 "PROPOSED: p95 <= 3 s" | |
| 12 | Mục 8: ràng buộc có nguồn; không ghi lựa chọn công nghệ | Đạt | C-01..C-07 có cột Source; "Technology choices… are not constraints" | |
| 13 | Mục 9: mỗi BR xuất hiện; FR Must có UC; ô trống có giải thích | Đạt | Ma trận BR → UC → FR → UI; BR-42 ghi Withdrawn | |
| 14 | Đã xoá hướng dẫn và <<Sample>> | Đạt | | |
| 15 | Record of Changes | Đạt | Có dòng ngày 02/12 về ORCID và stereotype «system» | |
| 16 | Mã định danh khớp | Cần sửa | FR-44 và BR-13 ghi "changing… institutional e-mail invalidates pending evidence", nhưng code không làm (DFID-03); luật hộp thư cơ quan và assessment khi duyệt (main 471cffb1) chưa có | Quyết định DFID-03; bổ sung luật xác minh mới vào FR-43, FR-45, BR-13 |
| 17 | Hình và bảng có số, chú thích, nguồn | Đạt | Hình 1–32 có "Source: docs/diagrams/…" | |
| 18 | Khai báo AI | Cần sửa | R2 mục 8 "TBD" | |

**Nên sửa trước:**
1. Ngưỡng AI-01..AI-06.
2. Luật xác minh giảng viên theo code mới và DFID-03.
3. Tách BR-11, BR-12, BR-14.
4. UI-66 và thêm UI `/profile-reports`.
5. Khai báo AI.

---

## Report 4 – Software Design Document

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Mục 1.1: khối chạy riêng, có công nghệ, giao thức, sync/async; khớp context | Đạt | Hình 1 có ranh giới «system», lollipop, nhãn "HTTPS JSON, sync" và "enqueue jobs, async" | |
| 2 | Mục 1.2: deployment khớp triển khai thật và R6 mục 2 | Đạt | Hình 2: Azure VM, Caddy, Docker Compose; khớp R6 mục 2.2 | |
| 3 | Mục 1.3: 2–5 ADR đủ trường; kết luận nghiên cứu ghi vào ADR | Cần sửa | ADR-01..ADR-04 đủ trường; R4:46 "ADR-01..ADR-03 were reconstructed… must be confirmed by the team"; RQ-1 chưa có kết luận | Nhóm xác nhận ADR-01..ADR-03; ghi ADR kết luận RQ-1 khi có kết quả |
| 4 | Mục 1.4 và 1.5: công nghệ và phiên bản khớp code; package sinh từ code, ghi công cụ và ngày | Cần sửa | R4:86 "on main 7e66d811" nhưng R4:26 và R4:142 đếm "254 Prisma models, 197 SQL migrations" (số của main hiện tại); R6 ghi "187 SQL migrations" | Thống nhất một baseline cho R4 và R6, ghi đúng commit đã dùng để đếm |
| 5 | Mục 2.1: ERD khái niệm không có kiểu dữ liệu, khoá; bản số đọc thành câu | Đạt | "Conceptual ERD (Chen notation, no attributes or keys)" | |
| 6 | Mục 2.2 và 2.3: bảng, PK, FK, UNIQUE, ràng buộc BR; giải thích khác biệt | Đạt | Logical ERD v1.2, Entity Dictionary 1.4 (849 lần kiểm tra); mục 2.3 sinh từ code | |
| 7 | Mục 3.1: class diagram miền lõi, tên khớp code, BR ở class nào | Đạt | Hình 5–6 có note BR gắn class; bảng "BR implemented" | |
| 8 | Mục 3.2: 3–5 sequence, message là hàm hoặc API thật, có alt cho BR và lỗi | Đạt | Hình 7–11 (5 sequence), "runRagPipeline", "decideVerification" | |
| 9 | Mục 3.3: bài toán, pseudocode đánh số dòng, độ phức tạp, đầu vào xấu; flowchart | Cần sửa | A1, A2 có pseudocode đánh số dòng; không có độ phức tạp; không có flowchart | Ghi độ phức tạp cho A1, A2; thêm flowchart hoặc ghi lý do không vẽ |
| 10 | Mục 3.4–3.6: endpoint có FR và quyền, link spec sinh tự động; UI có trạng thái; AI có guardrail | Cần sửa | R4:233 "It is hand-maintained, not generated from the code"; R4:257 có "States. Loading…" | Sinh OpenAPI từ code, hoặc ghi rõ GVHD chấp nhận bản viết tay |
| 11 | Mục 4: ma trận mở rộng có Class/Service và Entity; ô trống có giải thích | Đạt | Bảng 15 "FR \| UI \| Class / Service \| Entity"; ô trống được giải thích | |
| 12 | Đã xoá hướng dẫn và <<Sample>> | Đạt | | |
| 13 | Record of Changes | Đạt | Có dòng ngày 02/12 về ranh giới component và note BR | |
| 14 | Mã định danh khớp | Đạt | UI-59..UI-61 khớp R3; UI-62 ghi đã bỏ | |
| 15 | Hình và bảng có số, chú thích, nguồn | Đạt | Sơ đồ có nguồn; ảnh màn hình ghi nguồn chụp | |
| 16 | Khai báo AI | Cần sửa | R2 mục 8 "TBD" | |

**Nên sửa trước:**
1. Baseline và số liệu lệch nhau (R4 và R6).
2. Độ phức tạp và flowchart ở mục 3.3.
3. OpenAPI.
4. Xác nhận ADR-01..ADR-03.
5. Khai báo AI.

---

## Report 5 – Test Documentation

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Mục 1: môi trường, công cụ, lệnh chạy, dữ liệu test, phạm vi không test | Đạt | Bảng môi trường; "Not tested and why…" | |
| 2 | Mục 2: TC có Covers, loại, level, kỹ thuật, owner; khớp workbook | Đạt | 139 TC, có cột Level và Technique; workbook v2.3 có cột Owner | |
| 3 | Mục 2: test cho workflow lõi, mọi BR, mọi chuyển trạng thái kể cả chuyển bị cấm | Không đạt | Ma trận mục 7 có 39 ô "– (no committed case)" (FR-60..FR-77, BR-23..BR-46…) | Viết test cho các BR và FR chưa có case, hoặc nêu lý do |
| 4 | Mục 2: kỹ thuật đúng loại; test do AI sinh đã rà soát | Cần sửa | Có Boundary value, State transition…; 34 case do AI soạn "reviewed against the code", nhưng owner chưa xác nhận | Owner từng case xác nhận |
| 5 | Mục 2: sheet Commitment đủ 7 test mỗi tính năng | Cần sửa | Mới có 10 case cấp system so với tối thiểu 40; TC-WF01..WF05 chưa chạy | Chạy các case system trên staging |
| 6 | Mục 2: workbook Unit Test mỗi hàm một sheet, đủ N, A, B; giữ vòng cũ | Đạt | `LumiGap_Report5_Unit_Test.xlsx` (template v2), 22 sheet, 127 case: N 51, A 43, B 33; vòng 1 ngày 09/11 được giữ | |
| 7 | Hai workbook trong repo; Cover ghi phiên bản và ngày | Đạt | `docs/testing/` có 2 file; Cover có "Software version" | |
| 8 | Mục 3: ngưỡng từ Test Statistics, nêu lần chạy có ngày, phiên bản, link CI; kết luận theo QO | Cần sửa | R5:182 "…RUN-06… main 7e66d811; no CI link because the branches are not merged"; RUN-07 (02/12, main 471cffb1) chưa ghi; nhánh test đã được merge | Ghi RUN-07; cập nhật câu về CI (case chỉ chạy khi `REPORT5_INTEGRATION=1`) |
| 9 | Mục 3: các ngưỡng (≥75% đạt, ≥50% auto, use case ≥75% và ≥20) | Cần sửa | 127/139 (91%) đạt; Auto 93%; số use case hoàn thành "(TBD)" | Điền số use case đã hoàn thành |
| 10 | Mục 4: thang nghiêm trọng một lần; ≤1 Critical, ≤3 Major đang mở | Đạt | Thang v2; 1 Critical (DFID-01), 1 Major (DFID-02) | |
| 11 | Mục 5: mọi NFR có kết quả; không đạt ghi không đạt | Cần sửa | NFR-03 "Not tested", NFR-06 "Not tested", NFR-08 "Not tested on the required condition" | Chạy NFR-03, NFR-06; chạy NFR-08 trên staging |
| 12 | Mục 6: kết quả demo trên staging kèm minh chứng | Không đạt | "No validation session with real users has been held yet" | Tổ chức buổi validation và chạy 10 kịch bản demo |
| 13 | Mục 7: ma trận có TC và kết quả, khớp Commitment | Cần sửa | Có cột TC và kết quả; còn 39 ô trống | Như mục 3 |
| 14 | Đã xoá hướng dẫn và <<Sample>> | Đạt | | |
| 15 | Record of Changes | Đạt | Có dòng ngày 02/12 về Unit Test v2 | |
| 16 | Mã định danh khớp | Đạt | BR-42 ghi "withdrawn on main 471cffb1" | |
| 17 | Hình và bảng có số, chú thích | Đạt | 7 bảng | |
| 18 | Khai báo AI | Cần sửa | R2 mục 8 "TBD" | |

**Nên sửa trước:**
1. Staging: case system, demo, NFR-08.
2. Test cho các BR và FR còn trống.
3. Ghi RUN-07 và cập nhật câu về CI.
4. Số use case đã hoàn thành.
5. Merge bản sửa DFID-01.

---

## Report 6 – Software User Guides

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Mục 1: artefact có phiên bản hoặc tag; tag trùng bản bảo vệ | Cần sửa | "The release tag is not created yet… every artefact refers to main 7e66d811" | Tạo tag release-1.0 và cập nhật bảng |
| 2 | Mục 2: yêu cầu hệ thống, bước cài đánh số, lệnh chạy được | Đạt | Mục 2.1, 2.2 có lệnh dạng chữ (không dùng ảnh terminal) | |
| 3 | Mục 2: biến môi trường có giải thích; tài khoản demo; seed; reset | Đạt | Bảng 3; tài khoản demo theo actor; "pnpm docker:reset" | |
| 4 | Mục 2: cách kiểm tra cài đặt; thử trên máy sạch, ghi ngày | Cần sửa | R6:25 "A test on a clean machine has not been recorded yet" | Cài thử trên máy sạch và ghi ngày |
| 5 | Mục 2 khớp deployment R4 mục 1.2 | Cần sửa | Khớp về kiến trúc; nhưng "187 SQL migrations" lệch R4 (197) | Thống nhất số liệu với R4 |
| 6 | Mục 3: mỗi WF có ai, khi nào, bước, kết quả, lỗi | Đạt | 3.1–3.4 (WF-01..WF-04) và 3.5 (luồng hỗ trợ) | |
| 7 | Mục 3: ngôn ngữ người dùng; ảnh dùng dữ liệu demo | Cần sửa | Ảnh WF chụp từ bản local có dữ liệu demo; ảnh UI-59..UI-61 chụp trên production (dữ liệu thật, đã che tên tài khoản) | Ghi rõ nguồn ảnh production, hoặc chụp lại bằng dữ liệu demo |
| 8 | Mục 4: giám sát, sao lưu và khôi phục, cập nhật | Cần sửa | Có backup-db.sh; chưa ghi lần diễn tập khôi phục | Diễn tập khôi phục và ghi lại |
| 9 | Mục 5: lỗi lấy từ lỗi thật | Đạt | Bảng 12 (cổng 5432, PayOS 503, COMPILER_NOT_CONFIGURED) | |
| 10 | Đã xoá hướng dẫn và <<Sample>> | Đạt | | |
| 11 | Record of Changes | Đạt | Có dòng ngày 02/12 | |
| 12 | Mã định danh khớp | Đạt | | |
| 13 | Hình và bảng có số, chú thích | Đạt | 13 hình, 12 bảng | |
| 14 | Khai báo AI | Cần sửa | R2 mục 8 "TBD" | |

**Nên sửa trước:**
1. Tag release-1.0.
2. Cài thử trên máy sạch.
3. Thống nhất số migration với R4.
4. Diễn tập khôi phục backup.
5. Nguồn của ảnh chụp.

---

## Report 7 – Final Report

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Abstract đủ 4 ý, kết quả có số | Cần sửa | Có vấn đề, giải pháp, kết quả, nghiên cứu; nhưng "127 of 127 unit cases and 73 of 73 integration cases passed" không khớp chương VI (127/139 đạt, 2 lỗi DFID-02 và DFID-03) | Lấy số từ chương VI (RUN-07) |
| 2 | Thứ tự chương I–VII | Đạt | I…VII, IV là Research Component | |
| 3 | Mọi mục theo sản phẩm cuối; đã xoá tính năng đã bỏ | Cần sửa | ORCID recovery đã gỡ; còn LI-10 và UI-66 ghi mobile chưa nạp credit; module academic safety chưa có | Sửa như R1 mục 6 và R3 mục 9 |
| 4 | Bỏ Record of Changes từng report; số hình và bảng xuyên suốt | Đạt | Không có RoC; Hình 1–71, Bảng 1–101 | |
| 5 | Chương IV: phần 6 trả lời câu hỏi ở phần 1 | Đạt | "RQ-1 and RQ-2 cannot be answered yet…" (không phóng đại) | |
| 6 | VIII.1: mỗi OBJ có kết quả, đánh giá, minh chứng | Cần sửa | Bảng 98 đủ 4 OBJ; OBJ-01 "Not met (not measured)"; OBJ-04 vẫn ghi "Critical / High" | Đo OBJ-01; đổi "High" thành "Major" |
| 7 | VIII.2: 2–3 giới hạn có tác động và bước tiếp | Đạt | Bảng 99: 3 giới hạn có Next step | |
| 8 | VIII.3: khai báo AI theo phần việc | Cần sửa | "Each member still has to declare…"; nhiều ô "TBD" | Từng thành viên khai báo |
| 9 | VIII.4: bảng đóng góp sinh từ repo, ghi công cụ và ngày | Cần sửa | "Generated with git on 01/12/2026 from origin/main (7e66d811)"; cột PR reviewed và Issues closed "TBD" | Chạy lại số liệu trên main hiện tại; lấy số PR reviewed và issue closed từ GitHub và Jira |
| 10 | References chỉ gồm tài liệu đã trích, một kiểu | Đạt | [1]..[11] kiểu IEEE | |
| 11 | Software Product: tag trùng bản bảo vệ | Cần sửa | "release-1.0 (planned)" | Tạo tag |
| 12 | Đã xoá hướng dẫn và <<Sample>> | Đạt | | |
| 13 | Hình và bảng có số, chú thích, nguồn | Đạt | | |
| 14 | Khai báo AI | Cần sửa | Như mục 8 | |
| 15 | Mã định danh một nghĩa | Đạt | BR-42 và UI-62 ghi Withdrawn, không dùng lại số | |
| 16 | Thuật ngữ khớp chương III | Đạt | "Business terms are defined in chapter III, section 1" | |
| 17 | Phạm vi và WF khớp UC, FR, chương VII, demo | Đạt | WF-01..WF-04 xuất hiện ở I, III, VII | |
| 18 | Deliverables I.7, II.10, VII.1 khớp | Cần sửa | I.7 liệt kê sản phẩm; II.10 liệt kê report và release; VII.1 ghi "main 7e66d811" | Thống nhất một danh sách |
| 19 | OBJ ở I có trong VIII.1; khớp VI và Abstract | Cần sửa | Abstract lệch chương VI (mục 1) | |
| 20 | NFR ở III khớp kết quả ở VI | Đạt | NFR-01..NFR-08 có trong VI.5, ghi rõ chưa test | |
| 21 | External Interfaces khớp context và component | Đạt | 11 hệ thống ngoài khớp ở cả 3 chỗ | |
| 22 | State machine khớp ERD, class, test | Cần sửa | Có test chuyển trạng thái (TC-ST…); class diagram chưa có phương thức chuyển trạng thái cho Submission và VerificationEvidence | Thêm hoặc dẫn phương thức chuyển trạng thái |
| 23 | Screen flow và UI khớp UI Design và ảnh | Đạt | UI-62 ghi đã bỏ ở cả III và V | |
| 24 | Mỗi alt trong sequence có test case | Không đủ thông tin | Chưa có bảng nối alt với TC | Lập bảng nối nhánh alt → TC ở chương VI |
| 25 | Deployment khớp cài đặt; tech stack khớp công cụ | Cần sửa | Khớp kiến trúc; số migration lệch giữa V (197) và VII (187) | Thống nhất |
| 26 | Kết luận IV khớp ADR và test | Không đủ thông tin | Thí nghiệm chưa chạy | Ghi khi có kết quả |
| 27 | Khai báo AI khớp II.8 và rủi ro AI | Cần sửa | II.8 và VIII.3 đều còn "TBD" | |
| 28 | Ma trận BR → UC → FR → UI → Class/Service → Entity → TC | Cần sửa | Chuỗi bị tách: III.9 (BR → UI), V.4 (FR → Entity), VI.7 (FR/BR → TC) | Gộp thành một ma trận đủ chuỗi ở chương VI |

**Nên sửa trước:**
1. Abstract và VIII.1 lấy số từ chương VI.
2. Khai báo AI (II.8, VIII.3).
3. Tag release-1.0 và baseline thống nhất cho V và VII.
4. VIII.4 chạy lại trên main hiện tại.
5. Ma trận truy vết đủ chuỗi và bảng nối alt → TC.

---

## Mình sửa được ngay (không cần nhóm)

- **OBJ-04:** đổi "High" thành "Major" ở R1 và R7.
- **LI-10, UI-66:** mobile đã nạp credit được.
- **Abstract R7:** lấy số từ chương VI (RUN-07).
- **R5:** ghi RUN-07 và câu về CI.
- **R4, R6, R7:** thống nhất baseline và số migration; VIII.4 chạy lại trên main hiện tại.
- **R4 mục 3.3:** độ phức tạp của A1 và A2.
- **R3:** tách BR-11, BR-12, BR-14.
- **Bảng nối alt → TC** và **ma trận truy vết đủ chuỗi**, làm từ dữ liệu đã có.
- **R3 FR-43, FR-45, BR-13:** cập nhật theo luật xác minh mới trong code.
- **UI cho `/profile-reports`**, đặc tả module academic safety (FR mới).

## Cần nhóm

- Lớp và mục 10 của R1 (thay đổi so với phiếu).
- Minh chứng PB-01..PB-03.
- Ngưỡng OBJ-01 và AI-01..AI-06.
- Lead WP5, owner task, A trong RACI.
- Ngày iteration.
- Khai báo AI từng người.
- Link Jira và biên bản họp.
- Branch protection và tag.
- Staging, validation, NFR-03/06/08.
- Số use case hoàn thành.
- Xác nhận ADR-01..ADR-03.
- OpenAPI.
- Cài thử trên máy sạch.
- Diễn tập khôi phục backup.
- Quyết định DFID-02, DFID-03; merge bản sửa DFID-01.
