import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/i18n/app_locale.dart';
import 'package:flutter_mobile/core/i18n/locale_provider.dart';
import 'package:flutter_mobile/features/notifications/data/notifications_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

/// Answers every request itself and records what was asked.
class _Recorder extends Interceptor {
  final List<RequestOptions> requests = [];

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    requests.add(options);
    handler.resolve(Response<Map<String, dynamic>>(requestOptions: options, statusCode: 200, data: {'success': true, 'data': <Object>[]}));
  }
}

class _RecordingApi extends NotificationsApi {
  _RecordingApi() : super(Dio());

  final List<AppLocale> asked = [];

  @override
  Future<List<AppNotification>> list({AppLocale locale = AppLocale.en}) async {
    asked.add(locale);
    return const [];
  }
}

class _ChosenLocale extends LocaleChoiceNotifier {
  @override
  AppLocale? build() => AppLocale.vi;

  // ignore: use_setters_to_change_properties, the test switches the language like a user
  void pick(AppLocale locale) => state = locale;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('the list and the device token carry the app language', () async {
    final recorder = _Recorder();
    final dio = Dio()..interceptors.add(recorder);
    final api = NotificationsApi(dio);

    await api.list(locale: AppLocale.vi);
    await api.registerDeviceToken(token: 'fcm-token-1', platform: 'android', locale: AppLocale.vi);
    await api.registerDeviceToken(token: 'fcm-token-1', platform: 'android');

    expect(recorder.requests[0].queryParameters, {'locale': 'vi'});
    expect(recorder.requests[1].data, {'token': 'fcm-token-1', 'platform': 'android', 'locale': 'vi'});
    // Without a language nothing is sent, so the server keeps the one it has.
    expect(recorder.requests[2].data, {'token': 'fcm-token-1', 'platform': 'android'});
  });

  test('the notification list loads in the app language and reloads when it changes', () async {
    final api = _RecordingApi();
    final container = ProviderContainer(
      overrides: [
        notificationsApiProvider.overrideWithValue(api),
        localeChoiceProvider.overrideWith(_ChosenLocale.new),
      ],
    );
    addTearDown(container.dispose);
    final subscription = container.listen(notificationsProvider, (_, _) {});
    addTearDown(subscription.close);

    await container.read(notificationsProvider.future);
    expect(api.asked, [AppLocale.vi]);

    (container.read(localeChoiceProvider.notifier) as _ChosenLocale).pick(AppLocale.en);
    await container.read(notificationsProvider.future);
    expect(api.asked, [AppLocale.vi, AppLocale.en]);
  });
}
