import 'dart:async';

import 'package:flutter_mobile/features/credits/data/credits_api.dart';

/// Serves [pages] per filter; a filter in [hold] waits for its completer.
class FakeCreditsApi implements CreditsApi {
  FakeCreditsApi({
    this.pages = const {},
    this.summaryValue = const CreditSummary(balance: 500),
  });
  final Map<CreditFilter, List<List<CreditTransaction>>> pages;
  final CreditSummary summaryValue;
  final Map<CreditFilter, Completer<void>> hold = {};
  final List<(CreditFilter, int)> calls = [];

  @override
  Future<CreditSummary> summary() async {
    summaryCalls++;
    return summaryValue;
  }

  /// Orders created here; [orderStatus] is what [orders] and [syncOrder] report for them.
  final List<int> createdTopUps = [];
  String orderStatus = 'pending';

  /// The VietQR text of a created order; null: only the PayOS page.
  String? newOrderQr;

  /// Holds back the answer of a sync, taken when it was asked.
  Completer<void>? holdSync;

  @override
  Future<TopUpOrder> createTopUp(int amountVnd) async {
    createdTopUps.add(amountVnd);
    return TopUpOrder(
      orderCode: 1000 + createdTopUps.length,
      amountVnd: amountVnd,
      credits: amountVnd ~/ creditPriceVnd,
      checkoutUrl: 'https://pay.payos.vn/web/abc',
      qrCode: newOrderQr,
    );
  }

  /// Orders the server already had, by code; a sync or cancel updates them.
  final Map<int, TopUpOrder> existing = {};

  /// What PayOS says about an [existing] order; missing: unchanged.
  final Map<int, String> payosStatus = {};

  /// Codes whose sync or cancel fails.
  final Set<int> failing = {};
  final List<int> cancelledOrders = [];
  int summaryCalls = 0;

  TopUpOrder _settle(int code, String? status) {
    final order = existing[code]!;
    return existing[code] = TopUpOrder(
      orderCode: code,
      amountVnd: order.amountVnd,
      credits: order.credits,
      status: status ?? order.status,
      checkoutUrl: order.checkoutUrl,
      qrCode: order.qrCode,
      expiresAt: order.expiresAt,
    );
  }

  @override
  Future<TopUpOrder> cancelOrder(int orderCode) async {
    cancelledOrders.add(orderCode);
    if (failing.contains(orderCode)) throw Exception('PayOS');
    return _settle(orderCode, payosStatus[orderCode] ?? 'cancelled');
  }

  @override
  Future<List<TopUpOrder>> orders() async => [
    ...existing.values,
    for (final (i, amount) in createdTopUps.indexed)
      TopUpOrder(
        orderCode: 1001 + i,
        amountVnd: amount,
        credits: amount ~/ creditPriceVnd,
        status: orderStatus,
      ),
  ];

  /// Order codes the screen asked the server to check with PayOS.
  final List<int> syncedOrders = [];

  @override
  Future<TopUpOrder> syncOrder(int orderCode) async {
    syncedOrders.add(orderCode);
    if (failing.contains(orderCode)) throw Exception('PayOS');
    if (existing.containsKey(orderCode)) {
      final answer = _settle(orderCode, payosStatus[orderCode]);
      await holdSync?.future;
      return answer;
    }
    final amount = createdTopUps[orderCode - 1001];
    return TopUpOrder(
      orderCode: orderCode,
      amountVnd: amount,
      credits: amount ~/ creditPriceVnd,
      status: orderStatus,
    );
  }

  @override
  Future<CreditPage> transactions(CreditFilter filter, int page) async {
    calls.add((filter, page));
    await hold[filter]?.future;
    final list = pages[filter] ?? const [];
    return CreditPage(
      page <= list.length ? list[page - 1] : const [],
      page: page,
      totalPages: list.isEmpty ? 1 : list.length,
    );
  }
}
