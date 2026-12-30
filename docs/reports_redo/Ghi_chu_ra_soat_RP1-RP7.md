# Rà soát nội dung ngoài mẫu RP1–RP7

Đối chiếu RP1–RP6 với sáu ZIP đã xác nhận. RP7 dùng mẫu LumiGap trong reports_redo và đối chiếu hướng dẫn SEP490 về lịch sử thay đổi. Giữ cấu trúc sáu chương nội dung, phần tổng kết và tài liệu tham khảo. Không thêm Research Component.

## Kiểm tra mục lục và số trang

| Báo cáo | Số trang | Số mục đã đối chiếu |
|---|---:|---:|
| RP1 | 14 | 15 |
| RP2 | 14 | 17 |
| RP3 | 247 | 408 |
| RP4 | 156 | 58 |
| RP5 | 12 | 27 |
| RP6 | 64 | 44 |
| RP7 | 490 | 125 |

Bản RP1 dùng để đối chiếu là [LumiGap_Report1_Project_Introduction.docx](RP1/LumiGap_Report1_Project_Introduction.docx).

## Phạm vi

- RP1, RP2 không có mục bổ sung ngoài mẫu.
- RP3 tách ghi chú kiểm thử khỏi các yêu cầu chức năng.
- RP4 giữ 271 bảng trong 12 nhóm ở mục 2.2. [Ghi chú thiết kế đã tách](Ghi_chu_RP4.md).
- RP5 giữ số liệu theo ngày trong mẫu gốc. [Biên bản kiểm thử riêng](RP5/Docker_30Dec/Retest_RP5.md).
- RP6 giữ hai công cụ kiểm tra PDF trong bảng chức năng của mẫu. [Nguồn ảnh](RP6_new/Nguon_anh_RP6.md).
- RP7 bỏ phần lặp lịch sử thay đổi. Thay hướng dẫn chạy lại từng mã test bằng hướng cải thiện sản phẩm.

## Ghi chú kiểm thử tách từ RP3 và bản tổng hợp

- Current limitation (ST-212). A missing citation count appears as 0, just like a reported zero.
- The current comparison may fill missing years with zeros or return no result for the selected period (ST-025, ST-147).
- The current endpoint ignores conflicting inputs sent with confirmation and can still execute the original proposal (ST-230).

## RP7 · Ghi chú biên tập và kế hoạch xác minh

- Chapters I to VI cover the project background, management plan, requirements, software design, testing and user instructions. Figure and table numbers refer to the chapters in which they appear.
- Retain availability and retest ST-212, ST-025 and ST-147.
- Agree on the input contract and repeat ST-230.
- Repeat ST-050 and AT-174 with a configured provider.
- Measure all core modules and reassess AT-200.

## Lịch sử thay đổi đã tách khỏi RP7

Appendix. Records of Changes

### RP1 · Project Introduction

| Date | A*M, D | In charge | Change Description |
|---|---|---|---|
| 10 Dec 2026 | A | Nguyen Dinh Thanh | Established the project introduction, target users, product background, business opportunity and product vision. Compared OpenAlex, Elicit and Overleaf as reference systems. |
| 10 Dec 2026 | A, M | Nguyen Duc Hoang | Consolidated academic users into Research User, distinguished verified lecturer capabilities, and documented external scholarly, AI, identity and payment integrations. |
| 10 Dec 2026 | M | Nguyen Dinh Thanh | Updated FE-01 and FE-02 to cover email/Google sign-in, academic verification, ORCID, personal AI connections, public scholarly access and title/abstract translation. |
| 10 Dec 2026 | A, M | Phan Ly Van Khoa | Refined the Feature Breakdown Diagram (Figure 1) and FE-03–FE-08: trend forecasting, research briefs, Gap Closure Protocol, LumiGap Agent authorization, project screening, mentor task supervision and manuscript collaboration. |
| 10 Dec 2026 | A, M | Ho Dinh Anh | Separated platform administration (FE-11) from user credit top-ups and payments (FE-12); distinguished personal and platform AI configuration and documented PayOS order cancellation. |
| 10 Dec 2026 | M, D | Le Anh Hoa | Aligned FE-09 with manuscript feedback, revisions and structured human review. Removed AI review and automated format checking from the major-feature list to match Figure 2. |
| 10 Dec 2026 | M | Le Anh Hoa | Clarified LI-01–LI-12: advisory AI outputs, non-exhaustive gap evidence, authorized academic access, web-first scope, limited Android delivery and the dependency on an available LaTeX compilation service. |
|  |  |  |  |
|  |  |  |  |

*A - Added M - Modified D - Deleted

### RP2 · Project Management Plan

Table 1. Record of Changes

| Date | A*M, D | In charge | Change Description |
|---|---|---|---|
| 14/10/2026 | M | Nguyen Duc Hoang | Reviewed Reports 1 and 2 against the source code. |
| 14/10/2026 | A | Nguyen Dinh Thanh | Added collaborative manuscript editing and contribution tracking (FE-06, FE-08). |
| 15/10/2026 | M | Nguyen Duc Hoang | Updated the Project Management Plan in the original Word format. |
| 23/11/2026 | M | Nguyen Dinh Thanh | Refined mentorship, screening and academic review workflows (FE-06, FE-07, FE-09). |
| 01/12/2026 | M | Nguyen Duc Hoang | Updated the project schedule diagram. |
| 01/12/2026 | M | Ho Dinh Anh | Extended the Android application with Google sign-in, conferences, notifications and supported research functions. |
| 07/12/2026 | M | Phan Ly Van Khoa | Updated publication trend analysis with forecasting and research opportunities (FE-03). |
| 07/12/2026 | A, M | Le Anh Hoa | Extended research gap discovery, assessment and the Gap Closure Protocol (FE-04). |
| 08/12/2026 | M | Nguyen Duc Hoang | Updated the release information in the project reports. |
| 11/12/2026 | M | Nguyen Duc Hoang | Revised the WBS, quality objectives, risks, Scrum process and responsibility assignments to match Report 1. |

*A - Added, M - Modified, D - Deleted. Development changes record the responsible contributor and the implementation date.

### RP3 · Software Requirement Specification

Table 1. Record of changes

| Date | Type | In charge | Change description |
|---|---|---|---|
| 24/09/2026 | A | Nguyen Dinh Thanh | Drafted the product scope, actors, use cases, functional requirements, quality targets, business rules and messages. |
| 21/10/2026– 05/11/2026 | M | Le Anh Hoa | Incorporated the Review 2 findings and specified measurable criteria for quality attributes. |
| 16/11/2026 | A, M, D | Nguyen Duc Hoang | Reorganized the use cases and screen flows. |
| 17/11/2026– 18/11/2026 | A, M | Ho Dinh Anh | Added Android functions, ORCID linking, mentor applications, manuscript integrity checks and collaborative screening. |
| 25/11/2026– 28/11/2026 | A, M | Nguyen Duc Hoang | Revised the mentor workspace, review rounds, trend analysis and task board to reflect the team’s workflow. |
| 30/11/2026– 03/12/2026 | A, M, D | Nguyen Duc Hoang | Updated conference discovery, academic verification, ORCID and screen permissions. |
| 06/12/2026 | M | Nguyen Duc Hoang | Updated research, manuscript and review workflows. |
| 08/12/2026 | M | Nguyen Duc Hoang | Required evidence and a feasibility assessment before a team supports a research gap. |
| 11/12/2026 | M | Nguyen Duc Hoang | Revised the SRS structure and core workflows. |
| 11/12/2026 | M | Phan Ly Van Khoa | Specified literature search, emerging topics, forecasts, research briefs and credit transactions. |
| 11/12/2026 | M | Nguyen Dinh Thanh | Clarified screening decisions, mentor access, manuscript versions and the review and revision cycle. |
| 11/12/2026 | M | Ho Dinh Anh | Updated community and conference screens and supported Android functions. |
| 12/12/2026 | M, D | Le Anh Hoa | Revised project, screening and manuscript diagrams. Updated screen permissions and gap assessment rules. |
| 12/12/2026 | A, M | Nguyen Duc Hoang | Updated registration, invitation activation and academic onboarding. |
| 12/12/2026 | M | Nguyen Dinh Thanh | Revised the lecturer verification screens and evidence requirements. |
| 12/12/2026 | M | Phan Ly Van Khoa | Updated personal AI settings and provider selection. |
| 13/12/2026 | A, M | Ho Dinh Anh | Documented community restrictions and administrative moderation decisions. |
| 13/12/2026 | A, M | Phan Ly Van Khoa | Added evidence reports, paper requests and gap closure examples. |
| 13/12/2026 | A, M | Nguyen Dinh Thanh | Added screening, contribution, mentor access and independent review examples. |
| 14/12/2026 | A, M, D | Le Anh Hoa | Matched the diagrams to their source files and updated both indexes. |
| 14/12/2026 | M | Nguyen Dinh Thanh | Revised use case descriptions and explained the main entities and their relationships. |
| 14/12/2026 | M | Ho Dinh Anh | Organized screen descriptions by role and reviewed the access matrix. |
| 14/12/2026 | M | Phan Ly Van Khoa | Revised the recovery sequence, business rules and application messages. |

A = addition, M = modification, D = deletion.

### RP4 · Software Design Document

| Date | A*M, D | In charge | Change Description |
|---|---|---|---|
| 21/10 – 10/11/2026 | A, M | Nguyen Duc Hoang | Completed the first Report 4 for LumiGap: system views, package diagrams, physical ERDs, state machines and the detailed design of the core workflows. |
| 16/11/2026 | A, M, D | Nguyen Duc Hoang | Restructured to the SEP490 Report 4 template: component and deployment diagrams, technology stack, package listing, conceptual, logical and physical data models, class design and key interactions. State machines and activity diagrams moved to Report 3. |
| 17/11/2026 | M | Nguyen Duc Hoang | Added the mobile app to the component and deployment diagrams, the technology stack and the package listing. |
| 25 – 28/11/2026 | M | Nguyen Duc Hoang | Redrew the deployment view for the virtual machine with Caddy and Docker Compose at lumigap.io.vn. |
| 30/11 – 03/12/2026 | M, D | Nguyen Duc Hoang | Added the conferences, api-keys and files modules, the platform API key pool and FCM push. |
| 04/12/2026 | A, M | Nguyen Duc Hoang | Added the LumiGap Agent, the AI operations center and the scheduled community posts to the packages and the database tables. |
| 05/12/2026 | M | Nguyen Duc Hoang | Redrew the conceptual and logical ERDs in crow's foot notation, one logical diagram per domain, and laid them out again so that lines and labels do not overlap. |
| 07/12/2026 | M | Nguyen Duc Hoang | Updated the design to 215 migrations and 269 tables: trend forecast, research briefs and academic safety. |
| 08/12/2026 | M | Nguyen Duc Hoang | Added Crossref to the external services and the project gap research service to the gap workflow. |
| 15/12/2026 | A, M, D | Nguyen Duc Hoang | Rewrote the document to the 2019 template and the final product: architecture diagram with technology logos, new package diagrams, and class and sequence diagrams of the main functions. |
| 15/12/2026 | A, M, D | Nguyen Duc Hoang | Updated after the team review: package diagrams with all modules and one description table each, one overview diagram of the full database in place of the ERDs of Report 3, complete sequence diagrams from the user action to the final result, wider class diagrams, and class specifications for every function. |

*A - Added M - Modified D - Deleted

### RP5 · Testing Documentation

| Date | A*M, D | In charge | Change Description |
|---|---|---|---|
| 14/12/2026 | A | Nguyễn Đức Hoàng | Defined the test levels, team responsibilities, test environment and milestones for LumiGap. |
| 14/12/2026 | A | Hồ Đình Anh | Specified which workflows to test on Android and which require the web application. |
| 14/12/2026 | M | Lê Anh Hòa | Reviewed the steps and expected results for the first 293 cases across all 12 features. |
| 14/12/2026 | A | Phan Lý Văn Khoa | Documented 227 unit tests for 47 functions, including registration and project access. |
| 16/12/2026 | M | Nguyễn Đình Thanh | Updated the retest results for report access, draft review criteria and retention of research records. |
| 16/12/2026 | M | Nguyễn Đình Thanh | Verified the unit test results against Vitest and summarized failed and pending cases by test level. |

*A - Added      M - Modified      D - Deleted

### RP6 · Release Package & User Guides

| Date | A*M, D | In charge | Change Description |
|---|---|---|---|
| 18/11/2026 | A | Nguyen Duc Hoang | First version of Report 6 on the SEP490 template: deliverable package, installation with Docker Compose and the user workflows. |
| 25 – 28/11/2026 | M | Nguyen Duc Hoang | Updated the other functions and the running system at lumigap.io.vn. |
| 30/11 – 03/12/2026 | M, D | Nguyen Duc Hoang | Pointed the mobile application to production. Added the platform key pool, conference discovery and suggested tags. |
| 04/12/2026 | A | Nguyen Duc Hoang | Added the LumiGap Agent, the operations center and the scheduled community posts. |
| 05/12/2026 | M | Nguyen Duc Hoang | Tested the installation from a clean clone and retook the screenshots on the production site. |
| 06/12/2026 | M | Nguyen Duc Hoang | Added the payment status check, the payment cancellation and the expiry of a payment link. |
| 07/12/2026 | M | Nguyen Duc Hoang | Updated for 215 migrations and added the trend forecast. |
| 08/12/2026 | A, M | Nguyen Duc Hoang | Added the Android application package. Updated the research gap workflow. |
| 15/12/2026 | A, M, D | Nguyen Duc Hoang | Rewrote the report: installation by application, user manual by role with a workflow diagram and a step-by-step guide for each workflow, new screenshots in light mode of the web and Android applications. |
| 16/12/2026 | M, D | Nguyen Duc Hoang | Reduced the user manual to the main workflows and a short list of the other functions. Redrew the workflow diagrams and retook the screenshots at a higher resolution. |

*A - Added M - Modified D - Deleted
