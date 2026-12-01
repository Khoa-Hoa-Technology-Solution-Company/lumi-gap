import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/json_read.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// AI credits (web Settings → Credits & Usage, backend `credits`): the
/// balance, what was spent and added, and the ledger. Top-ups are PayOS
/// payments and stay on the web.

/// What each ledger action is called (web `ACTION_LABELS`).
final Map<String, String> creditActionLabels = {
  'semantic_search': tk('Semantic search'),
  'trends_deterministic': tk('Trend analysis'),
  'search_rerank': tk('AI search rerank'),
  'fast_report': tk('Fast report'),
  'standard_report': tk('Standard report'),
  'deep_mcp_report': tk('Deep MCP report'),
  'generate_gaps': tk('Research gap analysis'),
  'generate_directions': tk('Research directions'),
  'gap_closure_check': tk('Gap closure check'),
  'project_chat_message': tk('Project AI chat'),
  'paper_request': tk('Paper request'),
  'paper_download': tk('Paper download'),
  'credit_topup': tk('Credit top-up'),
  'paper_upload_reward': tk('Paper upload reward'),
  'paper_review_system_key': tk('AI Paper Review (System Key)'),
  'paper_review_personal_key': tk('AI Paper Review (Personal Key)'),
  'paper_format_check': tk('Paper Format Check'),
};

/// Ledger filters (web `FILTERS`); null is "All activity".
enum CreditFilter {
  all(null),
  spent('charge'),
  refunds('refund'),
  added('reward');

  const CreditFilter(this.type);

  /// The `type` query value.
  final String? type;
}

String creditFilterLabel(CreditFilter filter) => switch (filter) {
  CreditFilter.all => tk('All activity'),
  CreditFilter.spent => tk('Spent'),
  CreditFilter.refunds => tk('Refunds'),
  CreditFilter.added => tk('Added'),
};

class CreditSummary {
  const CreditSummary({
    this.balance = 0,
    this.spent = 0,
    this.purchased = 0,
    this.rewardsAndRefunds = 0,
  });

  factory CreditSummary.fromJson(Json j) => CreditSummary(
    balance: jInt(j['balance']),
    spent: jInt(j['totalSpent']),
    purchased: jInt(j['totalPurchased']),
    rewardsAndRefunds: jInt(j['totalRewards']) + jInt(j['totalRefunded']),
  );

  final int balance;
  final int spent;
  final int purchased;
  final int rewardsAndRefunds;
}

@immutable
class CreditTransaction {
  const CreditTransaction({
    required this.id,
    required this.type,
    required this.action,
    required this.amount,
    this.refunded = false,
    this.balanceAfter,
    this.createdAt,
  });

  factory CreditTransaction.fromJson(Json j) => CreditTransaction(
    id: jId(j),
    type: jStr(j['type']) ?? 'charge',
    action: jStr(j['action']) ?? '',
    // The ledger stores the size; the sign comes from the type.
    amount: jInt(j['amount']).abs(),
    refunded: j['status'] == 'refunded',
    balanceAfter: j['balanceAfter'] is num
        ? (j['balanceAfter'] as num).toInt()
        : null,
    createdAt: jDate(j['createdAt']),
  );

  final String id;

  /// charge, refund or reward.
  final String type;
  final String action;
  final int amount;
  final bool refunded;
  final int? balanceAfter;
  final DateTime? createdAt;

  bool get isCharge => type == 'charge';
}

class CreditPage {
  const CreditPage(this.items, {required this.page, required this.totalPages});
  final List<CreditTransaction> items;
  final int page;
  final int totalPages;
  bool get hasMore => page < totalPages;
}

final creditsApiProvider = Provider<CreditsApi>(
  (ref) => CreditsApi(ref.watch(apiClientProvider).dio),
);

final FutureProvider<CreditSummary> creditSummaryProvider =
    FutureProvider.autoDispose<CreditSummary>(
      (ref) => ref.watch(creditsApiProvider).summary(),
    );

class CreditsApi {
  const CreditsApi(this._dio);
  final Dio _dio;

  /// Rows per page (the backend allows up to 50).
  static const pageSize = 20;

  Future<CreditSummary> summary() async {
    final res = await _dio.get<Map<String, dynamic>>('/credits/summary');
    return CreditSummary.fromJson(jMap(res.data?['data']));
  }

  Future<CreditPage> transactions(CreditFilter filter, int page) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/credits/transactions',
      queryParameters: {
        'page': '$page',
        'pageSize': '$pageSize',
        'type': ?filter.type,
      },
    );
    final meta = jMap(res.data?['meta']);
    return CreditPage(
      [
        for (final row in jMaps(res.data?['data']))
          if (jId(row).isNotEmpty) CreditTransaction.fromJson(row),
      ],
      page: jInt(meta['page'], page),
      totalPages: jInt(meta['totalPages'], 1),
    );
  }
}
