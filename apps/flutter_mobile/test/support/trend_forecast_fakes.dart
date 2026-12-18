import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';

Map<String, dynamic> _topic(
  String name,
  int rank, {
  String? id,
  double probability = 0.74,
  String outlook = 'likely',
  bool flagged = false,
  Map<String, dynamic>? explanation,
}) => {
  'rank': rank,
  'topicId': id ?? 'T-$rank',
  'topicName': name,
  'subfieldName': 'Artificial Intelligence',
  'probability': probability,
  'outlook': outlook,
  'flagged': flagged,
  'signals': {
    'firstHalfShareChangePct': 44.4,
    'lastYearShareChangePct': 12.6,
    'longTrendPctPerYear': 5,
    'neighborShareChangePct': -3.2,
    'secondaryAttentionChangePct': 8,
    'acceleration': 'faster',
    'papersLastYear': 1200,
    'strongest': [
      {'signal': 'firstHalfShareChangePct', 'pushes': 'up'},
      {'signal': 'papersLastYear', 'pushes': 'down'},
    ],
  },
  'explanation': explanation,
};

/// A forecast in the shape of GET /trends/forecast, for a reader with two
/// fields when [mine].
TrendForecast sampleForecast({bool mine = true, int extraTopics = 0}) {
  final education = _topic(
    'AI in Education',
    3,
    explanation: {
      'language': 'en',
      'summary': 'Interest in this topic is growing.',
      'reasons': [
        {
          'text': 'Its share rose early this year.',
          'signals': ['firstHalfShareChangePct'],
        },
      ],
      'possibleDrivers': [
        {'text': 'New tools in schools.', 'paperIds': <String>[]},
      ],
      'suggestions': ['Compare it with nearby topics.'],
      'cautions': ['The year is not complete.'],
    },
  );
  return TrendForecast.fromJson({
    'runId': 'run-1',
    'listScope': mine ? 'mine' : 'all',
    'question': 'Will this topic be among the fastest growing in 2027?',
    'decisionYear': 2026,
    'dataCutoff': '2026-06-30',
    'generatedAt': '2026-12-01T08:00:00.000Z',
    'trackRecord': {'k': 20, 'precisionAtK': 0.62, 'baseRate': 0.21},
    'highlights': [
      {
        'field': 'Education',
        'topics': [education],
      },
      {'field': 'Computer Vision', 'topics': <Object>[]},
    ],
    'subfields': [
      {
        'subfieldName': 'Artificial Intelligence',
        'topics': 40,
        'likely': 12,
        'lift': 1.62,
        'small': false,
      },
    ],
    'summaryTopicNames': {'T-99': 'Topic outside the list'},
    'fieldSummary': {
      'language': 'en',
      'headline': 'AI leads the field',
      'summary': 'Most of the fast growers are about AI.',
      'themes': [
        {
          'title': 'AI in teaching',
          'text': 'Schools adopt new tools.',
          'topicIds': ['T-3', 'T-99', 'T-unknown'],
        },
      ],
      'subfieldOutlook': [
        {'subfieldName': 'Artificial Intelligence', 'text': 'Growing.'},
      ],
      'suggestions': ['Follow the AI topics.'],
      'cautions': ['This is a statistical estimate.'],
    },
    'topics': [
      education,
      _topic(
        'Human Pose and Action Recognition',
        57,
        probability: 0.45,
        outlook: 'possible',
      ),
      for (var i = 1; i <= extraTopics; i++)
        _topic('Extra topic $i', 100 + i, probability: 0.2, outlook: 'unlikely'),
      _topic('Reassigned Topic', 0, id: 'T-flagged', flagged: true),
    ],
  });
}
