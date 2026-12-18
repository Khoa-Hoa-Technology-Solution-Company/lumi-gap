import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/provider_cache.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:meta/meta.dart';

/// Conference calls for papers (`/conferences`), same data and wording as the
/// web page (`pages/conferences.tsx`, `features/conferences`).

const List<String> conferenceCoreRanks = ['A*', 'A', 'B', 'C'];
const List<String> conferencePaperTypes = [
  'FULL',
  'SHORT',
  'POSTER',
  'DEMO',
  'WORKSHOP',
  'DOCTORAL',
  'INDUSTRY',
];

/// Web `conference-format.ts` labels (English keys for `context.t`).
final Map<String, String> paperTypeLabels = {
  'FULL': tk('Full paper'),
  'SHORT': tk('Short paper'),
  'POSTER': tk('Poster'),
  'DEMO': tk('Demo'),
  'WORKSHOP': tk('Workshop'),
  'DOCTORAL': tk('Doctoral consortium'),
  'INDUSTRY': tk('Industry track'),
};

final Map<String, String> indexingLabels = {
  'SCOPUS': 'Scopus',
  'WOS': 'Web of Science',
  'EI': 'EI Compendex',
  'IEEE_XPLORE': 'IEEE Xplore',
  'ACM_DL': 'ACM Digital Library',
  'DBLP': 'DBLP',
  'SPRINGER': 'SpringerLink',
};

final Map<String, String> formatLabels = {
  'IN_PERSON': tk('In person'),
  'HYBRID': tk('Hybrid'),
  'VIRTUAL': tk('Virtual'),
};

final Map<String, String> rankLabels = {
  'A*': tk('CORE A*'),
  'A': tk('CORE A'),
  'B': tk('CORE B'),
  'C': tk('CORE C'),
  'UNRANKED': tk('Unranked'),
};

/// English key of a CORE rank label; unranked when [rank] is null or unknown.
String conferenceRankLabel(String? rank) =>
    rankLabels[rank] ?? rankLabels['UNRANKED']!;

final Map<String, String> readinessLabels = {
  'ON_TRACK': tk('On track'),
  'TIGHT': tk('Tight timeline'),
  'AT_RISK': tk('At risk'),
};

List<String> _strings(Object? value) => [
  if (value is List)
    for (final item in value)
      if (item is String && item.trim().isNotEmpty) item,
];

String? _string(Object? value) =>
    value is String && value.trim().isNotEmpty ? value : null;

class Conference {
  const Conference({
    required this.id,
    required this.acronym,
    required this.name,
    required this.format,
    required this.submissionDeadline,
    required this.nextDeadline,
    required this.deadlineState,
    required this.daysUntilDeadline,
    this.edition,
    this.websiteUrl,
    this.cfpUrl,
    this.city,
    this.country,
    this.researchAreas = const [],
    this.topics = const [],
    this.paperTypes = const [],
    this.pageLimit,
    this.coreRank,
    this.rankSource,
    this.ccfRank,
    this.scopusIndexed = false,
    this.indexing = const [],
    this.publisher,
    this.abstractDeadline,
    this.notificationDate,
    this.eventStartDate,
    this.eventEndDate,
    this.datesConfirmed = true,
    this.source,
    this.lastSyncedAt,
  });

  factory Conference.fromJson(Map<String, dynamic> json) => Conference(
    id: '${json['id'] ?? ''}',
    acronym: _string(json['acronym']) ?? '',
    name: _string(json['name']) ?? '',
    edition: json['edition'] is num ? (json['edition'] as num).toInt() : null,
    websiteUrl: _string(json['websiteUrl']),
    cfpUrl: _string(json['cfpUrl']),
    city: _string(json['city']),
    country: _string(json['country']),
    format: _string(json['format']) ?? 'IN_PERSON',
    researchAreas: _strings(json['researchAreas']),
    topics: _strings(json['topics']),
    paperTypes: _strings(json['paperTypes']),
    pageLimit: _string(json['pageLimit']),
    coreRank: _string(json['coreRank']),
    rankSource: _string(json['rankSource']),
    ccfRank: _string(json['ccfRank']),
    scopusIndexed: json['scopusIndexed'] == true,
    indexing: _strings(json['indexing']),
    publisher: _string(json['publisher']),
    abstractDeadline: _string(json['abstractDeadline']),
    submissionDeadline: _string(json['submissionDeadline']) ?? '',
    notificationDate: _string(json['notificationDate']),
    eventStartDate: _string(json['eventStartDate']),
    eventEndDate: _string(json['eventEndDate']),
    datesConfirmed: json['datesConfirmed'] != false,
    source: _string(json['source']),
    lastSyncedAt: _string(json['lastSyncedAt']),
    deadlineState: _string(json['deadlineState']) ?? 'OPEN',
    daysUntilDeadline: json['daysUntilDeadline'] is num
        ? (json['daysUntilDeadline'] as num).toInt()
        : 0,
    nextDeadline:
        _string(json['nextDeadline']) ??
        _string(json['submissionDeadline']) ??
        '',
  );

  final String id;
  final String acronym;
  final String name;
  final int? edition;
  final String? websiteUrl;
  final String? cfpUrl;
  final String? city;
  final String? country;
  final String format;
  final List<String> researchAreas;
  final List<String> topics;
  final List<String> paperTypes;
  final String? pageLimit;
  final String? coreRank;
  final String? rankSource;
  final String? ccfRank;
  final bool scopusIndexed;
  final List<String> indexing;
  final String? publisher;
  final String? abstractDeadline;
  final String submissionDeadline;
  final String? notificationDate;
  final String? eventStartDate;
  final String? eventEndDate;
  final bool datesConfirmed;
  final String? source;
  final String? lastSyncedAt;

  /// OPEN, CLOSING_SOON or CLOSED (computed by the server at request time).
  final String deadlineState;
  final int daysUntilDeadline;
  final String nextDeadline;

  bool get closed => deadlineState == 'CLOSED';

  /// The next deadline is the abstract one (web `DeadlinePill`).
  bool get abstractIsNext =>
      abstractDeadline != null && nextDeadline == abstractDeadline;

  /// "City, Country" without "TBA" parts; empty when unknown.
  String get location =>
      [city, country].where((p) => p != null && p != 'TBA').join(', ');
}

/// The filters of the web `ConferenceFilters`, immutable.
@immutable
class ConferenceFilters {
  const ConferenceFilters({
    this.q = '',
    this.area = '',
    this.country = '',
    this.coreRank = const [],
    this.scopusOnly = false,
    this.paperType = '',
    this.deadlineWithinDays,
    this.includeClosed = false,
    this.sort = 'deadline',
  });

  final String q;
  final String area;
  final String country;
  final List<String> coreRank;
  final bool scopusOnly;
  final String paperType;
  final int? deadlineWithinDays;
  final bool includeClosed;

  /// deadline, rank or recent.
  final String sort;

  /// Filters set in the sheet (search and sort are not counted).
  int get activeCount =>
      (area.isEmpty ? 0 : 1) +
      (country.isEmpty ? 0 : 1) +
      (coreRank.isEmpty ? 0 : 1) +
      (scopusOnly ? 1 : 0) +
      (paperType.isEmpty ? 0 : 1) +
      (deadlineWithinDays == null ? 0 : 1) +
      (includeClosed ? 1 : 0);

  ConferenceFilters copyWith({
    String? q,
    String? area,
    String? country,
    List<String>? coreRank,
    bool? scopusOnly,
    String? paperType,
    int? Function()? deadlineWithinDays,
    bool? includeClosed,
    String? sort,
  }) => ConferenceFilters(
    q: q ?? this.q,
    area: area ?? this.area,
    country: country ?? this.country,
    coreRank: coreRank ?? this.coreRank,
    scopusOnly: scopusOnly ?? this.scopusOnly,
    paperType: paperType ?? this.paperType,
    deadlineWithinDays: deadlineWithinDays != null
        ? deadlineWithinDays()
        : this.deadlineWithinDays,
    includeClosed: includeClosed ?? this.includeClosed,
    sort: sort ?? this.sort,
  );

  /// Clears every sheet filter, keeps the search text and the sort (web "Clear filters").
  ConferenceFilters cleared() => ConferenceFilters(q: q, sort: sort);

  /// Query parameters like the web `toParams`: arrays comma-separated, empty and false dropped.
  Map<String, Object> toQuery({bool withSort = true}) => {
    if (q.trim().isNotEmpty)
      'q': q.trim().length > 200 ? q.trim().substring(0, 200) : q.trim(),
    if (area.isNotEmpty) 'area': area,
    if (country.isNotEmpty) 'country': country,
    if (coreRank.isNotEmpty) 'coreRank': coreRank.join(','),
    if (scopusOnly) 'scopusOnly': true,
    if (paperType.isNotEmpty) 'paperType': paperType,
    'deadlineWithinDays': ?deadlineWithinDays,
    if (includeClosed) 'includeClosed': true,
    if (withSort) 'sort': sort,
  };

  @override
  bool operator ==(Object other) =>
      other is ConferenceFilters &&
      other.q == q &&
      other.area == area &&
      other.country == country &&
      other.coreRank.join(',') == coreRank.join(',') &&
      other.scopusOnly == scopusOnly &&
      other.paperType == paperType &&
      other.deadlineWithinDays == deadlineWithinDays &&
      other.includeClosed == includeClosed &&
      other.sort == sort;

  @override
  int get hashCode => Object.hash(
    q,
    area,
    country,
    coreRank.join(','),
    scopusOnly,
    paperType,
    deadlineWithinDays,
    includeClosed,
    sort,
  );
}

class ConferencePage {
  const ConferencePage({
    required this.items,
    required this.total,
    required this.totalPages,
  });
  final List<Conference> items;
  final int total;
  final int totalPages;
}

/// The parts of `/conferences/stats` mobile shows: counts and filter options.
class ConferenceStats {
  const ConferenceStats({
    this.open = 0,
    this.closingIn30Days = 0,
    this.scopusIndexed = 0,
    this.areas = const [],
    this.countries = const [],
  });

  factory ConferenceStats.fromJson(Map<String, dynamic> json) {
    int n(String key) => json[key] is num ? (json[key] as num).toInt() : 0;
    return ConferenceStats(
      open: n('open'),
      closingIn30Days: n('closingIn30Days'),
      scopusIndexed: n('scopusIndexed'),
      areas: _strings(json['areas']),
      countries: _strings(json['countries']),
    );
  }

  final int open;
  final int closingIn30Days;
  final int scopusIndexed;
  final List<String> areas;
  final List<String> countries;
}

class ConferenceRecommendation {
  const ConferenceRecommendation({
    required this.conference,
    required this.fitScore,
    required this.reasons,
    required this.matchedTopics,
    required this.readiness,
    required this.readinessNote,
    this.suggestedPaperType,
  });

  factory ConferenceRecommendation.fromJson(Map<String, dynamic> json) =>
      ConferenceRecommendation(
        conference: Conference.fromJson(
          json['conference'] as Map<String, dynamic>,
        ),
        fitScore: json['fitScore'] is num
            ? (json['fitScore'] as num).round().clamp(0, 100)
            : 0,
        reasons: _strings(json['reasons']),
        matchedTopics: _strings(json['matchedTopics']),
        suggestedPaperType: _string(json['suggestedPaperType']),
        readiness: _string(json['readiness']) ?? 'ON_TRACK',
        readinessNote: _string(json['readinessNote']) ?? '',
      );

  final Conference conference;
  final int fitScore;
  final List<String> reasons;
  final List<String> matchedTopics;
  final String? suggestedPaperType;
  final String readiness;
  final String readinessNote;
}

class ProjectConferenceRecommendations {
  const ProjectConferenceRecommendations({
    required this.projectId,
    required this.projectTitle,
    required this.keywords,
    required this.aiSource,
    required this.summary,
    required this.recommendations,
    this.fallbackReason,
  });

  factory ProjectConferenceRecommendations.fromJson(Map<String, dynamic> json) {
    final project = json['project'] is Map<String, dynamic>
        ? json['project'] as Map<String, dynamic>
        : const <String, dynamic>{};
    return ProjectConferenceRecommendations(
      projectId: '${project['id'] ?? ''}',
      projectTitle: _string(project['title']) ?? '',
      keywords: _strings(project['researchKeywords']),
      aiSource: json['source'] == 'ai',
      fallbackReason: _string(json['fallbackReason']),
      summary: _string(json['summary']) ?? '',
      recommendations: [
        if (json['recommendations'] is List)
          for (final item in json['recommendations'] as List)
            if (item is Map<String, dynamic> &&
                item['conference'] is Map<String, dynamic>)
              ConferenceRecommendation.fromJson(item),
      ],
    );
  }

  final String projectId;
  final String projectTitle;
  final List<String> keywords;

  /// True: AI analysis; false: the rule-based fallback.
  final bool aiSource;
  final String? fallbackReason;
  final String summary;
  final List<ConferenceRecommendation> recommendations;
}

final conferencesApiProvider = Provider<ConferencesApi>(
  (ref) => ConferencesApi(ref.watch(apiClientProvider).dio),
);

/// Stats for the current filters (counts + filter options). Cached per filter set.
final FutureProviderFamily<ConferenceStats, ConferenceFilters>
conferenceStatsProvider = FutureProvider.autoDispose
    .family<ConferenceStats, ConferenceFilters>(
      (ref, filters) =>
          keepForAWhile(ref, ref.watch(conferencesApiProvider).stats(filters)),
    );

class ConferencesApi {
  const ConferencesApi(this._dio);
  final Dio _dio;

  static const pageSize = 12;

  Future<ConferencePage> list(
    ConferenceFilters filters, {
    required int page,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/conferences',
      queryParameters: {
        ...filters.toQuery(),
        'page': page,
        'pageSize': pageSize,
      },
    );
    final body = res.data ?? const <String, dynamic>{};
    final meta = body['meta'] is Map<String, dynamic>
        ? body['meta'] as Map<String, dynamic>
        : const <String, dynamic>{};
    final items = [
      if (body['data'] is List)
        for (final item in body['data'] as List)
          if (item is Map<String, dynamic>) Conference.fromJson(item),
    ];
    return ConferencePage(
      items: items,
      total: meta['total'] is num
          ? (meta['total'] as num).toInt()
          : items.length,
      totalPages: meta['totalPages'] is num
          ? (meta['totalPages'] as num).toInt()
          : 1,
    );
  }

  Future<ConferenceStats> stats(ConferenceFilters filters) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/conferences/stats',
      queryParameters: filters.toQuery(withSort: false),
    );
    final data = (res.data ?? const <String, dynamic>{})['data'];
    return ConferenceStats.fromJson(
      data is Map<String, dynamic> ? data : const <String, dynamic>{},
    );
  }

  /// AI advice, on demand only (rate limited on the server, 20 per 15 min).
  Future<List<ProjectConferenceRecommendations>> recommend({
    required String locale,
    String? projectId,
  }) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/conferences/recommendations',
      data: {'projectId': ?projectId, 'locale': locale},
      options: Options(receiveTimeout: const Duration(seconds: 120)),
    );
    final data = (res.data ?? const <String, dynamic>{})['data'];
    final projects = data is Map<String, dynamic> ? data['projects'] : null;
    return [
      if (projects is List)
        for (final item in projects)
          if (item is Map<String, dynamic>)
            ProjectConferenceRecommendations.fromJson(item),
    ];
  }
}
