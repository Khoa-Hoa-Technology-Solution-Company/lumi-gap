import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/features/trends/data/trends_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// What the API made of the research fields in the reader's academic profile
/// (GET /trends/my-fields, shared-types `TrendPersonalScope`).
enum TrendPersonalStatus {
  matched('matched'),
  tooFew('too_few'),
  noProfile('no_profile'),
  unavailable('unavailable'),
  anonymous('anonymous');

  const TrendPersonalStatus(this.apiName);

  final String apiName;

  static TrendPersonalStatus parse(Object? raw) {
    for (final v in values) {
      if (v.apiName == raw) return v;
    }
    return TrendPersonalStatus.unavailable;
  }
}

class TrendPersonalScope {
  const TrendPersonalScope({
    required this.status,
    this.fields = const [],
    this.unmatched = const [],
  });

  factory TrendPersonalScope.fromJson(Map<String, dynamic> json) {
    List<String> strings(Object? raw) => [
      for (final v in raw as List<dynamic>? ?? const [])
        if (v is String && v.isNotEmpty) v,
    ];
    return TrendPersonalScope(
      status: TrendPersonalStatus.parse(json['status']),
      fields: strings(json['fields']),
      unmatched: strings(json['unmatched']),
    );
  }

  final TrendPersonalStatus status;

  /// Profile entries that have topics, as the reader wrote them.
  final List<String> fields;

  /// Profile entries with no topic in the IT scope.
  final List<String> unmatched;
}

/// The reader's own fields. Asked again on each visit and when the account
/// or its interests change.
final FutureProvider<TrendPersonalScope> trendPersonalScopeProvider =
    FutureProvider.autoDispose<TrendPersonalScope>((ref) async {
      ref.watch(trendReaderProvider);
      final res = await ref
          .watch(apiClientProvider)
          .dio
          .get<Map<String, dynamic>>(ApiRoutes.trendsMyFields);
      return TrendPersonalScope.fromJson(
        (res.data?['data'] as Map<String, dynamic>?) ?? {},
      );
    });
