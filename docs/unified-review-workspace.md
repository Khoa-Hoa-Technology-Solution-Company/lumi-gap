# Không gian phản biện thống nhất của LumiGap

## A. Kết quả audit

- Review Workspace dùng hai bộ nhập liệu với các trường nhận xét và quyết định trùng nhau. Một góp ý phát sinh từ tiêu chí có thể khiến mentor phải quay lại tab riêng để xem toàn bộ yêu cầu.
- Luồng gửi bản thảo cho mentor từng gắn sẵn biểu mẫu hệ thống. Việc suy ra hình thức đánh giá từ giao diện hoặc từ kết quả gửi khiến yêu cầu góp ý, lựa chọn biểu mẫu và quyết định cuối khó phân biệt.
- Luồng góp ý dành cho mentor cần chấp nhận một góp ý hợp lệ làm nội dung gửi. Validation của đánh giá theo tiêu chí vẫn yêu cầu nhận xét tổng quan, tiêu chí bắt buộc và kiểm tra liêm chính nếu chính sách áp dụng. Những nghĩa vụ này được xác định từ yêu cầu, biểu mẫu và quyết định.
- Mức độ góp ý từng quyết định luôn mục nào bắt buộc xử lý. Cả phần gửi lại của sinh viên và phần xác nhận của mentor giờ dùng cùng quy tắc về nghĩa vụ xử lý.
- Quyền xem tài liệu dựa trên assignment, quan hệ hướng dẫn và phiên bản đã giao. Gửi một trích đoạn giới hạn tài liệu ở PDF trích đoạn và giới hạn quyết định chấp thuận ở bản thảo đầy đủ.

## B. Trước và sau

| Thành phần cũ | Giữ, gộp hoặc bỏ | Implementation mới | Lý do |
| --- | --- | --- | --- |
| Hai tab Góp ý bản thảo và Đánh giá theo tiêu chí | Gộp | Một bộ chọn biểu mẫu ở đầu trang. Góp ý tự do mở Tổng kết trực tiếp | Một điểm chọn cách đánh giá |
| Tiêu chí, Liêm chính, Yêu cầu chỉnh sửa và Tổng kết | Gộp | Tối đa ba tab Tiêu chí, Liêm chính và Tổng kết khi dùng biểu mẫu | Giữ điều hướng theo nội dung đang làm |
| Nhiều trường nhận xét và hai bộ quyết định | Gộp | Một nhận xét chung, một danh sách góp ý và một quyết định trong Tổng kết | Mentor nhập mỗi ý một lần |
| Điểm mạnh và vấn đề cần cải thiện | Giữ phần đọc | Bản ghi cũ hiển thị trong mục mở rộng | Giữ nguyên phản hồi đã ghi |
| Góp ý trong tiêu chí và yêu cầu chỉnh sửa riêng | Gộp | Tiêu chí, liêm chính và Tổng kết cùng chỉnh sửa mục góp ý trong draft | Một mục có một nội dung và cùng trạng thái |
| Nhiều chỉ báo tiến độ và nút mở Tổng kết | Gộp | Thanh dưới có trạng thái ngắn, danh sách việc còn thiếu, lưu nháp và gửi | Có thể đi thẳng tới mục cần bổ sung |
| PDF, vòng trước và so sánh phiên bản | Giữ | Hai pane trên desktop và một pane chuyển tab trên màn hình hẹp | Giữ ngữ cảnh bản thảo và để thanh gửi trong khung nhìn |

## C. Thay đổi kỹ thuật

| Khu vực | File chính và trách nhiệm |
| --- | --- |
| Review Workspace | `review-workspace.tsx`, `review-workspace.css`, `mentor-workspace-shell.css` điều phối pane, lưu nháp, tab, lịch sử và gửi phản hồi. Tái sử dụng `AssignedRevisionReader`, `PreviousFeedbackPanel`, `PreviousRevisionPanel`, `RevisionCompareView` và luồng xác nhận gửi hiện có. |
| Thành phần đánh giá | `review-template-selector-dialog.tsx`, `compact-rubric-matrix.tsx`, `review-integrity-checklist.tsx`, `mentor-review-outcome.tsx`, `review-feedback-items.tsx` và `review-readiness.ts` dùng một trạng thái phản hồi. Bộ chọn vẫn truy vấn thư viện biểu mẫu có sẵn. |
| Hiển thị cho nhóm và mentor | `review-request-detail.tsx`, `mentor-review-follow-up.tsx`, `previous-revision-panel.tsx`, `revision-response-text.tsx`, `submission-feedback-panel.tsx`, `mentor-follow-up-helpers.ts`, `submission-review-status.ts`, `revision-comparison.ts`, `scientific-review-model.ts`, `system-rubric-i18n.ts` và bản dịch `mentor-workspace.ts`, `submission-detail.ts`. Giải trình giữ văn bản và liên kết HTTP(S) có thể mở. |
| API và nghiệp vụ | `reviews.api.ts`, `review.routes.ts`, `review.service.ts`, `review-request.service.ts`, `mentor-review-request.ts`, `academic-review.rules.ts`, `scientific-review.rules.ts`, `notification-messages.ts`. API nhận `mentorOutcome`, pin phiên bản tài liệu, vòng phản biện, phiên bản biểu mẫu và thời điểm sửa draft. DTO cũ tiếp tục hoạt động. |
| Gửi và gửi lại bản thảo | `mentor-manuscript-dialog.tsx`, `mentor-manuscript.schema.ts`, `mentor-manuscript.service.ts`, `submission.service.ts`. Luồng gửi bản thảo trực tiếp mặc định góp ý tự do. Yêu cầu đánh giá chính thức gắn biểu mẫu đã xuất bản phù hợp với loại tài liệu. |
| Kiểu dữ liệu dùng chung | `mentor-manuscript.ts`, `research-review.ts`, `scientific-review.ts` và `submission-history.ts` mô tả mục đích của yêu cầu, quyết định, phiên bản biểu mẫu tùy chọn và nghĩa vụ xử lý của từng mục. |
| PostgreSQL | `review.prisma` và migration `20261205130000_optional_mentor_review_template` cho phép `template_version_id` rỗng đối với góp ý mentor tùy chọn và thêm `review_revision_items.requires_action` có thể rỗng. Mục cũ suy ra nghĩa vụ từ mức độ khi trường này rỗng. Migration chạy sau `20261205120000_mentor_review_purpose` của đợt trước trong worktree. |
| Kiểm thử hồi quy | Các bộ `apps/web/src/features/reviews/__tests__`, `apps/backend/src/modules/reviews/__tests__/mentor-review-workflow.persistence.test.ts` và `apps/backend/src/modules/submissions/__tests__/mentor-manuscript.persistence.test.ts` bao phủ chọn biểu mẫu, kiểm tra quyền, góp ý, nộp lại và dữ liệu cũ. |

## D. Quy trình và phân quyền

| Thao tác | Người thực hiện | Quyền | Validation | Dữ liệu lưu | Màn hình người nhận | Bước tiếp theo |
| --- | --- | --- | --- | --- | --- | --- |
| Gửi để góp ý hoặc đánh giá chính thức | Tác giả được phép | Thành viên có quyền gửi bản thảo và mentor có quan hệ hướng dẫn phù hợp | PDF hoặc snapshot hợp lệ. Đánh giá chính thức dùng bản đầy đủ và biểu mẫu đã xuất bản | Yêu cầu, assignment, phiên bản PDF và mục đích đánh giá | Hàng đợi của mentor | Mở phiên bản đã giao |
| Chọn hoặc đổi biểu mẫu | Mentor được giao | Assignment đang cho phép đánh giá. Biểu mẫu hợp lệ theo quyền sở hữu hoặc chia sẻ | Kiểm tra phiên bản và draft hiện tại. Xác nhận nếu tiêu chí hoặc liên kết cần đặt lại. Đổi biểu mẫu ở vòng sau cần lý do | Pin biểu mẫu của vòng đang mở, nhận xét chung và các góp ý được giữ | Mentor thấy biểu mẫu hiện tại, nhóm nhận thông báo khi biểu mẫu đổi ở vòng sau | Tiếp tục cùng draft |
| Gửi phản hồi | Mentor được giao | Quyền đánh giá phiên bản và vòng hiện tại | Góp ý tự do cần ít nhất một nhận xét, góp ý hoặc vấn đề liêm chính có giải trình hợp lệ. Biểu mẫu áp dụng tiêu chí và kiểm tra bắt buộc. Mục bắt buộc còn treo từ vòng trước phải được xử lý | Phản hồi bất biến, có rubric nếu dùng biểu mẫu | Nhóm xem kết quả và các mục cần xử lý | Nhóm xử lý trong dự án theo quyết định đã gửi |
| Yêu cầu chỉnh sửa và gửi lại | Mentor được giao | Cùng quyền đánh giá | Ít nhất một mục bắt buộc mới hoặc còn hiệu lực. Hình thức đánh giá đi theo yêu cầu và biểu mẫu của vòng | Phản hồi, yêu cầu chỉnh sửa và trạng thái chờ nộp lại | Nhóm thấy từng mục và thao tác gửi bản sửa | Chuẩn bị phiên bản mới và giải trình |
| Gửi phiên bản đã chỉnh sửa | Tác giả được phép | Quyền nộp phiên bản cho đúng yêu cầu | Phiên bản mới hợp lệ và phản hồi cho từng mục bắt buộc. Hỗ trợ giải trình và dán liên kết minh chứng | Phiên bản mới, phản hồi của nhóm và trạng thái chờ mentor xác nhận | Mentor thấy vòng kế tiếp, phản hồi và so sánh phiên bản | Xác nhận hoặc mở lại từng mục |
| Chấp thuận nội bộ | Mentor được giao | Phiên bản là bản đầy đủ và vòng dùng biểu mẫu | Hoàn thành tiêu chí và kiểm tra liêm chính áp dụng. Đã giải quyết các mục bắt buộc, nghi vấn chặn và minh chứng bắt buộc | Quyết định chấp thuận nội bộ gắn phiên bản | Nhóm thấy trạng thái đánh giá nội bộ | Thực hiện quy trình công bố riêng nếu phù hợp |

## E. Xác minh

- Backend build, kiểm tra biên PostgreSQL-only và typecheck đã qua. Web build gồm typecheck, Vite production build và kiểm tra ngân sách bundle. ESLint trên các file TypeScript thay đổi và `git diff --check` đã qua.
- 174 test web cho review và submission và 43 unit test backend review đã qua.
- Hai bộ tích hợp gửi bản thảo và vòng phản biện trên PostgreSQL cô lập đã qua 31 bài, 2 bài trình duyệt cần cờ riêng bị bỏ qua. Bộ hồi quy mentor, peer và legacy đã qua 46 bài, 2 bài bị bỏ qua. Hai bộ dùng chung một số bài mentor nên các số này được báo riêng.
- Chromium kiểm tra ở 1920 × 1080, 1440 × 900, 1366 × 768, 1280 × 720, 820 × 1180 và 390 × 844. Fixture dùng PDF 24 trang, 10 tiêu chí, 10 góp ý và tiêu đề dài. Phạm vi gồm chế độ sáng và tối, nút gửi trong khung nhìn, gửi góp ý tự do, đổi biểu mẫu và phía sinh viên trong hai trạng thái gửi phản hồi và cần gửi lại.
- Một lần chạy tích hợp gặp giới hạn 15 giây của tiến trình trích PDF khi nhiều bộ kiểm tra chạy đồng thời. Chạy lại trên PostgreSQL cô lập đã qua. Cấu hình timeout vẫn theo giá trị hiện hành.

## F. Phạm vi xác minh và quyết định tương thích

- UI được kiểm tra trên Vite cổng 8081 từ worktree này bằng API fixture. Persistence và phân quyền được kiểm tra riêng bằng PostgreSQL và dịch vụ compiler cục bộ. Cổng 8080 trỏ đến checkout khác.
- Desktop dùng hai pane độc lập. Trên tablet và mobile, nút chuyển PDF và đánh giá dùng chung draft đang mở. Thanh gửi nằm ngoài vùng cuộn.
- Vòng mới tiếp tục dùng biểu mẫu đã chọn khi phù hợp. Tiêu chí và liêm chính được đánh giá trên phiên bản mới theo chính sách áp dụng. Điểm và trạng thái liêm chính của vòng cũ được giữ trong lịch sử.
- Luồng tạo yêu cầu qua API cũ giữ hành vi tự gắn biểu mẫu mặc định để tương thích với caller hiện có. Gửi bản thảo trực tiếp là luồng dùng mặc định góp ý tự do.
- Trạng thái production chưa được kiểm tra. Các migration trong lần xác minh được áp dụng trên cơ sở dữ liệu thử nghiệm riêng.
