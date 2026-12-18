import 'dart:async';

import 'package:flutter_mobile/core/i18n/app_locale.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/core/storage/secure_token_store.dart';
import 'package:flutter_mobile/features/auth/data/auth_api.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_mobile/features/notifications/data/push_messaging.dart';
import 'package:flutter_mobile/features/notifications/domain/notification_destination.dart';
import 'package:flutter_mobile/features/notifications/providers/push_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'auth_test_support.dart';

class _FakePush implements PushMessaging {
  _FakePush({this.available = true});

  bool available;
  String? token = 'fcm-token-1';
  PushPermission current = PushPermission.notDetermined;
  PushPermission answer = PushPermission.granted;
  final refresh = StreamController<String>.broadcast();

  @override
  Future<bool> initialize() async => available;
  @override
  Future<String?> getToken() async => token;
  @override
  Stream<String> get onTokenRefresh => refresh.stream;
  @override
  Future<PushPermission> permission() async => current;
  @override
  Future<PushPermission> requestPermission() async => current = answer;
  @override
  Stream<PushMessage> get onForeground => const Stream.empty();
  @override
  Stream<PushMessage> get onOpened => const Stream.empty();
  @override
  Future<PushMessage?> initialOpened() async => null;
}

class _RecordingNotificationsApi implements NotificationsApi {
  final List<String> registered = [];
  final List<AppLocale?> locales = [];
  final List<String> unregistered = [];

  /// Whether the session tokens still existed when unregister was called.
  final List<bool> sessionAtUnregister = [];

  @override
  Future<void> registerDeviceToken({required String token, required String platform, String? deviceName, AppLocale? locale}) async {
    expect(platform, 'android');
    registered.add(token);
    locales.add(locale);
  }

  @override
  Future<void> unregisterDeviceToken(String token) async {
    sessionAtUnregister.add(await const SecureTokenStore().read() != null);
    unregistered.add(token);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _LogoutApi extends FakeAuthApi {
  _LogoutApi() : super(onMe: () async => testUser());
  @override
  Future<void> logout(String refreshToken) async {}
}

Future<void> _settle() => pumpEventQueue(times: 100);

Future<(ProviderContainer, _RecordingNotificationsApi)> _start(_FakePush push, {bool signedIn = true}) async {
  FlutterSecureStorage.setMockInitialValues({});
  SecureTokenStore.clearMemoryCache();
  if (signedIn) await const SecureTokenStore().save(const AuthTokens(accessToken: 'a', refreshToken: 'r'));
  final api = _RecordingNotificationsApi();
  final container = ProviderContainer(
    overrides: [
      pushMessagingProvider.overrideWithValue(push),
      notificationsApiProvider.overrideWithValue(api),
      authApiProvider.overrideWithValue(_LogoutApi()),
    ],
  );
  addTearDown(container.dispose);
  container
    ..read(authControllerProvider)
    ..read(pushControllerProvider);
  await _settle();
  return (container, api);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('registers the device once the user is signed in, and only once', () async {
    final push = _FakePush();
    final (container, api) = await _start(push);
    expect(container.read(currentUserProvider), isNotNull);
    expect(api.registered, ['fcm-token-1']);

    // A token refresh sends the new token; the same token again is not re-sent.
    push.refresh.add('fcm-token-2');
    await _settle();
    push.refresh.add('fcm-token-2');
    await _settle();
    expect(api.registered, ['fcm-token-1', 'fcm-token-2']);
  });

  test('the token is sent with the app language, and again when the language changes', () async {
    final (container, api) = await _start(_FakePush());
    // The app root watches the controller, as app.dart does.
    final watched = container.listen(pushControllerProvider, (_, _) {});
    addTearDown(watched.close);
    await container.read(localeChoiceProvider.notifier).choose(AppLocale.en);
    await _settle();
    expect(api.locales.last, AppLocale.en);
    final before = api.registered.length;

    await container.read(localeChoiceProvider.notifier).choose(AppLocale.vi);
    await _settle();
    expect(api.registered, hasLength(before + 1));
    expect(api.locales.last, AppLocale.vi);

    // The same language again sends nothing.
    await container.read(localeChoiceProvider.notifier).choose(AppLocale.vi);
    await _settle();
    expect(api.registered, hasLength(before + 1));
  });

  test('nothing is registered while signed out', () async {
    final (_, api) = await _start(_FakePush(), signedIn: false);
    expect(api.registered, isEmpty);
  });

  test('sign-out unregisters the device before the session is dropped', () async {
    final (container, api) = await _start(_FakePush());
    expect(api.registered, ['fcm-token-1']);
    await container.read(authControllerProvider.notifier).logout();
    expect(api.unregistered, ['fcm-token-1']);
    expect(api.sessionAtUnregister, [true]);
    expect(await const SecureTokenStore().read(), isNull);
  });

  test('without Firebase nothing is called and nothing is offered', () async {
    final (container, api) = await _start(_FakePush(available: false));
    expect(container.read(pushControllerProvider).available, isFalse);
    expect(container.read(pushControllerProvider).shouldOffer, isFalse);
    expect(container.read(currentUserProvider), isNotNull);
    await container.read(authControllerProvider.notifier).logout();
    expect(api.registered, isEmpty);
    expect(api.unregistered, isEmpty);
  });

  test('the card is offered until granted or dismissed', () async {
    final push = _FakePush();
    final (container, _) = await _start(push);
    expect(container.read(pushControllerProvider).shouldOffer, isTrue);

    push.answer = PushPermission.denied;
    await container.read(pushControllerProvider.notifier).requestPermission();
    // Refused: still shown (with the settings hint) until "Not now".
    expect(container.read(pushControllerProvider).permission, PushPermission.denied);
    expect(container.read(pushControllerProvider).shouldOffer, isTrue);

    await container.read(pushControllerProvider.notifier).dismissPrompt();
    expect(container.read(pushControllerProvider).shouldOffer, isFalse);
  });

  test('granting hides the card', () async {
    final (container, _) = await _start(_FakePush());
    await container.read(pushControllerProvider.notifier).requestPermission();
    expect(container.read(pushControllerProvider).shouldOffer, isFalse);
  });

  test('a push opens the screen of what it is about', () {
    const item = AppNotification(
      id: 'n1', title: '', message: '', isRead: false, createdAt: '',
      type: 'REVIEW_SUBMITTED', targetKind: 'review_request', targetId: 'r1',
    );
    final destination = notificationDestination(item, isAdmin: false)!;
    expect(notificationAppRoute(destination), '/review-requests/r1');
  });
}
