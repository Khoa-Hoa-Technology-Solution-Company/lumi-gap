# Đối chiếu Report R1–R7 với code — LumiGap, 02/12/2026

**Cập nhật cuối ngày 02/12/2026.** Đã sửa C1 và C2. ORCID recovery đã được gỡ khỏi R1, R3, R4, R5, R6, R7, khỏi screen flow 4 và use case 5. BR-42 và UI-62 được đánh dấu Withdrawn. BR-36 giờ ghi luật mỗi ORCID iD chỉ gắn với một tài khoản. Các mục còn lại chưa sửa.

**Phạm vi.** Bảy report trong `D:\K9\Reports_Output` (bản build ngày 02/12/2026, baseline ghi trong report là main `7e66d811`) đối chiếu với code trên **main `471cffb1`** (origin/main, 02/12/2026). Chỉ báo cáo, chưa sửa gì.

**Cách trích dẫn.**
- *Phía report:* `R3:625` nghĩa là dòng 625 của `D:\K9\Reports_Output\text\R3.txt` (bản text của docx, mỗi đoạn văn hoặc mỗi hàng bảng là một dòng). R7 chép lại nội dung R1, R3–R6 nên mỗi mục ghi thêm dòng tương ứng của R7.
- *Phía code:* đường dẫn tính từ gốc repo lumi-gap, đọc trên `origin/main`.

**Mức độ.**
- **Cao:** report mô tả một tính năng hay hành vi mà người dùng thử sẽ thấy khác ngay, hoặc mô tả tính năng đã bị xoá.
- **Trung bình:** luật nghiệp vụ, điều kiện hay giới hạn trong report khác code, hoặc code có luật mới mà report không nêu.
- **Thấp:** số đếm, baseline, đường dẫn API, màn hình phụ.

Từ `7e66d811` lên `471cffb1` có 15 commit. Phần code là 139 file backend, 6 migration, 3 model mới và 1 module mới. Thay đổi chính nằm ở commit `7b0309b3` (*refine research contributions and academic mentorship workflows*) và `ed274125` (mobile: rankings, credits, profile).

## Tóm tắt

| # | Loại | Mục | Mức độ |
|---|---|---|---|
| C1 | Docs nhắc thứ code đã bỏ | ORCID recovery (FR-75 phần recovery, UC-66, BR-36, BR-42, UI-62, API `/me/orcid/recovery`) | **Cao** |
| C2 | Docs nhắc thứ code đã bỏ | Câu "ORCID recovery chưa có trên production" (viết ngày 02/12) là sai: tính năng đã bị xoá khỏi code | **Cao** |
| A1 | Docs ≠ code | Giới hạn PDF manuscript: report và MSG26 ghi 10 MB; code cho upload 50 MiB nhưng CHECK trong DB chỉ nhận 10 MiB, nên file lớn hơn trả HTTP 500 (DFID-02) | **Cao** |
| A2 | Docs ≠ code | Mobile đã tự nạp credit qua PayOS, report vẫn ghi "mở web app" | **Trung bình** |
| A3 | Docs ≠ code | Đường standard của xác minh giảng viên bắt buộc có hộp thư cơ quan đã chứng minh quyền sở hữu | **Trung bình** |
| A4 | Docs ≠ code | Admin duyệt xác minh giảng viên phải gửi kèm *assessment*, không chỉ checklist | **Trung bình** |
| A5 | Docs ≠ code | Đổi e-mail cơ quan không làm evidence PENDING thành INVALIDATED (DFID-03) | **Trung bình** |
| A6 | Docs ≠ code | Screening: chủ dự án có thể chuyển sang đánh giá một người, nhưng BR-18 và FR-54 vẫn ghi hai người | **Trung bình** |
| A7 | Docs ≠ code | Đường dẫn API gợi ý tag | Thấp |
| A8 | Docs ≠ code | Số migration, model, file schema, module | Thấp |
| A9 | Docs ≠ code | Baseline 7e66d811; R5 ghi "nhánh chưa merge" | Thấp |
| A10 | Docs ≠ code | Số commit trong R7 VIII.4 | Thấp |
| B1 | Code có, docs thiếu | Module *academic profile reports* (báo cáo hồ sơ học thuật, case, kháng nghị, hạn chế quyền) | **Trung bình** |
| B2 | Code có, docs thiếu | Bốn nhóm route web không có trong bảng UI | Thấp |
| B3 | Code có, docs thiếu | Hai thay đổi dữ liệu nhỏ: tháng bắt đầu/kết thúc cho bản ghi ORCID; trạng thái e-mail FAILED | Thấp |

## C. Docs nhắc thứ code đã bỏ

### C1 — ORCID recovery đã bị xoá (Cao)

**Phía code.**
- Commit `7b0309b3` xoá các file sau:
  - `apps/backend/src/modules/academic-profiles/orcid-recovery.service.ts`
  - `orcid-recovery.routes.ts`, `orcid-recovery-proof.ts`, `orcid-recovery-delivery.ts`
  - `dto/orcid-recovery.schema.ts`
  - `apps/web/src/pages/admin/orcid-recovery.tsx`
- `apps/web/src/routes/app-routes.tsx:139` giờ chuyển `/admin/orcid-recovery` về `/admin`.
- Khi ORCID iD đã gắn với tài khoản khác, hệ thống chỉ trả HTTP 409 `ORCID_ALREADY_LINKED`, không còn quy trình khôi phục (`apps/backend/src/modules/academic-profiles/orcid-conflict.ts:13`).
- Phần import public record (`/me/orcid/import-preview`, `/me/orcid/import`) vẫn còn (`orcid-oauth.routes.ts`).

**Phía report.**

| Chỗ | Report nói | R7 |
|---|---|---|
| R1:74 | G3 gồm "ORCID linking with public-record import and ORCID recovery" | R7:107 |
| R3:103 | BR-36: yêu cầu ORCID recovery do tài khoản cũ hoặc admin không liên quan duyệt; nguồn `orcid-recovery.service.ts` | R7:459 |
| R3:109 | BR-42: recovery chỉ hoàn tất sau một lần xác thực ORCID mới | R7:465 |
| R3:215 | UC-66 "Import and Recover an ORCID Record" | R7:571 |
| R3:371 | FR-75 "Import an ORCID Public Record and Recover an ORCID iD" | R7:727 |
| R3:404–406 | Ma trận phân quyền: "recovery request", "ORCID recovery review" | R7:760–762 |
| R3:625 | UI-62 Admin > ORCID recovery (`/admin/orcid-recovery`) | R7:981 |
| R3:746, R3:752 | Ma trận truy vết BR-36, BR-42 → UI-62 | R7:1102, R7:1108 |
| R4:260 | API `/me/orcid/recovery` | R7:1410 |
| R6:191 | Hàng "Administration: … ORCID recovery" | R7:1921 |
| Sơ đồ | `docs/diagrams/report3/R3_ScreenFlow_4_Admin.drawio` (hộp `OR`, UI-62, vừa thêm trong commit `e007e1e5`); `R3_UseCase_5_Added_Features` (UC-66 có chữ "Recover") | Hình 32 của R3 |

Phần **import** ORCID của FR-75 vẫn đúng. Chỉ phần **recovery** là lỗi thời.

### C2 — Câu "chưa có trên production" là sai (Cao)

- **Report:**
  - R4:266 ghi "UI-62 ORCID recovery is not shown because the production deployment of 02/12/2026 does not include it yet". R7:1416 chép lại câu này.
  - R6:195 ghi "Admin > ORCID recovery is in the code on main 7e66d811 but not yet on the production site". R7:1925 chép lại câu này.
  - Record of Changes R6:6 cũng ghi như vậy.
- **Code:** production chuyển `/admin/orcid-recovery` về `/admin` đúng như `app-routes.tsx:139` trên main mới. Tức là production **đang chạy code mới**, và tính năng đã bị xoá chứ không phải chưa deploy.
- **Ghi chú:** các câu này do mình viết hôm nay, vì lúc đó mình chưa biết main đã xoá tính năng.

## A. Docs nói một đằng, code làm một nẻo

### A1 — Giới hạn PDF manuscript (Cao, DFID-02)

- **Report:**
  - R3:436 có MSG26 "PDF larger than 10 MB / Maximum size is 10MB" (R7:792).
  - R5:79 có TC-F07-05 "10 MB accepted, 10 MB + 1 byte rejected" (R7:1518).
- **Code:**
  - Giới hạn upload là `MANUSCRIPT_PDF_MAX_BYTES = 50 MiB` (`packages/shared-types/src/mentor-manuscript.ts:2`), dùng ở `apps/backend/src/common/middleware/upload.ts:11`.
  - Nhưng DB có CHECK `submission_revisions_size_check` tối đa 10.485.760 byte (`apps/backend/prisma/migrations/20260924000200_relations_constraints_search/migration.sql:281`).
  - Thông báo lỗi vẫn ghi 10MB (`apps/backend/src/common/middleware/error-handler.ts:30`).
- **Hệ quả:** file lớn hơn 10 MiB qua được upload rồi gặp CHECK và trả HTTP 500. RUN-07 (02/12, main 471cffb1) vẫn lỗi ở case này.
- **Nhận xét:** report và DB khớp nhau ở mức 10 MB. Chỗ lệch là chính code tự mâu thuẫn, nên cần nhóm quyết định giữ giới hạn nào.

### A2 — Mobile đã tự nạp credit (Trung bình)

- **Report:**
  - R1:102 LI-10 liệt kê "credit top-up" trong các việc mobile không làm được (R7:135).
  - R3:656 có UI-66 "top-up opens the web app" (R7:1012).
  - Chú thích của sơ đồ mobile `docs/diagrams/report3/R3_ScreenFlow_Mobile.svg` (Hình 31 của R3) có câu "credit top-up … open the web app".
- **Code:** commit `ed274125` / `eaace4f5` (01/12):
  - Mobile mở `showTopUpSheet` (`apps/flutter_mobile/lib/features/credits/presentation/credits_screen.dart:73`).
  - Sau đó gọi `/credits/payos/create-payment-link` (`apps/flutter_mobile/lib/features/credits/data/credits_api.dart:195`) và mở `checkoutUrl` của PayOS.

### A3 — Đường standard bắt buộc chứng minh hộp thư cơ quan (Trung bình)

- **Report:**
  - R3:339 FR-43 ghi "institutional evidence (e-mail and official profile, or manual documents)" (R7:695).
  - R3:278 mô tả luồng WF-04 (R7:634).
  - R6:151 hướng dẫn bước nộp (R7:1881).
  - Không chỗ nào nói người nộp phải có e-mail cơ quan đã được chứng minh quyền sở hữu.
- **Code:**
  - Đường `STANDARD` bị từ chối với HTTP 400 "Verify an institutional email for this institution first, or use manual verification" nếu không có danh tính cơ quan đã xác minh (`apps/backend/src/modules/academic-profiles/lecturer-verification.service.ts:136`).
  - Danh tính chỉ được tính khi có bằng chứng sở hữu hộp thư: token xác minh e-mail đã dùng, hoặc bằng chứng SYSTEM đã validate (`apps/backend/src/modules/identity/email-ownership.service.ts:43`).
  - Domain cơ quan phải được tin cậy (`trustedInstitutionForEmail`).
- **Kiểm chứng:** RUN-07 phải thêm bằng chứng này vào dữ liệu test thì 6 case mới qua.

### A4 — Admin duyệt cần *assessment* (Trung bình)

- **Report:**
  - R3:80 BR-13 ghi "approval needs a complete administrator checklist" (R7:436).
  - R3:341 FR-45 (R7:697).
  - R6:152 ghi "checks the evidence with the checklist and approves" (R7:1882).
- **Code:** từ `7b0309b3`, nếu thiếu `assessment` thì bị chặn với mã `ASSESSMENT_REQUIRED` (`apps/backend/src/modules/academic-profiles/lecturer-approval.policy.ts:79`). Admin phải:
  - chọn nguồn bằng chứng của cơ quan;
  - chọn cách liên kết người nộp (`VERIFIED_INSTITUTIONAL_MAILBOX`, `EXISTING_TRUSTED_EVIDENCE`, `INSTITUTION_CONTACT` hoặc `TRUSTED_INSTITUTION_RECORD`, `lecturer-approval.policy.ts:99`);
  - xác nhận claim hiện tại và không có mâu thuẫn;
  - ghi lý do (rationale).
- Thiếu một trong các mục trên thì trả HTTP 400 "Lecturer approval requires reliable applicant linkage and current institutional position evidence" (`lecturer-verification.service.ts:176`). Checklist giờ chỉ còn là thông tin phụ.

### A5 — Đổi e-mail cơ quan không làm mất hiệu lực evidence (Trung bình, DFID-03)

- **Report:**
  - R3:80 BR-13 "changing position, institution or institutional e-mail invalidates pending evidence" (R7:436).
  - R3:340 FR-44 (R7:696).
  - R6:161 "You changed position, institution or institutional e-mail" (R7:1891).
- **Code:** `apps/backend/src/modules/academic-profiles/academic-profile.service.ts:616` có tính `emailChanged`, nhưng không chuyển evidence PENDING sang INVALIDATED. Đổi vị trí và đổi cơ quan thì có làm (TC-F12-04, TC-F12-06 đạt).
- **Kiểm chứng:** TC-F12-05 vẫn lỗi ở RUN-07 trên main 471cffb1.

### A6 — Screening một người đánh giá (Trung bình)

- **Report:**
  - R3:85 BR-18 "In team screening mode two assigned reviewers reach a joint decision" (R7:441).
  - R3:350 FR-54 "Two or more reviewers screen each paper" (R7:706).
- **Code:** hàm mới `adoptSoloWorkflow` (`apps/backend/src/modules/projects/screening.service.ts:1068`) cho chủ dự án chuyển vòng sang chế độ `SIMPLE` với 1 người đánh giá, một giai đoạn, khi đủ cả ba điều kiện:
  - dự án có đúng 1 thành viên đủ điều kiện;
  - không phải systematic review hay two-stage;
  - chưa có phiếu nào được gửi.
- Code còn thêm "vòng phục hồi" khi thiếu người đánh giá, chỉ chủ dự án mở được.

### A7 — Đường dẫn API gợi ý tag (Thấp)

- **Report:** R4:261 ghi `/api/v1/tags/suggestions, /tags/suggestions/:id/accept` (R7:1411).
- **Code:** router tag được mount ở `/admin/tags` (`apps/backend/src/routes/index.ts:99`). Đường dẫn thật là `/api/v1/admin/tags/suggestions/:id/accept` (`apps/backend/src/modules/tags/tag.routes.ts:26`).

### A8 — Số đếm (Thấp)

| Report | Nói | Code trên 471cffb1 |
|---|---|---|
| R4:34 (R7:1184) | 251 Prisma models, 187 SQL migrations | 254 model, 193 migration |
| R4:150 (R7:1300) | 24 Prisma schema files, 187 migrations, 251 models | 25 file (thêm `apps/backend/prisma/academic-safety.prisma`), 193, 254 |
| R4:94 (R7:1244) | 47 backend modules, 13 worker | 48 module (thêm `academic-safety`), 13 worker (đúng) |
| R6:31 (R7:1761) | 187 SQL migrations | 193 |

Sáu migration mới đều ngày 02/12:
- `20261202000000_orcid_affiliation_month_precision`
- `20261202010000_academic_profile_safety`
- `20261202011000_academic_case_decision_binding`
- `20261202012000_academic_case_legacy_claim_binding`
- `20261202013000_mentor_scope_confirmation_acceptance`
- `20261202014000_notifications_email_status_failed`

### A9 — Baseline và trạng thái nhánh test (Thấp)

- **Baseline:** cả bảy report ghi main `7e66d811` (R1: 2 chỗ, R3: 1, R4: 5, R5: 4, R6: 5, R7: 10). Code hiện tại là `471cffb1`.
- **Trạng thái nhánh test:**
  - R5:182 ghi "no CI link because the branches are not merged" (R7:1621). Nhánh `test/report5-v2-cases` đã được merge vào main qua PR #154 (`471cffb1`).
  - Tuy vậy, các case Report 5 chỉ chạy khi `REPORT5_INTEGRATION=1` (`apps/backend/src/test-utils/report5.ts:16`) và CI không đặt biến này, nên trong CI chúng bị bỏ qua.
- **Kết quả test:** R5 ghi kết quả đến RUN-06 trên 7e66d811. RUN-07 (02/12, main 471cffb1) cho 28/30 đạt, cùng 2 lỗi như cũ (log: `D:\K9\Reports_Output\test_runs\report5_v2_run07.log`).

### A10 — Số commit trong R7 VIII.4 (Thấp)

- **Report:** R7:1974–1978 lấy số commit từ main 7e66d811.
- **Code:** sau 7e66d811 có thêm 13 commit không phải merge (HoangNDxFPT 8, Dinh Anh 4, nguyendinhthanhh 1).

## B. Code có, docs thiếu

### B1 — Báo cáo hồ sơ học thuật / academic safety (Trung bình)

- **Code:** module mới `apps/backend/src/modules/academic-safety/`.
  - API `/api/v1/profile-reports` và `/api/v1/admin/profile-reports` (`apps/backend/src/routes/index.ts:107–108`).
  - Trang web `/profile-reports` (`apps/web/src/routes/app-routes.tsx:215`); trang `admin/trust-safety.tsx` được mở rộng.
  - Ba model mới: `AcademicProfileReport`, `AcademicProfileReportEvent`, `AcademicProfileAppeal` (`apps/backend/prisma/academic-safety.prisma`).
- **Hành vi:**
  - Người dùng báo cáo một hồ sơ học thuật.
  - Admin nhận case rồi chọn một trong các quyết định CLARIFY, REVERIFY, RESTRICT, REVOKE, DISMISS hoặc RESOLVE.
  - REVOKE làm evidence đã VERIFIED chuyển sang INVALIDATED.
  - Người bị báo cáo được kháng nghị trong 30 ngày.
- **Report:** không có FR, UC, BR, màn hình UI, entity hay API nào cho tính năng này trong R3/R4/R6. Tìm "profile report" hay "academic safety" trong R1–R7 đều không ra.

### B2 — Route web không có trong bảng UI của R3 (Thấp)

| Route (code) | Chỗ trong code | Ghi chú |
|---|---|---|
| `/profile-reports` | `app-routes.tsx:215` | Mới, thuộc B1 |
| `/projects/:projectId/manuscripts/:id/attribution/:snapshotId` | `app-routes.tsx:207` | Có từ 12/11/2026 |
| `/integrations/github/callback` | `app-routes.tsx:264` | Có từ 20/10/2026; UI-37 chỉ nói ORCID callback |
| `/u/:handle/summary`, `/academics/:userId/summary` | `app-routes.tsx:188`, `:190` | Có từ 03/10/2026; UI-29 chỉ nêu activity |

Phía report là bảng UI R3:589–625 (R7:945–981).

### B3 — Hai thay đổi dữ liệu nhỏ (Thấp)

- **Bản ghi ORCID import có thêm tháng:** `start_month`, `end_month` trong `orcid_imported_records` (migration `20261202000000_orcid_affiliation_month_precision`). R3:371 FR-75 chỉ nói "education and employment", không sai, chỉ chưa đủ chi tiết.
- **Trạng thái e-mail của notification có thêm `FAILED`:** migration `20261202014000_notifications_email_status_failed`. Report không liệt kê trạng thái e-mail, nên không có chỗ nào sai.

## Ghi chú về những gì đã khớp

- **API trong R4:** các đường dẫn còn lại của bảng R4:244–262 đều có trong code.
- **Biến môi trường:** bảng R6:68–80 chỉ nêu các nhóm chính. `apps/backend/src/config/env.ts` và `.env.example` không đổi từ 7e66d811.
- **Route mobile** (`apps/flutter_mobile/lib/core/router/app_router.dart`) không đổi.
- **DFID-01** (`refundCreditsOnce` không retry) vẫn mở. Module credits không đổi, và R5 cũng ghi là còn mở.
