# Góp ý bản thảo và đánh giá học thuật trong Mentor Workspace

Kiểm tra source tại `303965d3`, gồm merge của nhánh chia sẻ PDF theo phần. Điểm vào là `/mentor-workspace?view=reviews`.

## A. Kết quả audit

- Form góp ý nhanh gửi cùng lúc `feedbackOnly`, `commentOnly` và danh sách góp ý. API hiểu `commentOnly` theo hợp đồng cũ và từ chối danh sách đó. API còn đòi nhận xét tổng quan trong khi giao diện cho phép gửi một góp ý cụ thể.
- Cả hai chế độ dùng chung điểm, nhận xét, kết luận và liêm chính. Payload gửi góp ý nhanh từng mang theo câu trả lời rubric và kết quả kiểm tra từ bản nháp đánh giá. Tín hiệu sẵn sàng cũng gộp thiếu tiêu chí, kiểm tra liêm chính, kết luận và yêu cầu vòng trước thành thiếu trường tổng kết.
- Tiêu chí, nội dung tổng kết, các yêu cầu chỉnh sửa và mục liêm chính đều có chỗ nhập lại cùng một vấn đề. Các biểu mẫu lớn cùng xuất hiện khiến giảng viên phải cuộn nhiều mới tới nội dung cần sửa.
- Một yêu cầu đã gửi giữ `templateVersionId` tại thời điểm tạo. Các rubric v1 có thể vẫn gồm 10 tiêu chí. Các assignment legacy thiếu template dùng bộ fallback 10 dòng trong `review.constants.ts`. Migration catalog v2 đã đặt phiên bản đang hoạt động cho 7 loại tài liệu. Yêu cầu mới dùng phiên bản đang hoạt động theo loại bản thảo. Giao diện dịch tên hệ thống khi hiển thị và dùng nguyên văn nội dung rubric cá nhân hoặc dự án.

## B. Thành phần giao diện

| Thành phần trước đây | Xử lý | Cách dùng hiện tại |
| --- | --- | --- |
| Nhận xét tổng quan, điểm mạnh, điểm cần cải thiện | Gộp | Mentor nhập vào một trường. Lịch sử và bản nháp có nội dung cũ vẫn hiển thị các trường legacy đã có dữ liệu. |
| Danh sách yêu cầu sửa ở tab riêng và bản sao trong Tổng kết | Gộp | Một danh sách `ReviewRevisionItem`. Có thể thêm, chỉnh sửa và mở từ Tổng kết, tiêu chí liên quan hoặc mục liêm chính liên quan. |
| Rubric và liêm chính bắt buộc trong góp ý nhanh | Bỏ khỏi luồng góp ý | Chọn bước tiếp theo. Khi phát hiện vấn đề, mentor có thể yêu cầu nhóm làm rõ liêm chính. |
| Chấm rubric và kiểm tra liêm chính chính thức | Giữ | Ba khu vực Tiêu chí, Liêm chính và Tổng kết. Tiêu chí và mục liêm chính mở chi tiết tại chỗ. Footer định vị trực tiếp vấn đề cần bổ sung. |
| PDF, đối chiếu phiên bản, nhận xét và yêu cầu vòng trước | Giữ | Đọc đúng PDF được giao, rà các mục cần xác minh và so sánh phiên bản bằng trình đọc hiện có. |

## C. Hợp đồng và persistence

- `mentor-manuscript-dialog.tsx`, `mentor-manuscript.schema.ts`, `mentor-manuscript.service.ts` và `mentor-review-request.ts` chuyển mục đích nhóm chọn vào `ReviewRequest.formalReviewRequired`. Yêu cầu chính thức giữ template đã gắn. Bản trích phù hợp cho góp ý. Với yêu cầu góp ý chia sẻ PDF đầy đủ, mentor có thể mở đánh giá học thuật bằng biểu mẫu đủ quyền. Một vòng đã gửi theo quy trình học thuật và yêu cầu nộp lại giữ điều kiện học thuật cho vòng kế tiếp.
- `review.service.ts`, `review.routes.ts`, `scientific-review.rules.ts`, `review-readiness.ts` và `research-review.ts` thống nhất kiểm tra nội dung góp ý, bước tiếp theo và giải thích liêm chính. API đọc được payload legacy, giữ dữ liệu hai chế độ trong bản nháp và chỉ đưa dữ liệu thuộc chế độ được gửi vào kết quả. Token thời gian bản nháp, phiên bản mẫu, số vòng, ID hiện vật và khóa gửi lại bảo vệ các lần lưu cạnh tranh và retry.
- `review-workspace.tsx` dùng `ReviewFeedbackItems` cho các điểm nhập góp ý của mentor. `CompactRubricMatrix` và `ReviewIntegrityChecklist` chỉ mở chi tiết đang xem. Một góp ý liên kết đủ nội dung có thể làm căn cứ cho điểm thấp hoặc mục liêm chính. `PreviousFeedbackPanel`, `PreviousRevisionPanel`, `RevisionCompareView` và `AssignedRevisionReader` tiếp tục phục vụ việc đọc và rà soát.
- `review-request-detail.tsx`, `submission-feedback-panel.tsx` và DTO lịch sử hiển thị bước tiếp theo, tài liệu, vòng và kết quả. Lịch sử lấy tiêu chí từ phiên bản biểu mẫu đã dùng ở từng vòng.
- Migration `20261205120000_mentor_review_purpose` bổ sung mục đích yêu cầu, chế độ và hành động đã chọn, bản nháp làm rõ liêm chính và liên kết mục liêm chính trên bản ghi góp ý. Kết luận `COMPLETE` biểu thị đã hoàn tất đánh giá học thuật và chưa xác nhận sẵn sàng. Migration là bổ sung và không chuyển đổi kết quả hoặc điểm cũ.

## D. Các bước từ mentor đến nhóm

| Hành động | Người thực hiện | Điều kiện | Kết quả lưu | Thông báo và bước tiếp theo |
| --- | --- | --- | --- | --- |
| Chỉ gửi góp ý | Mentor được phân công | Có nhận xét, góp ý hợp lệ hoặc đã xác minh vòng sửa | Kết thúc vòng, lưu góp ý vào đúng phiên bản | Chủ dự án và đồng tác giả còn quyền nhận phản hồi để cân nhắc áp dụng |
| Nhóm tự chỉnh sửa | Mentor được phân công | Có mục cụ thể cần xử lý | Kết thúc vòng, lưu `SELF_REVISE` và cùng danh sách góp ý | Nhóm thấy nội dung cần sửa và có thể ghi chú cá nhân trên trình duyệt |
| Chỉnh sửa và gửi lại | Mentor rồi tác giả | Có yêu cầu sửa hợp lệ mới hoặc còn tồn tại. Tác giả phản hồi từng mục bắt buộc và chọn phiên bản mới | `REVISION_REQUESTED` rồi `RESUBMITTED`, giữ mục sửa gốc và phản hồi theo phiên bản | Nhóm nhận yêu cầu sửa. Mentor nhận bản mới để so sánh, xác nhận hoặc mở lại từng mục |
| Hoàn tất đánh giá học thuật | Mentor được phân công | Hoàn thành tiêu chí và liêm chính theo template, có nhận xét tổng quan | Kết luận, tiêu chí, liêm chính và góp ý gắn với vòng được giao | Nhóm nhận kết quả. Chi tiết rubric và liêm chính có thể mở theo nhu cầu |
| Xác nhận sẵn sàng nội bộ | Mentor được phân công | Có PDF đầy đủ, đủ tiêu chí, đủ minh chứng và đã giải quyết các mục chặn | Chỉ xác nhận phiên bản đang được đánh giá theo quy tắc hiện tại | Nhóm xem kết quả sẵn sàng nội bộ |

Thông báo dùng cùng transaction với kết quả và khóa chống trùng. Quyền truy cập phiên bản và minh chứng dựa trên assignment, phạm vi bản thảo và quan hệ mentor còn hiệu lực. Góp ý và đánh giá được ghi nhận như hoạt động phản hồi hoặc đánh giá, với mã vòng và phiên bản làm căn cứ.

## E. Trải nghiệm sau refactor

- Mentor mở góp ý nhanh, nhập một mục, chọn **Nhóm tự chỉnh sửa** và gửi. Nhóm thấy việc cần làm ngay cả khi phần nhận xét tổng quan để trống.
- Khi đánh giá chính thức, mentor mở từng tiêu chí để chấm và tạo góp ý ngay tại đó. Góp ý đã có xuất hiện trong Tổng kết. Một mục liêm chính có thể ghi **Chưa đủ minh chứng** và chặn kết luận sẵn sàng nội bộ.
- Khi nhận phiên bản đã sửa, mentor dùng các phản hồi đã lưu để xác minh từng mục. Nếu vòng góp ý đã xử lý đủ, mentor có thể hoàn tất dựa trên kết quả xác minh. Vòng đánh giá chính thức tiếp tục áp dụng yêu cầu của biểu mẫu đã gắn.

## F. Kiểm chứng

Các bài kiểm tra tích hợp sử dụng PostgreSQL riêng do runner tạo. Cả 203 migration đã chạy qua. Hai lượt kiểm tra thực hiện 59 bài tích hợp riêng biệt, gồm luồng bản trích PDF, đồng tác giả, quyền truy cập theo phiên bản, gửi đồng thời, xác minh vòng sửa, đánh giá học thuật và peer review. Hai ca dùng chế độ fixture tương tác được bỏ qua trong lệnh tích hợp mặc định.

- 165 test web ở Reviews và Submissions, 43 unit test backend ở Reviews và 4 kiểm tra PostgreSQL runtime đã qua. Build shared-types, backend và web, typecheck và ESLint các file TypeScript thay đổi đều qua. Vite vẫn báo cảnh báo kích thước bundle.
- Playwright mở luồng mentor với API fixture ở 1920 × 1080, 1440 × 900, 1366 × 768, 1280 × 720, 820 × 1180 và 390 × 844. Hai chế độ hiển thị đúng với PDF 24 trang, rubric 10 tiêu chí và tiêu đề dài. Đã kiểm tra giao diện sáng, tối, không tràn ngang và nút gửi trong viewport. Ca 1366 × 768 gửi một góp ý chọn Nhóm tự chỉnh sửa và mở được kết quả sau gửi.
- Browser kiểm tra giao diện bằng API fixture. Kiểm tra quyền của mentor, chủ dự án và đồng tác giả dùng API thật và PostgreSQL tách riêng.

## G. Phạm vi triển khai

- Ghi chú của sinh viên khi nhóm tự sửa lưu theo người dùng trên trình duyệt. Trạng thái xác nhận của mentor thuộc luồng yêu cầu gửi lại.
- Mục làm rõ liêm chính trong phản hồi hiển thị cho nhóm có quyền. Báo cáo nhạy cảm đi qua Trung tâm liêm chính học thuật hiện có.
- Thay đổi ở worktree của PR 179. Cơ sở dữ liệu kiểm thử đã nhận migration. Dịch vụ đang phục vụ cổng 8080 chạy từ checkout `D:\lumi-gap`, nên cần dùng checkout có bản sửa và áp dụng migration tại môi trường đó để xem thay đổi trên phiên localhost hiện tại.
- Một lần chạy gộp unit đã lấy cả suite persistence trên DB phát triển và dừng ở schema cũ. Teardown của suite đã dọn fixture của lần chạy đó. Các lượt trên đã được kiểm chứng lại bằng bộ lọc unit hoặc DB tách riêng.
