# Hồ sơ nghiên cứu và dự án công khai

## Các vấn đề đã sửa

- Tab hồ sơ nghiên cứu từng cộng các danh sách ORCID, công trình ghim, dự án và đóng góp. DOI cũng từng được dùng để xếp tài liệu vào nhóm bài báo.
- Dự án công khai từng đọc README từ kế hoạch đang soạn. Hồ sơ cá nhân từng lấy mô tả nội bộ của dự án và trạng thái bản nộp riêng tư. Số liệu hướng dẫn công khai có thể phản ánh tải công việc riêng tư.
- Dữ liệu của thành viên cũ và các xác nhận đóng góp theo phiên bản cần được lấy từ hồ sơ nguồn.

## Dữ liệu và luồng hiển thị

- **Hồ sơ nghiên cứu** có bốn nhóm độc lập gồm công bố khoa học, dự án, sản phẩm và đóng góp đã xác nhận. Preprint, dataset, phần mềm và tài liệu khác xuất hiện với loại hình tương ứng.
- **Dự án công khai** có tổng quan, nhóm, sản phẩm, công bố và tổng kết. Nội dung của từng mục đến từ phần giới thiệu đã lưu, quyết định công khai tài nguyên và sự đồng ý của người liên quan.
- Chủ dự án cấu hình trang tại **Thành viên → Cài đặt → Quyền riêng tư**. Mỗi sản phẩm phải chọn phiên bản, mức công khai và mô tả nếu có. Ngày công khai tùy chọn dùng UTC.
- Tại **Hồ sơ nghiên cứu → Dự án nghiên cứu**, mỗi người có thể công khai hoặc thu hồi vai trò và thành quả đã xác nhận của mình. Lịch sử thành viên do dữ liệu thành viên, khoảng thời gian tham gia và quan hệ với cố vấn xác định.
- Cài đặt trang và đồng ý cá nhân được lưu dưới dạng sự kiện trong Research Evidence Ledger. Sản phẩm, phiên bản và công bố tham chiếu mã nguồn hiện có. Không có migration.
- Backend đọc từ PostgreSQL theo lô. Bản xem trước dùng cùng truy vấn công khai. Cấu hình, nhãn và liên kết riêng tư không nằm trong danh sách trường công khai.

## Quy tắc đếm

| Chỉ số | Điều kiện |
| --- | --- |
| Công bố khoa học | Công bố thuộc loại học thuật và có liên kết tác giả phù hợp. Gộp theo DOI chuẩn hóa hoặc mã học thuật đã đối chiếu. ORCID tự khai báo có nhãn riêng. |
| Dự án | Một mã dự án cho mỗi chủ hồ sơ, với vai trò và quyền xem tương ứng. |
| Sản phẩm | Một mã sản phẩm có đóng góp đã xác nhận gắn đúng phiên bản. Loại nguồn bên ngoài khỏi số sản phẩm cá nhân và số sản phẩm do dự án tạo hoặc xử lý. |
| Đóng góp | Hồ sơ legacy đã được người phù hợp xác nhận, hoặc phiên bản hiện tại đã được chấp nhận bởi người độc lập với người khai và người được ghi nhận. |

Các tổng số được tính sau khi lọc quyền và gộp danh tính, trước khi phân trang. Các tiêu chí đánh giá và tỷ lệ phân bổ trong dự án không tạo thêm hồ sơ đóng góp. Công trình ghim có thể bổ sung thông tin nguồn cho cùng DOI đã liên kết. Mã tác giả từ nguồn xuất bản và xác nhận của tác giả ở đúng bản thảo có thể liên kết công bố khi đủ quyền hiển thị.

## Quyền truy cập

| Đối tượng | Phạm vi |
| --- | --- |
| Chủ dự án | Cài đặt và thu hồi trang, chọn từng tài nguyên của dự án. |
| Thành viên hiện tại | Quyền workspace hiện có và chia sẻ thông tin của mình. |
| Cố vấn | Tài nguyên theo phạm vi hướng dẫn và chia sẻ thông tin của mình. |
| Người từng tham gia | Lịch sử và quyền lợi đã ghi nhận của mình, kể cả quyền thu hồi chia sẻ. |
| Chủ hồ sơ | Quyền riêng tư, quản lý dữ liệu ORCID và xem trước với quyền khách. |
| Khách | Trường được phép theo hồ sơ, dự án, tài nguyên, loại khán giả và sự đồng ý. |
| Quản trị viên | Quyền theo nghiệp vụ quản trị hiện có. |

**Riêng tư** trả 404 cho khách. **Công khai tóm tắt** chỉ trả thông tin giới thiệu cơ bản. **Công khai** cho phép trả các mục phong phú nếu có nội dung và được phép. Chọn sản phẩm để hiển thị trên LumiGap không đổi quyền của kho bên ngoài. Bản mới cần phê duyệt lại nếu lựa chọn đang trỏ tới bản cũ.

## Hợp đồng API

| API | Thay đổi |
| --- | --- |
| `GET /projects/:id?preview=public` | Trả cùng bản giới thiệu như khách, gồm `publicResearch` khi cấu hình cho phép. |
| `PUT /projects/:id` | Chủ dự án có thể lưu `publicSettings` và chọn `PUBLIC_SUMMARY` hoặc `PUBLIC`. |
| `PUT /projects/:id/public-participation` | Nhận `{ allowed: boolean }` cho chính người gọi. |
| `GET /academic-profiles/me`, `/:userId`, `/by-handle/:handle` | Nhận `portfolioPage` tùy chọn. `portfolio` trả danh sách đã lọc và tổng số độc lập, 15 mục mỗi nhóm trên một trang. |

API công khai gửi `Cache-Control: private, no-store` và phân biệt khán giả theo xác thực. Hồ sơ công khai không chứa khóa lưu trữ, bản nộp nội bộ, thư của nhà xuất bản, nội dung đóng góp riêng hay mã ORCID riêng tư trong bản ghi công bố.

## Tệp triển khai

- Backend tại `modules/projects/public-research-project.ts`, `project.service.ts`, `project.controller.ts`, `project.routes.ts`, `research-output.service.ts`, `research-publication-outcome.service.ts`.
- Backend tại `modules/academic-profiles/academic-portfolio.service.ts`, `academic-profile.service.ts`, `academic-profile.controller.ts`, `academic-featured-works.service.ts`, `orcid-featured-visibility.ts`.
- Web tại `features/academic-profile/components/research-portfolio.tsx`, `academic-profile-view.tsx`, `featured-works-editor.tsx`, các API/hook của hồ sơ và trang `public-academic-profile.tsx`.
- Web tại `features/projects/components/public-project-view.tsx`, `public-research-presentation.tsx`, `project-public-settings-fields.tsx`, `project-settings-form.tsx`, các màn hình chỉnh sản phẩm/công bố, API/hook của dự án và các trang `project-detail.tsx`, `projects-workspace.tsx`.
- Contract tại `packages/shared-types/src/project.ts`, `academic-profile.ts` và `research-trust.ts`. Kiểm thử tại `academic-portfolio.persistence.test.ts` và các bài kiểm thử hồ sơ, cài đặt dự án liên quan.
- Thẻ và hồ sơ đóng góp riêng tại `research-project-card.tsx`, `personal-contribution-profile.tsx` và `contribution-detail-drawer.tsx`. Lịch sử hướng dẫn và quyền truy cập tại `mentorship-history.ts`, `research-closeout.service.ts` và `contribution-protection.service.ts`.

## Thẻ dự án và hồ sơ đóng góp riêng

- Thẻ chi tiết dùng số liệu theo phạm vi của người xem. Chủ hồ sơ còn quyền thành viên xem quy mô và tổng kết quả nội bộ. Khách xem kết quả đã duyệt công khai. Tổng công bố và sản phẩm của nhóm được đặt riêng với số hồ sơ đã xác nhận của cá nhân. Thẻ dự án hiện tên cố vấn đang hướng dẫn theo quyền xem và tối đa hai tiêu đề công bố hoặc sản phẩm mỗi loại, với liên kết đến danh sách đầy đủ.
- Thẻ thu gọn dùng cho dự án đang lập kế hoạch, hoạt động hoặc tạm dừng khi phạm vi hiển thị chưa có kết quả. Cài đặt chia sẻ trong thẻ giải thích đối tượng xem và nội dung từng chế độ trước khi thay đổi đồng ý.
- Liên kết hồ sơ đóng góp riêng mở theo dự án từ trang cá nhân. Trang này sử dụng endpoint lịch sử cá nhân, có thể xuất JSON đầy đủ và gửi yêu cầu đính chính hoặc phản đối qua Research Integrity. Audit của dự án tiếp tục là bề mặt quản trị riêng.
- Trạng thái hướng dẫn dùng quyết định closeout đã lưu. Lịch sử thiếu quyết định hiện trạng thái đã kết thúc. Việc dự án hoàn thành về sau không đổi trạng thái của quan hệ đã kết thúc. Hồ sơ riêng giữ nhận xét và đánh giá do chính cố vấn gửi, với liên kết tài liệu tuân theo phạm vi truy cập còn hiệu lực.

## Chạy kiểm thử cục bộ

- Bộ kiểm thử PostgreSQL cô lập và UI Chrome chạy bằng `node apps/backend/scripts/test-mentor-workspace.mjs --portfolio-only --portfolio-browser`. Bật web local tại cổng 8080 trước khi chạy.
- Hồi quy ORCID, hồ sơ, Research Outcomes và Contribution Evaluation chạy bằng `node apps/backend/scripts/test-mentor-workspace.mjs --portfolio --portfolio-regression`.
- Ảnh kiểm thử desktop và mobile được lưu tại `apps/web/.cache/portfolio-qa`. Dữ liệu trong ảnh là dữ liệu kiểm thử từ PostgreSQL cô lập.

## Kết quả kiểm thử

- Năm ca portfolio qua HTTP và PostgreSQL cô lập. Lượt bật Chrome đã kiểm tra giao diện ở 1440 × 900 và 390 × 844, với tiếng Việt giao diện sáng và tiếng Anh giao diện tối. Ca tích hợp dùng dữ liệu thật trong cơ sở dữ liệu kiểm thử, bao gồm chủ dự án, thành viên, cố vấn, cố vấn cũ và khách.
- Kiểm tra ba mức `PRIVATE`, `PUBLIC_SUMMARY`, `PUBLIC`, thu hồi chia sẻ, lưu lịch sử sau khi kết thúc hướng dẫn, xuất hồ sơ và tạo yêu cầu đính chính sau khi mất quyền workspace.
- Bộ hồi quy PostgreSQL gồm 87 ca qua và 2 ca bỏ qua. 34 ca web tập trung đã qua. Build backend và frontend, typecheck và lint các tệp triển khai đã qua.

## Giới hạn

- Dữ liệu cũ thiếu định danh tác giả hoặc xác nhận phù hợp vẫn có thể được ghim hay hiển thị dưới dạng tự khai báo khi có quyền. Hệ thống không tự gán quyền tác giả từ tên giống nhau.
- Tính phản biện của công trình chưa được xác nhận độc lập. Metadata do nhà cung cấp trả về, loại công trình và nguồn xác nhận tác giả được trình bày riêng.
- Liên kết ngoài phản ánh quyết định công khai của dự án. Liên kết đã duyệt cần là HTTPS ổn định, không phụ thuộc tham số truy cập. Quyền tại nơi lưu trữ bên ngoài do chủ tài nguyên quản lý.
- Thu hồi được áp dụng ở truy vấn tiếp theo. Khách đã có bản sao tải trước đó vẫn có thể giữ bản sao của họ.
- Crossref dùng phản hồi mô phỏng trong kiểm thử định danh. GitHub được kiểm tra ở tầng quyền và route bằng fixture, với kết nối production nằm ngoài lượt kiểm thử này.
