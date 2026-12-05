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
  Future<CreditSummary> summary() async => summaryValue;

  /// Orders created here; [orderStatus] is what [orders] and [syncOrder] report for them.
  final List<int> createdTopUps = [];
  String orderStatus = 'pending';

  @override
  Future<TopUpOrder> createTopUp(int amountVnd) async {
    createdTopUps.add(amountVnd);
    return TopUpOrder(
      orderCode: 1000 + createdTopUps.length,
      amountVnd: amountVnd,
      credits: amountVnd ~/ creditPriceVnd,
      checkoutUrl: 'https://pay.payos.vn/web/abc',
    );
  }

  @override
  Future<List<TopUpOrder>> orders() async => [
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
