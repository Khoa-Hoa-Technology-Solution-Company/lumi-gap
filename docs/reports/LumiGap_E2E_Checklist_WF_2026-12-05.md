# LumiGap – Checklist chạy end-to-end theo WF đã chốt (05/12/2026)

Nguồn: `LumiGap_Defence_Slides.pptx` (bản 05/12/2026 12:57), slide 6 và slide 17–23 (Demo Plan). Code đối chiếu: main a81873c5.
Thứ tự chạy giữ đúng slide: **Explore → WF-01 → WF-02 → WF-04 → Project→Manuscript → WF-03 → Trace back**, vì reviewer/mentor ở WF-03 phải là giảng viên đã xác minh ở WF-04. Tất cả chạy trong **một project duy nhất**.

Tài khoản lấy từ `seed.ts`, mỗi actor một tài khoản (không ghi mật khẩu vào tài liệu): Student (chủ project, tác giả), Expert 1 và Expert 2 (có GAP_VALIDATION, không thuộc project), Lecturer (chưa xác minh), Admin.

Cột "Đã kiểm code" cho biết thông báo hoặc giới hạn trên slide đã có trong code main a81873c5 hay chưa. "Chưa" nghĩa là đây là số liệu lấy từ slide và cần xác nhận khi chạy.

---

## 0. Chuẩn bị

| # | Việc | Kết quả mong đợi |
|---|---|---|
| 0.1 | Môi trường sạch (container mới), seed xong, có corpus paper cho chủ đề demo | Đăng nhập được bằng 5 tài khoản trên |
| 0.2 | Ghi số dư credit ban đầu của Student | Dùng để đối chiếu −50 / −30 / hoàn tiền |
| 0.3 | Chuẩn bị file: 1–6 PDF minh chứng giảng viên; 1 PDF bản thảo **≤ 50 MiB** (nên ≤ 10 MiB để xử lý nhanh); 1 PDF > 50 MiB để thử ngoại lệ | – |

## 1. Explore (Student)

| # | Bước | Kết quả mong đợi |
|---|---|---|
| 1.1 | Search chủ đề | Kết quả hybrid (ngữ nghĩa + từ khoá) |
| 1.2 | Mở Trends của chủ đề | Biểu đồ xu hướng hiển thị |

## 2. WF-01 Báo cáo có trích dẫn (Student)

| # | Bước | Kết quả mong đợi |
|---|---|---|
| 2.1 | Tạo project, đặt câu hỏi trong Reports | Project tạo xong |
| 2.2 | Xem trước evidence pack, bỏ/thêm paper | **Miễn phí**, số dư không đổi |
| 2.3 | Chọn profile Balanced, xác nhận | Trừ 50 credit (BR-03); report `queued → generating → ready` |
| 2.4 | Mở report, bấm một trích dẫn | Mỗi claim trích một paper trong corpus; mở Paper detail |
| 2.5 | **Ngoại lệ:** câu hỏi không có dữ liệu corpus | Report `failed`, thông báo "Not enough corpus data for this query"; 50 credit hoàn **đúng một lần** (BR-07) |

Ghi lại: Report ID; dòng ledger trừ và hoàn. Test case: TC-WF01 (DS-01a/b), TC-F02-01..07.
Đã kiểm code: thông báo "Not enough corpus data" có trong `rag.service.ts` và `gaps.service.ts`. Mức 50 credit cho Balanced: chưa kiểm lại trong lượt này.

## 3. WF-02 Khoảng trống nghiên cứu và hai chuyên gia xác nhận

Kiểm tra Gap Discovery theo corpus trước khi chạy nhánh AI trong project. Dùng hai giảng viên có email, vai trò và vị trí đã xác minh, độc lập với dự án. Kiểm tra quyền `GAP_VALIDATION` trên tài khoản của họ sau khi xác minh.

| Bước | Kết quả mong đợi |
|---|---|
| Tạo corpus cá nhân, thêm một bài chưa trích xuất, rồi tạo ứng viên | Chỉ số bài có bằng chứng vẫn là 0. Sau khi lưu, mở đúng hồ sơ gap vừa tạo. |
| Thử gửi hồ sơ trống, rồi gắn một trích xuất ủng hộ từ corpus | Hồ sơ trống bị chặn. Hồ sơ có trích xuất ủng hộ hiện trong hàng chờ chuyên gia. |
| Chuyên gia yêu cầu thu hẹp phạm vi | Hồ sơ dừng nhận phiếu. Chủ gap chỉnh phạm vi và gửi lại. Phiếu của phiên bản trước còn trong lịch sử và quorum được tính lại. |
| Thêm gap vào project và đưa một bài gợi ý vào thư viện | Dự án thấy trích xuất tham khảo. Bài đi qua sàng lọc trước khi nhóm chấp nhận bằng chứng. |
| Chạy Closure cho câu hỏi đã lưu và xác định có bài trả lời | Gap ở trạng thái `CLOSED`. Research Plan chặn tạo câu hỏi từ gap đó. Kết quả của câu hỏi hoặc phạm vi cũ vẫn xem được trong lịch sử. |

| # | Bước | Tài khoản | Kết quả mong đợi |
|---|---|---|---|
| 3.1 | Chạy gap analysis trên chủ đề project (ít nhất 3 evidence paper) | Student | Trừ 30 credit; analysis `queued → analyzing → ready` |
| 3.2 | Xem candidate gap | Student | Có bằng chứng ủng hộ và phản bác; kết quả kiểm định cục bộ và OpenAlex veto |
| 3.3 | Nhóm rà soát và liên kết trích xuất ủng hộ hiện hành, rồi chủ project gửi yêu cầu validation | Student | Gap `CANDIDATE → UNDER_VALIDATION` |
| 3.4 | **Ngoại lệ:** chủ gap tự vote | Student | Bị từ chối |
| 3.5 | Expert 1 vote, rồi Expert 2 vote | Expert 1, 2 | Sau đủ 2 người khác nhau (BR-09): gap `VALIDATED`, nằm trong project cùng evidence paper |
| 3.6 | **Ngoại lệ:** chạy analysis khi còn dưới 30 credit | tài khoản ít credit | HTTP 400 "Insufficient credits", số dư không đổi |

Ghi lại: Analysis ID, Gap ID. Test case: TC-WF02 (DS-02a/b), TC-F04-02, TC-F06-01..07.
Đã kiểm code: "Insufficient credits" có trong `credit.service.ts`. Mức 30 credit: chưa kiểm lại.

## 4. WF-04 Xác minh vị trí giảng viên

| # | Bước | Tài khoản | Kết quả mong đợi |
|---|---|---|---|
| 4.1 | Kiểm tra trước: giảng viên chưa xác minh thử mentor/review | Lecturer | Bị từ chối (OBJ-03) |
| 4.2 | Nộp minh chứng vị trí (1–6 PDF) | Lecturer | Evidence `PENDING` |
| 4.3 | **Ngoại lệ:** gửi yêu cầu thứ hai khi đang PENDING | Lecturer | Bị từ chối (MSG33, BR-13) |
| 4.4 | Admin duyệt theo checklist, chọn VERIFIED | Admin | Evidence `VERIFIED`; giảng viên được quyền review và mentor |
| 4.5 | Kiểm tra thông báo | Lecturer | Có thông báo LECTURER_VERIFICATION_APPROVED |
| 4.6 | (Tuỳ chọn) thử nhánh NEEDS_MORE_INFORMATION / REJECTED trên tài khoản khác | Admin | Trạng thái tương ứng |

Ghi lại: Evidence ID. Test case: TC-WF04 (DS-04a/b), TC-F10-01..07, TC-F11-01..07.
Đã kiểm code: giới hạn 1–6 minh chứng (`academic-profile.schema.ts`, `.min(1).max(6)`); LECTURER_VERIFICATION_APPROVED có trong `academic-profile.service.ts`.

## 5. Từ project đến bản thảo (slide 21)

| # | Bước | Kết quả mong đợi |
|---|---|---|
| 5.1 | Thêm giảng viên vừa xác minh làm mentor của project | Mentor xuất hiện trong project |
| 5.2 | Viết bản thảo trong editor cộng tác (mở 2 cửa sổ) | Chỉnh sửa đồng thời hiển thị (Yjs) |
| 5.3 | Chạy format check và AI pre-review | Có kết quả, chỉ mang tính tham khảo (LI-01) |
| 5.4 | **Không** bấm compile LaTeX trên VM production | Slide ghi trình biên dịch không chạy trên production |

Ghi lại: Project ID, Manuscript ID.

## 6. WF-03 Phản biện ẩn danh

| # | Bước | Tài khoản | Kết quả mong đợi |
|---|---|---|---|
| 6.1 | Nộp submission từ bản thảo, PDF **≤ 50 MiB** | Student (tác giả) | Submission `submitted → ready_for_review` |
| 6.1b | Nộp lại với PDF từ 11 đến 50 MiB (kiểm tra lại DFID-02) | Student | Được nhận. R5 ghi DFID-02 trên main af8ba020 (30/11): PDF trên 10 MiB trả HTTP 500. Lượt này chưa chạy lại trên a81873c5 nên chưa biết lỗi đã hết chưa |
| 6.2 | **Ngoại lệ:** nộp PDF > 50 MiB | Student | Bị từ chối, mã PDF_TOO_LARGE, HTTP 413 |
| 6.3 | Gửi review request cho giảng viên đã xác minh (BR-12) | Student | Request `REQUESTED` |
| 6.4 | Giảng viên chấp nhận và chấm theo rubric có version | Lecturer | `ACCEPTED → IN_REVIEW`; submission `under_review` |
| 6.5 | Kiểm tra ẩn danh: đặt màn hình reviewer cạnh màn hình tác giả | cả hai | Reviewer không thấy tên và đơn vị của tác giả (OBJ-02) |
| 6.6 | Reviewer nộp round, yêu cầu sửa | Lecturer | `REVISION_REQUESTED` |
| 6.7 | **Ngoại lệ:** reviewer sửa round đã nộp | Lecturer | Bị từ chối, "Submitted responses are immutable" |
| 6.8 | Tác giả nộp lại | Student | Revision mới, bất biến; round cũ vẫn giữ; `RESUBMITTED` |
| 6.9 | **Ngoại lệ:** reviewer đã decline rồi thử accept hoặc lưu | tài khoản reviewer khác | Bị từ chối |

Ghi lại: Submission ID, Request ID. Test case: TC-WF03 (DS-03a/b), TC-F08-01..07, TC-F09-01..07.
Đã kiểm code: giới hạn 50 MiB (`MANUSCRIPT_PDF_MAX_BYTES = 50 * 1024 * 1024` trong `packages/shared-types/src/mentor-manuscript.ts`, lỗi PDF_TOO_LARGE 413 trong `mentor-pdf-validation.ts`); "Submitted responses are immutable" có trong `review-request.service.ts`.

## 7. Trace back (Student)

Từ revision đã review, bấm đi ngược: **revision → submission → project → gap VALIDATED (thấy 2 phiếu) → report → evidence paper → bản ghi corpus.** Mong đợi: đi hết chuỗi bằng click trong một hệ thống (PB-01).

## 8. Tuỳ chọn

| # | Luồng | Kết quả mong đợi |
|---|---|---|
| 8.1 | Nạp credit qua PayOS (DS-05, luồng hỗ trợ, không phải WF lõi): tạo link, thanh toán test, gửi webhook trùng | Credit cộng **một lần** (BR-16); chữ ký sai trả HTTP 400 |
| 8.2 | Mở report và gap của cùng project trên app Flutter (Android) | Hiển thị đúng dữ liệu |

---

## Cần sửa trên slide

- **Slide 22 (Demo WF-03), ô "Submission" và speaker notes:** đang ghi "PDF under 10 MiB". Code cho phép tối đa 50 MiB; 10 MiB chỉ là mức khuyến nghị để xử lý nhanh hơn. Đề xuất sửa thành "PDF up to 50 MiB (10 MiB or less recommended)" và sửa notes tương ứng.
