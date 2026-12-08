import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_mobile/features/credits/data/qr_image.dart';
import 'package:flutter_mobile/features/credits/data/viet_qr.dart';
import 'package:flutter_mobile/features/credits/presentation/credits_screen.dart';
import 'package:flutter_mobile/features/credits/presentation/top_up_payment_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qr_flutter/qr_flutter.dart';

import 'support/credits_fakes.dart';
import 'support/pump_screen.dart';

// Checksums computed outside the app (Python binascii.crc_hqx).
const _qr =
    '00020101021238590010A000000727012900069704180115V3CAS01234567890208QRIBFTTA53037045405100005802VN62250821CS1ABC Nap 100 credit6304E413';
const _unknownBankNoNote =
    '00020101021238590010A000000727012900069999990115V3CAS01234567890208QRIBFTTA53037045405100005802VN630407FD';
const _noAmount =
    '00020101021238590010A000000727012900069704180115V3CAS01234567890208QRIBFTTA53037045802VN62250821CS1ABC Nap 100 credit6304C6FB';
const _dollars =
    '00020101021238590010A000000727012900069704180115V3CAS01234567890208QRIBFTTA53038405405100005802VN62250821CS1ABC Nap 100 credit6304B6BB';

const _waiting = 'Waiting for your transfer. This page updates by itself.';

TopUpOrder _order({int amount = 10000, String? qrCode = _qr, Duration left = const Duration(minutes: 14)}) =>
    TopUpOrder(
      orderCode: 7,
      amountVnd: amount,
      credits: amount ~/ creditPriceVnd,
      checkoutUrl: 'https://pay.payos.vn/web/abc',
      qrCode: qrCode,
      expiresAt: DateTime.now().add(left),
    );

void main() {
  group('VietQr', () {
    test('reads the bank, account, amount and note', () {
      final qr = VietQr.tryParse(_qr)!;
      expect(
        (qr.bankName, qr.accountNumber, qr.amountVnd, qr.note),
        ('BIDV', 'V3CAS0123456789', 10000, 'CS1ABC Nap 100 credit'),
      );
    });

    test('an unknown bank and a missing note stay unnamed', () {
      final qr = VietQr.tryParse(_unknownBankNoNote)!;
      expect((qr.bankName, qr.note), (null, null));
    });

    test('anything altered, cut short or not a VND amount is refused', () {
      for (final bad in [
        null,
        '',
        'hello',
        _qr.replaceFirst('0123456789', '0123456780'),
        _qr.substring(0, 60),
        _noAmount,
        _dollars,
      ]) {
        expect(VietQr.tryParse(bad), isNull, reason: '$bad');
      }
    });
  });

  group('TopUpOrder', () {
    test('a code for another amount is not offered', () {
      expect(_order().transfer, isNotNull);
      expect(_order(amount: 20000).transfer, isNull);
    });

    test('the time left comes from the server, else 15 minutes', () {
      Duration left(Map<String, Object?> json) =>
          TopUpOrder.fromJson(json).expiresAt!.difference(DateTime.now());
      expect(left({'expiresInSeconds': 60}).inSeconds, inInclusiveRange(58, 60));
      expect(left({}).inSeconds, inInclusiveRange(898, 900));
      final created = DateTime.now().toUtc().subtract(const Duration(minutes: 20));
      expect(TopUpOrder.fromJson({'createdAt': created.toIso8601String()}).isPayable, isFalse);
    });
  });

  testWidgets('the saved picture is a PNG', (tester) async {
    final png = (await tester.runAsync(() => qrPng(_qr)))!;
    expect(png.sublist(1, 4), 'PNG'.codeUnits);
  });

  group('payment screen', () {
    late FakeCreditsApi api;
    late List<(String, String)> saved;
    late bool photosAllowed;

    Future<void> open(WidgetTester tester, {TopUpOrder? order}) async {
      final it = order ?? _order();
      api = FakeCreditsApi()..existing[7] = it;
      saved = [];
      photosAllowed = true;
      await pumpScreen(
        tester,
        TopUpPaymentScreen(order: it, transfer: it.transfer!),
        overrides: [
          creditsApiProvider.overrideWithValue(api),
          qrImageSaverProvider.overrideWithValue((data, name) async {
            saved.add((data, name));
            return photosAllowed;
          }),
        ],
      );
    }

    Future<void> tick(WidgetTester tester) async {
      await tester.pump(const Duration(seconds: 5));
      await tester.pump();
    }

    testWidgets('shows the code and the transfer, and waits while unpaid', (tester) async {
      await open(tester);
      expect(find.byType(QrImageView), findsOneWidget);
      for (final text in ['BIDV', 'V3CAS0123456789', 'CS1ABC Nap 100 credit', _waiting]) {
        expect(find.text(text), findsOneWidget);
      }
      expect(find.textContaining('Expires in 13:'), findsOneWidget);
      await tick(tester);
      await tick(tester);
      expect(api.syncedOrders, [7, 7]);
      expect(find.byType(QrImageView), findsOneWidget);
    });

    testWidgets('a confirmed payment ends the wait and the checks', (tester) async {
      await open(tester);
      api.payosStatus[7] = 'paid';
      await tick(tester);
      expect(find.text('Top-up complete'), findsOneWidget);
      expect(find.text('100 credits were added to your balance.'), findsOneWidget);
      expect(find.byType(QrImageView), findsNothing);
      final checks = api.syncedOrders.length;
      await tick(tester);
      expect(api.syncedOrders.length, checks);
    });

    testWidgets('no checks in the background, one at once on return', (tester) async {
      await open(tester);
      [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused].forEach(tester.binding.handleAppLifecycleStateChanged);
      await tester.pump(const Duration(minutes: 1));
      expect(api.syncedOrders, isEmpty);
      api.payosStatus[7] = 'paid';
      [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed].forEach(tester.binding.handleAppLifecycleStateChanged);
      await tester.pumpAndSettle();
      expect(api.syncedOrders, [7]);
      expect(find.text('Top-up complete'), findsOneWidget);
    });

    testWidgets('a check that hangs does not hold up the one on return', (tester) async {
      await open(tester);
      final stuck = api.holdSync = Completer<void>();
      await tick(tester);
      expect(api.syncedOrders, [7]);
      [AppLifecycleState.inactive, AppLifecycleState.hidden, AppLifecycleState.paused]
          .forEach(tester.binding.handleAppLifecycleStateChanged);
      api
        ..holdSync = null
        ..payosStatus[7] = 'paid';
      [AppLifecycleState.hidden, AppLifecycleState.inactive, AppLifecycleState.resumed]
          .forEach(tester.binding.handleAppLifecycleStateChanged);
      await tester.pump();
      await tester.pump();
      expect(find.text('Top-up complete'), findsOneWidget);
      stuck.complete();
      await tester.pumpAndSettle();
      expect(find.text('Top-up complete'), findsOneWidget);
    });

    testWidgets('a check that never answers is given up and tried again', (tester) async {
      await open(tester);
      final stuck = api.holdSync = Completer<void>();
      await tick(tester);
      await tester.pump(const Duration(seconds: 15));
      expect(find.text('The payment could not be checked. Trying again.'), findsOneWidget);
      api.holdSync = null;
      await tick(tester);
      expect(api.syncedOrders, [7, 7]);
      expect(find.text(_waiting), findsOneWidget);
      stuck.complete();
    });

    testWidgets('a failed check says so and is tried again', (tester) async {
      await open(tester);
      api.failing.add(7);
      await tick(tester);
      expect(find.text('The payment could not be checked. Trying again.'), findsOneWidget);
      api.failing.clear();
      await tick(tester);
      expect(find.text(_waiting), findsOneWidget);
    });

    testWidgets('cancelled stays cancelled when an older check answers late', (tester) async {
      await open(tester);
      final late = api.holdSync = Completer<void>();
      await tick(tester);
      await tester.tap(find.text('Cancel payment'));
      await tester.pump();
      expect(find.text('Payment cancelled'), findsOneWidget);
      late.complete();
      await tester.pumpAndSettle();
      expect(find.text('Payment cancelled'), findsOneWidget);
      expect(find.byType(QrImageView), findsNothing);
    });

    testWidgets('cancelling an order just paid reports the payment', (tester) async {
      await open(tester);
      api.payosStatus[7] = 'paid';
      await tester.tap(find.text('Cancel payment'));
      await tester.pumpAndSettle();
      expect(find.text('Top-up complete'), findsOneWidget);
    });

    testWidgets('a cancel that fails keeps the code', (tester) async {
      await open(tester);
      api.failing.add(7);
      await tester.tap(find.text('Cancel payment'));
      await tester.pump();
      await tester.pump();
      expect(find.text('Unable to update the payment.'), findsOneWidget);
      expect(find.byType(QrImageView), findsOneWidget);
    });

    testWidgets('time up: the code goes, a late payment still shows', (tester) async {
      await open(tester, order: _order(left: Duration.zero));
      expect(find.byType(QrImageView), findsNothing);
      expect(find.text('This QR code has expired'), findsOneWidget);
      api.payosStatus[7] = 'paid';
      await tick(tester);
      expect(find.text('Top-up complete'), findsOneWidget);
    });

    testWidgets('saves the code, or says photos are not allowed', (tester) async {
      await open(tester);
      await tester.tap(find.text('Save QR code'));
      await tester.pumpAndSettle();
      expect(saved, [(_qr, 'lumigap-topup-7')]);
      expect(find.text('QR code saved to your photos.'), findsOneWidget);
      photosAllowed = false;
      await tester.tap(find.text('Save QR code'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Photo access is off'), findsOneWidget);
    });

    testWidgets('copies the amount as digits', (tester) async {
      String? copied;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') copied = (call.arguments as Map)['text'] as String?;
        return null;
      });
      addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
      await open(tester);
      await tester.tap(find.byTooltip('Copy: Amount'));
      await tester.pump();
      expect(copied, '10000');
    });

    testWidgets('an unknown bank leaves only the code', (tester) async {
      await open(tester, order: _order(qrCode: _unknownBankNoNote));
      expect(find.byType(QrImageView), findsOneWidget);
      expect(find.text('Or transfer manually'), findsNothing);
    });

    testWidgets('fits a small phone with large text', (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      final it = _order();
      await pumpScreen(
        tester,
        TopUpPaymentScreen(order: it, transfer: it.transfer!),
        overrides: [creditsApiProvider.overrideWithValue(FakeCreditsApi()..existing[7] = it)],
        size: const Size(320, 640),
      );
      await tester.drag(find.byType(ListView), const Offset(0, -2000));
      await tester.pump();
      expect(tester.takeException(), isNull);
    });
  });

  group('from the credits screen', () {
    Future<(FakeCreditsApi, List<Uri>)> credits(WidgetTester tester, FakeCreditsApi api) async {
      final opened = <Uri>[];
      await pumpScreen(
        tester,
        const CreditsScreen(),
        overrides: [
          creditsApiProvider.overrideWithValue(api),
          urlOpenerProvider.overrideWithValue((uri) async {
            opened.add(uri);
            return true;
          }),
        ],
      );
      return (api, opened);
    }

    testWidgets('a new order is paid in the app, then found in the history', (tester) async {
      final (api, opened) = await credits(tester, FakeCreditsApi()..newOrderQr = _qr);
      await tester.tap(find.text('Top up credits'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('10.000 ₫'));
      await tester.tap(find.text('Continue to secure payment'));
      await tester.pumpAndSettle();
      expect(api.createdTopUps, [10000]);
      expect(find.byType(QrImageView), findsOneWidget);
      expect(opened, isEmpty);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('PayOS top-up'), findsOneWidget);
    });

    testWidgets('a pending order can be continued until it runs out', (tester) async {
      await credits(tester, FakeCreditsApi()..existing[7] = _order());
      await tester.tap(find.text('Top-up history'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue payment'));
      await tester.pumpAndSettle();
      expect(find.byType(QrImageView), findsOneWidget);

      await credits(tester, FakeCreditsApi()..existing[7] = _order(left: Duration.zero));
      await tester.tap(find.text('Top-up history'));
      await tester.pumpAndSettle();
      expect(find.text('Check status'), findsOneWidget);
      expect(find.text('Continue payment'), findsNothing);
    });

    testWidgets('without a usable code the PayOS page opens', (tester) async {
      final (_, opened) = await credits(tester, FakeCreditsApi()..existing[7] = _order(amount: 20000));
      await tester.tap(find.text('Top-up history'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue payment'));
      await tester.pumpAndSettle();
      expect(opened.single.host, 'pay.payos.vn');
    });
  });
}
