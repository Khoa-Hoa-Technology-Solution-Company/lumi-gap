import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/storage/secure_token_store.dart';
import 'package:flutter_mobile/features/auth/data/auth_api.dart';
import 'package:flutter_mobile/features/auth/data/auth_failure.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/data/google_sign_in.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'auth_test_support.dart';

const _tokens = AuthTokens(accessToken: 'g-access', refreshToken: 'g-refresh');
final String _code = 'c' * 43;

class _ExchangeApi extends FakeAuthApi {
  Object? exchangeError;
  final List<({String code, String verifier})> exchanges = [];

  @override
  Future<AuthResponse> exchangeOAuthCode(String code, String codeVerifier) async {
    exchanges.add((code: code, verifier: codeVerifier));
    // ignore: only_throw_errors, the test injects whatever AuthApi may throw
    if (exchangeError != null) throw exchangeError!;
    return AuthResponse(user: testUser(id: 'google-user'), tokens: _tokens);
  }
}

Future<ProviderContainer> _container(
  _ExchangeApi api,
  Future<String> Function(Uri url, String scheme) browser,
) async {
  FlutterSecureStorage.setMockInitialValues({});
  SecureTokenStore.clearMemoryCache();
  final container = ProviderContainer(
    overrides: [
      authApiProvider.overrideWithValue(api),
      oauthBrowserProvider.overrideWithValue(browser),
    ],
  );
  addTearDown(container.dispose);
  container.read(authControllerProvider);
  for (var i = 0; i < 20; i++) {
    if (!container.read(authControllerProvider).isLoading) break;
    await Future<void>.delayed(Duration.zero);
  }
  return container;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('PKCE', () {
    test('S256 matches the backend (Node crypto sha256 → base64url)', () {
      // Expected value computed with:
      // crypto.createHash('sha256').update(verifier).digest('base64url')
      final pair = PkcePair.fromVerifier('dBjftJeZ4CVP-mJ92K9qkpntS3xTsC5iXR6s3dJbz8u');
      expect(pair.challenge, 'JoJLrRfSRpdg2B1OnzM1-6hB01kNnFt5Y9hWTDc5MpU');
    });

    test('a generated verifier is 43 unreserved characters and differs each time', () {
      final a = PkcePair.generate();
      final b = PkcePair.generate();
      expect(a.verifier, matches(RegExp(r'^[A-Za-z0-9_-]{43}$')));
      expect(a.challenge, matches(RegExp(r'^[A-Za-z0-9_-]{43}$')));
      expect(a.verifier, isNot(b.verifier));
    });
  });

  group('googleAuthorizationUri', () {
    test('asks the backend for a mobile sign-in with the app redirect', () {
      final uri = googleAuthorizationUri(
        codeChallenge: 'x' * 43,
        invitationToken: 'invite',
        apiBaseUrl: 'https://api.lumigap.io.vn/api/v1/',
      );
      expect(uri.toString(), startsWith('https://api.lumigap.io.vn/api/v1/auth/google?'));
      expect(uri.queryParameters, {
        'client': 'mobile',
        'redirectUri': 'lumigap://auth/callback',
        'codeChallenge': 'x' * 43,
        'codeChallengeMethod': 'S256',
        'invitationToken': 'invite',
      });
    });

    test('leaves out an empty invitation', () {
      final uri = googleAuthorizationUri(codeChallenge: 'x' * 43, invitationToken: '', apiBaseUrl: 'http://10.0.2.2:4000/api/v1');
      expect(uri.queryParameters.containsKey('invitationToken'), isFalse);
      expect(uri.path, '/api/v1/auth/google');
    });
  });

  group('parseGoogleCallback', () {
    test('a code', () {
      final result = parseGoogleCallback('lumigap://auth/callback?code=$_code');
      expect(result.code, _code);
      expect(result.failure, isNull);
    });

    test('each backend error code maps to its own failure', () {
      const cases = {
        'ACCOUNT_CONFLICT': AuthFailure.googleAccountConflict,
        'ACCOUNT_RESTRICTED': AuthFailure.accountBlocked,
        'EMAIL_NOT_VERIFIED': AuthFailure.googleEmailUnverified,
        'GOOGLE_LOGIN_UNAVAILABLE': AuthFailure.googleUnavailable,
        'GOOGLE_LOGIN_FAILED': AuthFailure.googleFailed,
        'SOMETHING_NEW': AuthFailure.googleFailed,
      };
      for (final MapEntry(key: code, value: failure) in cases.entries) {
        expect(parseGoogleCallback('lumigap://auth/callback?error=$code').failure, failure, reason: code);
      }
    });

    test('declining on Google is a cancel, not an error', () {
      expect(parseGoogleCallback('lumigap://auth/callback?error=GOOGLE_LOGIN_CANCELLED').cancelled, isTrue);
    });

    test('anything else is a failed sign-in', () {
      for (final url in [
        'https://evil.example/auth/callback?code=$_code',
        'lumigap://other/path?code=$_code',
        'lumigap://auth/callback',
        'lumigap://auth/callback?code=short',
      ]) {
        expect(parseGoogleCallback(url).failure, AuthFailure.googleFailed, reason: url);
      }
    });
  });

  group('AuthController.loginWithGoogle', () {
    test('exchanges the code with the verifier that matches the challenge sent', () async {
      final api = _ExchangeApi();
      String? challenge;
      final container = await _container(api, (url, scheme) async {
        expect(scheme, 'lumigap');
        challenge = url.queryParameters['codeChallenge'];
        return 'lumigap://auth/callback?code=$_code';
      });

      final failure = await container.read(authControllerProvider.notifier).loginWithGoogle();

      expect(failure, isNull);
      expect(container.read(authControllerProvider).value?.id, 'google-user');
      expect(api.exchanges.single.code, _code);
      expect(PkcePair.fromVerifier(api.exchanges.single.verifier).challenge, challenge);
      expect((await const SecureTokenStore().read())?.refreshToken, 'g-refresh');
    });

    test('closing the browser stays signed out with nothing to report', () async {
      final api = _ExchangeApi();
      final container = await _container(api, (_, _) async => throw PlatformException(code: 'CANCELED'));

      expect(await container.read(authControllerProvider.notifier).loginWithGoogle(), isNull);
      expect(container.read(authControllerProvider).value, isNull);
      expect(api.exchanges, isEmpty);
    });

    test('no browser is reported', () async {
      final container = await _container(_ExchangeApi(), (_, _) async => throw PlatformException(code: 'NO_BROWSER'));
      expect(await container.read(authControllerProvider.notifier).loginWithGoogle(), AuthFailure.googleNoBrowser);
    });

    test('a backend error code is returned without exchanging anything', () async {
      final api = _ExchangeApi();
      final container = await _container(api, (_, _) async => 'lumigap://auth/callback?error=ACCOUNT_CONFLICT');
      expect(await container.read(authControllerProvider.notifier).loginWithGoogle(), AuthFailure.googleAccountConflict);
      expect(api.exchanges, isEmpty);
    });

    test('an expired or reused code (401) is a failed Google sign-in, not a wrong password', () async {
      final api = _ExchangeApi()..exchangeError = httpFailure(401);
      final container = await _container(api, (_, _) async => 'lumigap://auth/callback?code=$_code');

      expect(await container.read(authControllerProvider.notifier).loginWithGoogle(), AuthFailure.googleFailed);
      final state = container.read(authControllerProvider);
      expect(state.value, isNull);
      expect(state.isLoading, isFalse);
      expect(await const SecureTokenStore().read(), isNull);
    });

    test('a second tap while the browser is open is ignored', () async {
      final api = _ExchangeApi();
      final open = Completer<String>();
      var opened = 0;
      final container = await _container(api, (_, _) {
        opened++;
        return open.future;
      });
      final notifier = container.read(authControllerProvider.notifier);

      final first = notifier.loginWithGoogle();
      expect(await notifier.loginWithGoogle(), isNull);
      open.complete('lumigap://auth/callback?code=$_code');
      expect(await first, isNull);
      expect(opened, 1);
      expect(api.exchanges, hasLength(1));
    });
  });
}
