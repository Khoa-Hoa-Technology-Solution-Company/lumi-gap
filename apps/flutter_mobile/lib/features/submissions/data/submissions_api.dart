import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Manuscripts sent for lecturer feedback (`/submissions`), as the web page
/// `pages/submissions/submission-list.tsx`.

/// Web `SUBMISSION_TYPE_LABELS` (English keys; the Vietnamese is the web's).
final Map<String, String> submissionTypeLabels = {
  'RESEARCH_PROPOSAL': tk('Research proposal'),
  'LITERATURE_REVIEW': tk('Literature review'),
  'RESEARCH_GAP': tk('Research gap'),
  'METHODOLOGY': tk('Research method'),
  'THESIS_CHAPTER': tk('Thesis chapter'),
  'THESIS_DRAFT': tk('Thesis draft'),
  'RESEARCH_PAPER': tk('Research paper'),
  'SOFTWARE_RESEARCH_PROJECT': tk('Research software project'),
  'TECHNICAL_REPORT': tk('Research report'),
  'THESIS': tk('Thesis'),
  'PRESENTATION': tk('Presentation'),
  'OTHER': tk('Research document'),
};

/// English key of a submission type, "Manuscript" when absent (web `formatSubmissionTypeLabel`).
String submissionTypeLabel(String? type) => type == null || type.isEmpty
    ? tk('Manuscript')
    : submissionTypeLabels[type] ?? type.replaceAll('_', ' ');

List<String> _strings(Object? value) => [
  if (value is List)
    for (final item in value)
      if (item is String && item.trim().isNotEmpty) item,
];

int _int(Object? value) => value is num ? value.toInt() : 0;

/// `reviewSummary` of a list row: where the review stands.
class SubmissionReviewSummary {
  const SubmissionReviewSummary({
    required this.state,
    this.activeReviewerNames = const [],
    this.openMandatoryRevisionCount = 0,
    this.waitingCount = 0,
  });

  factory SubmissionReviewSummary.fromJson(Map<String, dynamic> json) =>
      SubmissionReviewSummary(
        state: '${json['state'] ?? ''}',
        activeReviewerNames: _strings(json['activeReviewerNames']),
        openMandatoryRevisionCount: _int(json['openMandatoryRevisionCount']),
        waitingCount: _int(json['waitingCount']),
      );

  /// REVISION_REQUESTED, RESUBMITTED, IN_PROGRESS, PENDING, INTERNAL_APPROVED,
  /// COMPLETED, FEEDBACK_SUBMITTED, DECLINED, CANCELLED, EXPIRED, UNSENT.
  final String state;
  final List<String> activeReviewerNames;
  final int openMandatoryRevisionCount;
  final int waitingCount;
}

class SubmissionSummary {
  const SubmissionSummary({
    required this.id,
    required this.projectId,
    required this.title,
    required this.status,
    required this.currentRevisionNumber,
    required this.updatedAt,
    this.submissionType,
    this.latestFileName,
    this.reviewSummary,
  });

  factory SubmissionSummary.fromJson(Map<String, dynamic> json) =>
      SubmissionSummary(
        id: '${json['_id'] ?? json['id'] ?? ''}',
        projectId: '${json['projectId'] ?? ''}',
        title:
            json['title'] is String &&
                (json['title'] as String).trim().isNotEmpty
            ? json['title'] as String
            : trNow('Untitled manuscript'),
        status: '${json['status'] ?? ''}',
        submissionType: json['submissionType'] is String
            ? json['submissionType'] as String
            : null,
        currentRevisionNumber: _int(json['currentRevisionNumber']),
        latestFileName: json['latestFileName'] is String
            ? json['latestFileName'] as String
            : null,
        updatedAt: DateTime.tryParse('${json['updatedAt'] ?? ''}'),
        reviewSummary: json['reviewSummary'] is Map<String, dynamic>
            ? SubmissionReviewSummary.fromJson(
                json['reviewSummary'] as Map<String, dynamic>,
              )
            : null,
      );

  final String id;
  final String projectId;
  final String title;
  final String status;
  final String? submissionType;
  final int currentRevisionNumber;
  final String? latestFileName;
  final DateTime? updatedAt;
  final SubmissionReviewSummary? reviewSummary;
}

final submissionsApiProvider = Provider<SubmissionsApi>(
  (ref) => SubmissionsApi(ref.watch(apiClientProvider).dio),
);

final FutureProvider<List<SubmissionSummary>> submissionsProvider =
    FutureProvider.autoDispose<List<SubmissionSummary>>(
      (ref) => ref.watch(submissionsApiProvider).list(),
    );

class SubmissionsApi {
  const SubmissionsApi(this._dio);
  final Dio _dio;

  /// The server returns at most 100 rows (web: counts are only shown below that).
  static const serverCap = 100;

  Future<List<SubmissionSummary>> list() async {
    final res = await _dio.get<Map<String, dynamic>>('/submissions');
    final data = (res.data ?? const <String, dynamic>{})['data'];
    return [
      if (data is List)
        for (final item in data)
          if (item is Map<String, dynamic>) SubmissionSummary.fromJson(item),
    ];
  }
}
