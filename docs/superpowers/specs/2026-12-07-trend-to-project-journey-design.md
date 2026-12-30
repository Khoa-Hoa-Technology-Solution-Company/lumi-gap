# Từ xu hướng đến dự án nghiên cứu (Trend → Project journey) — thiết kế

> Trạng thái: **bản thiết kế, chưa triển khai** (2026-12-07). Mục "Checklist" ở cuối ghi phần nào xong.
> **Cập nhật 2026-12-30:** xu hướng chỉ khoanh vùng và gợi ý **hướng tìm hiểu ban đầu**; câu hỏi nghiên cứu được chốt trong dự án, xem §4.5. Chỗ nào §4.1 và §4.4 khác §4.5 thì theo §4.5.
> Spec nền: [2026-12-07-trend-forecast-design.md](2026-12-07-trend-forecast-design.md) (dự đoán, hướng nghiên cứu theo
> tín hiệu §3.9). Nếu phiên AI dừng giữa chừng, đọc file này rồi làm tiếp từ mục đầu tiên chưa đánh dấu ✅.

## 1. Vấn đề và mục tiêu

Trang Xu hướng đã có thống kê (verdict Mann–Kendall) và dự đoán có xác suất (forecast). Nhưng người dùng xem xong
**không làm được gì tiếp**: mỗi trang đứng riêng, chỉ có vài nút link, chuyển sang luồng khác phải bắt đầu lại từ đầu.

**Mục tiêu:** một người chưa biết bắt đầu nghiên cứu từ đâu có thể đi một mạch:

```
1. Xem xu hướng ─► 2. Đề tài tiềm năng ─► 3. Khoanh vùng câu hỏi ─► 4. Hướng dễ có khoảng trống ─► 5. Tạo dự án ─► 6. Nghiên cứu trong dự án
   (có sẵn)           (có sẵn)              (spec này)                  (spec này)                     (spec này)       (có sẵn)
```

Spec này làm **bước 3–5** và **cây cầu giữa các bước**: ngữ cảnh đi theo người dùng, không bắt nhập lại.

### Nguyên tắc

1. **Dự đoán khách quan, giống nhau cho mọi người, không cần hồ sơ.** Không ẩn chủ đề, không xếp hạng theo hồ sơ.
   Người dùng mới dùng được ngay. Người muốn chuyển hướng vẫn thấy mọi xu hướng.
2. **Người dùng tự chọn góc nhìn:** "Khám phá" (mặc định, toàn ngành IT) hoặc "Theo vùng tôi chọn" (subfield / từ khóa).
   Cá nhân hóa theo hồ sơ nằm ngoài phạm vi (xem §9).
3. **Dự đoán không phải bằng chứng khoảng trống.** Giữ nguyên quy tắc của prompt Gaps (`gaps.prompt.ts`: *"A forecast…
   provides no evidence for a gap"*). Điểm cơ hội ở §4 chỉ là **gợi ý nên xem chỗ nào trước**. Khoảng trống chỉ được
   xác nhận bằng Gap Analysis có bằng chứng từ tài liệu.
4. **Mọi bước tốn credit hoặc gọi LLM đều do người dùng bấm**, có xem trước và xác nhận. Không tự chạy nền thay người dùng.
5. **Tái dùng module có sẵn** (`gaps`, `projects`, `trend-follow`, `ai-jobs`). Không dựng luồng song song.

## 2. Hiện trạng (đã kiểm tra trong code)

| Mảnh | Có gì | Thiếu gì |
|---|---|---|
| Hướng nghiên cứu từ forecast | `trend-forecast-research.ts`: 3 lăng kính (`field-validation`, `reproducibility`, `transfer`), câu hỏi **mẫu** điền tên chủ đề, `scope`, `evidenceToSeek`, `searchQuery` | Câu hỏi chung chung, không dựa vào nội dung bài báo; không lưu được |
| Bài tiêu biểu | `representativePapers()` (`trend-forecast.data.ts:118`): ≤5 bài local, primary topic, 2 năm gần nhất, theo citation; id là `publicDatabaseId` | Chỉ dùng cho prompt giải thích, **không lưu**; rỗng khi corpus local thưa |
| Forecast → Gaps | Nút "xem bằng chứng" → `/research-gaps?topic&topicId&researchQuestion&from=forecast` (`trend-navigation.ts:42–49`); trang Gaps điền sẵn `topic`, `researchQuestion`, hiện banner (`research-gaps.tsx:168, 376`) | `topicId` không được gửi vào phân tích; không gửi bài khởi đầu; kết quả không quay về forecast |
| Gap Analysis | `POST /api/v1/gaps/analyze` (30 credit, worker `gaps`, có `researchQuestion`, `projectId`, `selectedPaperIds` ≤10, `evidenceMode`) | — |
| Xem trước bằng chứng | `POST /api/v1/gaps/evidence-preview`: không tốn credit, gọi embedding (không gọi LLM sinh văn bản) | — |
| Tạo dự án | `POST /api/v1/projects` (`createProjectSchema` ở `project.controller.ts:18`, `.strict()`): `title`, `description` (phải qua `researchContextText`), `keywords`, `researchField`/`researchAreas`, `idempotencyKey`… Service tạo kèm `ResearchPlan` (`problem = description`) | Không nhận câu hỏi, bài, task lúc tạo; phải gọi thêm |
| Kế hoạch dự án | `ResearchPlan` (`collaboration.prisma:53`): `problem`, `objectives`, `questions Json`, `scope`, `methodology`, `searchStrategy`; `PUT /projects/:id/plan` | — |
| Bài và task dự án | `POST /projects/:id/papers` (`{ paperId, proposalReason? }`), `POST /projects/:id/tasks` (`createTaskSchema`) | — |
| Xu hướng → dự án | `AddTrendToProjectButton` lưu `ProjectTrendSnapshot` (`POST /projects/:id/trend-snapshots`) vào dự án **đã có** | Không tạo được dự án mới từ xu hướng |
| Gap → dự án | `gap-project-dialog.tsx` mở `CreateProjectForm` với `initialIdea` | Chỉ mang tiêu đề và mô tả gap |
| Theo dõi | `trend-follow.service.ts`: báo khi verdict của chủ đề đã follow thay đổi | Không báo theo forecast. `topic-watch` là công cụ admin để nhập dữ liệu, **không** gửi thông báo |
| Ngữ cảnh xuyên luồng | Chỉ có query param và localStorage | Không có đối tượng ngữ cảnh chung |

## 3. Khái niệm chính: Hồ sơ hướng nghiên cứu (Research Brief)

Một đối tượng thuộc về người dùng, **dày dần qua từng bước**, là thứ được mang từ xu hướng đến dự án.
Nó cũng là "danh sách hướng đã lưu": người dùng có thể lưu vài hướng, so sánh, quay lại sau.

```
Brief = nguồn (forecast run, topic, lăng kính, tín hiệu)
      + bài khởi đầu
      + câu hỏi nghiên cứu (các phương án + phương án đã chọn)      ← bước 3
      + độ phủ tài liệu + liên kết Gap Analysis                     ← bước 4
      + projectId khi đã chuyển thành dự án                          ← bước 5
```

### 3.1 Bảng dữ liệu (migration viết tay, **không** dùng `prisma migrate dev`)

Model `ResearchBrief` → bảng `research_briefs` (đặt trong `prisma/research.prisma`):

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid PK | |
| `owner_id` | uuid FK → users, `ON DELETE CASCADE` | |
| `status` | varchar(16) | `DRAFT` \| `CONVERTED` \| `ARCHIVED` |
| `source_kind` | varchar(24) | `FORECAST_DIRECTION` \| `FORECAST_TOPIC` \| `TOPIC_TREND` (mở rộng sau) |
| `forecast_run_id` | uuid FK → trend_forecast_runs, `ON DELETE SET NULL` | Run bị dọn (giữ 12 run) không làm mất brief |
| `topic_id` | varchar(16) | id OpenAlex ngắn, vd `T10028` |
| `topic_name`, `subfield_name` | text | Chụp lại tại thời điểm tạo |
| `direction_kind` | varchar(24) null | Lăng kính, null khi tạo từ một chủ đề không có hướng |
| `language` | varchar(8) | `vi` \| `en`, ngôn ngữ của câu hỏi mẫu lúc tạo |
| `source_snapshot` | jsonb | Xác suất, outlook, tín hiệu, `decisionYear`, `scopeVersion`, câu hỏi mẫu, `scope`, `evidenceToSeek`, `searchQuery` |
| `seed_paper_ids` | uuid[] | Id local (không phải legacy id), ≤10 |
| `questions` | jsonb | Các phương án từ bước 3 (§4.1), `[]` khi chưa sinh |
| `selected_question` | jsonb null | `{ question, scope, evidenceToSeek, paperIds, edited: boolean }` |
| `coverage` | jsonb null | Kết quả §4.2 tại thời điểm tính |
| `gap_analysis_id` | uuid FK → gap_analyses, `ON DELETE SET NULL` | Lần phân tích mới nhất chạy từ brief |
| `project_id` | uuid FK → projects, `ON DELETE SET NULL` | Khi đã chuyển thành dự án |
| `created_at`, `updated_at` | timestamptz | |

Chỉ mục: `(owner_id, status, updated_at DESC)`. Ràng buộc duy nhất **một brief `DRAFT` cho mỗi
`(owner_id, topic_id, direction_kind)`** (partial unique index `WHERE status = 'DRAFT'`). Bấm lại sẽ mở brief cũ,
không tạo trùng.

Thêm cột nullable `brief_id` vào `gap_analyses` (FK, `ON DELETE SET NULL`) để biết phân tích nào chạy từ brief.

### 3.2 Module backend

Module mới `modules/research-briefs/` theo chuẩn §6 của CLAUDE.md: `dto/research-brief.schema.ts`,
`research-brief.controller.ts` (mỏng), `research-brief.service.ts`, `research-brief.routes.ts`. Mount ở
`/api/v1/research-briefs` với `requireAuth, requireResearchWorkflow` (giống `gaps`, `projects`).

| Method | Path | Việc | Tốn |
|---|---|---|---|
| POST | `/` | Tạo hoặc mở brief từ `{ forecastRunId, topicId, directionKind? }` | 0 |
| GET | `/` | Danh sách brief của tôi (`status`, phân trang) | 0 |
| GET | `/:id` | Chi tiết brief, kèm trạng thái gap analysis liên kết | 0 |
| PATCH | `/:id` | Chọn hoặc sửa câu hỏi, đổi bài khởi đầu, lưu trữ | 0 |
| POST | `/:id/questions` | Bước 3: xếp hàng sinh câu hỏi (AI run) | credit, §4.1 |
| POST | `/:id/coverage` | Bước 4: tính độ phủ tài liệu | 0 credit, OpenAlex |
| POST | `/:id/project` | Bước 5: tạo dự án từ brief | 0 |

Mọi route kiểm tra `owner_id`. Response theo envelope `{ success, data }`. Giới hạn tần suất bằng `createRateLimiter`
(tên `research-briefs:write`, `research-briefs:questions`).

**Tạo brief (`POST /`):**
1. Đọc `TrendForecastTopic` của `(forecastRunId, topicId)`. Từ chối nếu không có hoặc `flagged = true`
   (chủ đề bị gắn cờ nhảy bậc không được coi là dự đoán).
2. Lấy hướng của chủ đề từ `buildForecastResearchDirections` (cùng run, cùng ngôn ngữ) nếu có `directionKind`.
3. Bài khởi đầu: gọi `representativePapers(topicId, decisionYear, 5)`, đổi id công khai về uuid local. Nếu rỗng, lấy
   bằng `retrieve()` (`modules/retrieval/retriever.ts`) trên `searchQuery`: có gọi embedding, không gọi LLM sinh văn
   bản, tối đa 5. Vẫn rỗng thì ghi mảng rỗng
   và web nói rõ "corpus chưa có bài cho chủ đề này" (gợi ý dùng Tìm bài báo).
4. Ghi `source_snapshot` để brief không phụ thuộc run còn hay đã bị dọn.

## 4. Các bước

### 4.1 Bước 3 — Câu hỏi nghiên cứu cụ thể

**Đầu vào:** câu hỏi mẫu của lăng kính, `scope`, `evidenceToSeek`, các tín hiệu (đã làm tròn như `forecastSignals`),
tiêu đề và abstract của bài khởi đầu.
**Đầu ra:** 2–3 phương án, mỗi phương án:

```json
{ "question": "...", "scope": "...", "whyNow": "...", "evidenceToSeek": "...", "paperIds": ["..."], "kind": "reproducibility" }
```

**Cách chạy:** thêm job type `research_brief_questions` vào `AI_JOB_TYPES` (`ai-jobs/ai-run.service.ts`), để worker
`ai-jobs` chạy (không gọi LLM trong request handler; worker bọc `withUserAi(ownerId, …)` nên dùng kết nối AI cá nhân
nếu người dùng có). Web theo dõi trạng thái như các AI run khác. Kết quả ghi vào `research_briefs.questions`.

**Prompt** `research-brief-questions-v1` (file `research-brief.prompt.ts`, hàm thuần + test), theo đúng mẫu của
`trend-explain.prompt.ts` và `trend-forecast.prompt.ts`:
- `UNTRUSTED_DATA_PREAMBLE`; abstract là dữ liệu, không phải chỉ dẫn.
- Giữ nguyên lăng kính và chủ đề. Câu hỏi phải hẹp hơn câu mẫu: nêu phương pháp, dữ liệu hoặc bối cảnh cụ thể lấy từ bài.
- `paperIds` chỉ được lấy trong danh sách bài khởi đầu, mỗi phương án ≥1 bài khi có bài.
- `whyNow` chỉ được dùng số có trong METRICS (`collectAllowedNumbers` / `findUnsupportedNumbers`), bắt buộc rào đón,
  cấm khẳng định khoảng trống ("chưa ai làm", "lần đầu tiên"…), vì đó là việc của bước 4.
- Không có bài khởi đầu thì không gọi LLM: trả về câu mẫu làm phương án duy nhất.

**Validator** từ chối và hỏi lại một lần (như `generateTrendExplanationWithRetry`), lần hai vẫn sai thì run `failed`,
hoàn credit. **Cache** qua `cachedGenerateJSON`, `task: "research-brief-questions"`, `keyParts` gồm `topicId`,
`directionKind`, `decisionYear`, ngôn ngữ, `seedPaperIds`.

**Credit:** thêm hành động `generate_brief_questions` vào `credit-policy.ts`. Mức đề xuất 5 (cần nhóm quyết, §10).
Cache trúng thì hoàn như Gaps.

Người dùng chọn một phương án hoặc sửa tay (`PATCH`, `edited: true`). Câu đã sửa vẫn đi tiếp được.

**Đã làm (khác bản thiết kế ở chỗ chạy job):** không thêm loại job vào `AI_JOB_TYPES`/`ai_runs`. Trạng thái nằm ngay trên
brief (`questions_status` = template | queued | running | ready | failed, `questions_error`, `questions_credit_tx_id`,
migration `20261207220000_research_brief_questions`), job có tên riêng trên hàng đợi `ai-jobs`. Lý do: web chỉ cần poll
`GET /research-briefs/:id`, hoàn credit gắn với brief, không phải sửa luồng chung của AI run. Câu hỏi AI đứng trước,
câu mẫu vẫn giữ ở cuối danh sách để người dùng chọn. Job không để BullMQ tự thử lại; lỗi sau lần hỏi lại thì `failed`
và hoàn credit một lần.

### 4.2 Bước 4a — Độ phủ tài liệu và điểm cơ hội (không LLM)

Trả lời câu "trong chủ đề này, đã có bao nhiêu bài làm đúng loại câu hỏi này?". Ít bài phủ trong một chủ đề đang lên
là **chỗ nên xem trước**, chưa phải khoảng trống.

**Cách đo** (OpenAlex, toàn bộ cơ sở dữ liệu, mỗi số là một request `group_by` hoặc `count`, 1 credit, cache 7 ngày qua
`trend.openalex-client.ts`):

- `N_topic` = số work có `primary_topic.id = topicId`, `publication_year` trong 3 năm trọn gần nhất, loại work mặc định
  của scope (`DEFAULT_WORK_TYPES_CLAUSE`).
- `N_lens` = cùng điều kiện, thêm `title_and_abstract.search` với cụm từ của lăng kính:

| Lăng kính | Cụm từ tìm (bản đầu, hiệu chỉnh bằng eval) |
|---|---|
| `reproducibility` | replication, reproducibility, reproduce, reproducible, re-implementation |
| `transfer` | cross-dataset, domain shift, out-of-distribution, generalization, transferability |
| `field-validation` | real-world, deployment, in the wild, field study, clinical validation |

- `coverage = N_lens / N_topic`. Hiển thị cả hai số thô để người dùng tự đánh giá.

**Điểm cơ hội** không gộp thành một con số "ma thuật". Web hiển thị **hai trục**:
- *Đà tăng*: xác suất đã hiệu chỉnh của forecast.
- *Độ phủ*: `coverage` so với **trung vị của cùng lăng kính** trên các hướng của run đó (tương đối, tránh ngưỡng tuyệt đối).

Nhãn: "Đang lên, ít bài phủ" (nên xem trước) / "Đang lên, đã nhiều bài" / "Chưa rõ đà tăng". Không dùng chữ "khoảng trống".

**Cập nhật 2026-12-30:** hướng đang lên, ít bài phủ mà **không bài nào** nêu kiểu nghiên cứu đó trong tiêu đề thì nhận nhãn `no_study_of_kind`: "Chưa thấy bài cùng kiểu — kiểm tra xem có hợp chủ đề không".
Số đếm nằm ở `LensCoverage.sameKind` (3 năm trọn cộng năm dự đoán, từ khóa `LENS_STUDY_TERMS`), tốn thêm 1 request cho mỗi hướng. Bản dự đoán cũ chưa có số này nên giữ nhãn cũ cho đến khi chạy
`pnpm --filter backend forecast:coverage` hoặc có bản dự đoán mới.

**Khi nào tính:**
- Trong worker forecast, sau khi xếp hạng: cho **mọi hướng** của `buildForecastResearchDirections` (tối đa 2 mỗi lăng
  kính mỗi subfield, khoảng vài chục hướng, tức vài chục request). Lưu vào `trend_forecast_topics.coverage jsonb`
  (cột mới). Bảng hướng nghiên cứu có thể sắp xếp, lọc theo nhãn.
- Theo yêu cầu (`POST /:id/coverage`) cho brief chưa có số (chủ đề không có hướng, hoặc run cũ). Dùng chung
  `isOpenAlexBudgetAvailable()`; hết budget thì trả `coverage: null` kèm lý do, không lấy corpus local thay thế
  (corpus local thưa, số sẽ sai lệch).

Hàm thuần `lensCoverage()` và `opportunityLabel()` đặt trong `modules/trends/trend-forecast-coverage.ts`, có test.

### 4.3 Bước 4b — Gap Analysis từ brief

> **Cập nhật 2026-12-22:** đã bỏ bước Khoảng trống khỏi trang brief. Luồng còn hai bước: Câu hỏi → Bắt đầu dự án;
> khoảng trống được tìm trong dự án, từ ít nhất 2 bài đã duyệt. Brief đã phân tích trước đó vẫn hiện kết quả. Thiết kế dưới đây
> (và stepper 3 bước ở §5) giữ lại để tham khảo.

Tái dùng trang `/research-gaps` (đã nhận `topic`, `researchQuestion`, `from=forecast`). Thay đổi:

- Link từ brief: `/research-gaps?brief=<id>`. Trang đọc brief qua `GET /research-briefs/:id` để điền `topic`,
  `researchQuestion` (câu đã chọn), `selectedPaperIds` (bài khởi đầu), `evidenceMode = hybrid`. Giữ hỗ trợ query
  param cũ cho link forecast hiện có.
- `AnalyzeGapSchema` thêm `briefId` (uuid, optional). Service kiểm tra brief thuộc người gọi, ghi `gap_analyses.brief_id`
  và cập nhật `research_briefs.gap_analysis_id`.
- Người dùng vẫn duyệt bộ bài qua `evidence-preview` và tự bấm chạy (30 credit, như hiện tại).
- Khi phân tích `ready`, trang brief hiện danh sách gap (tiêu đề, độ tin cậy, trạng thái thẩm định) và nút quay lại
  bước 5. Kết quả rỗng được hiện đúng như vậy ("chưa tìm thấy khoảng trống có bằng chứng"), không che đi.

### 4.4 Bước 5 — Tạo dự án từ brief

**Web:** nút "Bắt đầu dự án" mở `CreateProjectForm` với giá trị điền sẵn (người dùng xem, sửa rồi mới tạo):
- `title`: câu hỏi đã chọn, cắt 100 ký tự (người dùng sửa).
- `description`: câu hỏi + `scope` + `whyNow` + một dòng nguồn ("Từ dự đoán xu hướng năm {decisionYear}, chủ đề
  {topicName}"). Phải qua kiểm tra `researchContextText`.
- `researchField`: `subfieldName`; `keywords`: tên chủ đề và các cụm từ chính của lăng kính.

**Backend `POST /research-briefs/:id/project`** nhận đúng các trường của `createProjectSchema` (tái dùng schema, không
sao chép) cùng `{ attachGaps: boolean, followTopic: boolean }`, rồi trong **một transaction**:

1. Tạo dự án qua cùng hàm của `projectService.createProject` (cần tách phần thân thành hàm nhận `tx`), idempotency
   theo `idempotencyKey`.
2. Cập nhật `ResearchPlan`: `questions = [selected_question]`, `scope`, `searchStrategy = searchQuery`.
3. Thêm bài khởi đầu thành `ProjectPaper` với `proposalReason = "Bài tiêu biểu từ dự đoán xu hướng"`. Bỏ qua bài
   trùng DOI như `addPaperToProject`.
4. Lưu `ProjectTrendSnapshot` từ `source_snapshot` (tái dùng logic `createTrendSnapshot`).
5. Nếu `attachGaps` và phân tích liên kết là của chủ brief, chưa thuộc dự án nào: gán `projectId` cho `GapAnalysis` và
   các `ResearchGap` của nó. Nếu đã thuộc dự án khác thì bỏ qua và báo lại trong response.
6. Tạo 3 task `TODO`: "Đọc các bài khởi đầu", "Xác nhận khoảng trống với bằng chứng", "Viết kế hoạch nghiên cứu".
7. `research_briefs.status = CONVERTED`, `project_id = <id>`. Ghi activity `PROJECT_CREATED_FROM_BRIEF`.

Sau transaction: nếu `followTopic` thì gọi `trendFollowService.create` (lỗi chỉ ghi log, không làm hỏng việc tạo dự án).

> **Bản demo (đã triển khai):** transaction chỉ gồm tạo dự án (qua hook `afterCreate` của `projectService.createProject`),
> đánh dấu brief `CONVERTED` bằng `updateMany … WHERE status = 'DRAFT'` (hai request cùng lúc thì một bên bị 409 và dự án
> của nó bị hoàn tác) và ghi `ResearchPlan` (câu hỏi, phạm vi, chiến lược tìm). Bài khởi đầu, 3 task, snapshot xu hướng và
> follow chạy **sau** transaction qua đúng các service của `POST /projects/:id/papers`, `/tasks`, `/trend-snapshots` để
> giữ nguyên kiểm tra trùng DOI, sàng lọc và phiên bản bảng task. Mục nào lỗi được ghi log và báo lại trong response
> (`skippedPaperIds`, `tasksCreated`, `trendSnapshotSaved`, `followed`). Gắn gap vào dự án chưa làm trong demo.
Response trả `projectId` và danh sách mục đã bỏ qua. Web chuyển sang workspace dự án.

Một brief chỉ chuyển một lần. Gọi lại khi đã `CONVERTED` thì trả về dự án cũ (409 kèm `projectId`).

### 4.5 Hướng ban đầu và câu hỏi nghiên cứu (2026-12-30)

**Lý do.** AI ở Bước 1 chỉ đọc tiêu đề và tóm tắt của 5 bài, chưa đủ để kết luận một câu hỏi nghiên cứu. Trước đây câu người dùng chọn được ghi thẳng thành câu hỏi của dự án,
nên dễ mâu thuẫn với kết quả phân tích khoảng trống về sau.

| Chỗ | Trước | Nay |
|---|---|---|
| Bước 1 của brief | "Câu hỏi nghiên cứu" | "Hướng tìm hiểu ban đầu"; vẫn 3 lăng kính, vẫn cách AI viết và kiểm tra cũ |
| Tạo dự án | `questions = [câu đã chọn]` | `problem` = hướng đã chọn (kèm mô tả), `questions = []` |
| Task tạo sẵn | 3 | 4: đọc bài khởi đầu; tìm thêm và duyệt bài báo; tìm khoảng trống và kiểm tra bằng chứng; chốt câu hỏi nghiên cứu |
| Dự án chưa có câu hỏi | Không nói gì | Trang Giới thiệu dự án hiện các bước để chốt câu hỏi, và cho tự viết câu hỏi nếu đã có sẵn |
| AI hỗ trợ sàng lọc | Cần câu hỏi | Chưa có câu hỏi thì dựa vào hướng ban đầu (`project-screening-assistance-v2`) |
| Sau khi chốt câu hỏi từ một khoảng trống | Không nhắc | Nhắc xem lại tên, giới thiệu và phạm vi dự án |

Thêm câu hỏi **không đổi** các bài đã sàng lọc: vòng đánh giá giữ bản cài đặt lúc nó được tạo. Đã kiểm tra trên PostgreSQL với 2 bài đã duyệt. Dự án tạo trước ngày này giữ nguyên.

## 5. Web

| Nơi | Thay đổi |
|---|---|
| Tab Dự đoán (`forecast-tab.tsx`) | Bộ chọn góc nhìn: **Khám phá** (mặc định) / **Theo vùng tôi chọn** (subfield, từ khóa). Không dùng hồ sơ |
| Hướng nghiên cứu (`forecast-research-directions.tsx`) | Hiện hai trục đà tăng và độ phủ cùng nhãn §4.2; sắp xếp, lọc theo nhãn. Nút chính mới **"Phát triển hướng này"** → `POST /research-briefs` → mở trang brief. Giữ các nút cũ làm phụ |
| Dòng chủ đề trong bảng xếp hạng | Thêm nút "Phát triển" (brief `FORECAST_TOPIC`, không có lăng kính: bước 3 dùng cả 3 lăng kính làm gợi ý) |
| Trang mới `/research-briefs/:id` | Hai bước: **Hướng tìm hiểu ban đầu → Bắt đầu dự án**. Đầu trang luôn hiện nguồn (chủ đề, xác suất, ngày dữ liệu, "đây là dự đoán"). Mỗi bước có trạng thái rõ: chưa làm / đang chạy / xong / lỗi |
| Trang mới `/research-briefs` | "Hướng nghiên cứu đã lưu": danh sách brief, trạng thái, mở lại, lưu trữ |
| `/research-gaps` | Đọc `?brief=`, điền sẵn như §4.3; khi xong có nút quay lại brief |
| Điều hướng | Mục "Hướng nghiên cứu đã lưu" trong menu nghiên cứu |

Feature `features/research-briefs/` (`api/`, `hooks/`, `components/`), đường dẫn ở `constants/api.ts`. Mọi chữ qua i18n.
Shared types mới trong `packages/shared-types/src/research-brief.ts` (`ResearchBrief`, `ResearchBriefQuestion`,
`LensCoverage`, `OpportunityLabel`) và `TrendForecastResearchDirection` thêm `coverage?: LensCoverage | null`.

## 6. Đo giá trị (để báo cáo)

Không chỉ báo độ chính xác mô hình. Đo **người dùng có đi tiếp không**:

| Chỉ số | Cách lấy |
|---|---|
| Phễu: xem forecast → tạo brief → có câu hỏi → chạy gap → tạo dự án | Đếm từ `research_briefs` (trạng thái, các cột liên kết) và `gap_analyses.brief_id`; không cần tracking client |
| Thời gian từ tạo brief đến dự án | `research_briefs.created_at` → `projects.created_at` |
| Tỷ lệ gap từ brief được chuyên gia xác nhận | Gap Validation sẵn có, lọc theo `brief_id` |
| Độ phủ có dự báo đúng chỗ trống không | Eval ngoại tuyến (§7): hướng "đang lên, ít bài phủ" ở năm Y có tăng `N_lens` ở năm sau không |

Thêm một mục vào dashboard admin `analytics` cho phễu này (một truy vấn tổng hợp, không cần bảng mới).

## 7. Kiểm thử và eval

- Hàm thuần có test: `lensCoverage`, `opportunityLabel`, prompt và validator câu hỏi (số lạ, `paperIds` lạ, thiếu rào
  đón, khẳng định khoảng trống), ánh xạ brief → giá trị form dự án.
- Service: tạo brief trùng trả brief cũ; chủ đề bị gắn cờ bị từ chối; chuyển dự án là một transaction (lỗi ở bước 6 thì
  không còn dự án dở); `CONVERTED` gọi lại trả 409.
- Eval script `eval:brief-coverage` (chỉ đọc): với các run backtest Y = 2018–2023, tính coverage của các hướng, so
  `N_lens` năm Y+1..Y+2. Mục đích là hiệu chỉnh cụm từ lăng kính và kiểm tra nhãn có ý nghĩa, ghi kết quả vào spec này.
- E2E Playwright: forecast → "Phát triển hướng này" → chọn câu hỏi → (mock gap) → tạo dự án → thấy câu hỏi, bài, task
  trong workspace.

## 8. Rủi ro và hạn chế (nói rõ khi báo cáo)

- Cụm từ lăng kính là tìm kiếm từ khóa trên tiêu đề và abstract: bỏ sót bài dùng chữ khác, đếm cả bài chỉ nhắc qua. Vì vậy
  hiển thị là "độ phủ ước lượng" và không bao giờ gọi là khoảng trống.
- Bài khởi đầu lấy từ corpus local, có thể thưa. Fallback retrieval giảm nhưng không xóa được vấn đề.
- Câu hỏi do LLM viết lại vẫn có thể sai nghĩa dù qua validator (validator kiểm tra số, id, từ chắc chắn, không kiểm tra
  ý). Người dùng luôn được sửa và người hướng dẫn duyệt kế hoạch trong dự án.
- Forecast chạy hằng tuần, brief chụp lại số liệu lúc tạo: số trên brief có thể cũ hơn tab Dự đoán. Hiện ngày dữ liệu.

## 9. Ngoài phạm vi

- Cá nhân hóa xếp hạng theo hồ sơ (`academic-profiles`, `personalization`). Nếu làm sau: chỉ là **chú thích**
  khoảng cách so với hướng hiện tại của người dùng, không lọc, không đổi thứ tự mặc định.
- Thông báo khi xác suất forecast của chủ đề đã follow thay đổi, hoặc khi có bài mới lấp khoảng trống của dự án
  (liên quan module `gap-closure`). Ghi lại làm phần 2.
- Tự chạy Gap Analysis hàng loạt cho top chủ đề (tốn credit và quota, trái nguyên tắc 4).
- Ứng dụng Flutter.

## 10. Câu hỏi cần nhóm quyết

1. Mức credit cho `generate_brief_questions` (đề xuất 5) và có miễn phí lần đầu cho người mới không.
2. Có cho brief ở dạng chia sẻ (giảng viên tạo brief rồi giao cho sinh viên) ở bản này không. Đề xuất: không, làm qua dự án.
3. Ba task khởi đầu có cần mẫu khác cho vai trò giảng viên không.

## 11. Lệnh

```powershell
# sau khi viết migration tay
pnpm --filter backend db:generate
pnpm --filter backend db:migrate:deploy   # KHÔNG dùng prisma migrate dev

pnpm --filter backend exec vitest run src/modules/research-briefs src/modules/trends
pnpm typecheck
pnpm --filter backend runtime:audit:postgres
```

## 12. Checklist

| # | Việc | File | Trạng thái |
|---|---|---|---|
| 1 | Migration `research_briefs`, `gap_analyses.brief_id`, `trend_forecast_topics.coverage` | `prisma/research.prisma`, `prisma/operations.prisma`, `prisma/migrations/<ts>_research_briefs/` | ✅ áp local: `20261207180000_research_briefs`, `20261207200000_trend_forecast_coverage` |
| 2 | Shared types | `packages/shared-types/src/research-brief.ts`, `trend.ts` | ✅ `LensCoverage`, `OpportunityLabel`, các trường hai trục trên hướng, `ResearchBrief.coverage`, `ComputeBriefCoverageResponse` |
| 3 | Độ phủ lăng kính (thuần + OpenAlex) + test | `modules/trends/trend-forecast-coverage.ts` | ✅ bộ từ khóa `lens-terms-v1`, 7 test |
| 4 | Worker forecast ghi coverage cho các hướng | `trend-forecast.service.ts` | ✅ `fillCoverage()` chạy sau mỗi lần dự đoán, dừng khi hết ngân sách OpenAlex; chạy bù bằng `pnpm --filter backend forecast:coverage` (local: 28/28 hướng) |
| 5 | Module research-briefs: tạo, đọc, sửa, coverage theo yêu cầu | `modules/research-briefs/*`, `routes/index.ts` | ✅ tạo/đọc/sửa/danh sách, bài khởi đầu gộp trùng; brief chép độ phủ từ dự đoán khi tạo; `POST /research-briefs/:id/coverage` đếm lăng kính còn thiếu trên OpenAlex, không lùi về kho local |
| 6 | Sinh câu hỏi: prompt + validator + AI job + credit | `research-brief.prompt.ts`, `ai-jobs.worker.ts`, `credits/credit-policy.ts` | ✅ prompt `research-brief-questions-v2` + validator (số ngoài METRICS, id lạ, thiếu rào đón, khẳng định khoảng trống, trùng câu mẫu; tên tắt P1..P5 lỡ viết trong câu được thay bằng tên bài), job trên `ai-jobs`, 5 credit, hoàn khi lỗi hoặc trúng cache; đã chạy thật trên local |
| 7 | Gap Analysis nhận `briefId` | `gaps/dto/gaps.schema.ts`, `gaps.service.ts` | ✅ |
| 8 | Tạo dự án từ brief (transaction) | `research-brief.service.ts`, tách thân `projectService.createProject` | ✅ qua hook `afterCreate` (ghi chú bản demo ở §4.4) |
| 9 | Web: tab Dự đoán (góc nhìn, hai trục, nút Phát triển) | `features/trends/components/*` | ✅ nút "Phát triển", hai trục (xác suất + độ phủ so với trung vị lăng kính), nhãn cơ hội, sắp xếp/lọc, góc nhìn Khám phá / Theo vùng tôi chọn; trang brief có mục độ phủ và nút "Tính độ phủ" (đã chạy thử trên trình duyệt) |
| 10 | Web: trang brief + danh sách + `/research-gaps?brief=` | `features/research-briefs/*`, `pages/*`, `routes/app-routes.tsx` | ✅ đã chạy thử trên trình duyệt: forecast → brief → chọn câu hỏi → tạo dự án (kế hoạch có câu hỏi, 5 bài, 3 task) |
| 11 | Phễu trên dashboard analytics | `modules/analytics/*`, web admin | ⬜ |
| 12 | Eval coverage + E2E + typecheck + runtime audit | `scripts/brief-coverage-eval.ts`, `tests/*` | ⬜ |

Thứ tự đề xuất để có bản demo sớm: 1 → 2 → 5 → 8 → 10 (luồng chạy được với câu hỏi mẫu), rồi 3 → 4 → 9 (độ phủ),
rồi 6 → 7 (câu hỏi cụ thể, gap từ brief), cuối cùng 11 → 12.
