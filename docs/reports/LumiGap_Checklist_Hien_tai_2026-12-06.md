# LumiGap – Checklist report SEP490, trạng thái hiện tại (06/12/2026)

Đối chiếu bản build mới nhất (commit d7d98a56, nhánh docs/review2-cleanup) với code main 35f91428. File này chỉ ghi trạng thái hiện tại; lịch sử các lượt rà nằm ở `LumiGap_Review_Checklist_2026-12-03_lan2.md`.

**Tổng: 108 Đạt / 14 Cần sửa / 1 Không đạt / 1 Chưa đủ thông tin (124 mục).**

| Report | Đạt | Cần sửa | Không đạt | Chưa đủ thông tin |
|---|---|---|---|---|
| R1 (15) | 14 | 1 | 0 | 0 |
| R2 (15) | 14 | 1 | 0 | 0 |
| R3 (18) | 17 | 1 | 0 | 0 |
| R4 (16) | 14 | 2 | 0 | 0 |
| R5 (18) | 12 | 5 | 1 | 0 |
| R6 (14) | 11 | 3 | 0 | 0 |
| R7 (28) | 26 | 1 | 0 | 1 |

## 1. Các mục chưa đạt (cần làm)

| Report | # | Mục | Trạng thái | Còn thiếu | Ai làm |
|---|---|---|---|---|---|
| R1 | 7 | 3–5 OBJ đo được | Cần sửa | Chỉ tiêu OBJ-01 còn TBD (đã có câu lý do dẫn PB-01, PB-02) | Nhóm + GVHD |
| R2 | 9 | Nhánh, bảo vệ, tag | Cần sửa | main đã bảo vệ; chưa có tag release-1.0 | Leader chốt commit bản bảo vệ |
| R3 | 8 | NS trigger; ngưỡng AI | Cần sửa | Ngưỡng chấp nhận AI-01..AI-06 còn TBD | Nhóm + GVHD |
| R4 | 3 | 2–5 ADR; kết luận nghiên cứu | Cần sửa | ADR-01..ADR-03 dựng lại từ code, nhóm chưa xác nhận; chưa có ADR cho RQ-1 | Nhóm |
| R4 | 10 | Endpoint, spec | Cần sửa | `openapi.ts` (main 35f91428) không có route PayOS: create-payment-link, webhook, orders/:orderCode/sync, /cancel | Dev |
| R5 | 3 | Test cho mọi BR | Cần sửa | BR-79..BR-85 (mentor góp ý không template, hết hạn đơn PayOS, thanh toán cho đơn đã đóng, thao tác admin qua Agent, hàng đợi không retry, thông báo cảnh báo) chưa có test | Dev từng module |
| R5 | 5 | 7 test mỗi tính năng | Cần sửa | Case cấp system cần staging; 4 alternative flow chưa chạy | Nhóm (staging) |
| R5 | 9 | Các ngưỡng | Cần sửa | Số use case hoàn thành còn TBD | Nhóm |
| R5 | 11 | Mọi NFR có kết quả | Cần sửa | NFR-03, NFR-06 chưa test; NFR-08 chỉ chạy local, chưa đúng điều kiện | Nhóm (staging) |
| R5 | 12 | Demo trên staging | Không đạt | Chưa có buổi validation với người dùng thật; DS-01a..DS-05b 0/10 | Nhóm |
| R5 | 13 | Ma trận TC, kết quả | Cần sửa | Như R5-3 | Dev |
| R6 | 1 | Artefact có tag | Cần sửa | release-1.0 chưa tạo; bản build mobile còn TBD | Nhóm |
| R6 | 4 | Thử trên máy sạch | Cần sửa | Đã cài từ clone mới trên a81873c5 (RUN-16), chưa phải máy cài mới thật, chưa lặp lại trên baseline cuối | Nhóm |
| R6 | 7 | Ảnh demo | Cần sửa | Ảnh mục 3 chụp trên production bằng tài khoản admin (che e-mail), không phải dữ liệu demo; mục 3.5 đã có ảnh đơn Paid, Check status, Cancel payment (06/12, sau lần nạp thật 10.000 VND); còn thiếu ảnh thao tác admin qua Agent | Nhóm |
| R7 | 11 | Tag trùng bản bảo vệ | Cần sửa | Như R2-9 | Leader |
| R7 | 26 | IV ↔ ADR ↔ test | Chưa đủ thông tin | Thí nghiệm RQ-1 chưa chạy; GVHD chưa xác nhận RC-1..RC-4; hướng dẫn chạy ở `research_eval/RQ1_Run_Guide.md` | Nhóm |

## 2. Các mục đã đạt

### Report 1 – Project Introduction
| # | Mục | Bằng chứng |
|---|---|---|
| 1 | Tên đúng phiếu; link | Tên EN/VI, FA26SE004, GVHD, 5 MSSV khớp phiếu 17/08/2026 |
| 2 | Mảng phụ trách | Bảng 2 |
| 3 | 2–4 PB có minh chứng | PB-01 Kramer & Bosman 2016, Nogueira et al. 2025; PB-02 Pan, Xie & Zhang 2026; PB-03 Sharma et al. 2022, Morales et al. 2024 |
| 4 | Context diagram | Một hình elip, nhãn là dữ liệu |
| 5 | PB → giải pháp | Bảng 4 |
| 6 | Phạm vi, WF, phần không làm | G1–G5 có Agent, AI operations, bài đăng AI theo lịch |
| 8 | Deliverables | Một danh sách 13 dòng, giống R2 mục 10 |
| 9 | 4–6 WP có lead | WP1–WP6 đều có lead |
| 10 | Thay đổi so với phiếu | 10 dòng, ngày theo commit trên main |
| 11 | Xoá hướng dẫn, <<Sample>> | Không còn |
| 12 | Record of Changes | Có dòng 05 Dec 2026 |
| 13 | Mã định danh khớp | OBJ-04 cùng thang Critical / Major với R2, R5 |
| 14 | Hình, bảng, nguồn | Có |
| 15 | Khai báo AI | Khai báo từng thành viên 03/12/2026 |

### Report 2 – Project Management Plan
| # | Mục | Bằng chứng |
|---|---|---|
| 1 | OBJ, QO có nguồn | Có |
| 2 | Task, ước lượng | Owner đủ; X10–X32 ước lượng ngược từ commit (181 MD ngoài baseline) |
| 3 | Iteration có ngày | It1 07/09 … It6 16/11–29/11/2026 |
| 4 | Một R, một A khác R | 21/21 dòng |
| 5 | Công cụ, AI có tên | ChatGPT, Claude theo từng người |
| 6 | Rủi ro | R-01..R-08 |
| 7 | DoD, review, CI | Có |
| 8 | Bảng AI, việc không dùng AI | 8 việc không dùng AI |
| 10 | Link hồ sơ | Jira board TORI; change request ở R1 mục 10; lỗi ở R5 |
| 11–15 | Hướng dẫn, ROC, mã, hình, khai báo AI | Đạt |

### Report 3 – Software Requirement Specification
| # | Mục | Bằng chứng |
|---|---|---|
| 1–2 | Phạm vi, thuật ngữ, actor | Có Scheduler và hệ thống ngoài |
| 3 | Mỗi BR một câu | 0 BR nhiều câu (BR-01..BR-85) |
| 4 | Activity, BR ở điểm rẽ | 1 tổng thể + 1 hình mỗi WF-01..WF-04 |
| 5 | UC, đặc tả lõi | 1 hình tổng quan + 1 hình mỗi phân hệ |
| 6 | FR, GWT, ma trận quyền | 84 FR |
| 7 | State, guard, chuyển bị cấm | ReviewRequest, Submission, VerificationEvidence |
| 9 | UI gắn FR; screen flow | Có screen flow tổng của web |
| 10–12 | External Interfaces, NFR, ràng buộc | Đạt |
| 13 | Mọi BR trong truy vết | Có cả BR-42 (withdrawn); BR-82 trống cột test (xem R5-3) |
| 14–15 | Hướng dẫn, ROC | ROC 06 Dec 2026 |
| 16 | Nội dung khớp code | Đối chiếu main 35f91428 (FR-32, 33, 69, 80, 82) |
| 17–18 | Hình, bảng; khai báo AI | Đạt |

### Report 4 – Software Design Document
| # | Mục | Bằng chứng |
|---|---|---|
| 1–2 | Component; Deployment ↔ R6 | Đạt |
| 4 | Công nghệ, package khớp code | Đếm trên 35f91428: 51 module, 13 worker, 204 migration, 264 model |
| 5 | ERD khái niệm | Crow's foot, một hình |
| 6 | ERD logic, vật lý | D1..D8, 47 bảng; đo trên 35f91428: 940 cột, 144 FK, 111 CHECK, 5 UNIQUE, 79 unique index |
| 7 | Class, BR | Có bảng phương thức chuyển trạng thái |
| 8 | Sequence, alt | 3.2 có 4 hình (WF-01 đã gộp) + Agent ở 3.6 |
| 9 | Thuật toán | Pseudocode, độ phức tạp, flowchart A1 và A2 |
| 11–16 | Ma trận, hướng dẫn, ROC, mã, hình, khai báo AI | Đạt |

### Report 5 – Test Documentation
| # | Mục | Bằng chứng |
|---|---|---|
| 1–2 | Môi trường; TC khớp workbook | Đạt |
| 4 | Test AI soạn đã rà | 34 case duyệt 03/12/2026 |
| 6–7 | Unit Test workbook; workbook trong repo | Template v2 |
| 8 | Lần chạy, CI | RUN-01..RUN-14 (đến main f89f36f1); chưa có RUN trên 35f91428, R5 ghi rõ |
| 10 | Thang nghiêm trọng, lỗi mở | DFID-01 Critical còn mở trên main |
| 14–18 | Hướng dẫn, ROC, mã, hình, khai báo AI | Đạt |

### Report 6 – Software User Guides
| # | Mục | Bằng chứng |
|---|---|---|
| 2–3 | Bước cài; biến môi trường, demo | Có PAYOS_ORDER_TTL_MINUTES, OPS_MONITOR_* |
| 5 | Khớp deployment R4 | 204 migration |
| 6 | Mục theo WF | 3.1–3.8 |
| 8 | Vận hành, khôi phục | Diễn tập restore RUN-15 |
| 9 | Lỗi thật | Có dòng worker-notifications |
| 10–14 | Hướng dẫn, ROC, mã, hình, khai báo AI | Đạt |

### Report 7 – Final Report
Đạt 26 mục: 1–10, 12–25, 27–28 (Abstract, thứ tự chương, theo sản phẩm cuối, đánh số xuyên suốt, chương IV, VIII.1–VIII.4, References, deliverables một danh sách, OBJ/NFR/External Interfaces khớp, state ↔ class, screen flow ↔ ảnh, alt → TC, deployment ↔ cài đặt, khai báo AI, truy vết đủ chuỗi).

## 3. Ngoài checklist

- DFID-01 (Critical, hoàn credit khi nhiều job lỗi cùng lúc): chưa thấy bản sửa trên main đến 35f91428 (theo tiêu đề commit).
- Chưa chạy lại bộ test nào trên 35f91428.
- Việc cần leader chốt: `LumiGap_Viec_can_Leader_chot_2026-12-06.md`.
