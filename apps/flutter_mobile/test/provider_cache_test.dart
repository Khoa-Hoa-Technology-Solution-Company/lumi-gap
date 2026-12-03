import 'package:flutter_mobile/core/utils/provider_cache.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

const _keep = Duration(milliseconds: 300);

/// Lets Riverpod finish loading and dispose providers nobody listens to.
Future<void> _settle([Duration wait = Duration.zero]) =>
    Future<void>.delayed(wait + const Duration(milliseconds: 20));

void main() {
  test(
    'a loaded value outlives its screen for a while, then is fetched again',
    () async {
      var fetches = 0;
      final provider = FutureProvider.autoDispose<int>(
        (ref) => keepForAWhile(ref, Future.value(++fetches), duration: _keep),
      );
      final container = ProviderContainer();
      addTearDown(container.dispose);

      var sub = container.listen(provider, (_, _) {});
      await _settle();
      expect(sub.read().value, 1);
      sub.close();
      await _settle();

      sub = container.listen(provider, (_, _) {});
      await _settle();
      expect(
        sub.read().value,
        1,
        reason: 'a revisit inside the window is not fetched again',
      );
      sub.close();

      await _settle(_keep);
      sub = container.listen(provider, (_, _) {});
      await _settle();
      expect(
        sub.read().value,
        2,
        reason: 'after the window the value is fetched again',
      );
      sub.close();
    },
  );

  test('a failure is not kept: the next visit fetches again', () async {
    var fetches = 0;
    final provider = FutureProvider.autoDispose<int>(
      (ref) => keepForAWhile(
        ref,
        Future<int>.error(StateError('offline ${++fetches}')),
        duration: _keep,
      ),
      retry: (_, _) => null,
    );
    final container = ProviderContainer();
    addTearDown(container.dispose);

    var sub = container.listen(provider, (_, _) {});
    await _settle();
    expect(sub.read().hasError, isTrue);
    sub.close();
    await _settle();

    sub = container.listen(provider, (_, _) {});
    await _settle();
    expect(fetches, 2);
    sub.close();
  });
}
