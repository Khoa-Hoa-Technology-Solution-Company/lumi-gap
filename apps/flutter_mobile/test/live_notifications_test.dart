import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/notifications/data/notification_stream.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/providers/live_notifications.dart';
import 'package:flutter_mobile/features/notifications/providers/push_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'auth_test_support.dart';
import 'support/live_fakes.dart';

class _Api implements NotificationsApi {
  List<AppNotification> items = [];
  int lists = 0;

  @override
  Future<List<AppNotification>> list({AppLocale locale = AppLocale.en}) async {
    lists++;
    return items;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Connects once and fails with [error] every time.
class _Failing implements NotificationStreamSource {
  _Failing(this.error);
  final Object error;
  int connections = 0;
  @override
  Stream<NotificationStreamEvent?> connect(CancelToken cancel) {
    connections++;
    return Stream.error(error);
  }
}

AppNotification _n(String id, String title, {bool read = false}) =>
    AppNotification(id: id, title: title, message: '', isRead: read, createdAt: '2026-12-09T10:00:00Z');

const _chat = NotificationStreamEvent(id: 'n1', type: 'MENTOR_CHAT_MESSAGE', targetKind: 'project', targetId: 'p1');

Future<ProviderContainer> _pump(WidgetTester tester, NotificationStreamSource source, _Api api) async {
  final key = GlobalKey();
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        authControllerProvider.overrideWith(() => FakeAuthController(testUser())),
        notificationStreamSourceProvider.overrideWithValue(source),
        notificationsApiProvider.overrideWithValue(api),
      ],
      child: MaterialApp(
        scaffoldMessengerKey: appScaffoldMessengerKey,
        locale: AppLocale.en.locale,
        supportedLocales: AppLocale.supportedLocales,
        localizationsDelegates: appLocalizationsDelegates,
        home: Consumer(
          key: key,
          builder: (context, ref, _) {
            // The app root keeps the controller alive, as app.dart does.
            ref.watch(liveNotificationsProvider);
            return const Scaffold(body: Text('home'));
          },
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  return ProviderScope.containerOf(key.currentContext!);
}

void main() {
  group('parseSse', () {
    test('reads named events, joins data lines and skips heartbeats', () async {
      const body = ': heartbeat 1\n\nevent: ready\ndata: {}\n\nevent: notification\ndata: {"id":\ndata: "n1"}\n\ndata: plain\n\n';
      // Split mid-line, as the network does.
      final bytes = utf8.encode(body);
      final chunks = Stream.fromIterable([bytes.sublist(0, 30), bytes.sublist(30, 61), bytes.sublist(61)]);
      final frames = await parseSse(chunks).toList();
      expect(frames, [
        (event: 'ready', data: '{}'),
        (event: 'notification', data: '{"id":\n"n1"}'),
        (event: 'message', data: 'plain'),
      ]);
    });
  });

  group('live notifications', () {
    testWidgets('connects when signed in and shows a banner for a new notification', (tester) async {
      final live = FakeNotificationStream();
      final api = _Api()..items = [_n('n1', 'Nhóm vừa gửi tin nhắn')];
      final container = await _pump(tester, live, api);
      expect(live.connections, 1);
      live.ready();
      await tester.pump();
      expect(container.read(liveNotificationsProvider).connected, isTrue);

      live.emit(_chat);
      await tester.pumpAndSettle();
      expect(find.text('Nhóm vừa gửi tin nhắn'), findsOneWidget);
      expect(find.text('View'), findsOneWidget);
      // The push of the same notification will not show it a second time.
      expect(container.read(liveNotificationsProvider.notifier).markShown('n1'), isFalse);

      // The same event again (a retry) does not show a second banner.
      final before = api.lists;
      live.emit(_chat);
      await tester.pumpAndSettle();
      expect(api.lists, before);
    });

    testWidgets('no banner for a message in the conversation on screen, or one already read', (tester) async {
      final live = FakeNotificationStream();
      final api = _Api()..items = [_n('n1', 'Tin nhắn'), _n('n2', 'Đã đọc', read: true), _n('n3', 'Bài viết mới')];
      final container = await _pump(tester, live, api);
      live.ready();
      container.read(openConversationsProvider.notifier).add('p1');
      live
        ..emit(_chat)
        ..emit(const NotificationStreamEvent(id: 'n2', type: 'FORUM_REPLY'));
      await tester.pumpAndSettle();
      expect(find.byType(SnackBar), findsNothing);
      // Still counted: the open screen reloads from the same event.
      expect(container.read(liveNotificationsProvider).seq, 2);

      // Something else about the same project still shows.
      live.emit(const NotificationStreamEvent(id: 'n3', type: 'FORUM_REPLY', targetId: 'p1'));
      await tester.pumpAndSettle();
      expect(find.text('Bài viết mới'), findsOneWidget);
    });

    testWidgets('reconnects with growing delays and tells screens to catch up', (tester) async {
      final live = FakeNotificationStream();
      final container = await _pump(tester, live, _Api());
      live.ready();
      await tester.pump();
      final seq = container.read(liveNotificationsProvider).seq;

      live.drop();
      await tester.pump();
      expect(container.read(liveNotificationsProvider).connected, isFalse);
      await tester.pump(const Duration(milliseconds: 999));
      expect(live.connections, 1);
      await tester.pump(const Duration(milliseconds: 1));
      expect(live.connections, 2);
      // Dropped again before it was ready: the next wait is longer.
      live.drop();
      await tester.pump(const Duration(milliseconds: 1999));
      expect(live.connections, 2);
      await tester.pump(const Duration(milliseconds: 1));
      expect(live.connections, 3);

      live.ready();
      await tester.pump();
      final state = container.read(liveNotificationsProvider);
      expect(state.connected, isTrue);
      expect(state.seq, seq + 1);
      expect(state.event, isNull);
    });

    testWidgets('stops in the background and reconnects in front', (tester) async {
      final live = FakeNotificationStream();
      await _pump(tester, live, _Api());
      live.ready();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump(const Duration(minutes: 1));
      expect(live.isOpen, isFalse);
      expect(live.connections, 1);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(live.connections, 2);
      expect(live.isOpen, isTrue);
    });

    testWidgets('a server without the stream is not asked again', (tester) async {
      final source = _Failing(const NotificationStreamUnsupported());
      await _pump(tester, source, _Api());
      await tester.pump(const Duration(minutes: 2));
      expect(source.connections, 1);
    });

    testWidgets('other failures keep retrying, at most every 30 seconds', (tester) async {
      final source = _Failing(Exception('offline'));
      await _pump(tester, source, _Api());
      // 1 + 2 + 4 + 8 + 16 + 30 + 30 seconds.
      await tester.pump(const Duration(seconds: 91));
      expect(source.connections, 8);
    });
  });
}
