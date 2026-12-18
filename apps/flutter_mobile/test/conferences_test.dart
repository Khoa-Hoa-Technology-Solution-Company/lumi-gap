import 'dart:async';

import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/features/conferences/data/conferences_api.dart';
import 'package:flutter_mobile/features/conferences/presentation/conference_card.dart';
import 'package:flutter_mobile/features/conferences/providers/conference_list_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> conferenceJson(String id, {String state = 'OPEN', int days = 20, String? abstract}) => {
      'id': id,
      'acronym': 'ICSE',
      'name': 'International Conference on Software Engineering',
      'edition': 2027,
      'format': 'HYBRID',
      'city': 'Rio',
      'country': 'TBA',
      'submissionDeadline': '2027-03-01',
      'abstractDeadline': abstract,
      'nextDeadline': abstract ?? '2027-03-01',
      'deadlineState': state,
      'daysUntilDeadline': days,
      'coreRank': 'A*',
      'scopusIndexed': true,
      'topics': ['testing', 'AI'],
      'paperTypes': ['FULL'],
      'datesConfirmed': false,
    };

Conference conference(String id) => Conference.fromJson(conferenceJson(id));

/// Pages are answered by completers, so a test decides the order of replies.
class FakeConferencesApi implements ConferencesApi {
  final List<({ConferenceFilters filters, int page, Completer<ConferencePage> reply})> calls = [];

  @override
  Future<ConferencePage> list(ConferenceFilters filters, {required int page}) {
    final reply = Completer<ConferencePage>();
    calls.add((filters: filters, page: page, reply: reply));
    return reply.future;
  }

  @override
  Future<ConferenceStats> stats(ConferenceFilters filters) async => const ConferenceStats();

  @override
  Future<List<ProjectConferenceRecommendations>> recommend({required String locale, String? projectId}) async => const [];
}

Future<void> settle() => pumpEventQueue();

void main() {
  group('Conference', () {
    test('parses the API shape and hides TBA from the location', () {
      final c = conference('c1');
      expect(c.acronym, 'ICSE');
      expect(c.edition, 2027);
      expect(c.location, 'Rio');
      expect(c.datesConfirmed, isFalse);
      expect(c.closed, isFalse);
      expect(c.abstractIsNext, isFalse);
    });

    test('the abstract deadline is next while it is ahead', () {
      expect(Conference.fromJson(conferenceJson('c', abstract: '2027-02-15')).abstractIsNext, isTrue);
    });

    test('a date without a time is that calendar day', () {
      expect(conferenceDate('2027-03-01', AppLocale.vi), '01/03/2027');
      expect(conferenceDate(null, AppLocale.vi), isNull);
      expect(conferenceDateRange('2027-05-03', '2027-05-03', AppLocale.vi), '03/05/2027');
      expect(conferenceDateRange('2027-05-03', '2027-05-06', AppLocale.vi), '03/05/2027 – 06/05/2027');
    });
  });

  group('ConferenceFilters', () {
    test('query like the web: arrays joined, empty and false dropped', () {
      const filters = ConferenceFilters(q: '  ai ', coreRank: ['A*', 'A'], scopusOnly: true, deadlineWithinDays: 30);
      expect(filters.toQuery(), {'q': 'ai', 'coreRank': 'A*,A', 'scopusOnly': true, 'deadlineWithinDays': 30, 'sort': 'deadline'});
      expect(const ConferenceFilters().toQuery(withSort: false), isEmpty);
    });

    test('counts sheet filters only, and clearing keeps search and sort', () {
      const filters = ConferenceFilters(q: 'x', sort: 'rank', area: 'AI', includeClosed: true);
      expect(filters.activeCount, 2);
      expect(filters.cleared(), const ConferenceFilters(q: 'x', sort: 'rank'));
    });

    test('a deadline window can be set back to "any"', () {
      const filters = ConferenceFilters(deadlineWithinDays: 7);
      expect(filters.copyWith(deadlineWithinDays: () => null).deadlineWithinDays, isNull);
    });
  });

  group('ConferenceListController', () {
    late FakeConferencesApi api;
    late ProviderContainer container;

    setUp(() {
      api = FakeConferencesApi();
      container = ProviderContainer(overrides: [conferencesApiProvider.overrideWithValue(api)]);
      addTearDown(container.dispose);
      container.listen(conferenceListProvider, (_, _) {});
    });

    ConferenceListState read() => container.read(conferenceListProvider);
    ConferenceListController notifier() => container.read(conferenceListProvider.notifier);

    test('loads the first page', () async {
      await settle();
      api.calls.single.reply.complete(ConferencePage(items: [conference('a')], total: 1, totalPages: 1));
      await settle();
      expect(read().items.map((c) => c.id), ['a']);
      expect(read().loading, isFalse);
      expect(read().hasMore, isFalse);
    });

    test('an answer for older filters never replaces the newer list', () async {
      await settle();
      notifier().setFilters(const ConferenceFilters(area: 'AI'));
      await settle();
      expect(api.calls, hasLength(2));
      api.calls[1].reply.complete(ConferencePage(items: [conference('new')], total: 1, totalPages: 1));
      await settle();
      api.calls[0].reply.complete(ConferencePage(items: [conference('old')], total: 1, totalPages: 1));
      await settle();
      expect(read().items.map((c) => c.id), ['new']);
      expect(read().filters.area, 'AI');
    });

    test('loads the next page once and never shows a conference twice', () async {
      await settle();
      api.calls[0].reply.complete(ConferencePage(items: [conference('a'), conference('b')], total: 3, totalPages: 2));
      await settle();
      unawaited(notifier().loadMore());
      unawaited(notifier().loadMore());
      await settle();
      expect(api.calls.where((c) => c.page == 2), hasLength(1));
      api.calls.last.reply.complete(ConferencePage(items: [conference('b'), conference('c')], total: 3, totalPages: 2));
      await settle();
      expect(read().items.map((c) => c.id), ['a', 'b', 'c']);
      expect(read().hasMore, isFalse);
      await notifier().loadMore();
      expect(api.calls, hasLength(2));
    });

    test('a failed next page keeps the list and can be retried', () async {
      await settle();
      api.calls[0].reply.complete(ConferencePage(items: [conference('a')], total: 2, totalPages: 2));
      await settle();
      unawaited(notifier().loadMore());
      await settle();
      api.calls.last.reply.completeError(StateError('offline'));
      await settle();
      expect(read().moreError, isTrue);
      expect(read().items, hasLength(1));
      unawaited(notifier().loadMore());
      await settle();
      expect(api.calls.where((c) => c.page == 2), hasLength(2));
    });

    test('a failed first page shows the error, and the same filters retry', () async {
      await settle();
      api.calls[0].reply.completeError(StateError('offline'));
      await settle();
      expect(read().error, isNotNull);
      notifier().setFilters(read().filters);
      await settle();
      expect(api.calls, hasLength(2));
    });
  });

  group('recommendations', () {
    test('parse per project, clamp the fit score, skip broken items', () {
      final result = ProjectConferenceRecommendations.fromJson({
        'project': {'id': 'p1', 'title': 'Federated learning', 'researchKeywords': ['FL']},
        'source': 'rules',
        'fallbackReason': 'AI quota reached',
        'summary': 'Two good fits.',
        'recommendations': [
          {'conference': conferenceJson('c1'), 'fitScore': 140, 'reasons': ['topic'], 'matchedTopics': <String>[], 'readiness': 'TIGHT', 'readinessNote': ''},
          {'fitScore': 50},
        ],
      });
      expect(result.aiSource, isFalse);
      expect(result.fallbackReason, 'AI quota reached');
      expect(result.recommendations, hasLength(1));
      expect(result.recommendations.single.fitScore, 100);
      expect(result.recommendations.single.readiness, 'TIGHT');
    });
  });
}
