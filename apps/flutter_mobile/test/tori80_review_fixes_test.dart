import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/api_exception.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/network/api_envelope.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/reload_after_web.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_mobile/features/credits/presentation/credits_screen.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/credits_fakes.dart';
import 'support/pump_screen.dart';

DioException _apiError(
  int status, {
  String code = 'BAD_REQUEST',
  Object? details,
}) {
  final options = RequestOptions(path: '/reports');
  return DioException(
    requestOptions: options,
    response: Response<void>(requestOptions: options, statusCode: status),
    error: ApiException(
      message: 'Insufficient credits. Required: 50, available: 12',
      statusCode: status,
      errorDetail: ApiErrorDetail(code: code, message: 'x', details: details),
    ),
  );
}

Future<void> _resume(WidgetTester tester) async {
  tester.binding
    ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
    ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
    ..handleAppLifecycleStateChanged(AppLifecycleState.paused);
  await tester.pump();
  tester.binding
    ..handleAppLifecycleStateChanged(AppLifecycleState.hidden)
    ..handleAppLifecycleStateChanged(AppLifecycleState.inactive)
    ..handleAppLifecycleStateChanged(AppLifecycleState.resumed);
  await tester.pumpAndSettle();
}

void main() {
  group('credit shortfall (backend 400 with required / available)', () {
    test('is read from the error details', () {
      final error = _apiError(
        400,
        details: {'required': 50, 'available': 12, 'action': 'standard_report'},
      );
      expect(creditShortfall(error), (required: 50, available: 12));
    });

    test('any other failure is not a shortfall', () {
      expect(
        creditShortfall(_apiError(400, details: {'field': 'topic'})),
        isNull,
      );
      expect(
        creditShortfall(
          _apiError(500, details: {'required': 1, 'available': 0}),
        ),
        isNull,
      );
      expect(creditShortfall(_apiError(400)), isNull);
      expect(creditShortfall(Exception('offline')), isNull);
    });
  });

  group('opening web pages', () {
    test(
      'only http(s) is opened; other schemes from data are refused',
      () async {
        for (final url in [
          'intent://scan#Intent;end',
          'file:///sdcard/x',
          'javascript:alert(1)',
          'mailto:a@b.c',
        ]) {
          expect(await openWebUrl(Uri.parse(url)), isFalse, reason: url);
        }
      },
    );
  });

  group('ReloadAfterWeb', () {
    testWidgets('reloads only after a web page was opened from the app', (
      tester,
    ) async {
      var reloads = 0;
      await tester.pumpWidget(
        ReloadAfterWeb(onReturn: () => reloads++, child: const SizedBox()),
      );
      await _resume(tester);
      expect(reloads, 0, reason: 'an ordinary return reloads nothing');

      webHandOffs.value++;
      await _resume(tester);
      expect(reloads, 1);

      await _resume(tester);
      expect(reloads, 1, reason: 'the same hand-off is not counted twice');
    });
  });

  group('top-up inside the app', () {
    Future<(FakeCreditsApi, List<Uri>)> start(WidgetTester tester) async {
      final api = FakeCreditsApi();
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
      await tester.tap(find.text('Top up credits'));
      await tester.pumpAndSettle();
      return (api, opened);
    }

    testWidgets(
      'the web amounts, one order per confirm, checkout opened over the app',
      (tester) async {
        final (api, opened) = await start(tester);
        for (final amount in [
          '10.000 ₫',
          '20.000 ₫',
          '50.000 ₫',
          '100.000 ₫',
        ]) {
          expect(find.text(amount), findsOneWidget);
        }
        // The balance card says 500 credits too: the 50,000 VND choice buys as many.
      expect(find.text('500 credits'), findsNWidgets(2));
        await tester.tap(find.text('50.000 ₫'));
        await tester.tap(find.text('Continue to secure payment'));
        await tester.pumpAndSettle();
        expect(api.createdTopUps, [50000]);
        expect(opened.single.toString(), 'https://pay.payos.vn/web/abc');
      },
    );

    testWidgets('cancelling the sheet creates no order', (tester) async {
      final (api, opened) = await start(tester);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(api.createdTopUps, isEmpty);
      expect(opened, isEmpty);
    });

    for (final (status, message) in [
      ('paid', 'Top-up complete. Your balance has been updated.'),
      (
        'pending',
        'Waiting for PayOS to confirm the payment. Your balance updates as soon as it does.',
      ),
      ('expired', 'The payment was not completed.'),
    ]) {
      testWidgets('back from PayOS: a $status order says so', (tester) async {
        final (api, _) = await start(tester);
        await tester.tap(find.text('Continue to secure payment'));
        await tester.pumpAndSettle();
        api.orderStatus = status;
        await _resume(tester);
        expect(api.syncedOrders, [1001]);
        expect(find.text(message), findsOneWidget);
      });
    }
  });
}
