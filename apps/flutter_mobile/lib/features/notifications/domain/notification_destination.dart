import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';

/// Where a notification leads, as a web path: a port of the web
/// `getNotificationDestination` (notification-destination.ts) with the same
/// rules in the same order, so a notification opens the same thing on the
/// phone as on the web. Null when it leads nowhere.
String? notificationDestination(AppNotification n, {required bool isAdmin}) {
  String e(String value) => Uri.encodeComponent(value);
  String query(Map<String, String> params) =>
      Uri(queryParameters: params).query;
  final type = n.type ?? '';
  final kind = n.targetKind;
  final target = _present(n.targetId);
  final paper = _present(n.paperId);

  if (type == 'PROJECT_MEMBER_REMOVED' ||
      type == 'MENTOR_ACCESS_REVOKED' ||
      type == 'MENTOR_SHARE_REVOKED' ||
      type.startsWith('INTEGRITY_CASE_') ||
      kind == 'project_contribution_history') {
    return '/academics/contributions';
  }
  if (type == 'PROJECT_MEMBER_LEFT' && target != null) {
    return '/projects/${e(target)}?tab=tasks&assignee=unassigned';
  }
  if (type.startsWith('ORCID_RECOVERY_')) {
    if (type == 'ORCID_RECOVERY_REVIEW_REQUIRED' && isAdmin) {
      return '/admin/orcid-recovery';
    }
    final recovery = _present(n.orcidRecoveryRequestId);
    return '/profile?tab=academic${recovery != null ? '&orcidRecovery=${e(recovery)}' : '&orcidRecovery=all'}';
  }
  if (type.startsWith('MENTOR_ROLE_') && kind == 'project' && target != null) {
    return '/projects/${e(target)}?tab=support';
  }
  final manuscript = _present(n.manuscriptId);
  final snapshot = _present(n.manuscriptSnapshotId);
  if (type.startsWith('MANUSCRIPT_ATTRIBUTION_') &&
      target != null &&
      manuscript != null &&
      snapshot != null) {
    return '/projects/${e(target)}/manuscripts/${e(manuscript)}/attribution/${e(snapshot)}';
  }
  final integrity = _present(n.integrityRecordId);
  if (type == 'MANUSCRIPT_INTEGRITY_DECLARATION' &&
      target != null &&
      manuscript != null &&
      snapshot != null &&
      integrity != null) {
    return '/projects/${e(target)}/manuscripts/${e(manuscript)}/integrity?snapshot=${e(snapshot)}&declaration=${e(integrity)}';
  }
  final round = _present(n.screeningRoundId);
  if ((type == 'SCREENING_DISCUSSION_MESSAGE' ||
          type == 'SCREENING_REVIEW_SUBMITTED') &&
      kind == 'project' &&
      target != null &&
      paper != null &&
      round != null) {
    final section = type == 'SCREENING_REVIEW_SUBMITTED'
        ? 'history'
        : 'discussion';
    return '/projects/${e(target)}?tab=papers&view=my-work&paper=${e(paper)}&round=${e(round)}&section=$section';
  }
  if (const {
        'SCREENING_REVIEW_ASSIGNED',
        'SCREENING_REVIEW_SUBMITTED',
        'SCREENING_ACTION_REQUIRED',
        'SCREENING_STAGE_COMPLETED',
      }.contains(type) &&
      target != null) {
    return '/projects/${e(target)}?tab=papers${paper != null ? '&paper=${e(paper)}' : ''}';
  }
  if (type == 'SCREENING_ADJUDICATION_ASSIGNED' &&
      target != null &&
      round != null) {
    return '/academic-support/projects/${e(target)}/screening/${e(round)}';
  }
  final evaluation = _present(n.contributionEvaluationId);
  if (type == 'PROJECT_CONTRIBUTION_UPDATE' &&
      target != null &&
      evaluation != null) {
    return '/projects/${e(target)}/contribution-review?evaluation=${e(evaluation)}';
  }
  if (type == 'MANUSCRIPT_FEEDBACK_REQUEST' &&
      target != null &&
      manuscript != null &&
      snapshot != null) {
    return '/projects/${e(target)}/manuscripts/${e(manuscript)}?snapshot=${e(snapshot)}';
  }
  final allocation = _present(n.allocationRevisionId);
  if (type == 'PROJECT_ALLOCATION_UPDATE' &&
      target != null &&
      allocation != null) {
    return '/projects/${e(target)}/allocation?revision=${e(allocation)}';
  }
  if (type == 'PROJECT_CONTRIBUTION_UPDATE' && target != null) {
    final record = _present(n.workContributionId);
    return record != null
        ? '/projects/${e(target)}/contribution-review?record=${e(record)}'
        : '/projects/${e(target)}?tab=contributions&contributionTab=work';
  }
  final trendTopic = _present(n.trendTopic);
  if (type == 'TREND_VERDICT_CHANGED' && trendTopic != null) {
    final topicId = _present(n.trendTopicId);
    return '/trends/${e(trendTopic)}${topicId != null ? '?${query({'topicId': topicId})}' : ''}';
  }
  if (type == 'level_up') return '/rankings';
  if (type.startsWith('PROJECT_WORKSPACE_') && target != null) {
    final id = e(target);
    if (type == 'PROJECT_WORKSPACE_GAP_GUIDANCE') {
      return '/academic-support?projectId=$id&section=gaps';
    }
    if (type == 'PROJECT_WORKSPACE_PLAN_SHARED' ||
        type == 'PROJECT_WORKSPACE_MENTOR_QUESTION') {
      return '/projects/$id/plan-review';
    }
    final tasks =
        type == 'PROJECT_WORKSPACE_ASSIGNMENT' ||
        type == 'PROJECT_WORKSPACE_MILESTONE';
    return '/projects/$id?tab=${tasks
        ? 'tasks'
        : type == 'PROJECT_WORKSPACE_MENTOR_FEEDBACK'
        ? 'overview'
        : 'chat'}';
  }
  final verification = _present(n.verificationRequestId);
  final verificationQuery = verification != null
      ? '?requestId=${e(verification)}'
      : '';
  if (type == 'LECTURER_VERIFICATION_REVIEW_REQUESTED') {
    return isAdmin ? '/admin/academic-verifications$verificationQuery' : null;
  }
  if (type.startsWith('LECTURER_VERIFICATION_')) {
    return '/settings/verification/lecturer$verificationQuery';
  }
  final mentorAccess = _present(n.mentorAccessId);
  final mentorFeedback = _present(n.mentorFeedbackId);
  if (type == 'MENTOR_GUIDANCE_UPDATED' &&
      target != null &&
      mentorAccess != null &&
      mentorFeedback != null) {
    return '/projects/${e(target)}?${query({'tab': 'chat', 'channel': 'mentors', 'guidance': '1', 'mentorAccess': mentorAccess, 'feedback': mentorFeedback})}';
  }
  if (type == 'MENTOR_CHAT_MESSAGE' && target != null && mentorAccess != null) {
    if (n.mentorChatRecipient == 'mentor') {
      return '/mentor-workspace?${query({'view': 'messages', 'projectId': target, 'mentorAccess': mentorAccess})}';
    }
    if (n.mentorChatRecipient == 'team') {
      return '/projects/${e(target)}?${query({'tab': 'chat', 'channel': 'mentors', 'mentorAccess': mentorAccess, 'guidance': '0', 'guidanceSection': 'messages'})}';
    }
  }
  if (type == 'MENTORSHIP_APPLICATION_UPDATE') {
    return '/academic-support?view=outgoing';
  }
  if (type == 'MENTORSHIP_APPLICANT_UPDATE' && target != null) {
    return '/projects/${e(target)}?tab=support';
  }
  if (type == 'MENTOR_RESOURCE_SHARED' || type == 'MENTOR_PAPER_REPLY') {
    return '/mentor-workspace?view=resources${target != null ? '&projectId=${e(target)}' : ''}${paper != null ? '&paper=${e(paper)}' : ''}';
  }
  if (type == 'MENTOR_PAPER_COMMENT' && target != null && paper != null) {
    return '/projects/${e(target)}?tab=papers&source=${e(paper)}&section=mentor-comments';
  }
  if (type.startsWith('MENTORSHIP_') ||
      type.startsWith('PROJECT_MENTORSHIP_')) {
    if (type == 'MENTORSHIP_REQUEST_RECEIVED' ||
        type == 'MENTORSHIP_OFFER_RECEIVED') {
      final request = _present(n.mentorshipRequestId);
      return '/academic-support?${query({
        'view': 'incoming',
        if (target != null && request != null) ...{'invitationProjectId': target, 'requestId': request},
      })}';
    }
    if (type.endsWith('_ACCEPTED')) return '/academic-support?view=active';
    if (const [
      '_DECLINED',
      '_CANCELLED',
      '_EXPIRED',
      '_ENDED',
      '_POSITION_FILLED',
    ].any(type.endsWith)) {
      return '/academic-support?view=history';
    }
    if ((type == 'MENTORSHIP_SUGGESTED' ||
            type.startsWith('MENTORSHIP_SUGGESTION_')) &&
        target != null) {
      return '/projects/${e(target)}?tab=support';
    }
    return target != null
        ? '/academic-support?projectId=${e(target)}'
        : '/academic-support';
  }
  if (type.startsWith('academic_verification_')) return '/settings/academic';
  // Reviewers can respond in the review center without project membership.
  if (type == 'SUBMISSION_REVISED') return '/mentor-workspace?view=work';
  if (type == 'REVIEW_REQUEST_CANCELLED') return '/reviews';
  if (const {
    'REVIEW_REQUESTED',
    'REVISION_RESUBMITTED',
    'REVIEW_REQUEST_ACCEPTED',
    'REVIEW_REQUEST_DECLINED',
    'REVIEW_SUBMITTED',
    'REVISION_REQUESTED',
  }.contains(type)) {
    if (kind == 'review_request' && target != null) {
      return '/review-requests/${e(target)}';
    }
    if ((type == 'REVIEW_SUBMITTED' || type == 'REVISION_REQUESTED') &&
        kind == 'project' &&
        target != null) {
      return '/projects/${e(target)}?tab=reports';
    }
    return '/reviews';
  }
  if (type.startsWith('affiliation_')) return '/settings/academic';
  if (isAdmin && (type == 'submission_pending' || type == 'paper_submission')) {
    return '/admin/papers';
  }
  const adminReviewRoutes = {
    'FORUM_REPORT_REVIEW': '/admin/trust-safety?tab=reports&status=all',
    'FORUM_REPORT_ESCALATED':
        '/admin/trust-safety?tab=reports&status=escalated',
    'FORUM_APPEAL_RECEIVED': '/admin/trust-safety?tab=appeals',
    'FORUM_COPYRIGHT_RECEIVED': '/admin/trust-safety?tab=copyright',
  };
  final adminReview = adminReviewRoutes[type];
  if (isAdmin && adminReview != null) return adminReview;
  // Existing alerts used one generic type and had no resource target.
  if (isAdmin && type == 'FORUM_MODERATION' && target == null) {
    const legacyReviewTypes = {
      'Forum report needs review': 'FORUM_REPORT_REVIEW',
      'Forum report escalated': 'FORUM_REPORT_ESCALATED',
      'Moderation appeal received': 'FORUM_APPEAL_RECEIVED',
      'Copyright claim received': 'FORUM_COPYRIGHT_RECEIVED',
    };
    final legacy = adminReviewRoutes[legacyReviewTypes[n.title] ?? ''];
    if (legacy != null) return legacy;
  }
  if (!isAdmin &&
      type == 'submission_rejected' &&
      kind == 'paper' &&
      target != null) {
    return '/settings/submit-paper?edit=${e(target)}';
  }
  // Keep invitations visible instead of auto-opening an unrelated project.
  if (type == 'project_invitation') return '/projects?view=invitations';
  if (target != null) {
    const routeByKind = {
      'paper': '/papers',
      'report': '/reports',
      'gap': '/gaps',
      'project': '/projects',
      'forum_post': '/forum',
      'academic_profile': '/academics',
      'community': '/communities',
      'review_request': '/review-requests',
    };
    final base = routeByKind[kind];
    if (base != null) return '$base/${e(target)}';
  }
  if (type == 'FORUM_MODERATION') return '/forum/moderation';
  if (type == 'paper_submission') {
    return isAdmin ? '/admin/papers' : '/settings/my-papers';
  }
  if (type.startsWith('submission')) {
    return isAdmin ? '/admin/papers' : '/settings/my-papers';
  }
  return null;
}

/// The app screen for a destination, or null when it is a web page.
String? notificationAppRoute(String destination) => mapWebHref(destination);

/// [notificationDestination] for the person who opens it. A lecturer
/// guiding the project is sent to their Lecturer Workspace view of it (the
/// web project page shows guides a mentor view; the phone's project screen
/// is for team members only and would not load). [guides] asks whether the
/// signed-in user guides a project; it is only called for guidance and chat
/// notifications that do not already say who they were sent to. If it
/// fails, the web destination is kept.
Future<String?> notificationDestinationFor(
  AppNotification n, {
  required bool isAdmin,
  required Future<bool> Function(String projectId) guides,
}) async {
  final destination = notificationDestination(n, isAdmin: isAdmin);
  final type = n.type ?? '';
  final project = _present(n.targetId);
  if ((type != 'MENTOR_GUIDANCE_UPDATED' && type != 'MENTOR_CHAT_MESSAGE') ||
      n.targetKind != 'project' ||
      project == null ||
      _present(n.mentorAccessId) == null ||
      n.mentorChatRecipient != null) {
    return destination;
  }
  try {
    if (!await guides(project)) return destination;
  } on Object catch (_) {
    return destination;
  }
  final view = type == 'MENTOR_CHAT_MESSAGE' ? 'messages' : 'project';
  return '/mentor-workspace?${Uri(queryParameters: {'view': view, 'projectId': project}).query}';
}

String? _present(String? value) =>
    value == null || value.trim().isEmpty ? null : value;
