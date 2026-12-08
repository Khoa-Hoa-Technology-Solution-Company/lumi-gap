# Kết quả nghiên cứu

## Vấn đề đã sửa

- Danh sách sản phẩm, hồ sơ công bố và hoàn tất từng cho phép một số người có quan hệ cũ đọc dữ liệu cả dự án.
- API sản phẩm có xử lý tệp ở service, nhưng tuyến HTTP chỉ nhận JSON. Tải xuống trả địa chỉ lưu trữ và dữ liệu phiên bản có thể chứa khóa lưu trữ.
- Một số DOI, tag và SHA rút gọn từng được đánh dấu cố định mà thiếu kiểm chứng. Phiên bản mới đếm phiên bản cũ trước khi khóa dự án.
- Cập nhật công bố chấp nhận trạng thái xác minh từ client. Giao diện đổi trạng thái sang đã công bố khi tra DOI. Lần nộp thiếu đối chiếu dự án, bản thảo và phiên bản.
- Cài đặt dự án cho phép chọn đã hoàn thành qua API cập nhật thông thường. Luồng hoàn tất cũng từng gộp tạm dừng, kết quả nghiên cứu và lưu trữ.

## Thiết kế

Kết quả nghiên cứu có hai mục, Sản phẩm nghiên cứu và Công bố khoa học. Tại **Nhóm & cài đặt → Quản lý dự án**, chủ dự án có thể tạm dừng, hoàn tất, kết thúc sớm, mở lại, lưu trữ và khôi phục. Liên kết hoàn tất cũ chuyển đến mục này.

Sản phẩm do nhóm tạo, sản phẩm phát triển từ nguồn khác và tài nguyên đầu vào được phân loại riêng. Danh sách chỉ đếm nhóm thứ nhất trong tổng số sản phẩm do nhóm tạo. Sản phẩm hoặc phiên bản có thể liên kết HTTPS, DOI, tài nguyên LumiGap hoặc tệp tối đa 25 MB. Tệp được kiểm tra ở máy chủ, tính SHA-256 và tải về dưới dạng tệp đính kèm. Notebook và mã nguồn được lưu như dữ liệu.

Tham chiếu GitHub dùng kết nối hiện tại. Chọn repository, nhánh, commit hoặc release chỉ ghi nhận liên kết. Kiểm tra SHA đầy đủ gọi GitHub qua quyền của người đang ghi nhận. Nhánh là tham chiếu có thể thay đổi, release tag và DOI là định danh phiên bản chưa xác minh. Bản lưu bản thảo và tệp có checksum là những phiên bản có thể đối chiếu. Liên kết nguồn nghiên cứu lưu định danh và phiên bản tại thời điểm ghi nhận. Hồ sơ đóng góp có thể dẫn đến phiên bản sản phẩm như một minh chứng.

Công bố theo dõi từng venue và quy trình nộp. Mã bài nộp độc lập với DOI. Nộp lại cùng quy trình lưu phiên bản bản thảo mới trong lịch sử lần nộp. Preprint có vòng đời đăng và rút riêng. Sai khác với hồ sơ tác giả bản thảo tạo cảnh báo đối chiếu. Máy chủ chỉ gắn nhãn **Khớp metadata Crossref** khi DOI, loại tài liệu, tiêu đề, venue và tác giả đáp ứng đối chiếu. Khi DOI đã có trong corpus, giao diện dẫn đến bản ghi tương ứng. Gợi ý hồ sơ học thuật yêu cầu DOI đã khớp metadata và hiện diện trong bản ghi ORCID chính thức đã kết nối của chính người xem, cùng tên tác giả phù hợp. Người dùng tự xác nhận thay đổi hồ sơ.

Vòng đời dự án độc lập với lần nộp bài. Hoàn tất tạo sự kiện trong cùng giao dịch với cập nhật trạng thái. Kết thúc sớm giữ mã trạng thái dự án tương thích với dữ liệu cũ và lưu kết quả riêng trong hồ sơ hoàn tất. Cảnh báo công việc, đóng góp và vụ việc liêm chính chỉ hỗ trợ quyết định. Hồ sơ cũ và sự kiện mở lại được giữ trong lịch sử. Dự án đã hoàn thành tiếp tục xử lý bản thảo và công bố theo quyền. Lưu trữ khóa ghi sản phẩm, vẫn cho phép người có thẩm quyền cập nhật công bố. Luồng liêm chính và chứng cứ dùng chính sách riêng hiện có.

## API

| Tuyến dưới `/api/v1/projects/:id` | Thay đổi |
| --- | --- |
| `GET /research-outputs` | Kiểm tra quyền thành viên hiện tại. Phiên bản trả định danh và trạng thái đối chiếu, cùng metadata tệp được phép thấy. |
| `POST /research-outputs`, `POST /research-outputs/:outputId/versions` | Nhận JSON hoặc multipart với trường `payload` chứa JSON và trường `file`. Hỗ trợ `internalRef`, `linkedRefs`, `clientKey` và `expectedVersion` khi thêm phiên bản. |
| `PATCH /research-outputs/:outputId` | Chủ dự án cập nhật metadata và nhãn truy cập. `expectedUpdatedAt` phát hiện thay đổi đồng thời. |
| `GET /research-outputs/:outputId/download?version=1` | Trả nội dung tệp về qua API được xác thực với `Content-Disposition: attachment` và `Cache-Control: private, no-store`. Contract cũ trả JSON chứa địa chỉ tải. |
| `GET /outcome-references` | Các lựa chọn tài nguyên thuộc đúng dự án cho form ghi nhận. |
| `GET/POST /publication-attempts`, `PATCH /publication-attempts/:attemptId` | Lưu lần nộp, phiên bản, thời điểm xảy ra, người ghi nhận và lịch sử. Client có thể yêu cầu `checkDoiMetadata`. `verificationState` và `metadataSource` do máy chủ quyết định. |
| `POST /publication-outcomes/lookup-doi` | Tra cứu Crossref theo chính sách tra cứu bên ngoài của dự án. |
| `GET /completion-readiness`, `POST /complete`, `POST /reopen` | Các tuyến vòng đời dùng quyền chủ dự án. Hoàn tất nhận `limitations`, `clientKey` và `expectedVersion`. Tạm dừng và lưu trữ sử dụng hành động riêng. |
| `GET /contributions/research-artifact` | Có thể mở `RESEARCH_OUTPUT_VERSION` nếu người xem còn quyền với sản phẩm. |

## Phân quyền

| Đối tượng | Sản phẩm | Công bố | Vòng đời |
| --- | --- | --- | --- |
| Chủ dự án | Xem, tạo, thêm phiên bản, sửa metadata, tải tệp theo chính sách | Tạo, cập nhật, ủy quyền, sửa lịch sử có lý do | Hoàn tất, kết thúc sớm, tạm dừng, mở lại, lưu trữ, khôi phục |
| Thành viên hiện tại | Đọc theo nhãn truy cập, tạo sản phẩm và thêm phiên bản cho sản phẩm mình ghi nhận | Đọc | Theo dõi trạng thái dự án |
| Người phụ trách công bố được ủy quyền | Quyền thành viên tương ứng | Cập nhật đúng lần nộp được giao khi còn là thành viên | Theo dõi trạng thái dự án |
| Mentor hoặc cựu thành viên | Dùng luồng chia sẻ tài nguyên và hồ sơ đóng góp cá nhân vốn có | Dùng quyền đối với bản thảo hoặc phản biện đã được cấp | Theo quyền dự án hiện tại |
| Quản trị viên | Kiểm tra bằng sổ kiểm toán theo nhiệm vụ | Kiểm tra bằng sổ kiểm toán theo nhiệm vụ | Kiểm tra bằng sổ kiểm toán theo nhiệm vụ |
| Người xem công khai | Theo bản tóm tắt dự án và nguồn công khai bên ngoài | Dùng trang nguồn công khai | Theo bản tóm tắt dự án |

Quyền xem bản thảo và file được kiểm tra ở từng tuyến. Hồ sơ đóng góp không cấp quyền trực tiếp đến tệp nguồn. Kho R2 mặc định dùng cho tệp công khai không phải đích tải lên của sản phẩm mới.

## Lưu trữ và tương thích

Dùng bảng PostgreSQL `research_evidence_events` hiện có. Không cần migration. Dữ liệu bổ sung nằm trong JSON của các sự kiện. Bản ghi cũ được đọc lại, với các tuyên bố xác minh thiếu căn cứ từ API cũ hạ về tự khai báo trong view công bố. Phiên bản giữ định danh cũ theo ID sự kiện nếu thiếu ID phiên bản. Luồng khôi phục nhận diện cả kiểu hoàn tất và lưu trữ kết hợp trước đây.

Khi `STORAGE_PROVIDER=r2`, có thể đặt `R2_PRIVATE_BUCKET` thành bucket riêng đã tắt public access. Khóa R2 cần quyền cho bucket đó. Khi không cấu hình bucket riêng, tệp mới ở thư mục riêng trong volume uploads của backend, cần sao lưu cùng dữ liệu dự án. Các tệp đã lưu tiếp tục dùng vị trí cũ dưới quyền kiểm soát của API tải xuống. Các đối tượng từng ghi trong bucket công khai trước đây vẫn cần được kiểm tra quyền ở hạ tầng nếu từng được phát hành ngoài API này.

Chưa có loại share trực tiếp dành riêng cho Research Output hoặc Publication Attempt trong hệ thống share của mentor. Không cấp quyền xem hai danh sách đó thông qua liên kết đến bản thảo đã chia sẻ. Quyền lợi cựu thành viên tiếp tục đi qua hồ sơ đóng góp cá nhân hiện có. Tính năng công bố chưa tạo workflow cấp chứng nhận độc lập, nên thao tác thông thường chỉ đi đến tự khai báo, có minh chứng hoặc khớp metadata ngoài.

## Mã nguồn và kiểm thử

- Giao diện | `project-outcomes-workspace.tsx`, `research-outputs-panel.tsx`, `output-github-reference.tsx`, `publication-attempts-panel.tsx`, `project-research-completion.tsx`, `project-lifecycle-section.tsx`, `project-detail.tsx`, `research-outcomes.api.ts`.
- Backend | `research-output.service.ts`, `research-publication-outcome.service.ts`, `research-closeout.service.ts`, `project.routes.ts`, `project.controller.ts`, `project.service.ts`, `file-storage.service.ts`, `upload.ts`, `env.ts`, `github.schema.ts`, `research-ledger.service.ts`.
- Liên kết minh chứng | `project-contributions.ts`, `research-trust.ts`, `contribution-evidence.ts`, `work-contributions.service.ts`, `project-contributions.routes.ts`, `project-contributions.schema.ts`, `research-contribution-projection.ts`, `contribution-evidence-composer.tsx`, `contribution-artifact-link.tsx`.
- Kiểm thử | `research-outcomes.persistence.test.ts` chạy trong suite PostgreSQL cô lập. `research-outcomes.spec.ts` kiểm tra điều hướng và thao tác UI với dữ liệu mô phỏng. Test GitHub và Crossref dùng phản hồi giả lập. HTTP upload và tải tệp dùng endpoint thực với PostgreSQL cô lập.

Kết quả kiểm tra local gồm 84 test web, 76 test trong suite PostgreSQL và 3 test Playwright đều đạt. Suite PostgreSQL bỏ qua 4 ca trình duyệt tùy chọn cũ. Typecheck web và backend, lint các module chính, build web, biên dịch backend và kiểm tra đường dẫn runtime PostgreSQL đã qua. Kiểm tra GitHub, Crossref và R2 production cần môi trường và tài khoản tương ứng.
