# Ghi chú RP4 ngoài bản nộp

Đã bỏ hai mục bổ sung ở cuối chương thiết kế trong RP4 và RP7. Các bảng mô tả dữ liệu tại mục 2.2 đã được đối chiếu với 271 tên bảng trong LumiGap.dbml. Bảng số 119 và 157 lần lượt thuộc nhóm sàng lọc tài liệu và bản thảo.

Sơ đồ tổng quan trong mẫu bao gồm 269 bảng ban đầu. Hai quan hệ bổ sung được lưu riêng để tham khảo.

[Nguồn draw.io](Ghi_chu_RP4/RP4_Relationships.drawio) · [Ảnh sơ đồ](Ghi_chu_RP4/RP4_Relationships.png)

## Nội dung đã tách từ báo cáo

### 4. Database relationships and workflow changes

The first 269 entries appear in the domain tables. The two additional tables below complete the schema. The local PostgreSQL deployment after 224 migrations contains 271 application tables and 630 foreign keys. The Prisma schema has 271 models in 27 files.

| Source entity | Foreign key or field | Target or rule |
|---|---|---|
| 270. project_paper_notes | project_id, paper_id, author_id | projects.id, papers.id and users.id respectively |
| 271. manuscript_attribution_drafts | workspace_id (primary key) | draft_workspaces.id. A workspace has at most one draft. |
| draft_workspaces | attribution_lock_snapshot_id, project_id, id | Composite reference to the snapshot in the same project and workspace. |
| projects | manuscript_creation_policy | ALL_MEMBERS by default. OWNER_ONLY restricts creation and import. |
| research_briefs | seeds_status, seed_source, seeds_requested_at | Track the retrieval state, source and request time. |

The last two migrations add search indexes and tune autovacuum for papers. Neither creates an application table.

### 5. Interaction sequences

Each row gives the initiating action, the component that checks the request and the resulting state. The checks apply even when a client repeats a request.

| Client action | Service interaction | Result |
|---|---|---|
| Read Forecast | GET /trends/forecast → latest completed run | Show the cutoff and probabilities or an empty state. |
| Explain a topic | POST /trends/forecast/explain → explanation limiter → controller | Return an explanation or show a retry state. |
| Refresh forecast | Admin check → forecast queue → worker → stored run | Return 202 on enqueue. Read the completed run later. |
| Develop a direction | Brief service → saved draft → seeds and questions → project | Retain links to papers and the selected question. |
| Review a paper | Screening service → individual decisions → consensus or adjudication | Use finalized decisions for the official analysis set. |
| Send a declaration | Draft → snapshot check → participant decisions → clarification or resolution | Keep the check tied to its snapshot. Reopen if revision is required. |
| Export a manuscript | Check source export policy for ZIP. Verify PDF separately by SHA-256. | A PDF match identifies the exported file. It does not establish authorship. |
| Choose a project PDF | GET /papers/project-manuscripts → download selected PDF | Validate the PDF before sending it to either paper tool. |
| Check paper format | GET /papers/format-presets → POST /papers/format-check | Store findings with the preset. Flag rules that still require manual review. |
| Request an AI review | POST /papers/review → PDF validation → review service | Show readiness and priority issues only when the review completes. Preserve errors in history. |
