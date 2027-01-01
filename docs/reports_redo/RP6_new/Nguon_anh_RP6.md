# RP6 · Đối chiếu và nguồn hình

Bản hướng dẫn dùng mã nguồn nhánh `main` tại `556acd32`. Word và PDF gồm 76 trang. Đã đối chiếu cả 50 mục với số trang của tiêu đề bằng Word và nội dung PDF. Có 85 hình minh họa, gồm 64 ảnh web, 3 ảnh Flutter, 7 hình lệnh và 11 sơ đồ. Logo bìa được giữ theo mẫu.

## Các điểm đã sửa

- **Cài đặt**. Đối chiếu 226 thư mục migration, Node.js 22 theo .nvmrc, pnpm 11.3.0 theo package.json, yêu cầu Dart và cấu hình ký APK. Ảnh kiểm tra công cụ thể hiện phiên bản của máy chụp. Các cổng trong hướng dẫn là giá trị mặc định của dự án.
- **3.2 và 3.4**. Research Brief dùng để chọn hướng ban đầu. Từ dự án, nhóm sàng lọc tài liệu, kiểm tra bằng chứng và đưa câu hỏi vào kế hoạch. Phân biệt 2–10 bài trong dự án với tối thiểu 3 bài được duyệt ở Research Gaps độc lập. Tình huống “Transfer to independent problem-solving after hints versus worked solutions” là ví dụ, chưa có kết luận thực nghiệm.
- **3.6 và 3.9**. Tách mời mentor, gửi toàn văn, gửi toàn văn có trọng tâm và chỉ gửi trích đoạn. Kiểm tra bản xem trước trước khi gửi. Hình chấm theo rubric minh họa phản biện chính thức.
- **3.11**. Thêm báo cáo tiến độ, yêu cầu phản hồi, giao việc cho nhóm hoặc cá nhân, gửi kết quả và xác nhận hoặc yêu cầu bổ sung.
- **3.12**. Thêm khai báo và xác nhận theo phiên bản, tình trạng chờ, watermark, PDF đã xác minh và bước gửi. Không có thao tác tự tắt watermark. Mục chức năng khác chuyển sang 3.13.

## Phạm vi kiểm tra

Web, backend và các worker dùng để chụp được dựng từ main với Docker Compose trên dữ liệu demo cục bộ. Các phản hồi API mô phỏng chỉ dùng khi cần minh họa trạng thái cụ thể. Ảnh chưa phải bằng chứng giao dịch, gửi thư, xác nhận của người thật hoặc kiểm thử xuyên suốt. Bản nháp PDF mẫu được đóng dấu bằng hàm stampUnverifiedDraftPdf từ mã nguồn backend.

Ảnh Android được kết xuất bằng widget test Flutter. Đợt chạy ghi nhận 98 kiểm thử đạt. Không cài APK trên thiết bị thật. Mã Flutter không đổi giữa e7349905 và 556acd32. Hình lệnh sử dụng đầu ra thực được dàn lại để đọc trong Word. Sơ đồ được xuất từ Draw.io với nền trắng, kiểm tra chữ đen lúc kết xuất.

Không tìm thấy skill Shift Left trong môi trường này. Đã kiểm tra thủ công quy tắc nghiệp vụ, nhãn nút và điều kiện chuyển bước trước khi ghép tài liệu, sau đó kiểm tra lại tệp kết xuất. Những ảnh giao diện được chụp lại trên cùng dữ liệu có thể cho kết quả giống hệt ảnh cũ. Đối chiếu tệp cho thấy 20 ảnh web và 2 ảnh Flutter trùng từng byte với bản trước. Bảng dưới ghi thời gian tạo và 12 ký tự đầu của SHA-256 của từng tệp.

## Danh mục hình

| Hình | Nguồn | Nội dung | Thời gian trên máy | SHA-256 rút gọn |
|---|---|---|---|---|
| [Figure II.2.2.1-1](screenshots_main/rp6-225.png) | Phiên bản công cụ trên máy | Checking the Installed Tools | 2027-01-02 01:09:57 | `407feff5222a` |
| [Figure II.2.2.1-2](screenshots_main/rp6-231.png) | Git cục bộ | Matching revisions on main and origin/main | 2027-01-02 01:09:58 | `836e68f03a1c` |
| [Figure II.2.2.1-3](screenshots_main/rp6-236.png) | Setup trong thư mục thử riêng | Creating the Environment File and Keys | 2027-01-02 01:09:58 | `dc9547d8871e` |
| [Figure II.2.2.1-4](screenshots_main/rp6-279.png) | Docker Compose · cấu hình dịch vụ | Services of the LumiGap Stack | 2027-01-02 01:09:58 | `948af3b9b791` |
| [Figure II.2.2.1-5](screenshots_main/rp6-289.png) | Docker · log cài thư viện (cache) | Dependency installation layers in the Docker build | 2027-01-02 01:09:58 | `c931154947ea` |
| [Figure II.2.2.2-1](screenshots_main/rp6-334.png) | Web · Docker demo | LumiGap home page | 2027-01-02 01:04:31 | `4398b37201c8` |
| [Figure II.2.2.2-2](screenshots_main/rp6-331.png) | Docker · log Vite build | Production build of the web application with Vite | 2027-01-02 01:09:58 | `b03370eff223` |
| [Figure II.2.2.3-1](screenshots_main/rp6-350.png) | Flutter · widget test | Signing in to the mobile application | 2026-12-30 18:05:43 | `d3b5f51cbcea` |
| [Figure II.2.2.3-2](screenshots_main/rp6-352.png) | Flutter · widget test | Home screen after sign-in | 2026-12-30 18:05:35 | `2065fce99eba` |
| [Figure II.2.2.3-3](screenshots_main/rp6-358.png) | Phiên bản Flutter SDK | Checking the Flutter SDK | 2027-01-02 01:09:58 | `09a406376fd3` |
| [Figure II.3.2a](images/flow/Figure-3.2a.png) | [Draw.io](drawio/Figure-3.2a.drawio) | From Research Trend to Project Workflow Diagram | 2027-01-02 01:10:47 | `385e02b54f69` |
| [Figure II.3.2b-1](screenshots_main/rp6-442.png) | Web · Docker demo | Forecast of research topics | 2027-01-02 01:04:40 | `b4f7ae8369a6` |
| [Figure II.3.2b-2](screenshots_main/rp6-444.png) | Web · Docker demo | Topics tab with the fastest rising topic | 2027-01-02 01:07:25 | `829160711e99` |
| [Figure II.3.2b-3](screenshots_main/rp6-452.png) | Web · Docker demo | Research directions from the forecast | 2027-01-02 01:04:41 | `61802999e176` |
| [Figure II.3.2b-4](screenshots_main/rp6-461.png) | Web · Docker demo | Saved research directions | 2027-01-02 01:05:37 | `8bff9d0bec0d` |
| [Figure II.3.2b-5](screenshots_main/rp6-463.png) | Web · Docker demo | Choosing a starting direction in a research brief | 2027-01-02 01:04:59 | `c95083259d5c` |
| [Figure II.3.2b-6](screenshots_main/rp6-472.png) | Web · Docker demo | Starter papers and literature coverage in the brief | 2027-01-02 01:03:53 | `5688a2f6a9ef` |
| [Figure II.3.2b-7](screenshots_main/rp6-474.png) | Web · dự án demo, đổi tiêu đề qua API mô phỏng | About project for the independent transfer study | 2027-01-02 01:05:25 | `b9b1c9a0a604` |
| [Figure II.3.2b-8](screenshots_main/rp6-481.png) | Web · Docker demo | Inviting a member | 2027-01-02 01:03:58 | `840ade2e750c` |
| [Figure II.3.3a](images/flow/Figure-3.3a.png) | [Draw.io](drawio/Figure-3.3a.drawio) | Evidence-Grounded Report Workflow Diagram | 2027-01-02 01:10:47 | `3ee8563f7323` |
| [Figure II.3.3b-1](screenshots_main/rp6-498.png) | Web · Docker demo | Report setup | 2027-01-02 01:04:00 | `38833b8e523d` |
| [Figure II.3.3b-2](screenshots_main/rp6-506.png) | Web · tài liệu và báo cáo AI mô phỏng | Reviewing the evidence pack | 2027-01-02 01:04:04 | `e61029323086` |
| [Figure II.3.3b-3](screenshots_main/rp6-513.png) | Web · Docker demo | Report history | 2027-01-02 01:04:44 | `9a76374178e4` |
| [Figure II.3.3b-4](screenshots_main/rp6-522.png) | Web · tài liệu và báo cáo AI mô phỏng | Finished report with its sources | 2027-01-02 01:05:04 | `673437ce30e3` |
| [Figure II.3.3b-5](screenshots_main/rp6-524.png) | Web · tài liệu và báo cáo AI mô phỏng | Source references and proposed gaps in a completed report | 2027-01-02 01:05:06 | `6e392e1b557b` |
| [Figure II.3.4a](images/flow/Figure-3.4a.png) | [Draw.io](drawio/Figure-3.4a.drawio) | Research Gap Discovery and Assessment Workflow Diagram | 2027-01-02 01:10:48 | `7d4490a0517b` |
| [Figure II.3.4b-1](screenshots_main/rp6-540.png) | Web · dự án demo, đổi tiêu đề qua API mô phỏng | Project library with two starter papers awaiting review | 2027-01-02 01:06:08 | `3f466a90c327` |
| [Figure II.3.4b-2](screenshots_main/rp6-542.png) | Web · dự án demo, đổi tiêu đề qua API mô phỏng | Review queue for two proposed papers | 2027-01-02 01:05:01 | `3931a36feb6d` |
| [Figure II.3.4b-3](screenshots_main/rp6-549.png) | Web · Docker demo | Evidence workspace and the link to eligible library papers | 2027-01-02 01:03:57 | `89b2cabf21a2` |
| [Figure II.3.4b-4](screenshots_main/rp6-557.png) | Web · Gap và kiểm tra tài liệu mô phỏng | Proposed gap for the independent transfer study | 2027-01-02 01:13:28 | `279f6c156377` |
| [Figure II.3.4b-5](screenshots_main/rp6-566.png) | Web · Gap và kiểm tra tài liệu mô phỏng | The candidate claim and supporting sources | 2027-01-02 01:07:21 | `f0de178f3672` |
| [Figure II.3.4b-6](screenshots_main/rp6-568.png) | Web · Gap và kiểm tra tài liệu mô phỏng | Comparing the supporting quotation with the question | 2027-01-02 01:07:23 | `5401986a79b1` |
| [Figure II.3.4b-7](screenshots_main/rp6-575.png) | Web · Docker demo | Research questions before a gap receives team support | 2027-01-02 01:05:03 | `0904cdd39db0` |
| [Figure II.3.5a](images/flow/Figure-3.5a.png) | [Draw.io](drawio/Figure-3.5a.drawio) | Lecturer Verification Workflow Diagram | 2027-01-02 01:10:48 | `35f32bf773b7` |
| [Figure II.3.5b-1](screenshots_main/rp6-590.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Lecturer verification page | 2027-01-02 01:03:43 | `34c2b84eed96` |
| [Figure II.3.5b-2](screenshots_main/rp6-598.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Entering evidence of a lecturer appointment | 2027-01-02 01:04:05 | `6918fcefd5e9` |
| [Figure II.3.5b-3](screenshots_main/rp6-608.png) | Web · phản hồi API từ bộ kiểm thử giao diện | List of verification requests | 2027-01-02 01:03:54 | `09c8c04c114a` |
| [Figure II.3.5b-4](screenshots_main/rp6-610.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Administrator checks for identity and current position | 2027-01-02 01:10:02 | `fd0ad5d71211` |
| [Figure II.3.5b-5](screenshots_main/rp6-617.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Approved lecturer position | 2027-01-02 01:03:48 | `52688fe0ee46` |
| [Figure II.3.6a](images/flow/Figure-3.6a.png) | [Draw.io](drawio/Figure-3.6a.drawio) | Manuscript Submission and Review Workflow Diagram | 2027-01-02 01:10:48 | `9c353a327901` |
| [Figure II.3.6b-1](screenshots_main/rp6-634.png) | Web · Docker demo | Manuscripts and feedback for a project | 2027-01-02 01:04:01 | `f583d952e60c` |
| [Figure II.3.6b-2](screenshots_main/rp6-636.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Saved manuscript version and mentor feedback request | 2027-01-02 01:13:32 | `d5f04de13fdf` |
| [Figure II.3.6b-3](screenshots_main/rp6-6010.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Selected PDF pages ready to share with the mentor | 2027-01-02 01:13:39 | `4f21ab90df37` |
| [Figure II.3.6b-4](screenshots_main/rp6-646.png) | Web · Docker demo | Lecturer work queue with a review in progress | 2027-01-02 01:04:47 | `4db65be0b164` |
| [Figure II.3.6b-5](screenshots_main/rp6-654.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Formal peer review of an assigned version | 2027-01-02 01:04:08 | `7871dba8f8b2` |
| [Figure II.3.6b-6](screenshots_main/rp6-656.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Completed review criteria before submission | 2027-01-02 01:04:11 | `c04aa9ca612e` |
| [Figure II.3.6b-7](screenshots_main/rp6-665.png) | Web · Docker demo | Requested changes for a version | 2027-01-02 01:04:06 | `a9c4d0832364` |
| [Figure II.3.6b-8](screenshots_main/rp6-667.png) | Web · Docker demo | Mentor checks the team’s response to the previous round | 2027-01-02 01:04:49 | `8f3490ac6532` |
| [Figure II.3.6b-9](screenshots_main/rp6-669.png) | Web · Docker demo | Review history for two versions | 2027-01-02 01:04:07 | `6f5a86a28609` |
| [Figure II.3.7a](images/flow/Figure-3.7a.png) | [Draw.io](drawio/Figure-3.7a.drawio) | Credit Top-up Workflow Diagram | 2027-01-02 01:10:49 | `45d7bc4dafbb` |
| [Figure II.3.7b-1](screenshots_main/rp6-684.png) | Web · Docker demo | Balance and recent credit activity | 2027-01-02 01:04:17 | `dc2dff1e9717` |
| [Figure II.3.7b-2](screenshots_main/rp6-686.png) | Web · Docker demo | Credit activity filtered to added credits | 2027-01-02 01:07:27 | `a9bdeb092e9b` |
| [Figure II.3.7b-3](screenshots_main/rp6-693.png) | Web · Docker demo | Choosing the amount | 2027-01-02 01:04:22 | `2e175c77f909` |
| [Figure II.3.7b-4](screenshots_main/rp6-701.png) | Web · Docker demo | Top-up history | 2027-01-02 01:04:20 | `dcdee5927348` |
| [Figure II.3.8a](images/flow/Figure-3.8a.png) | [Draw.io](drawio/Figure-3.8a.drawio) | Registration and Sign-in Workflow Diagram | 2027-01-02 01:10:49 | `dfea88e31517` |
| [Figure II.3.8b-1](screenshots_main/rp6-716.png) | Web · Docker demo | Registration form | 2027-01-02 01:04:25 | `8a1252f5ccbb` |
| [Figure II.3.8b-2](screenshots_main/rp6-723.png) | Web · Docker demo | Verification page | 2027-01-02 01:04:33 | `5448f6f7abce` |
| [Figure II.3.8b-3](screenshots_main/rp6-731.png) | Web · phản hồi API từ bộ kiểm thử giao diện | Choosing the academic role | 2027-01-02 01:03:38 | `024335fbb65c` |
| [Figure II.3.8b-4](screenshots_main/rp6-741.png) | Web · Docker demo | Sign-in page | 2027-01-02 01:04:29 | `3eb87097ed8b` |
| [Figure II.3.8b-5](screenshots_main/rp6-743.png) | Web · Docker demo | Home page after sign-in | 2027-01-02 01:03:41 | `846724f2b725` |
| [Figure II.3.9a](images/flow/Figure-3.9a.png) | [Draw.io](drawio/Figure-3.9a.drawio) | Research Mentoring Workflow Diagram | 2027-01-02 01:10:49 | `85aaa561d7fc` |
| [Figure II.3.9b-1](screenshots_main/rp6-759.png) | Web · Docker demo | Discovering lecturers | 2027-01-02 01:04:54 | `9b2e0a848908` |
| [Figure II.3.9b-2](screenshots_main/rp6-761.png) | Web · Docker demo | Inviting a lecturer | 2027-01-02 01:04:56 | `11e44a7a97f3` |
| [Figure II.3.9b-3](screenshots_main/rp6-768.png) | Web · Docker demo | Lecturer reviews the invitation and supervision scope | 2027-01-02 01:04:45 | `633dcb4be59c` |
| [Figure II.3.9b-4](screenshots_main/rp6-777.png) | Web · Docker demo | Mentors of a project | 2027-01-02 01:04:20 | `7603848549aa` |
| [Figure II.3.9b-5](screenshots_main/rp6-779.png) | Web · Docker demo | Filtering research tasks by status and assignee | 2027-01-02 01:04:59 | `9b289340e233` |
| [Figure II.3.10a](images/flow/Figure-3.10a.png) | [Draw.io](drawio/Figure-3.10a.drawio) | Manuscript Writing Workflow Diagram | 2027-01-02 01:10:49 | `6ed5d594d32b` |
| [Figure II.3.10b-1](screenshots_main/rp6-794.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Manuscripts of a project | 2027-01-02 01:04:48 | `c175e612c5e3` |
| [Figure II.3.10b-2](screenshots_main/rp6-796.png) | Web · Docker demo | Creating a manuscript | 2027-01-02 01:04:29 | `23346c35f257` |
| [Figure II.3.10b-3](screenshots_main/rp6-804.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Manuscript editor and PDF compilation status | 2027-01-02 01:04:52 | `1ec2147c26e5` |
| [Figure II.3.10b-4](screenshots_main/rp6-811.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Version history | 2027-01-02 01:05:00 | `b98c4fd5fd70` |
| [Figure II.3.10b-5](screenshots_main/rp6-813.png) | Web · dữ liệu đóng góp dự án demo | Project contribution records and academic feedback | 2027-01-02 01:05:27 | `0c735cb685bc` |
| [Figure II.3.11a](images/flow/Figure-3.11a.png) | [Draw.io](drawio/Figure-3.11a.drawio) | Progress Reports and Mentor Tasks Workflow Diagram | 2027-01-02 01:10:50 | `8c6d43dec88f` |
| [Figure II.3.11b-1](screenshots_main/rp6-1101.png) | Web · nhập thử dữ liệu, chưa gửi | Progress update with outcomes, a question and next steps | 2027-01-02 01:07:32 | `c2b1168a5413` |
| [Figure II.3.11b-2](screenshots_main/rp6-1102.png) | Web · nhập thử dữ liệu, chưa gửi | Preview of an update that requests a mentor response | 2027-01-02 01:07:33 | `d92d8b774206` |
| [Figure II.3.11b-3](screenshots_main/rp6-1103.png) | Web · nhập thử dữ liệu, chưa gửi | A request addressed to the research team | 2027-01-02 01:07:37 | `bd3fb36b3dbb` |
| [Figure II.3.11b-4](screenshots_main/rp6-1104.png) | Web · nhập thử dữ liệu, chưa gửi | Assignment to a specific project member | 2027-01-02 01:07:38 | `3195c3fbd437` |
| [Figure II.3.11b-5](screenshots_main/rp6-1105.png) | Web · API mô phỏng kết quả công việc | Submitted task result and the mentor’s review options | 2027-01-02 01:18:57 | `71421bda9a2e` |
| [Figure II.3.12a](images/flow/Figure-3.12a.png) | [Draw.io](drawio/Figure-3.12a.drawio) | Authorship and PDF Submission Workflow Diagram | 2027-01-02 01:10:50 | `920317f25288` |
| [Figure II.3.12b-1](screenshots_main/rp6-1201.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Draft PDF download while authorship is pending | 2027-01-02 01:06:05 | `6cdaffba3424` |
| [Figure II.3.12b-2](screenshots_main/rp6-1202.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Author order, contributor roles and the authorship draft | 2027-01-02 01:10:27 | `ed009b4a6cd1` |
| [Figure II.3.12b-3](screenshots_main/rp6-1203.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Authorship confirmation before the declaration is sent | 2027-01-02 01:13:44 | `74d631219103` |
| [Figure II.3.12b-4](screenshots_main/rp6-1205.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Pending confirmations and the individual author’s decision | 2027-01-02 01:22:20 | `4498bb9a75a3` |
| [Figure II.3.12b-5](screenshots_main/rp6-1204.png) | Web · bản thảo, PDF và trạng thái API mô phỏng | Verified PDF ready for download | 2027-01-02 01:05:05 | `0e14ba0851e5` |
| [Figure II.3.13-1](screenshots_main/rp6-873.png) | Flutter · widget test | Project details in the Android application | 2026-12-30 18:05:37 | `b7ee9abb86c2` |
