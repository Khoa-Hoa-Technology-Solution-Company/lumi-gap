import 'dart:async';
import 'dart:developer';

import 'package:flutter_mobile/core/i18n/app_locale.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/data/push_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

final pushRegistrationProvider = Provider<PushRegistration>((ref) {
  final registration = PushRegistration(
    ref.watch(pushMessagingProvider),
    () => ref.read(notificationsApiProvider),
    () => ref.read(appLocaleProvider),
  );
  ref.onDispose(registration.dispose);
  return registration;
});

/// Keeps the backend's list of this phone's push token in step with the
/// session. The auth controller tells it who signed in and when they sign
/// out; it does not depend on auth itself (no provider cycle).
class PushRegistration {
  PushRegistration(this._push, this._api, this._locale);

  final PushMessaging _push;
  final NotificationsApi Function() _api;
  final AppLocale Function() _locale;

  Future<bool>? _started;
  StreamSubscription<String>? _refresh;
  String? _userId;
  String? _token;

  /// `userId:token:locale` last sent to the backend in this run.
  String? _registered;
  Future<void> _queue = Future.value();

  /// Initialises push once; false when this build has none.
  Future<bool> start() => _started ??= () async {
        final ok = await _push.initialize();
        if (ok) {
          _refresh = _push.onTokenRefresh.listen((token) {
            _token = token;
            unawaited(_enqueue(_sync));
          });
        }
        return ok;
      }();

  /// Someone signed in on this phone: send them this device's token.
  Future<void> signedIn(String userId) {
    _userId = userId;
    return _enqueue(_sync);
  }

  /// Ask again (permission was just granted, or the app language changed).
  Future<void> refresh() => _enqueue(_sync);

  /// Called before the session is dropped, while it can still sign the
  /// request. Never throws and never takes long.
  Future<void> signingOut() => _enqueue(() async {
        final token = _token;
        final registered = _registered != null;
        _userId = null;
        _registered = null;
        if (token == null || !registered) return;
        try {
          await _api().unregisterDeviceToken(token).timeout(const Duration(seconds: 5));
        } on Object catch (e) {
          log('Push token unregister failed: ${e.runtimeType}');
        }
      });

  /// One call at a time, in order (sign-in, refresh, sign-out never race).
  Future<void> _enqueue(Future<void> Function() task) {
    final next = _queue.then((_) => task()).catchError((Object _) {});
    _queue = next;
    return next;
  }

  Future<void> _sync() async {
    final userId = _userId;
    if (userId == null || !await start()) return;
    try {
      final token = _token ??= await _push.getToken();
      if (token == null || token.isEmpty) return;
      final locale = _locale();
      final key = '$userId:$token:${locale.code}';
      if (_registered == key) return;
      await _api().registerDeviceToken(token: token, platform: 'android', locale: locale);
      // The person may have signed out while the request was in flight.
      if (_userId == userId) _registered = key;
    } on Object catch (e) {
      // Retried on the next sign-in or token refresh; never blocks the app.
      log('Push token registration failed: ${e.runtimeType}');
    }
  }

  void dispose() {
    unawaited(_refresh?.cancel());
  }
}
