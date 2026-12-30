# Bài khởi đầu từ OpenAlex và câu hỏi nghiên cứu bám vào bài: thiết kế

> Trạng thái: **đang triển khai trên nhánh `feat/brief-seed-papers-openalex`** (2026-12-22). Xong quy tắc chọn bài (§3), phần backend chọn, lưu bài (§4.1–4.5, §5), giao diện bài khởi đầu (§6) và prompt v4 kèm phần "Căn cứ" (§4.6), bài gần nhất và **Thêm vào hồ sơ** (§4.7, §4.8). Phần code đã xong; còn hai phiếu chấm và §11 chờ nhóm duyệt.
> Spec nền: [2026-12-07-trend-to-project-journey-design.md](2026-12-07-trend-to-project-journey-design.md). Bản này thay
> mục 3 của "Tạo brief" ở §3.2 (cách chọn bài khởi đầu) và bổ sung §4.1 (prompt sinh câu hỏi) của spec đó.

## 1. Vấn đề

Dự đoán xu hướng đếm trên toàn bộ OpenAlex. Bước ngay sau, AI gợi ý câu hỏi nghiên cứu, chỉ đọc tối đa 5 bài có sẵn
trong PostgreSQL (`research-brief.service.ts`: `primaryTopicSeedPaperIds`, rồi `retrievedSeedPaperIds`).

Hai nguồn khác nhau là hợp lý: đo xu hướng cần số đếm, viết câu hỏi cần nội dung. Lỗi nằm ở chỗ nối:

| # | Lỗi | Bằng chứng |
|---|---|---|
| 1 | Chủ đề đang lên nhưng DB không có bài, nên không gợi ý được câu hỏi cụ thể | Brief "Artificial Intelligence in Education" (T14414) trên DB local có 0 bài khởi đầu; OpenAlex có 96.261 bài cùng chủ đề, có tóm tắt, trong 2024–2026 |
| 2 | Khi DB thiếu bài, `retrievedSeedPaperIds` tìm gần đúng **không lọc chủ đề, không có ngưỡng điểm**, nên có thể trả bài lạc đề | `retrieve({ queryText, topK })` không truyền `filters` |
| 3 | 5 bài "nhiều trích dẫn nhất" là nhất *trong DB*, tức phụ thuộc trước đó đã nhập gì. Giao diện không nói điều này | `orderBy: citationCount` trên bảng `papers` |
| 4 | Nhập bài theo chủ đề (`topic-backfill`) không giải quyết được: nó lấy bài nhiều trích dẫn nhất **mọi thời kỳ**, còn bài khởi đầu cần từ `decisionYear - 2` | `nodeQuery` sắp theo `cited_by_count:desc`, không lọc năm |

**Mục tiêu:** bài khởi đầu được **chọn trên OpenAlex**, cùng quần thể với dự đoán, rồi chỉ nhập vào DB những bài được
chọn. DB trở thành nơi lưu, không còn quyết định bài nào được đọc. Câu hỏi AI viết ra phải kiểm chứng được với chính các bài đó.

**Ngoài phạm vi:** cách tính dự đoán; phân tích khoảng trống (đã đối chiếu OpenAlex); bài đại diện trong phần AI giải
thích dự đoán (`representativePapers`, cùng kiểu lệch, xem §10); app Flutter (chưa dùng brief).

## 2. Nguyên tắc

1. **Chọn trên OpenAlex, lưu trong DB.** Không cào cả chủ đề: mỗi lần chọn nhập tối đa 5 bài mới, cộng những bài người dùng tự bấm thêm (§4.8).
2. **Đúng chủ đề là điều kiện bắt buộc.** Mọi đường lấy **bài khởi đầu** đều lọc theo `primary_topic.id`. Thà báo thiếu bài còn hơn dùng bài lạc đề.
3. **Nói rõ nguồn.** Mỗi brief lưu và hiển thị bài được chọn từ đâu, trong bao nhiêu bài.
4. **Chọn bài không gọi LLM, không tốn credit.** Sinh câu hỏi vẫn 5 credit, không thêm lần gọi LLM nào.
5. **Chọn bài, nhập bài khởi đầu và tìm bài gần nhất đều chạy ở worker**, không chạy trong request. Ngoại lệ duy nhất: người dùng bấm thêm một bài (§4.8).
6. **Bài khởi đầu và bài gần nhất không phải bằng chứng khoảng trống.** Giữ nguyên quy tắc của spec nền.

## 3. Chọn bài

### 3.1 Thử nghiệm đã làm (2026-12-22)

Gọi OpenAlex thật cho 3 chủ đề (T14414 AI in Education, T10028 Topic Modeling, T10273 IoT and Edge/Fog Computing) với
3 lăng kính, 2024–2026, rồi đọc tiêu đề các bài đầu. Đây là nhận xét bằng mắt, chưa phải phép đo.

| Cách lấy | Kết quả |
|---|---|
| `title_and_abstract.search`, xếp theo độ liên quan | Có nhiễu do tách gốc từ: tìm "transferability" ra "Heat Transfer", nhiều bài tiếng khác và bài 0 trích dẫn |
| `...search.exact`, xếp theo trích dẫn | Bài nổi tiếng nhưng chỉ nhắc thoáng từ khóa (Qwen2, GPT-5 System Card cho "deployment") |
| **`...search.exact`, xếp theo độ liên quan, tiếng Anh, có từ 5 trích dẫn, bỏ bài tổng quan** | **Tốt nhất.** Ví dụ T10028 × reproducibility: "Lessons from the Trenches on Reproducible Evaluation of Language Models", "Towards Reproducible LLM Evaluation" |

Hai điểm yếu lộ ra với cách tốt nhất:
- **Từ khóa nhiều nghĩa.** Với bộ từ khóa của phần độ phủ, T10273 × reproducibility trả về "Task Replication", "Data
  Replication" (sao lưu tác vụ và dữ liệu, không phải tái lập nghiên cứu). Vì vậy cần bộ từ khóa riêng (§3.3).
- **Lăng kính không hợp mọi chủ đề.** T14414 × transfer hầu như không có bài thật sự về chuyển miền. Vì vậy không lấy cả 5
  bài theo lăng kính, và chỉ nhận bài có từ khóa trong tiêu đề (§3.4).

Bộ từ khóa riêng bản đầu cũng đã được thử với cùng bộ lọc. Số bài khớp:

| Chủ đề | reproducibility | transfer | field-validation |
|---|---:|---:|---:|
| T10028 Topic Modeling | 350 | 428 | 169 |
| T14414 AI in Education | 20 | 2 | 18 |
| T10273 IoT and Edge/Fog | 28 | 4 | 44 |

T10028 cho bài đúng lăng kính ở cả ba cột; T14414 × field-validation cũng tốt ("A Large-Scale Field Study"). Nhiễu
"Replication" ở T10273 đã hết, nhưng các bài đầu của T10273 ở cả ba lăng kính phần lớn chỉ nhắc thoáng từ khóa. Hai ô 2 và 4
gần như không có bài đúng lăng kính.

**Vòng hai, khi viết code** (`eval:brief-seeds`): 10 chủ đề đứng đầu của 10 lĩnh vực con, sau đó 10 chủ đề đứng thứ hai để kiểm tra quy tắc không
chỉ khớp với bộ đầu.

| Phát hiện | Thay đổi |
|---|---|
| Bài chỉ có từ khóa trong tóm tắt thường nhắc thoáng (cả 3 bài reproducibility của T10927) | Bài theo lăng kính phải có từ khóa **trong tiêu đề**. Bỏ ngưỡng tối thiểu 10 bài khớp |
| "reproducible" thường là lời giới thiệu công cụ ("Training a Reproducible… Embedder"); "real-world data" trong y tế là tên một loại dữ liệu | Bỏ hai từ này (§3.3) |
| "Technical Report", "System Card" đứng đầu nhóm nhiều trích dẫn | Loại theo tiêu đề (§3.4) |

Kết quả với quy tắc cuối, 20 chủ đề × 3 lăng kính: 60/60 brief đủ 5 bài, 64 bài lấy theo lăng kính, **34/60 brief không có bài nào theo lăng kính** và
dùng toàn bài đại diện. Đọc tiêu đề thì phần lớn 64 bài đúng lăng kính, còn vài bài sai ("GelSlim 4.0: Focusing on Touch and Reproducibility").
Đây vẫn là nhận xét bằng mắt; phiếu để hai người chấm: [2026-12-22-brief-seed-papers-grading.md](2026-12-22-brief-seed-papers-grading.md).

### 3.2 Bộ lọc chung

```
primary_topic.id:<topicId>
publication_year:<decisionYear-2>-<decisionYear>
has_abstract:true
language:en
type:article|preprint|conference-paper
```

`review` và `book-chapter` bị loại vì prompt cần phương pháp, dữ liệu, bối cảnh cụ thể để thu hẹp câu hỏi.

### 3.3 Hai loại truy vấn

| Truy vấn | Thêm điều kiện | Xếp theo | Số bài | Giá đo được |
|---|---|---|---|---|
| **Lăng kính** (1 lần cho brief có lăng kính, 3 lần cho brief theo chủ đề) | `title_and_abstract.search.exact:<từ khóa>`, `cited_by_count:>4` | Độ liên quan (mặc định) | 25 | 0,001 USD |
| **Đại diện** (1 lần) | không | `cited_by_count:desc` | 25 | 0,0001 USD |

Truy vấn đại diện trả thêm `total`. Số này đã qua bộ lọc §3.2 nên nhỏ hơn tổng số bài của chủ đề; giao diện gọi là
"bài phù hợp" (§6), không gọi là "bài của chủ đề".

Từ khóa đặt trong hằng số mới `SEED_LENS_TERMS` (`research-brief-seeds.rules.ts`), **không** dùng chung
`LENS_SEARCH_TERMS` của phần độ phủ, vì đổi bộ đó làm thay đổi số độ phủ đã lưu:

| Lăng kính | Từ khóa (`seeds-v1`) |
|---|---|
| `reproducibility` | reproducibility, replicability, "replication study", "reproducible evaluation", "re-evaluation" |
| `transfer` | "cross-dataset", "domain shift", "out-of-distribution", "cross-domain generalization", "domain adaptation" |
| `field-validation` | "real-world deployment", "real-world evaluation", "in the wild", "field study", "clinical validation" |

So với bộ độ phủ, bản này bỏ "replication", "reproduce", "deployment", "generalization" đứng một mình vì quá rộng.
Kết quả thử bộ này ở cuối §3.1.

Gọi qua `fetchOpenAlexPage` với `cursor: "*"` và không truyền `sort`: đã kiểm tra, thứ tự vẫn theo độ liên quan.

### 3.4 Quy tắc chọn 5 bài (hàm thuần, có test)

1. Bỏ bài có tiêu đề chứa survey, review, overview, roadmap, tutorial, perspective (OpenAlex không gắn đúng `review` cho mọi bài),
   technical report, system card, model card (tài liệu công bố mô hình, không phải một nghiên cứu cụ thể).
2. Bỏ bài có tóm tắt dưới `AI_ANALYZABLE_MIN_ABSTRACT_CHARS` (250 ký tự), vì khi nhập sẽ thành `low-quality`.
3. Gộp bản trùng (preprint và bản đã xuất bản) bằng `distinctWorks` có sẵn.
4. Lấy theo suất:

| Loại brief | Theo lăng kính | Đại diện chủ đề |
|---|---|---|
| Có `directionKind` | tối đa 3 | 2 |
| Theo chủ đề (cả 3 lăng kính) | tối đa 1 mỗi lăng kính | 2 |

5. Bài theo lăng kính phải có từ khóa của lăng kính trong tiêu đề (`titleNamesLens`). Suất lăng kính thiếu bài thì bù bằng bài đại diện. Tổng luôn tối đa 5 (`MAX_SEED_PAPERS`).
6. Thứ tự lưu: bài theo lăng kính trước. Giữ danh sách dự phòng tối đa 15 bài để thay bài không nhập được (§4.2).

Kết quả xác định: cùng dữ liệu vào thì cùng 5 bài.

## 4. Luồng chạy

```
POST /research-briefs ─► tạo brief (seeds_status = queued) ─► trả về ngay
                               └─► ai-jobs: "research-brief-seeds"
                                       1. cache Redis của chủ đề + lăng kính?  ── có ─► bước 3
                                       2. gọi OpenAlex (2 hoặc 4 request), chọn bài, ghi cache
                                       3. bài nào đã có trong DB thì dùng lại, thiếu thì nhập
                                       4. ghi seed_paper_ids + seed_source, seeds_status = ready
web: GET /research-briefs/:id mỗi 3 giây khi queued/running ─► hiện bài ─► mở nút "Gợi ý câu hỏi"
```

### 4.1 Hàng đợi

Dùng hàng đợi `ai-jobs`, tên job `research-brief-seeds`. Worker này đã được triển khai (Compose và VPS), chạy song song 2
job và đang xử lý phần sinh câu hỏi của brief. Hàng đợi `gaps` chạy từng job một, người dùng phải chờ sau các phân tích dài.

- `jobId`: `brief-seeds-<briefId>-<seeds_requested_at>`. Job mang theo `requestedAt`; mọi lệnh ghi đều so với `seeds_requested_at`, nên job
  của lần yêu cầu cũ không nhận việc và không ghi được nữa.
- Ghi đè `attempts: 3`, backoff mũ 2 giây, vì mặc định của `ai-jobs` là 1 lần. Job này không gọi LLM nên chạy lại an toàn.
- Worker `failed` ở lần cuối thì gọi `failSeeds(briefId)`.
- Quét job mồ côi mỗi 2 phút như `sweepStuckPreReviews`: brief `queued`/`running` quá 5 phút mà job không còn sống thì chuyển
  `failed`. Mốc thời gian là `seeds_requested_at`, không dùng `updated_at`, vì người dùng sửa brief cũng làm nó đổi.

### 4.2 Nhập bài

1. Tra DB theo `openalex_id` và DOI.
   - Có và `active`: dùng lại, không ghi đè. Riêng bài `active` chưa có tóm tắt đủ dài (ví dụ nhập từ trích dẫn diễn đàn) thì nhập để bổ
     sung tóm tắt, vì câu hỏi cần đọc tóm tắt.
   - Có nhưng khác `active` (đã gỡ, chất lượng thấp, bản nháp): **bỏ qua, lấy bài dự phòng**. Không nhập lại, vì `upsertPaper` tính
     lại `data_status` cho bài nguồn OpenAlex và có thể đưa bài đã bị từ chối trở lại.
   - Chưa có: nhập bằng `ingestOpenAlexWorks(..., { origin: { source: "brief-seed", detail: topicName } })`.
2. Bài nhập lỗi hoặc không `active` thì thay bằng bài dự phòng kế tiếp.
3. Có bài mới thì thêm `EMBEDDING_BACKLOG_JOB`. Không gọi `runImportFollowUps`, vì gắn lại nhãn toàn kho cho 5 bài là quá nặng.

`"brief-seed"` thêm vào `PAPER_INGEST_SOURCES` và nhãn ở `pages/admin/papers.tsx`. Cột `ingest_source` không có CHECK nên
không cần migration cho phần này.

### 4.3 Cache

Khóa `brief:seeds:<version>:<topicId>:<directionKind|all>:<decisionYear>`, giữ 7 ngày. Lưu mã OpenAlex của tối đa 15 bài đã
xếp, lăng kính của từng bài, `total` và thời điểm chọn. Người sau mở cùng hướng thì thường không tốn request nào. Bài chưa có
trong DB được lấy lại bằng một request lọc theo mã (`openalex_id`). Đổi quy tắc hoặc từ khóa thì tăng `version`.

### 4.4 Khi OpenAlex lỗi, hết ngân sách hoặc không có bài phù hợp

Lỗi tạm thời thì để BullMQ thử lại; sang nhánh dưới ở lần thử cuối, hoặc ngay khi hết ngân sách, không có bài phù hợp hay
biến §5.3 đang tắt. Thứ tự:
1. Dùng `primaryTopicSeedPaperIds` (bài trong DB, **đúng chủ đề chính**), ghi `origin: "corpus"` và lý do.
2. Không có bài nào thì `failed`, giao diện có nút **Thử lại**.

**Ngoại lệ:** brief đang có bài chọn từ OpenAlex hoặc do người dùng chọn thì giữ nguyên bài và chuyển `failed`, không thay bằng bài trong DB.
OpenAlex lỗi tạm thời không được làm danh sách kém đi.

Kiểm tra `isOpenAlexBudgetAvailable()` trước khi gọi. Biến này chỉ nằm trong bộ nhớ từng tiến trình, nên worker vẫn phải xử
lý lỗi 429 như bình thường.

**Xóa `retrievedSeedPaperIds`** (nguồn gây bài lạc đề ở lỗi 2).

### 4.5 Tương tranh

| Tình huống | Xử lý |
|---|---|
| Người dùng tự đổi bài (`PATCH seedPaperIds`) khi job đang chạy | `PATCH` đặt `ready`, `origin: "user"`. Job chỉ ghi bằng `updateMany where seeds_status = 'running'`, nên không đè lựa chọn của người dùng |
| Brief đã thành dự án hoặc lưu trữ khi job đang chạy | Lệnh ghi có thêm `status = 'DRAFT'`; không khớp thì bỏ kết quả |
| Hai job cho cùng brief | Job nhận việc bằng `updateMany` với đúng `seeds_requested_at` của nó và trạng thái `queued` hoặc `running`; `count = 0` thì thoát. Nhờ vậy lần chạy lại của BullMQ, kể cả sau khi worker chết, vẫn tiếp tục được |
| Bấm lấy bài và sinh câu hỏi gần như cùng lúc | Lệnh nhận việc của mỗi bên kiểm tra luôn trạng thái của bên kia trong `updateMany`. Bên sinh câu hỏi không nhận được việc thì hoàn credit như hiện nay |
| Tạo dự án khi bài còn đang được lấy | Cho phép. Dự án bắt đầu không có bài khởi đầu; web nói rõ điều này trước khi tạo |
| Hai người cùng nhập một bài | `upsertPaper` đã xử lý P2002 |

### 4.6 Sinh câu hỏi bám vào bài (prompt v4)

Bài khởi đầu tốt hơn chưa đủ để câu hỏi chính xác. Prompt hiện tại (`research-brief-questions-v3`) có hai chỗ hở:

| Chỗ hở | Vì sao |
|---|---|
| AI có thể hỏi lại điều bài báo đã trả lời | Prompt không biết bài nào đã làm đúng lăng kính. Thiết kế này cố ý đưa các bài đó vào, nên rủi ro tăng |
| AI có thể gán cho bài một phương pháp hay dữ liệu mà bài không có | `validateBriefQuestions` chỉ kiểm tra mã bài (P1..P5) có trong danh sách, không kiểm tra nội dung |

Tăng lên `research-brief-questions-v4`. Vẫn một lần gọi LLM (hỏi lại tối đa một lần như hiện nay), vẫn 5 credit. Mỗi câu hỏi AI trả
thêm ba trường:

```jsonc
{
  // ... question, scope, whyNow, evidenceToSeek, paperIds, kind như v3
  "quotes": [{ "paper": "P1", "about": "data", "text": "a large-scale field study" }],
  "difference": { "comparedTo": "P1", "dimension": "population", "text": "Xét học sinh phổ thông thay vì sinh viên đại học." },
  "searchQuery": "AI generated exam quality high school"
}
```

**a) Đánh dấu bài đã làm theo lăng kính.** Khối `SEED PAPERS` ghi thêm nhãn lấy từ `seed_source.chosenAs`:
`role: already-studies-<lens>` hoặc `role: representative`. Khi câu hỏi **dẫn** một bài cùng lăng kính, `difference` là bắt buộc:
- `comparedTo` phải là bài được dẫn mang nhãn lăng kính đó.
- `dimension` là một trong `data | population | setting | method | measure`.
- `text` qua cùng bộ lọc cấm khẳng định khoảng trống (`claimsResearchGap`). Đây là điểm khác so với **một bài cụ thể**, không
  phải lời khẳng định chưa ai làm.

Bản đầu bắt buộc `difference` cả khi câu hỏi không dẫn bài cùng lăng kính nào. Chạy thử cho thấy AI khi đó so với một bài không liên quan
("tinh chỉnh OpenVLA thay vì hiệu chuẩn cảm biến xúc giác"), nên đã bỏ.

Câu hỏi không dẫn bài cùng lăng kính (kể cả khi bài lấy từ kho hoặc do người dùng chọn, vì khi đó không có nhãn) thì bỏ trống `difference`.

**b) Trích nguyên văn.** Mỗi bài trong `paperIds` cần ít nhất một `quotes`, từ 20 đến 300 ký tự, giữ nguyên ngôn ngữ của bài. Code tìm cụm đó
trong đúng tiêu đề và phần tóm tắt **đã gửi cho AI** (đã cắt 1.200 ký tự). Dùng lại `quoteAppearsIn` (`gap-closure/closure.rules.ts`), hàm mà
phân tích khoảng trống đang dùng; nó đã chuẩn hóa Unicode, chữ hoa, khoảng trắng, dấu nháy và gạch nối. Cụm không khớp bị bỏ. Bài được dẫn mà
không còn cụm nào khớp thì loại câu hỏi. Tóm tắt được cắt ở ranh giới từ, vì cắt ngang từ thì AI trích cả nửa từ.

Kiểm tra này chứng minh cụm trích có thật trong bài. Nó **không** chứng minh câu hỏi hiểu đúng bài; phần đó do người chấm (§9).

`whyNow` có số lạ hoặc thiếu từ dè dặt thì để trống và giữ câu hỏi (v3 loại cả câu). Prompt xin 3 câu thay vì "2 hoặc 3" để có dư khi một câu
bị loại. Prompt cũng dặn: tên chủ đề lệch với nội dung các bài thì hỏi theo nội dung bài.

Câu bị loại xử lý như v3: còn dưới 2 câu hợp lệ thì hỏi lại một lần, vẫn hỏng thì `failed` và hoàn credit. Khóa cache đã có hash
của prompt nên nhãn bài đổi thì cache tự đổi.

**c) Lưu trữ.** Các trường nằm trong jsonb `questions`, không cần thêm cột. Cụm trích được lưu lại nên vẫn đọc được khi tóm tắt bài
đổi sau lần đồng bộ khác. Câu hỏi mẫu và câu hỏi AI cũ không có các trường này; kiểu dùng chung để chúng là tùy chọn.

`PATCH selectedQuestion` dùng schema `strict` và web đang gửi nguyên câu hỏi (`{ ...rest, edited: false }`), nên thêm trường mà không sửa
web sẽ bị từ chối 400. Cách làm: web chỉ gửi các trường cũ; server tự chép `quotes`, `difference`, `nearestPapers` từ câu có cùng
nội dung trong `questions`. Khi người dùng sửa chữ thì giữ bản đang có trong `selected_question`. Client không ghi được trích dẫn.

### 4.7 Bài gần nhất với từng câu hỏi

Sau khi tạo dự án người dùng mới chạy được phân tích khoảng trống. Trước đó họ cần thấy câu hỏi đã có ai làm gần giống chưa.

AI viết kèm `searchQuery`: 3–8 từ tiếng Anh. Trong cùng job, trước khi chuyển `ready`, worker tìm bài cho từng câu trên OpenAlex và lưu
tối đa 3 bài vào `nearestPapers`.

```
title_and_abstract.search:<từ 1> OR <từ 2> OR … (tối đa 6 từ)
publication_year:<decisionYear-7>-<decisionYear>
has_abstract:true
type:article|review|preprint|conference-paper|book-chapter
```

**Tìm bài chứa bất kỳ từ nào, rồi tự xếp hạng.** Bản thiết kế đầu gửi nguyên cụm, nhưng OpenAlex khi đó đòi bài phải chứa mọi từ. Đo ngày
2026-12-22 trên 29 cụm do AI viết: 14 cụm không ra bài nào. Cách đang dùng:

1. Bỏ từ nối; đưa từ chung chung (`field`, `validation`, `reproducibility`…) xuống cuối; giữ 6 từ đầu. OpenAlex trả 429 với một số
   truy vấn có từ 6 phép `OR` trở lên.
2. Đếm số bài có từng từ (từ chung chung thì dùng số ước lượng, không hỏi OpenAlex). Từ càng hiếm càng nặng: `ln(10^8 / số bài)`, và mọi từ
   dưới 1.000 bài nặng như nhau. Từ không có bài nào thì bỏ.
3. Tìm hai lượt, mỗi lượt 25 bài: từ hiếm nhất kèm một từ bất kỳ khác, và bất kỳ từ nào.
4. Chỉ giữ bài có ít nhất 2 từ và một nửa tổng trọng số trong tiêu đề hoặc tóm tắt, bài nặng hơn đứng trước. Thà ít hơn 3 bài còn hơn hiện bài lạc đề.
5. Tên có chữ số phải khớp nguyên văn ("CodeT5" không phải "code"); từ thường được khác phần đuôi ("forecast", "forecasting").

**Sửa ngày 2026-12-30.** Bản đầu tính mọi từ như nhau và chỉ tìm một lượt. Câu có cụm "MDPFuzz independent replication failures Gaussian
mixture" ra 3 bài thống kê, vì "independent", "gaussian", "mixture" đủ một nửa số từ; bài gốc của MDPFuzz (8 năm gần nhất chỉ có 3 bài nhắc tên này)
không hiện. Câu về CodeT5 ra 3 bài thị giác máy tính vì "CodeT5" khớp nhầm với "code". Chạy lại 6 câu của hai hồ sơ đó và 5 cụm viết
tay bên dưới: không còn hai lỗi này, câu MDPFuzz ra đúng 1 bài.

Bản đầu ra đủ 3 bài cho cả 29 cụm; chưa đo lại 29 cụm này với cách mới. Tìm theo nghĩa (`search.semantic`) cho kết quả tốt nhưng khóa miễn phí chỉ được 1 lượt mỗi giây và hay bị 503
"heavy load", nên không dùng.

**Không lọc theo chủ đề**, khác với bài khởi đầu. Thử 5 cụm tìm kiếm viết tay (2026-12-22), xem 3 bài đầu:

| Cụm tìm kiếm | Không lọc chủ đề | Lọc `primary_topic.id` |
|---|---|---|
| students critical thinking generative AI programming course | 3 bài sát, đều thuộc "Teaching and Learning Programming" | Mất cả 3 |
| legal domain adaptation language model evaluation | Có LawInstruct, thuộc "Artificial Intelligence in Law" | Mất bài này |
| AI generated exam quality field study | Bài sát nhất đứng đầu | Như nhau ở 2 bài đầu |
| TinyML deployment energy real-world evaluation | 3 bài đúng đề tài | Như nhau |
| reproducible LLM evaluation benchmark variance | Lẫn, 1 bài lệch sang y tế | Lẫn |

Quy tắc:
- Chỉ giữ chữ, số, khoảng trắng và gạch nối trong `searchQuery`, vì dấu phẩy, dấu hai chấm và `|` có nghĩa riêng trong bộ lọc
  OpenAlex. Cụm không hợp lệ thì bỏ qua bước tìm, không loại câu hỏi.
- Bỏ bài khởi đầu của brief và bản trùng (`distinctWorks`).
- Mỗi câu cần tối đa 8 lượt gọi OpenAlex, lỗi thì thử lại một lần. Cả bước giới hạn 20 giây (đo 2026-12-30: 2–5 giây cho 3 câu). Lỗi hoặc quá hạn thì `nearestPapers = null`, câu hỏi vẫn `ready`, không hoàn credit.
- Một câu lỗi thì chỉ câu đó là `null`, câu khác vẫn có bài. Hết ngân sách OpenAlex thì mọi câu là `null`.
- Kết quả rỗng là `[]`. Giao diện **không** được diễn giải thành "chưa ai làm": tìm theo từ khóa có thể sót.
- Cache 7 ngày theo các từ đã chọn và năm quyết định; số bài của mỗi từ cache 30 ngày.

Mỗi mục lưu `openalexId`, tiêu đề, năm, số trích dẫn, DOI. Không lưu tóm tắt.

### 4.8 Bài nào được lưu vào DB

| Loại bài | Lưu vào `papers`? | Lý do |
|---|---|---|
| 5 bài khởi đầu AI đọc để viết câu hỏi | **Có**, ngay khi chọn (§4.2) | Người dùng mở đọc và kiểm chứng được; được gắn vào dự án |
| Ứng viên không được chọn, bài dự phòng | Không, chỉ giữ mã trong cache | Không dùng tới |
| Bài gần nhất (§4.7) | **Chỉ khi người dùng bấm "Thêm vào hồ sơ"** | AI không dùng để viết câu hỏi. Tự nhập thì mỗi lần gợi ý thêm tới 9 bài vào kho chung |

**Thêm vào hồ sơ** (`POST /research-briefs/:id/papers`): chỉ nhận `openalexId` có trong `nearestPapers` của chính brief đó, để route này không
thành cửa nhập bài tùy ý. Dùng cùng quy tắc nhập ở §4.2 và nguồn `brief-seed`. Đây là một lần tra một bài, giới hạn 10 giây, làm
ngay trong request như tra DOI ở diễn đàn (`forum-paper.service.ts`). Bài được thêm vào cuối danh sách và ghi vào
`seed_source.addedPaperIds`. Bài không có tóm tắt đủ dài thì từ chối (409), không nhập, để kho không có thêm bản ghi kém chất lượng. Hai lần thêm
cùng lúc không làm mất bài của nhau: chỉ ghi khi danh sách vẫn đúng như lúc đọc. Prompt chỉ đọc 5 bài đầu, nên khi danh sách đã đủ 5 thì bài thêm chỉ đi theo vào dự án, không làm đổi câu hỏi.

Bài nhập từ brief được chọn có chủ đích, nên **không dùng số bài trong DB** để nói chủ đề đang nóng hay còn khoảng trống. Dự
đoán và độ phủ đã đếm trên OpenAlex; giữ nguyên như vậy. Nguồn `brief-seed` giúp lọc các bài này khi cần.

**Phân tích khoảng trống là ngoại lệ có sẵn:** nó đếm trên toàn DB trước (`scoreGapEvidence`), rồi OpenAlex chỉ có quyền bác bỏ; OpenAlex lỗi
thì tín hiệu từ DB được giữ. Bài nhập thêm làm các số đếm này đổi, có thể theo cả hai hướng. Mỗi brief chỉ thêm vài bài nên ảnh hưởng
nhỏ, nhưng cần xem lại nếu số bài `brief-seed` chiếm tỷ lệ đáng kể trong kho. Thiết kế này không đổi cách đếm đó.

## 5. Dữ liệu và API

### 5.1 Migration (viết tay, không dùng `prisma migrate dev`)

`20261222120000_research_brief_seeds`:

```sql
ALTER TABLE "research_briefs"
  ADD COLUMN "seeds_status" VARCHAR(16) NOT NULL DEFAULT 'idle',
  ADD COLUMN "seed_source" JSONB,
  ADD COLUMN "seeds_requested_at" TIMESTAMPTZ(6);

ALTER TABLE "research_briefs"
  ADD CONSTRAINT "research_briefs_seeds_status_check"
  CHECK ("seeds_status" IN ('idle', 'queued', 'running', 'ready', 'failed'));
```

`idle` dành cho brief cũ: giữ nguyên bài đang có, hiện nút **Lấy bài từ OpenAlex**. Không tự chạy lại hàng loạt.

`seed_source` (kiểu `ResearchBriefSeedSource` trong `@trend/shared-types`):

```jsonc
{
  "origin": "openalex",          // openalex | corpus | user
  "eligiblePapers": 12345,       // total của truy vấn đại diện (§3.3); null khi origin khác openalex
  "yearFrom": 2024, "yearTo": 2026,
  "chosenAs": { "<paper uuid>": "reproducibility" },      // lăng kính, hoặc "topic" = bài đại diện; không có khóa = không do OpenAlex chọn
  "addedPaperIds": [],           // bài người dùng thêm từ "bài gần nhất" (§4.8)
  "fallbackReason": null,        // openalex_unavailable | openalex_budget_exhausted | no_match | disabled
  "rulesVersion": "seeds-v1",
  "selectedAt": "2026-12-22T09:00:00.000Z"
}
```

### 5.2 API

| Method | Path | Thay đổi |
|---|---|---|
| POST | `/research-briefs` | Không còn chọn bài trong request. Trả brief với `seedsStatus: "queued"`. Thêm job lỗi thì brief vẫn được tạo, `seedsStatus: "failed"` |
| GET | `/research-briefs/:id` | Thêm `seedsStatus`, `seedSource`; mỗi `seedPapers[]` thêm `chosenAs` (lăng kính, `topic` hoặc `null`); mỗi câu hỏi AI thêm `quotes`, `difference`, `nearestPapers` |
| POST | `/research-briefs/:id/seeds` | **Mới.** Lấy hoặc lấy lại bài. 202. Chỉ cho chủ brief, brief `DRAFT`, không khi đang `queued`/`running` hoặc đang sinh câu hỏi (409). Giới hạn 10 lần/giờ (`research-briefs:seeds`) |
| POST | `/research-briefs/:id/questions` | Bài đang được lấy thì trả `queued: false`, `reason: "seeds_pending"`, **không trừ credit** |
| PATCH | `/research-briefs/:id` | Server tự chép trích dẫn vào `selected_question` (§4.6c) |
| POST | `/research-briefs/:id/papers` | **Mới.** `{ openalexId }`, thêm một bài gần nhất vào hồ sơ (§4.8). 409 khi brief không còn `DRAFT`, đang lấy bài, đã đủ 10 bài, bài trong DB không `active`, hoặc OpenAlex không có tóm tắt dùng được; 400 khi bài không nằm trong danh sách; 503 khi OpenAlex lỗi. Dùng chung `research-briefs:write` |

**Lấy lại bài khi đã có câu hỏi AI:** câu hỏi đang trích dẫn bài cũ. Bài được trích dẫn trong `questions` và
`selected_question`, cùng bài trong `addedPaperIds`, được giữ ở cuối danh sách, sau 5 bài mới. Cột giới hạn 10 bài: quá số này thì
ưu tiên bài của câu đã chọn, rồi bài người dùng tự thêm.
Prompt vẫn chỉ đọc 5 bài đầu.

### 5.3 Biến môi trường

`BRIEF_SEEDS_FROM_OPENALEX` (`true`/`false`, mặc định `true`), kiểm tra bằng Zod trong `config/env.ts`. Tắt thì dùng nhánh
§4.4. Các số khác (5 bài, 25 ứng viên, 5 trích dẫn, 3 năm) là hằng số cạnh quy tắc.

## 6. Giao diện (`research-brief-detail.tsx`)

| Trạng thái | Hiển thị |
|---|---|
| `queued`, `running` | "Đang chọn bài khởi đầu từ OpenAlex…". Nút **Gợi ý câu hỏi** bị khóa. Câu hỏi mẫu vẫn chọn được |
| `ready`, `openalex` | "**5 bài, chọn từ 12.345 bài phù hợp trên OpenAlex (2024–2026).** Đây là điểm bắt đầu để đọc, chưa đại diện cho toàn bộ chủ đề." Mỗi bài có nhãn lăng kính hoặc "Tiêu biểu của chủ đề" |
| `ready`, `corpus` | "Các bài này lấy từ kho của hệ thống nên có thể thiếu bài quan trọng." Kèm lý do: OpenAlex không truy cập được, hoặc OpenAlex không có bài phù hợp. Có **Thử lại** nếu là lỗi truy cập |
| `ready`, `user` | "Các bài do bạn chọn." |
| `failed` | "Chưa lấy được bài khởi đầu." + **Thử lại** + link Tìm bài báo (có sẵn). Nếu hồ sơ đã có bài: "Chưa lấy được bài mới. Các bài đang có vẫn được giữ nguyên." |
| `idle` (brief cũ) | Bài hiện có (nếu có) + **Lấy bài từ OpenAlex** |

- Brief có hướng mà không bài nào mang nhãn lăng kính: nói rõ các bài là bài tiêu biểu, và điều đó chưa có nghĩa là chưa ai làm.
- Không có bài và lý do là `no_match` hoặc `disabled`: không hiện nút, vì hỏi lại cũng cho kết quả cũ.
- Nút lấy bài chỉ có ở brief `DRAFT`, và bị khóa khi đang sinh câu hỏi.
- Form tạo dự án nhắc rằng dự án tạo lúc này sẽ chưa có bài, nếu bài đang được chọn.

Component: `components/starter-papers.tsx`.

`useResearchBrief` tự tải lại mỗi 3 giây khi `questionsStatus` **hoặc** `seedsStatus` đang `queued`/`running`. Chuỗi mới có
bản `vi` và `en` trong `i18n/locales/research-briefs.ts`.

**Mỗi câu hỏi AI** hiện thêm, thu gọn dưới nút "Căn cứ":
- **Trích từ bài:** cụm trích nguyên văn, kèm link tới bài.
- **Khác với bài đã có:** "So với «tên bài»: …". Không dùng chữ "mới" hay "chưa ai làm".
- **Bài gần nhất trên OpenAlex:** tối đa 3 bài, link ngoài, nút **Thêm vào hồ sơ**. Kèm dòng "Hãy đọc trước khi chọn câu hỏi. Tìm theo
  từ khóa nên có thể sót bài."
  - Bài đã có trong hồ sơ thì hiện "Đã có trong hồ sơ" thay cho nút. Nút bị khóa khi đang lấy bài khởi đầu hoặc hồ sơ đã đủ 10 bài.
  - Bài người dùng thêm có nhãn "Bạn thêm" trong danh sách bài khởi đầu.
  - `[]`: "Không thấy bài nào khớp từ khóa của câu hỏi này. Điều đó chưa có nghĩa là chưa ai làm."
  - `null`: "Chưa tìm được bài gần nhất."
- Câu người dùng đã sửa: ghi "Căn cứ của câu gốc, trước khi bạn sửa."

**Sửa chuỗi đã cũ:** `Brief questions explainer` vẫn nói khoảng trống thuộc "bước Phân tích khoảng trống", trong khi bước đó đã chuyển vào dự
án. Đổi thành: "AI viết câu hỏi từ các bài khởi đầu và số liệu dự đoán. AI không kết luận có khoảng trống; việc đó làm trong dự án."

## 7. Chi phí OpenAlex

| Trường hợp | Request | USD |
|---|---|---|
| Chọn bài, brief có lăng kính | 2 | 0,0011 |
| Chọn bài, brief theo chủ đề | 4 | 0,0031 |
| Chọn bài, cache trúng và bài đã có trong DB | 0 | 0 |
| Bài gần nhất, mỗi lần sinh câu hỏi | 2–3 | 0,002–0,003 |

Khóa miễn phí có 1 USD/ngày, dùng chung với đồng bộ và dự đoán. Nếu dành riêng, mức này đủ khoảng 160 brief theo chủ đề mỗi
ngày, tính cả một lần sinh câu hỏi cho mỗi brief và không trúng cache.

## 8. File thay đổi

| File | Việc |
|---|---|
| `modules/research-briefs/research-brief-seeds.rules.ts` (mới) | Từ khóa, dựng bộ lọc, chọn 5 bài. Hàm thuần |
| `modules/research-briefs/research-brief-seeds.service.ts` (mới) | Job, cache, nhập bài, dự phòng, quét job mồ côi |
| `modules/research-briefs/research-brief-papers.ts` (mới) | Tra bài trong DB, dùng chung cho hai dịch vụ |
| `modules/research-briefs/research-brief.service.ts` | `create` thêm job; `update` ghi `origin: "user"`; `requestQuestions` kiểm tra `seeds_pending`; bỏ `retrievedSeedPaperIds` |
| `modules/research-briefs/research-brief.prompt.ts` | Prompt v4: nhãn bài, `quotes`, `difference`, `searchQuery`; các bước kiểm tra ở §4.6 |
| `modules/research-briefs/research-brief-nearest.{rules,service}.ts` (mới) | Chọn từ, bộ lọc, xếp hạng; tìm bài gần nhất, nhập bài người dùng thêm |
| `modules/research-briefs/research-brief-import.ts` (mới) | Tra và nhập bài OpenAlex, dùng chung cho hai dịch vụ |
| `modules/api-sync/providers/openalex.client.ts` | `fetchOpenAlexWorksOnce`: một lần gọi, có giới hạn thời gian; tham số `select` |
| `research-brief.{mapping,routes,controller}.ts` | DTO và route mới. `seedPaperReason` thêm lý do riêng cho bài người dùng tự thêm, vì lý do hiện tại là "Bài tiêu biểu từ dự đoán xu hướng" |
| `workers/ai-jobs.worker.ts` | Nhận job mới, xử lý `failed`, quét định kỳ |
| `prisma/research.prisma` + migration | §5.1 |
| `packages/shared-types/src/{research-brief,paper}.ts` | Kiểu mới, `"brief-seed"` |
| `config/env.ts`, `.env.example`, `docs/environment-variables.md` | §5.3 |
| `scripts/brief-seeds-eval.ts` (mới), `package.json` | `eval:brief-seeds`, chỉ đọc |
| `scripts/brief-questions-eval.ts`, `brief-eval-topics.ts`, `brief-questions-v3.prompt.ts` (mới) | `eval:brief-questions`; xóa bản v3 sau khi chấm xong |
| Web: `starter-papers.tsx`, `question-grounding.tsx`, `nearest-papers.tsx` (mới), `research-brief-detail.tsx`, `use-research-briefs.ts`, api, i18n, `pages/admin/papers.tsx`, `constants/api.ts` | §6 |

## 9. Kiểm chứng

**Test tự động**
- Quy tắc: chia suất 3+2 và 1+1+1+2, bù bài, bỏ bài tổng quan, gộp trùng, kết quả xác định.
- Bộ lọc luôn có `primary_topic.id` và khoảng năm.
- Dịch vụ: bài có sẵn không bị nhập lại; bài bị từ chối không được dùng và không được đưa trở lại; OpenAlex lỗi thì dùng bài
  đúng chủ đề trong DB; không có bài thì `failed`.
- Tương tranh: người dùng sửa bài hoặc tạo dự án giữa chừng thì job không ghi đè.
- `requestQuestions` khi `seeds_pending` không trừ credit.
- Prompt v4: cụm trích không có trong bài thì loại câu; cụm nằm ngoài phần tóm tắt đã gửi thì loại; khác dấu nháy, chữ hoa thì vẫn
  nhận; có bài cùng lăng kính mà thiếu `difference` thì loại; `difference` khẳng định khoảng trống thì loại.
- Bài gần nhất: OpenAlex lỗi thì câu hỏi vẫn `ready` và `nearestPapers = null`; ký tự đặc biệt không lọt vào bộ lọc; bỏ bài khởi đầu.
- `PATCH`: trích dẫn do client gửi bị từ chối; server chép đúng; sửa chữ thì vẫn giữ.
- `POST /papers`: từ chối mã không có trong `nearestPapers`.
- Web: từng trạng thái ở §6, kể cả `[]` và `null` của bài gần nhất.

**Đo chất lượng bài** (`eval:brief-seeds`): 20 chủ đề ở 10 lĩnh vực con × 3 lăng kính, in ra bài được chọn kèm cột
trống để hai người chấm độc lập: (a) đúng chủ đề, (b) đúng lăng kính.

| Chỉ số | Mức cần đạt (đề xuất) |
|---|---|
| Đúng chủ đề | ≥ 90% |
| Đúng lăng kính, chỉ tính bài lấy theo lăng kính | ≥ 60% |
| Brief có đủ 5 bài | ≥ 90% |

Không đạt mục (b) thì sửa từ khóa trước, chưa bật cho người dùng.

**Đo chất lượng câu hỏi** (`eval:brief-questions`, có gọi LLM): 10 brief, sinh câu hỏi bằng v3 và v4 rồi trộn thứ tự, để
người chấm không biết câu nào của bản nào. Script giữ một bản sao prompt v3 để so.

| Chỉ số | Mức cần đạt (đề xuất) |
|---|---|
| Phương pháp, dữ liệu, bối cảnh trong câu hỏi đúng với bài được dẫn | ≥ 80% và không thấp hơn v3 |
| Câu hỏi không hỏi lại điều bài được dẫn đã trả lời | ≥ 80% và cao hơn v3 |
| Lần sinh thất bại sau khi đã hỏi lại | ≤ 10% |
| Có ít nhất 1 trong 3 bài gần nhất cùng vấn đề với câu hỏi | ≥ 70% |

Chạy ngày 2026-12-22 với `gemini-3.1-flash-lite`: v4 cho 29 câu trên 10 brief, không lần nào phải hỏi lại hay thất bại; v3 cho 20 câu. Hai chỉ
số đầu **chưa có người chấm**. Đọc lướt vẫn thấy lỗi ở chủ đề có tên lệch nội dung (T10028), và có câu nêu điểm khác mà bài đã làm (T10653).

Tỷ lệ thất bại quá cao thì nới số trích dẫn bắt buộc (một cụm mỗi câu thay vì mỗi bài) trước khi nới các kiểm tra khác.

## 10. Hạn chế và việc sau này

- **Năm bài không đại diện cho cả chủ đề.** Chúng đủ để viết câu hỏi cụ thể, không đủ để nói điều gì còn thiếu.
- **Trích dẫn đúng chưa chắc câu hỏi đúng.** Code chỉ kiểm tra được cụm trích có thật; AI vẫn có thể hiểu sai bài.
- **Bài gần nhất phụ thuộc từ khóa AI viết.** Đọc lướt 29 cụm thấy phần lớn sát đề tài, nhưng cụm mơ hồ vẫn ra bài lạc ("language generation in
  the limit" ra bài về pin). Chỉ số "≥ 70%" ở §9 chưa có người chấm.
- **AI chỉ đọc tóm tắt**, không đọc toàn văn, nên có thể hỏi điều đã được trả lời trong thân bài.
- **Ưu tiên bài tiếng Anh và bài đã được trích dẫn**, nên có thể bỏ sót bài mới trong vài tháng gần nhất.
- **Từ khóa chỉ là gần đúng** cho lăng kính, giống phần độ phủ. Đòi từ khóa trong tiêu đề làm sót bài đúng nhưng đặt tên khác.
- **Tên chủ đề của OpenAlex có khi lệch nội dung:** "Topic Modeling" (T10028) thực ra chứa phần lớn bài về mô hình ngôn ngữ lớn, nên bài đại diện là
  Llama 3 và DeepSeek-R1. Bài vẫn đúng chủ đề theo cách OpenAlex phân loại, nhưng người dùng có thể thấy lạ.
- **Độ phủ có cùng vấn đề từ khóa:** "replication" trong `LENS_SEARCH_TERMS` có thể đếm thừa ở chủ đề mạng và hệ thống phân
  tán. Nên xem lại riêng và tăng `COVERAGE_TERMS_VERSION`.
- **`representativePapers`** (AI giải thích dự đoán) vẫn chọn bài theo DB. Có thể dùng lại quy tắc ở đây sau.
- **Job sinh câu hỏi chưa có bộ quét job mồ côi:** worker bị tắt đột ngột thì brief kẹt ở `running`. Nên sửa riêng.

## 11. Cần nhóm quyết

| # | Câu hỏi | Đề xuất |
|---|---|---|
| 1 | Chỉ lấy bài tiếng Anh? | Có. Bài tiếng khác làm nhiễu rõ khi thử |
| 2 | Tỷ lệ 3 bài theo lăng kính + 2 bài đại diện? | Có. Lăng kính không hợp với mọi chủ đề |
| 3 | Tự lấy bài ngay khi tạo brief hay chờ người dùng bấm? | Tự lấy. Không tốn credit, tối đa 5 bài mỗi brief |
| 4 | Làm prompt v4 cùng đợt với phần chọn bài? | Có. Chỉ đổi nguồn bài mà không đánh dấu thì AI dễ hỏi lại điều bài đã trả lời |
| 5 | Bài gần nhất tự lưu vào DB hay chờ người dùng bấm? | Chờ bấm. AI không dùng chúng để viết câu hỏi |

## 12. Checklist

| # | Việc | Trạng thái |
|---|---|---|
| 1 | Nhóm duyệt §11 | ☐ |
| 2a | Hàm quy tắc + test + `eval:brief-seeds`; chỉnh từ khóa | ☑ |
| 2b | Hai người chấm phiếu (`2026-12-22-brief-seed-papers-grading.md`) | ☐ |
| 3a | Prompt v4 + test + `eval:brief-questions` | ☑ |
| 3b | Hai người chấm câu hỏi v3 và v4 (`2026-12-22-brief-questions-grading.md`) | ☐ |
| 4 | Migration, kiểu dùng chung, biến môi trường | ☑ |
| 5 | Dịch vụ chọn bài, worker, API (`POST /:id/seeds`) + test. Đã chạy với worker và OpenAlex thật trên bản sao DB: 1–3 giây mỗi brief | ☑ |
| 6 | Bài gần nhất, thêm vào hồ sơ + test. Đã đo trên 29 cụm từ khóa thật | ☑ |
| 7a | Web: bài khởi đầu + test. Đã xem trên trình duyệt với backend và worker thật (bản sao DB) | ☑ |
| 7b | Web: căn cứ của câu hỏi + test. Đã xem trên trình duyệt với Gemini và OpenAlex thật (bản sao DB): sinh, chọn, sửa câu hỏi | ☑ |
| 7c | Web: bài gần nhất, **Thêm vào hồ sơ** + test. Đã chạy thật trên bản sao DB: sinh câu hỏi khoảng 9 giây, thêm bài, tạo dự án có đủ 6 bài | ☑ |
| 8 | Chạy thử thật: tạo brief T14414 trên DB local, có đủ bài, câu hỏi có trích dẫn và bài gần nhất | ☐ |
