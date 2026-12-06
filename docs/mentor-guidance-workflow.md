# Hướng dẫn nghiên cứu trong Mentor Workspace

## Audit source

| Phạm vi | Trước refactor | Thay đổi |
| --- | --- | --- |
| Trao đổi và tin nhắn | Câu hỏi, báo cáo, đề xuất và tin nhắn cùng dựa trên `MentorFeedback`. Form có bộ chọn loại và checkbox biến góp ý thành đề xuất. Chat đọc cả các nội dung chuyên môn. | Hiển thị riêng theo mục đích. API lọc theo sự kiện của thread trước khi phân trang. Form chỉ mở sau thao tác của người dùng. |
| Tiến độ | Hộp thoại đã có xem trước, kỳ báo cáo và snapshot. Trang chi tiết trộn số liệu, trao đổi và form đề xuất. | Giữ báo cáo và snapshot. Hiển thị nội dung, minh chứng rồi số liệu. Nút đề xuất riêng giữ liên kết tới nguồn. |
| Công việc | API đã có transaction tiếp nhận và dùng `ProjectTask`. UI cho phép xử lý đề xuất qua nhiều nút, và chế độ liên kết có thể gửi giá trị trống cho người thực hiện hoặc hạn. | Tiếp nhận qua hộp thoại tạo hoặc liên kết task. Từ chối và thu hồi có thao tác riêng. Chế độ liên kết giữ người thực hiện, hạn và bảo vệ liên kết nghiên cứu đang có. |
| Kết quả | Nhóm gửi được kết quả; giảng viên chưa có thao tác xác nhận hoặc yêu cầu bổ sung riêng. | Từng lần nộp có trạng thái phản hồi và ghi chú. Luồng bổ sung tạo lần nộp mới. Hàng đợi cá nhân phản ánh trạng thái phản hồi. |
| Tài liệu | Quyền xem tài nguyên được kiểm tra qua share, nhưng metadata minh chứng trong snapshot cũng cần được lọc khi đọc. | Tham chiếu mới cần share hợp lệ. Dữ liệu trả cho giảng viên lọc minh chứng và nguồn đã thu hồi. URL tới tài liệu mở đúng mục và vẫn đi qua endpoint kiểm tra quyền. |
| Đánh giá học thuật | Phiên bản tài liệu, yêu cầu đánh giá, rubric và lịch sử đã thuộc domain review. | Tab Đánh giá dùng luồng hiện có. Xác nhận kết quả công việc chỉ ghi vào nghiệp vụ hướng dẫn. |

## Luồng sau refactor

| Thao tác | Người thực hiện | Người xử lý tiếp | Nơi xử lý | API trong `/projects/:projectId/mentor-access/:accessId` | Kết quả lưu |
| --- | --- | --- | --- | --- | --- |
| Đặt câu hỏi hoặc góp ý | Nhóm hoặc giảng viên | Bên còn lại | Hướng dẫn → Trao đổi → chủ đề | `POST /feedback` | Chủ đề và sự kiện, thông báo tới bên còn lại |
| Trả lời trao đổi hoặc góp ý tiến độ | Hai bên theo quyền | Bên còn lại | Trao đổi hoặc Tiến độ → chi tiết | `POST /feedback` với `replyToId` | Phản hồi trong thread, thông báo mở đúng nội dung |
| Gửi báo cáo tiến độ | Thành viên dự án có quyền | Giảng viên được chọn | Hướng dẫn → Tiến độ → báo cáo | `POST /feedback` với `CHECK_IN` | Báo cáo và snapshot theo kỳ, sự kiện và thông báo |
| Đề xuất công việc độc lập hoặc từ nguồn | Giảng viên của kênh | Nhóm | Hướng dẫn → Công việc → đề xuất | `POST /feedback` với `taskProposal` | Đề xuất chờ tiếp nhận, nguồn được lưu nếu có |
| Tiếp nhận | Nhóm | Giảng viên theo dõi | Công việc → đề xuất và công việc dự án | `POST /feedback/:id/accept-task` | Đề xuất được chấp nhận cùng task mới hoặc liên kết thực tế, trong một transaction |
| Từ chối hoặc thu hồi | Nhóm từ chối hoặc giảng viên thu hồi | Bên còn lại | Công việc → đề xuất | `PUT /feedback/:id` | Trạng thái đóng, lý do và sự kiện. Thu hồi được phân biệt trong dữ liệu trả về |
| Báo cáo kết quả và gửi bổ sung | Nhóm | Giảng viên | Công việc → lịch sử kết quả, hoặc chi tiết task | `POST /feedback/:id/result` | Lần nộp mới có người gửi, trạng thái task lúc nộp và minh chứng có quyền |
| Yêu cầu bổ sung hoặc xác nhận | Giảng viên của kênh | Nhóm | Công việc → kết quả mới nhất | `POST /feedback/:id/result-review` | Phản hồi có người xác nhận, thời gian, kết luận và ghi chú. Trạng thái task độc lập |

## Dữ liệu và phân quyền

- `MentorFeedback`, `MentorAccessEvent` và `ProjectTask` vẫn là các bản ghi chính. Kết quả và quyết định của giảng viên dùng trạng thái trên bản ghi **lần nộp**, cùng sự kiện audit. Quyết định thu hồi dùng sự kiện riêng trên đề xuất đã đóng. Không cần migration cho các trường hợp này.
- Backend kiểm tra workspace, tư cách thành viên, giảng viên của kênh, quan hệ còn hiệu lực và share gắn đúng dự án. Việc nhận đề xuất, nộp và phản hồi kết quả dùng khóa transaction hiện có. Một lần nộp đã xác nhận không bị ghi đè.
- Tin nhắn trước khi chấp nhận lời mời tiếp tục dùng kênh riêng của lời mời. Hướng dẫn và chat sau khi chấp nhận dùng cùng hạ tầng hiện có với bộ lọc riêng.
- Bốn tab chính là Tổng quan, Hướng dẫn, Tài liệu và Đánh giá. Công việc của tôi và thư viện trên toàn bộ Mentor Workspace vẫn phục vụ nhiều dự án. Đường dẫn task theo dự án và đường dẫn đóng góp theo quyền vẫn truy cập được.
- Link cũ dùng `guidance=1&feedback=…` tiếp tục mở thread. Khi tải được thread, UI xác định mục từ dữ liệu và cập nhật query. Thông báo mới chỉ mang thông tin định tuyến, không chứa nội dung trao đổi.

Form theo ngữ cảnh áp dụng nguyên tắc công bố dần. Quyền được kiểm tra lại tại backend ở từng thao tác có tài nguyên. [Nielsen Norman Group](https://www.nngroup.com/articles/progressive-disclosure/) · [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

## Các file triển khai chính

- Giao diện và định tuyến dự án gồm `mentor-project-workspace.tsx`, `projects-workspace.tsx`, `mentor-access-workspace.tsx`, `mentor-research-guidance.tsx`, `mentor-guidance-compose-dialog.tsx`, `mentor-research-guidance.css` và `mentor-workspace.ts` trong locale.
- Các màn hình tái sử dụng gồm `research-progress-update-dialog.tsx`, `accept-mentor-proposal-dialog.tsx`, `report-task-result-dialog.tsx`, `mentor-message-thread.tsx`, `workspace-tasks.tsx` và các thành phần Đánh giá hiện có.
- Backend gồm `mentor-access.service.ts`, controller, routes và DTO tương ứng, cùng `mentor-workspace.service.ts` và `project-tasks.service.ts` cho các màn hình tổng hợp. Các kiểu chia sẻ nằm trong `mentor-access.ts`, `project-workspace.ts` và `notification.ts`.
- API web và link thông báo được cập nhật trong `mentor-access.api.ts`, `notification.service.ts` và `notification-destination.ts`.

## Phạm vi xác minh

Các luồng cùng dữ liệu thật được kiểm thử trên PostgreSQL cục bộ dành riêng cho QA. Những thay đổi này không cần chạy migration hay sửa dữ liệu đang dùng. Các kiểm thử kiểm tra trạng thái ghi nhận từ nghiệp vụ, không cấp điểm hoặc quyền đồng tác giả.

- 175 kiểm thử web đạt. Nhóm kiểm thử backend có 61 ca đạt và một ca trình duyệt cũ yêu cầu bật riêng.
- Chromium xác minh với bản Vite đã bundle, API thật và tài khoản QA trên PostgreSQL cô lập. Sinh viên gửi ở desktop 1440 px, giảng viên trả lời trên mobile 390 px. Đã kiểm tra Back, Forward, reload và chiều rộng nội dung. Một số lượt chạy qua Vite dev gặp lỗi DOM khi mở màn hình; lượt kiểm tra riêng và lượt chạy chung trên bản preview đã đạt.
- ESLint cho các file TypeScript thay đổi, build shared types, Vite bundling và kiểm tra bundle budget đều đạt. Lệnh build đầy đủ và typecheck toàn workspace còn lỗi ngoài phân hệ tại `apps/web/src/pages/admin/users.tsx` và `apps/backend/src/modules/admin/admin.service.ts`. Các lỗi này cần được xử lý trước khi build đầy đủ.
