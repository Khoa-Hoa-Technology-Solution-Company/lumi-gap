import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/json_read.dart';
import 'package:flutter_mobile/features/credits/data/viet_qr.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// AI credits (web Settings → Credits & Usage, backend `credits`): the
/// balance, what was spent and added, the ledger and the PayOS top-ups.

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
  'mentor_assessment': tk('AI mentor assessment'),
  'generate_brief_questions': tk('Research question suggestions'),
};

/// What paid AI actions cost, the web `AI_CREDIT_COSTS_CLIENT` (backend
/// credit-policy.ts). Shown before spending; the server charges.
const ({
  int fastReport,
  int standardReport,
  int deepReport,
  int gapAnalysis,
  int projectChatMessage,
})
aiCreditCosts = (
  fastReport: 20,
  standardReport: 50,
  deepReport: 100,
  gapAnalysis: 30,
  projectChatMessage: 1,
);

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

/// Top-up amounts offered (web PayOS dialog): 100 VND buys 1 credit and the
/// server's minimum is 10,000 VND, so every choice is valid by construction.
const topUpAmountsVnd = [10000, 20000, 50000, 100000];
const creditPriceVnd = 100;

/// How long an order can be paid when the server does not say (its default,
/// `PAYOS_ORDER_TTL_MINUTES`).
const _orderLifetime = Duration(minutes: 15);

/// A PayOS order: created here, paid by bank transfer, and marked paid only
/// by the server (PayOS webhook, or the server asking PayOS on [CreditsApi.syncOrder]),
/// which also adds the credits.
class TopUpOrder {
  const TopUpOrder({
    required this.orderCode,
    required this.amountVnd,
    required this.credits,
    this.status = 'pending',
    this.checkoutUrl,
    this.qrCode,
    this.createdAt,
    this.expiresAt,
  });

  factory TopUpOrder.fromJson(Json j) {
    final createdAt = jDate(j['createdAt']);
    final left = j['expiresInSeconds'];
    return TopUpOrder(
      orderCode: jInt(j['orderCode']),
      amountVnd: jInt(j['amount']),
      credits: jInt(j['credits']),
      status: jStr(j['status']) ?? 'pending',
      checkoutUrl: jStr(j['checkoutUrl']),
      qrCode: jStr(j['qrCode']),
      createdAt: createdAt,
      // The time left, not a moment: the phone's clock may be off.
      expiresAt: left is num
          ? DateTime.now().add(Duration(seconds: left.toInt()))
          : (createdAt ?? DateTime.now()).add(_orderLifetime),
    );
  }

  final int orderCode;
  final int amountVnd;
  final int credits;

  /// pending, paid, cancelled or expired.
  final String status;
  final String? checkoutUrl;

  /// The VietQR text PayOS made for this order.
  final String? qrCode;
  final DateTime? createdAt;

  /// When the code stops working, on this phone's clock.
  final DateTime? expiresAt;

  bool get isPending => status == 'pending';

  /// Still pending and its code has not run out.
  bool get isPayable =>
      isPending && (expiresAt?.isAfter(DateTime.now()) ?? true);

  /// The transfer to make; null when there is no readable code or it asks for
  /// another amount than the order (then only the PayOS page can be trusted).
  VietQr? get transfer {
    final qr = VietQr.tryParse(qrCode);
    return qr?.amountVnd == amountVnd ? qr : null;
  }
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

  /// Creates a PayOS order for [amountVnd] (one of [topUpAmountsVnd]). Not
  /// idempotent on the server: callers must not send it twice.
  Future<TopUpOrder> createTopUp(int amountVnd) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/credits/payos/create-payment-link',
      data: {'amountVnd': amountVnd},
    );
    return TopUpOrder.fromJson(jMap(res.data?['data']));
  }

  /// The member's latest PayOS orders (newest first, up to 50).
  Future<List<TopUpOrder>> orders() async {
    final res = await _dio.get<Map<String, dynamic>>('/credits/orders');
    return [
      for (final row in jMaps(res.data?['data'])) TopUpOrder.fromJson(row),
    ];
  }

  /// Has the server ask PayOS what became of the order and apply it: a paid
  /// order is credited even if its webhook never arrived, and a cancelled or
  /// expired link is closed. Returns the order as it stands afterwards.
  Future<TopUpOrder> syncOrder(int orderCode) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/credits/payos/orders/$orderCode/sync',
    );
    return TopUpOrder.fromJson(jMap(res.data?['data']));
  }

  /// Cancels a pending order at PayOS so it can no longer be paid. A payment
  /// made just before is credited instead, so the result may be `paid`.
  Future<TopUpOrder> cancelOrder(int orderCode) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/credits/payos/orders/$orderCode/cancel',
    );
    return TopUpOrder.fromJson(jMap(res.data?['data']));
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
