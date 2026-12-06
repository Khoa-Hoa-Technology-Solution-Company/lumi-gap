# Đo phần viết bản thảo và gợi ý Contribution

Triển khai ngày 28/10/2026. Chức năng bổ sung dữ liệu tự động cho [đánh giá đóng góp V1](project-contribution-evaluation-v1-spec.md).

## Luồng sử dụng

1. Trong bản thảo, mở **Đóng góp của bản thảo → Xem minh chứng kỹ thuật**.
2. Chọn **Lưu phiên bản và tính phần viết**. Các thay đổi được đồng bộ trước khi tạo snapshot. Worker `ai-jobs` tính báo cáo bằng BullMQ.
3. Chọn **Toàn bản thảo** hoặc **Theo tệp** để xem số từ và tỷ lệ trên phạm vi đang chọn. Nếu cú pháp LaTeX cho phép xác định ranh giới, có thể xem từng mục và mở đúng tệp, dòng trong phiên bản đã lưu. Báo cáo giữ số liệu của snapshot khi bản thảo được sửa tiếp.
4. Chọn **Tạo bản nháp đóng góp từ báo cáo** và rà soát vai trò CRediT. Form đóng góp hiện có mở với người tham gia đủ quyền, mô tả có thể sửa và minh chứng theo phạm vi báo cáo. Có thể lưu riêng tư khi chưa có vai trò. Trước khi gửi, chọn vai trò phù hợp với công việc đã làm. Cùng tài khoản mở lại bản nháp đã tạo từ báo cáo đó. Một tài khoản khác không thể khai báo lặp từ cùng báo cáo.
5. Kiểm tra hồ sơ và người tham gia, gửi xác nhận theo quy trình hiện tại. Khi lập đánh giá kết quả, mở **Gợi ý phần tham gia từ bản thảo**, xem mức bao phủ rồi chủ động chọn điền gợi ý. Có thể sửa tỷ lệ hoặc bỏ tham chiếu.
6. Chủ dự án xác nhận trọng số; từng người xác nhận dữ liệu đánh giá. Công việc còn phản đối/chưa đủ xác nhận không được cộng điểm.

## Công thức

Thuật toán `RETAINED_WRITING_V1` đo phần văn bản còn lại trong một phiên bản, không cộng dồn số phím gõ hay số lượt sửa.

Với mỗi từ, số ký tự chữ/số/dấu kết hợp thuộc tài khoản nào quyết định phần của tài khoản đó. Ví dụ A viết `cats`, B đổi `c` thành `b`: từ `bats` phân cho A 0,75 và B 0,25 từ quy đổi. B không nhận toàn bộ từ hoặc đoạn văn.

```text
wordCredit(i, word) = attributedCharacters(i, word) / countedCharacters(word)
retainedWords(i) = Σ wordCredit(i, word)

overallShare(i) = retainedWords(i) / totalProseWords
suggestedWritingParticipation(i) = retainedWords(i) / Σ retainedWords(known accounts)
```

Mỗi từ có 1000 đơn vị nguyên. Phân phần lẻ trong từ và quy đổi sang basis points bằng phương pháp phần dư lớn nhất, xử lý hòa theo ID tăng dần. Tổng đơn vị của các thành viên, nguồn GitHub đã kiểm tra và nguồn chưa rõ bằng tổng số từ × 1000. Báo cáo hiển thị độ bao phủ gồm thành viên và GitHub. Gợi ý tham gia trong lớp đánh giá tiếp tục dùng phần ghi nhận theo tài khoản.

Tỷ lệ theo tệp và theo mục dùng tổng từ của phạm vi tương ứng. Mỗi từ thuộc đúng một mục trong tệp. Phần trước mục đầu tiên được tính riêng và phần của subsection không đếm lại ở section cha. Với cấu trúc LaTeX mơ hồ hoặc báo cáo cũ thiếu chi tiết, có thể xem tổng theo tệp.

Ví dụ 10 từ, A có 4, B có 2, chưa rõ người thêm 4: giao diện báo A 40%, B 20% trên toàn văn bản và mức bao phủ 60%. Gợi ý tham gia trong phần xác định được là A 66,67%, B 33,33%. Phần chưa rõ không được tự gán cho ai. Các tỷ lệ này chỉ áp dụng cho kết quả viết đang đánh giá.

Sau khi nhóm xác nhận, Contribution tiếp tục dùng `Σ trọng số kết quả × phần tham gia đã xác nhận`. Số từ không tự quyết định trọng số, chất lượng hoặc tỷ lệ đóng góp toàn nghiên cứu.

## Nguồn gốc và chống tính nhầm

- Backend ghi các khoảng ID/ký tự mới thực sự được tích hợp vào Yjs, gắn tài khoản đã xác thực. Gửi lại update hoặc gửi full state không nhận lại chữ cũ.
- Giữ nguồn của phần trùng trong thao tác thay thế bằng so khớp đầu/cuối và LCS token có giới hạn 200.000 ô. Chỉ chuyển nguồn của ký tự thực sự bị thay thế; chèn thêm cụm giống một cụm vẫn còn trong bài được ghi cho người chèn. Không chạy LCS bậc hai trên tài liệu lớn; phần giữa không xác định được khi vượt giới hạn được để chưa rõ nguồn.
- Đề xuất được duyệt ghi phần thêm mới cho người đề xuất; người bấm duyệt không nhận phần viết đó. Nội dung giữ nguyên trong đề xuất vẫn dẫn về nguồn cũ.
- Giữ bộ đệm nguồn của các đoạn vừa xóa, tối đa 500.000 ký tự mỗi file, để thao tác khôi phục/undo không chuyển phần viết sang người khôi phục. Mỗi đoạn trong bộ đệm chỉ được khôi phục nguồn một lần, tránh dùng lại nguồn của đoạn đã khôi phục cho các bản sao mới. Nếu lịch sử không đủ hoặc chuỗi dẫn nguồn quá sâu, để chưa rõ thay vì đoán.
- Đồng bộ thay đổi các vùng cần thiết trong Yjs để giữ ID của nội dung còn lại. Một lần đổi tên tệp với nội dung khớp duy nhất giữ ID tệp. Khi xác minh được ref và blob GitHub, phần mới ghi repository, branch, commit, tệp và người thao tác. Nguồn GitHub được tính riêng với phần viết của tài khoản.
- Khi GitHub chỉ chèn thêm vào vùng dài có nhiều từ lặp, bộ so khớp kiểm tra vị trí sớm nhất và muộn nhất có thể của từng token. Nếu hai vị trí trùng, ký tự đó giữ nguồn đã ghi nhận. Trường hợp mơ hồ dùng nguồn đã xác minh của phần nhập hoặc để chưa rõ.
- Bản merge có nội dung khác blob GitHub, gói nhập thiếu metadata GitHub có thể kiểm chứng, template và dữ liệu cũ thiếu lịch sử có thể chứa phần chưa rõ nguồn. Khôi phục snapshot giữ nguồn gốc đã lưu. Source bundle xuất ra chỉ chứa dữ liệu bản thảo.
- Chỉ theo file chính và các liên kết `\input{...}` / `\include{...}` dạng đường dẫn cố định, mỗi file một lần. Không theo liên kết nằm trong ví dụ verbatim, comment, công thức, preamble hoặc sau `\end{document}`. File nháp không được đưa vào bản thảo không cộng điểm. Chỉ đếm `.tex`/`.txt`; bỏ `.bib`, preamble, nội dung sau `\end{document}`, chú thích mã, công thức và các cấu trúc LaTeX phổ biến đã nhận diện.
- Báo cáo hoàn tất bất biến tại database. Snapshot lưu trạng thái Yjs và các khoảng nguồn riêng; khi lịch sử bình luận vượt giới hạn sao lưu toàn bộ, dùng bản lưu phần viết riêng, không cắt đầu vào tính toán.
- Cùng một bản thảo chỉ gắn vào một kết quả viết trong lớp đánh giá, kể cả qua nhiều snapshot. Muốn cập nhật phải sửa kết quả đó; không cộng nhiều snapshot tích lũy như các công việc khác nhau.
- Báo cáo giữ khoảng thời gian hệ thống ghi nhận phần viết còn lại. Kỳ đánh giá không bao quát khoảng này bị loại `SOURCE_OUTSIDE_PERIOD`; không lấy toàn bộ báo cáo tích lũy làm công sức mới trong một kỳ ngắn. Thời gian ghi nhận không chứng minh thời gian nghiên cứu thực tế.

## Quyền và giới hạn

- **Hiện nguồn gốc** mặc định tắt. Khi bật, editor dùng các khoảng ký tự của tệp đang mở, kèm chú giải và chi tiết ở vị trí con trỏ. Khi phiên bản nguồn thay đổi, editor bỏ vùng tô cũ và cho tải lại dữ liệu của bản đã lưu.
- Minh chứng GitHub trong form đóng góp dùng loại minh chứng ngoài hệ thống hiện có. LumiGap kiểm tra repository, commit hoặc pull request bằng kết nối của người khai báo. Nếu nguồn riêng tư không truy cập được, minh chứng hiển thị trạng thái chưa kiểm chứng. Xác thực tham chiếu và xác nhận công việc vẫn là hai bước độc lập.

- Endpoint dùng xác thực, quyền nghiên cứu và quyền project hiện có; kiểm tra snapshot đúng project/bản thảo. Người ngoài hoặc đã rời nhóm không đọc báo cáo riêng. Quyền review contribution giới hạn không trở thành quyền đọc toàn bộ bản thảo.
- DTO strict không nhận tài khoản/tỷ lệ tác giả do client tự gửi. Tài khoản được lấy từ phiên đăng nhập; trạng thái nguồn và nguồn gốc được lưu cùng transaction theo khóa account → project.
- Đây là thống kê tài khoản thêm nội dung, không phải xác minh tác giả trí tuệ. Văn bản dán hoặc AI chèn vào có thể được ghi nhận như thao tác của tài khoản. Không tự phát hiện đạo văn, AI hoặc chất lượng nghiên cứu.
- Bộ lọc LaTeX là ước lượng văn bản với cú pháp phổ biến, không chạy TeX. Macro tùy chỉnh, điều kiện, đường dẫn động và một số môi trường phức tạp cần nhóm xem lại. Tách từ Unicode nhất quán; tiếng Việt được đếm theo các đơn vị chữ ngăn cách, không phải mô hình ngôn ngữ học.
- Chưa phát hiện trùng ý nghĩa giữa hai bản thảo khác nhau hoặc công việc ngoài hệ thống. Không dùng chỉ số này để kết luận công bằng toàn dự án.

## Migration và chạy

Đợt cập nhật này dùng lại hai migration đã có:

- `20261028100000_manuscript_retained_writing`: nguồn chỉnh sửa, baseline khôi phục và bảng báo cáo.
- `20261028101000_manuscript_writing_snapshot_fallback`: nguồn phần viết riêng khi không lưu được toàn bộ lịch sử cộng tác.

```powershell
pnpm --filter backend db:migrate:deploy
pnpm --filter backend db:generate
```

Backend, web và worker `ai-jobs` cần chạy mã mới. Worker khôi phục báo cáo QUEUED lúc khởi động; lỗi cuối đánh dấu FAILED, người dùng có thể thử lại cùng snapshot. Báo cáo đã hoàn tất không tính lại hay thay thế khi retry.

Khi khôi phục yêu cầu QUEUED, job cũ đã completed/failed được xóa trước khi enqueue để không bị BullMQ bỏ qua vì trùng ID. Khi một thành viên đang có quyền thử lại báo cáo FAILED, worker dùng tài khoản của người thử lại; không phụ thuộc quyền của người yêu cầu trước đã rời nhóm. Giao diện giữ báo cáo đang chọn trong lúc tạo bản nháp và xóa trạng thái thao tác cũ khi chuyển trang/báo cáo.

Đã áp migration và kiểm thử trên PostgreSQL/Redis riêng; chưa áp vào database ứng dụng hoặc rebuild Docker cổng 8080.

Ảnh và kết quả kiểm thử của đợt cập nhật nằm trong [báo cáo kiểm tra bản thảo ngày 03/12/2026](audits/2026-12-03-manuscript-collaboration/README.md).

## Kiểm chứng khi ra mắt V1

- 13 kiểm thử bộ tính: 60/40, phần chưa rõ, từ có nhiều người sửa, thay cả đoạn, replay, xóa/undo, Unicode/LaTeX, chỉnh sửa đồng thời, cụm lặp, sao chép sau khôi phục, file không dùng và giới hạn LCS.
- 6 kiểm thử service về retry: thay job đã completed/failed, giữ job active/waiting/delayed và cập nhật người yêu cầu hợp lệ khi thử lại.
- 6 kiểm thử persistence PostgreSQL: quyền truy cập, retry, bất biến, snapshot/restore, người đề xuất, khôi phục chữ của người khác, lịch sử hơn 200 bình luận, tạo nháp, tham chiếu đánh giá, kỳ ngoài thời gian ghi nhận và chống đếm lại bản thảo.
- Bộ hồi quy đánh giá đóng góp: 12 bài persistence đạt.
- Frontend: 6 bài mới, 7 bài đánh giá, 40 bài workspace bản thảo, 12 bài locale/static text đạt (65 bài).
- Trình duyệt Chromium với API/PostgreSQL/Redis/BullMQ worker thật: lưu snapshot, tính, hiển thị hai người, tạo đúng một DRAFT; desktop và mobile 390px không lỗi JavaScript hoặc tràn trang.
- Ảnh: [desktop](audits/2026-10-28-manuscript-writing/desktop.png), [mobile](audits/2026-10-28-manuscript-writing/mobile.png).

Lượt rà soát bổ sung: 31 kiểm thử backend thuần (bộ tính phần viết, retry và bộ tính/quy tắc đánh giá) cùng 14 kiểm thử giao diện phần viết/đánh giá đều qua. Các kiểm thử retry dùng queue/database mock, không thay thế kiểm thử persistence. Typecheck backend/web và lint các file liên quan đều qua. Kịch bản trình duyệt đã đạt các assertion và tạo ảnh ở lượt trước; các lượt chạy lại sau đó bị gián đoạn do PostgreSQL/Redis test bị dừng. Automatic approval review chặn lệnh khởi động lại hạ tầng kèm chạy test (`blocked by policy`), nên chưa xác nhận được một lượt chạy lại hoàn tất sạch sau cùng; chưa chạy lại persistence/browser cho các bản sửa trong lượt rà soát bổ sung.

Chạy persistence bằng database có tên kết thúc `_test`, `MANUSCRIPT_WRITING_INTEGRATION=1`, `NODE_ENV=test`, Redis test riêng và email tắt. Không bật worker chung khi chạy các kịch bản service. Browser test bật `MANUSCRIPT_WRITING_BROWSER=1`, dùng Redis test DB1 cổng 16390 và Vite cổng 13100 proxy tới API test cổng 14040.
