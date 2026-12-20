import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/domain/notification_destination.dart';
import 'package:flutter_test/flutter_test.dart';

/// A notification with only the fields a rule reads.
AppNotification _n(
  String type, {
  String? kind,
  String? target,
  String? title,
  String? paperId,
  String? mentorAccessId,
  String? mentorFeedbackId,
  String? mentorChatRecipient,
  String? mentorshipRequestId,
  String? verificationRequestId,
  String? orcidRecoveryRequestId,
  String? screeningRoundId,
  String? allocationRevisionId,
  String? workContributionId,
  String? contributionEvaluationId,
  String? manuscriptId,
  String? manuscriptSnapshotId,
  String? integrityRecordId,
  String? trendTopic,
  String? trendTopicId,
}) => AppNotification(
  id: 'n1',
  title: title ?? 'Notification',
  message: '',
  isRead: false,
  createdAt: '',
  type: type,
  targetKind: kind,
  targetId: target,
  paperId: paperId,
  mentorAccessId: mentorAccessId,
  mentorFeedbackId: mentorFeedbackId,
  mentorChatRecipient: mentorChatRecipient,
  mentorshipRequestId: mentorshipRequestId,
  verificationRequestId: verificationRequestId,
  orcidRecoveryRequestId: orcidRecoveryRequestId,
  screeningRoundId: screeningRoundId,
  allocationRevisionId: allocationRevisionId,
  workContributionId: workContributionId,
  contributionEvaluationId: contributionEvaluationId,
  manuscriptId: manuscriptId,
  manuscriptSnapshotId: manuscriptSnapshotId,
  integrityRecordId: integrityRecordId,
  trendTopic: trendTopic,
  trendTopicId: trendTopicId,
);

String? _d(AppNotification n, {bool admin = false}) =>
    notificationDestination(n, isAdmin: admin);

/// The cases of the web `notification-destination.test.ts`, same inputs and
/// expected paths, so both clients send a notification to the same place.
void main() {
  test('a lecturer chat message opens the lecturer chat, not the project', () {
    final n = _n(
      'MENTOR_CHAT_MESSAGE',
      kind: 'project',
      target: 'p1',
      mentorAccessId: 'a1',
      mentorFeedbackId: 'f1',
      mentorChatRecipient: 'mentor',
    );
    final href = _d(n)!;
    expect(
      Uri.parse('http://localhost$href').queryParameters,
      {'view': 'messages', 'projectId': 'p1', 'mentorAccess': 'a1'},
    );
    expect(notificationAppRoute(href), '/mentor-workspace/projects/p1/chat');
  });

  test('a team chat message opens the project mentor channel', () {
    final href = _d(
      _n(
        'MENTOR_CHAT_MESSAGE',
        kind: 'project',
        target: 'p1',
        mentorAccessId: 'a1',
        mentorFeedbackId: 'f1',
        mentorChatRecipient: 'team',
      ),
    )!;
    final uri = Uri.parse('http://localhost$href');
    expect(uri.path, '/projects/p1');
    expect(uri.queryParameters, {
      'tab': 'chat',
      'channel': 'mentors',
      'mentorAccess': 'a1',
      'guidance': '0',
      'guidanceSection': 'messages',
    });
    expect(notificationAppRoute(href), '/project/p1');
  });

  group('for the person who opens it', () {
    AppNotification guidance({
      String type = 'MENTOR_GUIDANCE_UPDATED',
      String? recipient,
    }) => _n(
      type,
      kind: 'project',
      target: 'p1',
      mentorAccessId: 'a1',
      mentorFeedbackId: 'f1',
      mentorChatRecipient: recipient,
    );
    Future<String?> open(
      AppNotification n,
      Future<bool> Function(String) guides,
    ) => notificationDestinationFor(n, isAdmin: false, guides: guides);

    test('a lecturer guiding the project opens their view of it', () async {
      final href = await open(guidance(), (id) async => id == 'p1');
      expect(href, '/mentor-workspace?view=project&projectId=p1');
      expect(notificationAppRoute(href!), '/mentor-workspace/projects/p1');
    });

    test('an older chat message opens the lecturer chat', () async {
      final href = await open(
        guidance(type: 'MENTOR_CHAT_MESSAGE'),
        (_) async => true,
      );
      expect(notificationAppRoute(href!), '/mentor-workspace/projects/p1/chat');
    });

    test('a team member keeps the web destination', () async {
      final n = guidance();
      expect(await open(n, (_) async => false), _d(n));
    });

    test('a failed lookup keeps the web destination', () async {
      final n = guidance();
      expect(await open(n, (_) async => throw Exception('offline')), _d(n));
    });

    test(
      'no lookup when the recipient is known or the type is not guidance',
      () async {
        var asked = 0;
        Future<bool> guides(String _) async {
          asked++;
          return true;
        }

        await open(
          guidance(type: 'MENTOR_CHAT_MESSAGE', recipient: 'team'),
          guides,
        );
        await open(
          guidance(type: 'MENTOR_CHAT_MESSAGE', recipient: 'mentor'),
          guides,
        );
        await open(_n('PROJECT_UPDATE', kind: 'project', target: 'p1'), guides);
        expect(asked, 0);
      },
    );
  });

  test(
    'the chat recipient is read from the API and unknown values ignored',
    () {
      Map<String, dynamic> json(Object? r) => {
        'id': 'n1',
        'title': 't',
        'message': 'm',
        'mentorChatRecipient': r,
      };
      expect(
        AppNotification.fromJson(json('mentor')).mentorChatRecipient,
        'mentor',
      );
      expect(
        AppNotification.fromJson(json('team')).mentorChatRecipient,
        'team',
      );
      expect(
        AppNotification.fromJson(json('admin')).mentorChatRecipient,
        isNull,
      );
      expect(AppNotification.fromJson(json(null)).mentorChatRecipient, isNull);
    },
  );

  test('guidance thread and mentor', () {
    final href = _d(
      _n(
        'MENTOR_GUIDANCE_UPDATED',
        kind: 'project',
        target: 'project/a',
        mentorAccessId: 'access/b',
        mentorFeedbackId: 'feedback/c',
      ),
    )!;
    final uri = Uri.parse('http://localhost$href');
    expect(uri.path, '/projects/project%2Fa');
    expect(uri.queryParameters, {
      'tab': 'chat',
      'channel': 'mentors',
      'guidance': '1',
      'mentorAccess': 'access/b',
      'feedback': 'feedback/c',
    });
  });

  test('mentor paper feedback and resources', () {
    expect(
      _d(
        _n(
          'MENTOR_PAPER_COMMENT',
          kind: 'project',
          target: 'project-a',
          paperId: 'paper-a',
        ),
      ),
      '/projects/project-a?tab=papers&source=paper-a&section=mentor-comments',
    );
    for (final type in ['MENTOR_RESOURCE_SHARED', 'MENTOR_PAPER_REPLY']) {
      expect(
        _d(_n(type, kind: 'project', target: 'project-a', paperId: 'paper-a')),
        '/mentor-workspace?view=resources&projectId=project-a&paper=paper-a',
      );
    }
  });

  test('contribution, manuscript and workspace notifications', () {
    expect(
      _d(
        _n(
          'PROJECT_CONTRIBUTION_UPDATE',
          kind: 'project',
          target: 'project/1',
          contributionEvaluationId: 'evaluation/2',
        ),
      ),
      '/projects/project%2F1/contribution-review?evaluation=evaluation%2F2',
    );
    expect(
      _d(
        _n(
          'MANUSCRIPT_FEEDBACK_REQUEST',
          kind: 'project',
          target: 'project/1',
          manuscriptId: 'manuscript/2',
          manuscriptSnapshotId: 'version/3',
        ),
      ),
      '/projects/project%2F1/manuscripts/manuscript%2F2?snapshot=version%2F3',
    );
    expect(
      _d(
        _n(
          'PROJECT_WORKSPACE_GAP_GUIDANCE',
          kind: 'project',
          target: 'project/1',
        ),
      ),
      '/academic-support?projectId=project%2F1&section=gaps',
    );
    expect(
      _d(
        _n(
          'PROJECT_WORKSPACE_MENTOR_FEEDBACK',
          kind: 'project',
          target: 'project-1',
        ),
      ),
      '/projects/project-1?tab=overview',
    );
    expect(
      _d(
        _n(
          'PROJECT_ALLOCATION_UPDATE',
          kind: 'project',
          target: 'p',
          allocationRevisionId: 'r',
        ),
      ),
      '/projects/p/allocation?revision=r',
    );
    expect(
      _d(
        _n(
          'PROJECT_CONTRIBUTION_UPDATE',
          kind: 'project',
          target: 'p',
          workContributionId: 'c',
        ),
      ),
      '/projects/p/contribution-review?record=c',
    );
    expect(
      _d(_n('PROJECT_CONTRIBUTION_UPDATE', kind: 'project', target: 'p')),
      '/projects/p?tab=contributions&contributionTab=work',
    );
  });

  test('lecturer verification', () {
    expect(
      _d(_n('LECTURER_VERIFICATION_SUBMITTED')),
      '/settings/verification/lecturer',
    );
    expect(
      _d(_n('LECTURER_VERIFICATION_REVIEW_REQUESTED'), admin: true),
      '/admin/academic-verifications',
    );
    expect(_d(_n('LECTURER_VERIFICATION_REVIEW_REQUESTED')), isNull);
    expect(
      _d(
        _n(
          'LECTURER_VERIFICATION_SUPPLEMENTED',
          verificationRequestId: 'request/1?other=value',
        ),
      ),
      '/settings/verification/lecturer?requestId=request%2F1%3Fother%3Dvalue',
    );
    expect(
      _d(
        _n(
          'LECTURER_VERIFICATION_REVIEW_REQUESTED',
          verificationRequestId: 'request/1?other=value',
        ),
        admin: true,
      ),
      '/admin/academic-verifications?requestId=request%2F1%3Fother%3Dvalue',
    );
  });

  group('mentorship', () {
    for (final type in [
      'MENTORSHIP_REQUEST_CREATED',
      'MENTORSHIP_OFFER_CREATED',
    ]) {
      test('legacy $type', () {
        expect(
          _d(_n(type, kind: 'project', target: 'project/one')),
          '/academic-support?projectId=project%2Fone',
        );
      });
    }
    for (final type in [
      'MENTORSHIP_REQUEST_RECEIVED',
      'MENTORSHIP_OFFER_RECEIVED',
    ]) {
      test('$type without project access', () {
        expect(
          _d(_n(type, kind: 'project', target: 'project/one')),
          '/academic-support?view=incoming',
        );
        expect(
          _d(
            _n(
              type,
              kind: 'project',
              target: 'project/one',
              mentorshipRequestId: 'request/one',
            ),
          ),
          '/academic-support?view=incoming&invitationProjectId=project%2Fone&requestId=request%2Fone',
        );
      });
    }
    test('active, history and suggestions', () {
      for (final type in [
        'MENTORSHIP_REQUEST_ACCEPTED',
        'MENTORSHIP_OFFER_ACCEPTED',
        'MENTORSHIP_ACCEPTED',
      ]) {
        expect(
          _d(_n(type, kind: 'project', target: 'project')),
          '/academic-support?view=active',
        );
      }
      for (final type in [
        'MENTORSHIP_REQUEST_DECLINED',
        'MENTORSHIP_CANCELLED',
        'MENTORSHIP_EXPIRED',
        'MENTORSHIP_ENDED',
        'MENTORSHIP_POSITION_FILLED',
      ]) {
        expect(
          _d(_n(type, kind: 'project', target: 'project')),
          '/academic-support?view=history',
        );
      }
      for (final type in [
        'MENTORSHIP_SUGGESTED',
        'MENTORSHIP_SUGGESTION_PLANNED',
        'MENTORSHIP_SUGGESTION_INVITED',
        'MENTORSHIP_SUGGESTION_DISMISSED',
      ]) {
        expect(
          _d(_n(type, kind: 'project', target: 'project/one')),
          '/projects/project%2Fone?tab=support',
        );
      }
    });
  });

  test('academic and affiliation verification go to settings', () {
    for (final type in [
      'academic_verification_submitted',
      'academic_verification_more_info',
      'academic_verification_approved',
      'academic_verification_rejected',
      'affiliation_request_submitted',
      'affiliation_verified',
      'affiliation_rejected',
      'affiliation_needs_more_information',
    ]) {
      expect(
        _d(_n(type, kind: 'academic_profile', target: 'profile')),
        '/settings/academic',
      );
    }
  });

  test('reviews', () {
    for (final type in [
      'REVIEW_REQUESTED',
      'REVIEW_REQUEST_CANCELLED',
      'REVIEW_REQUEST_ACCEPTED',
      'REVIEW_REQUEST_DECLINED',
      'REVISION_RESUBMITTED',
    ]) {
      expect(_d(_n(type, kind: 'project', target: 'project')), '/reviews');
    }
    expect(
      _d(
        _n(
          'REVIEW_REQUEST_CANCELLED',
          kind: 'review_request',
          target: 'request-1',
        ),
      ),
      '/reviews',
    );
    expect(
      _d(_n('REVIEW_SUBMITTED', kind: 'review_request', target: 'request-1')),
      '/review-requests/request-1',
    );
    expect(
      _d(
        _n(
          'REVIEW_REQUEST_DECLINED',
          kind: 'review_request',
          target: 'request-1',
        ),
      ),
      '/review-requests/request-1',
    );
    expect(
      _d(_n('REVIEW_SUBMITTED', kind: 'project', target: 'project-1')),
      '/projects/project-1?tab=reports',
    );
    expect(
      _d(_n('REVISION_REQUESTED', kind: 'project', target: 'project-1')),
      '/projects/project-1?tab=reports',
    );
  });

  test('submissions and invitations', () {
    expect(
      _d(
        _n('submission_pending', kind: 'paper', target: 'paper-1'),
        admin: true,
      ),
      '/admin/papers',
    );
    expect(
      _d(_n('paper_submission', kind: 'paper', target: 'paper-1'), admin: true),
      '/admin/papers',
    );
    expect(
      _d(_n('submission_rejected', kind: 'paper', target: 'paper-1')),
      '/settings/submit-paper?edit=paper-1',
    );
    expect(
      _d(_n('project_update', kind: 'project', target: 'project-1')),
      '/projects/project-1',
    );
    // Invitees cannot open the project yet: the invitations inbox instead.
    expect(
      _d(_n('project_invitation', kind: 'project', target: 'project-1')),
      '/projects?view=invitations',
    );
  });

  group('forum moderation', () {
    const cases = [
      (
        'FORUM_REPORT_REVIEW',
        'Forum report needs review',
        '/admin/trust-safety?tab=reports&status=all',
      ),
      (
        'FORUM_REPORT_ESCALATED',
        'Forum report escalated',
        '/admin/trust-safety?tab=reports&status=escalated',
      ),
      (
        'FORUM_APPEAL_RECEIVED',
        'Moderation appeal received',
        '/admin/trust-safety?tab=appeals',
      ),
      (
        'FORUM_COPYRIGHT_RECEIVED',
        'Copyright claim received',
        '/admin/trust-safety?tab=copyright',
      ),
    ];
    for (final (type, title, destination) in cases) {
      test(type, () {
        expect(_d(_n(type), admin: true), destination);
        expect(
          _d(_n('FORUM_MODERATION', title: title), admin: true),
          destination,
        );
        expect(_d(_n(type)), isNull);
      });
    }
    test('a personal appeal update, even for an admin', () {
      for (final admin in [false, true]) {
        expect(
          _d(_n('FORUM_MODERATION', title: 'Appeal reviewed'), admin: admin),
          '/forum/moderation',
        );
      }
    });
    test('an alert with a discussion target stays on it', () {
      expect(
        _d(
          _n('FORUM_MODERATION', kind: 'forum_post', target: 'post-1'),
          admin: true,
        ),
        '/forum/post-1',
      );
    });
  });

  test('ids are encoded so they cannot change the path', () {
    expect(
      _d(_n('FORUM_REPLY', kind: 'forum_post', target: 'post/1?tab=other')),
      '/forum/post%2F1%3Ftab%3Dother',
    );
  });

  test('screening', () {
    expect(
      _d(
        _n(
          'SCREENING_ADJUDICATION_ASSIGNED',
          kind: 'project',
          target: 'p',
          screeningRoundId: 'r',
        ),
      ),
      '/academic-support/projects/p/screening/r',
    );
    for (final type in [
      'SCREENING_REVIEW_ASSIGNED',
      'SCREENING_REVIEW_SUBMITTED',
      'SCREENING_ACTION_REQUIRED',
    ]) {
      expect(
        _d(_n(type, kind: 'project', target: 'project', paperId: 'paper')),
        '/projects/project?tab=papers&paper=paper',
      );
    }
    expect(
      _d(
        _n(
          'SCREENING_DISCUSSION_MESSAGE',
          kind: 'project',
          target: 'p',
          paperId: 'paper',
          screeningRoundId: 'round',
        ),
      ),
      '/projects/p?tab=papers&view=my-work&paper=paper&round=round&section=discussion',
    );
    expect(
      _d(
        _n(
          'SCREENING_REVIEW_SUBMITTED',
          kind: 'project',
          target: 'p',
          paperId: 'paper',
          screeningRoundId: 'round',
        ),
      ),
      '/projects/p?tab=papers&view=my-work&paper=paper&round=round&section=history',
    );
  });

  test('ORCID recovery', () {
    expect(
      _d(
        _n(
          'ORCID_RECOVERY_REQUESTED',
          orcidRecoveryRequestId: 'case/1?other=value',
        ),
      ),
      '/profile?tab=academic&orcidRecovery=case%2F1%3Fother%3Dvalue',
    );
    expect(
      _d(
        _n('ORCID_RECOVERY_REVIEW_REQUIRED', orcidRecoveryRequestId: 'x'),
        admin: true,
      ),
      '/admin/orcid-recovery',
    );
    expect(
      _d(_n('ORCID_RECOVERY_COMPLETED')),
      '/profile?tab=academic&orcidRecovery=all',
    );
  });

  test('trend verdicts and level-ups', () {
    expect(
      _d(
        _n(
          'TREND_VERDICT_CHANGED',
          trendTopic: 'Federated learning',
          trendTopicId: 'T1',
        ),
      ),
      '/trends/Federated%20learning?topicId=T1',
    );
    expect(_d(_n('level_up')), '/rankings');
  });

  group('opening on the phone', () {
    test('destinations with a mobile screen open it', () {
      expect(notificationAppRoute('/projects?view=invitations'), '/projects');
      expect(
        notificationAppRoute('/projects/project-1?tab=reports'),
        '/project/project-1',
      );
      expect(
        notificationAppRoute('/review-requests/request-1'),
        '/review-requests/request-1',
      );
      expect(notificationAppRoute('/reviews'), '/reviews');
      expect(notificationAppRoute('/rankings'), '/rankings');
      expect(notificationAppRoute('/papers/p1'), '/paper/p1');
      expect(notificationAppRoute('/academics/u1'), '/academics/u1');
      expect(notificationAppRoute('/settings/my-papers'), '/my-papers');
      expect(
        notificationAppRoute('/settings/submit-paper?edit=paper-1'),
        '/submit-paper?editId=paper-1',
      );
      expect(notificationAppRoute('/gaps/g1'), '/gaps');
    });
    test('web-only destinations open the web page', () {
      expect(notificationAppRoute('/academic-support?view=active'), isNull);
      expect(notificationAppRoute('/settings/verification/lecturer'), isNull);
      expect(notificationAppRoute('/admin/papers'), isNull);
    });
  });
}
