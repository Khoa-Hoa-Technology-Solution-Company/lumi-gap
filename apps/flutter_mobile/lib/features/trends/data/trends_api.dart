import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/provider_cache.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/trends/data/trend_classification.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:meta/meta.dart';

export 'package:flutter_mobile/features/trends/data/trend_classification.dart';

/// Who the personal lists are for: a new value (another account, or research
/// interests edited in Account) asks for them again.
final Provider<String> trendReaderProvider = Provider<String>((ref) {
  final user = ref.watch(currentUserProvider);
  return [user?.id ?? '', ...?user?.researchInterests].join('\n');
});

final trendsApiProvider = Provider<TrendsApi>((ref) {
  return TrendsApi(ref.watch(apiClientProvider).dio);
});

final FutureProviderFamily<TrendsOverview, TrendsOverviewParams>
trendsOverviewProvider = FutureProvider.autoDispose
    .family<TrendsOverview, TrendsOverviewParams>((ref, params) {
      final api = ref.watch(trendsApiProvider);
      if (params.mine) {
        // One answer per account, and the profile behind it can change: not kept.
        ref.watch(trendReaderProvider);
        return api.overview(params);
      }
      return keepForAWhile(ref, api.overview(params));
    });

/// Emerging keyword signals for a scope (subfield / topic filters only; the window is fixed by the API).
final FutureProviderFamily<TrendEmergingResponse, TrendScopeFilters>
trendEmergingProvider = FutureProvider.autoDispose
    .family<TrendEmergingResponse, TrendScopeFilters>((ref, filters) {
      return keepForAWhile(
        ref,
        ref.watch(trendsApiProvider).emerging(scopeFilters: filters),
      );
    });

final FutureProviderFamily<PublicationTrend, String> trendTopicProvider =
    FutureProvider.autoDispose.family<PublicationTrend, String>((ref, topic) {
      return ref.watch(trendsApiProvider).topic(topic);
    });

/// Length of the default trend window, in years (FULL_WINDOW_YEARS in the
/// backend's trend.verdict.ts): the overview reads yearTo - 15 .. yearTo.
const trendWindowYears = 15;

/// Default year range of the trends screen: the last 15 years up to now.
({int from, int to}) defaultTrendYears([DateTime? now]) {
  final to = (now ?? DateTime.now()).year;
  return (from: to - trendWindowYears, to: to);
}

@immutable
class TrendsOverviewParams {
  const TrendsOverviewParams({
    this.yearFrom,
    this.yearTo,
    this.limit,
    this.minPapers,
    this.sortBy,
    this.sizeBands = const [],
    this.scopeFilters = const TrendScopeFilters(),
    this.mine = false,
    this.field = '',
  });

  final int? yearFrom;
  final int? yearTo;
  final int? limit;
  final int? minPapers;
  final String? sortBy;

  /// Size bands to list (`small`, `medium`, `large`); empty = all.
  final List<String> sizeBands;
  final TrendScopeFilters scopeFilters;

  /// List only the topics of the reader's academic profile. The API lists all
  /// of IT when the profile has no IT topics.
  final bool mine;

  /// With [mine]: one field of the profile; empty = all of them.
  final String field;

  /// The overview request: [toQuery] plus the personal scope, which no other
  /// trends request takes.
  Map<String, dynamic> toOverviewQuery() => {
    ...toQuery(),
    if (mine) 'scope': 'mine',
    if (mine && field.isNotEmpty) 'field': field,
  };

  Map<String, dynamic> toQuery() => {
    if (yearFrom != null) 'yearFrom': yearFrom,
    if (yearTo != null) 'yearTo': yearTo,
    if (limit != null) 'limit': limit,
    if (minPapers != null) 'minPapers': minPapers,
    if (sortBy != null) 'sortBy': sortBy,
    if (_csv(sizeBands) != null) 'sizeBands': _csv(sizeBands),
    ...scopeFilters.toQuery(),
  };

  @override
  bool operator ==(Object other) {
    return other is TrendsOverviewParams &&
        other.yearFrom == yearFrom &&
        other.yearTo == yearTo &&
        other.limit == limit &&
        other.minPapers == minPapers &&
        other.sortBy == sortBy &&
        _listEquals(other.sizeBands, sizeBands) &&
        other.scopeFilters == scopeFilters &&
        other.mine == mine &&
        other.field == field;
  }

  @override
  int get hashCode => Object.hash(
    yearFrom,
    yearTo,
    limit,
    minPapers,
    sortBy,
    Object.hashAll(sizeBands),
    scopeFilters,
    mine,
    field,
  );
}

@immutable
class TrendScopeFilters {
  const TrendScopeFilters({
    this.paperKinds = const [],
    this.openAccessStatuses = const [],
    this.providers = const [],
    this.sources = const [],
    this.citationBands = const [],
    this.domains = const [],
    this.fields = const [],
    this.subfields = const [],
    this.topics = const [],
    this.domainIds = const [],
    this.fieldIds = const [],
    this.subfieldIds = const [],
    this.topicIds = const [],
  });

  factory TrendScopeFilters.fromQuery(Map<String, String> query) {
    return TrendScopeFilters(
      paperKinds: _csvParam(query['paperKinds']),
      openAccessStatuses: _csvParam(query['openAccessStatuses']),
      providers: _csvParam(query['providers']),
      sources: _csvParam(query['sources']),
      citationBands: _csvParam(query['citationBands']),
      domains: _csvParam(query['domains']),
      fields: _csvParam(query['fields']),
      subfields: _csvParam(query['subfields']),
      topics: _csvParam(query['topics']),
      domainIds: _csvParam(query['domainIds']),
      fieldIds: _csvParam(query['fieldIds']),
      subfieldIds: _csvParam(query['subfieldIds']),
      topicIds: _csvParam(query['topicIds']),
    );
  }

  final List<String> paperKinds;
  final List<String> openAccessStatuses;
  final List<String> providers;
  final List<String> sources;
  final List<String> citationBands;
  final List<String> domains;
  final List<String> fields;
  final List<String> subfields;
  final List<String> topics;
  final List<String> domainIds;
  final List<String> fieldIds;
  final List<String> subfieldIds;
  final List<String> topicIds;

  Map<String, dynamic> toQuery() => {
    if (_csv(paperKinds) != null) 'paperKinds': _csv(paperKinds),
    if (_csv(openAccessStatuses) != null)
      'openAccessStatuses': _csv(openAccessStatuses),
    if (_csv(providers) != null) 'providers': _csv(providers),
    if (_csv(sources) != null) 'sources': _csv(sources),
    if (_csv(citationBands) != null) 'citationBands': _csv(citationBands),
    if (_csv(domains) != null) 'domains': _csv(domains),
    if (_csv(fields) != null) 'fields': _csv(fields),
    if (_csv(subfields) != null) 'subfields': _csv(subfields),
    if (_csv(topics) != null) 'topics': _csv(topics),
    if (_csv(domainIds) != null) 'domainIds': _csv(domainIds),
    if (_csv(fieldIds) != null) 'fieldIds': _csv(fieldIds),
    if (_csv(subfieldIds) != null) 'subfieldIds': _csv(subfieldIds),
    if (_csv(topicIds) != null) 'topicIds': _csv(topicIds),
  };

  Map<String, dynamic> toJson() => {
    if (paperKinds.isNotEmpty) 'paperKinds': paperKinds,
    if (openAccessStatuses.isNotEmpty) 'openAccessStatuses': openAccessStatuses,
    if (providers.isNotEmpty) 'providers': providers,
    if (sources.isNotEmpty) 'sources': sources,
    if (citationBands.isNotEmpty) 'citationBands': citationBands,
    if (domains.isNotEmpty) 'domains': domains,
    if (fields.isNotEmpty) 'fields': fields,
    if (subfields.isNotEmpty) 'subfields': subfields,
    if (topics.isNotEmpty) 'topics': topics,
    if (domainIds.isNotEmpty) 'domainIds': domainIds,
    if (fieldIds.isNotEmpty) 'fieldIds': fieldIds,
    if (subfieldIds.isNotEmpty) 'subfieldIds': subfieldIds,
    if (topicIds.isNotEmpty) 'topicIds': topicIds,
  };

  bool get isEmpty => toJson().isEmpty;

  @override
  bool operator ==(Object other) {
    return other is TrendScopeFilters &&
        _listEquals(other.paperKinds, paperKinds) &&
        _listEquals(other.openAccessStatuses, openAccessStatuses) &&
        _listEquals(other.providers, providers) &&
        _listEquals(other.sources, sources) &&
        _listEquals(other.citationBands, citationBands) &&
        _listEquals(other.domains, domains) &&
        _listEquals(other.fields, fields) &&
        _listEquals(other.subfields, subfields) &&
        _listEquals(other.topics, topics) &&
        _listEquals(other.domainIds, domainIds) &&
        _listEquals(other.fieldIds, fieldIds) &&
        _listEquals(other.subfieldIds, subfieldIds) &&
        _listEquals(other.topicIds, topicIds);
  }

  @override
  int get hashCode => Object.hashAll([
    Object.hashAll(paperKinds),
    Object.hashAll(openAccessStatuses),
    Object.hashAll(providers),
    Object.hashAll(sources),
    Object.hashAll(citationBands),
    Object.hashAll(domains),
    Object.hashAll(fields),
    Object.hashAll(subfields),
    Object.hashAll(topics),
    Object.hashAll(domainIds),
    Object.hashAll(fieldIds),
    Object.hashAll(subfieldIds),
    Object.hashAll(topicIds),
  ]);
}

class TrendsOverview {
  const TrendsOverview({
    required this.topics,
    this.risingKeywords = const [],
    this.yearlyTotalPapers = const [],
    this.citationTrend = const [],
    this.facets,
    this.taxonomyCoverage,
    this.recommendedComparisons = const [],
    this.yearFrom,
    this.yearTo,
    this.lastCompleteYear,
    this.totalPapersInWindow = 0,
    this.uniqueTopicsInScope = 0,
    this.testedTopicCount = 0,
    this.verdictCounts = const {},
    this.scopeVersion,
    this.bandCutoffs,
    this.computedAt,
    this.mine = false,
  });

  factory TrendsOverview.fromJson(Map<String, dynamic> json) {
    return TrendsOverview(
      topics: (json['topics'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(TrendingTopic.fromJson)
          .toList(),
      risingKeywords: (json['risingKeywords'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(RisingKeyword.fromJson)
          .toList(),
      yearlyTotalPapers: (json['yearlyTotalPapers'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCount.fromJson)
          .toList(),
      citationTrend: (json['citationTrend'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCitationMetric.fromJson)
          .toList(),
      facets: json['facets'] is Map<String, dynamic>
          ? TrendFacets.fromJson(json['facets'] as Map<String, dynamic>)
          : null,
      taxonomyCoverage: json['taxonomyCoverage'] is Map<String, dynamic>
          ? TrendTaxonomyCoverage.fromJson(
              json['taxonomyCoverage'] as Map<String, dynamic>,
            )
          : null,
      recommendedComparisons:
          (json['recommendedComparisons'] as List<dynamic>? ?? [])
              .whereType<Map<String, dynamic>>()
              .map(RecommendedTrendComparison.fromJson)
              .toList(),
      yearFrom: (json['yearFrom'] as num?)?.toInt(),
      yearTo: (json['yearTo'] as num?)?.toInt(),
      lastCompleteYear: (json['lastCompleteYear'] as num?)?.toInt(),
      totalPapersInWindow: (json['totalPapersInWindow'] as num?)?.toInt() ?? 0,
      uniqueTopicsInScope: (json['uniqueTopicsInScope'] as num?)?.toInt() ?? 0,
      testedTopicCount: (json['testedTopicCount'] as num?)?.toInt() ?? 0,
      verdictCounts: _verdictCounts(json['verdictCounts']),
      scopeVersion: json['scopeVersion']?.toString(),
      bandCutoffs: _bandCutoffs(json['crossTopic']),
      computedAt: json['computedAt']?.toString(),
      mine: json['listScope'] == 'mine',
    );
  }

  final List<TrendingTopic> topics;
  final List<RisingKeyword> risingKeywords;
  final List<YearlyCount> yearlyTotalPapers;
  final List<YearlyCitationMetric> citationTrend;
  final TrendFacets? facets;
  final TrendTaxonomyCoverage? taxonomyCoverage;
  final List<RecommendedTrendComparison> recommendedComparisons;
  final int? yearFrom;
  final int? yearTo;
  final int? lastCompleteYear;
  final int totalPapersInWindow;
  final int uniqueTopicsInScope;

  /// Topics whose trend was tested (every topic of the scope, not only the listed ones).
  final int testedTopicCount;

  /// How many tested topics got each verdict.
  final Map<TrendVerdict, int> verdictCounts;

  /// Version of the IT scope the verdicts were computed against (e.g. `it-v1`).
  final String? scopeVersion;

  /// Total papers in the window that bound the size bands (small <= smallMax < medium <= mediumMax < large);
  /// null when the API sent no cross-topic analysis.
  final ({double smallMax, double mediumMax})? bandCutoffs;
  final String? computedAt;

  /// The topics are those of the reader's own fields. [risingKeywords] still
  /// covers all of Computer Science.
  final bool mine;
}

class TrendingTopic {
  const TrendingTopic({
    required this.topic,
    required this.totalPapers,
    required this.yearlyBreakdown,
    this.taxonomy,
    this.classification = TrendClassification.none,
    this.crossTopic,
  });

  factory TrendingTopic.fromJson(Map<String, dynamic> json) {
    return TrendingTopic(
      topic: (json['topic'] ?? json['topicName'] ?? trNow('Unknown topic'))
          .toString(),
      totalPapers: (json['totalPapers'] as num?)?.toInt() ?? 0,
      yearlyBreakdown: (json['yearlyBreakdown'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCount.fromJson)
          .toList(),
      taxonomy: json['taxonomy'] is Map<String, dynamic>
          ? TrendTopicTaxonomy.fromJson(
              json['taxonomy'] as Map<String, dynamic>,
            )
          : null,
      classification: TrendClassification.fromJson(json['classification']),
      crossTopic: TrendTopicCrossLabels.fromJson(json['crossTopic']),
    );
  }

  final String topic;
  final int totalPapers;
  final List<YearlyCount> yearlyBreakdown;
  final TrendTopicTaxonomy? taxonomy;

  /// The API's verdict; ranking and labels come from here only.
  /// [TrendClassification.none] when the API sent none (topic candidates are
  /// not tested; compare items use [TopicComparisonItem.testedClassification]).
  final TrendClassification classification;

  /// Where the topic stands among topics of its size; null when the API sent none.
  final TrendTopicCrossLabels? crossTopic;

  TrendVerdict get verdict => classification.verdict;
}

/// Topics in the backend's trend order (see [compareByTrend]).
List<T> sortTopicsByTrend<T extends TrendingTopic>(Iterable<T> topics) =>
    [...topics]..sort(_byTrend);

/// The topic to feature: the first in trend order, only if it is really
/// rising. Null when nothing rises, so no topic is ever called "rising" on
/// raw-count growth. One pass, no copy: callers usually hold a list they
/// already sorted.
T? topRisingTopic<T extends TrendingTopic>(Iterable<T> topics) {
  T? best;
  for (final t in topics) {
    if (t.classification.verdict != TrendVerdict.rising) continue;
    if (best == null || _byTrend(t, best) < 0) best = t;
  }
  return best;
}

int _byTrend(TrendingTopic a, TrendingTopic b) => compareByTrend(
  (
    classification: a.classification,
    totalPapers: a.totalPapers,
    topic: a.topic,
  ),
  (
    classification: b.classification,
    totalPapers: b.totalPapers,
    topic: b.topic,
  ),
);

/// Size band of a topic and whether its change is anomalous for that band
/// (Tukey fences of r over the IT scope). Descriptive only: never changes the verdict.
class TrendTopicCrossLabels {
  const TrendTopicCrossLabels({
    required this.sizeBand,
    this.outlier = false,
    this.clear = false,
  });

  static TrendTopicCrossLabels? fromJson(Object? json) {
    if (json is! Map<String, dynamic>) return null;
    final band = json['sizeBand'];
    if (band is! String || !trendSizeBands.contains(band)) return null;
    return TrendTopicCrossLabels(
      sizeBand: band,
      outlier: json['outlier'] == true,
      clear: json['clear'] == true,
    );
  }

  /// `small`, `medium` or `large`.
  final String sizeBand;
  final bool outlier;

  /// A rising topic above the upper fence, or a declining one below the lower fence, of its size band.
  final bool clear;
}

/// The size bands the API knows, smallest first.
const trendSizeBands = ['small', 'medium', 'large'];

class YearlyCount {
  const YearlyCount({required this.year, required this.count});

  factory YearlyCount.fromJson(Map<String, dynamic> json) {
    return YearlyCount(
      year: (json['year'] as num?)?.toInt() ?? 0,
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }

  final int year;
  final int count;
}

class YearlyCitationMetric extends YearlyCount {
  const YearlyCitationMetric({
    required super.year,
    required super.count,
    required this.totalCitations,
    required this.avgCitations,
  });

  factory YearlyCitationMetric.fromJson(Map<String, dynamic> json) {
    return YearlyCitationMetric(
      year: (json['year'] as num?)?.toInt() ?? 0,
      count: (json['count'] as num?)?.toInt() ?? 0,
      totalCitations: (json['totalCitations'] as num?)?.toInt() ?? 0,
      avgCitations: (json['avgCitations'] as num?)?.toDouble() ?? 0,
    );
  }

  final int totalCitations;
  final double avgCitations;
}

class PublicationTrend {
  const PublicationTrend({
    required this.topic,
    required this.yearlyBreakdown,
    required this.keywords,
    this.citationTrend = const [],
    this.facets,
    this.taxonomy,
    this.totalPapers = 0,
    this.classification,
    this.lastCompleteYear,
    this.topJournals = const [],
    this.topAuthors = const [],
  });

  factory PublicationTrend.fromJson(Map<String, dynamic> json) {
    return PublicationTrend(
      topic: (json['topic'] ?? trNow('Unknown topic')).toString(),
      yearlyBreakdown: (json['yearlyBreakdown'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCount.fromJson)
          .toList(),
      keywords: (json['keywords'] as List<dynamic>? ?? [])
          .map<TrendKeyword>((value) => TrendKeyword.fromJson(value as Object))
          .toList(),
      citationTrend: (json['citationTrend'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCitationMetric.fromJson)
          .toList(),
      facets: json['facets'] is Map<String, dynamic>
          ? TrendFacets.fromJson(json['facets'] as Map<String, dynamic>)
          : null,
      taxonomy: json['taxonomy'] is Map<String, dynamic>
          ? TrendTopicTaxonomy.fromJson(
              json['taxonomy'] as Map<String, dynamic>,
            )
          : null,
      totalPapers: (json['totalPapers'] as num?)?.toInt() ?? 0,
      classification: json['statistics'] is Map<String, dynamic>
          ? TrendClassification.tryParse(
              (json['statistics'] as Map<String, dynamic>)['classification'],
            )
          : null,
      lastCompleteYear: (json['lastCompleteYear'] as num?)?.toInt(),
      topJournals: _topItems(json['topJournals']),
      topAuthors: _topItems(json['topAuthors']),
    );
  }

  final String topic;
  final List<YearlyCount> yearlyBreakdown;
  final List<TrendKeyword> keywords;
  final List<YearlyCitationMetric> citationTrend;
  final TrendFacets? facets;
  final TrendTopicTaxonomy? taxonomy;
  final int totalPapers;

  /// The topic's trend conclusion (statistics.classification); null when the API sent no statistics.
  final TrendClassification? classification;
  final int? lastCompleteYear;
  final List<TrendFacetBucket> topJournals;
  final List<TrendFacetBucket> topAuthors;
}

class TrendKeyword {
  const TrendKeyword({required this.keyword, required this.count});

  factory TrendKeyword.fromJson(Object value) {
    if (value is Map<String, dynamic>) {
      return TrendKeyword(
        keyword: (value['keyword'] ?? value['keywordName'] ?? '').toString(),
        count: (value['count'] as num?)?.toInt() ?? 0,
      );
    }
    return TrendKeyword(keyword: value.toString(), count: 0);
  }

  final String keyword;
  final int count;
}

/// A keyword whose share of the scope's papers rose between the earlier and
/// the later half of the window: 2x2 log odds ratio test, BH-adjusted. The API
/// orders the list by [z], strongest rise first.
class RisingKeyword {
  const RisingKeyword({
    required this.keyword,
    required this.totalPapers,
    required this.yearlyBreakdown,
    this.z = 0,
    this.qValue,
    this.papersA = 0,
    this.papersB = 0,
  });

  factory RisingKeyword.fromJson(Map<String, dynamic> json) {
    final shift = json['shift'] is Map<String, dynamic>
        ? json['shift'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return RisingKeyword(
      keyword: (json['keyword'] ?? '').toString(),
      totalPapers: (json['totalPapers'] as num?)?.toInt() ?? 0,
      yearlyBreakdown: (json['yearlyBreakdown'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCount.fromJson)
          .toList(),
      z: (shift['z'] as num?)?.toDouble() ?? 0,
      qValue: (shift['qValue'] as num?)?.toDouble(),
      papersA: (shift['papersA'] as num?)?.toInt() ?? 0,
      papersB: (shift['papersB'] as num?)?.toInt() ?? 0,
    );
  }

  /// Significance level of the keyword test (SIGNIFICANCE_LEVEL in the backend).
  static const significanceLevel = 0.05;

  final String keyword;
  final int totalPapers;
  final List<YearlyCount> yearlyBreakdown;

  /// Test statistic of the shift: larger means stronger evidence of a rise.
  final double z;
  final double? qValue;

  /// Papers carrying the keyword in the earlier (A) and later (B) half.
  final int papersA;
  final int papersB;

  bool get significant =>
      qValue != null && qValue! < significanceLevel && z > 0;
}

/// A keyword that is new and growing fast inside the IT scope (GET /trends/emerging).
/// An early signal on keywords, separate from the topic verdicts; not a forecast.
class EmergingKeyword {
  const EmergingKeyword({
    required this.keyword,
    required this.earlierPapers,
    required this.recentPapers,
    required this.noveltyShare,
    required this.yearlyBreakdown,
    this.logOddsRatio = 0,
    this.z = 0,
    this.qValue,
  });

  factory EmergingKeyword.fromJson(Map<String, dynamic> json) {
    final shift = json['shift'] is Map<String, dynamic>
        ? json['shift'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return EmergingKeyword(
      keyword: (json['keyword'] ?? '').toString(),
      earlierPapers: (json['earlierPapers'] as num?)?.toInt() ?? 0,
      recentPapers: (json['recentPapers'] as num?)?.toInt() ?? 0,
      noveltyShare: (json['noveltyShare'] as num?)?.toDouble() ?? 0,
      yearlyBreakdown: (json['yearlyBreakdown'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(YearlyCount.fromJson)
          .toList(),
      logOddsRatio: (shift['logOddsRatio'] as num?)?.toDouble() ?? 0,
      z: (shift['z'] as num?)?.toDouble() ?? 0,
      qValue: (shift['qValue'] as num?)?.toDouble(),
    );
  }

  final String keyword;
  final int earlierPapers;
  final int recentPapers;

  /// Share of the keyword's papers of the window that fall in the recent period, 0..1.
  final double noveltyShare;
  final List<YearlyCount> yearlyBreakdown;
  final double logOddsRatio;
  final double z;
  final double? qValue;
}

class EmergingPeriod {
  const EmergingPeriod({
    required this.yearFrom,
    required this.yearTo,
    this.papers = 0,
  });

  factory EmergingPeriod.fromJson(Object? json) {
    final map = json is Map<String, dynamic> ? json : const <String, dynamic>{};
    return EmergingPeriod(
      yearFrom: (map['yearFrom'] as num?)?.toInt() ?? 0,
      yearTo: (map['yearTo'] as num?)?.toInt() ?? 0,
      papers: (map['papers'] as num?)?.toInt() ?? 0,
    );
  }

  final int yearFrom;
  final int yearTo;
  final int papers;
}

class TrendEmergingResponse {
  const TrendEmergingResponse({
    required this.earlierPeriod,
    required this.recentPeriod,
    required this.keywords,
    this.dataSource,
    this.lastCompleteYear,
    this.minRecentPapers = 0,
    this.noveltyShare = 0,
    this.termsTested = 0,
    this.matchedCount = 0,
  });

  factory TrendEmergingResponse.fromJson(Map<String, dynamic> json) {
    final criteria = json['criteria'] is Map<String, dynamic>
        ? json['criteria'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return TrendEmergingResponse(
      dataSource: json['dataSource']?.toString(),
      earlierPeriod: EmergingPeriod.fromJson(json['earlierPeriod']),
      recentPeriod: EmergingPeriod.fromJson(json['recentPeriod']),
      lastCompleteYear: (json['lastCompleteYear'] as num?)?.toInt(),
      minRecentPapers: (criteria['minRecentPapers'] as num?)?.toInt() ?? 0,
      noveltyShare: (criteria['noveltyShare'] as num?)?.toDouble() ?? 0,
      termsTested: (json['termsTested'] as num?)?.toInt() ?? 0,
      matchedCount: (json['matchedCount'] as num?)?.toInt() ?? 0,
      keywords: (json['keywords'] as List<dynamic>? ?? [])
          .whereType<Map<String, dynamic>>()
          .map(EmergingKeyword.fromJson)
          .toList(),
    );
  }

  /// `openalex` or `local`; the local corpus cannot compute signals, so its list is always empty.
  final String? dataSource;
  final EmergingPeriod earlierPeriod;
  final EmergingPeriod recentPeriod;
  final int? lastCompleteYear;
  final int minRecentPapers;
  final double noveltyShare;
  final int termsTested;
  final int matchedCount;
  final List<EmergingKeyword> keywords;
}

class TrendFacetBucket {
  const TrendFacetBucket({
    required this.id,
    required this.name,
    required this.count,
    this.openalexId,
  });

  factory TrendFacetBucket.fromJson(Map<String, dynamic> json) =>
      TrendFacetBucket(
        id: (json['id'] ?? '').toString(),
        name: (json['name'] ?? json['id'] ?? '').toString(),
        count: (json['count'] as num?)?.toInt() ?? 0,
        openalexId: json['openalexId']?.toString(),
      );

  final String id;
  final String name;
  final int count;
  final String? openalexId;
}

class TrendFacets {
  const TrendFacets({
    this.paperKinds = const [],
    this.openAccessStatuses = const [],
    this.providers = const [],
    this.topSources = const [],
    this.citationBands = const [],
    this.domains = const [],
    this.fields = const [],
    this.subfields = const [],
    this.topics = const [],
  });

  factory TrendFacets.fromJson(Map<String, dynamic> json) => TrendFacets(
    paperKinds: _facetList(json['paperKinds']),
    openAccessStatuses: _facetList(json['openAccessStatuses']),
    providers: _facetList(json['providers']),
    topSources: _facetList(json['topSources']),
    citationBands: _facetList(json['citationBands']),
    domains: _facetList(json['domains']),
    fields: _facetList(json['fields']),
    subfields: _facetList(json['subfields']),
    topics: _facetList(json['topics']),
  );

  final List<TrendFacetBucket> paperKinds;
  final List<TrendFacetBucket> openAccessStatuses;
  final List<TrendFacetBucket> providers;
  final List<TrendFacetBucket> topSources;
  final List<TrendFacetBucket> citationBands;
  final List<TrendFacetBucket> domains;
  final List<TrendFacetBucket> fields;
  final List<TrendFacetBucket> subfields;
  final List<TrendFacetBucket> topics;
}

class TrendTopicTaxonomy {
  const TrendTopicTaxonomy({
    this.openalexTopicId,
    this.domainId,
    this.domainName,
    this.fieldId,
    this.fieldName,
    this.subfieldId,
    this.subfieldName,
    this.scopeLayer,
  });

  factory TrendTopicTaxonomy.fromJson(Map<String, dynamic> json) =>
      TrendTopicTaxonomy(
        openalexTopicId: json['openalexTopicId']?.toString(),
        domainId: json['domainId']?.toString(),
        domainName: json['domainName']?.toString(),
        fieldId: json['fieldId']?.toString(),
        fieldName: json['fieldName']?.toString(),
        subfieldId: json['subfieldId']?.toString(),
        subfieldName: json['subfieldName']?.toString(),
        scopeLayer: json['scopeLayer']?.toString(),
      );

  final String? openalexTopicId;
  final String? domainId;
  final String? domainName;
  final String? fieldId;
  final String? fieldName;
  final String? subfieldId;
  final String? subfieldName;

  /// Layer of the IT scope: `core`, `related` or `application` (layer 3).
  final String? scopeLayer;

  bool get isApplication => scopeLayer == 'application';
}

class TrendTaxonomyCoverage {
  const TrendTaxonomyCoverage({
    required this.totalPapers,
    required this.papersWithAnyTopic,
    required this.papersWithPrimaryTopic,
    required this.papersWithFullHierarchy,
    required this.anyTopicCoveragePct,
    required this.primaryTopicCoveragePct,
    required this.fullHierarchyCoveragePct,
  });

  factory TrendTaxonomyCoverage.fromJson(Map<String, dynamic> json) =>
      TrendTaxonomyCoverage(
        totalPapers: (json['totalPapers'] as num?)?.toInt() ?? 0,
        papersWithAnyTopic: (json['papersWithAnyTopic'] as num?)?.toInt() ?? 0,
        papersWithPrimaryTopic:
            (json['papersWithPrimaryTopic'] as num?)?.toInt() ?? 0,
        papersWithFullHierarchy:
            (json['papersWithFullHierarchy'] as num?)?.toInt() ?? 0,
        anyTopicCoveragePct:
            (json['anyTopicCoveragePct'] as num?)?.toDouble() ?? 0,
        primaryTopicCoveragePct:
            (json['primaryTopicCoveragePct'] as num?)?.toDouble() ?? 0,
        fullHierarchyCoveragePct:
            (json['fullHierarchyCoveragePct'] as num?)?.toDouble() ?? 0,
      );

  final int totalPapers;
  final int papersWithAnyTopic;
  final int papersWithPrimaryTopic;
  final int papersWithFullHierarchy;
  final double anyTopicCoveragePct;
  final double primaryTopicCoveragePct;
  final double fullHierarchyCoveragePct;
}

/// The reasons the API gives for a suggested comparison: fixed sentences
/// (trend.verdict.ts), listed here so they are translated.
final List<String> recommendedComparisonReasons = [
  tk('Topics whose share of their field is rising significantly (Mann–Kendall, BH-adjusted).'),
];

class RecommendedTrendComparison {
  const RecommendedTrendComparison({
    required this.topics,
    required this.reason,
  });

  factory RecommendedTrendComparison.fromJson(Map<String, dynamic> json) =>
      RecommendedTrendComparison(
        topics: (json['topics'] as List<dynamic>? ?? [])
            .map((item) => item.toString())
            .toList(),
        reason: (json['reason'] ?? '').toString(),
      );

  final List<String> topics;
  final String reason;
}

class TrendCompareResponse {
  const TrendCompareResponse({
    required this.topics,
    this.yearFrom,
    this.yearTo,
    this.lastCompleteYear,
    this.computedAt,
  });

  factory TrendCompareResponse.fromJson(Map<String, dynamic> json) =>
      TrendCompareResponse(
        topics: (json['topics'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TopicComparisonItem.fromJson)
            .toList(),
        yearFrom: (json['yearFrom'] as num?)?.toInt(),
        yearTo: (json['yearTo'] as num?)?.toInt(),
        lastCompleteYear: (json['lastCompleteYear'] as num?)?.toInt(),
        computedAt: json['computedAt']?.toString(),
      );

  final List<TopicComparisonItem> topics;
  final int? yearFrom;
  final int? yearTo;
  final int? lastCompleteYear;
  final String? computedAt;
}

class TopicComparisonItem extends TrendingTopic {
  const TopicComparisonItem({
    required super.topic,
    required super.totalPapers,
    required super.yearlyBreakdown,
    super.taxonomy,
    this.citationTrend = const [],
    this.testedClassification,
  });

  factory TopicComparisonItem.fromJson(Map<String, dynamic> json) =>
      TopicComparisonItem(
        topic: (json['topic'] ?? trNow('Unknown topic')).toString(),
        totalPapers: (json['totalPapers'] as num?)?.toInt() ?? 0,
        yearlyBreakdown: (json['yearlyBreakdown'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(YearlyCount.fromJson)
            .toList(),
        taxonomy: json['taxonomy'] is Map<String, dynamic>
            ? TrendTopicTaxonomy.fromJson(
                json['taxonomy'] as Map<String, dynamic>,
              )
            : null,
        citationTrend: (json['citationTrend'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(YearlyCitationMetric.fromJson)
            .toList(),
        testedClassification: json['classification'] is Map<String, dynamic>
            ? TrendClassification.fromJson(json['classification'])
            : null,
      );

  final List<YearlyCitationMetric> citationTrend;

  /// The verdict the compare API sent; null when the topic was not tested.
  final TrendClassification? testedClassification;
}

class TrendTopicCandidatesResponse {
  const TrendTopicCandidatesResponse({
    required this.query,
    required this.topics,
    this.totalCandidates = 0,
  });

  factory TrendTopicCandidatesResponse.fromJson(Map<String, dynamic> json) =>
      TrendTopicCandidatesResponse(
        query: (json['query'] ?? '').toString(),
        totalCandidates: (json['totalCandidates'] as num?)?.toInt() ?? 0,
        topics: (json['topics'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TrendTopicCandidate.fromJson)
            .toList(),
      );

  final String query;
  final int totalCandidates;
  final List<TrendTopicCandidate> topics;
}

class TrendTopicCandidate extends TrendingTopic {
  const TrendTopicCandidate({
    required super.topic,
    required super.totalPapers,
    required super.yearlyBreakdown,
    required this.matchedBy,
    super.taxonomy,
  });

  factory TrendTopicCandidate.fromJson(Map<String, dynamic> json) =>
      TrendTopicCandidate(
        topic: (json['topic'] ?? trNow('Unknown topic')).toString(),
        totalPapers: (json['totalPapers'] as num?)?.toInt() ?? 0,
        yearlyBreakdown: (json['yearlyBreakdown'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(YearlyCount.fromJson)
            .toList(),
        matchedBy: (json['matchedBy'] ?? 'topic').toString(),
        taxonomy: json['taxonomy'] is Map<String, dynamic>
            ? TrendTopicTaxonomy.fromJson(
                json['taxonomy'] as Map<String, dynamic>,
              )
            : null,
      );

  final String matchedBy;
}

class TopicRelationshipResponse {
  const TopicRelationshipResponse({
    required this.topic,
    required this.nodes,
    required this.edges,
  });

  factory TopicRelationshipResponse.fromJson(Map<String, dynamic> json) =>
      TopicRelationshipResponse(
        topic: (json['topic'] ?? '').toString(),
        nodes: (json['nodes'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TopicRelationshipNode.fromJson)
            .toList(),
        edges: (json['edges'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TopicRelationshipEdge.fromJson)
            .toList(),
      );

  final String topic;
  final List<TopicRelationshipNode> nodes;
  final List<TopicRelationshipEdge> edges;
}

class TopicRelationshipNode {
  const TopicRelationshipNode({
    required this.id,
    required this.label,
    required this.count,
  });

  factory TopicRelationshipNode.fromJson(Map<String, dynamic> json) =>
      TopicRelationshipNode(
        id: (json['id'] ?? '').toString(),
        label: (json['label'] ?? '').toString(),
        count: (json['count'] as num?)?.toInt() ?? 0,
      );

  final String id;
  final String label;
  final int count;
}

class TopicRelationshipEdge {
  const TopicRelationshipEdge({
    required this.source,
    required this.target,
    required this.count,
  });

  factory TopicRelationshipEdge.fromJson(Map<String, dynamic> json) =>
      TopicRelationshipEdge(
        source: (json['source'] ?? '').toString(),
        target: (json['target'] ?? '').toString(),
        count: (json['count'] as num?)?.toInt() ?? 0,
      );

  final String source;
  final String target;
  final int count;
}

class TrendExplanationResponse {
  const TrendExplanationResponse({
    required this.language,
    required this.summary,
    this.topic,
    this.whyItMatters = const [],
    this.evidenceSignals = const [],
    this.cautions = const [],
    this.suggestedActions = const [],
    this.metricTrace = const [],
    this.generatedAt,
  });

  factory TrendExplanationResponse.fromJson(Map<String, dynamic> json) =>
      TrendExplanationResponse(
        topic: json['topic']?.toString(),
        language: (json['language'] ?? 'en').toString(),
        summary: (json['summary'] ?? '').toString(),
        whyItMatters: _stringList(json['whyItMatters']),
        evidenceSignals: (json['evidenceSignals'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TrendEvidenceSignal.fromJson)
            .toList(),
        cautions: _stringList(json['cautions']),
        suggestedActions: _stringList(json['suggestedActions']),
        metricTrace: (json['metricTrace'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TrendMetricTrace.fromJson)
            .toList(),
        generatedAt: json['generatedAt']?.toString(),
      );

  final String? topic;
  final String language;
  final String summary;
  final List<String> whyItMatters;
  final List<TrendEvidenceSignal> evidenceSignals;
  final List<String> cautions;
  final List<String> suggestedActions;
  final List<TrendMetricTrace> metricTrace;
  final String? generatedAt;
}

class TrendExplanationHistoryItem extends TrendExplanationResponse {
  const TrendExplanationHistoryItem({
    required this.id,
    required super.language,
    required super.summary,
    super.topic,
    super.whyItMatters,
    super.evidenceSignals,
    super.cautions,
    super.suggestedActions,
    super.metricTrace,
    super.generatedAt,
    this.scopeLabel = '',
    this.createdAt = '',
  });

  factory TrendExplanationHistoryItem.fromJson(Map<String, dynamic> json) =>
      TrendExplanationHistoryItem(
        id: (json['id'] ?? '').toString(),
        topic: json['topic']?.toString(),
        language: (json['language'] ?? 'en').toString(),
        summary: (json['summary'] ?? '').toString(),
        whyItMatters: _stringList(json['whyItMatters']),
        evidenceSignals: (json['evidenceSignals'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TrendEvidenceSignal.fromJson)
            .toList(),
        cautions: _stringList(json['cautions']),
        suggestedActions: _stringList(json['suggestedActions']),
        metricTrace: (json['metricTrace'] as List<dynamic>? ?? [])
            .whereType<Map<String, dynamic>>()
            .map(TrendMetricTrace.fromJson)
            .toList(),
        generatedAt: json['generatedAt']?.toString(),
        scopeLabel: (json['scopeLabel'] ?? '').toString(),
        createdAt: (json['createdAt'] ?? '').toString(),
      );

  final String id;
  final String scopeLabel;
  final String createdAt;
}

class TrendEvidenceSignal {
  const TrendEvidenceSignal({required this.text, required this.sources});

  factory TrendEvidenceSignal.fromJson(Map<String, dynamic> json) =>
      TrendEvidenceSignal(
        text: (json['text'] ?? '').toString(),
        sources: _stringList(json['sources']),
      );

  final String text;
  final List<String> sources;
}

class TrendMetricTrace {
  const TrendMetricTrace({
    required this.source,
    required this.label,
    required this.value,
    required this.explanation,
  });

  factory TrendMetricTrace.fromJson(Map<String, dynamic> json) =>
      TrendMetricTrace(
        source: (json['source'] ?? '').toString(),
        label: (json['label'] ?? '').toString(),
        value: (json['value'] ?? '').toString(),
        explanation: (json['explanation'] ?? '').toString(),
      );

  final String source;
  final String label;
  final String value;
  final String explanation;
}

class TrendsApi {
  const TrendsApi(this._dio);

  final Dio _dio;

  Future<TrendsOverview> overview(TrendsOverviewParams params) async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsOverview,
      queryParameters: params.toOverviewQuery(),
    );
    return TrendsOverview.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<PublicationTrend> topic(
    String topic, {
    TrendsOverviewParams? params,
    String? topicId,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsTopic(topic),
      queryParameters: {
        if (params != null) ...params.toQuery(),
        if (topicId != null && topicId.trim().isNotEmpty)
          'topicId': topicId.trim(),
      },
    );
    return PublicationTrend.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<TrendCompareResponse> compare({
    required List<String> topics,
    int? yearFrom,
    int? yearTo,
    TrendScopeFilters scopeFilters = const TrendScopeFilters(),
  }) async {
    final queryParameters = <String, dynamic>{
      'topics': joinTopicNames(topics),
      ...scopeFilters.toQuery(),
    };
    if (yearFrom != null) queryParameters['yearFrom'] = yearFrom;
    if (yearTo != null) queryParameters['yearTo'] = yearTo;

    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsCompare,
      queryParameters: queryParameters,
    );
    return TrendCompareResponse.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<TrendTopicCandidatesResponse> topicCandidates({
    required String q,
    int? yearFrom,
    int? yearTo,
    int limit = 20,
    int minPapers = 1,
    TrendScopeFilters scopeFilters = const TrendScopeFilters(),
  }) async {
    final queryParameters = <String, dynamic>{
      'q': q,
      'limit': limit,
      'minPapers': minPapers,
      ...scopeFilters.toQuery(),
    };
    if (yearFrom != null) queryParameters['yearFrom'] = yearFrom;
    if (yearTo != null) queryParameters['yearTo'] = yearTo;

    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsTopicCandidates,
      queryParameters: queryParameters,
    );
    return TrendTopicCandidatesResponse.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<TopicRelationshipResponse> relationships({
    required String topic,
    int? yearFrom,
    int? yearTo,
    int limit = 12,
    TrendScopeFilters scopeFilters = const TrendScopeFilters(),
  }) async {
    final queryParameters = <String, dynamic>{
      'topic': topic,
      'limit': limit,
      ...scopeFilters.toQuery(),
    };
    if (yearFrom != null) queryParameters['yearFrom'] = yearFrom;
    if (yearTo != null) queryParameters['yearTo'] = yearTo;

    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsRelationships,
      queryParameters: queryParameters,
    );
    return TopicRelationshipResponse.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<TrendEmergingResponse> emerging({
    int limit = 20,
    TrendScopeFilters scopeFilters = const TrendScopeFilters(),
  }) async {
    final filters = scopeFilters.toQuery();
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsEmerging,
      queryParameters: {
        'limit': limit,
        // Only the taxonomy filters inside the IT scope apply to keyword signals.
        if (filters['subfieldIds'] != null)
          'subfieldIds': filters['subfieldIds'],
        if (filters['topicIds'] != null) 'topicIds': filters['topicIds'],
      },
    );
    return TrendEmergingResponse.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<TrendExplanationResponse> explain({
    String? topic,
    int? yearFrom,
    int? yearTo,
    String language = 'en',
    TrendScopeFilters scopeFilters = const TrendScopeFilters(),
  }) async {
    final data = <String, dynamic>{
      'language': language,
      ...scopeFilters.toJson(),
    };
    if (topic != null && topic.trim().isNotEmpty) data['topic'] = topic.trim();
    if (yearFrom != null) data['yearFrom'] = yearFrom;
    if (yearTo != null) data['yearTo'] = yearTo;

    final res = await _dio.post<Map<String, dynamic>>(
      ApiRoutes.trendsExplain,
      data: data,
    );
    return TrendExplanationResponse.fromJson(
      (res.data?['data'] as Map<String, dynamic>?) ?? {},
    );
  }

  Future<List<TrendExplanationHistoryItem>> explainHistory({
    String? topic,
    int limit = 10,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.trendsExplainHistory,
      queryParameters: {
        if (topic != null && topic.trim().isNotEmpty) 'topic': topic.trim(),
        'limit': limit,
      },
    );
    final data = (res.data?['data'] as Map<String, dynamic>?) ?? {};
    return (data['items'] as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(TrendExplanationHistoryItem.fromJson)
        .toList();
  }
}

/// Topic names as one comma-separated parameter. A comma inside a name
/// ("FinTech, Crowdfunding, Digital Finance") is written %2C and % is written
/// %25, as in `joinTopicNames` of packages/shared-types/src/trend.ts.
String joinTopicNames(List<String> names) => names
    .map((name) => name.trim())
    .where((name) => name.isNotEmpty)
    .map((name) => name.replaceAll('%', '%25').replaceAll(',', '%2C'))
    .join(',');

String? _csv(List<String> values) {
  final cleaned = values
      .map((item) => item.trim())
      .where((item) => item.isNotEmpty)
      .toList();
  return cleaned.isEmpty ? null : cleaned.join(',');
}

List<String> _csvParam(String? value) {
  if (value == null || value.trim().isEmpty) return const [];
  return value
      .split(',')
      .map((item) => item.trim())
      .where((item) => item.isNotEmpty)
      .toList();
}

bool _listEquals(List<String> a, List<String> b) {
  if (a.length != b.length) return false;
  for (var i = 0; i < a.length; i += 1) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

({double smallMax, double mediumMax})? _bandCutoffs(Object? crossTopic) {
  if (crossTopic is! Map<String, dynamic>) return null;
  final cutoffs = crossTopic['bandCutoffs'];
  if (cutoffs is! Map<String, dynamic> ||
      cutoffs['smallMax'] is! num ||
      cutoffs['mediumMax'] is! num) {
    return null;
  }
  return (
    smallMax: (cutoffs['smallMax'] as num).toDouble(),
    mediumMax: (cutoffs['mediumMax'] as num).toDouble(),
  );
}

Map<TrendVerdict, int> _verdictCounts(Object? value) {
  if (value is! Map<String, dynamic>) return const {};
  return {
    for (final v in TrendVerdict.values)
      if (value[v.apiName] is num) v: (value[v.apiName] as num).toInt(),
  };
}

List<TrendFacetBucket> _facetList(Object? value) =>
    (value as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(TrendFacetBucket.fromJson)
        .toList();

List<TrendFacetBucket> _topItems(Object? value) =>
    (value as List<dynamic>? ?? [])
        .whereType<Map<String, dynamic>>()
        .map(TrendFacetBucket.fromJson)
        .toList();

List<String> _stringList(Object? value) =>
    (value as List<dynamic>? ?? []).map((item) => item.toString()).toList();
