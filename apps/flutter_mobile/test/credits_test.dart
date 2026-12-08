import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_mobile/features/credits/presentation/credits_screen.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/credits_fakes.dart';
import 'support/pump_screen.dart';

CreditTransaction _tx(String id, {String type = 'charge', int amount = 20}) =>
    CreditTransaction.fromJson({
      'id': id,
      'type': type,
      'action': 'fast_report',
      'amount': amount,
      'balanceAfter': 480,
      'createdAt': '2026-11-30T08:05:00Z',
    });

void main() {
  group('models', () {
    test('summary adds rewards and refunds together', () {
      final s = CreditSummary.fromJson({
        'balance': 480,
        'totalSpent': 70,
        'totalPurchased': 500,
        'totalRewards': 40,
        'totalRefunded': 10,
      });
      expect(
        (s.balance, s.spent, s.purchased, s.rewardsAndRefunds),
        (480, 70, 500, 50),
      );
      expect(CreditSummary.fromJson(const {}).balance, 0);
    });

    test('a transaction keeps the size; the type gives the sign', () {
      final t = CreditTransaction.fromJson(const {
        'id': 't1',
        'type': 'charge',
        'action': 'standard_report',
        'amount': -50,
        'status': 'refunded',
      });
      expect(t.amount, 50);
      expect(t.isCharge, isTrue);
      expect(t.refunded, isTrue);
      expect(t.balanceAfter, isNull);
    });

    test('every backend action has a label', () {
      const actions = [
        'semantic_search',
        'trends_deterministic',
        'search_rerank',
        'fast_report', //
        'standard_report',
        'deep_mcp_report',
        'generate_gaps',
        'generate_directions',
        'gap_closure_check',
        'project_chat_message',
        'paper_request',
        'paper_download',
        'credit_topup', 'paper_upload_reward', 'paper_review_system_key',
        'paper_review_personal_key', 'paper_format_check',
        'mentor_assessment', 'generate_brief_questions',
      ];
      expect(creditActionLabels.keys.toSet(), actions.toSet());
    });

    test('the web credits page opens here; other settings stay on the web', () {
      expect(mapWebHref('/settings/credits'), '/credits');
      expect(mapWebHref('/settings/interests'), isNull);
    });
  });

  testWidgets('balance, ledger rows with sign and balance, then the filter', (
    tester,
  ) async {
    final api = FakeCreditsApi(
      pages: {
        CreditFilter.all: [
          [_tx('t1'), _tx('t2', type: 'reward', amount: 500)],
        ],
        CreditFilter.added: [
          [_tx('t2', type: 'reward', amount: 500)],
        ],
      },
    );
    await pumpScreen(
      tester,
      const CreditsScreen(),
      overrides: [creditsApiProvider.overrideWithValue(api)],
    );
    await tester.pumpAndSettle();
    expect(find.text('500 credits', findRichText: true), findsOneWidget);
    expect(find.text('−20'), findsOneWidget);
    expect(find.text('+500'), findsOneWidget);
    expect(find.text('Fast report'), findsNWidgets(2));
    expect(find.text('Balance: 480'), findsNWidgets(2));

    await tester.tap(find.widgetWithText(ChoiceChip, 'Added'));
    await tester.pumpAndSettle();
    expect(api.calls.last, (CreditFilter.added, 1));
    expect(find.text('−20'), findsNothing);
    expect(find.text('+500'), findsOneWidget);
  });

  testWidgets('a late page for the previous filter is dropped', (tester) async {
    final api = FakeCreditsApi(
      pages: {
        CreditFilter.all: [
          [_tx('old')],
        ],
        CreditFilter.spent: [
          [_tx('new', amount: 7)],
        ],
      },
    )..hold[CreditFilter.all] = Completer<void>();
    await pumpScreen(
      tester,
      const CreditsScreen(),
      overrides: [creditsApiProvider.overrideWithValue(api)],
    );
    await tester.pump();
    await tester.tap(find.widgetWithText(ChoiceChip, 'Spent'));
    await tester.pumpAndSettle();
    api.hold[CreditFilter.all]!.complete();
    await tester.pumpAndSettle();
    expect(find.text('−7'), findsOneWidget);
    expect(find.text('−20'), findsNothing);
  });

  group('top-up orders', () {
    TopUpOrder order(int code, [String status = 'pending']) => TopUpOrder(
      orderCode: code,
      amountVnd: 10000,
      credits: 100,
      status: status,
    );

    Future<void> open(WidgetTester tester, FakeCreditsApi api) async {
      await pumpScreen(
        tester,
        const CreditsScreen(),
        overrides: [creditsApiProvider.overrideWithValue(api)],
      );
      await tester.pumpAndSettle();
    }

    testWidgets('a payment missed while the screen was closed is found on opening', (tester) async {
      final api = FakeCreditsApi()
        ..existing[7] = order(7)
        ..payosStatus[7] = 'paid';
      await open(tester, api);
      expect(api.syncedOrders, [7]);
      expect(find.text('Top-up complete. Your balance has been updated.'), findsOneWidget);
      expect(api.summaryCalls, greaterThan(1));
    });

    testWidgets('an unpaid or finished order says nothing on opening', (tester) async {
      final api = FakeCreditsApi()
        ..existing[7] = order(7)
        ..existing[8] = order(8)
        ..existing[9] = order(9, 'paid')
        ..payosStatus[8] = 'expired';
      await open(tester, api);
      expect(api.syncedOrders, [7, 8]);
      expect(find.byType(SnackBar), findsNothing);
    });

    testWidgets('pull to refresh reloads and says so when PayOS cannot be asked', (tester) async {
      final api = FakeCreditsApi()
        ..existing[7] = order(7)
        ..failing.add(7);
      await open(tester, api);
      expect(find.byType(SnackBar), findsNothing);
      final summaries = api.summaryCalls;
      final pages = api.calls.length;
      await tester.fling(find.byType(ListView), const Offset(0, 600), 1500);
      await tester.pumpAndSettle();
      expect(api.summaryCalls, greaterThan(summaries));
      expect(api.calls.length, greaterThan(pages));
      expect(find.text('Unable to update the payment.'), findsOneWidget);
    });

    testWidgets('only a pending order can be checked or cancelled', (tester) async {
      final api = FakeCreditsApi()
        ..existing[7] = order(7)
        ..existing[8] = order(8, 'paid')
        ..existing[9] = order(9, 'cancelled');
      await open(tester, api);
      await tester.tap(find.text('Top-up history'));
      await tester.pumpAndSettle();
      expect(find.text('PayOS top-up'), findsNWidgets(3));
      expect(find.text('Check status'), findsOneWidget);
      expect(find.text('+100 credits'), findsOneWidget);

      await tester.tap(find.text('Check status'));
      await tester.pumpAndSettle();
      expect(find.text('Payment is still pending.'), findsOneWidget);

      ScaffoldMessenger.of(tester.element(find.byType(ListView))).clearSnackBars();
      await tester.tap(find.text('Cancel payment'));
      await tester.pumpAndSettle();
      expect(api.cancelledOrders, [7]);
      expect(find.text('Payment cancelled.'), findsOneWidget);
      expect(find.text('Cancel payment'), findsNothing);
    });

    testWidgets('cancelling an order paid a moment ago reports the payment', (tester) async {
      final api = FakeCreditsApi()..existing[7] = order(7);
      await open(tester, api);
      await tester.tap(find.text('Top-up history'));
      await tester.pumpAndSettle();
      api.payosStatus[7] = 'paid';
      await tester.tap(find.text('Cancel payment'));
      await tester.pumpAndSettle();
      expect(find.text('Payment confirmed. Credits added.'), findsOneWidget);
    });

    testWidgets('no orders yet', (tester) async {
      await open(tester, FakeCreditsApi());
      await tester.tap(find.text('Top-up history'));
      await tester.pumpAndSettle();
      expect(find.text('No top-ups yet'), findsOneWidget);
    });
  });

  testWidgets('an empty ledger says so', (tester) async {
    await pumpScreen(
      tester,
      const CreditsScreen(),
      overrides: [creditsApiProvider.overrideWithValue(FakeCreditsApi())],
    );
    await tester.pumpAndSettle();
    expect(find.text('No credit transactions yet'), findsOneWidget);
  });

  testWidgets('an empty filtered view does not claim the ledger is empty', (tester) async {
    await pumpScreen(
      tester,
      const CreditsScreen(),
      overrides: [
        creditsApiProvider.overrideWithValue(FakeCreditsApi(
          pages: {
            CreditFilter.all: [
              [_tx('old')],
            ],
          },
        )),
      ],
    );
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(ChoiceChip, 'Spent'));
    await tester.pumpAndSettle();
    expect(find.text('No transactions in this view'), findsOneWidget);
    expect(find.text('Choose All activity to see every transaction.'), findsOneWidget);
    expect(find.text('No credit transactions yet'), findsNothing);
  });
}
