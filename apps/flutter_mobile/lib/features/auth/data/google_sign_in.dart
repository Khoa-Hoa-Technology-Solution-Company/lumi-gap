import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter_mobile/core/config/app_config.dart';
import 'package:flutter_mobile/features/auth/data/auth_failure.dart';

/// The app's deep link for the Google sign-in result. Must be listed in the
/// backend `MOBILE_OAUTH_REDIRECT_URIS` and match the CallbackActivity scheme
/// in AndroidManifest.xml.
const String googleCallbackScheme = 'lumigap';
const String googleRedirectUri = '$googleCallbackScheme://auth/callback';

/// RFC 7636 PKCE pair. The verifier never leaves the phone until the code
/// exchange, so only the app that started the sign-in can finish it.
class PkcePair {
  PkcePair._(this.verifier, this.challenge);

  /// 32 random bytes → 43 base64url characters (the RFC minimum length).
  factory PkcePair.generate([Random? random]) {
    final source = random ?? Random.secure();
    final bytes = List<int>.generate(32, (_) => source.nextInt(256));
    return PkcePair.fromVerifier(_base64Url(bytes));
  }

  factory PkcePair.fromVerifier(String verifier) =>
      PkcePair._(verifier, _base64Url(sha256.convert(ascii.encode(verifier)).bytes));

  final String verifier;
  final String challenge;
}

String _base64Url(List<int> bytes) => base64Url.encode(bytes).replaceAll('=', '');

/// Where the browser starts: the backend, which sends it on to Google.
Uri googleAuthorizationUri({
  required String codeChallenge,
  String? invitationToken,
  String apiBaseUrl = AppConfig.apiBaseUrl,
}) {
  final base = Uri.parse(apiBaseUrl);
  return base.replace(
    path: '${base.path.replaceAll(RegExp(r'/+$'), '')}/auth/google',
    queryParameters: {
      'client': 'mobile',
      'redirectUri': googleRedirectUri,
      'codeChallenge': codeChallenge,
      'codeChallengeMethod': 'S256',
      if (invitationToken != null && invitationToken.isNotEmpty)
        'invitationToken': invitationToken,
    },
  );
}

/// What came back on [googleRedirectUri]: a one-time code to exchange, or why
/// it failed. Null [failure] with null [code] means the person cancelled.
class GoogleCallbackResult {
  const GoogleCallbackResult({this.code, this.failure});
  final String? code;
  final AuthFailure? failure;
  bool get cancelled => code == null && failure == null;
}

/// Reads the callback URL. Anything that is not our redirect, or carries
/// neither a code nor a known error, is treated as a failed sign-in.
GoogleCallbackResult parseGoogleCallback(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null ||
      uri.scheme != googleCallbackScheme ||
      '${uri.host}${uri.path}' != 'auth/callback') {
    return const GoogleCallbackResult(failure: AuthFailure.googleFailed);
  }
  final error = uri.queryParameters['error'];
  if (error != null) {
    return switch (error) {
      'GOOGLE_LOGIN_CANCELLED' => const GoogleCallbackResult(),
      'ACCOUNT_CONFLICT' =>
        const GoogleCallbackResult(failure: AuthFailure.googleAccountConflict),
      'ACCOUNT_RESTRICTED' =>
        const GoogleCallbackResult(failure: AuthFailure.accountBlocked),
      'EMAIL_NOT_VERIFIED' =>
        const GoogleCallbackResult(failure: AuthFailure.googleEmailUnverified),
      'GOOGLE_LOGIN_UNAVAILABLE' =>
        const GoogleCallbackResult(failure: AuthFailure.googleUnavailable),
      _ => const GoogleCallbackResult(failure: AuthFailure.googleFailed),
    };
  }
  final code = uri.queryParameters['code'];
  if (code == null || code.length < 32 || code.length > 128) {
    return const GoogleCallbackResult(failure: AuthFailure.googleFailed);
  }
  return GoogleCallbackResult(code: code);
}
