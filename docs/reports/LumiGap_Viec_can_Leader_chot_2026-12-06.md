# LumiGap – Việc cần leader chốt và giao người làm (06/12/2026)

Tài liệu đã cập nhật theo main 35f91428 (commit d7d98a56 trên nhánh docs/review2-cleanup). Các mục dưới đây chỉ nhóm hoặc giảng viên quyết được, hoặc cần chạy thật. Người làm tài liệu không tự điền số liệu cho các mục này.

## A. Cần chốt ngay (chặn việc khác)

| # | Việc | Ai quyết | Ghi vào đâu | Ghi chú |
|---|---|---|---|---|
| A1 | Giảng viên xác nhận RC-1..RC-4 của Research Component Report | Leader gửi, giảng viên xác nhận | Research Component Report, Record of Changes ("Supervisor confirmation of RC-1..RC-4: TBD") | Chưa xác nhận thì chưa được chạy thí nghiệm (slide R4). |
| A2 | Phương pháp RQ-1: 1 lần chạy cho mỗi chủ đề, tách A/B/C từ cờ đã lưu (20 lần chạy thay vì 60) | Leader và giảng viên | RC-2 (Resources), RC-4 | Code main 35f91428 không loại gap theo kiểm định, chỉ lưu cờ và điểm; chi tiết trong `research_eval/RQ1_Run_Guide.md`. Chốt xong tôi sửa text RC-2, RC-4. |
| A3 | Danh sách 20 chủ đề (hoặc 10 nếu thiếu người gán nhãn) | Leader | `research_eval/topics.txt`, commit trước khi chạy | Không được đổi sau lần chạy đầu. |
| A4 | Người phụ trách RT-1..RT-4 và ước lượng công | Leader | Research Component Report bảng 3; Report 2 (WP2, WP6) | Hiện ghi TBD. |
| A5 | Job A01-11 bị treo trong lần chạy lại AI-01 | Leader | – | Session chạy AI-01 đang chờ quyết định: bỏ case hay chạy lại. |

## B. Cần người làm (sau khi chốt A)

| # | Việc | Người làm | Đầu ra |
|---|---|---|---|
| B1 | Chạy RQ-1 theo `RQ1_Run_Guide.md` bước 2 (20 analysis trên lumigap.io.vn, 30 credit mỗi lần, tối đa 10 lần/giờ) | 1 thành viên | `runs.csv` |
| B2 | Xuất dữ liệu gap bằng câu SQL trong hướng dẫn (cần quyền đọc DB production) | Admin server | `candidates.csv` |
| B3 | Gán nhãn mù genuine / not genuine | 2 người có kinh nghiệm nghiên cứu hoặc 2 giảng viên đã xác minh; giảng viên phân xử | 2 bản nhãn, bản chốt, Cohen's kappa |
| B4 | Gán nhãn bộ AI gold cases (`ai_eval/AI_Gold_Cases.xlsx`, cột label_a, label_b) rồi chạy `score.py` | 2 thành viên | Điểm AI-01..AI-06 cho Report 3 mục AI và Report 5 |
| B5 | Tìm tài liệu cho RC-3: ghi số nguồn tìm được, giữ lại, đọc toàn văn; mỗi nguồn phải có người đã mở đọc | 1 thành viên | Research Component Report bảng 4 |
| B6 | Merge bản sửa DFID-01 (Critical, hoàn credit khi nhiều job lỗi cùng lúc) vào main | Người giữ nhánh sửa | Đến main 35f91428 chưa thấy commit sửa (theo tiêu đề commit); Report 5 và Report 7 vẫn ghi "open on main" |
| B7 | Viết test cho BR-79..BR-85 (mentor góp ý không template, hết hạn đơn PayOS, thanh toán cho đơn đã đóng, thao tác admin qua Agent, hàng đợi không retry, thông báo cảnh báo) | Dev phụ trách từng module | Test case trong Report 5; hiện các BR này chưa có test |
| B8 | Chạy lại bộ test trên main 35f91428 | 1 thành viên | Một RUN mới trong Report 5 (chưa chạy test nào trên baseline này) |

## C. Số liệu chỉ nhóm điền được (đang là TBD trong báo cáo)

| Report | Mục | Nội dung còn TBD |
|---|---|---|
| R1 | 6 Project Objectives | Mục tiêu OBJ-01 (chỉ tiêu cụ thể); tỉ lệ gap có cả bằng chứng ủng hộ và phản chứng; biên bản phỏng vấn nhóm cho PB-02 |
| R1, R2, R6 | Deliverables | Bản build release của app mobile (Android, iOS) |
| R2 | 4 Estimation | Ước lượng đã tính phần trợ giúp của AI coding chưa (nhóm tự khai) |
| R3 | AI requirements | Ngưỡng chấp nhận của AI-01..AI-06 (tỉ lệ claim có trích dẫn khớp, chất lượng gap, re-rank, review, chat project, gợi ý) |
| R3 | FR-27, FR-28 | Acceptance test còn TBD (Could) |
| R5 | Môi trường và dữ liệu test | Phiên bản k6; fixture corpus đã embed; tài khoản giảng viên thứ hai; script tài khoản < 30 credit; PayOS test credentials; số use case hoàn thành cho Completion Report |

## D. Việc phát hành

| # | Việc | Ghi chú |
|---|---|---|
| D1 | Gắn tag `release-1.0` | Chỉ gắn trên bản dùng để bảo vệ; leader chốt commit. |
| D2 | Chụp lại màn hình PayOS mới (Check status, Cancel payment) và cài đặt sạch lại trên baseline cuối | Report 6 đang ghi rõ chưa làm cho 35f91428. |
