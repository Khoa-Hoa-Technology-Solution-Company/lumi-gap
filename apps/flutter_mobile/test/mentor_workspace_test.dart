import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_workspace_screen.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/pump_screen.dart';

Map<String, dynamic> _item({
  String id = 'TASK:1',
  String kind = 'TASK',
  String status = 'TODO',
  bool needsAction = true,
  String href = '/projects/p1?tab=tasks&workItem=TASK:1',
  String? guidanceType,
  Map<String, dynamic>? reviewContext,
  int? roundNumber,
  String? accessIssue,
  bool canContactTeam = false,
}) => {
  'id': id,
  'sourceId': '1',
  'kind': kind,
  'title': 'Item $id',
  'description': 'Details',
  'projectId': 'p1',
  'projectTitle': 'Federated Learning for IoT',
  'sender': 'Lê Anh Hòa',
  'status': status,
  'priority': 'MEDIUM',
  'dueAt': null,
  'updatedAt': '2026-12-07T16:01:00.000Z',
  'sentAt': '2026-12-07T16:01:00.000Z',
  'needsAction': needsAction,
  'overdue': false,
  'blocked': false,
  'version': null,
  'href': href,
  'action': 'VIEW',
  'guidanceType': ?guidanceType,
  'reviewContext': ?reviewContext,
  'roundNumber': ?roundNumber,
  'accessIssue': ?accessIssue,
  'canContactTeam': canContactTeam,
};

Map<String, dynamic> _workspace({
  List<Map<String, dynamic>>? items,
  int overdue = 0,
}) => {
  'items': items ?? [_item()],
  'facets': {
    'ALL': 5,
    'ACTIONABLE': 1,
    'OVERDUE': overdue,
    'WAITING': 2,
    'DONE': 2,
  },
  'meta': {'page': 1, 'pageSize': 20, 'total': 1, 'totalPages': 1},
  'projects': [
    {
      'id': 'p1',
      'title': 'Federated Learning for IoT',
      'researchField': 'Computer Science',
      'status': 'PLANNING',
      'teamLead': 'Nguyễn Đình Thanh',
      'teamSize': 2,
      'pendingCount': 1,
      'overdueCount': 0,
      'waitingCount': 1,
      'completedCount': 1,
      'sharedCount': 1,
      'updatedAt': '2026-12-07T10:00:00.000Z',
    },
  ],
  'projectFacets': {'ALL': 1, 'ATTENTION': 1, 'NO_PENDING': 0},
  'projectMeta': {'page': 1, 'pageSize': 20, 'total': 1, 'totalPages': 1},
  'projectOptions': [
    {'id': 'p1', 'title': 'Federated Learning for IoT'},
  ],
  'summary': {
    'projects': 2,
    'needsResponse': 1,
    'overdue': overdue,
    'blocked': 0,
    'manuscripts': 0,
    'invitations': 1,
    'waiting': 2,
    'completed': 2,
    'totalStudents': 3,
  },
};

Map<String, dynamic> _invitation({
  bool accept = true,
  String? previewToken = 'a',
  int? accessVersion = 2,
}) => {
  'id': 'r1',
  'kind': 'REQUEST',
  'projectId': 'p9',
  'project': {'id': 'p9', 'title': 'LLM bias', 'summary': 'Summary'},
  'requestedBy': {'fullName': 'Trần Minh'},
  'mentorUser': {'fullName': 'GV'},
  'status': 'PENDING',
  'direction': 'PROJECT_TO_LECTURER',
  'message': 'Please guide us',
  'createdAt': '2026-12-08T10:00:00.000Z',
  'actions': {'accept': accept, 'decline': true},
  'previewToken': ?previewToken,
  'proposalVersion': 3,
  'accessPolicy': {'version': ?accessVersion},
};

class _Api extends MentorWorkspaceApi {
  _Api(this.data, {this.invitations = const []}) : super(Dio());
  Map<String, dynamic> data;
  List<Map<String, dynamic>> invitations;
  Map<String, dynamic>? fresh;
  final List<MentorWorkspaceQuery> reads = [];
  final List<(String, String)> accepted = [];
  final List<(String, String)> declined = [];

  @override
  Future<MentorWorkspaceData> read(MentorWorkspaceQuery q) async {
    reads.add(q);
    return MentorWorkspaceData.fromJson(data);
  }

  @override
  Future<List<MentorshipInvitation>> incoming() async =>
      invitations.map(MentorshipInvitation.fromJson).toList();

  @override
  Future<MentorshipInvitation> invitation(String projectId, String id) async =>
      MentorshipInvitation.fromJson(fresh ?? invitations.first);

  @override
  Future<void> accept(MentorshipInvitation fresh, String note) async =>
      accepted.add((fresh.id, note));

  @override
  Future<void> decline(MentorshipInvitation invitation, String note) async =>
      declined.add((invitation.id, note));
}

void main() {
  group('rules shared with the web', () {
    test('parses the workspace answer', () {
      final d = MentorWorkspaceData.fromJson(_workspace());
      expect(d.summary.needsResponse, 1);
      expect(d.summary.invitations, 1);
      expect(d.facets['WAITING'], 2);
      expect(d.projects.single.teamLead, 'Nguyễn Đình Thanh');
      expect(d.projectTitles['p1'], 'Federated Learning for IoT');
      expect(d.items.single.sentAt, isNotNull);
      expect(d.meta.hasNext, isFalse);
    });

    test('an empty or broken answer does not throw', () {
      final d = MentorWorkspaceData.fromJson(const {});
      expect(d.items, isEmpty);
      expect(d.summary.projects, 0);
      expect(d.meta.totalPages, 0);
    });

    test('kind label follows the guidance type first', () {
      String label(Map<String, dynamic> j) =>
          MentorWorkItem.fromJson(j).kindLabel;
      expect(label(_item(kind: 'MENTOR_QUESTION', guidanceType: 'CHECK_IN')), 'Progress update');
      expect(label(_item(kind: 'MENTOR_QUESTION', guidanceType: 'SUGGESTION')), 'Task proposal');
      expect(label(_item(kind: 'MENTOR_QUESTION')), 'Question on a shared proposal');
      expect(label(_item(kind: 'MANUSCRIPT_REVIEW')), 'Manuscript feedback');
      expect(label(_item()), 'Assigned task');
    });

    test('the excerpt drops a repeated title and joins the points', () {
      final report = MentorWorkItem.fromJson({
        ..._item(kind: 'MENTOR_QUESTION', guidanceType: 'CHECK_IN'),
        'title': 'Báo cáo tiến độ 07/12/2026',
        'description':
            'Báo cáo tiến độ 07/12/2026\n\nKết quả:  chưa xong\r\n\nKế hoạch: tiếp tục',
      });
      expect(report.excerpt, 'Kết quả: chưa xong · Kế hoạch: tiếp tục');
      // A task shows no excerpt, as on the web.
      expect(MentorWorkItem.fromJson(_item()).excerpt, isNull);
      final empty = MentorWorkItem.fromJson({
        ..._item(kind: 'MENTOR_QUESTION'),
        'description': '  \n ',
      });
      expect(empty.excerpt, isNull);
    });

    test('action wording matches resolveActionLabelKey', () {
      String action(Map<String, dynamic> j) =>
          MentorWorkItem.fromJson(j).actionLabel;
      const review = 'MANUSCRIPT_REVIEW';
      expect(action(_item(kind: review, status: 'WAITING')), 'Track revisions');
      expect(action(_item(kind: review, status: 'DONE')), 'View submitted feedback');
      expect(
        action(_item(kind: review, reviewContext: {'requestStatus': 'REQUESTED'})),
        'View request',
      );
      expect(action(_item(kind: review, status: 'IN_PROGRESS')), 'Continue feedback');
      expect(action(_item(kind: review, roundNumber: 2)), 'Review revised manuscript');
      expect(action(_item(kind: 'PROPOSAL_REVIEW')), 'Review proposal');
      expect(action(_item(kind: review)), 'Start feedback');
      expect(action(_item(kind: review, needsAction: false)), 'View submitted feedback');
      expect(action(_item(kind: 'MENTOR_QUESTION')), 'Reply');
      expect(action(_item(kind: 'MENTOR_QUESTION', needsAction: false)), 'View discussion');
      expect(
        action(_item(accessIssue: 'MANUSCRIPT_NOT_SHARED', canContactTeam: true)),
        'Contact the team',
      );
      expect(action(_item(accessIssue: 'MANUSCRIPT_NOT_SHARED')), 'View blocker');
      expect(action(_item(href: '/submissions/s1')), 'Open manuscript');
      expect(action(_item()), 'View work');
    });

    test('work links open app screens; unknown links stay web', () {
      expect(mentorWorkAppRoute('/review-requests/abc'), '/review-requests/abc');
      expect(
        mentorWorkAppRoute('/projects/p1?tab=chat&guidance=1&feedback=f9'),
        '/mentor-workspace/projects/p1/threads/f9',
      );
      expect(
        mentorWorkAppRoute('/projects/p1?tab=chat&channel=mentors'),
        '/mentor-workspace/projects/p1/chat',
      );
      // An empty thread id is the chat, not a broken thread route.
      expect(
        mentorWorkAppRoute('/projects/p1?tab=chat&feedback=%20'),
        '/mentor-workspace/projects/p1/chat',
      );
      expect(
        mentorWorkAppRoute('/projects/p1?tab=tasks&workItem=TASK:1'),
        '/mentor-workspace/projects/p1',
      );
      expect(mentorWorkAppRoute('/projects/p1/extra'), isNull);
      expect(mentorWorkAppRoute('/reviews/mentor-entry/x'), isNull);
      expect(mentorWorkAppRoute('/reviews/a1'), isNull);
      expect(mentorWorkAppRoute('https://evil.example/review-requests/abc'), isNull);
      expect(mentorWorkAppRoute('//evil.example/projects/p1'), isNull);
    });

    test('accepting echoes the versions just read; the note is trimmed', () {
      final fresh = MentorshipInvitation.fromJson(_invitation());
      expect(mentorshipAcceptBody(fresh, '  ok  '), {
        'note': 'ok',
        'expectedAccessVersion': 2,
        'expectedPreviewToken': 'a',
        'expectedProposalVersion': 3,
      });
      final bare = MentorshipInvitation.fromJson(
        _invitation(previewToken: null, accessVersion: null),
      );
      expect(mentorshipAcceptBody(bare, '   '), {'expectedProposalVersion': 3});
    });

    test('workspace access needs an active, verified, eligible account', () {
      const ok = {
        'accountStatus': 'ACTIVE',
        'emailVerifiedAt': '2026-01-01T00:00:00Z',
        'lecturerWorkspaceEligible': true,
      };
      expect(lecturerWorkspaceEligibleFrom(ok), isTrue);
      expect(lecturerWorkspaceEligibleFrom({...ok, 'lecturerWorkspaceEligible': false}), isFalse);
      expect(lecturerWorkspaceEligibleFrom({...ok, 'accountStatus': 'SUSPENDED'}), isFalse);
      expect(lecturerWorkspaceEligibleFrom({...ok, 'isActive': false}), isFalse);
      expect(lecturerWorkspaceEligibleFrom({...ok, 'emailVerifiedAt': null}), isFalse);
      expect(lecturerWorkspaceEligibleFrom(const {}), isFalse);
      // Older servers without the flag: the verified-lecturer rule.
      const old = {
        'accountStatus': 'ACTIVE',
        'emailVerifiedAt': '2026-01-01T00:00:00Z',
        'academicRole': 'LECTURER',
        'academicRoleVerificationStatus': 'VERIFIED',
        'positionVerificationStatus': 'VERIFIED',
      };
      expect(lecturerWorkspaceEligibleFrom(old), isTrue);
      expect(
        lecturerWorkspaceEligibleFrom({...old, 'positionVerificationStatus': 'PENDING'}),
        isFalse,
      );
    });

    test('web links to the workspace open the screen; other views stay web', () {
      expect(mapWebHref('/mentor-workspace'), '/mentor-workspace?view=overview');
      expect(mapWebHref('/mentor-workspace?view=work'), '/mentor-workspace?view=work');
      expect(
        mapWebHref('/mentor-workspace?view=projects&projectId=p1'),
        '/mentor-workspace?view=projects&projectId=p1',
      );
      expect(mapWebHref('/mentor-workspace?view=incoming'), '/mentor-workspace?view=incoming');
      expect(mapWebHref('/mentor-workspace?view=resources&projectId=p1'), isNull);
      expect(mapWebHref('/mentor-workspace?view=messages'), isNull);
      expect(mentorViewFrom('incoming'), MentorView.invitations);
      expect(mentorViewFrom('project'), MentorView.projects);
      expect(mentorViewFrom(null), MentorView.work);
    });
  });

  group('screen', () {
    Future<_Api> pump(
      WidgetTester tester, {
      Map<String, dynamic>? data,
      List<Map<String, dynamic>> invitations = const [],
      List<Uri>? opened,
      MentorView view = MentorView.work,
    }) async {
      final api = _Api(data ?? _workspace(), invitations: invitations);
      await pumpScreen(
        tester,
        MentorWorkspaceScreen(initialView: view),
        overrides: [
          mentorWorkspaceApiProvider.overrideWithValue(api),
          urlOpenerProvider.overrideWithValue((uri) async {
            opened?.add(uri);
            return true;
          }),
        ],
      );
      return api;
    }

    testWidgets('shows the counters and the work queue', (tester) async {
      final api = await pump(tester);
      expect(find.text('Lecturer Workspace'), findsOneWidget);
      expect(find.text('Waiting on team'), findsOneWidget);
      expect(find.text('Item TASK:1'), findsOneWidget);
      expect(find.text('Needs action 1'), findsOneWidget);
      // No overdue item: no overdue filter, as on the web.
      expect(find.textContaining('Overdue'), findsNothing);
      expect(api.reads.single.status, 'ACTIONABLE');
    });

    testWidgets('overdue and blocked pills open their filters', (tester) async {
      final data = _workspace(overdue: 2);
      (data['summary'] as Map<String, dynamic>)['blocked'] = 1;
      (data['facets'] as Map<String, dynamic>)['BLOCKED'] = 1;
      final api = await pump(tester, data: data);
      expect(find.text('Overdue 2'), findsOneWidget);
      expect(find.text('Needs prerequisites 1'), findsOneWidget);
      await tester.tap(find.text('1 blocked items to check'));
      await tester.pumpAndSettle();
      expect(api.reads.last.status, 'BLOCKED');
      await tester.tap(find.text('2 overdue requests'));
      await tester.pumpAndSettle();
      expect(api.reads.last.status, 'OVERDUE');
    });

    testWidgets('the workspace refreshes by itself every 30 seconds', (
      tester,
    ) async {
      final api = await pump(tester);
      expect(api.reads, hasLength(1));
      await tester.pump(const Duration(seconds: 29));
      expect(api.reads, hasLength(1));
      await tester.pump(const Duration(seconds: 1));
      await tester.pumpAndSettle();
      expect(api.reads, hasLength(2));
      // Same filter as before: a refresh never resets what the lecturer chose.
      expect(api.reads.last, api.reads.first);
    });

    testWidgets('a status chip reloads with that status', (tester) async {
      final api = await pump(tester);
      await tester.tap(find.text('Waiting for team 2'));
      await tester.pumpAndSettle();
      expect(api.reads.last.status, 'WAITING');
    });

    testWidgets('a project work item opens in the app, not the web', (
      tester,
    ) async {
      final opened = <Uri>[];
      await pump(tester, opened: opened);
      await tester.tap(find.text('View work'));
      await tester.pumpAndSettle();
      expect(opened, isEmpty);
      expect(find.text('route:/mentor-workspace/projects/p1'), findsOneWidget);
    });

    testWidgets('a progress report opens its thread in the app', (
      tester,
    ) async {
      final opened = <Uri>[];
      final report = _item(
        kind: 'MENTOR_QUESTION',
        guidanceType: 'CHECK_IN',
        href: '/projects/p1?tab=chat&guidance=1&feedback=f9',
      );
      await pump(tester, opened: opened, data: _workspace(items: [report]));
      await tester.tap(find.text(MentorWorkItem.fromJson(report).actionLabel));
      await tester.pumpAndSettle();
      expect(opened, isEmpty);
      expect(
        find.text('route:/mentor-workspace/projects/p1/threads/f9'),
        findsOneWidget,
      );
    });

    testWidgets('a review request opens its mobile screen', (tester) async {
      await pump(
        tester,
        data: _workspace(
          items: [
            _item(kind: 'MANUSCRIPT_REVIEW', href: '/review-requests/r7'),
          ],
        ),
      );
      await tester.tap(find.text('Start feedback'));
      await tester.pumpAndSettle();
      expect(find.text('route:/review-requests/r7'), findsOneWidget);
    });

    testWidgets("a team's pending work filters the queue by that team", (
      tester,
    ) async {
      final api = await pump(tester, view: MentorView.projects);
      expect(find.text('Team led by Nguyễn Đình Thanh · 2 members · Computer Science'), findsOneWidget);
      await tester.tap(find.text('1 item to handle'));
      await tester.pumpAndSettle();
      expect(api.reads.last.projectId, 'p1');
      expect(api.reads.last.status, 'ACTIONABLE');
      // The filter shows the team and can be removed.
      expect(find.widgetWithText(InputChip, 'Federated Learning for IoT'), findsOneWidget);
    });

    testWidgets('accepting re-reads the invitation and sends the note', (
      tester,
    ) async {
      final api = await pump(
        tester,
        invitations: [_invitation()],
        view: MentorView.invitations,
      );
      expect(find.text('LLM bias'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilledButton, 'Accept'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'Happy to help');
      await tester.tap(find.widgetWithText(FilledButton, 'Accept mentorship'));
      await tester.pumpAndSettle();
      expect(api.accepted, [('r1', 'Happy to help')]);
      expect(find.text('Mentorship accepted'), findsOneWidget);
    });

    testWidgets('an invitation that can no longer be accepted is refused', (
      tester,
    ) async {
      final api = await pump(
        tester,
        invitations: [_invitation()],
        view: MentorView.invitations,
      );
      api.fresh = _invitation(accept: false);
      await tester.tap(find.widgetWithText(FilledButton, 'Accept'));
      await tester.pumpAndSettle();
      expect(api.accepted, isEmpty);
      expect(find.textContaining('can no longer be accepted'), findsOneWidget);
    });

    testWidgets('declining asks first and sends the optional note', (
      tester,
    ) async {
      final api = await pump(
        tester,
        invitations: [_invitation()],
        view: MentorView.invitations,
      );
      await tester.tap(find.widgetWithText(OutlinedButton, 'Decline'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cancel').last);
      await tester.pumpAndSettle();
      expect(api.declined, isEmpty);
      await tester.tap(find.widgetWithText(OutlinedButton, 'Decline'));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(FilledButton, 'Decline mentorship'));
      await tester.pumpAndSettle();
      expect(api.declined, [('r1', '')]);
    });
  });
}
