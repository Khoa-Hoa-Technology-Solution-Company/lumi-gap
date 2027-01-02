/**
 * Every in-app and push notification text, in English and Vietnamese.
 *
 * A notification row stores a key from this catalog plus its params, and the text is
 * rendered in the reader's language when the list is read or a push is sent. The row
 * also keeps the English rendering in `title`/`message`: rows written before keys
 * existed, and rows whose key was later removed, show that stored text.
 *
 * Placeholders are `{name}`. A param is either user data inserted as-is (a paper title,
 * a person's name, a reason someone typed) or `{ label }`, a word translated from
 * NOTIFICATION_LABELS. Keys are stable: change the wording freely, never the meaning.
 *
 * This file imports nothing, so any module can import it without a cycle.
 */

export type NotificationLocale = "en" | "vi";
export const NOTIFICATION_LOCALES = ["en", "vi"] as const satisfies readonly NotificationLocale[];

interface LocalizedText { readonly en: string; readonly vi: string }
interface CatalogEntry { readonly title: LocalizedText; readonly message: LocalizedText }

export const NOTIFICATION_LABELS = {
  "publication.NOT_SUBMITTED": { en: "Not submitted", vi: "Chưa nộp" },
  "publication.SUBMITTED": { en: "Submitted", vi: "Đã nộp" },
  "publication.UNDER_REVIEW": { en: "Under review", vi: "Đang phản biện" },
  "publication.REVISION_REQUESTED": { en: "Revision requested", vi: "Yêu cầu chỉnh sửa" },
  "publication.RESUBMITTED": { en: "Resubmitted", vi: "Đã nộp lại" },
  "publication.ACCEPTED": { en: "Accepted", vi: "Được chấp nhận" },
  "publication.REJECTED": { en: "Rejected", vi: "Bị từ chối" },
  "publication.WITHDRAWN": { en: "Withdrawn", vi: "Đã rút bài" },
  "publication.PUBLISHED": { en: "Published", vi: "Đã công bố" },
  "publication.PREPRINT": { en: "Preprint posted", vi: "Đã đăng preprint" },
  "trend.rising": { en: "rising", vi: "đang tăng" },
  "trend.saturated": { en: "saturated", vi: "bão hoà" },
  "trend.past_peak": { en: "past its peak", vi: "qua đỉnh" },
  "trend.declining": { en: "declining", vi: "đang giảm" },
  "trend.stable": { en: "stable", vi: "ổn định" },
  "trend.insufficient": { en: "insufficient data", vi: "chưa đủ dữ liệu" },
  "forum.discussion": { en: "discussion", vi: "thảo luận" },
  "forum.response": { en: "response", vi: "phản hồi" },
  "community.restriction.reply": { en: "reply", vi: "trả lời" },
  "community.restriction.create_thread": { en: "start discussions", vi: "mở thảo luận" },
  "community.restriction.post": { en: "post", vi: "đăng bài" },
  "verification.position": { en: "position", vi: "vị trí" },
  "verification.affiliation": { en: "affiliation", vi: "đơn vị" },
  "mentorship.unknown_lecturer": { en: "a lecturer", vi: "giảng viên" },
  "screening.other_reviewer": { en: "The other reviewer", vi: "Reviewer còn lại" },
  "screening.paper": { en: "the paper", vi: "bài báo" },
  // Operations monitor (admins). One label per early-warning rule id, see admin-ops.service evaluateAlerts.
  "ops.severity.critical": { en: "critical", vi: "Nghiêm trọng" },
  "ops.severity.warning": { en: "warning", vi: "Cảnh báo" },
  "ops.status.ok": { en: "all clear", vi: "ổn định" },
  "ops.status.warning": { en: "warnings open", vi: "có cảnh báo" },
  "ops.status.critical": { en: "critical issues open", vi: "có sự cố nghiêm trọng" },
  "ops.alert.database.unhealthy": { en: "database is not healthy", vi: "cơ sở dữ liệu không ổn định" },
  "ops.alert.redis.unhealthy": { en: "Redis / job queue is not healthy", vi: "Redis / hàng đợi tác vụ không ổn định" },
  "ops.alert.workers.unhealthy": { en: "workers are down or stale", vi: "worker ngừng chạy hoặc mất nhịp" },
  "ops.alert.ai_provider.unhealthy": { en: "AI generation provider is unavailable", vi: "nhà cung cấp AI sinh nội dung không khả dụng" },
  "ops.alert.embedding_provider.unhealthy": { en: "embedding provider is unavailable", vi: "nhà cung cấp embedding không khả dụng" },
  "ops.alert.ai_failures.spike": { en: "spike in failed AI work", vi: "tác vụ AI lỗi tăng đột biến" },
  "ops.alert.ai_failures.recent": { en: "failed AI work in the last 24h", vi: "có tác vụ AI lỗi trong 24 giờ qua" },
  "ops.alert.queue.failed_jobs": { en: "background jobs ran out of retries", vi: "job nền đã hết lượt thử lại" },
  "ops.alert.ai_jobs.stale": { en: "AI jobs look stuck", vi: "tác vụ AI có dấu hiệu bị treo" },
  "ops.alert.sync.latest_failed": { en: "latest OpenAlex sync failed", vi: "lượt đồng bộ OpenAlex gần nhất bị lỗi" },
  "ops.alert.moderation.spike": { en: "surge in content reports", vi: "báo cáo vi phạm tăng mạnh" },
  "ops.alert.moderation.backlog": { en: "moderation backlog is growing", vi: "hàng đợi kiểm duyệt đang tồn đọng" },
  "ops.alert.signups.spike": { en: "unusual spike in sign-ups", vi: "lượng đăng ký tăng bất thường" },
  "ops.alert.agent.failed_actions": { en: "agent actions are failing", vi: "thao tác của trợ lý AI đang lỗi" },
  "ops.alert.telemetry.incomplete": { en: "some metrics could not be read", vi: "một số chỉ số không đọc được" },
  "ops.alert.other": { en: "operations alert", vi: "cảnh báo vận hành" },
} as const satisfies Record<string, LocalizedText>;

export type NotificationLabelKey = keyof typeof NOTIFICATION_LABELS;

const SCREENING_OPEN = {
  en: "Open the paper at its current stage to see the progress, reasons and review history.",
  vi: "Mở đúng bài và giai đoạn để xem tiến độ, lý do và lịch sử đánh giá.",
} as const;
const OPEN_ACADEMIC_PROFILE_STATUS = {
  en: "Open Academic Profile to view your verification status and review message.",
  vi: "Mở Hồ sơ học thuật để xem trạng thái xác minh và lời nhắn xét duyệt.",
} as const;
const REPORT_REVIEWED = { en: "Your report has been reviewed.", vi: "Báo cáo của bạn đã được xem xét." } as const;
const MODERATION_UPDATE = { en: "Forum moderation update", vi: "Cập nhật kiểm duyệt diễn đàn" } as const;
const MENTORSHIP_UPDATE = {
  en: "{actor} · {project}. Open Academic Support to view the update.",
  vi: "{actor} · {project}. Mở Hỗ trợ học thuật để xem cập nhật.",
} as const;
const ELIGIBILITY_ENDED = {
  en: "Formal academic access is no longer available. The project owner can choose a replacement mentor.",
  vi: "Quyền hướng dẫn chính thức hiện không còn khả dụng. Chủ dự án có thể chọn người thay thế; lịch sử nghiên cứu được giữ nguyên.",
} as const;
const WORKSPACE_UPDATE = { en: "Research workspace update", vi: "Cập nhật không gian nghiên cứu" } as const;

const CATALOG = {
  // Academic profile and verification
  "academic.verification_submitted": {
    title: { en: "Lecturer verification submitted", vi: "Đã gửi yêu cầu xác minh giảng viên" },
    message: { en: "Open Academic Profile to view your verification status.", vi: "Mở Hồ sơ học thuật để xem trạng thái xác minh." },
  },
  "academic.affiliation_verified": {
    title: { en: "FPT Education affiliation verified", vi: "Đã xác minh đơn vị FPT Education" },
    message: OPEN_ACADEMIC_PROFILE_STATUS,
  },
  "academic.affiliation_more_info": {
    title: { en: "More information needed", vi: "Cần bổ sung thông tin" },
    message: OPEN_ACADEMIC_PROFILE_STATUS,
  },
  "academic.affiliation_rejected": {
    title: { en: "Affiliation request rejected", vi: "Yêu cầu xác minh đơn vị bị từ chối" },
    message: OPEN_ACADEMIC_PROFILE_STATUS,
  },
  "academic.verification_approved": {
    title: { en: "{kind} verification approved", vi: "Đã duyệt xác minh {kind}" },
    message: { en: "Your academic verification is now visible on your profile.", vi: "Thông tin xác minh học thuật đã hiển thị trên hồ sơ của bạn." },
  },
  "academic.verification_more_info": {
    title: { en: "{kind} verification needs more information", vi: "Xác minh {kind} cần bổ sung thông tin" },
    message: { en: "Your verification request needs changes. Open Academic Profile for details.", vi: "Yêu cầu xác minh cần chỉnh sửa. Mở Hồ sơ học thuật để xem chi tiết." },
  },
  "academic.verification_rejected": {
    title: { en: "{kind} verification rejected", vi: "Xác minh {kind} bị từ chối" },
    message: { en: "Your verification request needs changes. Open Academic Profile for details.", vi: "Yêu cầu xác minh cần chỉnh sửa. Mở Hồ sơ học thuật để xem chi tiết." },
  },
  "lecturer.submitted": {
    title: { en: "Lecturer verification received", vi: "Đã tiếp nhận yêu cầu xác minh giảng viên" },
    message: {
      en: "Your request and evidence have been received and are awaiting administrator review. You can leave this page; LumiGap will notify you when there is a result or more information is needed.",
      vi: "Yêu cầu và minh chứng của bạn đã được tiếp nhận và đang chờ quản trị viên xét duyệt. Bạn có thể rời trang này; LumiGap sẽ thông báo khi có kết quả hoặc cần bổ sung thông tin.",
    },
  },
  "lecturer.supplemented": {
    title: { en: "Supplementary evidence received", vi: "Đã tiếp nhận minh chứng bổ sung" },
    message: {
      en: "Your supplementary evidence has been received. The updated request is awaiting another review; previous submissions and feedback remain in your verification history.",
      vi: "Minh chứng bổ sung đã được tiếp nhận. Hồ sơ cập nhật đang chờ xét duyệt lại; các lần gửi và phản hồi trước đó được giữ trong lịch sử xác minh.",
    },
  },
  "lecturer.more_info_required": {
    title: { en: "More information required", vi: "Cần bổ sung thông tin xác minh" },
    message: {
      en: "Review is waiting for your response. Open this request to read the feedback, keep any suitable evidence and add or replace the requested documents, then send the supplement for review.\n{note}",
      vi: "Hồ sơ đang chờ bạn bổ sung. Mở yêu cầu để xem phản hồi, giữ minh chứng phù hợp và thêm hoặc thay tài liệu được yêu cầu, sau đó gửi bổ sung để xét duyệt lại.\n{note}",
    },
  },
  "lecturer.rejected": {
    title: { en: "Lecturer verification not approved", vi: "Yêu cầu xác minh giảng viên chưa được chấp nhận" },
    message: {
      en: "This request could not be approved. Read the reason below. If you have corrected information or new evidence, you can submit a new verification request; this decision remains in your history.\n{note}",
      vi: "Yêu cầu này chưa được chấp nhận. Vui lòng xem lý do bên dưới. Khi đã sửa thông tin hoặc có minh chứng mới, bạn có thể gửi yêu cầu xác minh mới; quyết định này được giữ trong lịch sử.\n{note}",
    },
  },
  "lecturer.approved": {
    title: { en: "Lecturer position verified", vi: "Đã xác minh vị trí giảng viên" },
    message: {
      en: "Your Lecturer position has been verified. You can now use Lecturer Workspace and your authorized academic features. Mentoring requires mutual consent and formal academic review requires an accepted assignment.\n{note}",
      vi: "Vị trí giảng viên của bạn đã được xác minh. Bạn có thể sử dụng Không gian giảng viên và các chức năng học thuật được cấp quyền. Cố vấn cần sự đồng thuận hai chiều; phản biện học thuật cần phân công được chấp nhận.\n{note}",
    },
  },
  "lecturer.revoked": {
    title: { en: "Lecturer verification revoked", vi: "Xác minh vị trí giảng viên đã bị thu hồi" },
    message: {
      en: "Your Lecturer verification is no longer valid and Lecturer Workspace access has been removed. Historical research contributions and reviews remain preserved. Open Lecturer Verification to submit updated evidence.\n{note}",
      vi: "Xác minh vị trí giảng viên của bạn không còn hiệu lực và quyền truy cập Không gian giảng viên đã được thu hồi. Lịch sử đóng góp nghiên cứu và phản biện trước đó vẫn được bảo toàn. Mở trang Xác minh giảng viên để nộp lại minh chứng cập nhật.\n{note}",
    },
  },
  "lecturer.review_requested": {
    title: { en: "Lecturer verification awaiting review", vi: "Yêu cầu xác minh giảng viên đang chờ duyệt" },
    message: { en: "{context}Revision {revision}. Open this request to review its evidence.", vi: "{context}Lần gửi {revision}. Mở yêu cầu để xem minh chứng." },
  },
  "lecturer.supplement_review_requested": {
    title: { en: "Supplementary Lecturer evidence awaiting review", vi: "Minh chứng giảng viên bổ sung đang chờ duyệt" },
    message: { en: "{context}Revision {revision}. Open this request to review its evidence.", vi: "{context}Lần gửi {revision}. Mở yêu cầu để xem minh chứng." },
  },

  // Academic safety cases
  "safety.appeal_rights": {
    title: { en: "Verification decision and appeal", vi: "Quyết định xác minh và quyền khiếu nại" },
    message: { en: "Review the scope, reason and appeal if needed. Research history is preserved.", vi: "Xem phạm vi, lý do và gửi khiếu nại nếu cần. Lịch sử nghiên cứu được giữ nguyên." },
  },
  "safety.report_received": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "Report received. Track its progress in My reports.", vi: "Đã nhận báo cáo. Theo dõi tại Báo cáo của tôi." },
  },
  "safety.case_assigned": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "An academic profile case has been assigned to you.", vi: "Bạn được phân công xem xét một trường hợp hồ sơ học thuật." },
  },
  "safety.decision": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "{reason}", vi: "{reason}" },
  },
  "safety.report_reviewed": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "Your report has been reviewed. Open My reports for the outcome.", vi: "Báo cáo đã được xem xét. Mở Báo cáo của tôi để theo dõi." },
  },
  "safety.response_ready": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "A response is ready for review.", vi: "Có phản hồi cần xem xét." },
  },
  "safety.appeal_received": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "An academic profile appeal needs independent review.", vi: "Có khiếu nại hồ sơ cần xem xét độc lập." },
  },
  "safety.appeal_upheld": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: { en: "{reason}", vi: "{reason}" },
  },
  "safety.appeal_overturned": {
    title: { en: "Academic profile case", vi: "Cập nhật hồ sơ học thuật" },
    message: {
      en: "{reason} Current eligibility is checked again. Invalidated positions require new verification; availability and ended agreements are not restored automatically.",
      vi: "{reason} Quyền hiện tại được kiểm tra lại. Vị trí đã thu hồi cần xác minh mới; không tự khôi phục lịch nhận hướng dẫn và quan hệ đã kết thúc.",
    },
  },

  // Points
  "points.level_up": {
    title: { en: "Level up", vi: "Lên cấp" },
    message: { en: "Congratulations! You have reached Level {level}.", vi: "Chúc mừng! Bạn đã đạt Cấp {level}." },
  },

  // Communities
  "community.proposed": {
    title: { en: "New community proposal", vi: "Đề xuất cộng đồng mới" },
    message: { en: "“{community}” is waiting for approval.", vi: "“{community}” đang chờ duyệt." },
  },
  "community.resubmitted": {
    title: { en: "Community proposal resubmitted", vi: "Đề xuất cộng đồng được gửi lại" },
    message: { en: "“{community}” was revised and is waiting for approval.", vi: "“{community}” đã được chỉnh sửa và đang chờ duyệt." },
  },
  "community.approved": {
    title: { en: "Community approved", vi: "Cộng đồng đã được duyệt" },
    message: { en: "“{community}” is now live.", vi: "“{community}” đã hoạt động." },
  },
  "community.rejected": {
    title: { en: "Community proposal rejected", vi: "Đề xuất cộng đồng bị từ chối" },
    message: { en: "“{community}” was not approved.", vi: "“{community}” chưa được duyệt." },
  },
  "community.rejected_with_note": {
    title: { en: "Community proposal rejected", vi: "Đề xuất cộng đồng bị từ chối" },
    message: { en: "“{community}” was not approved. Reviewer note: {note}", vi: "“{community}” chưa được duyệt. Ghi chú của người duyệt: {note}" },
  },
  "community.ownership_transferred": {
    title: { en: "You now own a community", vi: "Bạn là chủ sở hữu cộng đồng mới" },
    message: { en: "You are the new owner of “{community}”.", vi: "Bạn là chủ sở hữu mới của “{community}”." },
  },
  "community.member_restricted": {
    title: { en: "Restricted in a community", vi: "Bị hạn chế trong cộng đồng" },
    message: { en: "You cannot {action} in “{community}” until {until}.", vi: "Bạn không thể {action} trong “{community}” cho đến {until}." },
  },
  "community.restriction_lifted": {
    title: { en: "Restriction lifted", vi: "Đã gỡ hạn chế" },
    message: { en: "You can take part in “{community}” again.", vi: "Bạn có thể tham gia “{community}” trở lại." },
  },
  "community.access_restored": {
    title: { en: "Community access restored", vi: "Đã khôi phục quyền tham gia cộng đồng" },
    message: { en: "You can take part in “{community}” again.", vi: "Bạn có thể tham gia “{community}” trở lại." },
  },
  "community.banned": {
    title: { en: "Removed from a community", vi: "Bị cấm khỏi cộng đồng" },
    message: { en: "You were banned from “{community}”.", vi: "Bạn đã bị cấm khỏi “{community}”." },
  },

  // Forum
  "forum.report_received": {
    title: { en: "Report received", vi: "Đã nhận báo cáo" },
    message: { en: "Your report has been received.", vi: "Báo cáo của bạn đã được tiếp nhận." },
  },
  "forum.report_queued": {
    title: { en: "New community report", vi: "Báo cáo mới trong cộng đồng" },
    message: { en: "A forum report is waiting in your moderation queue.", vi: "Có báo cáo diễn đàn đang chờ trong hàng kiểm duyệt của bạn." },
  },
  "forum.report_needs_admin": {
    title: { en: "Forum report needs review", vi: "Báo cáo diễn đàn cần xem xét" },
    message: { en: "A forum report was routed to the Admin moderation queue.", vi: "Một báo cáo diễn đàn đã được chuyển vào hàng kiểm duyệt của Quản trị viên." },
  },
  "forum.content_auto_hidden": {
    title: { en: "Your content was hidden", vi: "Nội dung của bạn đã bị ẩn" },
    message: { en: "Your {kind} was hidden automatically after several reports. A moderator will review it.", vi: "{kind} của bạn đã tự động bị ẩn sau nhiều lượt báo cáo. Người kiểm duyệt sẽ xem xét." },
  },
  "forum.moved_to_your_community": {
    title: { en: "Discussion moved to your community", vi: "Thảo luận được chuyển vào cộng đồng của bạn" },
    message: { en: "A forum discussion was moved into a community you moderate.", vi: "Một thảo luận đã được chuyển vào cộng đồng bạn kiểm duyệt." },
  },
  "forum.discussion_moved": {
    title: { en: "Discussion moved", vi: "Thảo luận đã được chuyển" },
    message: { en: "Your forum discussion was moved to another active community.", vi: "Thảo luận của bạn đã được chuyển sang một cộng đồng khác đang hoạt động." },
  },
  "forum.content_moderated": {
    title: MODERATION_UPDATE,
    message: { en: "Your {kind} was moderated under the Community Guidelines.", vi: "{kind} của bạn đã được xử lý theo Quy tắc cộng đồng." },
  },
  "forum.content_kept_hidden": {
    title: MODERATION_UPDATE,
    message: { en: "A moderator reviewed your hidden {kind} and kept it hidden.", vi: "Người kiểm duyệt đã xem xét {kind} bị ẩn của bạn và tiếp tục ẩn." },
  },
  "forum.post_updated_by_moderator": {
    title: MODERATION_UPDATE,
    message: { en: "A moderator updated “{title}”.", vi: "Người kiểm duyệt đã cập nhật “{title}”." },
  },
  "forum.report_escalated": {
    title: { en: "Forum report escalated", vi: "Báo cáo diễn đàn được chuyển lên" },
    message: { en: "A community moderator forwarded a report for Admin review.", vi: "Người kiểm duyệt cộng đồng đã chuyển một báo cáo cho Quản trị viên xem xét." },
  },
  "forum.report_forwarded": {
    title: { en: "Report forwarded", vi: "Báo cáo đã được chuyển tiếp" },
    message: { en: "Your report was forwarded for Admin review.", vi: "Báo cáo của bạn đã được chuyển cho Quản trị viên xem xét." },
  },
  "forum.report_reviewed": {
    title: { en: "Report reviewed", vi: "Báo cáo đã được xem xét" },
    message: REPORT_REVIEWED,
  },
  "forum.appeal_received": {
    title: { en: "Moderation appeal received", vi: "Đã nhận khiếu nại kiểm duyệt" },
    message: { en: "A forum moderation decision is awaiting appeal review.", vi: "Một quyết định kiểm duyệt diễn đàn đang chờ xem xét khiếu nại." },
  },
  "forum.appeal_reviewed": {
    title: { en: "Appeal reviewed", vi: "Khiếu nại đã được xem xét" },
    message: { en: "Your moderation appeal has been reviewed.", vi: "Khiếu nại kiểm duyệt của bạn đã được xem xét." },
  },
  "forum.copyright_received": {
    title: { en: "Copyright claim received", vi: "Đã nhận khiếu nại bản quyền" },
    message: { en: "A verified forum copyright claim is awaiting review.", vi: "Một khiếu nại bản quyền đã xác minh đang chờ xem xét." },
  },
  "forum.gap_discussion_created": {
    title: { en: "New community discussion linked to your candidate gap", vi: "Thảo luận cộng đồng mới gắn với khoảng trống của bạn" },
    message: { en: "A forum discussion was started for “{gap}”.", vi: "Một thảo luận đã được mở cho “{gap}”." },
  },
  "forum.reply_to_your_response": {
    title: { en: "New reply to your forum response", vi: "Có trả lời mới cho phản hồi của bạn" },
    message: { en: "A new response was added to “{title}”.", vi: "Có phản hồi mới trong “{title}”." },
  },
  "forum.citation_in_gap_discussion": {
    title: { en: "New citation in a linked gap discussion", vi: "Trích dẫn mới trong thảo luận về khoảng trống" },
    message: { en: "A new response was added to “{title}”.", vi: "Có phản hồi mới trong “{title}”." },
  },
  "forum.discussion_activity": {
    title: { en: "New activity in a forum discussion", vi: "Hoạt động mới trong thảo luận" },
    message: { en: "A new response was added to “{title}”.", vi: "Có phản hồi mới trong “{title}”." },
  },
  "forum.response_accepted": {
    title: { en: "Your response was accepted", vi: "Phản hồi của bạn đã được chấp nhận" },
    message: { en: "The question author accepted your response to “{title}”.", vi: "Người đặt câu hỏi đã chấp nhận phản hồi của bạn trong “{title}”." },
  },

  // Gaps and papers
  "gaps.report_failed": {
    title: { en: "Research gaps from your report were not created", vi: "Chưa tạo được khoảng trống nghiên cứu từ báo cáo" },
    message: { en: "Research gaps could not be created from this report. Please try again later.", vi: "Không thể tạo khoảng trống nghiên cứu từ báo cáo này. Vui lòng thử lại sau." },
  },
  "gaps.report_failed_sources_excluded": {
    title: { en: "Research gaps from your report were not created", vi: "Chưa tạo được khoảng trống nghiên cứu từ báo cáo" },
    message: {
      en: "Report sources are no longer included. Review the current project literature before proposing gaps",
      vi: "Các nguồn của báo cáo không còn thuộc dự án. Xem lại tài liệu hiện có của dự án trước khi đề xuất khoảng trống",
    },
  },
  "gaps.report_failed_reason": {
    title: { en: "Research gaps from your report were not created", vi: "Chưa tạo được khoảng trống nghiên cứu từ báo cáo" },
    message: { en: "{reason}", vi: "{reason}" },
  },
  "papers.submission_requested": {
    title: { en: "New paper submission request", vi: "Yêu cầu gửi bài báo mới" },
    message: { en: "{user} submitted “{title}”.", vi: "{user} đã gửi “{title}”." },
  },
  "submissions.revised": {
    title: { en: "Manuscript updated (v{revision})", vi: "Bản thảo đã được cập nhật (v{revision})" },
    message: { en: "The student submitted a new version of “{title}”.", vi: "Sinh viên đã nộp phiên bản mới cho bản thảo “{title}”." },
  },

  // Projects: contributions, mentoring, workspace
  "projects.contribution_update": {
    title: { en: "Contribution records update", vi: "Cập nhật ghi nhận đóng góp" },
    message: { en: "Something in Contribution records needs your review or confirmation.", vi: "Có nội dung cần xem hoặc xác nhận trong mục Ghi nhận đóng góp." },
  },
  "projects.contribution_allocation_update": {
    title: { en: "Contribution allocation update", vi: "Cập nhật phân bổ đóng góp" },
    message: { en: "Something in Contribution records needs your review or confirmation.", vi: "Có nội dung cần xem hoặc xác nhận trong mục Ghi nhận đóng góp." },
  },
  "projects.contribution_insufficient_info": {
    title: { en: "Contribution needs more information", vi: "Đóng góp cần bổ sung thông tin" },
    message: { en: "{actor} marked \"{subject}\" as insufficient information. Add supporting evidence or clarification.", vi: "{actor} báo \"Không đủ thông tin\" cho {subject}. Hãy bổ sung minh chứng hoặc giải thích." },
  },
  "projects.contribution_needs_changes": {
    title: { en: "Changes requested on contribution record", vi: "Yêu cầu chỉnh sửa bản khai đóng góp" },
    message: { en: "{actor} requested changes to {subject}.", vi: "{actor} yêu cầu chỉnh sửa {subject}." },
  },
  "projects.contribution_disputed": {
    title: { en: "Contribution record disputed", vi: "Có ý kiến không đồng ý về đóng góp" },
    message: { en: "{actor} submitted a disagreement on {subject}.", vi: "{actor} đã gửi phản đối cho {subject}." },
  },
  "projects.contribution_accepted": {
    title: { en: "Contribution confirmed", vi: "Đã xác nhận đóng góp" },
    message: { en: "{actor} confirmed {subject}.", vi: "{actor} đã xác nhận {subject}." },
  },
  "projects.contribution_submitted": {
    title: { en: "Contribution awaiting confirmation", vi: "Có bản khai đóng góp chờ xác nhận" },
    message: { en: "{actor} submitted {subject} for your review and confirmation.", vi: "{actor} đã gửi {subject} chờ bạn xem và xác nhận." },
  },
  "mentor.guidance_updated": {
    title: { en: "Research guidance update", vi: "Cập nhật hướng dẫn nghiên cứu" },
    message: { en: "A conversation or its resolution has been updated. Open the topic to view it.", vi: "Có trao đổi hoặc kết quả xử lý mới. Mở chủ đề để xem." },
  },
  "mentor.progress_submitted": {
    title: { en: "New research progress report", vi: "Báo cáo tiến độ mới" },
    message: { en: "The research team submitted a progress report for your review.", vi: "Nhóm nghiên cứu vừa gửi báo cáo tiến độ cần thầy/cô xem xét." },
  },
  "mentor.progress_reviewed": {
    title: { en: "Mentor reviewed your progress report", vi: "Cố vấn đã phản hồi báo cáo tiến độ" },
    message: { en: "Your mentor left feedback or acknowledged the progress report.", vi: "Cố vấn vừa góp ý hoặc xác nhận báo cáo tiến độ của nhóm." },
  },
  "mentor.resource_shared": {
    title: { en: "Shared resources", vi: "Tài liệu được chia sẻ" },
    message: { en: "Your team shared a paper or updated its access.", vi: "Nhóm đã chia sẻ hoặc cập nhật quyền một bài báo." },
  },
  "mentor.paper_feedback": {
    title: { en: "Paper feedback", vi: "Góp ý cho bài báo" },
    message: { en: "A shared paper has a new comment.", vi: "Có trao đổi mới tại bài báo được chia sẻ." },
  },
  "mentorship.offer_new": {
    title: { en: "New mentoring support offer", vi: "Có đề nghị hỗ trợ nhóm mới" },
    message: {
      en: "A lecturer offered to support your project. Open Academic Support to review their profile and message.",
      vi: "Một giảng viên vừa đề nghị hỗ trợ dự án của bạn. Mở mục Cố vấn để xem hồ sơ học thuật và lời nhắn.",
    },
  },
  "mentorship.offer_updated": {
    title: { en: "Mentoring support offer updated", vi: "Đề nghị hỗ trợ nhóm có cập nhật" },
    message: { en: "Open mentoring support offers to review the update.", vi: "Mở danh sách đề nghị hỗ trợ để xem trạng thái hoặc trao đổi mới." },
  },
  "mentorship.position_filled": { title: { en: "Mentor position assigned", vi: "Vị trí mentor đã có người nhận" }, message: MENTORSHIP_UPDATE },
  "mentorship.suggested": { title: { en: "Mentor suggested by your team", vi: "Thành viên đề xuất cố vấn" }, message: MENTORSHIP_UPDATE },
  "mentorship.suggestion_planned": { title: { en: "Suggested mentor added to recruitment plan", vi: "Đề xuất cố vấn được đưa vào kế hoạch mời" }, message: MENTORSHIP_UPDATE },
  "mentorship.suggestion_invited": { title: { en: "Official invitation sent to suggested mentor", vi: "Chủ dự án đã gửi lời mời chính thức" }, message: MENTORSHIP_UPDATE },
  "mentorship.suggestion_dismissed": { title: { en: "Mentor suggestion dismissed", vi: "Đề xuất cố vấn đã được bỏ qua" }, message: MENTORSHIP_UPDATE },
  "mentorship.request_received": {
    title: { en: "Mentorship invitation", vi: "Lời mời hướng dẫn" },
    message: { en: "You have a supervision invitation for {project} from {actor}.", vi: "Bạn có lời mời hướng dẫn dự án {project} từ {actor}." },
  },
  "mentorship.offer_received": { title: { en: "Mentorship proposal received", vi: "Đề nghị hướng dẫn mới" }, message: MENTORSHIP_UPDATE },
  "mentorship.request_accepted": { title: { en: "Mentorship invitation accepted", vi: "Đã chấp nhận lời mời hướng dẫn" }, message: MENTORSHIP_UPDATE },
  "mentorship.offer_accepted": { title: { en: "Mentorship proposal accepted", vi: "Đã chấp nhận đề nghị hướng dẫn" }, message: MENTORSHIP_UPDATE },
  "mentorship.request_declined": { title: { en: "Mentorship invitation declined", vi: "Đã từ chối lời mời hướng dẫn" }, message: MENTORSHIP_UPDATE },
  "mentorship.offer_declined": { title: { en: "Mentorship proposal declined", vi: "Đã từ chối đề nghị hướng dẫn" }, message: MENTORSHIP_UPDATE },
  "mentorship.info_requested": { title: { en: "New mentorship clarification", vi: "Có trao đổi làm rõ mới" }, message: MENTORSHIP_UPDATE },
  "mentorship.terms_changed": { title: { en: "Mentorship terms update proposed", vi: "Có đề xuất điều chỉnh điều kiện hướng dẫn" }, message: MENTORSHIP_UPDATE },
  "mentorship.cancelled": {
    title: { en: "Mentorship invitation withdrawn", vi: "Lời mời hướng dẫn đã được thu hồi" },
    message: {
      en: "{actor} withdrew the mentorship invitation for {project}. No response is required.",
      vi: "{actor} đã thu hồi lời mời hướng dẫn cho dự án {project}. Bạn không cần phản hồi thêm.",
    },
  },
  "mentorship.expired": { title: { en: "Mentorship request expired", vi: "Đề nghị hướng dẫn đã hết hạn" }, message: MENTORSHIP_UPDATE },
  "mentorship.ended": { title: { en: "Mentorship ended", vi: "Đã kết thúc hướng dẫn" }, message: MENTORSHIP_UPDATE },
  "mentorship.cancelled_eligibility": { title: { en: "Mentorship invitation withdrawn", vi: "Lời mời hướng dẫn đã được thu hồi" }, message: ELIGIBILITY_ENDED },
  "mentorship.ended_eligibility": { title: { en: "Mentorship ended", vi: "Đã kết thúc hướng dẫn" }, message: ELIGIBILITY_ENDED },
  "mentorship.suggested_detail": {
    title: { en: "Mentor suggested by your team", vi: "Thành viên đề xuất cố vấn" },
    message: { en: "{actor} suggested {mentor} as a mentor for {project}.", vi: "{actor} đã đề xuất {mentor} làm cố vấn cho dự án {project}." },
  },
  "mentorship.suggestion_planned_detail": {
    title: { en: "Suggested mentor added to recruitment plan", vi: "Đề xuất cố vấn được đưa vào kế hoạch mời" },
    message: {
      en: "The project owner added {mentor} (from your suggestion) to the recruitment plan for {project}. No invitation has been sent to the lecturer yet.",
      vi: "Chủ dự án đã thêm {mentor} (từ đề xuất của bạn) vào kế hoạch mời của dự án {project}. Giảng viên chưa nhận được lời mời chính thức.",
    },
  },
  "mentorship.suggestion_invited_detail": {
    title: { en: "Official invitation sent to suggested mentor", vi: "Chủ dự án đã gửi lời mời chính thức" },
    message: { en: "The project owner sent an official mentorship invitation to {mentor} for {project}.", vi: "Chủ dự án đã gửi lời mời chính thức đến {mentor} cho dự án {project}." },
  },
  "mentorship.suggestion_dismissed_detail": {
    title: { en: "Mentor suggestion dismissed", vi: "Đề xuất cố vấn đã được bỏ qua" },
    message: { en: "The project owner dismissed your mentor suggestion for {mentor} in {project}.", vi: "Chủ dự án đã bỏ qua đề xuất mời {mentor} cho dự án {project}." },
  },
  "mentorship.suggestion_dismissed_with_note": {
    title: { en: "Mentor suggestion dismissed", vi: "Đề xuất cố vấn đã được bỏ qua" },
    message: { en: "The project owner dismissed your mentor suggestion for {mentor} in {project}. Note: {note}", vi: "Chủ dự án đã bỏ qua đề xuất mời {mentor} cho dự án {project}. Ghi chú: {note}" },
  },
  "reports.ready": {
    title: { en: "Report ready", vi: "Báo cáo đã sẵn sàng" },
    message: { en: "Your AI report “{topic}” is ready to read.", vi: "Báo cáo AI “{topic}” của bạn đã sẵn sàng để đọc." },
  },
  "workspace.mentor_question": {
    title: { en: "Research question for your feedback", vi: "Câu hỏi nghiên cứu cần bạn góp ý" },
    message: { en: "A research team requested your feedback on a shared plan revision.", vi: "Một nhóm nghiên cứu cần bạn góp ý cho một phiên bản kế hoạch được chia sẻ." },
  },
  "workspace.gap_feedback": {
    title: { en: "Research feedback", vi: "Góp ý nghiên cứu" },
    message: { en: "A gap candidate has a new feedback request or comment.", vi: "Một khoảng trống đề xuất có yêu cầu góp ý hoặc bình luận mới." },
  },
  "workspace.plan_shared": {
    title: { en: "Research plan shared", vi: "Kế hoạch nghiên cứu được chia sẻ" },
    message: { en: "A research team shared a specific plan revision for your feedback.", vi: "Một nhóm nghiên cứu đã chia sẻ một phiên bản kế hoạch để bạn góp ý." },
  },
  "workspace.assignment": { title: WORKSPACE_UPDATE, message: { en: "A research task was assigned to you.", vi: "Bạn được giao một nhiệm vụ nghiên cứu." } },
  "workspace.reassignment": { title: WORKSPACE_UPDATE, message: { en: "A research task was reassigned. Review the task history.", vi: "Một nhiệm vụ nghiên cứu đã được giao lại. Xem lịch sử nhiệm vụ." } },
  "workspace.mention": { title: WORKSPACE_UPDATE, message: { en: "A teammate requested your response.", vi: "Một thành viên cần bạn phản hồi." } },
  "workspace.mentor_feedback": { title: WORKSPACE_UPDATE, message: { en: "New mentor feedback is ready in your workspace.", vi: "Có góp ý mới của cố vấn trong không gian làm việc." } },
  "workspace.task_blocked": { title: WORKSPACE_UPDATE, message: { en: "A research task needs help with a blocker.", vi: "Một nhiệm vụ nghiên cứu đang bị vướng và cần hỗ trợ." } },
  "workspace.task_unblocked": { title: WORKSPACE_UPDATE, message: { en: "A research task is ready to continue.", vi: "Một nhiệm vụ nghiên cứu đã có thể tiếp tục." } },
  "workspace.task_deadline": { title: WORKSPACE_UPDATE, message: { en: "A research task deadline changed.", vi: "Hạn của một nhiệm vụ nghiên cứu đã thay đổi." } },
  "workspace.milestone": { title: WORKSPACE_UPDATE, message: { en: "A project milestone changed. Review your upcoming work.", vi: "Một mốc dự án đã thay đổi. Xem lại các việc sắp tới." } },
  "mentor.chat_received": {
    title: { en: "New mentoring message", vi: "Tin nhắn hướng dẫn mới" },
    message: { en: "You have a new message in a mentoring conversation.", vi: "Bạn có tin nhắn mới trong cuộc trao đổi với cố vấn." },
  },
  "workspace.mentor_task_assigned": {
    title: { en: "Research workspace update", vi: "Cập nhật công việc nghiên cứu" },
    message: { en: "A mentor assigned a research task to a team member.", vi: "Cố vấn vừa giao công việc nghiên cứu cho một thành viên." },
  },
  "workspace.mentor_task_withdrawn": {
    title: { en: "Research workspace update", vi: "Cập nhật công việc nghiên cứu" },
    message: { en: "A mentor withdrew a research assignment.", vi: "Cố vấn đã thu hồi một công việc nghiên cứu." },
  },
  "workspace.mentor_task_requirements": {
    title: { en: "Research workspace update", vi: "Cập nhật công việc nghiên cứu" },
    message: { en: "The team updated a mentor assignment.", vi: "Nhóm đã cập nhật công việc hướng dẫn." },
  },
  "workspace.mentor_task_reassign_needed": {
    title: { en: "Research workspace update", vi: "Cập nhật công việc nghiên cứu" },
    message: { en: "A former team member has open mentor assignments to reassign.", vi: "Có công việc hướng dẫn cần phân công lại sau khi thành viên rời nhóm." },
  },
  "projects.paper_pdf_added": {
    title: { en: "A paper PDF is available", vi: "Đã có PDF toàn văn" },
    message: { en: "A teammate added a PDF for {paper}. Your review is unchanged.", vi: "Một thành viên đã bổ sung PDF cho bài {paper}. Bản đánh giá của bạn vẫn được lưu." },
  },
  "projects.moved_to_trash": {
    title: { en: "{project} moved to trash", vi: "Dự án {project} đã được chuyển vào thùng rác" },
    message: {
      en: "The project is retained for {days} days. Recorded contributions, reviews and mentoring history remain in your academic records.",
      vi: "Dự án được giữ trong {days} ngày. Các đóng góp, phản biện và lịch sử hướng dẫn vẫn được bảo toàn trong hồ sơ học thuật.",
    },
  },
  "projects.member_removed": {
    title: { en: "Project access ended for {project}", vi: "Quyền truy cập dự án {project} đã kết thúc" },
    message: { en: "Your prior contributions are preserved in your records.", vi: "Các đóng góp trước đây vẫn được lưu trong hồ sơ của bạn." },
  },
  "projects.member_left": {
    title: { en: "{member} left {project}", vi: "{member} đã rời dự án {project}" },
    message: { en: "Their prior contributions are preserved.", vi: "Các đóng góp trước đây của thành viên vẫn được lưu." },
  },
  "projects.member_left_with_tasks": {
    title: { en: "{member} left {project}", vi: "{member} đã rời dự án {project}" },
    message: { en: "Their prior contributions are preserved. Work items to reassign: {count}.", vi: "Các đóng góp trước đây vẫn được lưu. Số công việc cần giao lại: {count}." },
  },
  "projects.research_closed": {
    title: { en: "Research project closed", vi: "Dự án nghiên cứu đã kết thúc" },
    message: { en: "{project} has been marked {status} ({outcome}). Contribution records are preserved.", vi: "Dự án {project} đã chuyển sang trạng thái {status} ({outcome}). Hồ sơ đóng góp vẫn được lưu." },
  },
  "mentorship.project_closed_slot_released": {
    title: { en: "Mentored project closed", vi: "Dự án hướng dẫn đã kết thúc" },
    message: { en: "{project} has been marked {status}. Your mentoring slot has been released and your feedback history is preserved.", vi: "Dự án {project} đã chuyển sang trạng thái {status}. Suất hướng dẫn của bạn đã được giải phóng và toàn bộ lịch sử góp ý vẫn được lưu." },
  },
  "projects.integrity_response_requested": {
    title: { en: "Response requested for research integrity case", vi: "Yêu cầu phản hồi về liêm chính nghiên cứu" },
    message: { en: "An administrator requested your response on {caseTitle}.", vi: "Quản trị viên yêu cầu bạn phản hồi về hồ sơ {caseTitle}." },
  },
  "projects.integrity_sanction_recorded": {
    title: { en: "Research integrity decision recorded", vi: "Đã ghi nhận quyết định về liêm chính" },
    message: { en: "A decision ({decision}) has been recorded for {caseTitle}. You can submit an appeal with supporting evidence.", vi: "Quyết định ({decision}) đã được ghi nhận cho hồ sơ {caseTitle}. Bạn có thể gửi khiếu nại kèm minh chứng." },
  },
  "projects.integrity_case_resolved": {
    title: { en: "Research integrity case resolved", vi: "Đã xử lý hồ sơ liêm chính nghiên cứu" },
    message: { en: "Case {caseTitle} has been concluded ({decision}).", vi: "Hồ sơ {caseTitle} đã có kết luận ({decision})." },
  },
  "projects.integrity_appeal_decided": {
    title: { en: "Integrity appeal decision recorded", vi: "Đã ghi nhận quyết định khiếu nại" },
    message: { en: "Your appeal for {caseTitle} was {decision}.", vi: "Khiếu nại của bạn về hồ sơ {caseTitle} đã có kết quả ({decision})." },
  },
  "projects.publication_attempt_created": {
    title: { en: "Submission recorded", vi: "Đã ghi nhận lần nộp bài" },
    message: { en: "{actor} recorded a submission to {venue} for {project}. Status: {status}.{doi}", vi: "{actor} đã ghi nhận lần nộp tại {venue} cho dự án {project}. Trạng thái: {status}.{doi}" },
  },
  "projects.publication_attempt_updated": {
    title: { en: "Submission updated", vi: "Đã cập nhật lần nộp bài" },
    message: { en: "{actor} updated the submission to {venue} for {project}. Status: {status}.{doi}", vi: "{actor} đã cập nhật lần nộp tại {venue} cho dự án {project}. Trạng thái: {status}.{doi}" },
  },
  "mentor.publication_status_updated": {
    title: { en: "Publication progress updated", vi: "Đã cập nhật tiến độ công bố" },
    message: { en: "The submission to {venue} for {project} is now marked {status}.{doi}", vi: "Lần nộp tại {venue} của dự án {project} có trạng thái {status}.{doi}" },
  },
  "projects.publication_recorded": {
    title: { en: "Publication recorded for research project", vi: "Đã ghi nhận công bố của dự án" },
    message: { en: "A publication record at {venue} was added for {project}.", vi: "Thông tin công bố tại {venue} đã được thêm vào dự án {project}." },
  },
  "projects.invitation": {
    title: { en: "Project invitation", vi: "Lời mời tham gia dự án" },
    message: { en: "You have a project invitation. Open your invitations to review and respond.", vi: "Bạn có lời mời tham gia dự án. Mở danh sách lời mời để xem và trả lời." },
  },
  "projects.invitation_verify_email": {
    title: { en: "Verify email to view your invitation", vi: "Xác minh email để nhận lời mời" },
    message: { en: "You have a project invitation. Verify your email to view and respond to it.", vi: "Bạn có lời mời tham gia dự án. Xác minh email để xem và trả lời lời mời." },
  },
  "projects.team_message": {
    title: { en: "New project team message", vi: "Tin nhắn mới trong nhóm dự án" },
    message: { en: "A member sent a message in your project.", vi: "Một thành viên đã gửi tin nhắn trong dự án của bạn." },
  },

  // Screening
  "screening.review_assigned": {
    title: { en: "A paper is waiting for your review", vi: "Bài báo đang chờ bạn đánh giá" },
    message: { en: "You were assigned an independent review in the project library.", vi: "Bạn được phân công đánh giá độc lập trong thư viện dự án." },
  },
  "screening.review_submitted": {
    title: { en: "Paper review submitted", vi: "Đã nhận phiếu đánh giá bài báo" },
    message: { en: "Round {round} has received {submitted}/{required} reviews for “{title}”.", vi: "Vòng {round} đã nhận {submitted}/{required} phiếu đánh giá cho bài “{title}”." },
  },
  "screening.peer_updated": {
    title: { en: "The other reviewer updated their review", vi: "Reviewer còn lại đã cập nhật đánh giá" },
    message: { en: "Open the paper to see the new review and its grounds in the discussion.", vi: "Mở bài báo để xem đánh giá mới và căn cứ trong cuộc thảo luận." },
  },
  "screening.closure_proposed": {
    title: { en: "A proposal to close the review needs your confirmation", vi: "Có đề nghị kết thúc đánh giá cần bạn xác nhận" },
    message: { en: "Read why consensus was not reached. You can agree to close or keep discussing.", vi: "Đọc lý do chưa đạt đồng thuận. Bạn có thể đồng ý kết thúc hoặc tiếp tục thảo luận." },
  },
  "screening.discussion_message": {
    title: { en: "{sender} sent a new message", vi: "{sender} đã gửi trao đổi mới" },
    message: { en: "Open the discussion about “{paper}” to read and reply.", vi: "Mở trao đổi về bài “{paper}” để xem và phản hồi." },
  },
  "screening.claim_expired": {
    title: { en: "Review slot returned to the queue", vi: "Suất đánh giá đã trả về hàng đợi" },
    message: { en: "The {hours}-hour grace period expired. Another reviewer can now claim the paper.", vi: "Thời gian gia hạn {hours} giờ đã hết. Thành viên khác có thể nhận đánh giá bài báo." },
  },
  "screening.rescreen_proposed": {
    title: { en: "Reviewer proposed a new screening round", vi: "Người đánh giá đề xuất mở vòng sàng lọc mới" },
    message: { en: "{reason}", vi: "{reason}" },
  },
  "screening.rescreen_declined": {
    title: { en: "Rescreening proposal declined", vi: "Đề xuất đánh giá lại đã bị từ chối" },
    message: { en: "The current screening result remains in effect.", vi: "Kết quả sàng lọc hiện tại vẫn được giữ nguyên." },
  },
  "screening.rescreen_approved": {
    title: { en: "Rescreening proposal approved", vi: "Đề xuất đánh giá lại đã được chấp thuận" },
    message: { en: "The team can now start the new screening round.", vi: "Nhóm có thể bắt đầu vòng sàng lọc mới." },
  },
  "screening.rescreen_declined_with_note": {
    title: { en: "Rescreening proposal declined", vi: "Đề xuất đánh giá lại đã bị từ chối" },
    message: { en: "{note}", vi: "{note}" },
  },
  "screening.rescreen_approved_with_note": {
    title: { en: "Rescreening proposal approved", vi: "Đề xuất đánh giá lại đã được chấp thuận" },
    message: { en: "{note}", vi: "{note}" },
  },
  "screening.adjudication_assigned": {
    title: { en: "You were assigned to adjudicate a paper", vi: "Được giao phân xử bài báo" },
    message: { en: "Review the shared screening packet and record a conclusion against the criteria.", vi: "Xem gói sàng lọc được chia sẻ và ghi kết luận theo tiêu chí." },
  },
  "screening.decision_proposed": {
    title: { en: "A shared decision proposal needs your response", vi: "Có đề xuất quyết định chung cần phản hồi" },
    message: { en: "Read the conclusion and reasons in the project library, then confirm or keep discussing.", vi: "Đọc kết luận và lý do trong thư viện dự án, rồi xác nhận hoặc tiếp tục thảo luận." },
  },
  "screening.clarification_requested": {
    title: { en: "A reviewer asked for more information about a paper", vi: "Reviewer yêu cầu làm rõ thêm thông tin cho bài báo" },
    message: { en: "{reason}", vi: "{reason}" },
  },
  "screening.consensus_required": { title: { en: "The two reviewers disagree", vi: "Hai Reviewer chưa thống nhất đánh giá" }, message: SCREENING_OPEN },
  "screening.consensus_final": { title: { en: "The reviewers' agreed result was recorded", vi: "Đã ghi kết quả thống nhất của hai reviewer" }, message: SCREENING_OPEN },
  "screening.discussion_deadline": { title: { en: "The review discussion is about to close", vi: "Sắp hết hạn thảo luận đánh giá" }, message: SCREENING_OPEN },
  "screening.mutual_closure": { title: { en: "Both reviewers confirmed there is no consensus", vi: "Hai reviewer đã xác nhận không đạt đồng thuận" }, message: SCREENING_OPEN },
  "screening.closure_declined": { title: { en: "The closure proposal was declined; keep discussing", vi: "Đề nghị kết thúc bị từ chối; tiếp tục thảo luận" }, message: SCREENING_OPEN },
  "screening.disclosure": { title: { en: "Both reviews are complete; see the comparison", vi: "Hai phiếu đã hoàn tất, xem kết quả đối chiếu" }, message: SCREENING_OPEN },
  "screening.single_included": { title: { en: "Paper selected (single reviewer)", vi: "Bài báo đã được chọn (đánh giá đơn lẻ 1 reviewer)" }, message: SCREENING_OPEN },
  "screening.single_excluded": { title: { en: "Paper excluded (single reviewer)", vi: "Bài báo đã được loại (đánh giá đơn lẻ 1 reviewer)" }, message: SCREENING_OPEN },
  "screening.included": { title: { en: "Paper included", vi: "Bài báo đã được chấp nhận" }, message: SCREENING_OPEN },
  "screening.excluded": { title: { en: "Paper excluded by both reviews", vi: "Bài báo đã được loại theo hai phiếu đánh giá" }, message: SCREENING_OPEN },
  "screening.consensus_rejected": { title: { en: "The shared result proposal needs more discussion", vi: "Đề xuất kết quả chung cần thảo luận tiếp" }, message: SCREENING_OPEN },
  "screening.adjudication_completed": { title: { en: "An adjudication decision was made", vi: "Đã có quyết định phân xử" }, message: SCREENING_OPEN },
  "screening.information_requested": { title: { en: "More information is needed for the paper you proposed", vi: "Cần thêm thông tin cho bài bạn đề xuất" }, message: SCREENING_OPEN },
  "screening.consensus_confirmed": { title: { en: "The shared result was confirmed", vi: "Đã xác nhận kết quả chung" }, message: SCREENING_OPEN },
  "screening.review_reopened": { title: { en: "A review was reopened", vi: "Một phiếu đánh giá đã được mở lại" }, message: SCREENING_OPEN },
  "screening.discussion_extended": { title: { en: "The discussion deadline was extended by {hours} hours", vi: "Thời hạn thảo luận được gia hạn thêm {hours} giờ" }, message: SCREENING_OPEN },
  "screening.round_closed": { title: { en: "The review was closed without consensus", vi: "Quy trình đánh giá đã đóng do không đạt đồng thuận" }, message: SCREENING_OPEN },
  "screening.round_reopened": { title: { en: "A new review round for the paper is waiting", vi: "Có vòng đánh giá lại bài báo cần thực hiện" }, message: SCREENING_OPEN },
  "screening.auto_upgraded_team": {
    title: { en: "Screening upgraded to two independent reviewers", vi: "Quy trình sàng lọc tự động nâng lên 2 người đánh giá độc lập" },
    message: {
      en: "Your team now has {count} eligible reviewers. Screening automatically upgraded to two independent reviewers for new rounds.",
      vi: "Nhóm hiện có {count} thành viên đủ điều kiện sàng lọc. Hệ thống đã tự chuyển quy trình sàng lọc sang chế độ 2 người đánh giá độc lập cho các vòng mới.",
    },
  },
  "screening.auto_upgraded_team_with_rounds": {
    title: { en: "Screening upgraded to two independent reviewers", vi: "Quy trình sàng lọc tự động nâng lên 2 người đánh giá độc lập" },
    message: {
      en: "Your team now has {count} eligible reviewers. Screening upgraded to two independent reviewers and updated {updated} unclaimed papers.",
      vi: "Nhóm hiện có {count} thành viên đủ điều kiện sàng lọc. Hệ thống đã tự chuyển sang chế độ 2 người đánh giá độc lập và cập nhật {updated} bài chưa có người nhận.",
    },
  },

  // Reviews
  "reviews.request_closed": {
    title: { en: "Review request closed", vi: "Yêu cầu phản biện đã đóng" },
    message: {
      en: "Formal review is no longer available. Invite a replacement reviewer; the manuscript and review history are preserved.",
      vi: "Quyền phản biện chính thức hiện không còn khả dụng. Nhóm có thể mời người thay thế; bản thảo và lịch sử phản biện được giữ nguyên.",
    },
  },
  "reviews.assignment_closed": {
    title: { en: "Review assignment closed", vi: "Phân công phản biện đã đóng" },
    message: {
      en: "Formal review is no longer available. Invite a replacement reviewer; manuscript history is preserved.",
      vi: "Quyền phản biện chính thức hiện không còn khả dụng. Hãy mời người phản biện thay thế; lịch sử bản thảo được giữ nguyên.",
    },
  },
  "reviews.external_invitation": {
    title: { en: "External academic review invitation", vi: "Lời mời phản biện học thuật bên ngoài" },
    message: { en: "{actor} invited you to review “{title}”.", vi: "{actor} mời bạn phản biện “{title}”." },
  },
  "reviews.requested": {
    title: { en: "New academic review request", vi: "Yêu cầu phản biện học thuật mới" },
    message: { en: "{actor} invited you to review “{title}”.", vi: "{actor} mời bạn phản biện “{title}”." },
  },
  "reviews.request_accepted": {
    title: { en: "Review request accepted", vi: "Yêu cầu phản biện đã được chấp nhận" },
    message: { en: "{actor} accepted your academic review request.", vi: "{actor} đã chấp nhận yêu cầu phản biện của bạn." },
  },
  "reviews.external_invitation_accepted": {
    title: { en: "External review invitation accepted", vi: "Lời mời phản biện bên ngoài đã được chấp nhận" },
    message: { en: "{actor} accepted your academic review invitation.", vi: "{actor} đã chấp nhận lời mời phản biện của bạn." },
  },
  "reviews.reviewer_withdrew": {
    title: { en: "Reviewer withdrew", vi: "Người phản biện đã rút lui" },
    message: { en: "{actor} withdrew from the review. You can invite another reviewer.", vi: "{actor} đã rút khỏi phản biện. Bạn có thể mời người phản biện khác." },
  },
  "reviews.request_declined": {
    title: { en: "Review request declined", vi: "Yêu cầu phản biện bị từ chối" },
    message: { en: "{actor} declined the review request.", vi: "{actor} đã từ chối yêu cầu phản biện." },
  },
  "reviews.request_cancelled": {
    title: { en: "Review request cancelled", vi: "Yêu cầu phản biện đã bị huỷ" },
    message: { en: "{actor} cancelled the review request.", vi: "{actor} đã huỷ yêu cầu phản biện." },
  },
  "reviews.revision_resubmitted": {
    title: { en: "Revision resubmitted", vi: "Bản chỉnh sửa đã được nộp lại" },
    message: { en: "A revised version of the assigned artifact is ready for review.", vi: "Phiên bản chỉnh sửa của tài liệu được giao đã sẵn sàng để phản biện." },
  },
  "reviews.revision_accepted": {
    title: { en: "Revision change accepted", vi: "Thay đổi trong bản chỉnh sửa được chấp nhận" },
    message: { en: "Your mentor has verified a response. Open the review history to see the decision.", vi: "Cố vấn đã kiểm tra một phản hồi. Mở lịch sử phản biện để xem quyết định." },
  },
  "reviews.revision_reopened": {
    title: { en: "Revision issue reopened", vi: "Vấn đề cần chỉnh sửa được mở lại" },
    message: { en: "Your mentor has verified a response. Open the review history to see the decision.", vi: "Cố vấn đã kiểm tra một phản hồi. Mở lịch sử phản biện để xem quyết định." },
  },
  "reviews.template_changed": {
    title: { en: "Evaluation template updated for next round", vi: "Mẫu đánh giá được cập nhật cho vòng sau" },
    message: { en: "Your reviewer updated the evaluation template for “{title}” to “{template}”.", vi: "Người phản biện đã đổi mẫu đánh giá cho “{title}” thành “{template}”." },
  },
  "reviews.template_removed": {
    title: { en: "Review format updated for next round", vi: "Đã cập nhật hình thức phản hồi cho vòng sau" },
    message: { en: "Your reviewer selected free-form feedback for the next round of “{title}”.", vi: "Người phản biện chọn góp ý tự do cho vòng sau của “{title}”." },
  },
  "reviews.feedback_sent": {
    title: { en: "Manuscript feedback sent", vi: "Đã gửi góp ý bản thảo" },
    message: { en: "Feedback for “{title}” is ready.", vi: "Nhóm có thể xem góp ý cho “{title}”." },
  },
  "reviews.mentor_review_requested": {
    title: { en: "New mentor manuscript review", vi: "Yêu cầu cố vấn góp ý bản thảo" },
    message: { en: "Your team requested feedback on “{title}” (v{revision}).", vi: "Nhóm cần bạn góp ý cho “{title}” (v{revision})." },
  },
  "reviews.submitted": {
    title: { en: "Academic review submitted", vi: "Đã gửi phản biện học thuật" },
    message: { en: "Feedback for “{title}” is ready.", vi: "Góp ý cho “{title}” đã sẵn sàng." },
  },

  // Trends
  "trends.verdict_changed": {
    title: { en: "Trend changed: {topic}", vi: "Xu hướng thay đổi: {topic}" },
    message: { en: "“{topic}” is now {verdict} (was {previous}).", vi: "“{topic}” hiện {verdict} (trước đó {previous})." },
  },

  // Manuscripts
  "manuscript.review_reminder": {
    title: { en: "Review manuscript attribution", vi: "Xem lại ghi nhận tác giả" },
    message: { en: "Please review the declaration and confirm or explain any concerns. Silence does not count as approval.", vi: "Hãy xem khai báo và xác nhận hoặc nêu điều bạn còn băn khoăn. Việc chưa trả lời không được tính là đồng ý." },
  },
  "manuscript.attribution_amended_reason": {
    title: { en: "Manuscript attribution amended (#{version})", vi: "Đã cập nhật khai báo tác giả (#{version})" },
    message: { en: "Attribution declaration #{version} was updated ({reason}). Previous confirmations were reset. Please review and confirm again.", vi: "Khai báo tác giả lần {version} đã thay đổi ({reason}). Các xác nhận cũ đã được đặt lại. Vui lòng xem và xác nhận lại." },
  },
  "manuscript.unlisted_initial": {
    title: { en: "Manuscript authorship declared (you are not listed)", vi: "Bạn chưa có tên trong khai báo tác giả" },
    message: { en: "You are not listed as an author or acknowledged contributor. Review the declaration and raise a concern if your contribution was omitted.", vi: "Bạn chưa được ghi tên là tác giả hoặc người được cảm ơn. Hãy xem khai báo và phản hồi nếu nhóm bỏ sót đóng góp của bạn." },
  },
  "manuscript.unlisted_amended": {
    title: { en: "Manuscript authorship updated (#{version} — you are not listed)", vi: "Bạn chưa có tên trong khai báo tác giả lần {version}" },
    message: { en: "You are not listed as an author or acknowledged contributor. Review the declaration and raise a concern if your contribution was omitted.", vi: "Bạn chưa được ghi tên là tác giả hoặc người được cảm ơn. Hãy xem khai báo và phản hồi nếu nhóm bỏ sót đóng góp của bạn." },
  },
  "manuscript.feedback_review": {
    title: { en: "Manuscript attribution updated (#{version})", vi: "Đã cập nhật khai báo tác giả (#{version})" },
    message: { en: "The project owner updated declaration #{version} to address your feedback. Please review and confirm.", vi: "Trưởng nhóm đã cập nhật khai báo lần {version} theo phản hồi của bạn. Hãy xem lại và xác nhận." },
  },
  "manuscript.feedback_review_reason": {
    title: { en: "Manuscript attribution updated (#{version})", vi: "Đã cập nhật khai báo tác giả (#{version})" },
    message: { en: "The project owner updated declaration #{version} ({reason}). Please review whether your feedback was addressed.", vi: "Trưởng nhóm đã cập nhật khai báo lần {version} ({reason}). Hãy kiểm tra xem phản hồi của bạn đã được giải quyết chưa." },
  },
  "manuscript.owner_reminder": {
    title: { en: "Reminder: confirm manuscript authorship (#{version})", vi: "Nhắc xác nhận tác giả bản thảo (#{version})" },
    message: { en: "The project owner sent reminder #{number} asking you to review and confirm your authorship on this manuscript snapshot.", vi: "Trưởng nhóm gửi lời nhắc lần {number}. Hãy xem và xác nhận phần ghi nhận tác giả của bạn trên bản thảo này." },
  },
  "manuscript.owner_reply": {
    title: { en: "Clarification reply on manuscript attribution (#{version})", vi: "Phản hồi về khai báo tác giả (#{version})" },
    message: { en: "The project owner replied to your feedback. Review the response and confirm only if resolved.", vi: "Trưởng nhóm đã trả lời phản hồi của bạn. Hãy đọc và chỉ xác nhận khi vấn đề đã được giải quyết." },
  },
  "manuscript.advisor_reply": {
    title: { en: "Clarification reply on manuscript attribution (#{version})", vi: "Phản hồi về khai báo tác giả (#{version})" },
    message: { en: "An advisor replied to your feedback. Review the response and confirm only if resolved.", vi: "Giảng viên hướng dẫn đã trả lời phản hồi của bạn. Hãy đọc và chỉ xác nhận khi vấn đề đã được giải quyết." },
  },
  "manuscript.attribution_review": {
    title: { en: "Review manuscript attribution", vi: "Xem lại ghi nhận tác giả của bản thảo" },
    message: { en: "A saved manuscript version needs your individual attribution review.", vi: "Một phiên bản bản thảo đã lưu cần bạn xem lại phần ghi nhận của mình." },
  },
  "manuscript.attribution_amended": {
    title: { en: "Manuscript attribution amended (#{version})", vi: "Đã cập nhật khai báo tác giả (#{version})" },
    message: { en: "Please review and confirm the updated declaration. The reason is available in the project.", vi: "Vui lòng xem lại và xác nhận khai báo đã cập nhật. Lý do được ghi trong dự án." },
  },
  "manuscript.attribution_unlisted": {
    title: { en: "Review the manuscript authorship declaration", vi: "Xem khai báo tác giả của bản thảo" },
    message: { en: "You are not listed in this declaration. Ask for clarification if a contribution is missing.", vi: "Bạn chưa có tên trong khai báo này. Hãy yêu cầu làm rõ nếu có đóng góp bị bỏ sót." },
  },
  "manuscript.attribution_response": {
    title: { en: "Manuscript attribution updated", vi: "Ghi nhận tác giả đã được cập nhật" },
    message: { en: "A participant responded to the saved attribution declaration.", vi: "Một người tham gia đã phản hồi bản khai ghi nhận tác giả." },
  },
  "manuscript.integrity_declaration": {
    title: { en: "Review a manuscript declaration", vi: "Xem lại bản cam kết của bản thảo" },
    message: { en: "A snapshot-specific declaration requires your own review and acknowledgment.", vi: "Một bản cam kết cho phiên bản này cần chính bạn xem và xác nhận." },
  },
  "manuscript.suggestion_accepted": {
    title: { en: "Manuscript suggestion reviewed", vi: "Đề xuất chỉnh sửa bản thảo đã được xem xét" },
    message: { en: "Your proposed manuscript edit was accepted.", vi: "Đề xuất chỉnh sửa bản thảo của bạn đã được chấp nhận." },
  },
  "manuscript.suggestion_declined": {
    title: { en: "Manuscript suggestion reviewed", vi: "Đề xuất chỉnh sửa bản thảo đã được xem xét" },
    message: { en: "Your proposed manuscript edit was declined.", vi: "Đề xuất chỉnh sửa bản thảo của bạn không được chấp nhận." },
  },
  "manuscript.unverified_export": {
    title: { en: "Unverified manuscript source exported", vi: "Đã xuất mã nguồn bản thảo chưa xác minh" },
    message: {
      en: '{actor} exported LaTeX source for "{manuscript}" (v{version}) before co-author verification was completed.',
      vi: '{actor} đã xuất mã nguồn LaTeX của "{manuscript}" (v{version}) trước khi hoàn tất xác nhận đồng tác giả.',
    },
  },
  "manuscript.feedback_requested": {
    title: { en: "Manuscript feedback requested", vi: "Yêu cầu góp ý bản thảo" },
    message: { en: "A research team shared an immutable manuscript version for your feedback.", vi: "Một nhóm nghiên cứu đã chia sẻ một phiên bản bản thảo cố định để bạn góp ý." },
  },
  "admin.ops_alert": {
    title: { en: "{severity} alert: {alert}", vi: "{severity}: {alert}" },
    message: {
      en: "Measured value: {value}. Open the admin dashboard or ask the operations assistant for the cause and the first step.",
      vi: "Giá trị đo được: {value}. Mở bảng điều khiển quản trị hoặc hỏi trợ lý vận hành để biết nguyên nhân và bước xử lý đầu tiên.",
    },
  },
  "admin.ops_resolved": {
    title: { en: "Resolved: {alert}", vi: "Đã hết: {alert}" },
    message: { en: "This critical alert is no longer active.", vi: "Cảnh báo nghiêm trọng này không còn xuất hiện." },
  },
  "admin.ops_digest": {
    title: { en: "Daily operations digest: {status}", vi: "Báo cáo vận hành hằng ngày: {status}" },
    message: {
      en: "{critical} critical and {warning} warning alerts · workers alive {alive}/{expected} · last 24h: {restarts} worker restarts, {failed} failed AI tasks, {signups} new users.",
      vi: "{critical} cảnh báo nghiêm trọng và {warning} cảnh báo · worker đang chạy {alive}/{expected} · 24 giờ qua: {restarts} lần worker khởi động lại, {failed} tác vụ AI lỗi, {signups} người dùng mới.",
    },
  },
} as const satisfies Record<string, CatalogEntry>;

export const NOTIFICATION_MESSAGES: Readonly<Record<NotificationMessageKey, CatalogEntry>> = CATALOG;
export type NotificationMessageKey = keyof typeof CATALOG;

/** `{a} and {b}` → "a" | "b". */
type Placeholders<S extends string> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Placeholders<Rest> : never;
type EntryText<K extends NotificationMessageKey> = (typeof CATALOG)[K]["title"]["en"] | (typeof CATALOG)[K]["message"]["en"];
export type NotificationParamValue = string | number | { label: NotificationLabelKey };
export type NotificationParams<K extends NotificationMessageKey> = { [P in Placeholders<EntryText<K>>]: NotificationParamValue };

/** The fields a notification row stores: key, params and the English text kept as the fallback. */
export interface NotificationTextFields {
  messageKey: NotificationMessageKey;
  messageParams: Record<string, NotificationParamValue> | undefined;
  title: string;
  message: string;
}

export function isNotificationMessageKey(value: unknown): value is NotificationMessageKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CATALOG, value);
}
function isLabelKey(value: unknown): value is NotificationLabelKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(NOTIFICATION_LABELS, value);
}

/**
 * Fills `{name}` placeholders in one pass over the template, so braces inside a
 * param (a paper titled "{x}") are inserted literally and never expanded again.
 * Returns null when a placeholder has no usable param.
 */
function fill(template: string, params: Record<string, unknown>, locale: NotificationLocale): string | null {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = Object.prototype.hasOwnProperty.call(params, name) ? params[name] : undefined;
    if (typeof value === "string") return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (value && typeof value === "object" && !Array.isArray(value) && isLabelKey((value as { label?: unknown }).label)) {
      return NOTIFICATION_LABELS[(value as { label: NotificationLabelKey }).label][locale];
    }
    missing = true;
    return "";
  });
  // An optional trailing param (an empty note) leaves no stray line break or space.
  return missing ? null : text.trim();
}

/** A sentence that opens with a label ("{kind} verification approved") starts with a capital letter. */
function sentenceCase(text: string, template: string, params: Record<string, unknown>): string {
  const first = /^\{(\w+)\}/.exec(template)?.[1];
  const value = first ? params[first] : undefined;
  const opensWithLabel = !!value && typeof value === "object" && !Array.isArray(value) && "label" in value;
  return opensWithLabel && text ? text.charAt(0).toLocaleUpperCase("vi") + text.slice(1) : text;
}

function render(key: NotificationMessageKey, params: Record<string, unknown>, locale: NotificationLocale): { title: string; message: string } | null {
  const entry = CATALOG[key] as CatalogEntry;
  const title = fill(entry.title[locale], params, locale);
  const message = fill(entry.message[locale], params, locale);
  if (title === null || message === null) return null;
  return { title: sentenceCase(title, entry.title[locale], params), message: sentenceCase(message, entry.message[locale], params) };
}

/** The text of [key] in [locale], or null when a param is missing. For text outside the list, such as an email subject. */
export function renderMessage(key: NotificationMessageKey, params: Record<string, NotificationParamValue>, locale: NotificationLocale): { title: string; message: string } | null {
  return render(key, params, locale);
}

/** Builds the stored fields for a new notification. Throws if a param is missing, so a bad call site fails loudly. */
export function notificationText<K extends NotificationMessageKey>(key: K, ...[params]: keyof NotificationParams<K> extends never ? [params?: Record<string, never>] : [params: NotificationParams<K>]): NotificationTextFields {
  const values = (params ?? {}) as Record<string, NotificationParamValue>;
  const english = render(key, values, "en");
  if (!english) throw new Error(`Notification "${key}" is missing a param`);
  return { messageKey: key, messageParams: Object.keys(values).length ? values : undefined, ...english };
}

/**
 * The text of a stored notification in [locale]. Rows without a key, with a key
 * this build no longer knows, or with params that do not fit the template show
 * their stored text instead; a raw `{placeholder}` is never shown.
 */
export function renderNotification(row: { title: string; message: string; messageKey?: string | null; messageParams?: unknown }, locale: NotificationLocale): { title: string; message: string } {
  if (!isNotificationMessageKey(row.messageKey)) return { title: row.title, message: row.message };
  const params = row.messageParams === null || row.messageParams === undefined ? {} : row.messageParams;
  if (typeof params !== "object" || Array.isArray(params)) return { title: row.title, message: row.message };
  return render(row.messageKey, params as Record<string, unknown>, locale) ?? { title: row.title, message: row.message };
}

export function parseNotificationLocale(value: unknown): NotificationLocale {
  return value === "vi" ? "vi" : "en";
}
