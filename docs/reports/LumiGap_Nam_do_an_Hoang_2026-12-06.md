# LumiGap – Nắm đồ án cho Hoàng: vai trò của bạn và toàn bộ nghiệp vụ (06/12/2026)

Thay cho `LumiGap_Chuan_bi_phan_bien_Hoang.md` (02/12, main 471cffb1, số liệu đã cũ).
Code đối chiếu: main **35f91428**. Main hiện tại là 00e4dfdd, nhưng commit này chỉ thêm tài liệu, không đổi code.
Mọi con số dưới đây lấy từ git, từ code hoặc từ report đã build ngày 06/12/2026. Chỗ nào chưa có số thì ghi rõ là TBD hoặc "chưa chạy".

---

## Phần 1. Việc của bạn: phải nắm gì

### 1.1 Câu trả lời 30 giây khi được hỏi "Em làm gì?"

> Em phụ trách yêu cầu, tài liệu và bằng chứng nghiệm thu. Em viết và duy trì 7 report SEP490, Research Component Report và slide bảo vệ. Em vẽ các sơ đồ: use case, activity, state, screen flow, ERD khái niệm và ERD logic, component, deployment, sequence. Em xây bộ test case Report 5, tự viết và chạy test tích hợp, và tìm ra DFID-01..03. Mỗi khi main có thay đổi lớn, em đối chiếu tài liệu với code, đếm lại số liệu trên database thật và ghi vào Record of Changes. Baseline hiện tại là main 35f91428.

### 1.2 Bằng chứng (đo ngày 06/12/2026)

| Hạng mục | Số liệu | Lấy ở đâu |
|---|---|---|
| Commit của bạn trên origin/main | 47 commit không phải merge (14/10 – 06/12/2026), 26 merge, +336.091 / −45.077 dòng | `git log origin/main --author=Hoang` |
| Report (số trang PDF) | R1 20, R2 19, R3 93, R4 44, R5 42, R6 23, RC 9, R7 (bản gộp) 224, slide 38 | `docs/reports/*.pdf` |
| Yêu cầu (R3) | 84 FR, 75 UC, BR-01..BR-85 (BR-42 đã rút), NS-01..NS-25, MSG đến 51, UI đến 73 | R3 |
| Thiết kế (R4, đếm trên 35f91428) | 51 module backend, 13 worker, 204 migration, 264 bảng; 940 cột, 144 FK, 111 CHECK, 5 UNIQUE, 79 unique index | R4 mục 2.2 |
| ERD | Conceptual crow's foot (1 hình); Logical D1..D8 gồm 47 bảng | `docs/diagrams/LumiGap_ERD_*_CrowsFoot.drawio` |
| File sơ đồ đang theo dõi trong git | 64 `.drawio`, 41 `.puml`, 62 `.svg` trong `docs/diagrams` | `git ls-files` |
| Test | RUN-01..RUN-14 (đến main f89f36f1); test tích hợp tự viết với helper `Report5Harness` (RUN-05..07); diễn tập restore RUN-15; cài từ clone mới RUN-16 | R5, R6 |
| Lỗi tìm ra | DFID-01 Critical (hoàn credit khi nhiều job lỗi cùng lúc), DFID-02 Major, DFID-03 Minor | R5 mục 4 |
| Hướng dẫn RQ-1 | `research_eval/RQ1_Run_Guide.md` | Chưa chạy |
| Merge gần nhất | d7d98a56 và 8027bd63 vào main qua PR #191 (00e4dfdd) | GitHub |

### 1.3 Năm việc bạn phải tự giải thích được

1. **Cách giữ tài liệu khớp code.** Lấy code main làm chuẩn, không tin các file `docs/*.md` cũ. Khi đổi baseline, đếm lại migration, module, worker và bảng trên database dựng từ chính commit đó (container `erd-pg`, DB `erd_523309ef` có cùng schema với 35f91428). Thay đổi ghi vào Record of Changes.
2. **Chuỗi truy vết.** PB (vấn đề, R1) → OBJ → WF → UC → FR (có AC dạng Given/When/Then) → BR → test case (R5) → kết quả RUN. Mỗi BR là một câu; mỗi điểm rẽ trong activity diagram ghi BR quyết định nó.
3. **Ba state machine lõi**: ReviewRequest, Submission, VerificationEvidence. Biết cả chuyển hợp lệ và chuyển bị cấm (Phần 2, mục 2.10).
4. **Thí nghiệm RQ-1**: config A/B/C, vì sao chỉ cần 20 lần chạy thay vì 60, và cách chấm điểm (mục 2.6).
5. **Những gì chưa xong** và nói thẳng ra (Phần 3). Không nói "đã xong" với những mục này.

---

## Phần 2. Nghiệp vụ chi tiết

### 2.1 LumiGap là gì

Nền tảng hỗ trợ nghiên cứu khoa học cho sinh viên, nhà nghiên cứu và giảng viên. Đi từ kho bài báo (lấy từ OpenAlex) đến: tìm kiếm ngữ nghĩa, báo cáo phân tích có trích dẫn (RAG), phát hiện khoảng trống nghiên cứu (research gap) có kiểm định thống kê, dự án nhóm, viết bản thảo, gửi phản biện và giảng viên hướng dẫn.
Nguyên tắc chung: mọi kết quả AI chỉ mang tính tham khảo và phải truy được về bài báo làm bằng chứng. Job AI thất bại thì hoàn credit (BR-07).

Có web (React) và mobile (Flutter, chỉ thử trên Android).

### 2.2 Actor và vai trò

Trong access token chỉ có **2 vai trò hệ thống: USER và ADMIN** (BR-60). Student, Researcher và Lecturer là loại hồ sơ học thuật, không phải vai trò. Owner, member và moderator là vai trò gắn với từng đối tượng (một project, một community).

| Actor | Là ai | Làm gì |
|---|---|---|
| Guest | Chưa đăng nhập | Tìm bài báo, xem bài báo, trend, forum công khai, hồ sơ công khai; đăng ký, đăng nhập |
| Researcher / Student | USER, hồ sơ student hoặc researcher | Tạo report, gap analysis, project, bản thảo, gửi phản biện, mua credit. Các luồng nghiên cứu cần e-mail đã xác minh (BR-01) |
| Lecturer | USER có học vị LECTURER | Sau khi admin xác minh (WF-04) mới được phản biện và hướng dẫn |
| Gap validation expert | USER có capability GAP_VALIDATION | Bỏ phiếu xác nhận gap ứng viên |
| Project owner / member / author | Vai trò trong project | Cộng tác tài liệu, bản thảo, submission |
| Community moderator | Owner hoặc moderator của community | Xử lý báo cáo vi phạm trong community |
| External reviewer | Người được mời qua e-mail (token có hạn 14 ngày) | Nhận lời mời và phản biện |
| Administrator | ADMIN | Quản lý user, corpus, ingest, pipeline, xác minh giảng viên, kiểm duyệt |
| Scheduler | Job BullMQ lặp lại (ví dụ SYNC_CRON 02:00, EMBED_CRON 03:00, TAGGING_CRON 03:15, PAPER_ANALYSIS_CRON 04:00) | Kích hoạt các chức năng không màn hình NS-xx |
| Hệ thống ngoài | OpenAlex, Gemini (mặc định) hoặc Ollama, PayOS, Google OIDC, ORCID, SMTP, LibreTranslate, object storage, GitHub | Cung cấp dữ liệu, AI, thanh toán, đăng nhập |

Quy tắc nền:
- **BR-01**: các luồng nghiên cứu cần tài khoản ACTIVE và e-mail đã xác minh. Nếu không, trả HTTP 403 EMAIL_VERIFICATION_REQUIRED. Admin được miễn.
- **BR-02**: thao tác quản trị cần ADMIN.
- **BR-61**: không thể hạ quyền hoặc khoá admin cuối cùng.

### 2.3 Credit (đơn vị trả phí AI)

- User mới nhận **1.000 credit** (BR-62).
- Nạp qua PayOS: **1 credit = 100 VND**, tối thiểu 10.000 VND, số tiền là bội của 100 (BR-63).
- Trừ credit có idempotency key; mỗi giao dịch chỉ hoàn tối đa một lần (BR-04).

Bảng giá (BR-03, `credits/credit-policy.ts`):

| Chức năng | Credit |
|---|---|
| Tìm kiếm ngữ nghĩa | 0 (không dùng LLM, BR-05) |
| AI re-rank | 5, chỉ trừ khi cache miss (BR-64) |
| Report fast / standard / deep | 20 / 50 / 100 |
| Gap analysis | 30 |
| Research directions | 15 |
| Gap closure check | 10 |
| Một tin nhắn chat trong project | 1 |
| Yêu cầu thêm bài báo (paper request) | 100 |
| AI paper review | 10 với key hệ thống, 3 với key cá nhân |
| Mentor assessment | 5 |
| Format check | 2, có định nghĩa nhưng code chưa trừ |

Giới hạn (BR-06):
- tối đa 2 report đang chờ hoặc đang tạo;
- tối đa 10 report và 10 gap analysis mỗi giờ.

### 2.4 Luồng tổng thể

Tìm bài báo → tạo report có trích dẫn (WF-01) → phân tích gap và chuyên gia xác nhận (WF-02) → làm project, viết bản thảo → gửi phản biện (WF-03).
Song song: giảng viên được xác minh (WF-04) để trở thành người phản biện và hướng dẫn. Credit được nạp qua PayOS (luồng hỗ trợ).

### 2.5 WF-01 – Tạo báo cáo phân tích có bằng chứng

**Kích hoạt**: người dùng đặt câu hỏi và xem trước bằng chứng (FR-14). **Kết quả**: report ở trạng thái ready, mỗi claim trỏ tới bài báo làm bằng chứng (FR-15).

Các bước:
1. Người dùng nhập câu hỏi, chọn phạm vi và độ sâu (fast/standard/deep). Hệ thống cho xem trước bài báo bằng chứng.
2. Bấm tạo, hệ thống kiểm tra:
   - đủ credit (BR-03);
   - giới hạn số lượng (BR-06);
   - e-mail đã xác minh (BR-01).

   Đạt thì trừ credit, tạo report ở trạng thái `queued` và đẩy job vào hàng đợi `report`.
3. Report worker (NS-01) nhận job:
   1. Chuyển report sang `generating`.
   2. Embed câu hỏi. Nếu embedding lỗi thì dùng tìm kiếm văn bản thay thế.
   3. Gom bằng chứng bằng vector search kết hợp text search, rồi lưu `evidenceSnapshot`.
4. **Không có bằng chứng**: report chuyển `failed` và được hoàn credit một lần.
5. **Có bằng chứng**:
   1. Gọi LLM qua cache.
   2. Kiểm tra trích dẫn và độ bám bằng chứng (grounding). Nếu trích dẫn sai hoặc LLM lỗi, BullMQ thử lại; hết lượt thì `failed` và hoàn credit (FR-16, BR-04, BR-07).
   3. Hợp lệ thì trong một transaction: report chuyển `ready` và lưu `report_papers`. Nếu kết quả lấy từ cache thì hoàn credit.
   4. Lưu `rag_queries`, gửi thông báo `report_ready` và đẩy job phân tích gap từ report sang hàng đợi `gaps`.

Sơ đồ: R3 Figure 2 (activity), R4 mục 3.2 (sequence `R4_WF01_Seq_Worker.png`).

### 2.6 WF-02 – Phân tích research gap và chuyên gia xác nhận

**Kích hoạt**: người dùng chạy gap analysis trên một chủ đề (FR-17), tốn 30 credit. API: `POST /api/v1/gaps/analyze {topic}`, xem kết quả qua `GET /api/v1/gaps/analyze/:id`.
**Kết quả**: danh sách gap ứng viên, mỗi gap có bằng chứng ủng hộ và phản chứng (BR-08). Chuyên gia xác nhận với quorum 2 (FR-20, BR-09).

**Ý tưởng cốt lõi (BR-08)**: ít bài báo chưa đủ để kết luận là có khoảng trống. Vì vậy hệ thống so số bài thực tế với số bài kỳ vọng, rồi kiểm tra thêm bằng nguồn ngoài.

Các bước trong gaps worker (NS-02), code ở `apps/backend/src/modules/gaps`:
1. LLM (`GEMINI_MODEL_DEEP`, mặc định gemini-3.1-flash-lite) đề xuất gap ứng viên. Mỗi gap có `probe` là cặp chủ đề A và B. Bản ghi analysis lưu `model_version` và `prompt_version`.
2. **Kiểm định cục bộ** (observedVsExpected, `gap-evidence.ts`):
   - cả hai chủ đề phải có ít nhất 5 bài: min(a, b) ≥ GAP_MIN_PARENT_PAPERS = 5;
   - ratio = nAB / (a·b/N) ≤ 0,5;
   - Poisson P(X ≤ nAB) ≤ 0,05/k, trong đó k là số gap cùng analysis có probe gồm topicA và topicB.

   Ở đây nAB là số bài thuộc cả hai chủ đề, a và b là số bài của từng chủ đề, N là cỡ phạm vi bằng chứng.
3. **Phủ quyết toàn cục bằng OpenAlex** (GAP_GLOBAL_EVIDENCE_ENABLED): đếm trên OpenAlex. Bước này best-effort; nếu lỗi thì `global_evidence` để NULL.
4. **Tìm phản chứng**: tìm bài báo cho thấy gap đã có người làm (GAP_COUNTER_PER_GAP = 3, GAP_COUNTER_OPENALEX_PER_GAP = 3). Bước refine có thể loại gap: gap vẫn được lưu với `status = 'dismissed'` và `refinement.action = 'drop'`.
5. **Điểm**: `evidence_confidence = 0,5 + 0,5·(1 − ratio)` khi gap under-explored sau bước phủ quyết, khi đó điểm ≥ 0,5. Trường hợp còn lại điểm tối đa 0,25.
6. **Quan trọng**: các kiểm định **không xoá** ứng viên. Chúng chỉ ghi cờ và điểm. Nhờ vậy, một lần chạy cho mỗi chủ đề đủ để tách ra cả ba config của RQ-1.

Giới hạn và ngoại lệ:
- Tối đa 10 analysis mỗi giờ (GAPS_MAX_PER_HOUR).
- Chạy lại cùng chủ đề với cùng tập bài báo sẽ trả kết quả từ cache.
- Analysis lỗi có thể chạy lại thành analysis mới (FR-18).
- Sửa một gap thì gap quay về trạng thái CANDIDATE.

**Xác nhận bởi chuyên gia (BR-09)**:
- cần 2 chuyên gia khác nhau (GAP_VALIDATION_QUORUM);
- người tạo và thành viên project không được bỏ phiếu;
- chuyên gia phải có capability GAP_VALIDATION.

**Lỗi đã biết, ghi trong report**: chưa có đường cấp capability GAP_VALIDATION.

**RQ-1 (Research Component)**: phần kiểm định có làm tăng precision của gap so với chỉ dùng LLM không?
- A = mọi ứng viên LLM trả về.
- B = A + kiểm định cục bộ.
- C = B + phủ quyết OpenAlex + phản chứng; đây là cấu hình hiện tại, chọn bằng `evidence_confidence ≥ 0,5` và không bị dismissed.

Cách đo:
1. Chạy 20 chủ đề.
2. Hai người gán nhãn mù genuine / not genuine; tính Cohen's kappa; giảng viên phân xử chỗ bất đồng.
3. Tính precision kèm khoảng bootstrap 95% (lấy mẫu lại theo chủ đề, 10.000 lần).

Quy tắc quyết định: chỉ giữ một bước kiểm định khi precision tăng **và** hai khoảng tin cậy không chồng nhau.

**Trạng thái: chưa chạy.** Cần giảng viên xác nhận RC-1..RC-4 trước.

### 2.7 WF-03 – Gửi bản thảo phản biện và chỉnh sửa

**Kích hoạt**: tác giả tạo submission (FR-48). **Kết quả**: một vòng phản biện hoàn tất trên một revision không đổi được (FR-50).

Các bước:
1. Tác giả, là thành viên project, tạo submission kèm PDF hợp lệ. Trạng thái là `submitted`.
2. AI pre-review chạy trong ai-jobs worker. Xong thì chuyển `ready_for_review`. Report-based artefact đi thẳng tới `ready_for_review`.
3. Tác giả hoặc project owner gửi yêu cầu phản biện (ReviewRequest), theo **BR-12** và bảng quyết định R3 Table 4. Người phản biện phải:
   - có học vị giảng viên đã xác minh và e-mail đã xác minh;
   - không phải tác giả, không phải người đóng góp vào project (BR-50);
   - dùng template đã publish (phiên bản được ghim lúc gửi yêu cầu);
   - có hạn nộp trong vòng 180 ngày (BR-51);
   - đã chấp nhận lời mời.

   Yêu cầu ở trạng thái REQUESTED. Sau 14 ngày không trả lời thì EXPIRED.
4. Người phản biện chấp nhận (ACCEPTED), lưu nháp (IN_REVIEW), rồi nộp:
   - kết quả MINOR_REVISION, MAJOR_REVISION hoặc có mục cần sửa → REVISION_REQUESTED;
   - kết quả khác → COMPLETED.
5. Tác giả nộp revision mới, yêu cầu chuyển RESUBMITTED và vòng mới bắt đầu.
6. Vòng đã nộp không sửa được (BR-52). Revision không sửa được.

**Mentor review (từ main 35f91428, FR-69)**: khi gửi yêu cầu cho mentor, tác giả chọn mục đích.

- **Góp ý hướng dẫn (guidance)**: **không cần template** (BR-79).
  - Mentor viết các mục góp ý. Mỗi mục đánh dấu cần sửa hay không và có thể gắn với một integrity check.
  - Mentor đóng vòng bằng một trong hai kết quả:
    - **Send feedback**: vòng COMPLETE. Bước tiếp theo là CONTINUE, hoặc SELF_REVISE nếu có mục cần sửa.
    - **Request resubmission**: bước tiếp theo là RESUBMIT.
  - Không đóng được vòng góp ý khi các mục cần sửa từ trước chưa giải quyết (HTTP 409).
- **Đánh giá chính thức (formal assessment)**:
  - ghim template đã publish ngay khi gửi yêu cầu (BR-79);
  - cần toàn bộ bản thảo. Gửi trên một đoạn hoặc một trang thì trả HTTP 400 "Formal assessment requires the full manuscript";
  - không được gỡ template (HTTP 403).
- **Duyệt sẵn sàng nội bộ (INTERNAL_APPROVAL, STRONG)**: cần template và toàn bộ bản thảo (BR-80). Một đoạn trích chỉ nhận được góp ý.
- **Mentor scientific review (BR-32)**:
  - phải trả lời mọi integrity check;
  - một concern cần ghi chú ít nhất 10 ký tự;
  - không được chấm STRONG khi còn concern mở.

**Hướng dẫn (mentorship)**:
- Mentor phải là giảng viên đã xác minh, và bên nhận phải đồng ý (BR-11).
- Thành viên project không làm mentor của chính project đó (BR-45).
- Mỗi project tối đa 2 slot mentor (BR-47).
- Lời mời từ project hết hạn sau 7 ngày (BR-48).
- Mentor không thấy dữ liệu riêng trước khi được chấp nhận (BR-49).
- Vai trò giám sát đã bỏ; mọi mentor ngang nhau (BR-31).

### 2.8 WF-04 – Xác minh học vị giảng viên

**Kích hoạt**: giảng viên nộp bằng chứng học vị (FR-43). **Kết quả**: admin quyết định VERIFIED, NEEDS_MORE_INFORMATION hoặc REJECTED (FR-45, BR-13).

Các bước:
1. Giảng viên điền học vị và cơ quan, rồi nộp 1–6 mục bằng chứng, mỗi file PDF ≤ 10 MB. Chỉ được có một yêu cầu PENDING tại một thời điểm.
2. Nếu domain e-mail cơ quan khớp, hệ thống tự xác minh affiliation (VERIFIED).
3. Admin xem checklist (bằng chứng cơ quan, liên kết người nộp, học vị hiện tại), rồi chọn:
   - **Approve** → VERIFIED;
   - **Ask for more information** → NEEDS_MORE_INFORMATION. Giảng viên nộp lại, tạo một revision PENDING mới;
   - **Reject** → REJECTED.
4. Ngoại lệ:
   - đổi học vị hoặc cơ quan → bằng chứng đang chờ chuyển INVALIDATED;
   - đổi e-mail cơ quan chỉ reset phần xác minh e-mail (FR-44).

Sau khi VERIFIED, giảng viên được phản biện (BR-12) và hướng dẫn (BR-11).

### 2.9 Luồng hỗ trợ – Nạp credit qua PayOS

1. Người dùng vào Settings > Credits, nhập số tiền:
   - tối thiểu 10.000 VND, bội của 100;
   - sai thì bị từ chối (BR-63, BR-04).

   Hệ thống tạo đơn `pending` và link thanh toán PayOS (FR-32). Link hết hạn sau **PAYOS_ORDER_TTL_MINUTES** phút: mặc định 15, cho phép 5–1440.
2. Người dùng thanh toán. PayOS gửi webhook có chữ ký. Hệ thống chỉ cộng credit khi code là 00 **và** số tiền bằng số tiền của đơn, mỗi đơn một lần (BR-16). Webhook giả hoặc trùng thì không làm gì.
3. PayOS đưa người dùng về `/settings/credits`. Web và mobile kiểm tra lại đơn.
4. Chủ đơn có thể bấm **Check status** hoặc **Cancel payment** (`POST /credits/payos/orders/:orderCode/sync` và `/cancel`).
   - Cả hai đều hỏi PayOS trạng thái thật trước, nên tiền đã trả ngay trước khi huỷ vẫn được cộng.
   - Giới hạn 20 thao tác mỗi phút cho mỗi user.
   - Đơn của người khác trả 404.
   - Huỷ đơn không còn pending trả 400.
5. **Quét đơn quá hạn (NS-25, BR-81)**: mỗi phút notification worker đối soát các đơn còn pending đã quá hạn cộng thêm 2 phút:
   - đã trả thì cộng credit;
   - link đã huỷ hoặc hết hạn thì đóng đơn;
   - link còn thanh toán được nhưng chưa trả thì huỷ bên PayOS và đánh dấu `expired`.
6. **BR-82**: PayOS xác nhận đã trả với đúng số tiền thì vẫn cộng credit một lần cho mỗi order code, kể cả khi đơn đã đóng là cancelled hoặc expired. Tiền thật của người dùng không bị mất.

Trạng thái đơn: `pending`, `paid`, `cancelled`, `expired`.

### 2.10 State machine lõi (R3 mục 4.4)

**ReviewRequest**: REQUESTED, ACCEPTED, IN_REVIEW, REVISION_REQUESTED, RESUBMITTED, COMPLETED, DECLINED, CANCELLED, EXPIRED. Giá trị SUBMITTED có trong check của database nhưng không bao giờ được ghi.

| Từ | Sự kiện | Đến |
|---|---|---|
| [bắt đầu] | Gửi yêu cầu (BR-12) | REQUESTED |
| [bắt đầu] | Người ngoài nhận lời mời qua e-mail (token 14 ngày) | ACCEPTED |
| REQUESTED | Người được mời chấp nhận, trước expiresAt | ACCEPTED |
| REQUESTED / ACCEPTED / IN_REVIEW | Từ chối, khi chưa nộp vòng nào | DECLINED |
| REQUESTED (hoặc ACCEPTED / IN_REVIEW đã quá hạn) | Người gửi hoặc admin huỷ | CANCELLED |
| REQUESTED | Quá 14 ngày | EXPIRED |
| ACCEPTED / RESUBMITTED | Lưu nháp | IN_REVIEW |
| ACCEPTED / IN_REVIEW / RESUBMITTED | Nộp với kết quả cần sửa | REVISION_REQUESTED |
| ACCEPTED / IN_REVIEW / RESUBMITTED | Nộp với kết quả khác | COMPLETED |
| REVISION_REQUESTED | Tác giả nộp revision mới | RESUBMITTED |

Các chuyển bị cấm:
- EXPIRED → ACCEPTED;
- COMPLETED → IN_REVIEW (vòng đã nộp không đổi được);
- DECLINED sau khi đã nộp một vòng;
- người phản biện là tác giả hoặc người đóng góp.

**Submission**: submitted → ready_for_review → under_review → revision_requested / revised / completed.
- Trạng thái được tính lại từ assignment và trạng thái các review request.
- accepted, rejected và withdrawn chỉ dùng làm điều kiện chặn, không bao giờ được set.
- Bị cấm: thêm revision vào submission đã đóng; sửa revision cũ. Chuyển completed khi chưa có review cho revision hiện tại sẽ thành revised.

**VerificationEvidence**: PENDING, VERIFIED, NEEDS_MORE_INFORMATION, REJECTED, INVALIDATED (xem mục 2.8).
- Bị cấm: PENDING thứ hai (MSG33); quyết định trên yêu cầu không còn PENDING; người không phải admin ra quyết định (HTTP 403).

Các entity khác có state diagram trong `docs/diagrams/report4`: Report, GapAnalysis, ResearchGap validation, AiPreReview, PaymentOrder, ContentReport, Project.

### 2.11 Project, bản thảo, sàng lọc tài liệu

**Project**:
- vào project chỉ qua lời mời đã chấp nhận;
- project đã archive thì chỉ đọc;
- project có lịch sử thì archive chứ không xoá (BR-10);
- project ở Thùng rác khôi phục được trong 30 ngày, sau đó bị xoá vĩnh viễn (BR-29).

**Bản thảo**:
- bản thảo đã có submission, review hoặc đã chia sẻ thì phải archive, không xoá (BR-30);
- integrity record chỉ ghi thêm, có checksum (BR-25);
- seal snapshot để nộp cần kiểm tra attribution khớp với tác giả (BR-20).

**Sàng lọc bài báo theo nhóm**:
- hai người review độc lập cho đến khi cả hai nộp (BR-18);
- kết luận chung là Include hoặc Exclude; Exclude cần tiêu chí loại hợp lệ (BR-65);
- đóng vòng unresolved cần cả hai xác nhận (BR-66).

**Khả thi (BR-27)**:
- chấm 1–5 trên 5 tiêu chí;
- có điểm 1 là blocker;
- không blocker và trung bình ≥ 3,5 là FEASIBLE; không blocker và trung bình ≥ 2,5 là CONDITIONAL; còn lại là NOT_FEASIBLE.

### 2.12 Community và bài đăng AI theo lịch

**Community**:
- chỉ admin, giảng viên hoặc researcher đã xác minh được tạo;
- đề xuất của người không phải admin phải chờ duyệt, tối đa 3 đề xuất pending mỗi người (BR-14);
- community luôn công khai và vào ngay (BR-53);
- tên không trùng (BR-55);
- moderator không xử lý nội dung của chính mình (BR-54);
- người bị ban không vào được và không rời được (BR-56).

**Bài đăng AI theo lịch (FR-84)**:
- chỉ viết từ nguồn thu thập cho lần chạy đó, có dòng khai báo AI;
- không dùng lại nguồn của 30 bài gần nhất (BR-76);
- mỗi slot đăng tối đa một lần: không retry, trễ quá 30 phút thì bỏ (BR-77);
- RSS phải là HTTPS công khai, tối đa 10 feed (BR-78).

### 2.13 LumiGap Agent (trợ lý AI trong app)

**Chat (FR-79)**:
- tối đa 15 tin mỗi phút (BR-71);
- mật khẩu, key, token và số giống số thẻ được che trước khi tới model (BR-72);
- giới hạn 30 rule, 200 memory, 200 hội thoại (BR-73);
- Agent không dùng key AI cá nhân của user (BR-70).

**Agent chỉ đề xuất, người dùng xác nhận (FR-80)**:
- hành động hiện dưới câu trả lời với nút Confirm / Reject;
- hết hạn sau 30 phút (BR-68);
- chạy với danh tính người xác nhận và qua đúng kiểm tra quyền của API tương ứng (BR-69);
- bấm hai lần chỉ chạy một lần (HTTP 409 "This action was already handled").

**Agent của admin (từ 35f91428)**:
- đề xuất được các thao tác vận hành:
  - retry tối đa 100 job lỗi, hoặc dọn job lỗi của một queue;
  - pause hoặc resume queue;
  - chạy backlog embedding hoặc paper-analysis;
  - retry hoặc huỷ một AI run;
  - khoá (SUSPENDED / DISABLED) hoặc mở khoá tài khoản;
  - đăng xuất user khỏi mọi thiết bị;
- pause queue, đổi trạng thái tài khoản và đăng xuất cần lý do dài 3–500 ký tự;
- quyền được kiểm tra lúc đề xuất và kiểm tra lại từ database lúc xác nhận. Admin đã bị hạ quyền thì nhận HTTP 403 (BR-83). Audit log ghi `via=agent`;
- không bao giờ retry nguyên trạng job lỗi của các queue report, gaps, ai-jobs, community-posts (BR-84). Lý do: các job này trừ credit hoặc gọi LLM.

### 2.14 Vận hành cho admin

- Cảnh báo sớm sinh từ luật cố định trên số liệu thật, không dùng AI (BR-75); chỉ admin thấy (BR-74).
- **Ops monitor (NS-24, FR-82)**:
  - notification worker đánh giá lại cảnh báo mỗi OPS_MONITOR_INTERVAL_MS, mặc định 5 phút;
  - chỉ báo khi cảnh báo thay đổi: cùng một critical tối đa 1 lần/giờ, cùng một warning tối đa 1 lần/6 giờ (BR-85);
  - digest hằng ngày lúc 01:00 UTC (08:00 giờ Việt Nam);
  - sự kiện worker lưu 14 ngày;
  - OPS_MONITOR_ENABLED=false để tắt.
- Admin còn quản lý user, corpus, ingest OpenAlex, tag, hội nghị, API key pool và kiểm duyệt.

### 2.15 Số liệu chính cần nhớ

| | |
|---|---|
| Credit ban đầu | 1.000 |
| Quy đổi | 1 credit = 100 VND, tối thiểu 10.000 VND |
| Report fast / standard / deep, gap | 20 / 50 / 100, 30 credit |
| Giới hạn | 2 report đang chạy; 10 report và 10 gap mỗi giờ |
| Gap | min 5 bài mỗi chủ đề, ratio ≤ 0,5, α = 0,05/k, quorum 2 |
| Review request | Hết hạn sau 14 ngày; hạn nộp trong 180 ngày; token mời 14 ngày |
| Xác minh giảng viên | 1 PENDING, 1–6 PDF, mỗi file ≤ 10 MB |
| PayOS | Link 15 phút; quét mỗi phút với grace 2 phút; 20 thao tác/phút |
| Agent | 15 tin/phút; hành động hết hạn sau 30 phút |
| Project | Tối đa 2 mentor; khôi phục trong 30 ngày |
| Hệ thống (35f91428) | 51 module, 13 worker, 204 migration, 264 bảng |

---

## Phần 3. Câu hỏi hội đồng hay hỏi và cách trả lời trung thực

**"Tài liệu có khớp code không?"**
> Khớp với main 35f91428. Em đếm số liệu trên database dựng từ chính commit đó, và ghi lại mỗi lần đổi baseline trong Record of Changes. Main hiện tại 00e4dfdd chỉ thêm tài liệu.

**"Có chạy test trên bản này chưa?"**
> Chưa. Lần chạy gần nhất là RUN-14 trên f89f36f1, Report 5 có ghi rõ. Các BR mới BR-79..BR-85 chưa có test.

**"Kết quả RQ-1 là gì?"**
> Chưa chạy. Cần giảng viên xác nhận thiết kế RC-1..RC-4 trước. Hướng dẫn đã sẵn ở `RQ1_Run_Guide.md`: 20 chủ đề, gán nhãn mù, precision kèm bootstrap.

**"Vì sao 20 lần chạy mà không phải 60?"**
> Code không loại ứng viên vì kiểm định, chỉ lưu cờ và điểm. Nên một lần chạy cho cả A, B và C trên cùng ứng viên, model và prompt, và so sánh công bằng ngay từ thiết kế. Report RC-2 và RC-4 vẫn ghi 60 lần; sẽ sửa khi nhóm chốt.

**"Lỗi nghiêm trọng còn mở?"**
> DFID-01 (Critical, hoàn credit khi nhiều job lỗi cùng lúc). Theo tiêu đề commit, đến 35f91428 chưa thấy bản sửa trên main.

**"Sao biết AI không bịa?"**
> Report kiểm tra trích dẫn và độ bám bằng chứng; sai thì thử lại rồi fail và hoàn credit. Gap phải qua kiểm định thống kê, OpenAlex và phản chứng, rồi 2 chuyên gia xác nhận. Mọi kết quả AI chỉ để tham khảo (BR-07, BR-08). Ngưỡng chấp nhận AI-01..AI-06 còn TBD.

**"Thanh toán có mất tiền không?"**
> PayOS chỉ cộng khi code 00 và đúng số tiền, mỗi đơn một lần. Đơn quá hạn được đối soát với PayOS. Tiền đến muộn vẫn được cộng, kể cả khi đơn đã đóng (BR-16, BR-81, BR-82).

**Những mục còn mở, đừng nói là đã xong**:
- TBD: OBJ-01, ngưỡng AI-01..AI-06, số use case hoàn thành, bản build mobile.
- Chưa có tag release-1.0.
- `openapi.ts` thiếu route PayOS.
- Chưa có buổi validation với người dùng thật (DS 0/10).
- NFR-03 và NFR-06 chưa test.
- Ảnh demo R6 chụp trên production và thiếu ảnh Check status / Cancel payment.
- Chưa cài lại sạch trên baseline cuối.
- Chi tiết: `LumiGap_Checklist_Hien_tai_2026-12-06.md` và `LumiGap_Viec_can_Leader_chot_2026-12-06.md`.
