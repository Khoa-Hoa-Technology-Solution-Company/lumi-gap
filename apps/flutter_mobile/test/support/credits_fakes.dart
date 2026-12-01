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
