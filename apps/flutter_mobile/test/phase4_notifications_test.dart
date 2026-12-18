import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/app_theme.dart';
import 'package:flutter_mobile/features/admin/data/admin_api.dart';
import 'package:flutter_mobile/features/admin/presentation/admin_pipeline_tab.dart';
import 'package:flutter_mobile/features/admin/presentation/admin_sync_screen.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/domain/notification_destination.dart';
import 'package:flutter_mobile/features/notifications/presentation/notifications_screen.dart';
import 'package:flutter_mobile/features/rankings/data/rankings_api.dart';
import 'package:flutter_mobile/features/rankings/presentation/rankings_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import 'auth_test_support.dart';

class _FakeNotificationsApi extends Fake implements NotificationsApi {
  _FakeNotificationsApi(this.items);

  List<AppNotification> items;
  int markAllCalls = 0;
  final List<String> markedRead = [];
  Object? markReadError;

  int listCalls = 0;

  @override
  Future<List<AppNotification>> list({AppLocale locale = AppLocale.en}) async {
    listCalls++;
    return items;
  }

  @override
  Future<void> markAllRead() async {
    markAllCalls++;
    items = [
      for (final n in items)
        AppNotification(
          id: n.id,
          title: n.title,
          message: n.message,
          isRead: true,
          createdAt: n.createdAt,
          targetKind: n.targetKind,
          targetId: n.targetId,
        ),
    ];
  }

  @override
  Future<void> markRead(String id) async {
    markedRead.add(id);
    // ignore: only_throw_errors, the test injects whatever the API may throw
    if (markReadError != null) throw markReadError!;
  }
}

AppNotification _n(
  String id, {
  bool isRead = false,
  String? kind,
  String? targetId,
}) =>
    AppNotification(
      id: id,
      title: 'Title $id',
      message: 'Message $id',
      isRead: isRead,
      createdAt: '2026-10-31T10:00:00Z',
      targetKind: kind,
      targetId: targetId,
    );

Future<void> _pump(WidgetTester tester, _FakeNotificationsApi api) async {
  tester.view
    ..physicalSize = const Size(412, 1600)
    ..devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final router = GoRouter(
    initialLocation: '/notifications',
    routes: [
      GoRoute(
        path: '/notifications',
        builder: (_, _) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/paper/:id',
        builder: (_, state) =>
            Scaffold(body: Text('paper ${state.pathParameters['id']}')),
      ),
    ],
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    ProviderScope(
      key: UniqueKey(),
      overrides: [
        notificationsApiProvider.overrideWithValue(api),
        authControllerProvider.overrideWith(() => FakeAuthController(testUser())),
      ],
      child: MaterialApp.router(
        locale: AppLocale.en.locale,
        supportedLocales: AppLocale.supportedLocales,
        localizationsDelegates: appLocalizationsDelegates,
        theme: AppTheme.lightTheme,
        routerConfig: router,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

IconButton _readAll(WidgetTester tester) => tester.widget<IconButton>(
      find.ancestor(
        of: find.byTooltip('Read all'),
        matching: find.byType(IconButton),
      ),
    );

/// An unread row can be swiped; a read one cannot.
final Finder _swipeable = find.descendant(
  of: find.byKey(const ValueKey('notification-1')),
  matching: find.byType(Dismissible),
);

void main() {
  group('notification kinds', () {
    test('internal codes become readable labels, unknown ones none', () {
      expect(notificationKindLabel('forum_post'), 'Discussion');
      expect(notificationKindLabel('community'), 'Community');
      expect(notificationKindLabel('gap_analysis'), 'Research gap');
      expect(notificationKindLabel('project_chat'), 'Project');
      expect(notificationKindLabel('something_new'), isNull);
      expect(notificationKindLabel(null), isNull);
    });

    test('a target with a mobile screen opens it, as the web routes it', () {
      String? route(AppNotification n) {
        final destination = notificationDestination(n, isAdmin: false);
        return destination == null ? null : notificationAppRoute(destination);
      }

      expect(route(_n('1', kind: 'paper', targetId: 'p1')), '/paper/p1');
      expect(route(_n('1', kind: 'paper')), isNull);
      expect(route(_n('1', kind: 'paper', targetId: '')), isNull);
      expect(route(_n('1', kind: 'community', targetId: 'c1')), '/communities/c1');
      expect(route(_n('1', kind: 'forum_post', targetId: 'f 1')), '/forum/post/f%201');
      expect(route(_n('1', kind: 'review_request', targetId: 'r1')), '/review-requests/r1');
      // Without an id, or with a kind the web does not route, nothing opens.
      expect(route(_n('1', kind: 'forum_post')), isNull);
      expect(route(_n('1', kind: 'mystery_kind', targetId: 'x')), isNull);
    });
  });

  group('notifications screen', () {
    testWidgets('the list reloads itself while watched, and stops when disposed',
        (tester) async {
      final api = _FakeNotificationsApi([_n('1')]);
      final container = ProviderContainer(
        overrides: [notificationsApiProvider.overrideWithValue(api)],
      );
      final sub = container.listen(notificationsProvider, (_, _) {});
      await tester.pump();
      expect(api.listCalls, 1);
      // A notification created meanwhile (a report ready) shows up.
      api.items = [_n('2'), _n('1')];
      await tester.pump(notificationsRefreshInterval);
      await tester.pump();
      expect(api.listCalls, 2);
      expect(container.read(notificationsProvider).value, hasLength(2));
      sub.close();
      container.dispose();
      await tester.pump(notificationsRefreshInterval * 3);
      expect(api.listCalls, 2);
    });

    testWidgets('opening the screen reloads a list kept alive by the bell',
        (tester) async {
      final api = _FakeNotificationsApi([_n('1')]);
      final container = ProviderContainer(
        overrides: [
          notificationsApiProvider.overrideWithValue(api),
          authControllerProvider.overrideWith(() => FakeAuthController(testUser())),
        ],
      );
      // The bell on Home has loaded the list before.
      final bell = container.listen(notificationsProvider, (_, _) {});
      await tester.pump();
      expect(api.listCalls, 1);

      // A report became ready since; the user opens the screen.
      api.items = [_n('2'), _n('1')];
      tester.view
        ..physicalSize = const Size(412, 1600)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            locale: AppLocale.en.locale,
            supportedLocales: AppLocale.supportedLocales,
            localizationsDelegates: appLocalizationsDelegates,
            theme: AppTheme.lightTheme,
            home: const NotificationsScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(api.listCalls, 2);
      expect(find.text('Title 2'), findsOneWidget);

      // Disposed before the test ends: no reload timer is left pending.
      await tester.pumpWidget(const SizedBox());
      bell.close();
      container.dispose();
    });

    testWidgets('no raw kind code is shown', (tester) async {
      final api = _FakeNotificationsApi([
        _n('1', kind: 'forum_post'),
        _n('2', kind: 'mystery_kind'),
      ]);
      await _pump(tester, api);
      expect(find.textContaining('Discussion'), findsOneWidget);
      expect(find.textContaining('forum_post'), findsNothing);
      expect(find.textContaining('mystery_kind'), findsNothing);
    });

    testWidgets('"Read all" is off when nothing is unread', (tester) async {
      final api = _FakeNotificationsApi([_n('1', isRead: true)]);
      await _pump(tester, api);
      expect(_readAll(tester).onPressed, isNull);
    });

    testWidgets('"Read all" runs once and then turns off', (tester) async {
      final semantics = tester.ensureSemantics();
      final api = _FakeNotificationsApi([_n('1'), _n('2')]);
      await _pump(tester, api);
      // Unread is said to screen readers, not only drawn as a dot.
      expect(find.bySemanticsLabel(RegExp('^Unread')), findsNWidgets(2));
      await tester.tap(find.byTooltip('Read all'));
      await tester.pumpAndSettle();
      expect(api.markAllCalls, 1);
      expect(find.bySemanticsLabel(RegExp('^Unread')), findsNothing);
      expect(_readAll(tester).onPressed, isNull);
      semantics.dispose();
    });

    testWidgets('a failed "mark as read" still opens the paper and says so',
        (tester) async {
      final api = _FakeNotificationsApi([
        _n('1', kind: 'paper', targetId: 'p1'),
      ])
        ..markReadError = httpFailure(500);
      await _pump(tester, api);
      await tester.tap(find.text('Title 1'));
      await tester.pumpAndSettle();
      expect(api.markedRead, ['1']);
      expect(find.text('paper p1'), findsOneWidget);
      expect(find.textContaining('Exception'), findsNothing);
    });

    testWidgets('swiping an unread row marks it read once, without opening',
        (tester) async {
      final api = _FakeNotificationsApi([
        _n('1', kind: 'paper', targetId: 'p1'),
      ]);
      await _pump(tester, api);
      expect(_swipeable, findsOneWidget);
      await tester.drag(find.text('Title 1'), const Offset(-400, 0));
      await tester.pumpAndSettle();
      expect(api.markedRead, ['1']);
      // Stays in the list (there is no delete), now read, and not opened.
      expect(find.text('Title 1'), findsOneWidget);
      expect(_swipeable, findsNothing);
      expect(find.text('paper p1'), findsNothing);
    });

    testWidgets('a failed swipe shows the row unread again and says so',
        (tester) async {
      final api = _FakeNotificationsApi([_n('1')])
        ..markReadError = httpFailure(500);
      await _pump(tester, api);
      await tester.drag(find.text('Title 1'), const Offset(-400, 0));
      await tester.pumpAndSettle();
      expect(api.markedRead, ['1']);
      expect(_swipeable, findsOneWidget);
      expect(find.text('Something went wrong. Please try again.'), findsOneWidget);
    });

    testWidgets('a read row cannot be swiped', (tester) async {
      final api = _FakeNotificationsApi([_n('1', isRead: true)]);
      await _pump(tester, api);
      expect(find.text('Title 1'), findsOneWidget);
      expect(_swipeable, findsNothing);
    });

    testWidgets('long-press offers Open and Mark as read', (tester) async {
      final api = _FakeNotificationsApi([
        _n('1', kind: 'paper', targetId: 'p1'),
      ]);
      await _pump(tester, api);
      await tester.longPress(find.text('Title 1'));
      await tester.pumpAndSettle();
      expect(find.text('Open'), findsOneWidget);
      await tester.tap(find.text('Mark as read'));
      await tester.pumpAndSettle();
      expect(api.markedRead, ['1']);
      expect(find.text('paper p1'), findsNothing);
    });

    testWidgets('a read notification is not marked again', (tester) async {
      final api = _FakeNotificationsApi([
        _n('1', isRead: true, kind: 'paper', targetId: 'p1'),
      ]);
      await _pump(tester, api);
      await tester.tap(find.text('Title 1'));
      await tester.pumpAndSettle();
      expect(api.markedRead, isEmpty);
      expect(find.text('paper p1'), findsOneWidget);
    });
  });

  group('leaderboard subtitle', () {
    Future<String?> subtitleFor(WidgetTester tester, RankingUser user) async {
      String? result;
      await tester.pumpWidget(
        MaterialApp(
          locale: AppLocale.en.locale,
          supportedLocales: AppLocale.supportedLocales,
          localizationsDelegates: appLocalizationsDelegates,
          home: Builder(
            builder: (context) {
              result = rankingSubtitle(context, user);
              return const SizedBox();
            },
          ),
        ),
      );
      return result;
    }

    RankingUser user({String? university, String role = ''}) => RankingUser(
          rank: 1,
          name: 'A',
          role: role,
          points: 0,
          credits: 0,
          university: university,
        );

    testWidgets('joins what is known, never a stray dash', (tester) async {
      expect(
        await subtitleFor(
          tester,
          user(university: 'FPT University', role: 'lecturer'),
        ),
        'FPT University · Lecturer',
      );
      expect(await subtitleFor(tester, user(role: 'student')), 'Student');
      expect(await subtitleFor(tester, user(university: '  ')), isNull);
      expect(await subtitleFor(tester, user(role: 'admin')), isNull);
    });
  });

  test('sync run status: the backend values, never a raw code', () {
    expect(syncRunStatus('succeeded'), ('Succeeded', SyncRunTone.success));
    expect(syncRunStatus('failed'), ('Failed', SyncRunTone.error));
    expect(syncRunStatus('running'), ('Running', SyncRunTone.active));
    expect(syncRunStatus('cancelled'), ('Cancelled', SyncRunTone.neutral));
    expect(syncRunStatus('SUCCEEDED').$2, SyncRunTone.success);
    expect(syncRunStatus('weird'), ('Unknown', SyncRunTone.neutral));
  });

  test('a queue with failed jobs is never shown as healthy', () {
    PipelineQueueStatus q({
      int failed = 0,
      bool backlogged = false,
      bool hasFailures = false,
    }) =>
        PipelineQueueStatus(
          name: 'q',
          label: 'Q',
          waiting: 0,
          active: 0,
          failed: failed,
          isBacklogged: backlogged,
          hasFailures: hasFailures,
        );
    expect(queueHealth(q()), QueueHealth.healthy);
    expect(queueHealth(q(failed: 1)), QueueHealth.failing);
    expect(queueHealth(q(hasFailures: true)), QueueHealth.failing);
    expect(queueHealth(q(backlogged: true)), QueueHealth.backlogged);
    expect(queueHealth(q(failed: 2, backlogged: true)), QueueHealth.failing);
  });

  test('sync form: every field must parse, nothing falls back silently', () {
    expect(
      syncFormErrors(searchText: 'llm', yearFrom: '2020', maxPages: '1'),
      isEmpty,
    );
    final bad = syncFormErrors(
      searchText: '  ',
      yearFrom: 'abc',
      maxPages: '0',
    );
    expect(bad.keys, containsAll(['searchText', 'yearFrom', 'maxPages']));
    expect(
      syncFormErrors(searchText: 'x', yearFrom: '1899', maxPages: '51').keys,
      containsAll(['yearFrom', 'maxPages']),
    );
    expect(
      syncFormErrors(searchText: 'x', yearFrom: '2100', maxPages: '50'),
      isEmpty,
    );
  });

  test('notifications are grouped by day, newest groups first', () {
    final now = DateTime(2026, 11, 16, 9);
    AppNotification at(String id, DateTime t) =>
        _n(id).copyWithCreatedAt(t.toUtc().toIso8601String());
    final groups = groupNotificationsByDay([
      at('a', DateTime(2026, 11, 16, 8)),
      at('b', DateTime(2026, 11, 15, 23)),
      at('c', DateTime(2026, 11, 2)),
      _n('d').copyWithCreatedAt('not a date'),
    ], now);
    expect(groups.map((g) => g.$1), ['Today', 'Yesterday', 'Earlier']);
    expect(groups.last.$2.map((n) => n.id), ['c', 'd']);
  });

  test('the icon comes from the kind, never from the words of the title', () {
    expect(notificationIcon('report'), LucideIcons.fileText);
    expect(notificationIcon('forum_post'), LucideIcons.messagesSquare);
    expect(notificationIcon('mystery'), LucideIcons.bell);
  });

  group('rank points', () {
    const list = [
      RankingUser(rank: 1, name: 'A', role: 'lecturer', points: 5000, credits: 0),
      RankingUser(rank: 2, name: 'Tran Thi B', role: 'student', points: 1000, credits: 0),
    ];
    test("the user's own row gives the points the rank is based on", () {
      expect(
        rankPoints(rank: 2, name: 'Tran Thi B', list: list, profilePoints: 7),
        1000,
      );
    });
    test('outside the top list, the profile points are used', () {
      expect(
        rankPoints(rank: 40, name: 'Tran Thi B', list: list, profilePoints: 7),
        7,
      );
      // Same rank, other name: not the user's row.
      expect(rankPoints(rank: 2, name: 'Someone', list: list, profilePoints: 7), 7);
    });
  });
}

extension on AppNotification {
  AppNotification copyWithCreatedAt(String createdAt) => AppNotification(
        id: id,
        title: title,
        message: message,
        type: type,
        targetKind: targetKind,
        targetId: targetId,
        isRead: isRead,
        createdAt: createdAt,
      );
}
