# Dự đoán xu hướng (Trend Forecast) — thiết kế + bàn giao

> Trạng thái cập nhật lần cuối: 2026-12-07. Mục "Checklist" ở cuối ghi rõ phần nào xong, phần nào còn lại.
> Nếu phiên AI dừng giữa chừng, đọc file này rồi làm tiếp từ mục đầu tiên chưa đánh dấu ✅.

## 1. Mục tiêu

Hệ thống cũ chỉ **phân loại** từng chủ đề (rising / saturated / past_peak / declining / stable / insufficient) bằng
Mann–Kendall + Sen's slope. Nó không trả lời được câu hỏi "năm nay chủ đề nào có khả năng thành xu hướng?".

Hướng mới: **không khẳng định** chủ đề nào là trend. Thay vào đó, đưa ra **dự đoán có xác suất**, dựa trên số liệu thống
kê thật, và để AI viết phần giải thích + đề xuất, chỉ được dùng các con số có trong số liệu.

- Không dựa vào số lượng bài (volume). Backtest cho thấy volume chỉ đạt P@20 = 18.6% (gần ngẫu nhiên 10%).
- Dựa vào: tăng trưởng 6 tháng đầu năm, tăng trưởng năm trước, gia tốc, xu hướng dài hạn, tăng trưởng của các chủ đề
  lân cận (cùng subfield), mức độ được nhắc tới như chủ đề phụ ở bài khác (attention).

## 2. Phương pháp (đã kiểm chứng bằng script)

Code thuần (không I/O): `apps/backend/src/modules/trends/trend.forecast.ts`.

| Bước | Chi tiết |
|---|---|
| Phạm vi | IT scope `it-v2` (`trend.scope.ts`), 348 topic OpenAlex |
| Thước đo | Thị phần `s = n / N` trong scope, log-ratio có làm trơn 0.5 (`shareLogRatio`) |
| Mốc quyết định | Năm Y, chỉ dùng dữ liệu tới 30/6 năm Y. Nửa năm = 02/01–30/06 (bỏ 01/01 vì bài chỉ có năm bị gán ngày 01/01) |
| Đặc trưng | `h1Growth`, `prevYearGrowth`, `acceleration`, `longTrend` (Sen slope tương đối 5 năm), `neighborGrowth` (h1Growth có trọng số volume của các topic cùng subfield), `attentionGrowth` (số lần là topic phụ = đếm `topics.id` − đếm `primary_topic.id`), `size` |
| Nhãn (backtest) | Log-ratio thị phần năm Y+h so với Y−1 > 0 và nằm trong top 10% |
| Lọc nhiễu | Phát hiện nhảy bậc (robust z với MAD trên Y−6..Y−2, z > 6 và nhảy ≥ log 2.5) → gắn cờ, không tính vào lân cận, không làm nhãn; clip log-growth ở ±log 4 |
| Mô hình | Logistic L2 (gradient descent, chuẩn hoá đặc trưng) |
| Kiểm chứng | Walk-forward: dự đoán năm Y chỉ huấn luyện trên các năm Y′ có Y′+h ≤ Y−1 |
| Hiệu chỉnh xác suất | Isotonic (PAV, gộp tie, block tối thiểu 20, làm trơn (k+1)/(n+2)) trên dự đoán out-of-sample của 3 năm gần nhất |
| AI | `trend-forecast.prompt.ts`: METRICS block, chỉ được dùng số trong block, bắt buộc từ ngữ rào đón ("có thể"...), cấm từ chắc chắn, xác suất/outlook luôn lấy từ mô hình |

### Kết quả backtest 2018–2024 (h = 1, min 100 bài, có lọc nhiễu)

| Phương pháp | Precision@20 | AUC |
|---|---|---|
| **Mô hình** | **81.4%** | **0.945** |
| signalScore (tổng z) | 67.9% | — |
| lastYear | 67.1% | — |
| momentum | 64.3% | — |
| volume | 18.6% | 0.559 |
| Ngẫu nhiên (base rate) | 10% | 0.5 |

Trọng số cuối: h1Growth +1.08, prevYear +0.90, longTrend +0.77, attention +0.52, neighbor +0.04.
Hiệu chỉnh isotonic 3 năm: ECE 0.049 → 0.022, Brier 0.063 → 0.055. AI viết giải thích: 5/5 qua validator.

### Hạn chế đã biết (cần nói rõ khi báo cáo)

- Isotonic tạo bậc thang: nhiều topic top cùng một xác suất (vd 15 topic đều 81.8%). Thứ hạng lấy theo xác suất thô.
- Backtest hơi lạc quan: scope và danh sách topic là của hiện tại (survivorship).
- Nhảy bậc thật vẫn có thể bị gắn cờ nhầm (vd Blockchain 2014) và chủ đề COVID là cú sốc ngoại sinh.
- Bài đại diện lấy từ DB local, có thể thưa với topic ít bài.
- Mỗi lần chạy của worker tốn ~1.400 request OpenAlex: worker bỏ qua cache Redis 7 ngày để luôn lấy số liệu mới. Script backtest vẫn đọc cache.

## 3. Kiến trúc production

```
cron (TREND_FORECAST_CRON) ─┐
POST /trends/forecast/refresh (admin) ─┤→ queue "trend-forecast" → worker:trend-forecast
                                        │     └─ trendForecastService.run()
                                        │          1. lấy dữ liệu OpenAlex (bỏ qua cache)
                                        │          2. walk-forward + hiệu chỉnh + fit mô hình cuối
                                        │          3. dự đoán năm hiện tại, top N gọi AI (vi, en)
                                        │          4. ghi trend_forecast_runs + trend_forecast_topics (1 transaction)
GET /trends/forecast?lang=vi&limit=50 ──→ đọc run "completed" mới nhất từ PostgreSQL (không gọi OpenAlex/LLM)
web: trang Xu hướng → tab "Dự đoán"
```

- Worker không chạy thay mặt user nào → dùng key LLM của nền tảng, **không** cần `withUserAi`.
- LLM vẫn qua `cachedGenerateJSON` (`task: "trend"`, `promptVersion: TREND_FORECAST_PROMPT_VERSION`).
- Một run chỉ có một job chạy cùng lúc: jobId cố định theo năm quyết định + ngày, concurrency 1.

### 3.1 Bảng dữ liệu (migration `20261207090000_trend_forecasts`)

`trend_forecast_runs`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | uuid PK | |
| scope_version | varchar(32) | `it-v2` |
| decision_year | int | năm dự đoán (năm hiện tại) |
| horizon | int | 1 |
| data_cutoff | date | 30/6 của decision_year hoặc hôm nay nếu sớm hơn |
| status | varchar(16) | `running` / `completed` / `failed` (CHECK) |
| options | jsonb | minPapers, labelTop, k, calibration, window, explainTop, languages |
| track_record | jsonb | years, k, precisionAtK, baseRate, auc, eceRaw, eceCalibrated, brier |
| model | jsonb | `LogisticModel` cuối |
| calibration | jsonb | `IsotonicCalibration` |
| topic_count | int | |
| error | text | khi failed |
| triggered_by_id | uuid FK users ON DELETE SET NULL | null nếu cron |
| created_at, completed_at | timestamptz | |

Index: `(status, decision_year, created_at DESC)`.

`trend_forecast_topics`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | uuid PK | |
| run_id | uuid FK → runs ON DELETE CASCADE | |
| rank | int | theo xác suất thô |
| topic_id | varchar(64) | OpenAlex `T...` |
| topic_name | varchar(300) | |
| subfield_name | varchar(300) null | |
| probability | double | đã hiệu chỉnh |
| raw_probability | double | |
| outlook | varchar(16) | likely / possible / unlikely |
| signals | jsonb | giá trị hiển thị (`FORECAST_SIGNAL_KEYS`) + contributions |
| flagged | boolean | nhảy bậc nghi vấn |
| level_shift_z | double null | |
| papers_last_year | int | |
| explanations | jsonb | `{ "vi": ForecastExplanation, "en": ... }`, `{}` nếu chưa có |

Unique `(run_id, topic_id)`, index `(run_id, rank)`.

### 3.2 Biến môi trường (thêm vào `config/env.ts` + `docs/environment-variables.md`)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `TREND_FORECAST_CRON` | `0 5 * * 1` | Chạy lại mỗi thứ Hai 05:00 UTC |
| `TREND_FORECAST_EXPLAIN_TOP` | `10` | Số topic đầu bảng được AI viết giải thích (0 = tắt) |
| `TREND_FORECAST_LANGUAGES` | `vi,en` | Ngôn ngữ giải thích |
| `TREND_FORECAST_MIN_PAPERS` | `100` | Ngưỡng bài tối thiểu năm trước |

### 3.3 API

| Method | Path | Auth | Trả về |
|---|---|---|---|
| GET | `/api/v1/trends/forecast?lang=vi&limit=50` | optionalAuth + readLimiter | `TrendForecastResponse` (run mới nhất completed) hoặc `data: null` nếu chưa có |
| POST | `/api/v1/trends/forecast/refresh` | requireAuth + role admin | `{ jobId, queued }` (202) |

Hai route phải đặt **trước** `trendRouter.get("/:topic")`.

### 3.4 Shared types (`packages/shared-types/src/trend.ts`)

`TrendForecastOutlook`, `TrendForecastSignals`, `TrendForecastExplanation`, `TrendForecastTopic`,
`TrendForecastTrackRecord`, `TrendForecastResponse`.

### 3.5 Web

`features/trends/api/trends.api.ts` (`getForecast`, `refreshForecast`), `hooks/use-trends.ts` (`useTrendForecast`),
`components/forecast-tab.tsx`: thẻ "độ tin cậy mô hình" (P@20, base rate, AUC), bảng xếp hạng (xác suất, outlook,
các tín hiệu chính), mở rộng một dòng để xem giải thích AI, ghi chú "đây là dự đoán, không phải kết luận". Thêm tab
vào trang Xu hướng.

### 3.6 Ghi chú vận hành

- Mỗi run giữ lại 12 run gần nhất (`FORECAST_RUNS_KEPT`), topic xoá theo cascade.
- Run bị crash giữa chừng để lại status `running`; API chỉ đọc `completed` nên không ảnh hưởng.
- Topic `flagged` vẫn lưu xác suất của mô hình nhưng web **không** hiển thị như dự đoán, chỉ liệt kê để người kiểm tra.
- Xác suất được hiển thị trong khoảng 1–99% (không bao giờ 100%).
- Chạy thử service không qua worker: viết file `.mts` import `trendForecastService` bằng URL `file:///D:/...` rồi chạy `npx tsx file.mts`.

### 3.7 Giám sát worker và bản địa hóa web

- Dashboard Pipeline Health hiển thị queue `trend-forecast` cùng số job và lỗi. Khi Redis có heartbeat hoặc lịch chạy tuần của dự đoán, dashboard tính worker vào nhóm cần theo dõi. Lịch chạy được lưu trong Redis, nên dashboard vẫn báo mất worker sau khi heartbeat hết hạn.
- Khi triển khai đầy đủ worker trong Compose, chạy `pnpm --filter backend workers:verify:heartbeats --require-trend-forecast` để kiểm tra cả heartbeat của dự đoán. Jenkins dùng danh sách worker riêng và hiện chưa khởi động worker này, nên lệnh xác minh mặc định của Jenkins kiểm tra các worker trong danh sách hiện tại.
- Nhãn, trạng thái và ngày trên tab Dự đoán dùng ngôn ngữ giao diện đã chọn. Câu hỏi và nội dung AI do backend trả về dùng tiếng Việt cho giao diện tiếng Việt, hoặc tiếng Anh cho các giao diện còn lại.

## 3.8 Tổng hợp toàn lĩnh vực (phần 2) ✅

Mục tiêu: trả lời "năm nay nghiên cứu IT có khả năng dịch chuyển về đâu?", không chỉ từng chủ đề.

- **Thống kê theo subfield** (thuần, `trend-forecast-field.ts` → `summarizeForecastBySubfield`): với mỗi subfield, trên
  **mọi** topic đủ điều kiện: số topic, số `likely`/`possible`, `expectedFastGrowers` = tổng xác
  suất đã hiệu chỉnh (vì xác suất đã hiệu chỉnh nên tổng ≈ số topic dự kiến tăng nhanh), `lift` = expected / (số topic ×
  labelTop) (> 1 nghĩa là tăng trưởng tập trung ở subfield này hơn mức trung bình), 3 topic đầu. Subfield < 8 topic coi là
  nhỏ (không nêu nổi bật).
- **AI tổng hợp** (`trend-forecast-field-v1`): METRICS = câu hỏi, track record, tổng quan (số topic, số dự kiến tăng nhanh,
  số likely), bảng subfield, 12 topic đầu (xác suất, tín hiệu chính). JSON: `headline`, `summary`, `themes[{title, text,
  topicIds}]`, `subfieldOutlook[{subfieldName, text}]`, `suggestions`, `cautions`. Validator: chỉ số trong METRICS, bắt
  buộc rào đón, cấm từ chắc chắn, `topicIds` chỉ lấy id trong METRICS, `subfieldName` phải có trong bảng.
- **Lưu**: cột mới `subfield_stats jsonb`, `field_summary jsonb` (`{vi, en}`) ở `trend_forecast_runs`
  (migration `20261207120000_trend_forecast_field_summary`).
- **API**: `TrendForecastResponse` thêm `subfields` và `fieldSummary` (theo `lang`, null nếu chưa có).
- **Web**: khối "Bức tranh chung" ở đầu tab Dự đoán: headline, tóm tắt, các chủ đề lớn (chip topic), bảng subfield (lift),
  đề xuất, lưu ý.

**Trạng thái phần 2:** ✅ backend `trend-forecast-field.ts` (+28 test), service ghi `subfield_stats`/`field_summary`,
migration đã áp local; web `forecast-field-overview.tsx`, `forecast-text-list.tsx` (+5 test); chạy thử: AI tổng hợp vi/en
qua validator ngay lần đầu, headline chỉ ra Artificial Intelligence (×2.72) và Computational Theory and Mathematics
(×2.15); subfield < 8 topic được ghi là "quá nhỏ để gọi là điểm nóng".

Hạn chế của validator (giống phần giải thích từng topic): kiểm tra số dựa trên danh sách số cho phép với dung sai 0.5,
nên một con số có thật nhưng gán nhầm chủ đề vẫn qua; từ chắc chắn là danh sách chặn, không bắt hết mọi cách diễn đạt.

### 3.9 Từ dự đoán đến câu hỏi nghiên cứu

- `trend-forecast-research.ts` chọn câu hỏi từ độ lệch giữa các tín hiệu. Mức quan tâm thứ cấp tăng trong khi thị phần chính tăng ít hoặc giảm gợi ý kiểm chứng trong thực tế. Đổi chiều giữa hai kỳ gợi ý rà soát khả năng tái lập. Mức biến động khác rõ nhóm lân cận gợi ý thử chuyển sang bộ dữ liệu khác. Đây là quy tắc khoanh vùng để đọc tài liệu. Bằng chứng từ bài báo mới cho phép đánh giá câu hỏi còn bỏ ngỏ hay đã được trả lời.
- Bộ chọn hướng dùng các thay đổi tương đối theo kỳ và loại các chủ đề bị gắn cờ biến động bất thường. Mỗi lĩnh vực con có tối đa hai ví dụ mỗi dạng. Thứ hạng, xác suất tăng trưởng và số bài chỉ là ngữ cảnh ở bảng dự đoán. Các run mới lưu mọi chủ đề đủ điều kiện. Với run cũ, API dùng các chủ đề đã lưu. Tham số `limit` của bảng xếp hạng độc lập với danh sách hướng nghiên cứu.
- Tab Dự đoán mở từ kết quả đã lưu, độc lập với dữ liệu và bộ lọc của trang Tổng quan. Người dùng chọn lĩnh vực con từ bảng hoặc từ bộ lọc hướng nghiên cứu. Mỗi hướng có câu hỏi, phạm vi cần khoanh và loại bằng chứng cần tìm. Các nút mở Tìm bài báo, Xu hướng chủ đề và luồng Phân tích khoảng trống có sẵn. Luồng phân tích nhận sẵn chủ đề và câu hỏi để người dùng sửa, duyệt bộ bài, rồi quyết định chạy phân tích.
- Trường tùy chọn `researchQuestion` được dùng để tìm tài liệu theo ngữ nghĩa, định phạm vi cho AI và giữ nguyên khi chạy lại một lần phân tích lỗi. Các bộ bài đã duyệt có thể cho kết quả rỗng khi thiếu bằng chứng phù hợp. Migration `20261207150000_gap_analysis_research_question` bổ sung cột nullable cho luồng Phân tích khoảng trống.

## 4. Lệnh

```powershell
# backtest + AI thử (chỉ đọc, ngoài cache LLM)
pnpm --filter backend eval:trends-forecast --explain 5 --lang vi --md forecast.md

# sau khi sửa schema
pnpm --filter backend db:generate
pnpm --filter backend db:migrate:deploy   # KHÔNG dùng prisma migrate dev

# worker
pnpm --filter backend worker:trend-forecast

# test
pnpm --filter backend exec vitest run src/modules/trends
pnpm typecheck
```

## 5. Checklist

| # | Việc | File | Trạng thái |
|---|---|---|---|
| 1 | Thuật toán thuần + test | `modules/trends/trend.forecast.ts`, `__tests__/trend.forecast.test.ts` | ✅ |
| 2 | Prompt + validator + test | `modules/trends/trend-forecast.prompt.ts`, `__tests__/trend-forecast.prompt.test.ts` | ✅ |
| 3 | Script backtest | `apps/backend/scripts/trends-forecast-eval.ts`, `package.json` (`eval:trends-forecast`) | ✅ |
| 4 | Prisma model + migration | `prisma/operations.prisma`, `prisma/migrations/20261207090000_trend_forecasts/` | ✅ (đã `db:migrate:deploy` trên DB local) |
| 5 | Env vars | `config/env.ts`, `docs/environment-variables.md`, `.env.example`, `.env.production.example` | ✅ |
| 6 | Shared types | `packages/shared-types/src/trend.ts` | ✅ |
| 7 | Service (tách logic từ script) | `trend-forecast.data.ts` (OpenAlex + bài đại diện), `trend-forecast.engine.ts` (tính toán thuần), `trend-forecast.service.ts` (`run`, `latest`, `explainForecastTopic`); script dùng lại các module này, kết quả giống hệt | ✅ |
| 8 | Queue + worker | `infrastructure/queue.ts` (attempts 2), `workers/trend-forecast.worker.ts`, `package.json` (`worker:trend-forecast`, có trong `dev:workers`/`dev:all`), `worker-heartbeat.ts`, `pipeline.service.ts` (union) | ✅ — service `worker-trend-forecast` đã thêm vào `docker-compose.yml` và `deploy/vps/docker-compose.vps.yml` |
| 9 | API | `trend.routes.ts`, `trend.controller.ts`, `dto/trends.schema.ts` + test controller/engine | ✅ |
| 10 | Web tab | `features/trends/components/forecast-tab.tsx`, api, hook, `pages/trends.tsx`, `pages/trends.url.ts` (`?tab=forecast`), `i18n/locales/trend-emerging.ts`, test | ✅ |
| 11 | Typecheck + test + chạy thử | | ✅ backend tsc 0 lỗi, 319 test trends pass; web typecheck OK, 48 test trends pass; runtime audit xanh; chạy service local OK; đã xem tab trên trình duyệt, không có lỗi console |
| 12 | Giám sát worker và bản địa hóa web | `pipeline.service.ts`, `verify-worker-heartbeats.ts`, `i18n/locales/trend-forecast/` | ✅ Dashboard đọc được queue trên PostgreSQL và Redis local; tab hỗ trợ 11 ngôn ngữ giao diện |

Commit gợi ý (người dùng tự commit):

```
feat(trends): statistical trend forecast with calibrated probabilities and grounded AI explanations
```
