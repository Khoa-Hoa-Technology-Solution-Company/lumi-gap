import 'package:flutter_mobile/core/storage/secure_token_store.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

/// Storage that counts Keystore round trips and can be told to fail a write.
class _CountingStorage extends Fake implements FlutterSecureStorage {
  final values = <String, String>{};
  int reads = 0;
  bool failNextWrite = false;

  @override
  Future<String?> read({
    required String key,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) async {
    reads++;
    return values[key];
  }

  @override
  Future<void> write({
    required String key,
    required String? value,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) async {
    if (failNextWrite) {
      failNextWrite = false;
      throw StateError('keystore unavailable');
    }
    values[key] = value!;
  }

  @override
  Future<void> delete({
    required String key,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) async {
    values.remove(key);
  }
}

const _a = AuthTokens(accessToken: 'a', refreshToken: 'ra');
const _b = AuthTokens(accessToken: 'b', refreshToken: 'rb');

void main() {
  late _CountingStorage storage;
  late SecureTokenStore store;

  setUp(() {
    SecureTokenStore.clearMemoryCache();
    storage = _CountingStorage();
    store = SecureTokenStore(storage);
  });

  test(
    'storage is read once, then requests are answered from memory',
    () async {
      storage.values['auth_tokens'] = '{"accessToken":"a","refreshToken":"ra"}';
      final results = await Future.wait([
        for (var i = 0; i < 20; i++) store.read(),
      ]);
      expect(results.map((t) => t?.accessToken).toSet(), {'a'});
      expect(storage.reads, 1);
    },
  );

  test(
    'a signed-out device is remembered too: no token means no new read',
    () async {
      expect(await store.read(), isNull);
      expect(await store.read(), isNull);
      expect(storage.reads, 1);
    },
  );

  test('a save is seen by the next read, a delete signs out', () async {
    await store.save(_a);
    expect((await store.read())?.accessToken, 'a');
    await store.save(_b);
    expect((await store.read())?.accessToken, 'b');
    await store.delete();
    expect(await store.read(), isNull);
    expect(storage.reads, 0);
    expect(storage.values, isEmpty);
  });

  test('a read queued behind a save waits for it', () async {
    final saved = store.save(_a);
    final read = store.read();
    await saved;
    expect((await read)?.accessToken, 'a');
  });

  test(
    'a stale refresh write is dropped and memory keeps the newer session',
    () async {
      await store.save(_a);
      final version = store.sessionVersion;
      await store.delete();
      expect(await store.saveForSession(_b, version), isFalse);
      expect(await store.read(), isNull);
    },
  );

  test(
    'a failed write leaves memory unknown, so the next read asks storage',
    () async {
      await store.save(_a);
      storage.failNextWrite = true;
      await expectLater(store.save(_b), throwsStateError);
      expect((await store.read())?.accessToken, 'a');
      expect(storage.reads, 1);
    },
  );

  test('corrupt stored tokens read as signed out', () async {
    storage.values['auth_tokens'] = '{not json';
    expect(await store.read(), isNull);
  });
}
