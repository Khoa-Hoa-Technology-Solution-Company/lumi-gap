import 'dart:async';
import 'dart:developer';
import 'dart:io';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Whether the person lets the app show push notifications.
enum PushPermission { granted, denied, notDetermined }

/// A push as the app needs it: what it says and what it points at.
class PushMessage {
  const PushMessage({this.title, this.body, this.data = const {}});
  final String? title;
  final String? body;

  /// `notificationId`, `type`, `targetKind`, `targetId`, `paperId` (backend
  /// notification worker), all strings.
  final Map<String, String> data;
}

/// The push platform behind an interface, so the controller is testable and
/// the app runs without Firebase (no google-services.json: push stays off).
abstract class PushMessaging {
  /// False when push is not available on this build or device.
  Future<bool> initialize();
  Future<String?> getToken();
  Stream<String> get onTokenRefresh;
  Future<PushPermission> permission();
  Future<PushPermission> requestPermission();

  /// Arrived while the app is in the foreground (the system shows nothing).
  Stream<PushMessage> get onForeground;

  /// Tapped in the system tray while the app was in the background.
  Stream<PushMessage> get onOpened;

  /// Tapped while the app was not running (once per launch).
  Future<PushMessage?> initialOpened();
}

final pushMessagingProvider = Provider<PushMessaging>((ref) => FirebasePushMessaging());

class FirebasePushMessaging implements PushMessaging {
  bool _ready = false;

  FirebaseMessaging get _fm => FirebaseMessaging.instance;

  @override
  Future<bool> initialize() async {
    if (_ready) return true;
    // Widget tests have no Firebase platform side: its channel never answers
    // and would leave a timer pending. Tests that need push use a fake.
    if (Platform.environment.containsKey('FLUTTER_TEST')) return false;
    try {
      await Firebase.initializeApp();
      _ready = true;
    } on Object catch (e) {
      // No Firebase config in this build (or no Play services): push is off.
      log('Push disabled: ${e.runtimeType}');
      _ready = false;
    }
    return _ready;
  }

  // The backend sends through FCM HTTP v1 to a registration token. The newer
  // register()/onRegistered API yields a Firebase Installation ID for FCM
  // "direct send" instead, which the backend does not use (yet).
  @override
  // Registration token on purpose (HTTP v1 target), see above.
  // ignore: deprecated_member_use
  Future<String?> getToken() async => _ready ? _fm.getToken() : null;

  @override
  // Registration token on purpose (HTTP v1 target), see above.
  // ignore: deprecated_member_use
  Stream<String> get onTokenRefresh => _ready ? _fm.onTokenRefresh : const Stream.empty();

  static PushPermission _map(AuthorizationStatus status) => switch (status) {
        AuthorizationStatus.authorized || AuthorizationStatus.provisional => PushPermission.granted,
        AuthorizationStatus.denied || AuthorizationStatus.deniedPermanently => PushPermission.denied,
        AuthorizationStatus.notDetermined => PushPermission.notDetermined,
      };

  @override
  Future<PushPermission> permission() async =>
      _ready ? _map((await _fm.getNotificationSettings()).authorizationStatus) : PushPermission.denied;

  @override
  Future<PushPermission> requestPermission() async =>
      _ready ? _map((await _fm.requestPermission()).authorizationStatus) : PushPermission.denied;

  static PushMessage _from(RemoteMessage message) => PushMessage(
        title: message.notification?.title,
        body: message.notification?.body,
        data: {
          for (final MapEntry(:key, :value) in message.data.entries)
            if (value != null) key: '$value',
        },
      );

  @override
  Stream<PushMessage> get onForeground =>
      _ready ? FirebaseMessaging.onMessage.map(_from) : const Stream.empty();

  @override
  Stream<PushMessage> get onOpened =>
      _ready ? FirebaseMessaging.onMessageOpenedApp.map(_from) : const Stream.empty();

  @override
  Future<PushMessage?> initialOpened() async {
    if (!_ready) return null;
    final message = await _fm.getInitialMessage();
    return message == null ? null : _from(message);
  }
}
