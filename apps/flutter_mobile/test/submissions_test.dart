import 'package:flutter_mobile/features/submissions/data/submissions_api.dart';
import 'package:flutter_mobile/features/submissions/domain/submission_row_meta.dart';
import 'package:flutter_test/flutter_test.dart';

SubmissionSummary submission(
  String id, {
  String? state,
  List<String> reviewers = const [],
  int mandatory = 0,
  int waiting = 0,
  String status = 'submitted',
  String updatedAt = '2026-11-01T00:00:00Z',
  int version = 2,
}) =>
    SubmissionSummary.fromJson({
      '_id': id,
      'projectId': 'p1',
      'title': 'Manuscript $id',
      'status': status,
      'currentRevisionNumber': version,
      'updatedAt': updatedAt,
      if (state != null)
        'reviewSummary': {
          'state': state,
          'activeReviewerNames': reviewers,
          'openMandatoryRevisionCount': mandatory,
          'waitingCount': waiting,
        },
    });

void main() {
  group('deriveSubmissionRowMeta (web deriveSubmissionListRowMeta)', () {
    test('revisions requested: mandatory count with the reviewer, first in priority', () {
      final meta = deriveSubmissionRowMeta(submission('a', state: 'REVISION_REQUESTED', reviewers: ['Dr. Lan', 'Dr. Minh'], mandatory: 3));
      expect(meta.bucket, SubmissionFilter.needsRevision);
      expect(meta.priorityRank, 0);
      expect(meta.ctaEmphasized, isTrue);
      expect(meta.actionSummary, '{{count}} requested changes from {{mentor}}');
      expect(meta.args, {'count': 3, 'mentor': 'Dr. Lan (+1)'});
    });

    test('revisions requested without mandatory items falls back in the web order', () {
      expect(
        deriveSubmissionRowMeta(submission('a', state: 'REVISION_REQUESTED', waiting: 2)).actionSummary,
        'Revisions needed · {{count}} lecturer reviewing',
      );
      expect(
        deriveSubmissionRowMeta(submission('a', state: 'REVISION_REQUESTED')).actionSummary,
        'Lecturer requested revisions for this manuscript',
      );
    });

    test('waiting states carry the version and the reviewer when known', () {
      final resubmitted = deriveSubmissionRowMeta(submission('a', state: 'RESUBMITTED', version: 3));
      expect(resubmitted.bucket, SubmissionFilter.waiting);
      expect(resubmitted.priorityRank, 1);
      expect(resubmitted.args, {'version': 3});
      final pending = deriveSubmissionRowMeta(submission('a', state: 'PENDING', reviewers: ['Dr. Lan']));
      expect(pending.actionSummary, 'Sent to {{mentor}} · Waiting for acceptance');
      expect(pending.args, {'mentor': 'Dr. Lan'});
    });

    test('ended requests count as not sent', () {
      for (final state in ['DECLINED', 'CANCELLED', 'EXPIRED']) {
        expect(deriveSubmissionRowMeta(submission('a', state: state)).bucket, SubmissionFilter.unsent, reason: state);
      }
      expect(deriveSubmissionRowMeta(submission('a', state: 'DECLINED')).statusLabel, 'Lecturer declined');
    });

    test('done states', () {
      expect(deriveSubmissionRowMeta(submission('a', state: 'INTERNAL_APPROVED')).bucket, SubmissionFilter.completed);
      expect(deriveSubmissionRowMeta(submission('a', state: 'FEEDBACK_SUBMITTED')).priorityRank, 3);
      expect(deriveSubmissionRowMeta(submission('a', state: 'COMPLETED')).priorityRank, 4);
    });

    test('without a review summary the status decides', () {
      expect(deriveSubmissionRowMeta(submission('a', status: 'REVISION_REQUESTED')).bucket, SubmissionFilter.needsRevision);
      expect(deriveSubmissionRowMeta(submission('a', status: 'under_review')).statusLabel, 'Under review');
      expect(deriveSubmissionRowMeta(submission('a', status: 'accepted')).bucket, SubmissionFilter.completed);
      expect(deriveSubmissionRowMeta(submission('a', status: 'draft')).bucket, SubmissionFilter.unsent);
    });

    test('an unknown state is not sent', () {
      expect(deriveSubmissionRowMeta(submission('a', state: 'SOMETHING_NEW')).bucket, SubmissionFilter.unsent);
    });
  });

  group('sortSubmissions', () {
    final rows = [
      submission('old-done', state: 'COMPLETED', updatedAt: '2026-10-01T00:00:00Z'),
      submission('new-done', state: 'COMPLETED', updatedAt: '2026-11-20T00:00:00Z'),
      submission('fix', state: 'REVISION_REQUESTED', updatedAt: '2026-09-01T00:00:00Z'),
      submission('tie-b', state: 'PENDING', updatedAt: '2026-11-05T00:00:00Z'),
      submission('tie-a', state: 'PENDING', updatedAt: '2026-11-05T00:00:00Z'),
    ];

    test('action needed first, then newest, ties by id', () {
      expect(sortSubmissions(rows, byPriority: true).map((s) => s.id), ['fix', 'tie-a', 'tie-b', 'new-done', 'old-done']);
    });

    test('newest first', () {
      expect(sortSubmissions(rows, byPriority: false).map((s) => s.id), ['new-done', 'tie-a', 'tie-b', 'old-done', 'fix']);
    });
  });

  test('type labels', () {
    expect(submissionTypeLabel(null), 'Manuscript');
    expect(submissionTypeLabel('RESEARCH_PAPER'), 'Research paper');
    expect(submissionTypeLabel('NEW_KIND'), 'NEW KIND');
  });
}
