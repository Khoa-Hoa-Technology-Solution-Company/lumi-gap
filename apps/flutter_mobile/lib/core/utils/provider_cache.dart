import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

/// How long public, read-only data (trends, conference stats) stays in memory
/// after the last screen showing it closes. Going back to that screen within
/// this time shows it at once instead of loading it again; pull to refresh
/// still fetches it fresh.
const publicDataCacheDuration = Duration(minutes: 5);

/// Awaits [value] and, if it succeeds, keeps the provider alive for
/// [duration] after its last listener leaves. A failure is not kept, so the
/// next visit tries again. Only for data that is the same for every user and
/// that the user cannot change: anything else must refetch on each visit.
Future<T> keepForAWhile<T>(
  Ref ref,
  Future<T> value, {
  Duration duration = publicDataCacheDuration,
}) async {
  final result = await value;
  if (ref.mounted) {
    final link = ref.keepAlive();
    final timer = Timer(duration, link.close);
    ref.onDispose(timer.cancel);
  }
  return result;
}
