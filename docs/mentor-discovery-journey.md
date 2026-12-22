# Lecturer expertise and mentor discovery journey

## Quy chuẩn kết nối hướng dẫn

| Dữ liệu | Nguồn chính | Cách sử dụng |
| --- | --- | --- |
| Nhu cầu nhóm khai báo | `mentorshipSupportTypes`, `mentorshipNeeds`, lựa chọn chưa xác định và đồng hành | Hồ sơ tìm cố vấn, gợi ý giảng viên và nội dung mặc định của lời mời. |
| Nhu cầu chi tiết nội bộ | `mentorshipProfile.researchSupportNeeds` và `selectedChallenges` | Phân tích và đối chiếu chuyên môn. Lưu quyết định chỉnh sửa, xác nhận và bỏ qua. |
| Nhu cầu chia sẻ | Mục chi tiết có trạng thái `CONFIRMED` và `sharedWithMentors` | Máy chủ chỉ trả về ID, tiêu đề, nội dung, loại hỗ trợ và mã phiên bản phạm vi. |
| Phạm vi đã thống nhất | Snapshot lời mời hoặc đề nghị, phản hồi của giảng viên và lượt chấp nhận hợp lệ | Quan hệ hướng dẫn, lịch sử và đối chiếu phần đã có cố vấn đảm nhận. |

| Màn hình | Thông tin và hành động |
| --- | --- |
| Tìm giảng viên | Hồ sơ tóm tắt, bản xem trước, chỉnh sửa, danh sách giảng viên, shortlist và đối chiếu minh chứng. Mở phân tích bổ sung theo yêu cầu. |
| Thiết lập | Ý tưởng, nhu cầu khai báo, bản xem lại. Lưu nháp, lưu để mời trực tiếp hoặc mở khám phá. |
| Khám phá nhóm | Chỉ nhóm đã mở khám phá, trong phạm vi giảng viên đủ điều kiện. Hồ sơ ngắn lấy từ cùng dữ liệu đã duyệt. |
| Gửi lời mời | Lời giới thiệu đã duyệt và nhu cầu khai báo điền sẵn. Lời nhắn, phạm vi gửi, hồ sơ học thuật và tệp đính kèm xem lại theo từng lời mời. |
| Đề nghị hướng dẫn | Giảng viên xem hồ sơ cùng phiên bản và chính sách dự kiến, phản hồi theo từng phạm vi rồi gửi cho trưởng nhóm. |
| Đang hướng dẫn | Hiển thị các mục có thể hỗ trợ, cần trao đổi thêm, ngoài phạm vi và chưa thống nhất. Công việc nghiên cứu có vòng đời riêng. |

### Hồ sơ dùng chung

Trưởng nhóm đi qua ba bước Giới thiệu, Nhu cầu và Xem lại. Ở bước đầu, nhóm chọn từ các mục có sẵn hoặc tìm trực tiếp trong danh mục lĩnh vực và chủ đề. Các mục được chọn dùng để tìm giảng viên và chia sẻ. Chủ đề nội bộ của dự án vẫn quản lý ở cài đặt dự án và không tự động được chia sẻ.

Ở bước Nhu cầu, nhóm có thể thêm hoặc sửa nhu cầu cụ thể và yêu cầu gợi ý nếu muốn. Áp dụng chỉ cập nhật bản nháp trong biểu mẫu. Khi lưu, máy chủ kiểm tra phiên bản dự án và ghi hồ sơ cùng các thay đổi nhu cầu trong một giao dịch. Trường `sharedCollaboration` lưu mong muốn hợp tác do nhóm nhập riêng để chia sẻ. Hệ thống không chuyển các ghi chú tiến độ hay lịch làm việc cũ sang trường này.

Lời mời mới mặc định đính kèm hồ sơ. Máy chủ đối chiếu `discoveryProfileToken`, các mã nhu cầu đã duyệt và nhóm hỗ trợ với hồ sơ hiện hành khi xem trước và gửi. Nếu nội dung thay đổi, người gửi phải xem lại hoặc bỏ đính kèm. Bản nháp cũ chỉ đính kèm tổng quan cho đến khi người gửi chủ động chọn hồ sơ mới. Nhóm có thể chỉnh riêng tóm tắt và lời nhắn cho từng giảng viên. Hồ sơ học thuật của thành viên có lựa chọn chia sẻ riêng, luôn tuân theo quyền hiện tại.

Khi nhóm mời trước, giảng viên chỉ xác nhận mục có trong snapshot lời mời. Khi giảng viên đề nghị trước, câu trả lời được lưu cùng phiên bản hồ sơ và chính sách dự kiến. Trưởng nhóm chấp nhận lượt đề nghị cụ thể để kích hoạt quan hệ. Mã phiên bản đề nghị và quyền truy cập, `previewToken`, `expectedDiscoveryVersion` và `expectedPolicyHash` được kiểm tra ở máy chủ. Tài nguyên nội bộ cần quan hệ và quyền truy cập có hiệu lực.

Mục chi tiết dùng `ResearchSupportNeed.id` để đối chiếu nội bộ. Mã phạm vi cụ thể được tạo từ ID, phiên bản và nội dung đã duyệt. Chỉnh sửa nội dung, rút chia sẻ hoặc chuyển sang phiên bản khác sẽ loại cam kết cũ khỏi đối chiếu nhu cầu hiện tại. Snapshot đã gửi giữ nội dung gốc. Cột `mentorship_requests.accepted_scope` ghi nhận câu trả lời một lần khi giảng viên chấp nhận lời mời. Điều khoản đề nghị tiếp tục lưu ở `terms_snapshot`. Phản hồi ở mức nhóm hỗ trợ chỉ tính cho chính nhóm hỗ trợ. Lời mời cũ dùng mã phạm vi chung và được đọc theo định dạng lịch sử.

Gợi ý chưa xác nhận có trọng số thấp hơn nhu cầu khai báo. Các mục cùng nhóm hỗ trợ khai báo được gộp khi tính trọng số. Gợi ý tự động cũ được loại khỏi đối chiếu khi bối cảnh phân tích đổi. Thành viên hoạt động có thể xem bối cảnh nội bộ theo quyền nhóm. Chỉ trưởng nhóm sửa hồ sơ, phê duyệt nhu cầu chia sẻ và gửi quyết định chính thức. Quyền riêng tư hồ sơ học thuật được kiểm tra lại khi đọc hồ sơ và snapshot.

## Guided Mentor Discovery

Trưởng nhóm mở **Hướng dẫn nghiên cứu → Thiết lập tìm cố vấn**. Màn hình cũ đặt danh mục chuyên môn, phương pháp và biểu mẫu mở rộng trước phần giới thiệu. Luồng hiện tại bắt đầu bằng ba bước ngắn.

1. **Ý tưởng.** Tên dự án là tiêu đề mặc định. Nhóm có thể chọn một tiêu đề giới thiệu riêng nếu tên dự án còn tạm. Chỉ giai đoạn đã xác định được hiển thị trên hồ sơ. Nhóm viết giới thiệu ngắn, dùng câu gợi ý hoặc bỏ qua để tìm cố vấn. Lĩnh vực dự án chỉ được thêm vào phần chia sẻ khi nhóm chọn. Mô tả nội bộ được giữ riêng.
2. **Nhu cầu.** Nhóm chọn loại hỗ trợ, đề nghị cố vấn định hướng thêm hoặc để trống. Ô nội dung bổ sung là nơi ghi khó khăn hiện tại hoặc phần muốn giảng viên góp ý. Nhóm có thể chủ động dùng lại các ghi chú cũ và xem lại trước khi lưu.
3. **Xem lại.** Bản xem lại dùng cùng cách trình bày với hồ sơ giảng viên. Có thể sửa trực tiếp từ từng phần. Hồ sơ học thuật lấy từ phần chia sẻ đã được thành viên đồng ý. **Lưu nháp** giữ hồ sơ ẩn. **Lưu và mở tìm cố vấn** cho phép giảng viên đã xác minh tìm thấy hồ sơ và gửi đề nghị hướng dẫn. Nhóm có thể **Ẩn hồ sơ** từ màn hình hồ sơ đã lưu. Quyền vào dự án có hiệu lực sau khi nhóm chấp nhận đề nghị.

Nhóm có thể chọn **Dùng lĩnh vực dự án** ở bước Ý tưởng. Màn hình Xem lại hiển thị lĩnh vực đã chọn và phân loại đã lưu trước đó. Chuyên môn, hướng nghiên cứu, kỹ năng và phương pháp có thể lọc ngay tại danh sách giảng viên. Từ khóa dùng ô tìm kiếm. Bộ lọc chỉ thay đổi kết quả tìm kiếm.

Danh mục học thuật nằm trong thông tin dự án. API gợi ý OpenAlex hiện có vẫn giới hạn nội dung gửi đến nhà cung cấp và kiểm tra quyền đồng ý khi được gọi.

Trang **Khám phá nhóm** hiển thị lời giới thiệu, giai đoạn, nhu cầu, quy mô nhóm và lĩnh vực quan tâm. Chi tiết hồ sơ chỉ hiển thị những hồ sơ học thuật đã được phép chia sẻ. Dữ liệu mở rộng cũ vẫn lưu trong cơ sở dữ liệu. Tệp giới thiệu được chia sẻ khi nhóm đính kèm vào lời mời. Trưởng nhóm có thể chọn lại tệp đã lưu. Gửi đề nghị vẫn kiểm tra `expectedDiscoveryVersion`, `expectedPolicyHash` và bước chấp nhận của nhóm. Hồ sơ học thuật công khai được đính kèm mặc định cho các thành viên đủ điều kiện. Chế độ riêng tư và các lượt rút chia sẻ trước đây vẫn được áp dụng.

Tìm kiếm hoặc lưu nháp có thể thực hiện với hồ sơ trống. Bật khám phá cần lời giới thiệu có ý nghĩa dài từ 10 ký tự. Lời mời chính thức giữ yêu cầu tối thiểu 30 ký tự và 5 từ đối với phần giới thiệu được duyệt. Dữ liệu mới dùng JSON hồ sơ hiện có và các thuộc tính DTO tùy chọn.

Tham khảo hướng dẫn về biểu mẫu ngắn, cách sinh viên tìm cố vấn và phạm vi phân loại chủ đề. [GOV.UK Form structure](https://www.gov.uk/service-manual/design/form-structure), [Question pages](https://design-system.service.gov.uk/patterns/question-pages/), [Duke Undergraduate Research](https://undergraduateresearch.duke.edu/getting-started-research), [UW–Madison Finding a Research Mentor](https://wiscience.wisc.edu/resources/undergrad-resources/finding-a-mentor/), [OpenAlex Tag Aboutness](https://help.openalex.org/api/tag-aboutness/).

### Các tệp triển khai

| Phạm vi | Tệp |
| --- | --- |
| Hướng dẫn nhóm, gợi ý và hồ sơ giảng viên xem | `mentor-discovery-settings.tsx`, `mentor-discovery-profile.tsx`, `mentor-discovery-labels.ts`, `mentor-topic-suggestions.tsx`, `research-team-dossier-sheet.tsx`, `mentor-discovery.css`, `academic-support.tsx`, `mentor-journey.ts` trong locale |
| Chọn và xem lại danh mục | `research-classification-fields.tsx`, `utils/research-classification.ts` |
| Lưu, tìm kiếm, phân loại và phân quyền | `project-mentorship.service.ts`, `project.routes.ts`, `mentorship-discovery.service.ts`, `mentorship-two-way.ts`, `mentorship-topic-suggestions.service.ts`, `research-needs-analysis.service.ts` |
| DTO và kiểm tra nội dung dùng chung | `packages/shared-types/src/project.ts`, `research-introduction.ts`, `research-classification.ts` |
| Kiểm thử | `project-mentor-discovery.spec.ts`, `mentor-discovery-settings.test.tsx`, `mentor-journey.test.tsx`, `mentorship-topic-suggestions.test.ts`, `supervisor-discovery.persistence.test.ts`, `mentor-journey.persistence.test.ts`, `mentorship-workflow.persistence.test.ts`, `lecturer-expertise.persistence.test.ts` |

Các route hiện có dùng thuộc tính bổ sung. OpenAlex kiểm tra `expectedVersion` của nội dung được duyệt. Tùy chọn hướng dẫn lưu trong JSON hồ sơ hiện có. Migration bổ sung cột `accepted_scope` và ràng buộc tính bất biến.

Playwright kiểm tra luồng sinh viên và giảng viên trên ứng dụng Vite tại `localhost:8080` với tài khoản và API fixture. Các suite PostgreSQL cô lập kiểm tra riêng quy trình gửi lời mời, policy dự kiến, phiên bản cũ, quyền trước và sau chấp nhận, và việc thu hồi hồ sơ cá nhân. Giá trị trả về của OpenAlex và AI trong các bài kiểm thử là dữ liệu mô phỏng.

## Historical implementation audit

Implementation audit and delivery, 11 November 2026.

## Audit before changes

| Requirement | Existing behavior | Change |
| --- | --- | --- |
| Academic identity, institutions/ROR, position verification | Implemented in shared Academic Profile and onboarding | Reused. No new identity or verification system. |
| Lecturer expertise | Fields, specializations, skills and keywords stored as text; topics and interests shared one array | Added validated references to the existing research catalogue for expertise. Kept current interests and supervision preferences separate. |
| OpenAlex taxonomy | Existing synchronized `ResearchTopic` tree, aliases and admin catalogue | Exposed a bounded authenticated search for normal users. Reused the tree, without generating example OpenAlex IDs. |
| Technical skills | Suggested text tags | Added a versioned controlled vocabulary, separate from the academic hierarchy, with exact curated synonyms. Custom strings remain valid. |
| Project creation | Private by default, stable creation key, optional research direction | Added the same classification selector and persisted references. Mentor preferences inherit these selections. |
| Discovery | Verified/available lecturer filtering; flat text overlap and institution tie-break | Added topic-first, explainable ranking and canonical filters; removed institution from automatic ranking. |
| Invitations | Owner-only, Primary/Secondary roles, six-day expiry, role locks, idempotency, cooldown, immutable sent preview | Reused. Included only an owner-approved classification snapshot and structured support needs. |
| Acceptance and access | Transactional consent, effective policies, resource sharing, scoped workspace, revocation | Reused and regression-tested. Acceptance does not create project membership. |
| Topic suggestions | Missing in this journey | Added consent-gated OpenAlex classification on the existing AI worker, with local catalogue fallback. |

Historical compatibility risks were text-only profiles, older clients omitting new
fields, sent invitation snapshots, and research data becoming public accidentally.
No historical text, invitation, relationship or access event is rewritten. Omitted
classification fields preserve existing values. Legacy terms still display and match.

## Canonical model

The existing `ResearchTopic` tree remains the single academic catalogue:
Domain → Field → Subfield → Topic. Its UUID is the local reference; `openalexId`
is the provider identifier within a level. A reference snapshot contains the label,
parent UUID, aliases, source, optional Vietnamese label, optional source version,
and synchronization timestamp. Ancestors are resolved by the server. Clients submit
only bounded ID arrays, never authoritative labels, provider IDs or verification flags.

`AcademicProfile.researchClassification` and `Project.researchClassification` store
selected node IDs, local keyword IDs and controlled skill IDs with authoritative
metadata. Keywords use the existing `Keyword` model, extended with optional OpenAlex
identity and synchronization provenance. Older keywords remain explicitly local.
Skills use `TECHNICAL_SKILLS` and `RESEARCH_VOCABULARY_VERSION` in shared types.
Normalization accepts exact curated equivalents such as CV/Computer Vision and
PyTorch/pytorch. It does not fuzzy-merge unrelated names or infer technologies from
short ambiguous fragments.

The project stores `mentorshipClassification` as an **approved sharing snapshot**,
not a second taxonomy or independent editable expertise source. Creating or privately
editing project classification does not publish that data. Saving mentor preferences
explicitly approves the shared snapshot. Each sent invitation continues retaining
its own existing immutable brief snapshot. `mentorshipSupportTypes` reuses existing
academic support types rather than a new lifecycle or role enum.

## Forms and profile

| Lecturer setup | Source / behavior |
| --- | --- |
| Role, institution, program/position, department and verification | Existing onboarding and Academic Profile; existing institution/ROR suggestions remain. |
| Research fields/subfields/topics | Shared searchable catalogue with hierarchical context. Explicitly self-declared. |
| Technologies/methods | Separate controlled skill selector. Existing custom skill tags remain available. |
| Keywords | Existing keyword catalogue and legacy/custom keyword tags. |
| Current interests | Existing `User.researchInterests`; no longer presented as canonical expertise topics. |
| Willingness to supervise | Existing support availability, independent preferred topics, canonical preferred topic IDs, and support types. |
| Formal availability | Existing verified-lecturer opt-in. Onboarding records intent and cannot grant verification or enable a new lecturer automatically. |
| Biography, publications, ORCID | Existing optional editors and linking workflows, available after initial setup. |

The familiar three-step onboarding stays concise. Advanced expertise and mentoring
preferences are optional disclosures. Catalogue results load when opened or searched;
selected tags remain visible. Searches debounce and return bounded results, with
retry and offline-safe draft behavior. The same components are used in later profile
editing, project creation and mentor preferences. Custom requirements are grouped
under an optional disclosure rather than requiring repeated canonical entry.

Project creation preserves the current minimum validation (title), private default
and idempotency behavior; it does not suddenly require a full abstract or break older
clients. Optional classification can be added there or completed in mentor preferences.
The existing research plan remains authoritative for problem, research questions and
approach. Private plan text is never automatically copied to an invitation. Sending
a formal invitation retains the existing approved-summary requirement: at least
30 characters and five words.

Profile expertise privacy also redacts the entire canonical classification. Hidden
expertise cannot participate in candidate search, filters, ranking or explanations.
Selecting Lecturer, declaring expertise, or linking ORCID never proves lecturer
authority, affiliation or expertise. Current verification and role-change invalidation
continue to apply.

## Matching and invitation rules

Hard filters retain active accounts, verified email, verified lecturer role/position,
visible/discoverable profile and explicit mentoring availability. Collaboration-disabled
profiles are excluded and cannot receive a new direct invitation. Project owner,
active members, active mentors, pending requests and cooldown pairs are excluded as
appropriate. Invitation role capacity is still enforced transactionally by the existing
recruitment plan and position service.

The deterministic SQL ordering is lexicographic, not a suitability percentage:

1. Shared canonical topics.
2. Shared subfields and exact legacy specializations.
3. Shared fields and exact legacy field terms.
4. Shared controlled technical skills and curated legacy synonyms.
5. Relevant declared interests/keywords and canonical keyword IDs.
6. Topics the lecturer is currently willing to supervise.
7. Shared structured support needs.
8. Stable name and ID tie-breaks.

Institution is informational, not an automatic advantage. Explanations name actual
shared topics, subfields, fields, skills, interests and support types, plus missing
topic/technology evidence. Labels are Highly Relevant, Relevant or Potential Match.
They describe declared relevance, not a certification or assessment of teaching quality.
The existing optional evidence dialog now includes canonical declarations while keeping
publication authorship and verified identities distinct. No semantic score or citation
ranking was introduced.

Existing transitions are unchanged:

`PENDING → ACCEPTED / DECLINED / CANCELED_BY_PROJECT / EXPIRED`.

Acceptance creates exactly one `ACTIVE` relationship and links the agreed access
policy; ending it changes the relationship to `ENDED` via the canonical transactional
helper `terminateMentorRelationshipTx` (shared by both `POST /projects/:id/mentorships/:relationshipId/end`
and `POST /projects/:id/mentor-access/:accessId/revoke`). Termination idempotently revokes `MentorAccess`,
active `MentorResourceShare`/`PlanShare` rows, pending `MENTOR_GUIDANCE` review requests/assignments,
unresolved `PROPOSED` agreements, active screening finalizer slots, and `INVITED` recruitment shortlist
entries while preserving all completed reviews, historical feedback, declared support needs, and academic
credit. Both project and lecturer capacities release immediately without auto-enabling discovery or
auto-inviting replacements; renewing mentorship requires a fresh invitation/agreement cycle. Position states and candidate
states remain separate. Maximum two active mentors, one pending invitation per role,
six-day expiry, existing cooldown and request limits remain. Turning off availability
blocks new invitations/recommendations but, under the existing policy, does not cancel
already pending consent or active relationships.

Recipients see the sent approved introduction, classification, support needs, role,
message, attachments and proposed scope. Before acceptance there is no general
project access. Acceptance preserves the existing access-version checks, locks,
audit events and notifications. The accepted lecturer opens the scoped Academic Support
Workspace; papers, internal chat, datasets and LaTeX sources are not automatically shared.

## Optional topic suggestions

OpenAlex documentation was checked before implementation:
[hierarchy](https://help.openalex.org/data/topics/) and
[text classification contract](https://help.openalex.org/api/tag-aboutness/).

The user must save the approved title/abstract and explicitly authorize transmission.
The UI discloses OpenAlex and possible provider costs. Only that approved text is sent,
using POST to the fixed `/text` endpoint with classifier version 2. Title and abstract
together are limited to 2,000 characters. No private project description is substituted.

The existing `aiJobsQueue` and `worker:ai-jobs` process the request. Owner authorization
and the approved text hash are checked again before network use. A distributed gate
limits this classifier integration to one request/second. Results are cached for one
hour with project/user/input scope. Queue records are retained for one hour with bounded
counts. Status reads authorize the owner and never return queue payloads. Provider
bodies, text and credentials are not logged. Network/provider/schema failures produce
local catalogue suggestions, clearly labeled Local catalogue. A busy rate gate retries
through BullMQ rather than making another billable call immediately.

Provider IDs and hierarchy are validated before import into the existing catalogue.
Hidden nodes remain hidden and admin aliases/status are not overwritten. Suggestions
only become project selections when the user chooses them and saves. Curated technologies
found explicitly in the approved text can be suggested independently of OpenAlex topics.
No new LLM client, worker service or profile platform was introduced.

New routes:

- `GET /api/v1/research-catalog?level=field|subfield|topic|keyword|skill&q=...`
- `POST /api/v1/projects/:id/mentorship-topic-suggestions`
- `GET /api/v1/projects/:id/mentorship-topic-suggestions/:jobId`

Existing auth, profile, project, discovery, invitation and resource-sharing routes carry
the additive fields. Existing API envelope, rate limiter and permission checks are reused.

## Migrations and rollout

Three handwritten additive migrations:

- `20261111090000_shared_research_classification`
- `20261111091000_mentorship_support_preferences`
- `20261111092000_keyword_classification_provenance`

They add default-empty data and catalogue provenance, with no destructive backfill.
Apply reviewed migrations, generate Prisma, build shared types, then backend/web and
the existing AI worker together. Existing `OPENALEX_API_KEY` and `OPENALEX_MAILTO`
configuration is reused; no new environment variable or production secret is required.
The AI worker must run for queued suggestions. Search and manual classification do
not require that worker or an external provider.

All migrations and test mutations for this task use the local isolated
`lumigap_mentor_journey_test` database. No application/production migration, deployment,
commit or push is part of this task. No live private text was sent to OpenAlex.

## Verification

Phase 1: 89 backend regression cases and 57 frontend cases passed. Phase 2: 97 backend
regression cases, 40 unit cases and 98 frontend cases passed. The backend runner includes
real PostgreSQL scenarios plus the existing eight pure evidence regressions.

Final access/browser/build results and file inventory are recorded in the accompanying
[verification report](mentor-discovery-journey-verification.md). Provider responses are
mocked for automated checks; live OpenAlex billing/credentials have not been exercised.

Reproduce:

```powershell
node apps/backend/scripts/test-mentor-journey.mjs --env-file D:\lumi-gap\.env
node apps/backend/scripts/test-mentor-journey.mjs --env-file D:\lumi-gap\.env --access-only
```
