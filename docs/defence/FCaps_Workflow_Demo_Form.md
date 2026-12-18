# Nội dung dán vào form "Workflow demo" trên F-Caps Ongoing

Trang: `ongoing.f-caps.net/#/wf`. Mỗi khối bên dưới là một workflow, mỗi mục ứng với một ô trong form, theo đúng thứ tự trên màn hình. Ô có dấu `*` là bắt buộc.

Thứ tự nhập nên giống thứ tự demo: WF-01, WF-02, WF-04, WF-03. Nội dung khớp với deck bảo vệ (slide 20 đến 30) và kịch bản.

Link minh chứng trỏ tới nhánh `main` của repo nhóm. Nếu repo để private, giảng viên sẽ không mở được: khi đó thay bằng link Google Drive tới file SVG, hoặc ghi đường dẫn file.

---

## WF-01

**Tên workflow \***

```
WF-01 Tạo báo cáo phân tích có bằng chứng (Evidence-grounded analytical report)
```

**Mục tiêu nghiệp vụ / kết quả đầu ra \***

```
Sinh viên/nhà nghiên cứu đặt một câu hỏi nghiên cứu và nhận một báo cáo phân tích trong đó mọi nhận định đều trích dẫn bài báo gốc trong evidence pack đã được duyệt. Job trả phí bị lỗi thì được hoàn credit đúng một lần.
```

**Sự kiện bắt đầu (trigger) \***

```
Sinh viên chọn câu hỏi Q1 từ trang dự báo xu hướng (S1) và bấm tạo báo cáo sau khi duyệt evidence pack miễn phí.
```

**Vai trò tham gia (actors) \***

```
Sinh viên / Nhà nghiên cứu; Report worker (BullMQ); LLM provider
```

**Business rules / trạng thái quan trọng**

```
BR-03: không đủ credit thì bị chặn trước khi trừ tiền.
BR-04, BR-07: chạy lại đúng báo cáo đã có thì trúng cache, hoàn 50 credit đúng một lần.
Job chạy ở worker, không chạy trong request; thử lại tối đa 5 lần (exponential backoff).
Trích dẫn không nằm trong evidence pack thì bị loại.
Trạng thái báo cáo: queued → generating → ready / failed (failed thì hoàn credit đúng một lần).
```

**Luồng chính (mỗi bước một dòng) \***

```
Sinh viên chọn câu hỏi Q1 từ dự báo xu hướng (S1)
Sinh viên tạo dự án từ research brief với 5 bài khởi đầu
Sinh viên nhập chủ đề và câu hỏi nghiên cứu Q1
Sinh viên xem evidence pack miễn phí, bỏ bài yếu hoặc thêm bài
Sinh viên bấm tạo báo cáo, hệ thống trừ 50 credit và đưa job vào hàng đợi
Report worker lấy bằng chứng và viết các nhận định có trích dẫn
Sinh viên mở một trích dẫn, xem bài gốc và thêm bài đó vào dự án
```

**Nhánh lỗi / ngoại lệ sẽ demo**

```
Chạy lại đúng báo cáo vừa tạo: trúng cache, hoàn 50 credit một lần (BR-04, BR-07)
Tài khoản không đủ credit: bị chặn trước khi trừ tiền (BR-03)
```

**Minh chứng (link diagram, test, traceability...)**

```
Activity diagram: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/docs/diagrams/report4/R4_WF01_Activity_a.svg
Sequence diagram worker: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/docs/diagrams/report4/R4_WF01_Seq_Worker.drawio
Test: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/apps/backend/src/modules/reports/__tests__/report5-v2-wf01-wf02.persistence.test.ts
Test credit: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/apps/backend/src/modules/credits/__tests__/credit-policy.test.ts
Traceability: Report 4 mục 3.2; demo trên https://lumigap.io.vn
```

---

## WF-02

**Tên workflow \***

```
WF-02 Phát hiện và đánh giá research gap (Discover and assess research gaps)
```

**Mục tiêu nghiệp vụ / kết quả đầu ra \***

```
Nhóm dự án chạy phân tích gap trên các bài đã đưa vào dự án và nhận các candidate gap có câu trích nguyên văn và bài phản bác tiềm năng. Một gap chỉ trở thành câu hỏi nghiên cứu khi có bằng chứng ủng hộ đã duyệt, được đánh giá khả thi và được cả nhóm ủng hộ.
```

**Sự kiện bắt đầu (trigger) \***

```
Sinh viên bấm chạy phân tích gap trên các bài đã được đưa vào dự án.
```

**Vai trò tham gia (actors) \***

```
Sinh viên; Thành viên nhóm dự án; Gap worker (BullMQ); OpenAlex; Giảng viên đã xác minh có quyền GAP_VALIDATION (tùy chọn)
```

**Business rules / trạng thái quan trọng**

```
Mỗi lần phân tích tốn 30 credit và đề xuất tối đa 5 candidate.
Mọi câu trích phải khớp nguyên văn với đoạn đã index; sai là loại cả candidate. Độ tự tin của model lưu bằng 0.
Candidate mới ở trạng thái PROPOSED; thêm bằng chứng hoặc sửa gap thì quay lại PROPOSED.
BR-95: ghi nhận ủng hộ cần bằng chứng SUPPORTING đã duyệt, đánh giá khả thi khác NOT_FEASIBLE, và không có closure check nào kết luận CLOSED.
Closure check trả về CLOSED / ABSTAIN / OPEN_CERTIFIED.
```

**Luồng chính (mỗi bước một dòng) \***

```
Sinh viên xem tiến độ bằng chứng của dự án
Sinh viên chạy phân tích gap trên các bài đã đưa vào (30 credit)
Gap worker đề xuất candidate kèm câu trích nguyên văn và các bài possible counter từ OpenAlex
Sinh viên liên kết bằng chứng ủng hộ đã đọc và duyệt
Sinh viên và một thành viên khác đánh giá tính khả thi
Nhóm ghi nhận ủng hộ kèm lý do
Sinh viên thêm gap thành câu hỏi nghiên cứu Q2 trong kế hoạch
```

**Nhánh lỗi / ngoại lệ sẽ demo**

```
Gap bị đánh giá NOT_FEASIBLE hoặc closure check đã kết luận CLOSED: hệ thống từ chối ghi nhận ủng hộ (BR-95)
Thẩm định chuyên gia là tùy chọn, không chặn quyết định của nhóm
```

**Minh chứng (link diagram, test, traceability...)**

```
Activity diagram: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/docs/diagrams/report3/R3_WF02_Activity.svg
Test: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/apps/backend/src/modules/reports/__tests__/report5-v2-wf01-wf02.persistence.test.ts
Test closure check: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/tree/main/apps/backend/src/modules/gap-closure/__tests__
Cơ sở khoa học: bài ESV-Gap (AMI 2027) và GapCast-6G (INISCOM 2027); docs/gap-closure-protocol.md
```

---

## WF-04

**Tên workflow \***

```
WF-04 Xác minh vị trí học thuật của giảng viên (Lecturer position verification)
```

**Mục tiêu nghiệp vụ / kết quả đầu ra \***

```
Giảng viên nộp minh chứng vị trí để được xác minh. Sau khi admin duyệt, giảng viên được mở quyền hướng dẫn dự án và phản biện bản thảo; admin cũng có thể yêu cầu bổ sung hoặc từ chối.
```

**Sự kiện bắt đầu (trigger) \***

```
Giảng viên chưa xác minh nộp yêu cầu xác minh kèm minh chứng vị trí.
```

**Vai trò tham gia (actors) \***

```
Giảng viên; Quản trị viên (Administrator)
```

**Business rules / trạng thái quan trọng**

```
Minh chứng: 1 đến 6 file PDF.
BR-13: không được gửi yêu cầu mới khi đang có yêu cầu PENDING.
Chỉ yêu cầu PENDING mới được quyết định; người gửi không được tự duyệt.
Đổi vị trí hoặc cơ quan thì minh chứng cũ hết hiệu lực.
Trạng thái minh chứng: PENDING → VERIFIED / NEEDS_MORE_INFORMATION / REJECTED; đổi vị trí thì minh chứng cũ thành INVALIDATED.
```

**Luồng chính (mỗi bước một dòng) \***

```
Giảng viên chưa xác minh mở phần review và bị từ chối truy cập
Giảng viên nộp minh chứng vị trí (1 đến 6 file PDF)
Yêu cầu chuyển sang trạng thái PENDING
Admin đối chiếu minh chứng theo checklist
Admin duyệt, trạng thái thành VERIFIED
Giảng viên được mở quyền phản biện và hướng dẫn
```

**Nhánh lỗi / ngoại lệ sẽ demo**

```
Gửi yêu cầu thứ hai khi yêu cầu trước còn PENDING: bị từ chối (BR-13)
Admin yêu cầu bổ sung thông tin hoặc từ chối yêu cầu
```

**Minh chứng (link diagram, test, traceability...)**

```
Activity diagram: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/docs/diagrams/report3/R3_WF04_Activity.svg
Test: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/apps/backend/src/modules/academic-profiles/__tests__/position-verification.lifecycle.test.ts
Test: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/apps/backend/src/modules/academic-profiles/__tests__/admin-lecturer-verification-gate.persistence.test.ts
```

---

## WF-03

**Tên workflow \***

```
WF-03 Nộp bản thảo và phản biện kín (Manuscript submission and blind peer review)
```

**Mục tiêu nghiệp vụ / kết quả đầu ra \***

```
Tác giả nộp bản thảo và nhận một vòng phản biện kín theo rubric từ giảng viên đã xác minh. Mọi bản sửa và mọi vòng phản biện đều không sửa được và truy vết được về gap và bằng chứng gốc.
```

**Sự kiện bắt đầu (trigger) \***

```
Tác giả nộp bản thảo M1 (PDF) và gửi yêu cầu phản biện.
```

**Vai trò tham gia (actors) \***

```
Tác giả (sinh viên / nhà nghiên cứu); Giảng viên đã xác minh (reviewer)
```

**Business rules / trạng thái quan trọng**

```
Chỉ giảng viên đã xác minh mới được mời phản biện.
BR-12: thành viên dự án không được phản biện dự án của chính mình.
Giảng viên có 14 ngày để nhận lời mời.
Vòng phản biện đã nộp không sửa được ("Submitted responses are immutable"); mỗi bản sửa là một revision mới.
Phản biện theo rubric phiên bản 1.0.
```

**Luồng chính (mỗi bước một dòng) \***

```
Tác giả viết bản thảo M1, trích dẫn bằng chứng của gap từ WF-02
Tác giả nộp M1 dưới dạng PDF
Tác giả yêu cầu phản biện theo rubric v1.0
Tác giả chọn một giảng viên đã xác minh, không thuộc dự án
Giảng viên phản biện kín theo rubric
Giảng viên yêu cầu sửa lớn (major revision)
Tác giả nộp bản sửa mới
Tác giả truy ngược từ bản phản biện về gap và bằng chứng
```

**Nhánh lỗi / ngoại lệ sẽ demo**

```
Sửa một vòng phản biện đã nộp: bị từ chối với thông báo "Submitted responses are immutable"
Thành viên dự án tự phản biện dự án của mình: bị từ chối (BR-12)
```

**Minh chứng (link diagram, test, traceability...)**

```
Activity diagram: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/docs/diagrams/report3/R3_WF03_Activity.svg
Test: https://github.com/Khoa-Hoa-Technology-Solution-Company/lumi-gap/blob/main/apps/backend/src/modules/reviews/__tests__/report5-v2-wf03.persistence.test.ts
```
