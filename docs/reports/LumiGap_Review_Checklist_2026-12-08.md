# Thẩm định Report 1–7 theo checklist SEP490 (ISO/IEC 29110-5-1-2:2025)

- Ngày rà: 08/12/2026.
- Bản được rà: các file `.docx` trong `docs/reports` trên nhánh `docs/review2-cleanup`, commit `ee205210`.
- Đối chiếu thêm với:
  - workbook `docs/reports/LumiGap_Report5_Test_Cases.xlsx` và `LumiGap_Report5_Unit_Test.xlsx`;
  - sơ đồ nguồn trong `docs/diagrams`;
  - git: `git ls-remote`, `git branch -r`, `pnpm-lock.yaml` của `origin/main`;
  - ba URL công khai (web, API `/health`, repo). Cả ba trả HTTP 200 lúc rà.
- Bằng chứng ghi theo dạng "file, mục/bảng". Trích dẫn giữ nguyên văn tiếng Anh.
- Các kiểm tra chạy bằng script cho toàn bộ bộ tài liệu:
  - quét màu chữ và chuỗi `<<`/`Sample` trong `word/document.xml` của 8 file;
  - đếm câu của 97 BR;
  - kiểm Given/When/Then của 23 FR Must;
  - tìm điểm rẽ (rhombus) không có mã BR trong các file `.drawio` của activity diagram.

---

## REPORT 1 – Project Introduction (`LumiGap_Report1_Project_Introduction.docx`)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Tên đề tài đúng phiếu duyệt; link repo, bản chạy, thư mục tài liệu mở được | Cần sửa | R1 mục 1, Bảng 1: "Document folder link \| …/lumi-gap/tree/main/docs". Repo, web và API đều trả HTTP 200. Bản R3 trên `origin/main` dừng ở commit `d7d98a56` (06/12/2026); bản nộp hiện tại chỉ có trên nhánh `docs/review2-cleanup`. Phiếu đăng ký FA26SE004 không có trong repo: tên đề tài không đủ thông tin để đối chiếu. | Trỏ link tài liệu tới tag hoặc nhánh chứa bản nộp (hoặc merge vào main), và lưu bản phiếu đã duyệt vào repo để đối chiếu tên. |
| 2 | Mỗi thành viên một mảng phụ trách chính | Đạt | R1 mục 2, Bảng 2: mỗi người một ô "Main area", ví dụ "Le Anh Hoa \| … \| Research gap analysis and the Gap Closure Protocol". | |
| 3 | 2–4 PB-xx có nguyên nhân, hậu quả, minh chứng; chưa nêu giải pháp | Cần sửa | R1 mục 3, Bảng 3: có PB-01..PB-03 với các cột Cause, Impact, Evidence. Minh chứng của PB-02 là "survey of 305 medical students at a Chinese university", không phải sinh viên ngành máy tính. RoC 30/11–03/12 ghi "team interview records still TBD". | Bổ sung minh chứng cho đúng đối tượng (sinh viên ngành máy tính/SE), hoặc ghi rõ giới hạn khi suy rộng. |
| 4 | Context diagram: một hộp đen; mũi tên ghi dữ liệu | Đạt | R1 Hình 1: "data flows only; LumiGap is one black box". Nhãn mũi tên trong `R1_Context_Diagram.drawio` là dữ liệu, ví dụ "search queries", "works, authors, topics metadata", "signed payment-status webhook". | |
| 5 | Mỗi PB có giải pháp và giá trị kỳ vọng | Đạt | R1 mục 4, Bảng 4: các cột "Problem \| Solution \| Expected value" cho PB-01..PB-03. | |
| 6 | Phạm vi MVP, 2–4 WF lõi đúng định nghĩa; phần không làm có lý do; ngưỡng ở R3 mục 7 | Đạt | R1 Bảng 6: WF-01 "Generate an evidence-grounded analytical report", WF-02 "Discover and assess research gaps", WF-03 "Submit a manuscript for peer review and revise it", WF-04 "Verify a lecturer's academic position"; có cột MVP/Extension. Bảng 8 (LI-01..LI-10) có cột Reason. Mục 5.2: "Metrics and thresholds are written in Report 3, section 7". | |
| 7 | 3–5 OBJ gắn PB, có chỉ số, mục tiêu, cách đo kiểm chứng được | Cần sửa | R1 Bảng 9, cột "How measured" của OBJ-01: "evidence links checked by a member". Đoạn ngay dưới bảng lại viết "whether each cited paper supports its claim was not checked by hand". OBJ-04 (ổn định, thanh toán một lần) chỉ gắn "PB-01". Câu mở mục 6 vẫn viết "Targets marked TBD must be agreed…" dù bảng không còn TBD. | Sửa cột "How measured" của OBJ-01 cho khớp cách đo thật (đếm tự động), gắn lại OBJ-04 với PB phù hợp, và bỏ câu về TBD. |
| 8 | Bảng Deliverable·Format·Location·Due chỉ gồm thứ bàn giao thật | Cần sửa | R1 Bảng 10: "Defence slides and backup demo video \| … \| Before the defence"; "Git repository with tag release-1.0 (planned)"; "no release build published yet". | Ghi tuần nộp cụ thể cho slide và video, và chỉ liệt kê tag hoặc bản build khi đã tạo (hoặc ghi tuần tạo). |
| 9 | 4–6 WP theo phần sản phẩm/workflow; mỗi gói một người phụ trách chính | Cần sửa | R1 Bảng 11, WP5: "Nguyen Dinh Thanh (projects); Ho Dinh Anh (communities)", tức hai người phụ trách. WP1 "Platform and operations" và WP6 "Requirements, documentation and acceptance" chia theo loại hoạt động, không theo phần sản phẩm. | Tách WP5 thành hai gói hoặc chọn một người phụ trách chính, và gắn WP1/WP6 với phần sản phẩm mà chúng phục vụ. |
| 10 | Khác biệt với phiếu duyệt có lý do và ngày GVHD đồng ý | Đạt | R1 mục 10, Bảng 12: 17 dòng, mỗi dòng có Reason và "Agreed with supervisor on", ví dụ "12/09/2026 (3085ebbd …)". | |
| 11 | Đã xóa hướng dẫn màu xanh và `<<Sample>>` | Đạt | Quét `document.xml`: chỉ có màu `C00000` (5 lần, tiêu đề bìa), không có chuỗi `<<` hay `Sample`. | |
| 12 | Record of Changes ghi thay đổi lần nộp này | Đạt | R1 RoC có 4 dòng "08 Dec 2026", ví dụ "Code re-checked on main 03a03b5c: WF-02 renamed…". | |
| 13 | Mã định danh khớp các report khác | Đạt | Tên WF-01..WF-04 trong R1 Bảng 6 trùng R3 mục 4.1 (Hình 2–5) và R6 mục 3.1–3.4; OBJ-01..OBJ-04 trùng R2 mục 1. | |
| 14 | Hình/bảng có số, chú thích; nguồn diagram trong repo | Đạt | Bảng 1–12; Hình 1–4 đều có "Source: docs/diagrams/report1/…drawio". | |
| 15 | Khai báo AI theo R2 mục 8 | Không đạt | R1 không có đoạn khai báo AI. R3 mục 1 có mẫu "AI use (Report 2, section 8). Claude was used to draft…". | Thêm đoạn khai báo AI cho R1 theo mẫu của R3 mục 1 (công cụ, phần việc, người kiểm chứng, commit đối chiếu). |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R1):**
1. Cột "How measured" của OBJ-01 mâu thuẫn với đoạn kết quả ngay bên dưới (mục 7). Hội đồng đọc bảng sẽ hiểu là đã có kiểm tra thủ công.
2. R1 thiếu khai báo AI (mục 15).
3. WP5 có hai người phụ trách chính (mục 9).
4. Link thư mục tài liệu trỏ tới `main`, nơi chưa có bản nộp hiện tại (mục 1).
5. Deliverables còn mốc "Before the defence" và tag "planned" (mục 8).

---

## REPORT 2 – Project Management Plan (`LumiGap_Report2_Project_Management_Plan.docx`)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Dẫn lại OBJ của R1; mỗi mục tiêu chất lượng có ngưỡng và nguồn số liệu | Đạt | R2 mục 1: "The project objectives come from Report 1, section 6 … OBJ-01 … OBJ-04". Bảng 1 có QO-01..QO-05 với các cột Threshold, Data source, Supports. | |
| 2 | Task từ WP của R1, có phương pháp ước lượng, tổng so năng lực | Đạt | R2 mục 2: "Expert judgement per task in man-days … baseline totals 284 MD"; "Capacity. Five members x 12 weeks x 5 working days = 300 MD"; Bảng 4: "The 183 MD are outside the 284 MD baseline … recorded as an effort variance". | |
| 3 | Iteration có ngày, mục tiêu demo; Gantt có mốc nộp report | Cần sửa | R2 Bảng 5, It4: "Evidence-grounded reports, research gaps, expert validation". WF-02 hiện là team support (R3 mục 4.1, Hình 3). Hình 1 có chú thích "deadlines of Report 1-7". | Ghi chú cho It4 rằng mục tiêu WF-02 đã đổi thành team support (ngày 08/12/2026, R3), hoặc cập nhật ô Main items. |
| 4 | Mỗi dòng đúng một R; người review khác người làm | Cần sửa | Bảng 6 (đọc trực tiếp các ô): mỗi dòng có một R, và A khác R. Nhưng với code, mục 7 ghi "No other member reviews pull requests on GitHub: 0 of 199 merged pull requests have a review". | Bật yêu cầu một review từ thành viên khác trong branch protection, hoặc ghi rõ đây là sai lệch so với quy tắc review. |
| 5 | Chỉ công cụ dùng thật; AI ghi tên và mục đích | Đạt | Bảng 7: "AI assistant (team) \| ChatGPT (OpenAI, including Codex …) and Claude (Anthropic) … \| Drafting code, tests, requirements and documents". | |
| 6 | ≤8 rủi ro, có khả năng, tác động, cách giảm, dấu hiệu; ít nhất một rủi ro AI | Đạt | Bảng 8: R-01..R-08 đủ 6 cột (ô Likelihood/Impact đọc trực tiếp, ví dụ R-01 "High \| High"); "R-02 and R-03 come from AI use". | |
| 7 | DoD, review, cổng CI mô tả đúng thực tế repo | Đạt | Mục 7: "Lint, pytest for the AI reviewer and the Playwright browser tests are run by developers before review and are not in the workflow"; "0 of 199 merged pull requests have a review". | |
| 8 | Bảng AI theo hoạt động, có người và cách kiểm chứng; danh sách không dùng AI | Cần sửa | Mục 8 ghi "Not used …: running the tests and taking test results and defect counts from the tools", và "approving and merging pull requests (the reviewer reads the code)". Trong khi đó, sheet Test Runs của workbook ghi người chạy là "Nguyen Duc Hoang (run with Claude Code)" cho RUN-10..RUN-18, và mục 7 nói không có reviewer. | Sửa danh sách "Not used" cho khớp thực tế (chạy test có hỗ trợ Claude Code; không có người review PR), hoặc nêu đây là sai lệch so với chính sách. |
| 9 | Tên nhánh, bảo vệ nhánh, tag là tên thật trong repo | Cần sửa | Mục 9 viết "Merging: through GitHub pull requests with review (section 7)", mâu thuẫn với mục 7 ("No other member reviews…"). Tag `review-2` có thật (`git ls-remote`: `refs/tags/review-2` trỏ 38bd8898). Các tiền tố nhánh có thật: `tori-` 61, `codex/` 28, `feat/` 21. | Sửa dòng Merging thành "through GitHub pull requests merged by their author after green CI, without a second reviewer". |
| 10 | Mục 10 khớp R1 mục 7 và Student Guide; mục 11 là link do công cụ sinh | Cần sửa | Bảng 11 giống hệt R1 Bảng 10, nhưng ghi "Calendar dates follow the Student Guide once confirmed", nên không đủ thông tin để đối chiếu với Student Guide. Bảng 12 trỏ defect log tới `docs/testing/LumiGap_Report5_Test_Cases.xlsx`; file này khác bản `docs/reports/LumiGap_Report5_Test_Cases.xlsx` (md5 `61085ddc…` so với `a8fd5c16…`). | Ghi ngày theo Student Guide, và giữ một bản workbook duy nhất rồi trỏ link vào bản đó. |
| 11 | Đã xóa hướng dẫn và `<<Sample>>` | Đạt | Quét `document.xml`: chỉ màu `C00000` (tiêu đề bìa); không có `<<`/`Sample`. | |
| 12 | RoC ghi thay đổi lần nộp này | Đạt | RoC có dòng "08 Dec 2026 … Checklist review: section 1 restates OBJ-01..OBJ-04…". | |
| 13 | Mã định danh khớp các report trước | Đạt | OBJ-01..04 và WP1..WP6 trùng R1 mục 6 và mục 8. | |
| 14 | Hình/bảng có số, chú thích, nguồn | Đạt | Hình 1–3 có "Source: docs/diagrams/report2/…drawio"; Bảng 1–12. | |
| 15 | Khai báo AI theo R2 mục 8 | Đạt | Mục 8, Bảng 9, dòng "Diagrams / documents \| Claude \| Drafting diagram sources and document text \| Documentation lead". | |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R2):**
1. Danh sách "Not used" của chính sách AI trái với workbook: test được chạy "run with Claude Code" (mục 8).
2. Mục 9 nói merge "with review", trái với mục 7 (0/199 PR có review) (mục 9).
3. Hai bản workbook Test Cases khác nhau, và R2 trỏ vào bản trong `docs/testing` (mục 10).
4. Quy tắc "review khác người làm" không được áp dụng cho code (mục 4).
5. Mục tiêu It4 còn ghi "expert validation" cho WF-02 (mục 3).

---

## REPORT 3 – Software Requirement Specification (`LumiGap_Report3_Software_Requirement_Specification.docx`)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Phạm vi dẫn R1 mục 5; thuật ngữ nghiệp vụ; dẫn Context diagram | Đạt | Mục 1: "The scope, feature groups and core workflows WF-01..WF-04 … are defined in Report 1, section 5"; "The context diagram in Report 1, Figure 1". Bảng 1 gồm thuật ngữ nghiệp vụ (Corpus, Team support, Gap validation…). | |
| 2 | Actor là vai trò, có hệ thống ngoài và tác nhân thời gian; stakeholder riêng | Đạt | Bảng 2: "Scheduler \| Time actor"; OpenAlex, LLM providers, PayOS và các hệ thống ngoài; "Stakeholders who are not actors: the supervisor and the university's research community". | |
| 3 | Mỗi BR một câu, có số khi có ngưỡng, có nguồn và loại; không có yêu cầu giao diện thành BR | Cần sửa | Script: 97/97 BR là một câu và đều có Source và Type. Riêng BR-08 gộp ba quy tắc bằng dấu chấm phẩy: "…observed/expected statistical test … before a candidate is shown; candidates need team support (BR-95); expert validation is optional (BR-09)". | Giữ BR-08 cho phép thử thống kê, và bỏ hai vế sau (đã có BR-95 và BR-09). |
| 4 | Activity diagram có swimlane, mã BR ở mọi điểm rẽ, có nhánh ngoại lệ | Cần sửa | Quét rhombus trong `.drawio`. `R3_WF01_Activity`: 3/5 điểm rẽ không có BR ("Evidence found?", "Answer valid? (markdown, 50+ chars)", "Attempts left (max 5)?"). `R3_WF03_Activity`: 3/4 ("Valid? (project active, PDF up to 50 MiB)", "Accept?", "Revision needed?"). `R3_WF04_Activity`: 1/2 ("Decision?"). WF-02 và Hình 1 thì đủ. | Gắn mã BR (hoặc FR/MSG có ngưỡng tương ứng) vào từng điểm rẽ còn thiếu của Hình 2, 4 và 5. |
| 5 | Tên UC động từ + tân ngữ; UC lõi có đặc tả; exception dẫn BR; không tách CRUD | Cần sửa | Bảng 5: "UC-03 Verify E-mail and Recover Password" gộp hai mục tiêu. "UC-61 Explore Trends and Follow Topics" trùng phạm vi "UC-09 Explore Research Trends" và "UC-51 Follow Topics and Read For You Feed". Thứ tự liệt kê "UC-69" đứng trước "UC-68". Đặc tả đầy đủ có cho UC-12, 13, 84, 85, 14, 40–42, 37/33 và 26 (Bảng 6–13). | Tách UC-03, gộp hoặc phân định UC-61 với UC-09/UC-51, và sắp lại thứ tự UC-68/UC-69. |
| 6 | Mỗi FR một ý, có UC, BR; FR Must có Given/When/Then; có ma trận phân quyền | Đạt | Script: 93 FR, 23 Must; cả 23 Must đều có "Given" và mã UC. Bảng 15 "Role x function matrix". | |
| 7 | Trạng thái nghiệp vụ; guard là mã BR; có danh sách chuyển bị cấm | Cần sửa | Script trên 4 bảng chuyển trạng thái, đếm các guard không phải mã BR. ResearchGap (Bảng 17): "Record an assessment" có guard "Write access; rationale of at least…". ReviewRequest (Bảng 18): 5/10, ví dụ "canCancelReviewRequest", "expiresAt passed (14 days)". Submission (Bảng 19): 4/5. VerificationEvidence (Bảng 20): 1/7. | Thay guard dạng điều kiện code bằng mã BR (thêm BR nếu cần), để mỗi chuyển có guard truy vết được. |
| 8 | Chức năng không màn hình có trigger; yêu cầu AI có ngưỡng đo và xử lý khi AI sai | Cần sửa | Bảng 21 có cột "Trigger" cho NS-xx. Bảng 22–27 (AI-01..AI-06) có mặt, nhưng R7 VIII.2 ghi "The AI acceptance thresholds (AI-01..AI-06) remain TBD". | Đặt ngưỡng đo được cho AI-01..AI-06 (ví dụ tỉ lệ trích dẫn ≥70% như OBJ-01), hoặc ghi rõ ngày và người chốt ngưỡng. |
| 9 | Mỗi UI-xx gắn ít nhất một FR; screen flow khớp phân quyền | Cần sửa | Script: UI-01, UI-05, UI-10, UI-21, UI-35 và UI-62 không có FR. Ghi chú mục 5: "UI-21 (plan review, allocation, contribution review) is not yet specified screen by screen"; các màn còn lại là màn điều hướng hoặc đã rút. | Gắn FR cho UI-21 (FR-55/FR-56 theo ghi chú ở mục 9), và giữ ngoại lệ chỉ cho các màn điều hướng. |
| 10 | Mỗi dòng External Interfaces khớp một mũi tên Context diagram | Đạt | Bảng 30 có 12 hệ thống, trùng 12 hệ thống ngoài trong `R1_Context_Diagram.drawio` (OpenAlex, Crossref, ccf-deadlines, LLM, PayOS, Google, ORCID, SMTP, Push, GitHub, LibreTranslate, Object storage). | |
| 11 | 4–8 NFR, mỗi NFR có chỉ số, ngưỡng, điều kiện, cách đo | Cần sửa | Bảng 31: NFR-01..NFR-08 đủ 6 cột, nhưng NFR-08 ghi "PROPOSED: p95 <= 3 s", tức ngưỡng chưa chốt. | Chốt ngưỡng NFR-08 (bỏ chữ PROPOSED), hoặc rút NFR-08 khỏi danh sách cam kết. |
| 12 | Mỗi ràng buộc có nguồn; lựa chọn công nghệ không ở đây | Đạt | Bảng 32: C-01..C-07 đều có Source (ví dụ "Decree 13/2023/ND-CP"); "Technology choices made by the team … are not constraints". | |
| 13 | Mọi BR xuất hiện; FR Must có UC; ô trống giải thích | Đạt | Script: không BR nào thiếu trong Bảng 33. Ô UI trống được giải thích ("Empty UI cells: BR-16 and BR-82 …"). 23 FR không có BR được liệt kê, kèm câu "Every Must requirement has a use case". | |
| 14 | Đã xóa hướng dẫn và `<<Sample>>` | Đạt | Quét `document.xml`: chỉ `C00000` ở bìa; không có `<<`/`Sample`. | |
| 15 | RoC ghi thay đổi lần nộp này | Đạt | RoC 3 dòng 07–08 Dec 2026, ví dụ "Code re-checked on main 03a03b5c: WF-02 renamed…". | |
| 16 | Mã định danh khớp các report trước | Đạt | WF-01..WF-04 trùng R1 Bảng 6; Bảng 30 trùng Context diagram của R1. | |
| 17 | Hình/bảng có số, chú thích, nguồn | Đạt | Hình 1–28 đều có "Source: docs/diagrams/…"; Bảng 1–33. | |
| 18 | Khai báo AI | Đạt | Mục 1: "AI use (Report 2, section 8). Claude was used to draft the wording…". | |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R3):**
1. Activity diagram của WF-01, WF-03 và WF-04 còn 7 điểm rẽ không có mã BR (mục 4).
2. Guard của bốn state machine phần lớn là điều kiện code, không phải mã BR (mục 7).
3. Ngưỡng AI-01..AI-06 vẫn TBD (mục 8).
4. NFR-08 còn "PROPOSED" (mục 11).
5. UC-03 gộp hai mục tiêu, và UC-61 trùng UC-09/UC-51 (mục 5).

---

## REPORT 4 – Software Design Document (`LumiGap_Report4_Software_Design_Document.docx`)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Khối chạy riêng, có trách nhiệm, công nghệ, giao thức, sync/async; người dùng và hệ thống ngoài khớp Context diagram | Cần sửa | Trong `R4_Component_Diagram.drawio`, mũi tên có ghi giao thức và "sync"/"async". Khối «external» chỉ ghi "LLM providers …, OpenAlex, PayOS, Google OIDC, ORCID, SMTP, GitHub, LibreTranslate, ccf-deadlines, FCM push": thiếu Crossref, và không có vai trò người dùng. Số worker lệch nhau: mục 1.1 "13 BullMQ worker processes", mục 1.2 "12 worker containers", mục 1.5 "14 worker entry points". | Thêm Crossref và các vai trò người dùng vào sơ đồ, và thống nhất một con số worker (ghi rõ đếm theo entry point hay theo container). |
| 2 | Deployment khớp triển khai thật và R6 mục 2 | Cần sửa | Mục 1.2 viết "PostgreSQL, Redis, the API, the web client, the AI reviewer and the 12 worker containers…", nhưng ADR-03, ô Status, ghi "Implemented in docker-compose; production deployment open". R6 Bảng 1 lại ghi AI reviewer "also on the production virtual machine". | Sửa Status của ADR-03 cho khớp mục 1.2 và R6. |
| 3 | 2–5 ADR có bối cảnh, quyết định, phương án loại, hệ quả; kết luận nghiên cứu vào ADR | Cần sửa | Mục 1.3: "ADR-01..ADR-03 were reconstructed from the code and must be confirmed by the team; their rejected alternatives describe the options visible in the design, not a recorded comparison". Chưa có ADR cho kết luận nghiên cứu, vì RC ghi "Not run yet". | Nhờ nhóm xác nhận ADR-01..03 (ngày, người), và ghi rõ sẽ có ADR cho kết quả RQ-1 sau thí nghiệm. |
| 4 | Công nghệ và phiên bản khớp mã nguồn; cấu trúc package sinh từ mã, có công cụ và ngày | Đạt | Bảng 7: "Vite 6.4, TypeScript 5.9, React Router 6.30", "Express 5.2, Prisma 7.10", "pnpm 11.3". `pnpm-lock.yaml` của `origin/main` khớp: vite@6.4.2, typescript@5.9.3, react-router-dom@6.30.3, express@5.2.1, prisma 7.10.0, pnpm@11.3.0. Mục 1.5: "read from the repository with a Python script (os.listdir) on main 63a7ea51, 06/12/2026". | |
| 5 | ERD khái niệm không kiểu dữ liệu, khóa, bảng trung gian; bản số đọc thành câu | Đạt | Mục 2.1: "without data types, keys or join tables … one user places many payment orders". | |
| 6 | Mỗi thực thể có bảng; PK, FK, UNIQUE, ràng buộc từ BR; giải thích khác biệt schema/ERD | Đạt | Bảng 10 có cột PK/FK/Constraints. Mục 2.3: "Differences between the schema and the logical ERD … are documented in the Entity Dictionary". Mục 2.2 nêu 5 bảng mới chưa vẽ. | |
| 7 | Class diagram miền lõi, tên khớp code, ghi BR; không phải bản sao ERD | Cần sửa | Mục 3.1 chỉ có Hình 12 (WF-01) và Hình 13 (WF-03), kèm câu "the class diagrams of the other workflows … are kept in docs/diagrams/report4". Nhưng `docs/diagrams/report4` chỉ có `R4_WF01_Class_b` và `R4_WF03_Class_a`. WF-02 (team support, BR-95..BR-97) không có class diagram. | Vẽ class diagram cho WF-02 (projectGapResearchService và các rule) và WF-04, hoặc bỏ câu khẳng định sơ đồ đang được lưu. |
| 8 | 3–5 sequence cho tương tác rủi ro; message là hàm/API thật; có `alt` | Đạt | Hình 14–17 và 27. Số khung `alt` trong `.drawio`: WF01_Seq_Worker 3, WF05_Seq_b 3, WF03_Seq_Review_b 2, WF04_Seq_b 1. | |
| 9 | Thuật toán: bài toán, pseudocode đánh số, độ phức tạp, đầu vào xấu; flowchart khớp | Đạt | Mục 3.3: A1 (dòng 1–14) và A2 (dòng 1–8). A2 dòng 1: "if N <= 0 or min(nA, nB) <= 0 then return not under-explored". "Complexity. … O(P) … O(k)". Hình 18–19 dùng ký hiệu "[n] = pseudocode line". | |
| 10 | Endpoint có FR, quyền, link đặc tả sinh tự động; UI-xx có empty/loading/error; AI có guardrail, fallback | Cần sửa | Mục 3.4: "It is hand-maintained, not generated from the code, and there are no automated contract checks". Mục 3.5: "A systematic check of every screen for all four states has not been recorded yet". Bảng 15 có fallback. | Sinh OpenAPI từ schema Zod (hoặc ghi rõ đây là đặc tả viết tay), và lập bảng UI-xx × empty/loading/error cho các màn của workflow lõi. |
| 11 | Ma trận mở rộng từ R3 mục 9 với Class/Service và Entity | Cần sửa | Bảng 16 có tiêu đề "FR -> UI -> class/service -> entity" và chỉ gồm FR Must. Không có cột BR và UC của R3 Bảng 33 ("BR -> UC -> FR -> UI"). | Dựng lại Bảng 16 từ R3 Bảng 33 (BR, UC, FR, UI) rồi thêm cột Class/Service và Entity. |
| 12 | Đã xóa hướng dẫn và `<<Sample>>` | Đạt | 4 lần khớp "Sample" đều nằm trong pseudocode ("lowSample"). Không có hướng dẫn màu. | |
| 13 | RoC ghi thay đổi lần nộp này | Đạt | RoC có 2 dòng 08/12/2026, ví dụ "Code re-checked on main 03a03b5c: WF-02 is Discover and assess research gaps…". | |
| 14 | Mã định danh khớp các report trước | Đạt | Bảng 12 dùng BR-95..BR-97 và FR-92/FR-93, trùng R3. | |
| 15 | Hình/bảng có số, chú thích, nguồn | Cần sửa | Hình 3 ("Conceptual ERD"), Hình 4–11 (Logical ERD D1–D8) và Hình 27 (Agent sequence) không có "Source:" trong chú thích. Hình 27 chỉ có `R4_Agent_Seq_Action.py`/`.svg`, không có `.drawio`. | Thêm "Source: …" vào chú thích Hình 3–11 và 27, và lưu nguồn có thể chỉnh sửa cho Hình 27. |
| 16 | Khai báo AI | Không đạt | R4 không có đoạn khai báo AI. | Thêm đoạn "AI use (Report 2, section 8)" như R3 mục 1. |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R4):**
1. Ma trận mục 4 không mở rộng từ R3 mục 9: thiếu BR và UC (mục 11).
2. Không có class diagram cho WF-02, và câu "kept in docs/diagrams/report4" sai sự thật (mục 7).
3. Thiếu khai báo AI (mục 16).
4. Số worker 12/13/14 lệch nhau, và ADR-03 mâu thuẫn với mục 1.2 (mục 1 và 2).
5. OpenAPI viết tay và chưa có bảng trạng thái UI (mục 10).

---

## REPORT 5 – Test Documentation (`LumiGap_Report5_Test_Documentation.docx` và hai workbook)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Môi trường, công cụ, phiên bản; level; lệnh chạy; tạo/reset dữ liệu; không dữ liệu thật; phạm vi không test có lý do | Cần sửa | Bảng 1: "k6 (version TBD)"; "Staging: not provisioned". Bảng 2, TC-F01-01: "embedded paper corpus available (fixture TBD, gap G-03)". Lệnh chạy ở mục 3: "pnpm --filter backend test:report5". | Ghi phiên bản k6, và chỉ ra fixture corpus có trong repo (hoặc đánh dấu các case phụ thuộc là chưa chạy được). |
| 2 | TC có ID, Covers, loại, level, kỹ thuật, owner; TC ID khớp workbook | Đạt | Sheet "Test Cases", dòng tiêu đề: "TC ID, …, Covers, Type, Workflow, Level, Technique, …, Owner". Mục 2: "The workbook holds 139 test cases"; ô "Number of TCs = 139". | |
| 3 | Có TC cho WF lõi, mọi BR, mọi chuyển trạng thái kể cả bị cấm; phương án nghiên cứu có TC | Cần sửa | Mục 7: "business rules 10 of 78 (13%) … covered together 77 of 77 active rules", trong khi R3 có BR-01..BR-97. Mục 7: forbidden transitions "partly exercised … must be given explicit cases". TC-WF02 vẫn mong đợi "the lecturer's vote stored and the gap stays UNDER_VALIDATION until quorum 2", tức chưa theo team support. Không có TC cho các chuyển ResearchGap (R3 Bảng 17). | Cập nhật số BR theo R3 (97), viết TC cho các chuyển bị cấm và các chuyển ResearchGap, và sửa TC-WF02 theo WF-02 mới. |
| 4 | Kỹ thuật thiết kế đúng loại điều kiện; test AI sinh đã rà | Đạt | Bảng 2: cột Technique, ví dụ "Boundary value analysis (10th vs 11th request)". Mục 2: "The 34 added cases … were drafted with AI, checked against the code … reviewed against main 471cffb1 by Nguyen Duc Hoang". | |
| 5 | Sheet Commitment: 7 test/tính năng, E2E mỗi WF, mỗi chuyển trạng thái và NFR có test; thiếu có lý do | Cần sửa | Mục 2: "each mandatory feature reaches the v2 minimum of 7". Bảng 7: FR-92 và FR-93 (Must) ghi "– (existing tests only)". Bảng 5: NFR-03 và NFR-06 "Not tested". | Thêm case cho FR-92/FR-93 vào Commitment, và ghi lý do cho từng NFR chưa có test. |
| 6 | Workbook Unit Test: sheet cho mỗi hàm BR/chuyển trạng thái/thuật toán, đủ normal/boundary/abnormal; giữ vòng cũ | Cần sửa | Workbook có 22 sheet chức năng (UT01–UT22) cho 97 BR; các hàm của BR mới (BR-68..BR-97, kể cả BR-95..97 trong `literature.rules`, `gap-revision`) không có sheet. Cover giữ lịch sử từ 1.0 đến 2.1. | Thêm sheet cho các hàm rule của các BR mới (ít nhất BR-95..BR-97), mỗi sheet có ca N, B và A. |
| 7 | Hai workbook nộp kèm, lưu trong repo; Cover có phiên bản phần mềm và ngày | Cần sửa | Cover của Test Cases có "Software version" và "Issue Date 07/12/2026"; Cover của Unit Test có "Issue Date 03/12/2026". Có hai bản Test Cases khác nhau: `docs/testing/…` (md5 `61085ddc…`) và `docs/reports/…` (md5 `a8fd5c16…`). | Giữ một bản duy nhất và xóa bản còn lại; mọi link (R2 mục 11, R7 VIII.1) trỏ vào bản đó. |
| 8 | Ngưỡng lấy từ Test Statistics, nêu lần chạy có ngày, phiên bản, link CI; khớp Completion Report; fail có lý do; kết luận theo QO | Cần sửa | Mục 3: "Run date 09/11/2026 … A CI run link does not exist yet because the branch is not merged". Đoạn ngưỡng: "use cases completed are typed by the team for the Completion Report (TBD)". Kết luận QO-01..QO-05 có. | Merge nhánh test và chạy trong CI để có link, và điền số use case hoàn thành. |
| 9 | KPI: số TC ≥ cam kết; ≥75% đạt; ≥75% tính năng main path đạt; ≥50% chạy tự động trong CI; use case ≥75% và ≥20 | Không đạt | "counted test cases 139 against … 139 (met)"; "127 of 139 (91%, met)"; "15 of 15 (100%, met)". Nhưng: "Auto 129 of 139 … skipped by CI until REPORT5_INTEGRATION=1 is set there", tức 0% chạy trong CI; "system-level cases 10 against a minimum of 40 (not met)"; use case "(TBD)". | Đặt `REPORT5_INTEGRATION=1` trong workflow CI để các case Auto chạy trong CI, và điền số use case hoàn thành. |
| 10 | Mức nghiêm trọng định nghĩa một lần; defect mở có tác động và lý do; ≤1 Critical, ≤3 Major mở | Đạt | Mục 4: "Critical = show-stopper … Major = a clear coding-logic defect…". Bảng 4: Critical mở 1 (DFID-01), Major mở 1 (DFID-02). Mỗi defect có Impact. | |
| 11 | Mọi NFR có ngưỡng đều có kết quả; điều kiện khớp R3; không đạt ghi không đạt | Không đạt | Bảng 5: NFR-03 "Not tested", NFR-06 "Not tested", NFR-08 "Not tested on the required condition". | Chạy test cho NFR-03 và NFR-06 (route test, dừng Redis), và chạy k6 cho NFR-08 trong điều kiện R3 ghi. |
| 12 | Kết quả demo chính và ngoại lệ trên staging, có minh chứng; người tham gia, kết quả so OBJ | Không đạt | Mục 6: "No validation session with real users has been held yet"; "Demo scenarios DS-01a..DS-05b: 0 of 10 run". Sheet "Demo Scenarios" (v2.8) lại ghi DS-01a "Passed" ngày 07/12/2026 và DS-05a "Passed" ngày 06/12/2026 (RUN-18, production). | Đồng bộ mục 6 với sheet Demo Scenarios, và tổ chức buổi validation có người tham gia, kết quả đối chiếu từng OBJ. |
| 13 | Ma trận có cột TC và kết quả, khớp Commitment; bao phủ theo điều kiện; ô trống giải thích | Cần sửa | Mục 7: "Coverage is counted by conditions" (đúng yêu cầu), nhưng mẫu số BR là "78", lệch R3 (97). Bảng 7: FR-51, FR-92 và FR-93 ghi "– (existing tests only)". | Tính lại độ phủ BR trên 97 BR, và ghi kết quả (hoặc lý do) cho các ô "existing tests only". |
| 14 | Đã xóa hướng dẫn và `<<Sample>>` | Đạt | Quét `document.xml`: không có `<<`/`Sample`; chỉ `C00000` ở bìa. | |
| 15 | RoC ghi thay đổi lần nộp này | Đạt | RoC 3 dòng 08/12/2026 (QO-02, OBJ-01, WF-02). | |
| 16 | Mã định danh khớp các report trước | Cần sửa | TC-WF02 và DS-02a/b vẫn mô tả WF-02 bằng phiếu chuyên gia ("expert vote … quorum 2"); R3 Hình 3 mô tả WF-02 là team support (BR-95, BR-96). | Viết lại TC-WF02 và DS-02a/b theo luồng team support và câu hỏi nghiên cứu. |
| 17 | Hình/bảng có số, chú thích | Đạt | Bảng 1–7 có số và tên. | |
| 18 | Khai báo AI | Cần sửa | Mục 2 chỉ khai báo "34 added cases … were drafted with AI". Không khai báo việc các lần chạy RUN-10..RUN-18 "run with Claude Code" (sheet Test Runs). | Thêm đoạn "AI use (Report 2, section 8)" nêu cả việc soạn test case và chạy test có hỗ trợ AI. |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R5):**
1. Mục 6 ("0 of 10 run") mâu thuẫn với workbook (DS-01a và DS-05a Passed), và chưa có buổi validation (mục 12).
2. 0% test chạy trong CI, và system-level 10/40 (mục 9).
3. Ba NFR chưa có kết quả (mục 11).
4. Độ phủ BR tính trên 78 thay vì 97 BR; TC-WF02 còn theo WF-02 cũ (mục 3, 13 và 16).
5. Hai bản workbook Test Cases khác nhau (mục 7).

---

## REPORT 6 – Software User Guides (`LumiGap_Report6_Software_User_Guides.docx`)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Artefact có phiên bản/tag và link mở được; tag trùng bản bảo vệ | Không đạt | Mục 1: "The release tag is not created yet; … every artefact refers to main 471cffb1". Mã nguồn hiện đã ở main 03a03b5c (R3 RoC 08 Dec). Bảng 1: "release build TBD" cho mobile. | Tạo tag release-1.0 trên bản bảo vệ và cập nhật Bảng 1 theo tag đó. |
| 2 | Yêu cầu hệ thống; bước cài đặt đánh số với lệnh; không dùng ảnh terminal | Đạt | Bảng 2 (System requirements); mục 2.2 A.1–A.6, B.1–B.5, C.1–C.3, D.1–D.5 đều ghi lệnh dạng chữ, ví dụ "4. docker compose up -d --build". | |
| 3 | Biến môi trường có giải thích, không giá trị bí mật; tài khoản demo theo actor; seed và reset | Đạt | Bảng 3: "(values are never written in this report)". Bảng 4 có Administrator, Verified lecturer, Student và Forum demo users với mật khẩu "Seed password in seed.ts". "Full reset: pnpm docker:reset". | |
| 4 | Cách kiểm tra cài đặt; đã thử máy sạch, ghi ngày | Đạt | Mục 2: "Installation from a fresh clone was tested on 05/12/2026 (main a81873c5) on a Windows 11 computer…". Đoạn "Check the installation" có các lệnh `curl …/health`, `/ready`. | |
| 5 | Khớp deployment diagram R4 mục 1.2 | Đạt | Bảng 1: "One image for the API and the workers (12 run in production)"; mục 2.2 D dùng `deploy/vps`, giống R4 mục 1.2. | |
| 6 | Mỗi WF lõi một mục: ai, khi nào, bước, kết quả, lỗi và cách xử lý | Đạt | Mục 3.1–3.4 (WF-01..WF-04) và 3.5 (top-up), mỗi mục có "Who and when", "Steps", "Expected result" và bảng "Common errors" (Bảng 5–9). | |
| 7 | Ngôn ngữ người dùng; ảnh dùng dữ liệu demo | Cần sửa | Ảnh chụp từ production bằng tài khoản thật, không phải dữ liệu demo: Hình 2 "empty for this administrator account (production lumigap.io.vn, 05/12/2026)", Hình 8 "e-mail hidden". Mục 3.2 (WF-02) chỉ có Hình 3 và Hình 4 ("gap validation queue", phần tùy chọn), không có ảnh bước team support. | Chụp lại ảnh bằng tài khoản demo trong Bảng 4 với dữ liệu seed, và thêm ảnh bước "Save team assessment" cho WF-02. |
| 8 | Giám sát, sao lưu và khôi phục, cập nhật phiên bản/model | Đạt | Bảng 14: Monitoring, Backup ("A restore was rehearsed on 05/12/2026 on disposable databases"), Updates, AI models. | |
| 9 | Lỗi lấy từ lỗi thật đã gặp khi cài đặt và demo | Không đủ thông tin | Bảng 15 có 10 lỗi, nhưng không ghi lỗi nào gặp khi nào. Không đủ thông tin (cần đối chiếu nhật ký cài đặt ngày 05/12/2026 hoặc issue tracker). | |
| 10 | Đã xóa hướng dẫn và `<<Sample>>` | Đạt | Quét `document.xml`: không có `<<`/`Sample`. | |
| 11 | RoC ghi thay đổi lần nộp này | Đạt | RoC có 2 dòng 08/12/2026. | |
| 12 | Mã định danh khớp các report trước | Đạt | Mục 3.2 có tiêu đề "WF-02 Discover and assess research gaps", trùng R3. | |
| 13 | Hình/bảng có số, chú thích | Đạt | Hình 1–28 và Bảng 1–15 có số, ngày và nơi chụp. | |
| 14 | Khai báo AI | Không đạt | R6 không có đoạn khai báo AI. | Thêm đoạn "AI use (Report 2, section 8)". |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R6):**
1. Chưa có tag; artefact vẫn trỏ main 471cffb1 (mục 1).
2. Ảnh chụp dùng tài khoản thật trên production, và WF-02 thiếu ảnh bước team support (mục 7).
3. Thiếu khai báo AI (mục 14).
4. Bảng Troubleshooting không ghi nguồn gốc lỗi (mục 9).
5. Mobile vẫn "release build TBD" (mục 1).

---

## REPORT 7 – Final Report và tính nhất quán (`LumiGap_Report7_Final_Project_Report.docx`)

| # | Mục checklist | Kết quả | Bằng chứng | Cách sửa |
|---|---|---|---|---|
| 1 | Abstract đủ bốn ý theo thứ tự; không trích dẫn, không viết tắt chưa định nghĩa | Cần sửa | Abstract có vấn đề, giải pháp, kết quả và nghiên cứu, nhưng dùng mã chưa định nghĩa trong Abstract: "RUN-11", "PR #180", "DFID-03", "TC-F07-05", "main 2d16e2b5". Abstract không nêu số liệu OBJ-01 (144/144, 52/52). | Viết lại Abstract khoảng 250 từ, bỏ mã commit/run/PR, và nêu kết quả chính theo OBJ. |
| 2 | Thứ tự chương I…VIII | Đạt | Tiêu đề: "I. Project Introduction", "II. Project Management Plan", "III. Software Requirement Specification", "IV. Research Component…", "V. Software Design Description", "VI. Software Testing Documentation", "VII. Release Package & User Guides", "VIII. Conclusion". | |
| 3 | Mọi mục cập nhật theo sản phẩm cuối | Cần sửa | Bìa ghi "- Ho Chi Minh, 11/2026 -". Chương VII mục 1: "every artefact refers to main 471cffb1". Chương VI mục 7: "business rules 10 of 78". | Cập nhật ngày bìa, baseline của chương VII và mẫu số BR của chương VI. |
| 4 | RoC từng report đã bỏ; đánh số lại; tham chiếu chéo đúng | Đạt | Không còn mục "Record of Changes". Hình đánh số liên tục đến "Figure 91", không trùng số bảng. Mục "Definition and Acronyms": "Report 1, 2, 3, 4, 5 and 6 mean chapters I, II, III, V, VI and VII". Còn 111 lần "Report N" trong thân bài, đọc được nhờ quy ước này. | |
| 5 | Chương IV phần 6 trả lời câu hỏi phần 1 | Không đạt | Chương IV, mục 6.1: "RQ-1 and RQ-2 cannot be answered yet because the experiment has not been run". Bảng 66–68 để trống. | Chạy thí nghiệm RQ-1 sau khi GVHD duyệt mục 1–4, rồi điền mục 5–6 kể cả khi kết quả không tốt hơn baseline. |
| 6 | VIII.1: mỗi OBJ có kết quả, đánh giá, link minh chứng | Cần sửa | Bảng 107 có đủ OBJ-01..04 với Status. Link minh chứng của OBJ-02..04 trỏ "…/tree/docs/review2-cleanup/docs/testing", tức một nhánh, và trỏ vào bản workbook khác bản `docs/reports` (md5 khác). | Trỏ link minh chứng vào tag bản nộp và vào bản workbook duy nhất. |
| 7 | VIII.2: 2–3 giới hạn có tác động, nối kết quả test, có bước tiếp | Cần sửa | Bảng 108 có 4 giới hạn (DFID-01, staging, PR review, thí nghiệm), vượt mức 2–3. | Giữ 2–3 giới hạn có tác động lớn nhất, chuyển phần còn lại sang chương VI hoặc RC. |
| 8 | VIII.3: khai báo AI theo phần việc, người kiểm chứng, điểm khác chính sách | Cần sửa | "Differences from the draft policy in chapter II, section 8: none recorded". Nhưng chương II mục 8 liệt kê "running the tests … not used", trong khi workbook ghi "run with Claude Code" (RUN-10..RUN-18). | Ghi điểm khác chính sách: chạy test có hỗ trợ Claude Code, và PR không có người review thứ hai. |
| 9 | VIII.4: bảng đóng góp sinh từ repo/issue tracker, có công cụ và ngày | Đạt | "Generated with git on 04/12/2026 from origin/main (f89f36f1) … PRs reviewed come from the GitHub REST API on 05/12/2026 … Jira project TORI … on 05/12/2026". | |
| 10 | References chỉ gồm tài liệu đã trích, một kiểu trích dẫn | Không đạt | [1]–[5] chỉ xuất hiện một lần, trong danh mục, không được trích trong thân bài. Kramer and Bosman (2016), Nogueira et al. (2025), Pan, Xie and Zhang (2026), Sharma, Nair… (2022) và Morales, Grineski and Collins (2024) được trích kiểu tác giả–năm ở chương I nhưng không có trong References (kiểu IEEE số). | Đưa 5 nguồn của chương I vào References theo một kiểu (IEEE), đổi trích dẫn chương I sang [n], và bỏ [1]–[5] nếu không trích. |
| 11 | Software Product: tag trùng bản bảo vệ; bản chạy dùng dữ liệu demo chương VII | Không đạt | Chương II mục 9: "It is the only tag in the repository on 08/12/2026"; `git ls-remote` chỉ có `review-2`. Bản chạy là production với dữ liệu thật (Demo Scenarios: "Production lumigap.io.vn, account of Le Anh Hoa"). | Tạo tag release-1.0 cho bản bảo vệ, và chuẩn bị bản chạy hoặc tài khoản demo đúng Bảng 4 chương VII. |
| 12 | Đã xóa hướng dẫn và `<<Sample>>` | Đạt | Quét `document.xml`: 3 lần "Sample" đều là "lowSample" trong pseudocode; một lần màu `2E74B5` là định dạng của bản sinh, không phải hướng dẫn. | |
| 13 | Hình/bảng có số, chú thích, nguồn | Cần sửa | Các hình ERD và Agent sequence lấy từ R4 không có "Source:" (xem R4 mục 15). | Bổ sung nguồn cho các hình đó trong R4 rồi sinh lại R7. |
| 14 | Khai báo AI | Đạt | VIII.3, Bảng 109, và đoạn "AI use (Report 2, section 8)" ở chương III mục 1. | |
| 15 | Nhất quán ID: một nghĩa, không trùng, không đổi tên | Cần sửa | WF-02 ở chương III (Hình 3) là team support. TC-WF02 ở chương VI vẫn là "expert vote … UNDER_VALIDATION until quorum 2". "Worker" được đếm là 12/13/14 ở chương V. | Sửa TC-WF02 và DS-02 theo chương III, và thống nhất cách đếm worker. |
| 16 | Thuật ngữ hợp nhất khớp III.1 | Đạt | "Business terms are defined in chapter III, section 1; the most frequent terms and the acronyms are listed here". | |
| 17 | Phạm vi và WF chương I khớp UC/FR chương III, hướng dẫn chương VII, kịch bản demo | Cần sửa | Chương I, III và VII đều dùng WF-02 "Discover and assess research gaps" với team support. Kịch bản DS-02a trong workbook vẫn "the lecturer's vote stored". | Viết lại DS-02a/b theo UC-84, UC-85 (FR-92, FR-93). |
| 18 | Deliverables chương I mục 7 và chương II mục 10 khớp gói bàn giao chương VII mục 1 | Cần sửa | Chương I và II có cùng danh sách, gồm "Defence slides and backup demo video". Chương VII Bảng 1 không có slide và video, và còn "release-1.0 (planned)". | Thêm slide và video vào gói bàn giao chương VII, hoặc bỏ khỏi chương I/II nếu không bàn giao. |
| 19 | Mọi OBJ có trong VIII.1; khớp Validation Results chương VI và Abstract | Cần sửa | VIII.1 và VI.6 khớp về OBJ-01 (144/144, 52/52, 28/52). Abstract không nêu OBJ. VI.6 ghi "0 of 10 run" trong khi workbook ghi 2 kịch bản Passed. | Thêm kết quả OBJ vào Abstract, và đồng bộ VI.6 với workbook. |
| 20 | Ngưỡng và điều kiện NFR chương III khớp kết quả chương VI | Không đạt | Chương III có ngưỡng NFR-03, NFR-06, NFR-08. Chương VI mục 5 ghi "Not tested" (NFR-03, NFR-06) và "Not tested on the required condition" (NFR-08). | Đo ba NFR này theo đúng điều kiện chương III. |
| 21 | External Interfaces chương III khớp Context chương I và component chương V | Cần sửa | Chương III có 12 hệ thống, trùng Context ở chương I. Component chương V (khối «external») không có Crossref và không có vai trò người dùng. | Bổ sung Crossref và các vai trò người dùng vào component diagram. |
| 22 | State machine chương III khớp status ERD, phương thức class diagram và test chuyển trạng thái | Cần sửa | Chương III có 4 máy trạng thái (ResearchGap, ReviewRequest, Submission, VerificationEvidence). Chương V bảng "Transitions and the methods" chỉ có Submission và VerificationEvidence. Chương VI không có TC cho ResearchGap ("24 state transitions" là của bộ cũ). | Thêm phương thức cho các chuyển ReviewRequest và ResearchGap, và TC cho các chuyển ResearchGap. |
| 23 | Screen flow và UI-xx chương III khớp UI Design chương V và ảnh chương VII | Cần sửa | Chương V gắn mã cho ảnh (UI-16, UI-17, UI-12, UI-11, UI-59..61). Chú thích ảnh chương VII không có mã UI-xx, ví dụ "Figure … WF-01: report setup…". | Thêm mã UI-xx vào chú thích ảnh của chương VII. |
| 24 | Mỗi nhánh `alt` trong sequence chương V có TC chương VI | Cần sửa | Có 9 khung `alt` trong 4 sequence. Chương VI không có bảng ánh xạ alt → TC. RoC 06/12/2026 của R5 nhắc "The alternative-flow coverage table", nhưng R5 chỉ có Bảng 1–7 và không bảng nào như vậy. | Thêm bảng "sequence/alt → TC" vào chương VI mục 7. |
| 25 | Deployment chương V khớp cài đặt chương VII; stack chương V khớp công cụ chương II và mã nguồn | Đạt | Chương V (`docker-compose.yml` + `deploy/vps`, 12 worker) khớp chương VII mục 2.2 A và D. Phiên bản trong stack khớp `pnpm-lock.yaml` (xem R4 mục 4). Chương II, task P04 giải thích Jenkins không còn dùng. | |
| 26 | Kết luận chương IV khớp ADR chương V và TC phương án chọn chương VI | Không đủ thông tin | Chương IV mục 6.4: "the decision on each check is recorded as a change to an ADR or to BR-08". Thí nghiệm chưa chạy, nên chưa có ADR hay TC để đối chiếu. Không đủ thông tin (cần kết quả RQ-1). | |
| 27 | VIII.3 khớp chương II mục 8 và rủi ro AI chương II mục 6 | Cần sửa | Rủi ro R-02 và R-03 có ở chương II mục 6. VIII.3 ghi "none recorded" về sai lệch, trong khi chương II mục 8 ("running the tests … not used") trái với workbook ("run with Claude Code"). | Ghi sai lệch này vào VIII.3, hoặc sửa chính sách ở chương II mục 8. |
| 28 | Ma trận chương VI đủ BR→UC→FR→UI→Class→Entity→TC; ô trống giải thích | Cần sửa | Chương VI có "Full traceability chain (Must requirements)" đủ 7 cột, nhưng chỉ gồm FR Must. FR-51, FR-92 và FR-93 có cột TC là "– (existing tests only)", không có kết quả. | Mở rộng ma trận ra mọi BR (theo chương III mục 9), và ghi kết quả test hoặc lý do cho các ô "existing tests only". |

**5 vấn đề nghiêm trọng nhất nên sửa trước (R7):**
1. Chưa có tag release và bản chạy demo (mục 11). Đây là điều kiện của phần Software Product.
2. References thiếu 5 nguồn của chương I, có 5 mục không được trích, và trộn hai kiểu trích dẫn (mục 10).
3. Chương IV chưa trả lời RQ (mục 5), kéo theo mục 26.
4. WF-02 có hai nghĩa giữa chương III và chương VI (TC-WF02, DS-02) (mục 15 và 17).
5. VIII.3 ghi "none recorded" dù thực tế lệch chính sách AI của chương II (mục 8 và 27).

---

## Ghi chú về phạm vi rà

- Nội dung `.docx` được đọc bằng `python-docx`.
  - Ô bảng trùng giá trị liền kề được kiểm lại trực tiếp từng ô ở những chỗ có nghi vấn (Bảng 6 và Bảng 8 của R2).
  - Hình ảnh nhúng không được đọc bằng mắt. Nội dung sơ đồ được kiểm qua file `.drawio` nguồn.
- Không có trong repo, nên các mục cần chúng được ghi "Không đủ thông tin":
  - phiếu đăng ký đề tài đã duyệt;
  - Student Guide;
  - Completion Report.
- Không có Report nào bị bỏ qua. Research Component Report chỉ được rà như chương IV của R7 (checklist không có bảng riêng cho RC).
