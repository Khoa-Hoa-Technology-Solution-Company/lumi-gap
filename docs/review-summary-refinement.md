# Tinh gọn Tổng kết phản biện

## Kết quả audit

Thanh tiến độ từng lặp số tiêu chí ở đầu panel, trên tab và trong Tổng kết. Điểm trọng số và thống kê liêm chính cũng có bản sao trong phần xác nhận gửi. Hai trường điểm mạnh và hạn chế xuất hiện cạnh nhận xét tổng quan. Mức sửa chung của mentor từng được suy từ mức độ của các góp ý bắt buộc.

## Thành phần sau khi tinh gọn

| Thành phần | Thay đổi |
| --- | --- |
| Nhận xét tổng quan | Một textarea ở đầu Tổng kết. Điểm mạnh và hạn chế đã lưu trước đây vẫn đọc được trong mục ghi chú cũ mở rộng. |
| Góp ý & chỉnh sửa | Một danh sách cùng một nút Thêm góp ý. Form chỉ mở cho mục đang nhập hoặc chỉnh sửa. Có thể sửa hoặc xóa từ dòng đã thu gọn khi còn là nháp. |
| Tiêu chí & dẫn chứng | Mở khi cần gắn tiêu chí hoặc trích nguyên văn. Góp ý phát sinh từ tiêu chí giữ liên kết có sẵn. Với rubric chấm điểm hoặc định tính, mentor có thể chuyển nhận xét của tiêu chí thành nội dung góp ý. Đối với PDF, mentor có thể lấy số trang hiện tại làm vị trí. |
| Kết luận đánh giá | Radio ở cuối Tổng kết. Mức độ chỉnh sửa chung hiện ngay dưới nhóm radio khi chọn Chỉnh sửa và gửi lại. Nếu chưa có yêu cầu bắt buộc thì mở sẵn một mục nháp để nhập. |
| Điểm và liêm chính | Điểm nằm trong tab Tiêu chí của biểu mẫu có thang điểm. Tab Liêm chính giữ checklist và tiến độ áp dụng. |
| Điều kiện gửi | Footer dùng một trạng thái và một danh sách các điều kiện còn thiếu. Mỗi dòng có hành động tới đúng trường hoặc tab. Xác nhận gửi hiển thị kết luận, mức sửa chung nếu có và số góp ý. |

## File và hợp đồng dữ liệu

- `apps/web/src/pages/reviews/review-workspace.tsx` và `review-workspace.css` tổ chức thứ tự nội dung, hiển thị điểm và điều hướng tới lỗi.
- `apps/web/src/features/reviews/components/review-feedback-items.tsx` dùng chung trạng thái góp ý giữa Tổng kết và tiêu chí, đồng thời thu gọn các trường dẫn chứng.
- `apps/web/src/features/reviews/components/mentor-review-outcome.tsx` và `apps/web/src/i18n/locales/mentor-workspace.ts` cung cấp radio, mức sửa chung và nhãn Anh–Việt.
- `packages/shared-types/src/research-review.ts`, `apps/backend/src/modules/reviews/review.routes.ts` và `review.service.ts` nhận `revisionSeverity` chỉ với quyết định gửi lại. API lưu mức chung qua `overallAssessment` hiện có. Báo cáo kết quả đã lưu của phía sinh viên tiếp tục đọc trường này.
- Các bản nháp và kết quả lịch sử tiếp tục dùng các trường đã lưu. Caller cũ dùng `mentorAction` vẫn được xử lý theo hợp đồng cũ.
- Các bài hồi quy thay đổi nằm trong `compact-rubric-workspace.test.tsx`, `compact-integrity-review.test.tsx` và `mentor-manuscript.persistence.test.ts`.

## Môi trường xác minh

Kiểm thử giao diện dùng Chromium với API fixture qua cổng 8081 từ worktree. Các kích thước kiểm tra gồm 1920 × 1080, 1440 × 900, 1366 × 768, 1280 × 720, 820 × 1180 và 390 × 844. Fixture kiểm tra form trống, thứ tự ba phần, trường dẫn chứng thu gọn, mức sửa chung, tải lại nháp và thanh gửi trong khung nhìn.

Build frontend và backend, typecheck, lint trên các file thay đổi và 176 bài test web đã qua.

Kiểm thử persistence, quyền truy cập và gửi lại dùng PostgreSQL cô lập. 31 bài đã qua, 2 bài cần cấu hình trình duyệt riêng được bỏ qua. Phạm vi gồm mức sửa chung lưu độc lập với độ ưu tiên góp ý, sinh viên nhận đúng kết quả, biểu mẫu bắt buộc và quyền truy cập phiên bản PDF.

Cổng 8080 phục vụ checkout `D:\lumi-gap` riêng, với hợp đồng API phản biện cũ. Phạm vi lần này là worktree chứa refactor Review Workspace thống nhất.
