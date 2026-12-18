# LumiGap — Bộ workflow chốt và kịch bản demo khép kín (đề xuất)

Trạng thái: **đề xuất, chờ nhóm duyệt** (câu Q-A trong `WORKFLOWS.md` §7). File này chỉ thay bộ WF lõi trong
`WORKFLOWS.md` và `DEMO_FLOWS.md` sau khi nhóm đồng ý.

Nguồn, xếp theo độ tin cậy:

1. Code trên `origin/main` aafcbe1a (07/12/2026). Mọi rule và thông báo trích dưới đây cũng có trên main 63a7ea51, là
   bản production https://lumigap.io.vn đang chạy (kiểm tra bằng `git grep` ngày 07/12/2026). Bốn commit sau 63a7ea51
   không có migration mới. Chúng chỉ đổi phần sàng lọc lại, công cụ liêm chính khi phản biện và một ít chi tiết hướng dẫn.
2. Report 1 (PB01..PB03), Report 3 (mã FR, BR theo bản build ngày 07/12/2026).
3. Bộ slide "Workflow là gì":
   - 7 thành phần, 5 câu kiểm tra.
   - 2–4 WF lõi, mỗi WF 3–7 bước.
   - Tách luồng có hơn một kết quả nghiệp vụ (slide W08).
4. Kịch bản demo của nhóm:
   - `demo-flow-nguyendinhthanhh.md`: tên nút, đường dẫn màn hình.
   - `DEMO_FLOWS.md`: viết theo main 50c85b97.
   - Tên nút trong file này lấy từ kịch bản của Thanh, trưởng nhóm tài liệu **chưa** kiểm tra lại.

Ký hiệu: **[CHƯA RÕ]** chưa xác nhận được trong code hoặc production; **[CẦN SỐ LIỆU: …]** còn thiếu số liệu hoặc màn hình.

---

## 0. Bản chốt theo yêu cầu của trường

Quy tắc của trường (bộ slide "Workflow là gì", W05, W08, W10, W14):
- 2–4 WF lõi.
- Mỗi WF 3–7 bước, mỗi bước một actor, gắn một pain point.
- Tên theo mẫu động từ + đối tượng nghiệp vụ.
- Đủ 7 thành phần, có ít nhất một exception, điểm quyết định ghi mã BR.
- Postcondition khớp state machine.
- Mỗi nhánh rẽ có test case.
- WF trong demo trùng WF đã thiết kế.

### 0.1 Bốn WF lõi

| Mã | Tên | Actor | Trigger | Kết quả (postcondition) | Số bước | BR ở điểm quyết định | Pain point |
|---|---|---|---|---|---|---|---|
| WF-01 | Sàng lọc một bài báo bằng hai đánh giá độc lập | A, B, (người phân xử), Hệ thống | Người đánh giá nhận lượt sàng lọc | Bài `INCLUDED` / `EXCLUDED`, lưu đủ hai phiếu và thảo luận | 6 | BR18, BR65, BR66 | PB02 |
| WF-02 | Chọn khoảng trống nghiên cứu làm câu hỏi của dự án | A, B, Hệ thống | Nhóm chạy phân tích gap trên bài INCLUDED | Gap `TEAM_SUPPORTED`, câu hỏi nằm trong Research Plan | 5 | BR03, BR08, BR27; rule "phải có nhóm ủng hộ mới rút câu hỏi" **chưa có mã BR** | PB02 |
| WF-03 | Sửa bản thảo qua góp ý của cố vấn theo phiên bản | A, C, Hệ thống | A gửi mục bản thảo v1 cho cố vấn | Góp ý vòng 1 gắn v1, v2 được gửi lại | 5 | BR49, BR52, BR80 | PB03 |
| WF-04 | Xác nhận đóng góp tác giả trên một phiên bản bản thảo | A, B, Hệ thống | A mở attribution check trên snapshot cuối | Attribution `VERIFIED`, snapshot khóa, xuất được CRediT | 5 | BR20 | PB03 |

PB01 (công cụ rời rạc) được trả lời bằng cả chuỗi: bốn WF chạy trên một dự án, kết quả WF trước là đầu vào WF sau.

### 0.2 Luồng không phải WF lõi (có đặc tả ngắn, xuất hiện trong demo dưới dạng điều kiện trước hoặc đoạn nối)

| Mã | Tên | Vai trò trong demo |
|---|---|---|
| P0 | Xác minh vị trí giảng viên | Điều kiện trước: C, D, E đã được Admin duyệt |
| S1 | Lập nhóm dự án | Điều kiện trước của WF-01 |
| S2 | Mời cố vấn hướng dẫn dự án | Điều kiện trước của WF-03 (tối đa 2 cố vấn, BR47) |
| S3 | Giao và nghiệm thu công việc của cố vấn | Đoạn nối: cố vấn giao việc sàng lọc, mở đầu WF-01 |
| S4 | Thẩm định khoảng trống bởi chuyên gia bên ngoài | Tùy chọn sau WF-02: chủ dự án gửi gap vào hàng chờ chung, đủ 2 chuyên gia ngoài dự án chọn Validate thì `VALIDATED` (BR09). Không chặn bước nào |
| B1 | Kết thúc cộng tác với một thành viên | Chỉ dùng khi hội đồng hỏi (BR90) |

Không phải workflow (theo W06): tìm kiếm bài báo, xem xu hướng, đăng nhập, trình soạn thảo, trợ lý AI, trang admin.

### 0.3 Gắn vào 3 slide demo

| Slide demo | Nội dung | Tài khoản |
|---|---|---|
| Demo 1 | WF-01 → WF-02 (S4 nếu còn thời gian) | A, B (D, E cho S4) |
| Demo 2 | WF-03, mở đầu bằng S2 | A, C |
| Demo 3 | WF-04 và truy vết ngược toàn chuỗi | A, B |

### 0.4 Tự chấm theo checklist W14

| Mục W14 | WF-01 | WF-02 | WF-03 | WF-04 |
|---|---|---|---|---|
| 5/5 câu kiểm tra | ✔ | ✔ | ✔ | ✔ |
| Gắn một pain point | PB02 | PB02 | PB03 | PB03 |
| Tên động từ + đối tượng | ✔ | ✔ | ✔ | ✔ |
| 7 thành phần, có exception | ✔ | ✔ | ✔ | ✔ |
| Điểm quyết định ghi mã BR | ✔ | Thiếu 1 mã BR | ✔ | ✔ |
| Postcondition khớp state machine | ✔ (`ScreeningOutcome`) | ✔ (`GapAssessment`) | ✔ (`ReviewRequestStatus`) | ✔ (`ManuscriptAttributionStatus`) |
| Mỗi nhánh có test case | **Chưa**: thiếu mã TC trong Report 5 | **Chưa** | **Chưa** | **Chưa** |
| Demo trùng WF đã thiết kế | ✔ nếu dùng kịch bản §6 | ✔ | ✔ | ✔ |

Còn phải làm trước khi nộp:
1. Nhóm duyệt bộ WF này (thay bộ WF01..WF04 cũ trong Report 1 §5 và Report 3 §4.1).
2. Thêm mã BR cho rule "chỉ gap được nhóm ủng hộ mới rút được câu hỏi nghiên cứu" và các rule của S3 vào Report 3.
3. Viết test case trong Report 5 cho mỗi nhánh của bốn WF.
4. Vẽ bốn activity diagram có swimlane và bốn state machine.
5. Chạy thử toàn bộ kịch bản trên production bằng 6 tài khoản.

---

## 1. Quyết định

Toàn bộ vòng đời nghiên cứu là **luồng nghiệp vụ tổng thể** (Report 3 §4.1, slide 07): tạo dự án → mời cố vấn →
sàng lọc → tìm gap → viết bài → cố vấn góp ý → các phiên bản → ghi nhận đóng góp. Luồng này có khoảng 12 bước và nhiều
kết quả nghiệp vụ. Theo slide W08 nó quá lớn để là một workflow, nên được tách theo kết quả:

| Mã | Workflow (động từ + đối tượng nghiệp vụ) | Kết quả nghiệp vụ | Pain point | Loại |
|---|---|---|---|---|
| **WF-01** | Sàng lọc một bài báo bằng hai đánh giá độc lập | Bài `INCLUDED` hoặc `EXCLUDED`, giữ cả hai phiếu và phần thảo luận | PB02 | Lõi |
| **WF-02** | Chọn khoảng trống nghiên cứu làm câu hỏi của dự án | Gap được nhóm đánh giá là có cơ sở (`TEAM_SUPPORTED`) và thành câu hỏi trong Research Plan | PB02 | Lõi |
| **WF-03** | Sửa bản thảo qua góp ý của cố vấn theo phiên bản | Vòng góp ý trên v1 khép lại, nhóm gửi lại v2, góp ý cũ vẫn gắn với v1 | PB03 | Lõi |
| **WF-04** | Xác nhận đóng góp tác giả trên một phiên bản bản thảo | Attribution check `VERIFIED` trên snapshot đã khóa; xuất được bản CRediT | PB03 | Lõi |
| S1 | Lập nhóm dự án | Thành viên B `ACTIVE` qua lời mời đã chấp nhận | – | Hỗ trợ |
| S2 | Mời cố vấn hướng dẫn dự án | Quan hệ cố vấn `ACTIVE`, phạm vi truy cập do chủ dự án duyệt | PB03 | Hỗ trợ |
| S3 | Giao và nghiệm thu công việc của cố vấn | Đề xuất của cố vấn được tiếp nhận thành task; cố vấn xác nhận kết quả | PB03 | Hỗ trợ |
| S4 | Thẩm định khoảng trống bởi chuyên gia bên ngoài | Gap `VALIDATED` khi đủ 2 chuyên gia không dính tới dự án cùng chọn Validate | PB02 | Hỗ trợ, demo ngay sau WF-02 |
| P0 | Xác minh vị trí giảng viên (WF-04 cũ) | Giảng viên `VERIFIED`, có quyền hướng dẫn, phản biện và GAP_VALIDATION | PB03 | Điều kiện trước (làm sẵn, trình bày 30 giây) |
| B1 | Kết thúc cộng tác với một thành viên | Thành viên `REMOVED`, mất quyền truy cập, công việc đã xong vẫn được giữ | PB03 | Dự phòng cho phần hỏi đáp |

Vì sao chọn bốn WF này làm lõi:
- PB01 được trả lời bằng chính chuỗi demo: kết quả của WF trước là đầu vào của WF sau, trong cùng một dự án (§3).
- PB02 và PB03 mỗi pain point có hai WF.
- Report 1 mô tả PB03 là "vị trí giảng viên và năng lực phản biện không được xác minh, quyết định phản biện và đóng góp
  không truy vết được". Vì vậy WF-03 (góp ý có lịch sử) và WF-04 (đóng góp có ghi nhận) đều trả lời PB03.

Những gì rời khỏi bộ lõi:
- **Báo cáo có trích dẫn (WF-01 cũ):** chuyển thành bước Explore hoặc dự phòng khi được hỏi.
- **Xác minh giảng viên (WF-04 cũ):** thành điều kiện trước P0.
- **Phản biện ẩn danh (WF-03 cũ):** thay bằng góp ý của cố vấn, vì câu chuyện người dùng là "gửi giảng viên feedback,
  đánh giá các version". Phản biện độc lập vẫn nằm trong Report 3 (FR49, FR50), làm luồng phụ.

### 1.0 Gap được đánh giá ở hai lớp, do hai nhóm người khác nhau

| | Lớp 1: nhóm tự đánh giá (WF-02) | Lớp 2: chuyên gia bên ngoài thẩm định (S4) |
|---|---|---|
| Ai làm | Chủ dự án và thành viên đang hoạt động | Tài khoản có quyền `GAP_VALIDATION` (giảng viên đã xác minh được cấp tự động), **không** dính tới dự án |
| Làm gì | Liên kết bằng chứng đã duyệt, chấm khả thi, ghi kết luận | Đọc hồ sơ gap và chọn Validate, Challenge, Request evidence, Suggest evidence, Refine scope hoặc Reject |
| Bắt đầu thế nào | Nhóm tự làm trong dự án | Chủ dự án gửi yêu cầu thẩm định; gap vào **hàng chờ chung**, chuyên gia tự chọn. Không mời đích danh |
| Kết quả | `TEAM_SUPPORTED` | `VALIDATED` khi đủ 2 người chọn Validate và không ai phản đối |
| Có chặn bước sau không | **Có**: chỉ gap `TEAM_SUPPORTED` mới rút được câu hỏi vào Research Plan | **Không**: `VALIDATED` chỉ là dấu chất lượng, không mở hay chặn chức năng nào |

Giảng viên **được mời vào dự án** chính là **cố vấn** (S2), không phải chuyên gia thẩm định:

| | Cố vấn (được mời vào dự án) | Chuyên gia thẩm định (ngoài dự án) |
|---|---|---|
| Vào bằng cách nào | Chủ dự án gửi lời mời, giảng viên chấp nhận (S2) | Không ai mời; tự thấy gap trong hàng chờ khi chủ dự án gửi thẩm định |
| Số lượng | Tối đa **2** mỗi dự án, đếm cả lời mời đang chờ (`maxActiveMentors: 2`, `mentorship-positions.ts`; BR47); tối thiểu không bắt buộc | Không giới hạn số người thấy; cần **2** người đồng ý để `VALIDATED` (`GAP_VALIDATION_QUORUM` mặc định 2) |
| Được làm gì với gap | Xem gap được chia sẻ và để lại góp ý (`MENTOR_GUIDANCE`); **không** được thẩm định, không được ghi đánh giá nhóm | Thẩm định; không thấy dữ liệu khác của dự án |
| Vì sao | Code loại chủ dự án, thành viên đang hoặc đã rời, cố vấn đang hoặc đã hướng dẫn khỏi thẩm định ("Current and former project participants cannot provide external validation", `reviewerProjectConflicts`) | Ý nghĩa nghiệp vụ: thẩm định phải do người không có lợi ích trong dự án |

### 1.1 Lọc theo 5 câu kiểm tra

| Workflow | Q1 trigger | Q2 giá trị | Q3 đổi trạng thái | Q4 rẽ nhánh theo rule / ngoại lệ | Q5 nói bằng ngôn ngữ nghiệp vụ |
|---|---|---|---|---|---|
| WF-01 | Người đánh giá nhận một lượt sàng lọc | Quyết định về bài báo do hai người đưa ra độc lập | Vòng sàng lọc → `INCLUDED` / `EXCLUDED`; `ProjectPaper.screeningStatus` | Bất đồng → thảo luận; không thống nhất → phân xử hoặc đóng vòng chưa giải quyết (BR18, BR65, BR66) | ✔ |
| WF-02 | Nhóm chạy phân tích gap trên bài INCLUDED | Câu hỏi nghiên cứu có căn cứ trong Research Plan | Đánh giá nhóm `PROPOSED → TEAM_SUPPORTED`; Research Plan thêm câu hỏi | Thiếu bằng chứng ủng hộ, chưa chấm khả thi, gap đã `CLOSED` thì không ghi được "có cơ sở" và không rút được câu hỏi (BR08, BR26) | ✔ |
| S4 | Chủ dự án gửi gap đi thẩm định | Gap được chuyên gia độc lập thẩm định | `CANDIDATE → UNDER_VALIDATION → VALIDATED` | Chủ gap không được tự thẩm định; người trong dự án không thấy gap; cần đủ 2 người (BR09) | ✔ |
| WF-03 | Chủ dự án gửi bản trích hoặc PDF đầy đủ cho cố vấn | Góp ý gắn với đúng một phiên bản | Review request `ACCEPTED → IN_REVIEW → REVISION_REQUESTED → RESUBMITTED` | Bản trích chỉ nhận góp ý, duyệt nội bộ cần bản đầy đủ và mẫu đánh giá (BR80); vòng đã nộp không sửa được (BR52) | ✔ |
| WF-04 | Chủ dự án mở attribution check trên một snapshot đã lưu | Các tác giả xác nhận ai làm gì | `PENDING_CONFIRMATION → VERIFIED` (hoặc `DISPUTED`); snapshot bị khóa | Chỉ người có tên mới được quyết định; chặn xuất khi còn tranh chấp hoặc thiếu xác nhận; snapshot đã khóa thì chỉ đọc (BR20) | ✔ |

---

## 2. Tài khoản và vai trò

Sáu tài khoản, mỗi tài khoản một hồ sơ trình duyệt. Code có rule xung đột lợi ích quyết định ai được đóng vai nào, nên
không gộp các giảng viên vào ít tài khoản hơn được.

| Tài khoản | Vai trò hệ thống / học thuật | Đóng vai | Vì sao phải tách tài khoản (rule trong code) |
|---|---|---|---|
| **Admin** | ADMIN | Duyệt minh chứng giảng viên (P0) | Chỉ quản trị viên được duyệt xác minh (BR13, FR45) |
| **A** | USER, sinh viên | Chủ dự án: mời thành viên, sàng lọc, gửi cố vấn, mở attribution | Chủ gap không được tự bỏ phiếu; chủ dự án không bị xóa khi chưa chuyển quyền sở hữu (BR90) |
| **B** | USER, sinh viên | Thành viên: sàng lọc, làm task của cố vấn, cùng viết, xác nhận đóng góp | Cần hai người sàng lọc *độc lập*: "Chọn hai reviewer độc lập hoặc cấu hình rõ ngoại lệ một reviewer" |
| **C** | USER, giảng viên đã xác minh | Cố vấn của dự án | "Project members cannot also become the project's academic mentor" (BR45); cố vấn không được xác nhận gap của dự án mình |
| **D** | USER, giảng viên đã xác minh | Chuyên gia thẩm định gap thứ nhất (S4) | Chuyên gia là chủ, từng là thành viên, hoặc đang/từng là cố vấn của dự án sẽ không thấy gap của dự án đó (FR20 AC20.4) |
| **E** | USER, giảng viên đã xác minh | Chuyên gia thẩm định gap thứ hai (S4) | Quorum là 2 chuyên gia khác nhau (`GAP_VALIDATION_QUORUM` mặc định 2, BR09) |

Từ main 63a7ea51, giảng viên đã xác minh (C, D, E) tự động có quyền `GAP_VALIDATION` (FR20). Production hiện đã có một
tài khoản giảng viên đã xác minh (xác minh ngày 07/12/2026). **[CẦN SỐ LIỆU: thêm hai tài khoản giảng viên đã xác minh
cho D và E, nhóm tự tạo và duyệt qua /admin/academic-verifications]**.

---

## 3. Chuỗi khép kín: một dự án, kết quả bước trước là đầu vào bước sau

```
P0 Admin xác minh C, D, E
        │
S1 A tạo dự án, mời B ──► B ACTIVE
        │
S2 A mời C làm cố vấn ──► quan hệ ACTIVE (C chỉ thấy phần A đã duyệt)
        │
S3 C đề xuất "Sàng lọc các bài ứng viên về <chủ đề>" ──► A tiếp nhận thành task cho B
        │
WF-01 A và B sàng lọc độc lập ──► bài INCLUDED              (B gửi kết quả, C xác nhận: S3 khép lại)
        │   phân tích gap chỉ đọc các bài INCLUDED của dự án (gaps.service.ts)
WF-02 Nhóm chạy phân tích gap, ghi "có cơ sở", rút câu hỏi ──► câu hỏi trong Research Plan
        │
S4 A gửi thẩm định ──► D và E (ngoài dự án) chọn Validate ──► gap VALIDATED
        │
(nối) A và B cùng viết bản thảo từ câu hỏi nghiên cứu (trình soạn thảo Yjs, không phải workflow)
        │
WF-03 A gửi mục Phương pháp của v1 cho C ──► C yêu cầu gửi lại ──► A gửi v2
        │
WF-04 A lưu snapshot cuối, mở attribution ──► A và B xác nhận ──► VERIFIED, snapshot bị khóa
        │
Truy vết chốt: snapshot → góp ý v1/v2 → câu hỏi → gap kèm đánh giá nhóm và 2 phiếu → bài đã sàng lọc kèm 2 phiếu → task
```

---

## 4. Đặc tả các WF lõi

### WF-01 Sàng lọc một bài báo bằng hai đánh giá độc lập

| Thành phần | Nội dung |
|---|---|
| Actor | A, B (người đánh giá); C hoặc một thành viên đang hoạt động khác làm người phân xử (nhánh tùy chọn); Hệ thống |
| Trigger | Một người đánh giá nhận lượt sàng lọc cho một bài trong hàng đợi đánh giá của dự án |
| Điều kiện trước | Dự án ở chế độ sàng lọc độc lập, hai người đánh giá, một giai đoạn; bài trong hàng đợi còn đủ hai lượt; A và B là thành viên ACTIVE |
| Các bước | 1. A nhận lượt và gửi "Phù hợp" kèm lý do. 2. B nhận lượt trên cùng bài, B không thấy phiếu của A. 3. B gửi "Không phù hợp" kèm tiêu chí loại và lý do. 4. Đủ hai phiếu → vòng được mở mù và hiện bất đồng. 5. A và B thảo luận; B tự cập nhật phiếu của mình kèm lý do cập nhật. 6. Hai phiếu thống nhất → bài `INCLUDED`, lịch sử giữ cả hai phiếu đầu và lần cập nhật. |
| Điểm quyết định | Hai phiếu có thống nhất không? (BR18, BR65) · Phiếu loại phải có tiêu chí của vòng ("Lý do loại phải thuộc tiêu chí đã lưu của vòng") · Không thống nhất → người phân xử hoặc đóng vòng chưa giải quyết (BR66) |
| Ngoại lệ | Gửi phiếu khi chưa nhận lượt: "Cần nhận lượt đánh giá trước khi gửi phiếu độc lập" · Gửi phiếu lần hai: "Bạn đã gửi phiếu cho vòng này" · Phân xử chỉ có hai kết quả: "Phân xử chỉ có hai kết quả: Qua vòng hoặc Loại theo tiêu chí"; người phân xử không được là người đánh giá của vòng · Đóng vòng chưa giải quyết cần cả hai người đánh giá xác nhận (BR66) |
| Kết quả | `ProjectPaper.screeningStatus = INCLUDED`; lịch sử có hai phiếu, phần thảo luận và lần cập nhật của B |
| Truy vết | FR23, FR54 · BR18, BR65, BR66 · UI `/projects/:id?tab=papers&view=queue`, `view=my-work` · `screening.service.ts`, `screening-slots.ts`, `screening-consensus.ts` · test `screening-consensus.persistence.test.ts`, `screening-team-screening-workflow.test.ts`, `screening-governance-policy.test.ts` · TC trong Report 5 **[CẦN SỐ LIỆU]** |

Trạng thái: kết quả sàng lọc `WAITING_REVIEWS → WAITING_SECOND_REVIEW → CONFLICT → FINAL_INCLUDED`. Các nhánh khác là
`EXCLUDED`, `NEEDS_RESOLUTION`, `CLOSED_UNRESOLVED`. Các giá trị lấy từ `ScreeningOutcome` trong shared types.

Bị cấm:
- Người đánh giá thấy phiếu của người kia trước khi gửi phiếu mình.
- Một người điền cả hai lượt.
- Người phân xử là người đánh giá của vòng.
- Phân xử ra kết quả "tài liệu nền".

### WF-02 Chọn khoảng trống nghiên cứu làm câu hỏi của dự án

Đây là lớp đánh giá **trong nhóm**. Code bắt buộc qua lớp này mới tạo được câu hỏi nghiên cứu trong Research Plan.

| Thành phần | Nội dung |
|---|---|
| Actor | A (chủ dự án), B (thành viên); C (cố vấn, chỉ góp ý nếu gap được chia sẻ); Hệ thống (worker `gaps`, Gemini, OpenAlex) |
| Trigger | Nhóm chạy phân tích gap trên các bài đã INCLUDED của dự án |
| Điều kiện trước | Có bài INCLUDED (kết quả WF-01). Phân tích lưu kết quả chỉ khi các bài INCLUDED không đổi trong lúc chạy ("Project sources changed during AI analysis…") · đủ 30 credit (BR03) |
| Các bước | 1. Nhóm chạy phân tích gap (−30 credit) → `queued → analyzing → ready`; hệ thống tạo các candidate gap ở trạng thái đánh giá nhóm `PROPOSED`, xác nhận `CANDIDATE`. 2. Nhóm mở một candidate, liên kết **trích xuất đã được người duyệt** (`ACCEPTED`) từ một bài INCLUDED làm bằng chứng ủng hộ; có thể thêm bằng chứng phản bác. 3. Nhóm chấm **tính khả thi** của candidate (FR64). 4. Nhóm ghi kết luận "Được nhóm đánh giá là có cơ sở" (`TEAM_SUPPORTED`) kèm lý do. 5. Nhóm rút ra một câu hỏi nghiên cứu từ gap → câu hỏi vào Research Plan, giữ liên kết tới gap, phiên bản gap và bằng chứng. |
| Điểm quyết định | Bằng chứng có đến từ bài INCLUDED và trích xuất đã duyệt không? · Đã chấm khả thi chưa, kết luận có phải "không khả thi" không? · Gap đã bị Gap Closure kết luận là đã có người làm (`CLOSED`) chưa? · Kết luận của nhóm: có cơ sở / cần thêm bằng chứng / bác bỏ |
| Ngoại lệ | Bằng chứng từ bài chưa INCLUDED: "The paper must be screened as INCLUDED before it can provide gap evidence" · Chưa có bằng chứng ủng hộ: "Review and link supporting evidence before recording team support" · Chưa chấm khả thi: "Record a feasibility assessment before recording team support" · Bị chấm không khả thi: "The team assessed this candidate as not feasible…" · Rút câu hỏi khi chưa `TEAM_SUPPORTED`: "Record team support before deriving a research question" · Research Plan đã đủ 20 câu: "This plan already contains 20 questions" |
| Kết quả | Gap `TEAM_SUPPORTED`; Research Plan có câu hỏi nghiên cứu truy ngược được về gap và bằng chứng |
| Truy vết | FR17, FR22, FR64 · BR03, BR07, BR08, BR26, BR27 · UI `/research-gaps`, tab nghiên cứu của dự án **[CHƯA RÕ: đường dẫn tab]** · `gaps.service.ts`, `project-gap-research.service.ts` (`link`, `assess`, `derive`), `literature.rules.ts` (`assertFeasibleForSupport`) · TC trong Report 5 **[CẦN SỐ LIỆU]** |

Trạng thái đánh giá nhóm (`GapAssessment`): `PROPOSED → IN_REVIEW → TEAM_SUPPORTED`, nhánh `NEEDS_MORE_EVIDENCE` hoặc
`REJECTED`. Sửa nội dung gap hoặc thêm bằng chứng đưa đánh giá nhóm về `PROPOSED`.

Bị cấm:
- Dùng bài chưa INCLUDED làm bằng chứng.
- Ghi `TEAM_SUPPORTED` khi chưa có bằng chứng ủng hộ hoặc chưa chấm khả thi.
- Rút câu hỏi nghiên cứu từ gap chưa `TEAM_SUPPORTED` hoặc đã bị Gap Closure kết luận `CLOSED`.

### S4 Thẩm định khoảng trống bởi chuyên gia bên ngoài (luồng hỗ trợ, tùy chọn)

Đây là lớp đánh giá **ngoài nhóm**. Nó cho gap thêm dấu "đã được chuyên gia độc lập thẩm định" (`VALIDATED`), nhưng code
**không** dùng `VALIDATED` để mở hay chặn bước nào khác; chỉ hiển thị và thống kê.

| Thành phần | Nội dung |
|---|---|
| Actor | A (chủ dự án); các chuyên gia D, E; Hệ thống |
| Trigger | A bấm yêu cầu thẩm định cho một gap của dự án |
| Phương thức | **Không mời đích danh.** Yêu cầu của A đưa gap và hồ sơ bằng chứng vào **hàng chờ thẩm định chung** (`/research-gaps/validation`, API `GET /gaps/validation-queue`). Mọi chuyên gia đủ điều kiện, không xung đột, đều thấy và tự chọn gap để thẩm định. Code không có chức năng mời một chuyên gia cụ thể vào thẩm định gap. |
| Ai là chuyên gia | Tài khoản ACTIVE có quyền `GAP_VALIDATION`: giảng viên đã xác minh được cấp tự động; người khác chỉ có khi được cấp tay (BR09, FR20) |
| Điều kiện trước | Chỉ **chủ dự án** được gửi: "Only the project owner can share private gap evidence with external experts" · gap ở `DRAFT` hoặc `CANDIDATE` · có ít nhất một trích xuất ủng hộ còn hiệu lực · gap chưa bị Gap Closure kết luận `CLOSED` |
| Các bước | 1. A gửi yêu cầu → `UNDER_VALIDATION`; từ lúc này hồ sơ gap được chia sẻ với chuyên gia. 2. D mở gap trong hàng chờ, đọc bằng chứng, chọn một trong 6 hành động: Validate, Challenge, Request evidence, Suggest evidence, Refine scope, Reject. 3. E làm tương tự. 4. Hệ thống tính lại trạng thái sau mỗi phiếu, chỉ tính phiếu mới nhất của mỗi người trên phiên bản hiện tại của gap. |
| Quy tắc tính kết quả | Đủ 2 người chọn Validate và không ai đang Challenge, Reject, Request evidence hay Refine scope → `VALIDATED` · Đủ 2 người chọn Reject → `REJECTED` · Có người chọn Request evidence hoặc Refine scope → `REFINED` (gap trả về nhóm) · Challenge chặn `VALIDATED` nhưng gap vẫn ở `UNDER_VALIDATION` · Suggest evidence chỉ góp ý (`GAP_VALIDATION_QUORUM` mặc định 2, `gap-validation.rules.ts`) |
| Ngoại lệ | Chủ gap tự thẩm định: "You cannot validate your own candidate" · Người đang hoặc từng ở trong dự án, kể cả cố vấn: không thấy gap trong hàng chờ; gọi thẳng API thì bị "Current and former project participants cannot provide external validation" · Mất quyền giữa chừng: "GAP_VALIDATION capability is no longer active" · Gap không còn mở: "This gap is not open for expert validation" · Chưa có trích xuất ủng hộ: "Link at least one current supporting extraction before requesting or approving expert validation" |
| Khi gap bị trả về (`REFINED`) | Nhóm thêm bằng chứng (trả lời Request evidence → gap về `CANDIDATE`) hoặc sửa phạm vi (trả lời Refine scope). Mỗi lần sửa tăng phiên bản gap; phiếu cũ giữ trong lịch sử nhưng không còn được tính. A phải gửi yêu cầu thẩm định lại. |
| Kết quả | Gap `VALIDATED` (hoặc `REJECTED`) kèm các phiếu và nhận xét của chuyên gia |
| Truy vết | FR20 · BR09 · UI `/research-gaps/validation` (`gap-expert-validation.tsx`) · `gap-validation.service.ts` (`requestValidation`, `listValidationQueue`, `addValidation`), `gap-validation.rules.ts`, `capability.service.ts` · test `gap-validation-quorum.persistence.test.ts`, `gap-validation-access.persistence.test.ts`, `gap-validation.rules.test.ts` |

Lưu ý thứ tự: nếu nhóm ghi lại đánh giá nhóm (WF-02 bước 4) **sau** khi gap đã `VALIDATED`, code đưa trạng thái thẩm
định về `CANDIDATE` (`project-gap-research.service.ts`, hàm `assess`). Vì vậy nhóm chốt đánh giá trong nhóm trước, rồi
mới gửi chuyên gia thẩm định.

Trạng thái thẩm định (`GapValidationStatus`): `CANDIDATE → UNDER_VALIDATION → VALIDATED | REJECTED`, nhánh `REFINED`
quay về nhóm.

### WF-03 Sửa bản thảo qua góp ý của cố vấn theo phiên bản

| Thành phần | Nội dung |
|---|---|
| Actor | A (tác giả, chủ dự án); C (cố vấn); Hệ thống (biên dịch bản trích, thông báo) |
| Trigger | A gửi mục Phương pháp của bản thảo v1 cho C góp ý |
| Điều kiện trước | Quan hệ cố vấn ACTIVE (S2) · Bản thảo LaTeX trong dự án có một revision đã lưu và có mục Phương pháp |
| Các bước | 1. A chọn C, chọn phạm vi "Chỉ gửi bản PDF trích", chọn mục Phương pháp, xem trước PDF trích và xác nhận → request `ACCEPTED` trên v1. 2. C mở yêu cầu, chỉ thấy bản trích mục Phương pháp, viết một mục cần sửa → `IN_REVIEW`. 3. C gửi với lựa chọn "Sửa và gửi lại" (REQUEST_RESUBMISSION) → `REVISION_REQUESTED`. 4. A sửa mục Phương pháp, trả lời từng mục cần sửa và gửi v2 → `RESUBMITTED`. 5. Lịch sử hiện vòng 1 trên v1 và vòng hiện tại trên v2. |
| Điểm quyết định | Gửi bản trích hay bản đầy đủ? Bản trích chỉ nhận góp ý; duyệt nội bộ cần mẫu đánh giá và bản đầy đủ (BR80) · Đã trả lời hết các mục cần sửa? · v2 có khác v1? |
| Ngoại lệ | Chưa xem trước: "Preview the selected sections before sending." · Bản xem trước đã cũ: "The excerpt preview expired or changed. Preview the selected sections again." · Thiếu câu trả lời: "Respond to every required revision before resubmitting" · Gửi lại file y hệt: "The revised manuscript must differ from the reviewed version" · C sửa vòng đã nộp: "Submitted responses are immutable" (BR52) |
| Kết quả | Góp ý vòng 1 gắn với v1; v2 được gửi lại trong cùng yêu cầu; cố vấn chỉ thấy phần A đã chia sẻ (BR49) |
| Truy vết | FR27, FR69 · BR49, BR52, BR79, BR80 · UI `/projects/:id/manuscripts/:mid`, `/review-requests/:id` · `mentor-review-request.ts`, `review.service.ts`, `mentor-pdf-excerpt.ts`, `mentor-manuscript.service.ts` · test `mentor-review-workflow.persistence.test.ts`, `mentor-manuscript.persistence.test.ts`, `mentor-review-artifact.test.ts` · TC trong Report 5 **[CẦN SỐ LIỆU]** |

Trạng thái: `ACCEPTED → IN_REVIEW → REVISION_REQUESTED → RESUBMITTED → IN_REVIEW → COMPLETED`. Yêu cầu gửi cố vấn được
tạo thẳng ở `ACCEPTED` vì quan hệ hướng dẫn đã có sẵn (`mentor-review-request.ts`).

Bị cấm:
- Sửa vòng đã nộp.
- Gửi lại revision y hệt bản cũ.
- Duyệt nội bộ từ bản trích.

### WF-04 Xác nhận đóng góp tác giả trên một phiên bản bản thảo

| Thành phần | Nội dung |
|---|---|
| Actor | A (chủ dự án, đề xuất danh sách tác giả); B (tác giả có tên); Hệ thống |
| Trigger | A mở attribution check trên snapshot cuối đã lưu của bản thảo |
| Điều kiện trước | Snapshot đã biên dịch; A và B là người đóng góp có ghi nhận trong dự án |
| Các bước | 1. A đề xuất tác giả và vai trò CRediT từ bản ghi đóng góp của dự án → `PENDING_CONFIRMATION`. 2. B xem PDF của snapshot và vai trò của mình, chọn CONFIRM. 3. A chọn CONFIRM. 4. Mọi người có tên đã xác nhận, không có tranh chấp → `VERIFIED`, snapshot bị khóa. 5. Xuất được bản CRediT; đóng góp hiện trong hồ sơ của từng người. |
| Điểm quyết định | Người quyết định có tên trong danh sách không? · Còn DISPUTE hoặc CLARIFY nào mở không? · Snapshot đã khóa chưa? |
| Ngoại lệ | Người ngoài quyết định: "Only listed authors, acknowledged contributors, or scope contributors can record a decision" · Xuất quá sớm: "Complete attribution, individual approvals and unresolved disputes before exporting the final CRediT statement." · Sửa sau khi khóa: "This snapshot is sealed. Create a new manuscript snapshot for attribution changes." · Hai người sửa cùng lúc: "Attribution changed. Reload before deciding." |
| Kết quả | Attribution `VERIFIED` trên snapshot đã khóa; xuất được bản CRediT |
| Truy vết | FR27 · BR20 · UI `/manuscripts/:mid/attribution/:snapshotId` (`manuscript-attribution-dialog.tsx`), hồ sơ `/profile?tab=contributions` · `manuscript-attribution.service.ts` · test `credit-attribution.persistence.test.ts`, `research-trust-security.workflow.test.ts` · TC trong Report 5 **[CẦN SỐ LIỆU]** |

Trạng thái: `UNINITIALIZED → PENDING_CONFIRMATION → VERIFIED`. Khi có tranh chấp → `DISPUTED`. Khi snapshot mới hơn
thay thế → `SUPERSEDED`. Các giá trị lấy từ `ManuscriptAttributionStatus`.

Bị cấm:
- Xuất khi còn tranh chấp.
- Sửa snapshot đã khóa.
- Người không có tên trong danh sách ra quyết định.

---

## 5. Luồng hỗ trợ (tóm tắt)

| Mã | Các bước | Rule thể hiện |
|---|---|---|
| S1 Lập nhóm dự án | A tạo dự án và mời B; B chấp nhận → `ProjectInvitation ACCEPTED`, thành viên `ACTIVE` | Chỉ vào nhóm qua lời mời đã chấp nhận (BR10) · FR22, FR24 |
| S2 Mời cố vấn hướng dẫn dự án | A lưu phần giới thiệu đã duyệt và nhu cầu, tìm C, gửi lời mời; C xem phạm vi và chấp nhận → `MentorshipRequest ACCEPTED`, `MentorRelationship ACTIVE` | Giảng viên đã xác minh và có sự đồng ý (BR11) · tối đa 2 suất cố vấn: "Dự án đã có đủ 2 giảng viên đang hướng dẫn…" (BR47) · lời mời hết hạn sau 7 ngày (BR48) · không thấy dữ liệu riêng trước khi chấp nhận (BR49) · FR47, FR77 |
| S3 Giao và nghiệm thu công việc của cố vấn | C gửi đề xuất công việc cho nhóm nghiên cứu; A tiếp nhận thành task cho B; B gửi kết quả; C xác nhận hoặc yêu cầu bổ sung | "The proposal must be accepted before reporting a result." · "The latest result is already awaiting mentor feedback." · "The mentor already confirmed this result." · FR68 (AC68.5–68.7), FR71 |
| P0 Xác minh vị trí giảng viên | Giảng viên tải minh chứng; Admin duyệt ở /admin/academic-verifications | Mỗi người một yêu cầu đang chờ (BR13) · FR43, FR45 |
| B1 Kết thúc cộng tác với một thành viên | A xóa B kèm lý do; B mất quyền truy cập; task đã xong và phiếu sàng lọc của B vẫn nằm trong hồ sơ của B | Chủ dự án không bị xóa khi chưa chuyển quyền (BR90) · task chưa xong được gỡ người thực hiện, task DONE giữ nguyên, hoạt động `MEMBER_REMOVED` ghi `historicalContributionsPreserved: true` (`project.service.ts`) |

---

## 6. Kịch bản chạy

Thời lượng là ước lượng để diễn tập, **[CẦN SỐ LIỆU: thời lượng demo hội đồng cho phép]**.

| # | Đoạn | Tài khoản | Cho thấy | Rule hiện trên màn hình | Ước lượng |
|---|---|---|---|---|---|
| 0 | P0 (quay sẵn hoặc trình bày nhanh) | Admin, C | Huy hiệu đã xác minh của C, hàng chờ duyệt của admin | BR13 | 0,5 phút |
| 1 | S1 + S2 | A, B, C | Mời B; mời C; C chỉ thấy phần giới thiệu đã duyệt và chấp nhận | Thông báo BR47 nếu thử mời cố vấn thứ ba (tùy chọn) | 2 phút |
| 2 | Mở S3 | C, A | C đề xuất "Sàng lọc các bài ứng viên"; A tiếp nhận thành task cho B | – | 1 phút |
| 3 | **WF-01** | A, B | Phiếu kín, bất đồng, thảo luận, B cập nhật, bài INCLUDED kèm lịch sử | Phiếu kín đến khi đủ hai phiếu | 3 phút |
| 4 | Khép S3 | B, C | B gửi kết quả; C xác nhận | Kết quả chỉ được xác nhận một lần | 1 phút |
| 5 | **WF-02** | A, B | Chạy phân tích (−30), liên kết trích xuất đã duyệt, chấm khả thi, ghi "có cơ sở", rút câu hỏi vào Research Plan | Không có bằng chứng ủng hộ hoặc chưa chấm khả thi thì không ghi được "có cơ sở" | 3 phút |
| 5b | S4 | A, D, E | A gửi thẩm định; chủ gap tự thẩm định bị từ chối; hàng chờ của C không có gap; D và E chọn Validate → `VALIDATED` | BR09, xung đột lợi ích | 2 phút |
| 6 | Đoạn nối | A, B | Cùng soạn thảo trên hai cửa sổ (không biên dịch LaTeX trên VM production nếu chưa diễn tập) | – | 1 phút |
| 7 | **WF-03** | A, C | Xem trước bản trích, C yêu cầu gửi lại, A trả lời và gửi v2, lịch sử v1/v2 | BR80, BR52 | 3,5 phút |
| 8 | **WF-04** | A, B | Đề xuất attribution, xuất bị chặn, B và A xác nhận, VERIFIED, snapshot khóa | BR20 | 2 phút |
| 9 | Truy vết chốt | A | Snapshot → các vòng góp ý → câu hỏi trong Research Plan → gap (đánh giá nhóm và phiếu chuyên gia) → bài đã sàng lọc → task | PB01 | 1 phút |
| Hỏi đáp | B1, báo cáo có trích dẫn, PayOS | A, B | Chỉ khi được hỏi | BR90, BR04, BR16 | – |

Gắn vào 3 slide demo của template:
- **Demo 1** = WF-01 + WF-02 + S4: chuỗi bằng chứng từ bài báo đến câu hỏi nghiên cứu, trả lời PB02.
- **Demo 2** = S2/S3 + WF-03: cố vấn, trả lời PB03.
- **Demo 3** = WF-04 + truy vết chốt: ghi nhận đóng góp, trả lời PB03 và PB01.

---

## 7. Checklist chuẩn bị dữ liệu

- [ ] Sáu tài khoản trong sáu hồ sơ trình duyệt. C, D, E là giảng viên đã xác minh. D và E chưa từng tham gia hay hướng dẫn dự án demo.
- [ ] Một dự án demo chính, riêng tư, ở chế độ sàng lọc độc lập (hai người đánh giá, một giai đoạn).
  - Đã có sẵn ít nhất **[CẦN SỐ LIỆU: số bài INCLUDED tối thiểu để chạy phân tích gap]** bài INCLUDED.
  - Thêm một bài còn đủ hai lượt để chạy WF-01 trực tiếp.
- [ ] A có ít nhất 30 credit cho phân tích gap, cộng thêm phần dư để chạy lại.
- [ ] Ít nhất một trích xuất bằng chứng đã được người duyệt (`ACCEPTED`) trên một bài INCLUDED, để liên kết làm bằng chứng ủng hộ trong WF-02.
- [ ] Biết cách chấm khả thi cho candidate (FR64) trước buổi demo; điểm 1 hoặc 2 phải có ghi chú ("Explain every score of 1 or 2 in the notes").
- [ ] Ghi đánh giá nhóm và rút câu hỏi **trước** khi gửi chuyên gia thẩm định, vì ghi lại đánh giá nhóm sau đó sẽ đưa gap về `CANDIDATE`.
- [ ] Chuẩn bị sẵn một phân tích gap ở trạng thái `ready` và một candidate, phòng khi worker chạy chậm.
- [ ] Bản thảo LaTeX có `main.tex` và mục Phương pháp; soạn sẵn đoạn v2 để dán.
- [ ] Dự án dự phòng đã chạy qua đủ các bước, như trong kịch bản của nhóm: có bất đồng khi sàng lọc, có v1/v2, attribution đã VERIFIED.
- [ ] Mỗi lần diễn tập dùng một dự án mới, vì lời mời, phiếu và snapshot đã khóa không hoàn tác được.
- [ ] Chạy thử các màn hình của WF-01, WF-03 và WF-04 trên production bằng tài khoản thật **[CẦN SỐ LIỆU: trưởng nhóm tài liệu chưa xem các màn hình này trên production]**.

---

## 8. Tài liệu cần sửa nếu nhóm duyệt

| Tài liệu | Thay đổi |
|---|---|
| Report 1 §5, Report 3 §4.1 | Đổi bộ WF01..WF04 lõi sang bộ này; luồng báo cáo và xác minh cũ chuyển thành luồng phụ |
| Sơ đồ hoạt động trong Report 3 | Vẽ bốn sơ đồ swimlane mới. Sơ đồ WF02 hiện tại (phân tích gap và chuyên gia xác nhận) tách thành WF-02 (nhóm chọn gap) và S4 (chuyên gia thẩm định) |
| Report 5 | Test case cho mỗi WF lõi (happy path và ít nhất một ngoại lệ) **[CẦN SỐ LIỆU]** |
| Slide 06–08, 16–20 | Business flow, state machine, truy vết, các slide demo |
| `WORKFLOWS.md`, `DEMO_FLOWS.md` | Trỏ về file này |

---

## 9. Kịch bản demo riêng: từ bài báo đến gap `VALIDATED`

Mục đích: cho hội đồng thấy một gap được hình thành ra sao, ai làm gì ở từng bước, trạng thái đổi thế nào và rule nào
chặn khi làm sai. Tên nút lấy từ code giao diện trên `origin/main`. Một số nút ở phần chuyên gia **chưa có bản dịch tiếng
Việt** trong code, nên màn hình sẽ hiện tiếng Anh (ghi rõ bên dưới). Chưa chạy thử trên production **[CẦN SỐ LIỆU]**.

### 9.1 Chuẩn bị

| Việc | Vì sao (rule trong code) |
|---|---|
| Dự án mẫu có ít nhất 2 bài INCLUDED, mỗi bài có một bản trích xuất bằng chứng đã được chấp nhận ("Bản trích xuất đã chấp nhận") **[CHƯA RÕ: đường đi chính xác để tạo trích xuất, gợi ý qua "Open evidence matrix"]** | Phân tích cần ít nhất 2 bài: "Select at least 2 distinct relevant papers". Bằng chứng phải là trích xuất đã duyệt từ bài INCLUDED |
| Tài khoản A có ít nhất 30 credit | Phân tích tốn 30 credit (BR03) |
| D và E là giảng viên đã xác minh, chưa từng là thành viên hay cố vấn của dự án | Người trong dự án không thấy gap trong hàng chờ |
| Một gap ứng viên làm sẵn trên dự án dự phòng | AI có thể trả "No grounded gap found in these papers" hoặc chạy lâu |
| Mở 4 cửa sổ: A, C, D, E | Để chỉ cho thấy ai thấy gì |

### 9.2 Các bước

| # | Ai | Thao tác trên màn hình | Hệ thống làm gì | Trạng thái gap | Nói với hội đồng |
|---|---|---|---|---|---|
| 1 | A | Dự án → tab Gap (`/projects/:id?tab=gaps`) → "Khám phá khoảng trống nghiên cứu" → "Chọn bài báo" → chọn 2–3 bài INCLUDED → "Phân tích bài báo" (30 credits / lần phân tích) | Trừ 30 credit; AI đọc các bài, đề xuất gap kèm câu trích nguồn; loại đề xuất nào trích sai nguồn | (mới) → `CANDIDATE` | "AI chỉ đề xuất. Mỗi đề xuất phải trích đúng đoạn trong bài, nếu không hệ thống bỏ đi" |
| 2 | A | Mở một gap → xem "Nhận định về khoảng trống" và phần bằng chứng | – | `CANDIDATE` | "Đây là ứng viên, chưa ai xác nhận" |
| 3 | A | "Liên kết bằng chứng đã xem xét" → "Chọn bằng chứng" → chọn một bản trích xuất đã chấp nhận → "Vai trò của bằng chứng" = "Bằng chứng ủng hộ" → ghi "Vì sao nguồn này ủng hộ hoặc phản bác nhận định" | Kiểm tra bài phải INCLUDED; lưu liên kết; tăng phiên bản gap | `CANDIDATE` (phiên bản +1) | "Bằng chứng là đoạn trích do người duyệt, từ bài đã sàng lọc" |
| 4 | A | Lặp lại bước 3 với một trích xuất, chọn "Bằng chứng phản biện" | Như trên | `CANDIDATE` | "Nhóm phải ghi cả bằng chứng có thể bác bỏ gap" |
| 5 (tùy chọn) | A | "Mở đánh giá khả thi" chấm điểm → "Ghi nhận định của nhóm" = có cơ sở → "Lưu nhận định của nhóm" | Ghi `TEAM_SUPPORTED` | đánh giá nhóm `TEAM_SUPPORTED` | "Đây là lớp nhóm tự đánh giá. Phải làm **trước** khi gửi chuyên gia, làm sau sẽ đưa gap về `CANDIDATE`" |
| 6 | C | Mở `/research-gaps/validation` | Hàng chờ của C không có gap này | – | "Cố vấn ở trong dự án nên không được thẩm định" |
| 7 | A | Trong gap → phần "Expert validation" → "Request expert validation" *(nút tiếng Anh)* | Kiểm tra A là chủ dự án và có ít nhất một trích xuất ủng hộ; chụp hồ sơ gap; báo "Validation requested. Verified experts can now review this gap." | `CANDIDATE → UNDER_VALIDATION` | "Từ lúc này hồ sơ gap được chia sẻ cho chuyên gia ngoài dự án. Không mời đích danh ai" |
| 8 | A | Thử tự thẩm định gap của mình | Từ chối: "You cannot validate your own candidate" | `UNDER_VALIDATION` | "Chủ gap không tự chấm được" |
| 9 | D | Mở `/research-gaps/validation` → thấy gap trong "Waiting for validation" → "Review evidence and decide" → đọc nhận định, bằng chứng ủng hộ và phản biện → chọn "Validate" → ghi nhận xét (ít nhất 10 ký tự) → "Ghi quyết định" | Lưu phiếu của D trên phiên bản hiện tại; đếm: mới 1 người Validate | `UNDER_VALIDATION` | "Một chuyên gia chưa đủ" |
| 10 | A | Mở lại gap → "Ý kiến chuyên gia bên ngoài" | Thấy 1 phiếu Validate | `UNDER_VALIDATION` | "Nhóm thấy ý kiến nhưng chưa có kết luận" |
| 11 | E | Làm như bước 9, chọn "Validate" | Đếm: 2 người khác nhau cùng Validate, không ai phản đối | `UNDER_VALIDATION → VALIDATED` | "Đủ 2 chuyên gia độc lập, gap được xác nhận" |
| 12 | A | Mở lại gap | Trạng thái `VALIDATED`, hiện 2 phiếu kèm nhận xét, bằng chứng ủng hộ và phản biện | `VALIDATED` | "Đây là kết quả: một gap có bằng chứng do người duyệt, qua 2 chuyên gia không dính tới dự án" |

### 9.3 Nhánh ngoại lệ nên diễn (chọn một nếu còn thời gian)

| Nhánh | Thao tác | Kết quả | Ý nghĩa |
|---|---|---|---|
| Chuyên gia yêu cầu thêm bằng chứng | Ở bước 9, D chọn "Request evidence" | Gap → `REFINED`, trả về nhóm. A gắn thêm trích xuất → gap về `CANDIDATE`, phiên bản mới; phiếu của D vẫn trong lịch sử nhưng không còn tính; A gửi lại | Thẩm định có vòng sửa, không phải bấm một lần là xong |
| Chuyên gia phản đối | Ở bước 11, E chọn "Challenge" | Gap vẫn `UNDER_VALIDATION`, chưa thể `VALIDATED` dù D đã Validate | Một phản đối đủ để chặn xác nhận |
| Gửi khi chưa có bằng chứng ủng hộ | Bỏ bước 3, bấm "Request expert validation" | Bị chặn: "Link a supporting extraction before requesting expert validation." | Không có bằng chứng thì không được gửi |

### 9.4 Câu chốt

"Gap không do AI tự kết luận. AI đề xuất, nhóm gắn bằng chứng ủng hộ và phản biện từ bài đã sàng lọc, rồi hai chuyên
gia không liên quan tới dự án đọc hồ sơ và cùng xác nhận. Mọi phiếu và mọi phiên bản đều được lưu lại."
