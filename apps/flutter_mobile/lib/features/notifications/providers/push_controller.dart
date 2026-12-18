import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/core/router/app_router.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_access_api.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/data/push_messaging.dart';
import 'package:flutter_mobile/features/notifications/data/push_registration.dart';
import 'package:flutter_mobile/features/notifications/domain/notification_destination.dart';
import 'package:flutter_mobile/features/notifications/providers/live_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Shows a snackbar from outside the widget tree (a push in the foreground).
final GlobalKey<ScaffoldMessengerState> appScaffoldMessengerKey = GlobalKey<ScaffoldMessengerState>();

class PushState {
  const PushState({
    this.available = false,
    this.permission = PushPermission.notDetermined,
    this.promptDismissed = false,
  });

  /// Firebase is configured on this build and initialised.
  final bool available;
  final PushPermission permission;

  /// The person chose "Not now" on the Notifications screen card.
  final bool promptDismissed;

  /// Offer to turn push on: available, not granted yet, not dismissed.
  bool get shouldOffer => available && permission != PushPermission.granted && !promptDismissed;

  PushState copyWith({bool? available, PushPermission? permission, bool? promptDismissed}) => PushState(
        available: available ?? this.available,
        permission: permission ?? this.permission,
        promptDismissed: promptDismissed ?? this.promptDismissed,
      );
}

final pushControllerProvider = NotifierProvider<PushController, PushState>(PushController.new);

/// What the screens need from push: whether to offer it, asking permission,
/// and opening the screen a tapped push points at. Token registration lives
/// in [PushRegistration], which the auth controller drives.
class PushController extends Notifier<PushState> {
  static const _dismissedKey = 'push_prompt_dismissed';
  static const _storage = FlutterSecureStorage();

  final List<StreamSubscription<Object?>> _subscriptions = [];

  @override
  PushState build() {
    ref
      ..onDispose(() {
        for (final s in _subscriptions) {
          unawaited(s.cancel());
        }
      })
      // Pushes are written in the app language: a new language re-sends the
      // token. Here, not in the registration provider, because the app root
      // keeps this controller listened to, so the listener never pauses.
      ..listen(appLocaleProvider, (previous, next) {
        if (previous != next) unawaited(ref.read(pushRegistrationProvider).refresh());
      });
    unawaited(_start());
    return const PushState();
  }

  PushMessaging get _push => ref.read(pushMessagingProvider);

  Future<void> _start() async {
    final available = await ref.read(pushRegistrationProvider).start();
    var dismissed = false;
    try {
      dismissed = await _storage.read(key: _dismissedKey) == 'true';
    } on Object catch (_) {}
    if (!available) {
      state = state.copyWith(available: false, promptDismissed: dismissed);
      return;
    }
    state = state.copyWith(available: true, permission: await _push.permission(), promptDismissed: dismissed);
    _subscriptions
      ..add(_push.onForeground.listen(_showForeground))
      ..add(_push.onOpened.listen(openFromPush));
    final initial = await _push.initialOpened();
    if (initial != null) unawaited(openFromPush(initial));
  }

  /// Asks for permission (Android 13+), from the Notifications screen card.
  Future<PushPermission> requestPermission() async {
    if (!state.available) return PushPermission.denied;
    final permission = await _push.requestPermission();
    state = state.copyWith(permission: permission);
    if (permission == PushPermission.granted) unawaited(ref.read(pushRegistrationProvider).refresh());
    return permission;
  }

  Future<void> dismissPrompt() async {
    state = state.copyWith(promptDismissed: true);
    try {
      await _storage.write(key: _dismissedKey, value: 'true');
    } on Object catch (_) {}
  }

  static AppNotification _notificationOf(PushMessage message) => AppNotification(
        id: message.data['notificationId'] ?? '',
        title: message.title ?? '',
        message: message.body ?? '',
        isRead: false,
        createdAt: '',
        type: message.data['type'],
        targetKind: message.data['targetKind'],
        targetId: message.data['targetId'],
        paperId: message.data['paperId'],
      );

  /// Opens what the push is about (or the Notifications list) and marks it
  /// read. Signed out, the router sends the person to sign in first and
  /// brings them back here.
  ///
  /// Same destination as the web (`notificationDestination`): the push only
  /// carries the target, so the stored notification, with every id the rules
  /// need, is looked up first when signed in. A web-only destination opens
  /// the "continue on the web" page.
  Future<void> openFromPush(PushMessage message) async {
    var item = _notificationOf(message);
    final user = ref.read(currentUserProvider);
    if (item.id.isNotEmpty && user != null) {
      try {
        final stored = await ref.read(notificationsApiProvider).list();
        item = stored.where((n) => n.id == item.id).firstOrNull ?? item;
      } on Object catch (_) {
        // Offline: the push data alone still leads somewhere sensible.
      }
    }
    await openStored(item);
  }

  /// Opens what a notification is about and marks it read: a tapped push,
  /// or the banner of a live notification.
  Future<void> openStored(AppNotification item) async {
    final user = ref.read(currentUserProvider);
    final destination = await notificationDestinationFor(item, isAdmin: user?.role == UserRole.admin, guides: (id) async => await ref.read(mentorAccessApiProvider).access(id) != null);
    final route = destination == null ? '/notifications' : notificationAppRoute(destination) ?? destination;
    unawaited(ref.read(routerProvider).push(route));
    if (item.id.isNotEmpty && user != null) {
      unawaited(ref.read(notificationsApiProvider).markRead(item.id).then<void>((_) {}, onError: (_) {}));
    }
    ref.invalidate(notificationsProvider);
  }

  void _showForeground(PushMessage message) {
    ref.invalidate(notificationsProvider);
    final title = message.title;
    // The live stream may have shown this one already.
    if (!ref.read(liveNotificationsProvider.notifier).markShown(message.data['notificationId'] ?? '')) return;
    final messenger = appScaffoldMessengerKey.currentState;
    final context = appScaffoldMessengerKey.currentContext;
    if (title == null || title.isEmpty || messenger == null || context == null) return;
    messenger.showSnackBar(
      SnackBar(
        content: Text(title, maxLines: 2, overflow: TextOverflow.ellipsis),
        action: SnackBarAction(label: context.t('View'), onPressed: () => unawaited(openFromPush(message))),
      ),
    );
  }
}
