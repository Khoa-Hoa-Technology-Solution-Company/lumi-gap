# RP5 · Đối chiếu 22 ca ngày 30/12/2026

Mã nguồn main a4cf1ef5. Web, API, worker và PostgreSQL chạy trong Docker. Bộ mẫu gồm 14 ca N/A và 8 ca Failed của lần gốc. Kết quả chỉ áp dụng cho từng phạm vi kiểm tra ghi ở bảng. Không thay đổi số liệu ngày 16/12 trong báo cáo nộp.

**13 Passed, 6 Failed, 1 Partial, 2 Blocked.** Các ca sử dụng fixture hoặc dịch vụ giả lập không xác nhận hoạt động của dịch vụ bên ngoài. Duyệt tự động chặn gửi yêu cầu AI vì có thể phát sinh phí hoặc gửi nội dung ra ngoài. Không thực hiện thanh toán thật.

| Case | 16/12 | 29/12 | 30/12 | Phạm vi | Kết quả |
|---|---|---|---|---|---|
| ST-212 | Failed | Failed | Failed | API + PostgreSQL | Hai bài trong bộ dữ liệu gốc, một thiếu chỉ số và một có số trích dẫn bằng 0, vẫn cùng trả về 0. Dùng lại cặp mẫu đã lưu, không nhập lại. |
| ST-025 | Failed | Failed | Failed | API | So sánh Personalized learning và Knowledge graphs từ 2023 đến 2026 trả count = 0 ở năm thiếu quan sát, không có dấu hiệu phân biệt. |
| ST-147 | Failed | Failed | Failed | API | Khoảng dài điền 0. Khoảng 2025–2026 trả 404 vì Personalized learning không có bài. Không phân biệt được năm thiếu dữ liệu. |
| ST-028 | N/A | Passed | Passed | API + web | All IT hiển thị ngày chốt 30/06/2026, năm quyết định 2026, kỳ dự báo đến 2027, xác suất 79% và 63% cho hai chủ đề đầu. |
| IT-214 | N/A | Passed | Passed | Web + gián đoạn mô phỏng | Chặn riêng truy vấn forecast trong trình duyệt. Giao diện báo không tải được và có Retry. Sau khi bỏ chặn và tải lại, dự báo hiển thị. |
| ST-029 | N/A | Passed | Passed | API | Tạo brief mới trả 201. Lưu câu hỏi và hai nguồn bằng PATCH, đọc lại đúng câu hỏi và hai ID. |
| ST-216 | N/A | Passed | Passed | API + web | Mở từng liên kết của brief. Hai ID trong câu hỏi khớp cả hai bản ghi nguồn và tiêu đề khi GET trực tiếp. |
| AT-173 | N/A | Passed | Passed | API + web | So sánh hai chủ đề, xác định kỳ quan sát và dự báo rồi tạo brief, xem lại hai bài. Lỗi dữ liệu khuyết được đánh giá ở ST-025 và ST-147. |
| ST-035 | Failed | Passed | Passed | API + web | Tìm Adaptive assessment trả một báo cáo. Failed trả hai báo cáo theo ngày giảm dần. Lọc theo bài trả dữ liệu thuộc tài khoản hiện tại. |
| AT-174 | Failed | Blocked | Blocked | Mô phỏng một phần | Đã xem báo cáo có trích dẫn bằng dữ liệu mẫu. Không tạo được bằng chứng đầu cuối từ nhà cung cấp AI để kiểm tra nguồn, phản chứng và điều kiện tạo câu hỏi. |
| ST-050 | N/A | Blocked | Blocked | API + test cô lập | Tài khoản khác nhận 404 khi mở hội thoại riêng. Chưa kiểm tra được hai câu trả lời có dẫn nguồn và giới hạn truy cập qua nhà cung cấp AI. |
| ST-051 | N/A | Partial | Partial | Fixture + giao diện | Đề xuất mẫu nêu hành động, tiêu đề đích, Cancel và Confirm. Rời trang rồi mở lại vẫn chờ xác nhận. Chưa tạo đề xuất mới từ lời nhắc AI thực. |
| ST-230 | N/A | Failed | Failed | API + PostgreSQL | Gửi đích thay đổi khi xác nhận. API vẫn trả CONFIRMED, thêm bookmark cho đích lưu ban đầu. Yêu cầu cả hai đích không thay đổi. |
| ST-291 | N/A | Passed | Passed | API + fixture | Đọc đề xuất rồi rời màn hình không thực thi. Từ chối trả REJECTED, thử xác nhận lại trả 409. |
| ST-052 | N/A | Partial | Passed | API + quyền mô phỏng | Đề xuất bị từ chối không chạy. Xác nhận riêng lưu đúng một bookmark. Trong test cô lập, đổi vai trò từ admin sang student giữa đề xuất và thực thi khiến thao tác bị từ chối. |
| IT-152 | N/A | Partial | Passed | API + quyền mô phỏng | Xác nhận lặp trả 409. Lỗi thực thi trả FAILED khác REJECTED. Test đổi vai trò xác nhận hàm quản trị không bị gọi sau khi mất quyền. |
| ST-127 | N/A | Passed | Passed | API + PostgreSQL | Sửa rồi khôi phục mô tả danh mục. Lưu lịch tuần ở trạng thái tắt. Claim và dismiss báo cáo thử nghiệm, đọc lại thấy dismissed và lý do đã lưu. |
| ST-135 | Failed | Passed | Passed | API + PostgreSQL | Admin đổi isActive, dữ liệu không hợp lệ trả 400, tài khoản student nhận 403. Giá trị không bị ghi đè và đã khôi phục trạng thái ban đầu. |
| AT-194 | Failed | Failed | Failed | Đối chiếu lỗi | ST-212, ST-025, ST-147 và ST-230 vẫn tái hiện. Chưa đủ điều kiện đóng các lỗi còn mở. |
| AT-200 | Failed | Failed | Failed | Đối chiếu tiêu chí | Mốc kiểm thử hệ thống là 222/233. Lần gốc đạt 207/233. Ngay cả khi cộng đủ 10 ca hệ thống N/A cũng chỉ đạt 217. Số đo nhánh chỉ bao phủ 22 tệp. |
| ST-139 | N/A | Passed | Passed | Vitest · PayOS mô phỏng | Kiểm tra hủy lệnh chờ và từ chối hủy lệnh đã thanh toán. Lệnh vừa trả tiền được xử lý ghi có một lần. Không giao dịch thật. |
| IT-170 | N/A | Passed | Passed | Vitest · PayOS và kho dữ liệu mô phỏng | Kích hoạt thông báo thanh toán khi yêu cầu hủy đang chờ rồi gửi lại. Trạng thái cuối paid, hàm thưởng chỉ được gọi một lần với cùng mã giao dịch. |

## Đối chiếu bằng chứng

[Bảng CSV có bước và tiêu chí gốc](Retest_22_cases.csv) · [API đọc](probe5.log) · [API ghi trên dữ liệu thử](retest5.log) · [Đọc lại PostgreSQL](recheck.txt)

Docker không kết nối mạng cho 56 tệp kiểm thử backend (696 test đạt), 4 test giao diện Agent và 2 test bổ sung về thu hồi quyền, thanh toán đồng thời. Các lượt này không cộng vào số ca gốc.

[Danh sách test backend](suite.txt) · [Hai test bổ sung](extra.txt) · [Giao diện Agent](agentui.txt)

## Ảnh kiểm tra

- [Dự báo](case-941.png)
- [Ngắt kết nối](case-988.png)
- [Khôi phục](case-989.png)
- [Brief mới](case-994.png)
- [Tìm kiếm](case-914.png)
- [Lọc Failed](case-992.png)
- [Đề xuất mô phỏng](case-906.png)
- [Mở lại đề xuất](case-908.png)