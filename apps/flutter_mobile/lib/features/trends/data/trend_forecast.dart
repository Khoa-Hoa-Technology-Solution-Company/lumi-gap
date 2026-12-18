import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/features/trends/data/trends_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';

/// The statistical forecast of which topics will grow fastest
/// (GET /trends/forecast, shared-types `TrendForecastResponse`). Only the
/// parts the app shows are read.
enum TrendForecastOutlook {
  likely,
  possible,
  unlikely;

  static TrendForecastOutlook parse(Object? raw) => switch (raw) {
    'likely' => TrendForecastOutlook.likely,
    'possible' => TrendForecastOutlook.possible,
    _ => TrendForecastOutlook.unlikely,
  };
}

/// One of the inputs that moved a topic's probability most.
typedef ForecastSignal = ({String signal, bool up});

class TrendForecastTopic {
  const TrendForecastTopic({
    required this.rank,
    required this.topicId,
    required this.topicName,
    required this.probability,
    required this.outlook,
    this.subfieldName,
    this.flagged = false,
    this.signals = const {},
    this.strongest = const [],
    this.explanation,
  });

  factory TrendForecastTopic.fromJson(Map<String, dynamic> json) {
    final signals = _map(json['signals']);
    return TrendForecastTopic(
      rank: (json['rank'] as num?)?.toInt() ?? 0,
      topicId: json['topicId']?.toString() ?? '',
      topicName: json['topicName']?.toString() ?? '',
      subfieldName: json['subfieldName'] as String?,
      probability: (json['probability'] as num?)?.toDouble() ?? 0,
      outlook: TrendForecastOutlook.parse(json['outlook']),
      flagged: json['flagged'] == true,
      signals: signals,
      strongest: [
        for (final s in _maps(signals['strongest']))
          (signal: s['signal']?.toString() ?? '', up: s['pushes'] == 'up'),
      ],
      explanation: json['explanation'] is Map<String, dynamic>
          ? TrendForecastExplanation.fromJson(_map(json['explanation']))
          : null,
    );
  }

  /// Place among all topics of the forecast, not in the list shown.
  final int rank;
  final String topicId;
  final String topicName;
  final String? subfieldName;

  /// Calibrated, 0 to 1.
  final double probability;
  final TrendForecastOutlook outlook;

  /// A sudden jump, likely a re-classification: shown apart, not forecast.
  final bool flagged;

  /// The model inputs by name; percentages are changes of the topic's share.
  final Map<String, dynamic> signals;
  final List<ForecastSignal> strongest;

  /// Null when none was written for this topic.
  final TrendForecastExplanation? explanation;

  double? signalValue(String key) => (signals[key] as num?)?.toDouble();

  /// Jan to Jun of the decision year against the same months the year before.
  double? get firstHalfChangePct => signalValue('firstHalfShareChangePct');
}

class TrendForecastExplanation {
  const TrendForecastExplanation({
    required this.summary,
    this.reasons = const [],
    this.drivers = const [],
    this.suggestions = const [],
    this.cautions = const [],
  });

  factory TrendForecastExplanation.fromJson(Map<String, dynamic> json) =>
      TrendForecastExplanation(
        summary: json['summary']?.toString() ?? '',
        reasons: _texts(json['reasons']),
        drivers: _texts(json['possibleDrivers']),
        suggestions: _strings(json['suggestions']),
        cautions: _strings(json['cautions']),
      );

  final String summary;
  final List<String> reasons;

  /// Hypotheses: nothing has verified them.
  final List<String> drivers;
  final List<String> suggestions;
  final List<String> cautions;
}

/// AI synthesis of the whole forecast, over all of IT.
class TrendForecastSummary {
  const TrendForecastSummary({
    required this.headline,
    required this.summary,
    this.themes = const [],
    this.subfieldOutlook = const [],
    this.suggestions = const [],
    this.cautions = const [],
  });

  factory TrendForecastSummary.fromJson(Map<String, dynamic> json) =>
      TrendForecastSummary(
        headline: json['headline']?.toString() ?? '',
        summary: json['summary']?.toString() ?? '',
        themes: [
          for (final t in _maps(json['themes']))
            (
              title: t['title']?.toString() ?? '',
              text: t['text']?.toString() ?? '',
              topicIds: _strings(t['topicIds']),
            ),
        ],
        subfieldOutlook: [
          for (final s in _maps(json['subfieldOutlook']))
            (
              name: s['subfieldName']?.toString() ?? '',
              text: s['text']?.toString() ?? '',
            ),
        ],
        suggestions: _strings(json['suggestions']),
        cautions: _strings(json['cautions']),
      );

  final String headline;
  final String summary;
  final List<({String title, String text, List<String> topicIds})> themes;
  final List<({String name, String text})> subfieldOutlook;
  final List<String> suggestions;
  final List<String> cautions;
}

/// The strongest forecasts of one field of the reader's profile.
typedef ForecastHighlight = ({String field, List<TrendForecastTopic> topics});

/// How one subfield compares with the average of the IT scope.
typedef ForecastSubfield = ({
  String name,
  int topics,
  int likely,
  double lift,
  bool small,
});

class TrendForecast {
  const TrendForecast({
    required this.runId,
    required this.question,
    required this.decisionYear,
    required this.topics,
    this.mine = false,
    this.dataCutoff,
    this.generatedAt,
    this.highlights = const [],
    this.subfields = const [],
    this.summary,
    this.summaryTopicNames = const {},
    this.trackK = 0,
    this.precisionAtK = 0,
    this.baseRate = 0,
  });

  factory TrendForecast.fromJson(Map<String, dynamic> json) {
    final record = _map(json['trackRecord']);
    return TrendForecast(
      runId: json['runId']?.toString() ?? '',
      question: json['question']?.toString() ?? '',
      decisionYear: (json['decisionYear'] as num?)?.toInt() ?? 0,
      mine: json['listScope'] == 'mine',
      dataCutoff: DateTime.tryParse(json['dataCutoff']?.toString() ?? ''),
      generatedAt: DateTime.tryParse(json['generatedAt']?.toString() ?? ''),
      topics: _maps(json['topics']).map(TrendForecastTopic.fromJson).toList(),
      highlights: [
        for (final h in _maps(json['highlights']))
          (
            field: h['field']?.toString() ?? '',
            topics: _maps(
              h['topics'],
            ).map(TrendForecastTopic.fromJson).toList(),
          ),
      ],
      subfields: [
        for (final s in _maps(json['subfields']))
          (
            name: s['subfieldName']?.toString() ?? '',
            topics: (s['topics'] as num?)?.toInt() ?? 0,
            likely: (s['likely'] as num?)?.toInt() ?? 0,
            lift: (s['lift'] as num?)?.toDouble() ?? 0,
            small: s['small'] == true,
          ),
      ],
      summary: json['fieldSummary'] is Map<String, dynamic>
          ? TrendForecastSummary.fromJson(_map(json['fieldSummary']))
          : null,
      summaryTopicNames: {
        for (final e in _map(json['summaryTopicNames']).entries)
          e.key: e.value.toString(),
      },
      trackK: (record['k'] as num?)?.toInt() ?? 0,
      precisionAtK: (record['precisionAtK'] as num?)?.toDouble() ?? 0,
      baseRate: (record['baseRate'] as num?)?.toDouble() ?? 0,
    );
  }

  /// The run these figures belong to; an explanation is asked for by run.
  final String runId;

  /// What each probability answers, in the language asked for.
  final String question;
  final int decisionYear;

  /// The list holds the reader's own fields only; ranks, [subfields] and
  /// [summary] always cover all of IT.
  final bool mine;
  final DateTime? dataCutoff;
  final DateTime? generatedAt;
  final List<TrendForecastTopic> topics;
  final List<ForecastHighlight> highlights;
  final List<ForecastSubfield> subfields;
  final TrendForecastSummary? summary;

  /// Names of the topics [summary] refers to, also those not in [topics].
  final Map<String, String> summaryTopicNames;

  /// Backtest: of the [trackK] topics picked in past years, the share that
  /// grew fast ([precisionAtK]) against a random pick ([baseRate]).
  final int trackK;
  final double precisionAtK;
  final double baseRate;

  List<TrendForecastTopic> get ranked => [
    for (final t in topics)
      if (!t.flagged) t,
  ];
  List<TrendForecastTopic> get flaggedTopics => [
    for (final t in topics)
      if (t.flagged) t,
  ];
}

/// What to list: all of IT, or the reader's fields (an empty field = all of
/// them).
typedef TrendForecastParams = ({String lang, bool mine, String field});

/// Null when no forecast has been run yet.
final FutureProviderFamily<TrendForecast?, TrendForecastParams>
trendForecastProvider = FutureProvider.autoDispose
    .family<TrendForecast?, TrendForecastParams>((ref, params) async {
      if (params.mine) {
        ref.watch(trendReaderProvider);
      }
      final res = await ref
          .watch(apiClientProvider)
          .dio
          .get<Map<String, dynamic>>(
            ApiRoutes.trendsForecast,
            queryParameters: {
              'lang': params.lang,
              'limit': 50,
              'includeFlagged': true,
              if (params.mine) 'scope': 'mine',
              if (params.mine && params.field.isNotEmpty) 'field': params.field,
            },
          );
      final data = res.data?['data'];
      return data is Map<String, dynamic> ? TrendForecast.fromJson(data) : null;
    });

/// Asks for the AI explanation of a topic the run did not explain itself. The
/// API writes it once and keeps it for every reader; takes several seconds.
typedef ExplainForecastTopic =
    Future<TrendForecastExplanation> Function({
      required String runId,
      required String topicId,
      required String lang,
    });

final Provider<ExplainForecastTopic> explainForecastTopicProvider =
    Provider<ExplainForecastTopic>((ref) {
      final dio = ref.watch(apiClientProvider).dio;
      return ({required runId, required topicId, required lang}) async {
        final res = await dio.post<Map<String, dynamic>>(
          ApiRoutes.trendsForecastExplain,
          data: {'runId': runId, 'topicId': topicId, 'lang': lang},
        );
        return TrendForecastExplanation.fromJson(_map(res.data?['data']));
      };
    });

Map<String, dynamic> _map(Object? raw) =>
    raw is Map<String, dynamic> ? raw : const {};

List<Map<String, dynamic>> _maps(Object? raw) =>
    (raw as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .toList();

List<String> _strings(Object? raw) => [
  for (final v in raw as List<dynamic>? ?? const [])
    if (v is String) v,
];

List<String> _texts(Object? raw) => [
  for (final m in _maps(raw))
    if (m['text'] is String) m['text'] as String,
];
