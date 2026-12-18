# Hướng dẫn chạy truy vấn số liệu OBJ-01

Người chạy: Hòa, hoặc người có quyền SSH vào VM production.
Mục đích: lấy số liệu cho OBJ-01 (Report 1, mục 6): "Reports and research gaps are grounded in corpus evidence".

## An toàn

- File `obj01_metrics.sql` **chỉ đọc**. Toàn bộ chạy trong `BEGIN TRANSACTION READ ONLY` và kết thúc bằng `ROLLBACK`, nên không thể thêm, sửa hay xóa dữ liệu.
- Không cần gõ mật khẩu DB. Lệnh chạy bên trong container `postgres`, và container tự đọc `POSTGRES_USER` / `POSTGRES_DB`.
- File chưa được chạy thử lần nào. Nếu lỗi, gửi lại nguyên văn thông báo lỗi.

## Các bước

### 1. Đưa file lên VM

Cách A, từ máy của bạn (điền đúng user, IP và thư mục repo trên VM):

```bash
scp obj01_metrics.sql <user>@<ip-vm>:<thu-muc-repo>/
```

Cách B, trên VM: mở file mới bằng `nano obj01_metrics.sql`, dán toàn bộ nội dung file vào, rồi lưu (Ctrl+O, Enter, Ctrl+X).

`<thu-muc-repo>` là thư mục có `docker-compose.yml` và `deploy/vps/` (cũng là chỗ chạy `deploy/vps/make-admin.sh`).

### 2. Chạy truy vấn

```bash
ssh <user>@<ip-vm>
cd <thu-muc-repo>
docker compose -f docker-compose.yml -f deploy/vps/docker-compose.vps.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < obj01_metrics.sql > obj01_result.txt
cat obj01_result.txt
```

### 3. Gửi kết quả

Gửi file `obj01_result.txt` cho Hoàng. Nếu không muốn gửi tiêu đề gap và report thật (cột `title` ở mục 4 và 4b), có thể xóa cột đó; chỉ cần id và các con số.

Xong thì xóa hai file khỏi VM:

```bash
rm obj01_metrics.sql obj01_result.txt
```

## Kết quả gồm những gì

| Mục | Nội dung | Dùng cho |
|---|---|---|
| 0 | Thời điểm đo | Ghi ngày đo vào báo cáo |
| 1 | Tỷ lệ đoạn văn trong report có trích dẫn [n] (`reports.grounding_checks.citationCoverage`) | Chỉ số 1 của OBJ-01 |
| 2–3 | Số gap do AI tạo có bài nguồn; số gap có cả bài ủng hộ (`supporting`) và bài có thể phản biện (`possible_counter`) | Chỉ số 2 và 3 của OBJ-01 |
| 2b, 3b | Các giá trị thực tế của `research_gap_papers.kind` và `gap_evidence_records.evidence_kind` | Kiểm tra lại định nghĩa "ủng hộ / phản biện" |
| 4, 4b | Mẫu cố định gồm 20 gap và 10 report, mẫu không đổi giữa các lần chạy | Thành viên kiểm tra tay: bài trích có thật trong corpus và thật sự ủng hộ nội dung |

## Sau khi có kết quả

1. Hoàng tính ba tỷ lệ của OBJ-01, ghi kèm ngày đo và commit đang chạy trên production.
2. Một thành viên kiểm tra tay hai mẫu ở mục 4 và 4b, ghi kết quả vào bảng tính kèm id.
3. Nhóm mang số liệu đo lần đầu đến GVHD để chốt Target, rồi điền Target vào Report 1, mục 6. Chưa có GVHD đồng ý thì Target vẫn để TBD.
