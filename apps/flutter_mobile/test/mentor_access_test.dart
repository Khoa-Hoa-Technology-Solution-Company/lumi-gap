import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_access_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_chat_screen.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_conversation_widgets.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_home_card.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_project_screen.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_thread_screen.dart';
import 'package:flutter_mobile/features/notifications/data/notification_stream.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/live_fakes.dart';
import 'support/pump_screen.dart';

const _mentorId = 'm1';

Map<String, dynamic> _policy({
  String id = 'a1',
  String mentorId = _mentorId,
  bool effective = true,
  List<String> permissions = const ['OVERVIEW_VIEW', 'MENTOR_CHAT'],
}) => {
  'mentorId': mentorId,
  'mentorName': 'Nguyễn Đức Hoàng',
  'policy': {
    'id': id,
    'version': 3,
    'permissions': permissions,
    'effective': effective,
  },
  'shares': <Object>[],
};

Map<String, dynamic> _workspace({
  List<Map<String, dynamic>>? policies,
  bool readOnly = false,
}) => {
  'viewerId': _mentorId,
  'projectId': 'p1',
  'title': 'Hiệu suất của cơ chế xác thực IBCT',
  'readOnly': readOnly,
  'basics': {
    'summary': 'Đo hiệu năng xác thực.',
    'researchField': 'Computer Networks',
    'team': [
      {'name': 'Lê Anh Hòa', 'role': 'OWNER'},
      {'name': 'Trần Minh', 'role': 'MEMBER'},
    ],
  },
  'policies': policies ?? [_policy()],
};

Map<String, dynamic> _fb({
  String id = 'f1',
  String? replyToId,
  String status = 'PENDING',
  String body = 'Báo cáo tiến độ 07/12/2026\n\nKết quả: chưa xong',
  String createdAt = '2026-12-07T16:01:47.067Z',
  String? guidanceType = 'CHECK_IN',
  bool taskProposal = false,
  bool mentor = false,
  bool awaiting = true,
  int replyCount = 0,
  String? shareId,
  int version = 1,
}) => {
  'id': id,
  'replyToId': replyToId,
  'shareId': shareId,
  'kind': 'MESSAGE',
  'body': body,
  'status': status,
  'version': version,
  'response': '',
  'createdAt': createdAt,
  'authorName': mentor ? 'Nguyễn Đức Hoàng' : 'Lê Anh Hòa',
  'mentor': mentor,
  'replyCount': replyCount,
  'awaitingResponse': awaiting,
  if (guidanceType != null)
    'guidance': {
      'type': guidanceType,
      'title': 'Báo cáo tiến độ 07/12/2026',
      if (taskProposal) 'taskProposal': {'title': 'Tìm 20 bài báo'},
    },
};

MentorAccess _access({bool readOnly = false, List<String>? permissions}) =>
    MentorAccess.fromWorkspace(
      _workspace(
        readOnly: readOnly,
        policies: [
          _policy(permissions: permissions ?? const ['MENTOR_CHAT']),
        ],
      ),
    )!;

/// Records every request and answers from [answer].
({Dio dio, List<RequestOptions> sent}) _recordingDio(
  Object? Function(RequestOptions) answer,
) {
  final sent = <RequestOptions>[];
  final dio = Dio()
    ..interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) {
          sent.add(o);
          h.resolve(
            Response(requestOptions: o, statusCode: 200, data: answer(o)),
          );
        },
      ),
    );
  return (dio: dio, sent: sent);
}

class _Api extends MentorAccessApi {
  _Api({
    this.grant,
    this.root,
    this.replies = const [],
    this.messageList = const [],
  }) : super(Dio());
  MentorAccess? grant;
  Map<String, dynamic>? root;
  List<Map<String, dynamic>> replies;
  List<Map<String, dynamic>> messageList;
  DioException? failWith;
  final List<(String, String)> replied = [];
  final List<(int, String)> acknowledged = [];
  final List<(String, String)> sentMessages = [];

  @override
  Future<MentorAccess?> access(String projectId) async => grant;

  @override
  Future<MentorThread?> thread(MentorAccess a, String rootId) async {
    if (root == null) return null;
    return MentorThread(
      root: MentorFeedback.fromJson(root!),
      replies: mentorChronological(replies.map(MentorFeedback.fromJson)),
    );
  }

  int messageReads = 0;
  final List<String> readMarks = [];

  @override
  Future<void> markRead(MentorAccess a, String messageId) async =>
      readMarks.add(messageId);

  @override
  Future<MentorMessagesPage> messages(MentorAccess a, int page) async {
    messageReads++;
    return _page();
  }

  MentorMessagesPage _page() => MentorMessagesPage(
    items: messageList.map(MentorFeedback.fromJson).toList(),
    hasNext: false,
  );

  @override
  Future<void> reply(
    MentorAccess a,
    MentorFeedback root,
    String body,
    String clientKey,
  ) async {
    if (failWith != null) throw failWith!;
    replied.add((body, clientKey));
  }

  @override
  Future<void> acknowledge(
    MentorAccess a,
    MentorFeedback root,
    String note, {
    AppLocale locale = AppLocale.en,
  }) async {
    if (failWith != null) throw failWith!;
    acknowledged.add((root.version, note));
  }

  @override
  Future<void> sendMessage(
    MentorAccess a,
    String body,
    String clientKey,
  ) async {
    if (failWith != null) throw failWith!;
    sentMessages.add((body, clientKey));
  }
}

DioException _status(int code) => DioException(
  requestOptions: RequestOptions(),
  response: Response(requestOptions: RequestOptions(), statusCode: code),
);

void main() {
  group('rules', () {
    test("the viewer's own effective policy is used", () {
      final a = MentorAccess.fromWorkspace(
        _workspace(
          policies: [
            _policy(id: 'other', mentorId: 'm2'),
            _policy(id: 'gone', effective: false),
            _policy(),
          ],
        ),
      );
      expect(a!.accessId, 'a1');
      expect(a.team.first.isLead, isTrue);
      expect(a.canWrite, isTrue);
      // No effective policy: no access at all.
      expect(
        MentorAccess.fromWorkspace(
          _workspace(policies: [_policy(effective: false)]),
        ),
        isNull,
      );
      expect(MentorAccess.fromWorkspace(const {}), isNull);
      // Only another lecturer's access: none for this viewer.
      expect(
        MentorAccess.fromWorkspace(
          _workspace(
            policies: [_policy(id: 'other', mentorId: 'm2')],
          ),
        ),
        isNull,
      );
    });

    test('writing needs MENTOR_CHAT and a live mentorship', () {
      expect(_access(permissions: const ['OVERVIEW_VIEW']).canWrite, isFalse);
      expect(_access(readOnly: true).canWrite, isFalse);
      expect(_access().canWrite, isTrue);
    });

    test('status wording follows the web guidance list', () {
      String label(Map<String, dynamic> j) =>
          MentorFeedback.fromJson(j).statusLabel;
      expect(label(_fb()), 'Needs response');
      expect(label(_fb(status: 'RESOLVED')), 'Resolved');
      expect(label(_fb(awaiting: false, replyCount: 2)), 'Responded');
      expect(
        label(_fb(guidanceType: 'SUGGESTION', taskProposal: true)),
        'Awaiting acceptance',
      );
      expect(
        label(
          _fb(
            guidanceType: 'SUGGESTION',
            taskProposal: true,
            status: 'ACCEPTED',
          ),
        ),
        'Accepted',
      );
      expect(label(_fb(status: 'WITHDRAWN')), 'Withdrawn');
    });

    test(
      'replies and acknowledgement only on open threads the lecturer may write',
      () {
        MentorThread t(Map<String, dynamic> root) => MentorThread(
          root: MentorFeedback.fromJson(root),
          replies: const [],
        );
        final a = _access();
        expect(t(_fb()).canReply(a), isTrue);
        expect(t(_fb()).canAcknowledge(a), isTrue);
        for (final s in mentorClosedStatuses) {
          expect(t(_fb(status: s)).canReply(a), isFalse, reason: s);
        }
        expect(
          t(_fb(taskProposal: true, guidanceType: 'SUGGESTION')).canReply(a),
          isFalse,
        );
        expect(t(_fb(shareId: 's1')).canReply(a), isFalse);
        expect(t(_fb()).canReply(_access(readOnly: true)), isFalse);
        // A discussion takes replies but has no acknowledgement.
        expect(t(_fb(guidanceType: null)).canReply(a), isTrue);
        expect(t(_fb(guidanceType: null)).canAcknowledge(a), isFalse);
      },
    );

    test('the body drops a first line that repeats the title', () {
      expect(MentorFeedback.fromJson(_fb()).displayBody, 'Kết quả: chưa xong');
      expect(
        MentorFeedback.fromJson(
          _fb(guidanceType: null, body: ' Chào\nnhóm '),
        ).displayBody,
        'Chào\nnhóm',
      );
    });

    test('messages are oldest first, without duplicates; ties by id', () {
      final list = mentorChronological([
        MentorFeedback.fromJson(
          _fb(id: 'b', createdAt: '2026-12-07T10:00:00Z'),
        ),
        MentorFeedback.fromJson(
          _fb(id: 'c', createdAt: '2026-12-07T09:00:00Z'),
        ),
        MentorFeedback.fromJson(
          _fb(id: 'a', createdAt: '2026-12-07T10:00:00Z'),
        ),
        MentorFeedback.fromJson(
          _fb(id: 'c', createdAt: '2026-12-07T09:00:00Z'),
        ),
      ]);
      expect(list.map((i) => i.id), ['c', 'a', 'b']);
    });

    test(
      'a retry of the same text reuses its key; new text gets a new one',
      () {
        var n = 0;
        final keys = MentorSendKeys(() => 'k${n++}');
        expect(keys.keyFor('x'), 'k0');
        expect(keys.keyFor('x'), 'k0');
        expect(keys.keyFor('y'), 'k1');
        keys.done();
        expect(keys.keyFor('y'), 'k2');
      },
    );

    test('write failures name the reason', () {
      expect(mentorWriteFailureKey(_status(409)), contains('changed'));
      expect(mentorWriteFailureKey(_status(403)), contains('no longer write'));
    });
  });

  group('api', () {
    test(
      'a reply, a message and an acknowledgement send the web bodies',
      () async {
        final r = _recordingDio(
          (_) => {'success': true, 'data': <String, Object>{}},
        );
        final api = MentorAccessApi(r.dio);
        final a = _access();
        final root = MentorFeedback.fromJson(_fb(version: 4));
        await api.reply(a, root, '  Tốt  ', 'k1');
        await api.sendMessage(a, ' Chào nhóm ', 'k2');
        await api.acknowledge(a, root, '   ');
        // The default note is written in the app language.
        await api.acknowledge(a, root, '', locale: AppLocale.vi);
        expect(r.sent[0].path, '/projects/p1/mentor-access/a1/feedback');
        expect(r.sent[0].data, {
          'shareId': null,
          'replyToId': 'f1',
          'kind': 'MESSAGE',
          'body': 'Tốt',
          'creditRoles': <String>[],
          'clientKey': 'k1',
        });
        expect((r.sent[1].data as Map)['replyToId'], isNull);
        expect((r.sent[1].data as Map)['body'], 'Chào nhóm');
        expect(r.sent[2].method, 'PUT');
        expect(r.sent[2].path, '/projects/p1/mentor-access/a1/feedback/f1');
        expect(r.sent[2].data, {
          'expectedVersion': 4,
          'status': 'RESOLVED',
          'response': 'Reviewed and acknowledged progress report.',
        });
        expect(
          (r.sent[3].data as Map)['response'],
          'Đã xem và ghi nhận báo cáo tiến độ.',
        );
      },
    );

    test('a thread reads every page, but never loops forever', () async {
      final r = _recordingDio(
        (o) => {
          'success': true,
          'data': {
            'items': [
              if (o.queryParameters['page'] == 1) _fb(),
              _fb(
                id: 'r${o.queryParameters['page']}',
                replyToId: 'f1',
                mentor: true,
              ),
            ],
            'hasNext': true,
          },
        },
      );
      final t = await MentorAccessApi(r.dio).thread(_access(), 'f1');
      expect(r.sent, hasLength(MentorAccessApi.maxThreadPages));
      expect(r.sent.first.queryParameters['threadId'], 'f1');
      expect(t!.root.id, 'f1');
      expect(t.replies, hasLength(MentorAccessApi.maxThreadPages));
    });

    test('a thread whose root is gone is null', () async {
      final r = _recordingDio(
        (_) => {
          'success': true,
          'data': {'items': <Object>[], 'hasNext': false},
        },
      );
      expect(await MentorAccessApi(r.dio).thread(_access(), 'f1'), isNull);
    });
  });

  group('screens', () {
    Future<_Api> pumpThread(WidgetTester tester, _Api api) async {
      await pumpScreen(
        tester,
        const MentorThreadScreen(projectId: 'p1', rootId: 'f1'),
        overrides: [mentorAccessApiProvider.overrideWithValue(api)],
      );
      return api;
    }

    testWidgets(
      'a progress report can be answered and acknowledged in the app',
      (
        tester,
      ) async {
        final api = await pumpThread(
          tester,
          _Api(
            grant: _access(),
            root: _fb(version: 2),
            replies: [
              _fb(id: 'r1', replyToId: 'f1', mentor: true, body: 'Cố lên'),
            ],
          ),
        );
        expect(find.text('Báo cáo tiến độ 07/12/2026'), findsOneWidget);
        expect(find.text('Needs response'), findsOneWidget);
        expect(find.text('Cố lên'), findsOneWidget);
        await tester.enterText(find.byType(TextField), '  Làm tiếp phần đo  ');
        await tester.pump();
        await tester.tap(find.byTooltip('Send'));
        await tester.pumpAndSettle();
        expect(api.replied.single.$1, 'Làm tiếp phần đo');
        expect(find.text('Reply sent.'), findsOneWidget);
        // The box is cleared; acknowledging now uses the default note.
        tester
            .state<ScaffoldMessengerState>(find.byType(ScaffoldMessenger))
            .removeCurrentSnackBar();
        await tester.pumpAndSettle();
        await tester.tap(find.text('Acknowledge & complete'));
        await tester.pumpAndSettle();
        expect(api.acknowledged.single, (2, ''));
      },
    );

    testWidgets('a failed reply keeps the text and says why', (tester) async {
      final api = _Api(grant: _access(), root: _fb())..failWith = _status(409);
      await pumpThread(tester, api);
      await tester.enterText(find.byType(TextField), 'Nhận xét');
      await tester.pump();
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
      expect(find.text('Nhận xét'), findsOneWidget);
      expect(find.textContaining('changed in the meantime'), findsOneWidget);
    });

    testWidgets('a closed thread has no reply box', (tester) async {
      await pumpThread(
        tester,
        _Api(
          grant: _access(),
          root: _fb(status: 'RESOLVED'),
        ),
      );
      expect(find.byType(TextField), findsNothing);
      expect(find.text('This discussion is closed.'), findsOneWidget);
    });

    testWidgets('no access and a missing thread are said plainly', (
      tester,
    ) async {
      await pumpThread(tester, _Api(root: _fb()));
      expect(find.text('No access'), findsOneWidget);
      await pumpThread(tester, _Api(grant: _access()));
      expect(find.text('Discussion not found'), findsOneWidget);
    });

    testWidgets('the team chat sends a message and shows the history', (
      tester,
    ) async {
      final api = _Api(
        grant: _access(),
        messageList: [
          _fb(
            id: 'x2',
            guidanceType: null,
            body: 'Em gửi bản mới',
            createdAt: '2026-12-08T10:00:00Z',
          ),
          _fb(
            id: 'x1',
            guidanceType: null,
            mentor: true,
            body: 'Chào nhóm',
            createdAt: '2026-12-08T09:00:00Z',
          ),
        ],
      );
      await pumpScreen(
        tester,
        const MentorChatScreen(projectId: 'p1'),
        overrides: [mentorAccessApiProvider.overrideWithValue(api)],
      );
      expect(find.text('Chào nhóm'), findsOneWidget);
      expect(find.text('Em gửi bản mới'), findsOneWidget);
      // Newest message nearest to the box.
      expect(
        tester.getTopLeft(find.text('Em gửi bản mới')).dy,
        greaterThan(tester.getTopLeft(find.text('Chào nhóm')).dy),
      );
      await tester.enterText(find.byType(TextField), 'Thứ 6 họp nhé');
      await tester.pump();
      await tester.tap(find.byTooltip('Send'));
      await tester.pumpAndSettle();
      expect(api.sentMessages.single.$1, 'Thứ 6 họp nhé');
    });

    testWidgets('the chat updates by itself and pauses in the background', (
      tester,
    ) async {
      final api = _Api(
        grant: _access(),
        messageList: [_fb(id: 'x1', guidanceType: null, body: 'Chào nhóm')],
      );
      await pumpScreen(
        tester,
        const MentorChatScreen(projectId: 'p1'),
        overrides: [mentorAccessApiProvider.overrideWithValue(api)],
      );
      expect(api.messageReads, 1);
      expect(api.readMarks, ['x1']);

      // A team member writes; it shows up without any tap.
      api.messageList = [
        ...api.messageList,
        _fb(
          id: 'x2',
          guidanceType: null,
          body: 'Em gửi bản mới',
          createdAt: '2026-12-09T10:00:00Z',
        ),
      ];
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(api.messageReads, 2);
      expect(find.text('Em gửi bản mới'), findsOneWidget);
      expect(api.readMarks, ['x1', 'x2']);

      // Nothing loads while the app is in the background.
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump(const Duration(seconds: 10));
      await tester.pumpAndSettle();
      expect(api.messageReads, 2);

      // Back in front: it catches up at once.
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(api.messageReads, 3);
      // The same latest message is not marked again.
      expect(api.readMarks, ['x1', 'x2']);
    });

    testWidgets(
      'a live message reloads the chat at once and the timer slows down',
      (
        tester,
      ) async {
        final api = _Api(
          grant: _access(),
          messageList: [_fb(id: 'x1', guidanceType: null, body: 'Chào nhóm')],
        );
        final live = FakeNotificationStream();
        await pumpScreen(
          tester,
          const MentorChatScreen(projectId: 'p1'),
          live: live,
          overrides: [mentorAccessApiProvider.overrideWithValue(api)],
        );
        expect(live.connections, 1);
        live.ready();
        await tester.pump();
        expect(api.messageReads, 1);

        // The team writes: the screen reloads on the event, no waiting.
        api.messageList = [
          ...api.messageList,
          _fb(
            id: 'x2',
            guidanceType: null,
            body: 'Em gửi bản mới',
            createdAt: '2026-12-09T10:00:00Z',
          ),
        ];
        live.emit(
          const NotificationStreamEvent(
            id: 'n1',
            type: 'MENTOR_CHAT_MESSAGE',
            targetKind: 'project',
            targetId: 'p1',
          ),
        );
        await tester.pumpAndSettle();
        expect(api.messageReads, 2);
        expect(find.text('Em gửi bản mới'), findsOneWidget);

        // Another project's message and other notifications do not reload it.
        live
          ..emit(
            const NotificationStreamEvent(
              id: 'n2',
              type: 'MENTOR_CHAT_MESSAGE',
              targetId: 'p9',
            ),
          )
          ..emit(
            const NotificationStreamEvent(
              id: 'n3',
              type: 'FORUM_REPLY',
              targetId: 'p1',
            ),
          );
        await tester.pumpAndSettle();
        expect(api.messageReads, 2);

        // While live, the 3-second timer only reloads every 30 seconds.
        await tester.pump(const Duration(seconds: 27));
        await tester.pumpAndSettle();
        expect(api.messageReads, 2);
        await tester.pump(const Duration(seconds: 6));
        await tester.pumpAndSettle();
        expect(api.messageReads, 3);

        // The connection drops: back to every 3 seconds, and it reconnects.
        live.drop();
        await tester.pump(const Duration(seconds: 3));
        await tester.pumpAndSettle();
        expect(api.messageReads, 4);
        expect(live.connections, 2);
        // Reconnected: whatever was missed meanwhile is loaded.
        live.ready();
        await tester.pumpAndSettle();
        expect(api.messageReads, 5);
      },
    );

    testWidgets('a thread picks up a reply from the team by itself', (
      tester,
    ) async {
      final api = _Api(grant: _access(), root: _fb());
      await pumpThread(tester, api);
      expect(find.text('No replies yet'), findsOneWidget);
      api.replies = [
        _fb(id: 'r1', replyToId: 'f1', guidanceType: null, body: 'Dạ em sửa'),
      ];
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      expect(find.text('Dạ em sửa'), findsOneWidget);
    });

    testWidgets('a read-only chat has no box', (tester) async {
      await pumpScreen(
        tester,
        const MentorChatScreen(projectId: 'p1'),
        overrides: [
          mentorAccessApiProvider.overrideWithValue(
            _Api(grant: _access(readOnly: true)),
          ),
        ],
      );
      expect(find.byType(TextField), findsNothing);
      expect(
        find.text('You can read this conversation but not write.'),
        findsOneWidget,
      );
    });

    testWidgets(
      'the guided team shows its members and opens work and chat in the app',
      (
        tester,
      ) async {
        await pumpScreen(
          tester,
          const MentorProjectScreen(projectId: 'p1'),
          overrides: [
            mentorAccessApiProvider.overrideWithValue(_Api(grant: _access())),
          ],
        );
        expect(find.text('Lê Anh Hòa'), findsOneWidget);
        expect(find.text('Team lead'), findsOneWidget);
        await tester.tap(find.text('Team chat'));
        await tester.pumpAndSettle();
        expect(
          find.text('route:/mentor-workspace/projects/p1/chat'),
          findsOneWidget,
        );
      },
    );

    testWidgets('no chat button without the chat permission', (tester) async {
      await pumpScreen(
        tester,
        const MentorProjectScreen(projectId: 'p1'),
        overrides: [
          mentorAccessApiProvider.overrideWithValue(
            _Api(grant: _access(permissions: const ['OVERVIEW_VIEW'])),
          ),
        ],
      );
      expect(find.text('Team chat'), findsNothing);
      expect(find.text('Team work'), findsOneWidget);
    });
  });

  group('home card', () {
    Future<void> pumpCard(WidgetTester tester, {required bool eligible}) =>
        pumpScreen(
          tester,
          const Scaffold(body: MentorHomeCard()),
          overrides: [
            lecturerWorkspaceEligibleProvider.overrideWith(
              (ref) async => eligible,
            ),
            mentorWorkspaceProvider.overrideWith(
              (ref, q) async => MentorWorkspaceData.fromJson({
                'summary': {'needsResponse': 1, 'waiting': 2, 'invitations': 0},
              }),
            ),
          ],
        );

    testWidgets('lecturers see their workspace on Home', (tester) async {
      await pumpCard(tester, eligible: true);
      expect(find.text('Lecturer Workspace'), findsOneWidget);
      expect(find.textContaining('1 need your response'), findsOneWidget);
      expect(find.textContaining('invitations'), findsNothing);
      await tester.tap(find.text('Lecturer Workspace'));
      await tester.pumpAndSettle();
      expect(find.text('route:/mentor-workspace'), findsOneWidget);
    });

    testWidgets('everyone else sees nothing', (tester) async {
      await pumpCard(tester, eligible: false);
      expect(find.text('Lecturer Workspace'), findsNothing);
    });
  });
}
