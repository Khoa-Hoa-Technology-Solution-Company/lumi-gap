import 'dart:async';
import 'dart:developer';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/errors/api_exception.dart';
import 'package:flutter_mobile/core/storage/secure_token_store.dart';
import 'package:flutter_mobile/features/auth/data/auth_api.dart';
import 'package:flutter_mobile/features/auth/data/auth_failure.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/data/google_sign_in.dart';
import 'package:flutter_mobile/features/notifications/data/push_registration.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';

final authControllerProvider = NotifierProvider<AuthController, AsyncValue<User?>>(() {
  return AuthController();
});

/// Opens [url] in an in-app browser tab and returns the URL it was sent back
/// to on [callbackScheme]. Throws `PlatformException(code: 'CANCELED')` when
/// the person closes the tab. Overridden in tests.
typedef OAuthBrowser = Future<String> Function(Uri url, String callbackScheme);

final oauthBrowserProvider = Provider<OAuthBrowser>((ref) {
  return (url, callbackScheme) => FlutterWebAuth2.authenticate(
        url: url.toString(),
        callbackUrlScheme: callbackScheme,
      );
});

final currentUserProvider = Provider<User?>((ref) {
  return ref.watch(authControllerProvider).value;
});

class AuthController extends Notifier<AsyncValue<User?>> {
  late final AuthApi _authApi;
  final SecureTokenStore _tokenStore = const SecureTokenStore();

  @override
  AsyncValue<User?> build() {
    _authApi = ref.watch(authApiProvider);
    
    // We can't do async build directly with Notifier, so we trigger an async init
    unawaited(Future.microtask(_initAuth));
    return const AsyncLoading();
  }

  Future<void> _initAuth() async {
    log('AuthController: _initAuth started');
    try {
      // Add a timeout to prevent hanging forever if secure storage is stuck
      final tokens = await _tokenStore.read().timeout(const Duration(seconds: 3));
      log('AuthController: token read result: ${tokens != null ? "found" : "null"}');
      if (tokens != null) {
        final kept = await _readKeptUser();
        if (kept != null) {
          // Show the app at once; the server confirms the session behind it.
          _signedIn(kept);
          await _confirmSession(kept);
          return;
        }
        final user = await _authApi.me().timeout(const Duration(seconds: 10));
        // Never log personal data (email, name, tokens).
        log('AuthController: session restored');
        _signedIn(user);
      } else {
        state = const AsyncData(null);
      }
    } on Object catch (e, st) {
      log('AuthController: _initAuth error: $e');
      if (sessionRejected(e)) {
        // The server said the session is over: sign out for good.
        try {
          await _tokenStore.delete().timeout(const Duration(seconds: 2));
        } on Object catch (_) {}
        state = const AsyncData(null);
      } else {
        // Offline, a timeout or a server error says nothing about the
        // session: keep it, and let the start screen offer a retry rather
        // than signing the person out because the network was down.
        state = AsyncError(e, st);
      }
    }
    log('AuthController: _initAuth completed, state is ${state.value}');
  }

  Future<User?> _readKeptUser() async {
    try {
      return await _tokenStore.readUser().timeout(const Duration(seconds: 3));
    } on Object catch (_) {
      return null;
    }
  }

  /// Checks the session [kept] was shown from. Only the server refusing it
  /// signs the person out; offline or a server error leaves the app open.
  /// Does nothing once the session changed (signed out, another account).
  Future<void> _confirmSession(User kept) async {
    final version = _tokenStore.sessionVersion;
    try {
      final fresh = await _authApi.me();
      if (_tokenStore.sessionVersion != version) return;
      if (state.value?.id == kept.id) _show(fresh);
    } on Object catch (e) {
      if (!sessionRejected(e)) return;
      // The API client drops a refused session itself, which moves the
      // version on; a later sign-in shows another state than the kept user.
      if (!identical(state.value, kept)) return;
      await _tokenStore.delete();
      if (identical(state.value, kept)) state = const AsyncData(null);
    }
  }

  /// Shows [user] and keeps them for the next start.
  void _show(User user) {
    state = AsyncData(user);
    unawaited(
      _tokenStore
          .saveUser(user, _tokenStore.sessionVersion)
          .catchError((Object _) {}),
    );
  }

  /// Shows [user] as signed in and lets push register this phone for them.
  void _signedIn(User user) {
    _show(user);
    unawaited(ref.read(pushRegistrationProvider).signedIn(user.id));
  }

  /// Tries the start-up session check again (after "could not connect").
  Future<void> retryStartup() async {
    if (state.isLoading) return;
    state = const AsyncLoading();
    await _initAuth();
  }

  /// Signs in. Returns null on success (the router then leaves the auth
  /// screens by itself) or the reason it failed. On failure the state goes
  /// back to "signed out", never to an error state, so nothing else in the
  /// app has to know a sign-in was attempted.
  Future<AuthFailure?> login(String email, String password) async {
    state = const AsyncLoading();
    try {
      final response = await _authApi.login(LoginRequest(email: email, password: password));
      // Tokens first: screens opened by the redirect call the API at once.
      await _tokenStore.save(response.tokens);
      _signedIn(response.user);
      return null;
    } on Object catch (e) {
      log('AuthController: login failed: ${e.runtimeType}');
      state = const AsyncData(null);
      return classifyAuthError(e);
    }
  }

  /// Creates the account and signs it in, as the web app does: the register
  /// response already carries the session. There is no role choice here; the
  /// academic profile is filled in later from the profile.
  Future<AuthFailure?> register(
    String email,
    String password,
    String fullName, {
    String? invitationToken,
  }) async {
    state = const AsyncLoading();
    try {
      final response = await _authApi.register(RegisterRequest(
        email: email,
        password: password,
        fullName: fullName,
        invitationToken: invitationToken,
      ));
      await _tokenStore.save(response.tokens);
      _signedIn(response.user);
      return null;
    } on Object catch (e) {
      log('AuthController: register failed: ${e.runtimeType}');
      state = const AsyncData(null);
      return classifyAuthError(e);
    }
  }

  bool _googleInFlight = false;

  /// Signs in with Google in a browser tab. Returns null on success or when
  /// the person cancelled (nothing to report), otherwise why it failed.
  /// A second call while one is open is ignored. [invitationToken] lets a new
  /// account join through the invitation it was opened from, as on the web.
  Future<AuthFailure?> loginWithGoogle({String? invitationToken}) async {
    if (_googleInFlight) return null;
    _googleInFlight = true;
    final pkce = PkcePair.generate();
    try {
      final String callback;
      try {
        callback = await ref.read(oauthBrowserProvider)(
          googleAuthorizationUri(
            codeChallenge: pkce.challenge,
            invitationToken: invitationToken,
          ),
          googleCallbackScheme,
        );
      } on PlatformException catch (e) {
        if (e.code == 'CANCELED') return null;
        log('AuthController: Google browser failed: ${e.code}');
        return AuthFailure.googleNoBrowser;
      }
      final result = parseGoogleCallback(callback);
      if (result.cancelled) return null;
      if (result.failure != null) return result.failure;

      state = const AsyncLoading();
      try {
        final response =
            await _authApi.exchangeOAuthCode(result.code!, pkce.verifier);
        await _tokenStore.save(response.tokens);
        _signedIn(response.user);
        return null;
      } on Object catch (e) {
        log('AuthController: Google code exchange failed: ${e.runtimeType}');
        state = const AsyncData(null);
        final failure = classifyAuthError(e);
        // A 401 here is an expired or already used code, not a wrong password.
        return failure == AuthFailure.invalidCredentials
            ? AuthFailure.googleFailed
            : failure;
      }
    } finally {
      _googleInFlight = false;
    }
  }

  /// Reloads /auth/me without going through [AsyncLoading], which would make
  /// the router redirect to the splash screen. Returns the fresh user, or null
  /// if the session changed while the request was in flight (logout, other
  /// account), in which case the result is discarded.
  Future<User?> refreshUser() async {
    final current = state.value;
    if (current == null) return null;
    final fresh = await ref.read(authApiProvider).me();
    if (state.value?.id != current.id) return null;
    _show(fresh);
    return fresh;
  }

  /// Shows a user the server just returned (onboarding saved) without a
  /// loading state. Ignored if the session changed meanwhile.
  void applyUser(User user) {
    if (state.value?.id != user.id) return;
    _show(user);
  }

  /// Saves the profile and shows the saved user without a loading state.
  /// Ignored if the session changed meanwhile (logout, other account).
  Future<void> updateProfile({
    String? institution,
    List<String>? researchInterests,
  }) async {
    final current = state.value;
    if (current == null) return;
    final updated = await ref.read(authApiProvider).updateProfile(
          institution: institution,
          researchInterests: researchInterests,
        );
    if (state.value?.id != current.id) return;
    _show(updated);
  }

  Future<void> logout() async {
    // Stop pushes to this phone first, while the session can still sign the
    // request (never blocks signing out).
    await ref.read(pushRegistrationProvider).signingOut();
    state = const AsyncLoading();
    try {
      final tokens = await _tokenStore.read();
      if (tokens != null) {
        await _authApi.logout(tokens.refreshToken);
      }
    } on Object catch (_) {}
    await _tokenStore.delete();
    state = const AsyncData(null);
  }
}

/// True when the server refused the stored session (401 / 403), the only
/// case in which start-up may drop it. The API client has already tried a
/// token refresh before a 401 gets here.
bool sessionRejected(Object error) {
  final status = switch (error) {
    DioException(:final response, :final error) =>
      response?.statusCode ?? (error is ApiException ? error.statusCode : null),
    ApiException(:final statusCode) => statusCode,
    _ => null,
  };
  return status == 401 || status == 403;
}
