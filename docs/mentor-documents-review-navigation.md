# Tài liệu và đánh giá trong Không gian giảng viên

## Kết quả audit

Sidebar trước đây có hai mục riêng. Thư viện tài liệu tổng hợp nội dung được chia sẻ và phiên bản đọc được qua lượt phân công đánh giá. Review Center chứa lời mời, yêu cầu đã gửi, các lượt đang xử lý và lịch sử. Trang dự án có thêm một danh sách phản biện riêng, mở qua mã sản phẩm thay vì mã yêu cầu đánh giá. Thư viện lấy phiên bản cao nhất và yêu cầu mới nhất theo ngày từ hai danh sách độc lập, nên có thể ghép nhầm hai bản ghi.

## Điều hướng mới

- Sidebar có một mục **Tài liệu & đánh giá**. Hai tab mở trực tiếp bằng `view=resources` và `view=reviews`.
- Tab tài liệu hiển thị phạm vi xem hoặc góp ý. Yêu cầu đánh giá liên quan hiển thị theo từng yêu cầu và phiên bản. Nếu có nhiều yêu cầu, người dùng chọn từ danh sách ngắn. Mở tài liệu dùng đúng yêu cầu hoặc lượt phân công có quyền đọc phiên bản được hiển thị.
- Tab yêu cầu tái sử dụng Review Center. Bộ lọc trạng thái dùng URL và giữ **Đã gửi** cùng **Lịch sử**. Mẫu rubric nằm trong hành động phụ. Các link từ reviewer, thông báo, trang yêu cầu và bản thảo giữ mã đối tượng và đích quay lại phù hợp.
- Hai tab **Tài liệu** và **Đánh giá** của dự án dùng cùng thư viện và Review Center với phạm vi dự án. Chi tiết chia sẻ và góp ý theo quyền vẫn mở theo `mentorAccess` và `mentorShare`. Các hành động phân xử và bản giao cũ được giữ ở cuối tab đánh giá của dự án.
- `view=review`, `view=review-request`, `view=review-entry` và `view=manuscript` tiếp tục xử lý các đích cũ. Bộ đọc theo lượt phân công dùng cùng truy vấn quyền như màn hình làm đánh giá.

## Quyền và dữ liệu

Quyền chia sẻ quyết định nội dung tác giả đã chủ động mở cho cố vấn. Góp ý thông thường tiếp tục sử dụng kênh gắn với tài nguyên. Đánh giá học thuật dùng yêu cầu và lượt phân công đang có. Một yêu cầu chờ tiếp nhận có thể hiện bên cạnh phần tài liệu đã chia sẻ, còn tệp của phiên bản đánh giá vẫn đi qua quyền đọc của reviewer. Thu hồi chia sẻ và kết thúc quyền đánh giá được xử lý theo quyền tương ứng. Thay đổi không yêu cầu migration.

## Các file triển khai

| Phần | File chính |
| --- | --- |
| Sidebar, tab, breadcrumb | `app-single-sidebar.tsx`, `mentor-workspace.tsx`, `mentor-workspace-navigation.ts`, `use-review-page-navigation.ts` |
| Thư viện và phạm vi dự án | `mentor-paper-sharing.tsx`, `mentor-project-workspace.tsx`, `mentor-access-workspace.tsx` |
| Yêu cầu và trình đọc | `review-dashboard.tsx`, `review-workspace.tsx`, `mentor-review-entry.tsx`, `mentor-review-follow-up.tsx`, `reviews.api.ts` |
| Dữ liệu truy vấn | `mentor-shared-resources.ts`, `review-request.service.ts`, `packages/shared-types/src/mentor-access.ts` |
| Bản dịch | `apps/web/src/i18n/locales/mentor-workspace.ts` |

## Xác minh

- Build và typecheck web, backend cùng ESLint các file thay đổi đã đạt.
- 224 bài kiểm thử frontend đạt, gồm điều hướng cũ, thư viện, các đích từ thông báo, phản biện, trao đổi và luồng dự án của sinh viên.
- 36 bài kiểm thử backend đạt trên PostgreSQL cô lập, gồm luồng tiếp nhận, gửi yêu cầu chỉnh sửa, nộp lại, hoàn tất, quyền reviewer, thu hồi và giới hạn theo phiên bản. Một ca fixture tương tác tùy chọn được bỏ qua.
- Chromium trên bản Vite preview đã kiểm tra giao diện desktop tiếng Anh và mobile tiếng Việt, chuyển tab, giữ bộ lọc sau reload, Back/Forward và mở đúng yêu cầu từ danh sách.
