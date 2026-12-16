import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class SecureTokenStore {
  const SecureTokenStore([
    this._storage = const FlutterSecureStorage(),
  ]);
  final FlutterSecureStorage _storage;

  static const _keyTokens = 'auth_tokens';
  static const _keyUser = 'auth_user';
  static const _readTimeout = Duration(seconds: 3);
  static int _sessionVersion = 0;
  static Future<void> _pending = Future<void>.value();

  // Every API request reads the tokens, and a Keystore read costs tens of
  // milliseconds on Android. After the first read the tokens are kept in
  // memory; this store is the only writer of the key, and every write and
  // delete updates the copy inside the same serialized step, so the copy never
  // differs from storage. A failed write leaves the copy unknown, so the next
  // read goes back to storage.
  static bool _loaded = false;
  static AuthTokens? _memory;

  int get sessionVersion => _sessionVersion;

  /// Forgets the in-memory copy, so the next read goes to storage. For tests
  /// that reset the mocked storage between cases.
  @visibleForTesting
  static void clearMemoryCache() {
    _loaded = false;
    _memory = null;
  }

  // All instances use the same storage key. Serialize operations so a delayed
  // refresh write cannot finish after a newer sign-in or logout write.
  Future<T> _serialize<T>(Future<T> Function() operation) {
    final result = _pending.then((_) => operation());
    _pending = result.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return result;
  }

  Future<void> _write(AuthTokens tokens) async {
    clearMemoryCache();
    await _storage.write(key: _keyTokens, value: jsonEncode(tokens.toJson()));
    _memory = tokens;
    _loaded = true;
  }

  Future<void> save(AuthTokens tokens) {
    final version = ++_sessionVersion;
    return _serialize(() async {
      if (version != _sessionVersion) return;
      // A new sign-in: the kept user may be someone else.
      await _storage.delete(key: _keyUser);
      await _write(tokens);
    });
  }

  /// Keeps the signed-in [user] next to the tokens, so the next start can
  /// show the app before the server answers. Dropped if the session changed.
  Future<void> saveUser(User user, int version) => _serialize(() async {
        if (version != _sessionVersion) return;
        await _storage.write(key: _keyUser, value: jsonEncode(user.toJson()));
      });

  /// The user of the stored session, or null when none is kept or readable.
  Future<User?> readUser() => _serialize(() async {
        final json = await _storage.read(key: _keyUser).timeout(_readTimeout);
        if (json == null) return null;
        try {
          return User.fromJson(jsonDecode(json) as Map<String, dynamic>);
        } on Object catch (_) {
          return null;
        }
      });

  Future<bool> saveForSession(AuthTokens tokens, int version) {
    return _serialize(() async {
      if (version != _sessionVersion) return false;
      await _write(tokens);
      return version == _sessionVersion;
    });
  }

  Future<AuthTokens?> read() => _serialize(_read);

  Future<AuthTokens?> _read() async {
    if (_loaded) return _memory;
    final jsonString = await _storage.read(key: _keyTokens).timeout(_readTimeout);
    AuthTokens? tokens;
    if (jsonString != null) {
      try {
        tokens = AuthTokens.fromJson(
          jsonDecode(jsonString) as Map<String, dynamic>,
        );
      } on Object catch (_) {
        tokens = null;
      }
    }
    _memory = tokens;
    _loaded = true;
    return tokens;
  }

  Future<void> delete() {
    ++_sessionVersion;
    return _serialize(() async {
      clearMemoryCache();
      await _storage.delete(key: _keyTokens);
      await _storage.delete(key: _keyUser);
      _loaded = true;
    });
  }

  Future<void> deleteForSession(int version) {
    if (version != _sessionVersion) return Future<void>.value();
    return delete();
  }
}
