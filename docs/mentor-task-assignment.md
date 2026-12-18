# Giao công việc hướng dẫn

## Audit và quyết định

- `MENTOR_CHAT` cho phép dùng kênh hướng dẫn và gửi yêu cầu cho nhóm. `TASKS_SUGGEST` cho phép góp ý về tài nguyên công việc đã chia sẻ. `TASKS_VIEW` giới hạn vào tài nguyên được chia sẻ. Cố vấn có cấu hình `ADVISOR` và `MENTOR_CHAT` được giao việc mặc định khi quan hệ có hiệu lực, kể cả quan hệ được lưu từ trước. Cấu hình khác cần quyền `TASKS_ASSIGN` đã được cấp cùng với `MENTOR_CHAT`.
- `ProjectTask` có một người thực hiện. Tạo task qua cùng hạ tầng sửa đổi của task board. Khi giao trực tiếp, `ProjectTask.createdById` là giảng viên và `MentorFeedback.status` là `ASSIGNED`. Mode nhóm chỉ chuyển sang `ACCEPTED` sau khi nhóm tạo hoặc liên kết task.
- `MentorFeedback` lưu yêu cầu và chỉ dẫn tới `ProjectTask` qua liên kết đã có. Sự kiện nguồn lưu bối cảnh trao đổi hoặc báo cáo. Tài liệu tùy chọn tham chiếu quyền chia sẻ cùng dự án và quan hệ. Khi thu hồi quyền chia sẻ, nội dung giao việc vẫn mở được theo quyền của kênh.
- Trạng thái thực hiện và từng lần nộp kết quả độc lập. Mentor có thể yêu cầu bổ sung rồi xác nhận lần nộp mới nhất. Sau khi công việc được cập nhật hoặc bắt đầu, nhóm trao đổi yêu cầu điều chỉnh trong thread và dùng thao tác cập nhật task của dự án. Thu hồi trước khi bắt đầu lưu phiên bản, lý do và thông báo, rồi ẩn task khỏi bảng đang hoạt động.
- Hành động giao việc ghi sự kiện hướng dẫn, actor tạo task và lần phân công ban đầu. Hoàn thành, nộp và phản hồi lưu các actor riêng. Các hành động này không cấp điểm đóng góp, tác giả hay kết quả đánh giá học thuật.
- Đường dẫn cũ có `tab=overview&guidance=1&guidanceSection=proposals` dùng `tab=chat&channel=mentors` và giữ tham số dự án, cố vấn, nội dung và đường quay lại.

## Chuỗi thao tác

Các API hướng dẫn dưới đây có tiền tố `/projects/:projectId/mentor-access/:accessId`.

| Hành động | Người thực hiện | Quyền | API | Nơi người nhận xử lý | Dữ liệu |
| --- | --- | --- | --- | --- | --- |
| Gửi yêu cầu chung | Giảng viên của kênh | Quan hệ hiệu lực, `MENTOR_CHAT` | `POST /feedback` | Công việc hướng dẫn, chi tiết yêu cầu | `MentorFeedback` chờ tiếp nhận |
| Tiếp nhận, tạo hoặc liên kết | Thành viên nhóm | Quyền đóng góp dự án | `POST /feedback/:id/accept-task` | Bảng việc và Công việc hướng dẫn | Một `ProjectTask`, bản ghi tiếp nhận |
| Giao trực tiếp | Giảng viên của kênh | Quan hệ hiệu lực và quyền giao việc theo cấu hình | `POST /assignments` | Thông báo mở đúng task, Công việc của tôi, bảng dự án | Một `ProjectTask`, nguồn `ASSIGNED`, lịch sử tạo |
| Trao đổi về yêu cầu hoặc hạn | Thành viên và giảng viên của kênh | Quyền trao đổi | `POST /feedback` với `replyToId` | Thread của công việc | Phản hồi và thông báo |
| Nộp kết quả hoặc bổ sung | Người đang được giao trực tiếp, hoặc thành viên có quyền với đề xuất nhóm | Thành viên dự án và kênh hướng dẫn còn hiệu lực | `POST /feedback/:id/result` | Chi tiết công việc hướng dẫn | Một bản ghi cho mỗi lần nộp |
| Yêu cầu bổ sung, xác nhận | Giảng viên của kênh | Quyền trao đổi và bản ghi thuộc đúng quan hệ | `POST /feedback/:id/result-review` | Chi tiết công việc và thread | Phản hồi gắn vào đúng lần nộp |
| Thu hồi trước khi bắt đầu | Giảng viên đã giao | Quyền giao việc theo cấu hình, phiên bản gốc, chưa có kết quả hoặc công việc con | `POST /feedback/:id/withdraw-assignment` | Thông báo, chi tiết task lưu lịch sử | Task xóa mềm, nguồn `WITHDRAWN` |

## Migration

`20261204170000_mentor_direct_assignment` bổ sung hai trạng thái hướng dẫn, khóa ngoại cho tài liệu liên quan và index của liên kết task. Không backfill quyền hay chuyển trạng thái dữ liệu cũ. Áp dụng theo quy trình Prisma deploy của dự án trước khi chạy API trên cơ sở dữ liệu mục tiêu.

## Các điểm tích hợp

- Quyền, DTO và bộ lọc giao việc nằm trong `packages/shared-types/src/mentor-access.ts`. Dữ liệu hiển thị của task và thông báo nằm trong `project-workspace.ts` và `notification.ts` cùng package.
- Hành động giao và thu hồi nằm trong `mentor-access.routes.ts`, `mentor-access.controller.ts`, `dto/mentor-access.schema.ts` và `mentor-access.service.ts`. `project-task-write.ts`, `project-tasks.service.ts` và `workspace-access.ts` dùng chung ghi task, lịch sử và thông báo. `project.service.ts` thông báo chủ dự án khi người thực hiện rời nhóm. `mentor-workspace.service.ts` cập nhật cách tổng hợp việc đã thu hồi.
- `mentor-guidance-compose-dialog.tsx` dùng chung form cho Công việc, Trao đổi và Tiến độ. `mentor-research-guidance.tsx` hiển thị danh sách, chi tiết và hành động theo quyền. `mentor-project-workspace.tsx` và `mentor-workspace-navigation.ts` xử lý Tổng quan và đường dẫn cũ.
- Các biểu mẫu lời mời thông báo quyền giao việc mặc định trước khi quan hệ có hiệu lực. `academic-support.tsx` mở tài liệu liên quan từ đường dẫn có quyền.
- `workspace-tasks.tsx`, `workspace-task-board.tsx` và các phần báo cáo kết quả hiện có sử dụng cùng task. `notification.service.ts` và `notification-destination.ts` chuyển đúng ID task tới ngăn chi tiết. Nhãn tiếng Anh và tiếng Việt nằm trong `apps/web/src/i18n/locales/mentor-workspace.ts`.

## Xác minh

| Kiểm tra | Kết quả |
| --- | --- |
| Build web và backend, typecheck cả hai | Đạt |
| ESLint các file thay đổi | Đạt |
| Kiểm thử web về hướng dẫn, lời mời, điều hướng, thông báo và Công việc của tôi | 146 đạt |
| Bộ backend chính | 7 đạt, gồm một ca Chromium |
| Regression backend về Mentor Workspace, phạm vi quan hệ, schema và đóng góp | 46 đạt, một ca trình duyệt có cờ riêng được bỏ qua |
| Migration PostgreSQL | Đạt trên bản sao schema cô lập |
| Chromium desktop và mobile với Vite preview | Mở URL cũ, giao trực tiếp, xem việc được giao, mở đúng task từ thông báo, đổi trạng thái, gửi kết quả, yêu cầu bổ sung, gửi lại và xác nhận |

Cơ sở dữ liệu phát triển `lumigap_db` còn 17 migration trước migration giao việc. Các bài kiểm thử chạy trên cơ sở dữ liệu riêng, với những người dùng và bản ghi test riêng.
