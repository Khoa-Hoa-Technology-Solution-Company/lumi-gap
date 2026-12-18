import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/notifications/data/notification_stream.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/providers/push_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class LiveNotificationsState {
  const LiveNotificationsState({this.connected = false, this.event, this.seq = 0});

  /// The stream is open: screens can slow their own reloads down.
  final bool connected;

  /// The latest event, and a counter that moves on each event and on each
  /// reconnect (when events may have been missed, `event` is null).
  final NotificationStreamEvent? event;
  final int seq;
}

final liveNotificationsProvider =
    NotifierProvider<LiveNotifications, LiveNotificationsState>(LiveNotifications.new);

/// Projects whose lecturer conversation is on screen right now: a message
/// there is already visible, so it gets no banner.
final openConversationsProvider = NotifierProvider<OpenConversations, Set<String>>(OpenConversations.new);

class OpenConversations extends Notifier<Set<String>> {
  @override
  Set<String> build() => const {};
  void add(String projectId) {
    if (ref.mounted) state = {...state, projectId};
  }

  void remove(String projectId) {
    if (ref.mounted) state = {...state}..remove(projectId);
  }
}

/// Keeps one live connection to the server while signed in and the app is
/// in front, so a new notification shows up at once: the bell count, a
/// banner, and the conversation screen that it belongs to.
///
/// Reconnects with backoff (1 s up to 30 s); a reconnect also tells the
/// screens to catch up, since events may have been missed. Paused in the
/// background, where push takes over.
class LiveNotifications extends Notifier<LiveNotificationsState> {
  static const maxBackoff = Duration(seconds: 30);

  CancelToken? _cancel;
  StreamSubscription<NotificationStreamEvent?>? _sub;
  Timer? _retry;
  AppLifecycleListener? _lifecycle;
  var _attempt = 0;
  var _foreground = true;
  var _unsupported = false;
  final _shown = <String>{};

  @override
  LiveNotificationsState build() {
    _lifecycle = AppLifecycleListener(onStateChange: _onLifecycle);
    ref
      ..onDispose(() {
        _stop();
        _lifecycle?.dispose();
      })
      ..listen(currentUserProvider.select((u) => u?.id), (previous, next) {
        _stop();
        _unsupported = false;
        _shown.clear();
        if (next != null) _open();
      });
    if (ref.read(currentUserProvider) != null) unawaited(Future.microtask(_open));
    return const LiveNotificationsState();
  }

  void _onLifecycle(AppLifecycleState s) {
    final front = s == AppLifecycleState.resumed;
    if (front == _foreground) return;
    _foreground = front;
    if (front) {
      _unsupported = false;
      _attempt = 0;
      _open();
    } else {
      _stop();
    }
  }

  void _stop() {
    _retry?.cancel();
    _retry = null;
    unawaited(_sub?.cancel());
    _sub = null;
    _cancel?.cancel();
    _cancel = null;
    if (ref.mounted && state.connected) state = LiveNotificationsState(event: state.event, seq: state.seq);
  }

  void _open() {
    if (!ref.mounted || _sub != null || _unsupported || !_foreground || ref.read(currentUserProvider) == null) return;
    _retry?.cancel();
    _retry = null;
    final cancel = _cancel = CancelToken();
    _sub = ref.read(notificationStreamSourceProvider).connect(cancel).listen(
      (event) => event == null ? _onReady() : _onEvent(event),
      onError: (Object e) => _closed(unsupported: e is NotificationStreamUnsupported),
      onDone: _closed,
      cancelOnError: true,
    );
  }

  void _closed({bool unsupported = false}) {
    if (!ref.mounted) return;
    _sub = null;
    _cancel = null;
    if (unsupported) _unsupported = true;
    if (state.connected) state = LiveNotificationsState(event: state.event, seq: state.seq);
    if (_unsupported || !_foreground || ref.read(currentUserProvider) == null) return;
    final ms = 1000 * (1 << _attempt.clamp(0, 5));
    _attempt++;
    final delay = Duration(milliseconds: ms) > maxBackoff ? maxBackoff : Duration(milliseconds: ms);
    _retry = Timer(delay, () {
      _retry = null;
      _open();
    });
  }

  void _onReady() {
    final reconnect = _attempt > 0 || state.seq > 0;
    _attempt = 0;
    state = LiveNotificationsState(connected: true, event: reconnect ? null : state.event, seq: reconnect ? state.seq + 1 : state.seq);
    if (reconnect) ref.invalidate(notificationsProvider);
  }

  void _onEvent(NotificationStreamEvent event) {
    state = LiveNotificationsState(connected: true, event: event, seq: state.seq + 1);
    ref.invalidate(notificationsProvider);
    if (event.isMentoring && ref.read(openConversationsProvider).contains(event.targetId)) return;
    unawaited(_banner(event));
  }

  /// Records that a notification was shown as a banner; false if it already
  /// was (the push of the same notification arrives too).
  bool markShown(String id) {
    if (id.isEmpty) return true;
    if (_shown.contains(id)) return false;
    if (_shown.length > 200) _shown.remove(_shown.first);
    _shown.add(id);
    return true;
  }

  Future<void> _banner(NotificationStreamEvent event) async {
    if (!markShown(event.id)) return;
    AppNotification? item;
    try {
      final list = await ref.read(notificationsApiProvider).list(locale: ref.read(appLocaleProvider));
      item = list.where((n) => n.id == event.id).firstOrNull;
    } on Object catch (_) {
      return;
    }
    if (item == null || item.isRead || !ref.mounted) return;
    final messenger = appScaffoldMessengerKey.currentState;
    final context = appScaffoldMessengerKey.currentContext;
    if (messenger == null || context == null || !context.mounted) return;
    final found = item;
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 5),
          content: Text(found.title, maxLines: 2, overflow: TextOverflow.ellipsis),
          action: SnackBarAction(
            label: context.t('View'),
            onPressed: () => unawaited(ref.read(pushControllerProvider.notifier).openStored(found)),
          ),
        ),
      );
  }
}
