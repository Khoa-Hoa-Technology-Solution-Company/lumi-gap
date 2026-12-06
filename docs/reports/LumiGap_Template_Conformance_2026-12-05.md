# LumiGap – Rà soát report theo mẫu trường (05/12/2026)

Đối chiếu: 7 guideline, 8 template v2, các sample và 2 workbook mẫu trong `new template report/` với bản build hiện tại ở `D:\K9\Reports_Output` (R1–R7, Research Component, 2 workbook R5).
Phạm vi lần này: **cấu trúc mục**, **ký pháp sơ đồ** và **giới hạn số hình** ghi ở dòng "Vẽ gì" của từng guideline. Nội dung từng mục theo bảng "Trước khi nộp" đã chấm ở `LumiGap_Review_Checklist_2026-12-03_lan2.md` (111 Đạt / 11 / 1 / 1), không chấm lại ở đây.

## 1. Phần đã đúng mẫu

| Hạng mục | Kết quả |
|---|---|
| Cấu trúc heading R1–R7 và Research Component | Đủ mọi mục của template v2, đúng thứ tự; phần thêm chỉ là tiểu mục con (ADR-01..04, A1/A2, AI-01..06, WF-01..04). |
| Chương R7 | Đúng thứ tự I Introduction, II PMP, III SRS, IV Research Component, V SDD, VI Testing, VII User Guides. |
| Workbook Test Cases | 7 sheet trùng tên và thứ tự với mẫu. |
| Workbook Unit Test | Guideline, Cover, Functions, Statistics như mẫu; mỗi hàm một sheet (UT01..), đúng hướng dẫn "một sheet cho mỗi hàm". |
| Hướng dẫn mẫu còn sót | Không còn dòng `<<Sample>>` hay đoạn hướng dẫn trong R1, R3, R4, R7. |
| R1 Context diagram | Một hộp đen, mũi tên ghi dữ liệu. |
| R2 Gantt | Một hình, có mốc nộp report. |
| R4 Component, Deployment, Class | 1, 1 và 2 hình, trong giới hạn. |
| R3 State machine | 3 thực thể (ReviewRequest, Submission, VerificationEvidence), trong giới hạn 1–3. |

## 2. Phần lệch mẫu

| # | Report, mục | Guideline yêu cầu | Hiện tại | Đề xuất sửa |
|---|---|---|---|---|
| 1 | R4 2.2 Logical ERD (và R7 V, slide 15) | ERD logic có PK, FK, UNIQUE, ràng buộc từ BR; "quan hệ nhiều-nhiều được tách thành bảng trung gian"; "Trên 25 bảng thì chia hình theo phân hệ". Sample vẽ crow's foot dạng bảng, có kiểu dữ liệu và note CHECK. | Một hình Chen 41 thực thể; N:M vẽ bằng hình thoi ghi tên bảng trong [ngoặc]; không có UNIQUE và kiểu dữ liệu trên hình. | Vẽ lại theo crow's foot, mỗi phân hệ D1..D8 một hình; bảng trung gian (report_papers, project_members, …) là bảng riêng; cột lấy từ schema thật của main. **Đã sửa 05/12** (D1..D8, 47 bảng); **06/12** đo lại trên main 35f91428 (940 cột, 144 FK, 111 CHECK) và vẽ lại D5. |
| 2 | R4 2.1 Conceptual ERD (và R7 V, slide 14) | Một hình; không kiểu dữ liệu, khóa, bảng trung gian; bản số đọc được thành câu nghiệp vụ. Sample và ví dụ `erDiagram` dùng crow's foot. | Một hình Chen, đúng phạm vi. | Quy tắc đã đạt, chỉ khác ký pháp so với sample. Nên đổi sang crow's foot cho đồng bộ với hình logic. **Đã sửa 05/12** (crow's foot); 06/12 ReviewTemplateVersion → ReviewRequest đổi thành 0..1 theo main 35f91428. |
| 3 | R3 4.2 Use case | "1 tổng quan và tối đa 1 cho mỗi phân hệ". | **Không có hình tổng quan**; 9 hình, trong đó phân hệ bị chia a/b, hình 5 gom "UC-57..68 thêm sau", hình 6 cho Agent. | Thêm 1 hình tổng quan (actor và nhóm use case theo phân hệ); gom lại thành tối đa 1 hình mỗi phân hệ. **Đã sửa 05/12:** 1 hình tổng quan và 1 hình cho mỗi phân hệ. |
| 4 | R3 5 Screen flow | "Một hình cho mỗi ứng dụng". | Web 8 hình (1a, 1b, 1c, 2a, 2b, 3a, 3b, 4), mobile 1 hình. | Thêm 1 screen flow tổng của web ở thân bài; 8 hình chi tiết chuyển xuống phụ lục hoặc ghi là phần phóng to của hình tổng. **Đã sửa 05/12:** có screen flow tổng của web. |
| 5 | R4 3.2 Sequence | "3–5 hình", cho tương tác rủi ro nhất. | 6 hình (WF-01 tách a/b, PayOS, WF-03, WF-04, Agent). | Gộp WF-01 (a) và (b), hoặc bỏ một hình xuống phụ lục. **Đã sửa 06/12:** WF-01 gộp thành 1 hình; 3.2 còn 4 hình, sequence Agent ở 3.6 (tổng 5). Slide 12 dùng hình gộp. |
| 6 | R4 3.3 Algorithm | Flowchart khi pseudocode nhiều nhánh, 1–2 hình; checklist "flowchart khớp pseudocode". | A1 (report pipeline) và A2 có pseudocode đánh số, nhiều nhánh if; **không có flowchart**. | Thêm flowchart cho A1 (và A2 nếu muốn), khớp từng dòng pseudocode. **Đã sửa 05/12:** flowchart A1 và A2. |
| 7 | R3 4.1 Activity | "1 tổng thể và 1 cho mỗi workflow lõi". | Tổng thể 1; WF-01 2 hình, WF-02 2, WF-03 3, WF-04 1; thêm top-up 2 hình (không phải workflow lõi). | **Đã sửa 05/12:** mỗi WF-01..WF-04 một hình swimlane vẽ lại từ code main a81873c5 (0 chỗ cắt nhau); 2 hình top-up bỏ khỏi 4.1, flow phụ chỉ còn mô tả bằng chữ (sequence PayOS vẫn ở R4 3.2). |

R7 lặp lại hình của R3 và R4, nên mọi sửa ở các mục 1–7 phải sửa cả ở R7. Slide 14 và 15 (Database) theo mục 1–2.

## 3. Thứ tự đề xuất

1. ERD crow's foot theo phân hệ (mục 1), rồi conceptual crow's foot (mục 2). Không phụ thuộc WF.
2. Flowchart A1 (mục 6) và gộp sequence (mục 5). Không phụ thuộc WF.
3. Use case tổng quan và gom theo phân hệ (mục 3); screen flow tổng của web (mục 4).
4. Activity theo WF (mục 7), sau khi leader chốt WF.
5. Build lại R3, R4, R7 và slide; cập nhật Record of Changes.
