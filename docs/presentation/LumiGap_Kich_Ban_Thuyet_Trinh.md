# Kịch bản thuyết trình bảo vệ LumiGap

- Bộ slide: `docs/presentation/LumiGap_Defence_Slides_short.pptx` (39 slide: 31 slide chính, 8 slide phụ lục; Sequence và Conceptual ERD chuyển vào phụ lục A6, A7 ngày 08/12), bản ngày 08/12/2026 (đã cập nhật theo main 1f0c0b65 và `DEMO_SCRIPT.md`).
- Thời lượng: khoảng 33 phút (Problem 6 phút, Design 6,5 phút, Research 5 phút, Demo 12 phút là phần dài nhất, Proof 3,5 phút), sau đó là hỏi đáp. Theo guideline, thời gian Research lấy từ Design.
- Người nói: theo mảng phụ trách trong Report 1 mục 2 và ma trận RACI ở Report 2 mục 4. Cột "Người nói" là **đề xuất**; nhóm đổi tên tùy ý.
- Số liệu kiểm tra ngày 08/12/2026. Slide và ghi chú (speaker notes) đã sửa cùng ngày, nên kịch bản này và slide khớp nhau.

## Phân công đề xuất

| Phần | Slide | Người nói | Lý do |
|---|---|---|---|
| Mở đầu, kết quả, kết luận | 01, 29–31 | Lê Anh Hòa | Trưởng nhóm |
| Problem | 02–06 | Nguyễn Đức Hoàng | Phụ trách yêu cầu và tài liệu |
| Business flow, state machine | 07–08 | Nguyễn Đức Hoàng | Report 3 mục 4.1, 4.4 |
| Kiến trúc, công nghệ, class, database | 09–10, 12–13 (phụ lục A7) | Nguyễn Đình Thanh | R của "Architecture, database and API contracts" |
| UI/UX | 11 | Hồ Đình Anh | R của "Web interface and usability" |
| Sequence WF-01 | phụ lục A6 | Phan Lý Văn Khoa | R của "AI, retrieval, reports and ingestion" |
| Traceability, testing | 14, 28 | Nguyễn Đức Hoàng | R của "Acceptance checklist and test evidence" |
| Research R1, R2, R2a–R2c, R3–R5 | 15–22 | Lê Anh Hòa | Mảng chính: phân tích khoảng trống |
| Người dẫn demo | 23–27 | Nguyễn Đức Hoàng | Người nói khác người thao tác |
| Thao tác demo | 24 / 25 / 26 / 27 | Khoa / Hòa / Anh / Thanh | WF-01 báo cáo / WF-02 khoảng trống / WF-04 xác minh / WF-03 bản thảo và phản biện |

Nếu chỉ có 20 phút: gộp slide 02 vào 03, gộp R2a–R2c thành một slide R2a, demo WF-04 bằng tài khoản giảng viên đã VERIFIED sẵn.

## Việc cần làm trước buổi bảo vệ

1. **Đã sửa trên slide ngày 08/12 (số slide trong mục này là số trước khi chuyển Sequence và Conceptual ERD vào phụ lục):** tiêu đề slide 1 là tên đề tài tiếng Anh; bỏ dấu ";" trong mọi tiêu đề; WF-02 theo luồng mới (nhóm ủng hộ thay cho hai chuyên gia) ở slide 4, 5, 6, 7, 14, 24, 25, 27; thêm WF-S1 và WF-S2 là luồng hỗ trợ (slide 4, 6); reviewer WF-03 ở ngoài project (slide 7, 28, 29); ngoại lệ WF-01 là trúng cache được hoàn (slide 26); OBJ-01 có target và số đo (slide 31, 32); 129/139 ở slide 33; ghi chú slide 30 đã theo số mới. Thêm 3 slide cơ sở lý luận R2a–R2c (slide 19–21) từ hai bài ESV-Gap và GapCast-6G; deck nay có 39 slide.
2. **Slide 16 (Traceability) chưa sửa:** hàng FR-20 "Validate a gap" vẫn trỏ tới gapValidationService và TC-F06 (luồng hai chuyên gia). Nhóm cần chốt BR-09 còn giữ cho luồng `/research-gaps` ngoài project hay bỏ, rồi cập nhật FR-20, TC-F06 và slide này.
3. **Ghi chú slide 16** có câu "77 business rule còn hiệu lực đều có test". Report 5 lại ghi "business rules 10 of 78 (13%)" cho độ phủ của test case cam kết. **[CHƯA RÕ]** hai con số đo cùng một thứ hay không; nếu bị hỏi, dùng con số của Report 5.
4. **Quy trình review:** nếu hội đồng hỏi về review code, trả lời đúng theo Report 2 mục 7: ai làm người đó tự kiểm và merge khi CI xanh; 0/199 PR có review trên GitHub, QO-02 không đạt.
5. **Tổng duyệt toàn bộ mạch demo một lần** bằng chính tài khoản demo (DEMO_SCRIPT mục 0.5): để lại project có ≥3 bài INCLUDED có trích xuất đã kiểm chứng, cache AI ấm và các bản ghi dự phòng. Quay video dự phòng. Không ghi mật khẩu lên slide.

6. **Đã sửa theo guideline Trình bày (08/12):** Sequence và Conceptual ERD vào phụ lục A6, A7 để Demo là phần dài nhất; slide UI/UX thêm trạng thái loading, empty, error; Demo Plan ghi đúng là chạy trên bản triển khai với tài khoản chuẩn bị sẵn, không reset được; WF-02 và R5 có test trong code (chưa có test case trong workbook); slide Traceability có ghi chú về FR-20; slide Class lấy closure.rules.ts làm ví dụ.
7. **Còn thiếu so với guideline, không sửa được bằng slide:** R4 chưa có kết quả và file kết quả gốc; AI-01..AI-06 còn TBD; không có link CI; chưa tổng duyệt demo và chưa quay video dự phòng; chưa có link Figma (nếu nhóm có thì thêm vào slide Conclusion); Report 3 mục 4.1 vẫn vẽ WF-02 hai chuyên gia.

---

## Bộ Project Style: slide 3–7 theo feedback ngày 08/12

Bộ slide: `docs/presentation/LumiGap_Defence_Slides_Project_Style.pptx` (sinh bởi `project_style/build.js`). Các đoạn dưới đây đã nằm trong speaker notes của từng slide.

- Slide 1: tên đề tài đúng tên tiếng Anh ở Report 1 mục 1; thêm dòng "Web & Mobile Application".
- Slide 2: mảng của Hồ Đình Anh là "Flutter mobile app; communities and forum".
- Slide 3 dùng câu đã giảm mức khẳng định. Cả năm nguồn đã được mở và đối chiếu số liệu ngày 08/12. Danh mục nguồn có DOI nằm ở slide dự phòng "Sources for the problem statement".
- Slide 5: bỏ dòng "External reviewer", vì code không có tài khoản người phản biện ngoài hay lời mời 14 ngày.
- Slide 6 (main features) và slide 7 (bốn workflow WF-01..WF-04, mỗi workflow có Actor, Trigger, Result) là slide mới.
- Sau mỗi slide demo workflow có một sơ đồ activity với swimlane nằm ngang, vẽ từ code main c7e109ae.

### Slide 3: Problems & context (Nguyễn Đức Hoàng)

Trong quá trình tìm hiểu các nghiên cứu trước đây, nhóm nhận thấy ba vấn đề chính.

Thứ nhất là sự phân mảnh của quy trình nghiên cứu. Ngay từ năm 2016, Kramer và Bosman đã thống kê hơn 600 công cụ hỗ trợ nghiên cứu. Việc sử dụng nhiều công cụ khác nhau có thể làm tăng công sức quản lý và kiểm chứng thông tin.

Thứ hai, việc xác định khoảng trống nghiên cứu là một kỹ năng khó. Theo nghiên cứu của Pan và cộng sự năm 2026, phê bình tài liệu và xác định khoảng trống là kỹ năng được đánh giá khó nhất trong nhóm kỹ năng viết học thuật chung được khảo sát. Nếu không kiểm chứng đầy đủ, người nghiên cứu có nguy cơ lựa chọn đề tài thiếu tính mới.

Cuối cùng, sinh viên còn gặp khó khăn trong việc tìm kiếm người hướng dẫn phù hợp và nhận được sự hỗ trợ học thuật cần thiết.

Đây là ba vấn đề chính thúc đẩy nhóm phát triển LumiGap.

Nếu được hỏi về nguồn:
- 20,663 là số phản hồi khảo sát, gồm cả thủ thư và biên tập viên, không chỉ nhà nghiên cứu.
- "600+" là số công cụ trong cơ sở dữ liệu của hai tác giả (F1000Research 5:692).
- Mẫu của Pan và cộng sự là 305 sinh viên y khoa (mean 3.82, SD 0.82).
- Sharma và cộng sự (2022) phỏng vấn 12 giảng viên ngành máy tính, không phải sinh viên.
- Morales và cộng sự (2024) khảo sát 514 sinh viên trong chương trình NSF REU.

### Slide 4: LumiGap connects research evidence, gap assessment and academic collaboration

Để giải quyết ba vấn đề vừa trình bày, nhóm đề xuất ba nhóm giải pháp chính.

Đầu tiên, LumiGap cung cấp một không gian nghiên cứu tích hợp, liên kết tài liệu, báo cáo phân tích, khoảng trống nghiên cứu, bản thảo và kết quả phản biện, giúp việc truy vết bằng chứng trở nên thuận tiện hơn.

Thứ hai, hệ thống hỗ trợ phát hiện khoảng trống nghiên cứu, kiểm tra bằng chứng phản bác và đánh giá tính khả thi trước khi nhóm lựa chọn câu hỏi nghiên cứu.

Cuối cùng, LumiGap hỗ trợ tìm kiếm người hướng dẫn, xác minh giảng viên và quản lý phản biện theo bộ tiêu chí trên từng phiên bản bản thảo.

Trong toàn bộ quá trình này, AI đóng vai trò hỗ trợ, còn quyết định nghiên cứu vẫn thuộc về con người.

### Slide 5: Academic verification governs access to mentoring and peer review

LumiGap phục vụ khách truy cập, sinh viên, nhà nghiên cứu, giảng viên và quản trị viên.

Sinh viên và nhà nghiên cứu có chung các quyền nghiên cứu cơ bản, bao gồm phân tích tài liệu, phát hiện khoảng trống và quản lý dự án.

Đối với giảng viên, hệ thống phân biệt giữa giảng viên chưa xác minh và giảng viên đã xác minh. Giảng viên chưa xác minh vẫn có thể sử dụng các chức năng nghiên cứu cơ bản và gửi yêu cầu xác minh vị trí công tác.

Sau khi đáp ứng các điều kiện xác minh, giảng viên có thể tham gia hướng dẫn, phản biện và đánh giá khoảng trống nghiên cứu.

Quản trị viên chịu trách nhiệm quản lý hệ thống và xét duyệt yêu cầu xác minh.

### Slide 6: LumiGap supports research from discovery to manuscript review

Để giải quyết các vấn đề đã trình bày, LumiGap cung cấp sáu nhóm chức năng chính, hỗ trợ người dùng xuyên suốt quá trình nghiên cứu.

1. Literature & Trend Discovery: hỗ trợ tìm kiếm tài liệu, phân tích xu hướng và khám phá các hướng nghiên cứu tiềm năng.
2. Evidence-Grounded Reports: hỗ trợ tổng hợp và phân tích tài liệu khoa học, tạo báo cáo có trích dẫn nguồn.
3. Research Gap Discovery & Assessment: hỗ trợ phát hiện khoảng trống nghiên cứu, kiểm tra bằng chứng phản bác và đánh giá tính khả thi.
4. Research Project Workspace: cung cấp không gian quản lý tập trung tài liệu, bằng chứng, kế hoạch, công việc và hoạt động cộng tác của nhóm.
5. Academic Mentorship: kết nối người nghiên cứu với giảng viên đủ điều kiện và hỗ trợ quản lý quá trình hướng dẫn học thuật.
6. Manuscript Collaboration & Peer Review: hỗ trợ soạn thảo cộng tác, nộp bản thảo, phản biện theo bộ tiêu chí và quản lý lịch sử chỉnh sửa.

Các chức năng này được liên kết với nhau nhằm tạo ra một môi trường nghiên cứu tích hợp, từ khám phá tài liệu đến hoàn thiện bản thảo.

### Slide 7: The workflows that carry the product

Mỗi workflow trình bày bằng một câu: ai làm, bắt đầu từ đâu và kết quả là gì. Đây là bốn workflow sẽ demo. Sơ đồ activity với swimlane của từng workflow nằm ngay sau slide demo tương ứng.

---

## PHẦN 1. PROBLEM (khoảng 6 phút)

### Slide 01: Overview
**Người nói:** Hòa · **Thời gian:** 45 giây

> "Kính chào thầy cô hội đồng. Nhóm GFA26SE61 xin trình bày đề tài mã FA26SE004: LumiGap – An Intelligent Research Gap Discovery and Academic Management System for Undergraduate Researchers, tức hệ thống quản lý học thuật và phát hiện khoảng trống nghiên cứu thông minh dành cho sinh viên. Giảng viên hướng dẫn là thầy Trương Long.
> LumiGap giúp sinh viên nghiên cứu đi một mạch: từ bài báo nguồn, đến một khoảng trống nghiên cứu có bằng chứng và được nhóm đánh giá, rồi đến bản thảo được một giảng viên đã xác minh phản biện, tất cả trong một hệ thống.
> Sản phẩm gồm web và app Flutter, đang chạy thật tại lumigap.io.vn. Ảnh bên trái là màn hình tạo báo cáo chụp trên bản đang chạy."

**Chỉ vào:** ảnh sản phẩm, rồi đường link.
**Chuyển ý:** "Trước hết, xin nói về cách sinh viên đang làm nghiên cứu hiện nay." → giao cho Hoàng.

### Slide 02: Context
**Người nói:** Hoàng · **Thời gian:** 1 phút

> "Một sinh viên làm nghiên cứu hiện nay đi qua bốn chặng: tìm bài, vẽ mối liên hệ giữa các bài, tổng hợp, rồi viết và xin phản biện.
> Mỗi chặng dùng một công cụ khác nhau: công cụ tìm kiếm học thuật, công cụ vẽ bản đồ tài liệu, trợ lý AI, rồi chat, tài liệu và e-mail.
> Khảo sát hơn 20 nghìn nhà nghiên cứu của Kramer và Bosman năm 2016 ghi nhận hơn 600 công cụ cho 17 hoạt động. Một nghiên cứu phỏng vấn năm 2025 của Nogueira và cộng sự cũng mô tả đúng cảnh này: mỗi chặng một công cụ, tách rời nhau.
> Điểm cần nhớ: không có bản ghi chung nào nối từ bài báo nguồn tới đề tài và kết quả phản biện."

**Lưu ý khi bị hỏi:** số liệu lấy từ nghiên cứu đã công bố (Report 1 mục 3); nhóm chưa tự khảo sát. Nghiên cứu năm 2025 là preprint, n = 8.
**Chuyển ý:** "Cách làm này gây ra ba vấn đề cụ thể."

### Slide 03: Problem
**Người nói:** Hoàng · **Thời gian:** 1 phút 15 giây (đọc từng thẻ: nguyên nhân, hậu quả, bằng chứng)

> "PB-01, quy trình rời rạc: mỗi công cụ chỉ lo một chặng, nên con đường từ bài báo đến khoảng trống rồi đến phản biện bị đứt.
> PB-02, khoảng trống không được kiểm tra: không ai đối chiếu bằng chứng phản bác, nên câu hỏi nghiên cứu yếu và thường chỉ bị phát hiện muộn, lúc phản biện. Khảo sát 305 sinh viên của Pan và cộng sự năm 2026 xếp tìm khoảng trống là kỹ năng khó nhất, điểm trung bình 3,82.
> PB-03, hướng dẫn và phản biện không chính thức: giảng viên và người phản biện được tìm qua quan hệ cá nhân; không ai xác minh vị trí, quyết định không được ghi lại."

**Lưu ý:** hậu quả là theo tài liệu, nhóm chưa đo trên người dùng của mình.
**Chuyển ý:** "LumiGap trả lời từng vấn đề như sau."

### Slide 04: Proposed Solution
**Người nói:** Hoàng · **Thời gian:** 1 phút (đọc bảng theo hàng)

> "Với PB-01, mọi thứ là bản ghi liên kết: tìm kiếm thành báo cáo, báo cáo thành khoảng trống, khoảng trống thành dự án, dự án thành bản nộp. Đi từ bằng chứng tới kết quả phản biện ngay trong một hệ thống.
> Với PB-02, phân tích khoảng trống luôn kèm bằng chứng ủng hộ và phản bác, rồi nhóm phải gắn bằng chứng đã kiểm, đánh giá khả thi và ghi nhận định Nhóm ủng hộ trước khi khoảng trống thành câu hỏi nghiên cứu của đề tài.
> Với PB-03, giảng viên phải được admin xác minh trước khi hướng dẫn hay phản biện, và phản biện là phản biện mù theo rubric.
> Phạm vi demo là bốn workflow WF-01 đến WF-04; nạp credit qua PayOS là luồng hỗ trợ. Không làm: phân tích cho cố vấn, xuất dữ liệu, xuất bản tạp chí. AI chỉ đưa ra gợi ý."

**Chuyển ý:** "Ai sử dụng hệ thống này?"

### Slide 05: Main Actors
**Người nói:** Hoàng · **Thời gian:** 45 giây

> "Sinh viên là người làm nghiên cứu: tạo báo cáo, phân tích khoảng trống, lập dự án và nộp bản thảo. Nhóm dự án tự đánh giá khoảng trống; giảng viên đã xác minh là người phản biện.
> Giảng viên chỉ được hướng dẫn và phản biện sau khi admin xác minh vị trí. Chuyên gia thẩm định khoảng trống là người có quyền GAP_VALIDATION. Người phản biện ngoài được mời qua e-mail, link có hiệu lực 14 ngày. Khách chưa đăng nhập chỉ tìm kiếm và xem. Admin quản lý người dùng, kho bài báo và xác minh giảng viên."

**Nếu bị hỏi về phân quyền:** trong token chỉ có hai vai trò hệ thống USER và ADMIN; Student, Researcher, Lecturer là loại hồ sơ học thuật; owner, member, moderator là vai trò theo từng đối tượng.
**Chuyển ý:** "Các actor này làm việc qua bốn workflow lõi."

### Slide 06: Main Features
**Người nói:** Hoàng · **Thời gian:** 1 phút (mỗi workflow một câu)

> "WF-01: sinh viên đặt câu hỏi nghiên cứu, nhận một báo cáo mà mọi nhận định đều trích dẫn bài báo trong kho.
> WF-02: sinh viên chạy phân tích khoảng trống trên bài của project; nhóm gắn bằng chứng đã kiểm, đánh giá khả thi, ghi nhận định Nhóm ủng hộ, rồi khoảng trống thành câu hỏi nghiên cứu. Ý kiến chuyên gia là tùy chọn.
> WF-03: tác giả nộp bản thảo, giảng viên đã xác minh phản biện mù trên một phiên bản không thể sửa.
> WF-04: giảng viên nộp minh chứng vị trí, admin xác minh, từ đó giảng viên mới được hướng dẫn và phản biện.
> Đây là bốn workflow sẽ được demo ở phần sau."

**Chuyển ý:** "Tiếp theo là phần thiết kế."

---

## PHẦN 2. DESIGN (khoảng 8 phút)

### Slide 07: Business Flow
**Người nói:** Hoàng · **Thời gian:** 1 phút (trái sang phải, chỉ vào mã BR)

> "Đây là luồng nghiệp vụ tổng, bản rút gọn. Sinh viên tạo báo cáo hoặc phân tích khoảng trống: BR-03 kiểm tra đủ credit, BR-08 là quy tắc sinh khoảng trống. Nhóm dự án gắn bằng chứng đã kiểm, đánh giá khả thi rồi ghi nhận định Nhóm ủng hộ. Giảng viên đã xác minh, ở ngoài project, phản biện bản thảo theo BR-12. Kết quả cuối là một bản đã phản biện, vẫn nối ngược về khoảng trống và bài báo bằng chứng.
> Các nhánh ngoại lệ: thiếu credit hoặc vượt giới hạn mỗi giờ thì bị chặn; job AI lỗi thì hoàn credit đúng một lần; sửa khoảng trống thì nó quay về CANDIDATE; yêu cầu phản biện không trả lời sẽ hết hạn sau 14 ngày."

**Chuyển ý:** "Thực thể có vòng đời quan trọng nhất là yêu cầu phản biện."

### Slide 08: State Machine
**Người nói:** Hoàng · **Thời gian:** 1 phút

> "Vòng đời ReviewRequest: luồng chính đi từ REQUESTED, ACCEPTED, IN_REVIEW, REVISION_REQUESTED, RESUBMITTED đến COMPLETED. Các trạng thái kết thúc khác là DECLINED, CANCELLED và EXPIRED.
> Điều quan trọng là các chuyển trạng thái bị cấm: đã EXPIRED thì không thể ACCEPTED; đã COMPLETED thì không quay lại IN_REVIEW, nghĩa là vòng phản biện đã nộp không thể thay đổi; người phản biện không được là tác giả hay thành viên dự án.
> Cả 24 chuyển trạng thái đã cam kết đều có test case."

**Chỉ vào:** mũi tên bị cấm và điều kiện trên sơ đồ. Bảng đầy đủ: Report 3 mục 4.4.
**Chuyển ý:** "Các quy tắc này chạy trên kiến trúc sau." → giao cho Thanh.

### Slide 09: System Architecture
**Người nói:** Thanh · **Thời gian:** 1 phút (theo đường dữ liệu trên sơ đồ)

> "Web và mobile gọi một API Express duy nhất chứa toàn bộ module nghiệp vụ, theo quyết định ADR-01: modular monolith. Việc chạy lâu như gọi AI hay nạp dữ liệu nằm trong 13 worker BullMQ, giao tiếp qua Redis.
> Chỉ tách process riêng khi có lý do rõ: AI reviewer viết bằng Python, và trình biên dịch LaTeX phải chạy trong sandbox vì nhận đầu vào không tin cậy.
> PostgreSQL với pgvector là kho dữ liệu duy nhất, kiêm luôn vector store.
> Đánh đổi của ADR-01: triển khai và gỡ lỗi đơn giản cho nhóm năm người, nhưng các module phải mở rộng cùng nhau.
> Production chạy trên một máy ảo Azure; chỉ Caddy mở cổng 80 và 443; mỗi lần push lên main là tự deploy."

**Nếu bị hỏi về triển khai:** mở phụ lục A1.

### Slide 10: Technology Stack
**Người nói:** Thanh · **Thời gian:** 40 giây (đi nhanh, dừng ở hai điểm)

> "Chúng em dùng TypeScript cho cả web và API, chia sẻ kiểu dữ liệu qua package shared-types, nên đổi API thì client báo lỗi ngay lúc build.
> Điểm thứ hai: PostgreSQL kiêm vector store nhờ pgvector, không phải vận hành thêm một cơ sở dữ liệu vector. Redis dùng cho hàng đợi và cache kết quả LLM. Gemini là nhà cung cấp AI mặc định; người dùng có thể dùng kết nối AI cá nhân."

**Chuyển ý:** giao cho Anh.

### Slide 11: UI/UX Design
**Người nói:** Anh · **Thời gian:** 45 giây

> "Giao diện chia theo giai đoạn nghiên cứu: Explore để tìm bài, Workspace cho dự án, Community, và Paper Tools; menu hiển thị theo vai trò.
> Nguyên tắc quan trọng nhất: trước mỗi thao tác AI tốn credit, người dùng xem và duyệt bộ bằng chứng trước, và xem trước là miễn phí. Như màn hình bên phải: phí 30 credit chỉ bị trừ sau khi duyệt ít nhất 3 bài.
> Bên trái là screen flow của báo cáo và khoảng trống; các screen flow còn lại nằm trong Report 3 mục 5."

**Chuyển ý:** "Bên trong hệ thống, tương tác rủi ro nhất là job AI có trả phí." → giao cho Khoa.

### Phụ lục A6: Sequence Diagram
**Người nói:** Khoa · **Thời gian:** 1 phút (theo thứ tự message)

> "Worker nhận báo cáo một cách nguyên tử để hai worker không xử lý trùng. Sau đó dựng bộ bằng chứng, gọi LLM có cache trước, kiểm tra grounding, rồi lưu và gửi thông báo.
> Nhánh lỗi: khi không có bằng chứng hoặc đã thử hết 5 lần, với thời gian chờ tăng dần từ 2 giây, báo cáo chuyển sang failed và credit được hoàn đúng một lần nhờ khóa idempotency."

**Nói thật nếu bị hỏi:** lỗi DFID-01 (hoàn tiền bị mất khi nhiều job lỗi cùng lúc) đã sửa trên nhánh nhưng chưa merge vào main.
**Chuyển ý:** giao cho Thanh.

### Slide 12: Class Design
**Người nói:** Thanh · **Thời gian:** 45 giây

> "Mỗi module theo một mẫu: router, controller, service, rồi Prisma. Quy tắc nghiệp vụ nằm trong service; các quy tắc thuần được tách thành file riêng như gap-validation.rules.ts để test đơn vị dễ.
> Sơ đồ là pipeline tạo báo cáo WF-01, mỗi lớp ghi mã BR mà nó hiện thực: reportService kiểm tra hạn mức và trừ credit, creditService trừ và hoàn credit với khóa idempotency, worker thử 5 lần rồi đánh dấu failed."

### Phụ lục A7: Database Design, Conceptual
**Người nói:** Thanh · **Thời gian:** 40 giây

> "Mô hình khái niệm có 41 thực thể, ký pháp crow's foot. Đọc thành câu nghiệp vụ: một khoảng trống giữ các bài báo bằng chứng của nó; một bản nộp có nhiều phiên bản; phiếu của chuyên gia cho một khoảng trống là tùy chọn, quyết định thuộc về nhóm; một đơn thanh toán đã trả chỉ cộng credit một lần."

**Nếu bị hỏi về schema đầy đủ:** mở phụ lục A4.

### Slide 13: Database Design, Logical
**Người nói:** Thanh · **Thời gian:** 45 giây

> "Chúng em chọn bảng sổ credit làm ví dụ vì sai một lần là mất tiền của người dùng. Cột type chỉ nhận charge, refund hoặc reward; amount không được âm; và idempotency_key là UNIQUE, nên dù worker chạy lại, một lần trừ hay hoàn chỉ được ghi một lần. Không chỉ code mà chính cơ sở dữ liệu cũng chặn.
> Tương tự, mã đơn PayOS là UNIQUE và trạng thái review_requests có ràng buộc CHECK."

**Nếu bị hỏi vì sao viết migration bằng tay:** `prisma migrate dev` sẽ xóa các khóa ngoại và chỉ mục mà schema Prisma không mô tả (HNSW, GIN, CHECK).
**Chuyển ý:** giao cho Hoàng.

### Slide 14: Traceability
**Người nói:** Hoàng · **Thời gian:** 45 giây (đọc một hàng từ trái sang phải)

> "Ví dụ hàng đầu: FR-15 tạo báo cáo, màn hình UI-16, hiện thực trong reportService và creditService, lưu ở bảng Report và CreditTransaction, kiểm tra bằng test case TC-F02-01 đến 07, tất cả đều pass. Các hàng khác đi đúng cùng chuỗi đó: yêu cầu, màn hình, lớp, bảng, test."

**Nói thật nếu bị hỏi** (Report 5): 15/22 yêu cầu Must có test case cam kết (68%); 24/24 chuyển trạng thái; business rule có test case cam kết là 10/78 (13%). Ma trận đầy đủ: Report 5 mục 7.
**Chuyển ý:** "Một phần của pipeline khoảng trống là câu hỏi nghiên cứu của nhóm." → giao cho Hòa.

---

## PHẦN 3. RESEARCH (khoảng 3 phút)

### Slide 15 (R1): Research Question
**Người nói:** Hòa · **Thời gian:** 40 giây

> "Câu hỏi nghiên cứu RQ-1: các bước kiểm tra thống kê đặt sau LLM có làm tăng tỉ lệ khoảng trống mà chuyên gia đánh giá là thật hay không.
> Chúng em so sánh ba cấu hình của cùng pipeline: A chỉ có LLM, là baseline; B thêm kiểm định quan sát/kỳ vọng cục bộ; C thêm bước loại bỏ dựa trên OpenAlex, đây là cấu hình đang chạy trong sản phẩm.
> Thước đo là precision của các ứng viên được giữ, kèm khoảng tin cậy bootstrap 95%."

### Slide 16 (R2): Prior Work & Gap
**Người nói:** Hòa · **Thời gian:** 40 giây

> "Các hướng đã có: khám phá dựa trên tài liệu của Swanson, RAG, sinh ý tưởng tối ưu độ mới, và nghiên cứu chuyên gia đánh giá ý tưởng của LLM. Mỗi hướng có điểm mạnh, nhưng chưa hướng nào kiểm tra một khoảng trống có thật sự ít được nghiên cứu bằng cách đối chiếu với số đếm trong kho bài báo. RQ-1 nhắm vào chỗ đó."

**Lưu ý:** mỗi nguồn trên slide phải được một thành viên đã đọc trước buổi bảo vệ.

### Slide 17 (R2a): Theoretical Basis (mới, 08/12)
**Người nói:** Hòa · **Thời gian:** 40 giây

> "Trước khi vào thiết kế thí nghiệm, xin trình bày cơ sở lý luận, lấy từ hai bài báo của nhóm là ESV-Gap và GapCast-6G, cùng các công trình hai bài trích dẫn.
> Thứ nhất, từ Swanson 1986 và các phương pháp dự đoán liên kết: hai khái niệm chưa từng được nghiên cứu cùng nhau là một ứng viên khoảng trống.
> Thứ hai, không thấy bằng chứng không có nghĩa là không có, theo Altman và Bland. Liên kết bị thiếu có thể vì bài chưa được đánh chỉ mục, vì bộ trích xuất bỏ sót (ESV-Gap đo được 22,2% trên 36 quan hệ chuẩn), hoặc vì khác cách gọi tên.
> Thứ ba, khoảng trống đóng lại theo thời gian: GapCast đo được 14 đến 25% cặp khái niệm vắng mặt có từ 3 bài chung trong ba năm sau.
> Thứ tư, khi bằng chứng không đủ thì hệ thống phải từ chối kết luận thay vì đoán."

**Lưu ý:** hai bài đã được nhận đăng, chưa xuất bản: nói "accepted, to appear". Đây là cơ sở lý luận, không phải kết quả RQ-1.

### Slide 18 (R2b): ESV-Gap (mới, 08/12)
**Người nói:** Hòa · **Thời gian:** 40 giây

> "ESV-Gap chỉ giữ một khoảng trống khi kiểm tra chạy xong, không có bài phản bác đã được xác minh, và có ít nhất một bài ủng hộ từ nhóm tác giả khác. Bài phản bác phải có câu trích nguyên văn, vì một bài chỉ nói 'vấn đề này còn khó' là ủng hộ chứ không phải phản bác. Lỗi hệ thống, trích dẫn vòng tròn hay thiếu câu trích thì từ chối kết luận và chuyển cho người: 6 trên 6 kịch bản lỗi. Trên 150 bài về phát hiện xâm nhập IoT, 5 ứng viên thì 3 bị bác, 1 chuyển người xem, 1 giữ lại ở trạng thái còn mở.
> Trong LumiGap, closure check làm đúng nguyên tắc này: một tài liệu có câu trích trả lời câu hỏi là CLOSED, lỗi tìm kiếm hay tài liệu chờ duyệt là ABSTAIN, chỉ có cận sai số đã hiệu chỉnh mới là OPEN_CERTIFIED."

**Nguồn trong code:** `apps/backend/src/modules/gap-closure/closure.rules.ts`, hàm `decideClosure` (main 1f0c0b65).

### Slide 19 (R2c): GapCast (mới, 08/12)
**Người nói:** Hòa · **Thời gian:** 40 giây

> "GapCast dựng bộ dữ liệu 194.221 bài OpenAlex về 6G và IoT với 90 khái niệm. Khoảng trống ở năm T là cặp khái niệm đều có ít nhất 50 bài nhưng chưa có bài chung; nó đóng nếu có từ 3 bài chung trong ba năm sau. 14 đến 25% khoảng trống đóng trong ba năm, và những cặp có đồng xuất hiện kỳ vọng cao nhất lại đóng nhanh nhất: 30% so với 10%. Mô hình logistic đạt AUC trung bình 0,809, so với 0,659 của Adamic–Adar.
> Trong LumiGap, dự báo xu hướng dùng cùng phương pháp (đặc trưng đếm, logistic, kiểm tra ngược tách theo năm có AUC) và hiển thị là 'nên xem trước', không phải khoảng trống."

**Lưu ý:** dự báo của LumiGap là tăng trưởng của chủ đề, không phải việc đóng khoảng trống; chỉ nói "cùng phương pháp". Nguồn trong code: `apps/backend/src/modules/trends/trend.forecast.ts`.

### Slide 20 (R3): Evaluation Design
**Người nói:** Hòa · **Thời gian:** 40 giây (trái sang phải)

> "Danh sách 20 chủ đề ngành máy tính được chốt trước khi sinh ứng viên. Không chia tập vì không tinh chỉnh gì: dùng đúng giá trị đang chạy trong sản phẩm. Ba cấu hình chạy trên cùng chủ đề, cùng model, cùng prompt, cùng bộ bằng chứng; hai người gán nhãn không biết ứng viên đến từ cấu hình nào, và báo cáo hệ số Cohen's kappa. Chỉ giữ một bước kiểm tra nếu precision tăng."

### Slide 21 (R4): Results
**Người nói:** Hòa · **Thời gian:** 30 giây

> "Thí nghiệm này chưa chạy nên chưa có kết quả. Bảng để trống có chủ đích, chúng em không công bố con số nào. Thí nghiệm bắt đầu sau khi thầy hướng dẫn xác nhận thiết kế."

**Phân biệt nếu bị hỏi:** RQ-1 (so sánh A, B, C) chưa chạy. Còn OBJ-01 (báo cáo và khoảng trống có bám bằng chứng) đã đo ngày 08/12 trên lô 20 câu hỏi, sẽ trình bày ở slide 28. Hai việc khác nhau.
**Nếu bị hỏi về rủi ro:** thiếu người gán nhãn thì giảm còn 10 chủ đề; hết quota OpenAlex thì chạy cấu hình C trên ít chủ đề hơn và ghi rõ.

### Slide 22 (R5): Research in the Product
**Người nói:** Hòa · **Thời gian:** 30 giây

> "Trong sản phẩm, pipeline khoảng trống đang chạy cấu hình C. Vì chưa đo RQ-1, chúng em giữ một hàng rào: mọi khoảng trống do AI đề xuất chỉ là ứng viên cho đến khi nhóm gắn bằng chứng đã kiểm, đánh giá khả thi và ghi nhận định Nhóm ủng hộ; ý kiến chuyên gia bên ngoài là tùy chọn. Khi có kết quả, quyết định giữ hay bỏ từng bước sẽ được ghi thành ADR hoặc thay đổi BR-08.
> Bây giờ xin mời hội đồng xem hệ thống chạy thật."

---

## PHẦN 4. DEMO (khoảng 11 phút)

Người dẫn: Hoàng. Người thao tác đổi theo từng workflow. Người dẫn nói, người thao tác chỉ bấm. Thao tác chi tiết theo `DEMO_SCRIPT.md` (P1–P9, đối chiếu main 5d55d104); bản dưới đây là bản rút gọn cho buổi bảo vệ.

**Tài khoản (mỗi actor một cửa sổ hoặc profile trình duyệt):** ① Student, chủ project, ≥150 credit · ② Teammate, thành viên thứ hai của project · ③ Lecturer L, **chưa** xác minh, **không** thuộc project và không làm mentor · ④ Admin · (⑤ Expert đã xác minh, chỉ khi demo phần tùy chọn).

### Slide 23: Demo Plan
**Người nói:** Hoàng · **Thời gian:** 40 giây

> "Phần demo đi theo một dự án duy nhất, từ đầu đến cuối. Kết quả bước trước là đầu vào bước sau: dự báo xu hướng sinh ra câu hỏi Q1 và project; báo cáo cho biết bài nào đáng đọc; khoảng trống được nhóm ủng hộ trở thành câu hỏi Q2 của bản thảo; bản thảo được phản biện bởi chính giảng viên vừa được xác minh, người ở ngoài project.
> Thứ tự là WF-S1, WF-01, WF-02, rồi WF-04 trước WF-03, vì người phản biện phải là giảng viên đã xác minh. Cuối cùng chúng em đi ngược từ bản phản biện về bài báo bằng chứng.
> Mỗi workflow đi luồng chính, rồi chỉ một nhánh ngoại lệ."

### Slide 24: Demo WF-01 (kèm WF-S1 ngay trước)
**Thao tác:** Khoa (tài khoản Student) · **Thời gian:** 1 phút 30 giây WF-S1 + 2 phút 30 giây WF-01

| Bước | Thao tác | Lời nói |
|---|---|---|
| 0 | WF-S1: `/trends`, tab **Dự đoán** → **Vì sao?** → **Phát triển hướng này** → **Gợi ý câu hỏi theo chủ đề** (5 credit) → **Chọn câu hỏi này** (Q1) → **Bắt đầu dự án**, tích thêm 5 bài khởi đầu | "Đây chỉ là chỗ nên xem trước, chưa phải khoảng trống. Từ đây mọi thứ nằm trong project này." |
| 1 | `/reports`: Topic = chủ đề của brief, Research Question = Q1 | "Câu hỏi của báo cáo chính là Q1." |
| 2 | **Review Evidence Pack**, **Add Papers** để chắc 5 bài khởi đầu có trong pack, bỏ một bài lạc đề | "Người dùng quyết định nguồn trước khi trả tiền; xem trước miễn phí." |
| 3 | **Balanced** → **Generate Report · 50 credits**, chỉ số dư giảm 50 | "Chạy ở worker nền; không đủ credit thì chặn trước (BR-03)." |
| 4 | Mở báo cáo, bấm một trích dẫn [n], chỉ nút **Thêm vào dự án** | "Mỗi nhận định bấm được về bài gốc. Bài nào báo cáo dựa nhiều vào thì đưa vào thư viện project." |
| 5 | Mở **Identified Research Gaps** | "Đây chỉ là giả thuyết từ vài bài; WF-02 sẽ đánh giá." |
| 6 | Ngoại lệ: chạy lại đúng báo cáo đó → trúng cache → **Credit activity → Refunds** có dòng +50 | "Trúng cache hoặc lỗi thì hoàn đúng một lần (BR-04, BR-07)." |

**Không** dùng câu hỏi không có dữ liệu để demo `failed`: UAT DS-01b vẫn ra 8/8 bài.
**Nếu bị hỏi:** báo cáo tạo từ `/reports` chưa tự gắn vào project (web chưa gửi `projectId`); nó nối với project qua các bài đưa vào thư viện.
**Minh chứng cần chỉ:** mã báo cáo, dòng trừ và dòng hoàn trong sổ credit, test case TC-F02-01..07.
**Dự phòng:** LLM chậm thì mở báo cáo `ready` đã chạy lúc tổng duyệt.

### Slide 25: Demo WF-02
**Thao tác:** Hòa (Student; Teammate ở bước 4) · **Thời gian:** 3 phút

| Bước | Thao tác | Lời nói |
|---|---|---|
| 1 | Project → tab **Khoảng trống nghiên cứu** → bước **Bằng chứng**, chỉ **Tiến độ bằng chứng** | "Chỉ trích xuất đã kiểm chứng mới được dùng để ủng hộ một khoảng trống." |
| 2 | Bước **Tìm khoảng trống** → chọn các bài INCLUDED → **Phân tích N bài báo đã duyệt** (30 credit) | "Phân tích chạy trên bài nhóm đã đọc và sàng lọc. Đây là cấu hình C trong câu hỏi nghiên cứu." |
| 3 | Mở ứng viên G1 (**Mới đề xuất**), tab **Tổng quan** | "Có cả bằng chứng ủng hộ, bằng chứng trái chiều và kiểm trên toàn OpenAlex." |
| 4 | **Liên kết bằng chứng ủng hộ** (trích xuất đã duyệt) → **Đánh giá khả thi** → **Khả thi**; Teammate thêm đánh giá của mình | "Một khoảng trống có thật vẫn vô ích nếu nhóm không đủ kiến thức hay thời gian." |
| 5 | **Ghi nhận định của nhóm** → **Nhóm ủng hộ**, ghi lý do → lưu | "Quyết định thuộc về nhóm, có lý do và có lịch sử." |
| 6 | **Phát triển câu hỏi nghiên cứu** → **Thêm câu hỏi vào kế hoạch** (Q2) | "Chưa được nhóm ủng hộ thì không thêm được câu hỏi." |

**Ngoại lệ (chọn một):** đánh giá **Chưa khả thi** → không ghi được Nhóm ủng hộ; hoặc closure check kết luận `CLOSED` → bị chặn.
**Tùy chọn:** Closure check (10 credit): `OPEN_CERTIFIED` / `CLOSED` / `ABSTAIN`. Ý kiến chuyên gia bên ngoài (**Request expert validation**) chỉ tham khảo, không chặn quyết định của nhóm.
**Nếu bị hỏi "sao không cần chuyên gia?":** nhóm quyết định dựa trên bằng chứng đã đối chiếu nguồn; chuyên gia là giảng viên đã xác minh ở ngoài project, góp ý tùy chọn; closure check là kiểm tra độc lập với tài liệu.
**Minh chứng:** mã gap, trạng thái `TEAM_SUPPORTED`, lịch sử ở tab **Trao đổi & lịch sử**.
**Chuyển ý:** "Đề tài đã có câu hỏi Q2. Bản thảo cần một giảng viên phản biện, và giảng viên đó phải được xác minh trước."

### Slide 26: Demo WF-04
**Thao tác:** Anh (Lecturer L, rồi Admin) · **Thời gian:** 1 phút 30 giây

| Bước | Thao tác | Lời nói |
|---|---|---|
| 1 | L mở `/reviews` | "L chưa thể phản biện (OBJ-03)." |
| 2 | L nộp minh chứng vị trí (1–6 file PDF), trạng thái PENDING | "Minh chứng chỉ người nộp và admin xem được." |
| 3 | Ngoại lệ: gửi thêm một yêu cầu | "Mỗi người chỉ có một yêu cầu đang chờ; hệ thống từ chối theo BR-13." |
| 4 | Chuyển sang Admin, duyệt theo checklist, chọn **Approve** (VERIFIED) | |
| 5 | Quay lại L, mở thông báo đã duyệt, vào được `/reviews` | "Từ lúc này L mới được phản biện." |

**Dự phòng khi thiếu thời gian:** dùng tài khoản giảng viên đã VERIFIED sẵn (vẫn phải ở ngoài project), chỉ trình bày nhanh màn hình duyệt.

### Slide 27: Demo WF-03
**Thao tác:** Thanh (Author = Student, rồi Lecturer L) · **Thời gian:** 3 phút

| Bước | Thao tác | Lời nói |
|---|---|---|
| 1 | Đoạn nối: mở bản thảo M1 trong project, panel nghiên cứu hiện Q2, G1 và bài đã chọn; **Cite literature** chèn một bài bằng chứng của G1 | "Báo cáo, khoảng trống, bằng chứng và bản thảo nằm trong cùng một project, không phải bốn công cụ." |
| 2 | `/submissions/new` → chọn project, chọn M1 → gửi; gửi yêu cầu phản biện với rubric v1.0 → **Search qualified reviewers** → chọn L | "L chỉ tìm thấy được vì đã xác minh (BR-12); thành viên project không chọn được." |
| 3 | L nhận phản biện; đặt hai màn hình cạnh nhau | "Người phản biện không thấy tên và đơn vị của tác giả: phản biện mù (OBJ-02)." |
| 4 | L chấm theo rubric, thêm góp ý Major revision, gửi; tác giả gửi phiên bản mới | "Phiên bản mới được tạo, vòng cũ vẫn giữ nguyên." |
| 5 | Ngoại lệ: L thử sửa vòng đã gửi | Hệ thống báo "Submitted responses are immutable". |
| 6 | Đi ngược: v2 → submission → project → tab **Khoảng trống nghiên cứu** → Q2 → G1 (Nhóm ủng hộ, lý do, đánh giá khả thi) → bằng chứng → trang bài báo; mở **Credit activity** | "Con đường từ bài báo nguồn đến kết quả phản biện được giữ trong một hệ thống. Đó là lời giải cho PB-01." |

**Compile:** PR #211 (08/12/2026) đã thêm trình biên dịch LaTeX (`manuscript-compiler`) vào docker-compose của VPS. Chỉ bấm compile nếu đã compile thành công trên production lúc tổng duyệt **[CHƯA RÕ: chưa kiểm trên production]**.
**Lưu ý:** mentor chỉ góp ý nội bộ, không phản biện ẩn danh; hệ thống chặn thành viên project ("Project contributors cannot review this artifact").
**Nếu còn thời gian:** WF-S2 nạp credit PayOS (webhook gửi trùng chỉ cộng một lần, BR-16), hoặc mở cùng project trên app Flutter.
**Chuyển ý:** "Phần cuối: chúng em chứng minh được gì."

---

## PHẦN 5. PROOF (khoảng 3,5 phút)

### Slide 28: Testing
**Người nói:** Hoàng · **Thời gian:** 1 phút (đọc theo từng mức test, theo đúng số trên slide)

> "Ở mức unit, 127 trên 127 test case cam kết pass; toàn bộ bộ test backend 3.306 pass, web 2.917 trên 2.918.
> Integration với PostgreSQL thật: 168 trên 168.
> Theo bộ test case cam kết: 139 case, 129 pass, tức 92,8%; 1 fail là lỗi DFID-02, PDF lớn trả lỗi 500; 9 case còn chờ chạy.
> Test đầu cuối: 2 trên 5 workflow đã pass trên production, là WF-01 và luồng nạp credit; 3 workflow chưa chạy. UAT theo kịch bản demo: 2 trên 10 pass, 2 chạy một phần, 6 chưa chạy, vì chưa có môi trường staging.
> Lỗi còn mở: DFID-01 mức Critical đã sửa trên nhánh nhưng chưa merge, và DFID-02 mức Major."

**Nếu bị hỏi chi tiết ngưỡng:** mở phụ lục A3 (hai ngưỡng chưa đạt: test chạy tự động trong CI và kịch bản demo).
**Chuyển ý:** giao cho Hòa.

### Slide 29: Achievements
**Người nói:** Hòa · **Thời gian:** 1 phút

Số liệu OBJ-01 ngày 08/12/2026 (Report 1 mục 6, Report 7 mục VIII.1):

| Objective | Target | Kết quả |
|---|---|---|
| OBJ-01 | ≥70% nhận định có trích dẫn và ≥70% khoảng trống có bài nguồn | 144/144 đoạn có trích dẫn (100%); 52/52 khoảng trống có bài nguồn (100%); 28/52 (53,8%) có bài có thể phản bác. Đạt hai tỷ lệ tự động; phần kiểm tay chưa làm |

> "So với cam kết: OBJ-01, báo cáo và khoảng trống bám bằng chứng, đã đo trên lô 20 câu hỏi chạy trên production ngày 08/12. 144 trên 144 đoạn văn có trích dẫn và 52 trên 52 khoảng trống có bài nguồn, vượt ngưỡng 70%. Phần kiểm tay xem bài được trích có thật sự ủng hộ nhận định hay không thì chưa làm.
> OBJ-02 phản biện mù và OBJ-03 chỉ giảng viên đã xác minh mới được phản biện: đạt ở mức integration, nhưng test đầu cuối chưa đủ nên chúng em ghi là đạt một phần.
> OBJ-04: webhook PayOS gửi trùng chỉ cộng credit một lần, nhưng còn hai lỗi mở nên cũng đạt một phần.
> Sản phẩm đang chạy thật tại lumigap.io.vn."

**Nếu bị hỏi ngưỡng 70% lấy từ đâu:** đó là ngưỡng hệ thống đang dùng trong bước tự đánh giá chất lượng báo cáo (`evaluation.service.ts`). Nhóm chốt dùng ngưỡng này cho OBJ-01 ngày 08/12.
**Nếu bị hỏi cách đếm:** đếm theo đúng quy tắc của hàm `citationCoverage` trong code (đoạn từ 40 ký tự, có ít nhất một [n]); số liệu chi tiết trong `docs/reports/evidence/obj01_ui_measurement.md`.

### Slide 30: Limitations & Next Steps
**Người nói:** Hòa · **Thời gian:** 1 phút

> "Chúng em nêu giới hạn trước, kèm tác động và bước tiếp theo.
> Quan trọng nhất là DFID-01: khi nhiều job AI lỗi cùng lúc, người dùng có thể mất credit; bản sửa đã có trên nhánh và phải merge trước khi phát hành.
> Thứ hai, chưa có staging, nên chưa đo được test đầu cuối, độ trễ NFR-08, và chưa có buổi kiểm chứng với người dùng thật.
> Thứ ba, thí nghiệm RQ-1 và các ngưỡng AI-01 đến AI-06 chưa đo, và phần kiểm tay của OBJ-01 chưa làm; thí nghiệm sẽ chạy sau khi thầy hướng dẫn xác nhận.
> Cuối cùng, PDF từ 10 đến 50 MiB đang lỗi 500; cần chỉnh ràng buộc trong cơ sở dữ liệu cho khớp với giới hạn upload."

### Slide 31: Conclusion
**Người nói:** Hòa · **Thời gian:** 30 giây

> "Tóm lại, ba điều chúng em mong hội đồng nhớ: vấn đề rời rạc được giải bằng cách liên kết các chặng trong một hệ thống; sản phẩm chạy thật trên web và mobile, và hội đồng vừa xem bốn workflow chạy trực tiếp; kết quả kiểm thử đã đo, 129 trên 139 test case pass, còn thí nghiệm nghiên cứu là bước tiếp theo.
> Chúng em xin cảm ơn thầy cô và rất mong nhận được câu hỏi."

Để slide này trên màn hình trong phần hỏi đáp.

---

## PHỤ LỤC (chỉ mở khi được hỏi)

Trong chế độ trình chiếu: gõ số slide rồi Enter để nhảy thẳng tới slide.

| Slide | Mở khi hỏi về | Người trả lời | Ý chính |
|---|---|---|---|
| 32 (A1) Deployment | Chỗ chạy từng phần, cổng, giao thức | Thanh | Một máy ảo Azure Ubuntu 24.04; chỉ Caddy mở 80/443 với chứng chỉ Let's Encrypt; container khác nằm trong mạng Docker; GitHub Actions typecheck rồi deploy và kiểm /ready; backup database hằng ngày bằng pg_dump, giữ 7 bản |
| 33 (A2) Use cases | Phạm vi, actor, include/extend | Hoàng | Trái: báo cáo, khoảng trống, AI review (WF-01, WF-02). Phải: nộp bài và phản biện (WF-03). Report 3 có 75 use case |
| 34 (A3) Test runs | Ngưỡng Hội đồng 1.1, một lần chạy, một case fail | Hoàng | 2 ngưỡng chưa đạt: test tự động trong CI (CI chưa bật REPORT5_INTEGRATION=1) và kịch bản demo (chưa có staging); tỷ lệ use case hoàn thành vẫn TBD |
| 35 (A4) Schema | Một bảng, khóa, chỉ mục, ràng buộc | Thanh | ERD logic 47 bảng đo từ PostgreSQL 16; migration SQL viết tay |
| 36 (A5) Research | Cách chạy RQ-1, vì sao chưa có kết quả | Hòa | Ba cấu hình chạy cùng đầu vào, hai người gán nhãn mù, precision có khoảng tin cậy bootstrap; chưa chạy |

## Câu hỏi dự kiến và câu trả lời (theo số liệu trong report)

| Câu hỏi | Trả lời ngắn | Nguồn |
|---|---|---|
| Nhóm có review code không? | Ai làm người đó tự kiểm và merge khi CI xanh. 0/199 PR có review trên GitHub nên QO-02 không đạt; bước tiếp theo là bật bắt buộc review trong branch protection | Report 2 mục 1, 7; Report 7 |
| OBJ-01 và RQ-1 khác nhau thế nào? | OBJ-01 đo đầu ra có bám bằng chứng không (đã đo, đạt). RQ-1 so sánh ba cấu hình pipeline khoảng trống bằng đánh giá chuyên gia (chưa chạy) | Report 1 mục 6; Research Component |
| Vì sao tỷ lệ khoảng trống có bài phản bác chỉ 53,8%? | Chỉ số này không có target; hệ thống chỉ gắn bài phản bác khi tìm được bài liên quan trong kho. Đây là số báo cáo, không phải tiêu chí đạt | Report 1 mục 6 |
| Dùng AI thế nào khi làm đồ án? | ChatGPT và Claude để soạn code, test, tài liệu; người làm tự kiểm, số liệu lấy từ công cụ chứ không lấy từ AI; danh sách việc không dùng AI ở Report 2 mục 8 | Report 2 mục 8 |
| Ước lượng công sức? | Baseline 284 MD so với năng lực 300 MD; các tính năng thêm sau baseline ước lượng lại từ số ngày commit, 183 MD, vượt năng lực, đã ghi là chênh lệch | Report 2 mục 2 |
| Bản mobile có APK không? | Chưa phát hành bản build; mã nguồn Flutter trong repo | Report 1 mục 7 |
