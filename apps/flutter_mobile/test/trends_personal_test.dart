import 'package:flutter/material.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';
import 'package:flutter_mobile/features/trends/data/trend_personal_scope.dart';
import 'package:flutter_mobile/features/trends/data/trends_api.dart';
import 'package:flutter_mobile/features/trends/presentation/trends_screen.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/legacy.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'auth_test_support.dart';
import 'support/pump_screen.dart';
import 'support/trend_forecast_fakes.dart';

const _twoFields = TrendPersonalScope(
  status: TrendPersonalStatus.matched,
  fields: ['Education', 'Computer Vision'],
  unmatched: ['Marine Biology'],
);

typedef _Asked = ({
  List<TrendsOverviewParams> overview,
  List<TrendForecastParams> forecast,
});

/// The Trends screen of a reader whose profile gives [scope]. Like the API,
/// the list is personal only when the profile matches.
Future<_Asked> _pump(
  WidgetTester tester, {
  TrendPersonalScope scope = _twoFields,
  TrendForecast? Function(TrendForecastParams p)? forecast,
  Size size = const Size(412, 4000),
}) async {
  final asked = (
    overview: <TrendsOverviewParams>[],
    forecast: <TrendForecastParams>[],
  );
  await pumpScreen(
    tester,
    const TrendsScreen(),
    size: size,
    overrides: [
      trendPersonalScopeProvider.overrideWith((ref) async => scope),
      trendsOverviewProvider.overrideWith((ref, p) async {
        asked.overview.add(p);
        return TrendsOverview(
          topics: const [
            TrendingTopic(
              topic: 'AI in Education',
              totalPapers: 100,
              yearlyBreakdown: [],
              classification: TrendClassification(
                verdict: TrendVerdict.rising,
              ),
            ),
          ],
          mine: p.mine && scope.status == TrendPersonalStatus.matched,
          risingKeywords: const [
            RisingKeyword(
              keyword: 'whole IT keyword',
              totalPapers: 50,
              z: 9.3,
              qValue: 0.001,
              papersA: 5,
              papersB: 45,
              yearlyBreakdown: [],
            ),
          ],
        );
      }),
      trendEmergingProvider.overrideWith(
        (ref, filters) async => TrendEmergingResponse.fromJson(const {
          'dataSource': 'openalex',
          'earlierPeriod': {'yearFrom': 2016, 'yearTo': 2022, 'papers': 10},
          'recentPeriod': {'yearFrom': 2023, 'yearTo': 2025, 'papers': 10},
          'keywords': <Object>[],
        }),
      ),
      trendForecastProvider.overrideWith((ref, p) async {
        asked.forecast.add(p);
        return forecast == null ? sampleForecast(mine: p.mine) : forecast(p);
      }),
    ],
  );
  return asked;
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  group('requests', () {
    test('the personal scope is sent with the overview only', () {
      const params = TrendsOverviewParams(mine: true, field: 'Education');
      expect(params.toOverviewQuery()['scope'], 'mine');
      expect(params.toOverviewQuery()['field'], 'Education');
      expect(params.toQuery().containsKey('scope'), isFalse);
      expect(
        const TrendsOverviewParams(field: 'Education').toOverviewQuery(),
        isNot(contains('field')),
        reason: 'a field only narrows the personal list',
      );
    });

    test('each scope is its own request', () {
      const all = TrendsOverviewParams();
      const mine = TrendsOverviewParams(mine: true);
      expect(mine, isNot(all));
      expect(
        mine,
        isNot(const TrendsOverviewParams(mine: true, field: 'Education')),
      );
      expect(mine, const TrendsOverviewParams(mine: true));
    });

    test('an unknown profile status reads as unavailable', () {
      final scope = TrendPersonalScope.fromJson(const {'status': 'new_one'});
      expect(scope.status, TrendPersonalStatus.unavailable);
      expect(scope.fields, isEmpty);
    });

    test('parses a forecast', () {
      final f = sampleForecast();
      expect(f.mine, isTrue);
      expect(f.decisionYear, 2026);
      expect(f.ranked.map((t) => t.rank), isNot(contains(0)));
      expect(f.flaggedTopics.single.topicName, 'Reassigned Topic');
      final first = f.ranked.first;
      expect(first.outlook, TrendForecastOutlook.likely);
      expect(first.firstHalfChangePct, 44.4);
      expect(first.strongest.first, (
        signal: 'firstHalfShareChangePct',
        up: true,
      ));
      expect(first.explanation?.reasons, ['Its share rose early this year.']);
      expect(f.highlights.first.field, 'Education');
    });
  });

  testWidgets('opens with the fields of the profile and leaves out IT-wide '
      'keywords', (tester) async {
    final asked = await _pump(tester);
    expect(asked.overview.single, trendsDefaultParams);
    expect(asked.overview.single.mine, isTrue);
    expect(find.text('whole IT keyword'), findsNothing);
    expect(find.textContaining('Marine Biology'), findsOneWidget);

    await _tap(tester, find.text('Computer Vision'));
    expect(asked.overview.last.field, 'Computer Vision');

    await _tap(tester, find.text('All IT'));
    expect(asked.overview.last.mine, isFalse);
    expect(asked.overview.last.field, isEmpty);
    expect(find.text('whole IT keyword'), findsOneWidget);
  });

  testWidgets('one field needs no chip of its own', (tester) async {
    await _pump(
      tester,
      scope: const TrendPersonalScope(
        status: TrendPersonalStatus.matched,
        fields: ['Education'],
      ),
    );
    expect(find.widgetWithText(ChoiceChip, 'My fields'), findsOneWidget);
    expect(find.widgetWithText(ChoiceChip, 'All IT'), findsOneWidget);
    expect(find.widgetWithText(ChoiceChip, 'Education'), findsNothing);
  });

  for (final (status, text) in [
    (TrendPersonalStatus.noProfile, 'Add research interests to see'),
    (TrendPersonalStatus.tooFew, 'has too few topics for your fields'),
    (TrendPersonalStatus.unavailable, 'could not be matched right now'),
  ]) {
    testWidgets('${status.apiName}: says why all of IT is shown', (
      tester,
    ) async {
      await _pump(tester, scope: TrendPersonalScope(status: status));
      expect(find.textContaining(text), findsOneWidget);
      expect(find.byType(ChoiceChip), findsNothing);
      expect(find.text('whole IT keyword'), findsOneWidget);
    });
  }

  testWidgets('without research fields, one tap opens Account', (tester) async {
    await _pump(
      tester,
      scope: const TrendPersonalScope(status: TrendPersonalStatus.noProfile),
    );
    await _tap(tester, find.text('Edit interests'));
    expect(find.text('route:/account'), findsOneWidget);
  });

  test('edited interests ask for the personal lists again', () {
    final user = StateProvider<User?>((ref) => testUser());
    final container = ProviderContainer(
      overrides: [currentUserProvider.overrideWith((ref) => ref.watch(user))],
    );
    addTearDown(container.dispose);
    final before = container.read(trendReaderProvider);
    container.read(user.notifier).state = testUser().copyWith(
      researchInterests: ['Education'],
    );
    expect(container.read(trendReaderProvider), isNot(before));
  });

  testWidgets('the forecast is asked for when opened, and lists each field '
      'first', (tester) async {
    final asked = await _pump(tester);
    expect(asked.forecast, isEmpty);
    await _tap(tester, find.text('Forecast'));
    expect(asked.forecast.single, (lang: 'en', mine: true, field: ''));
    expect(find.text('Highlights in your fields'), findsOneWidget);
    expect(find.textContaining('Data up to Jun 30, 2026'), findsOneWidget);
    expect(
      find.text('The latest forecast has no topics in this field.'),
      findsOneWidget,
    );
    // About all of IT: folded away.
    expect(find.text('The whole IT field'), findsOneWidget);
    expect(find.text('AI leads the field'), findsNothing);

    await _tap(tester, find.text('View this field').first);
    expect(asked.forecast.last.field, 'Education');
    expect(asked.overview.last.field, 'Education', reason: 'one choice');
  });

  testWidgets('all of IT: the overall picture comes first, no highlights', (
    tester,
  ) async {
    final asked = await _pump(tester);
    await _tap(tester, find.text('All IT'));
    await _tap(tester, find.text('Forecast'));
    expect(asked.forecast.single.mine, isFalse);
    expect(find.text('Highlights in your fields'), findsNothing);
    expect(find.text('AI leads the field'), findsOneWidget);
    // Theme topics are named, also one that is not in the list; an id
    // without a name is left out.
    expect(
      find.text('AI in Education · Topic outside the list'),
      findsOneWidget,
    );
    expect(find.textContaining('T-unknown'), findsNothing);
  });

  testWidgets('a long ranking starts with ten topics', (tester) async {
    await _pump(tester, forecast: (_) => sampleForecast(extraTopics: 12));
    await _tap(tester, find.text('Forecast'));
    expect(find.text('Extra topic 12'), findsNothing);
    await _tap(tester, find.textContaining('Show all'));
    expect(find.text('Extra topic 12'), findsOneWidget);
  });

  testWidgets('a topic opens its signals and explanation', (tester) async {
    await _pump(tester);
    await _tap(tester, find.text('Forecast'));
    await _tap(tester, find.text('AI in Education').last);
    expect(find.text('Rank 3 in all of IT'), findsOneWidget);
    expect(find.text('Share change, first half: +44%'), findsOneWidget);
    expect(find.text('Papers last year: 1,200'), findsOneWidget);
    expect(find.text('Its share rose early this year.'), findsOneWidget);
    await _tap(tester, find.text('Search papers'));
    expect(
      find.text('route:/search?q=AI%20in%20Education'),
      findsOneWidget,
    );
  });

  testWidgets('a topic without an explanation gets one on request', (
    tester,
  ) async {
    final asked = <String>[];
    var fail = true;
    await pumpScreen(
      tester,
      const TrendsScreen(),
      size: const Size(412, 4000),
      overrides: [
        trendPersonalScopeProvider.overrideWith((ref) async => _twoFields),
        trendsOverviewProvider.overrideWith(
          (ref, p) async => const TrendsOverview(topics: []),
        ),
        trendForecastProvider.overrideWith((ref, p) async {
          asked.add('list');
          return sampleForecast();
        }),
        explainForecastTopicProvider.overrideWithValue(({
          required runId,
          required topicId,
          required lang,
        }) async {
          asked.add('$runId $topicId $lang');
          if (fail) throw Exception('down');
          return const TrendForecastExplanation(summary: 'A fresh explanation');
        }),
      ],
    );
    await _tap(tester, find.text('Forecast'));
    await _tap(tester, find.text('Human Pose and Action Recognition'));
    expect(find.text('No AI explanation for this topic yet'), findsOneWidget);
    expect(asked, ['list'], reason: 'the AI is only asked on request');
    expect(find.text('Explain trend with AI'), findsNothing);

    await _tap(tester, find.text('Explain this forecast with AI'));
    expect(
      find.text('Something went wrong. Please try again.'),
      findsOneWidget,
    );
    fail = false;
    await _tap(tester, find.text('Explain this forecast with AI'));
    expect(find.text('A fresh explanation'), findsOneWidget);
    expect(find.text('Explain this forecast with AI'), findsNothing);
    expect(asked, ['list', 'run-1 T-57 en', 'run-1 T-57 en', 'list']);
  });

  testWidgets('no forecast yet: says so and still leads to the keywords', (
    tester,
  ) async {
    await _pump(tester, forecast: (_) => null);
    await _tap(tester, find.text('Forecast'));
    expect(find.text('No forecast has been run yet.'), findsOneWidget);
    await _tap(tester, find.text('Emerging keywords'));
    expect(find.text('Early signal, not a forecast'), findsOneWidget);
  });
}
