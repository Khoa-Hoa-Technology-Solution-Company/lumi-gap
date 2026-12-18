import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/features/submissions/data/submissions_api.dart';

/// List filters of the web page.
enum SubmissionFilter { all, needsRevision, waiting, unsent, completed }

enum SubmissionTone { amber, blue, emerald, indigo, slate }

/// What a list row says, ported from the web `deriveSubmissionListRowMeta`:
/// same buckets, priority order and wording (English keys here; the
/// Vietnamese is the web's original text). [args] fill the placeholders.
class SubmissionRowMeta {
  const SubmissionRowMeta({
    required this.bucket,
    required this.priorityRank,
    required this.statusLabel,
    required this.tone,
    required this.ctaLabel,
    required this.ctaEmphasized,
    required this.actionSummary,
    this.args = const {},
  });

  final SubmissionFilter bucket;

  /// 0 first (needs revision), 4 last (done).
  final int priorityRank;
  final String statusLabel;
  final SubmissionTone tone;
  final String ctaLabel;
  final bool ctaEmphasized;
  final String actionSummary;
  final Map<String, Object> args;
}

/// "Name" or "Name (+n)" for several reviewers (web).
String? reviewerText(List<String> names) => switch (names.length) {
  0 => null,
  1 => names.first,
  _ => '${names.first} (+${names.length - 1})',
};

SubmissionRowMeta deriveSubmissionRowMeta(SubmissionSummary submission) {
  final summary = submission.reviewSummary;
  final version = submission.currentRevisionNumber;
  if (summary != null) {
    final mentor = reviewerText(summary.activeReviewerNames);
    switch (summary.state) {
      case 'REVISION_REQUESTED':
        final mandatory = summary.openMandatoryRevisionCount;
        final (String text, Map<String, Object> args) = mandatory > 0
            ? mentor != null
                  ? (
                      tk('{{count}} requested changes from {{mentor}}'),
                      {'count': mandatory, 'mentor': mentor},
                    )
                  : (
                      tk('{{count}} requested changes from lecturer'),
                      {'count': mandatory},
                    )
            : summary.waitingCount > 0
            ? (
                tk('Revisions needed · {{count}} lecturer reviewing'),
                {'count': summary.waitingCount},
              )
            : mentor != null
            ? (
                tk('{{mentor}} requested revisions for this manuscript'),
                {'mentor': mentor},
              )
            : (
                tk('Lecturer requested revisions for this manuscript'),
                const <String, Object>{},
              );
        return SubmissionRowMeta(
          bucket: SubmissionFilter.needsRevision,
          priorityRank: 0,
          statusLabel: tk('Revisions requested'),
          tone: SubmissionTone.amber,
          ctaLabel: tk('View feedback'),
          ctaEmphasized: true,
          actionSummary: text,
          args: args,
        );
      case 'RESUBMITTED':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.waiting,
          priorityRank: 1,
          statusLabel: tk('Revision submitted'),
          tone: SubmissionTone.blue,
          ctaLabel: tk('Track status'),
          ctaEmphasized: false,
          actionSummary: mentor != null
              ? tk('Waiting for {{mentor}} to review v{{version}}')
              : tk('Waiting for lecturer to review v{{version}}'),
          args: {'version': version, 'mentor': ?mentor},
        );
      case 'IN_PROGRESS':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.waiting,
          priorityRank: 2,
          statusLabel: tk('Under review'),
          tone: SubmissionTone.blue,
          ctaLabel: tk('View manuscript'),
          ctaEmphasized: false,
          actionSummary: mentor != null
              ? tk('{{mentor}} is reviewing v{{version}}')
              : tk('Lecturer is reviewing v{{version}}'),
          args: {'version': version, 'mentor': ?mentor},
        );
      case 'PENDING':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.waiting,
          priorityRank: 2,
          statusLabel: tk('Waiting for lecturer'),
          tone: SubmissionTone.amber,
          ctaLabel: tk('Track status'),
          ctaEmphasized: false,
          actionSummary: mentor != null
              ? tk('Sent to {{mentor}} · Waiting for acceptance')
              : tk('Sent · Waiting for lecturer feedback'),
          args: {'mentor': ?mentor},
        );
      case 'INTERNAL_APPROVED':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.completed,
          priorityRank: 4,
          statusLabel: tk('Internally approved'),
          tone: SubmissionTone.emerald,
          ctaLabel: tk('View outcome'),
          ctaEmphasized: false,
          actionSummary: mentor != null
              ? tk('Internally approved in this review round by {{mentor}}')
              : tk('Internally approved in this review round'),
          args: {'mentor': ?mentor},
        );
      case 'COMPLETED':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.completed,
          priorityRank: 4,
          statusLabel: tk('Review completed'),
          tone: SubmissionTone.emerald,
          ctaLabel: tk('View outcome'),
          ctaEmphasized: false,
          actionSummary: mentor != null
              ? tk('{{mentor}} completed feedback for this version')
              : tk('Internal review is complete'),
          args: {'mentor': ?mentor},
        );
      case 'FEEDBACK_SUBMITTED':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.completed,
          priorityRank: 3,
          statusLabel: tk('Feedback received'),
          tone: SubmissionTone.indigo,
          ctaLabel: tk('View response'),
          ctaEmphasized: false,
          actionSummary: mentor != null
              ? tk('{{mentor}} submitted comments for v{{version}}')
              : tk('Lecturer submitted comments'),
          args: {'version': version, 'mentor': ?mentor},
        );
      case 'DECLINED' || 'CANCELLED' || 'EXPIRED':
        return SubmissionRowMeta(
          bucket: SubmissionFilter.unsent,
          priorityRank: 3,
          statusLabel: switch (summary.state) {
            'DECLINED' => tk('Lecturer declined'),
            'CANCELLED' => tk('Request cancelled'),
            _ => tk('Request expired'),
          },
          tone: SubmissionTone.slate,
          ctaLabel: tk('Send for feedback'),
          ctaEmphasized: false,
          actionSummary: tk(
            'The previous request is no longer active. Open the manuscript to send a new request.',
          ),
        );
    }
    return SubmissionRowMeta(
      bucket: SubmissionFilter.unsent,
      priorityRank: 3,
      statusLabel: tk('Not sent'),
      tone: SubmissionTone.slate,
      ctaLabel: tk('Send for feedback'),
      ctaEmphasized: false,
      actionSummary: tk('Saved · Not yet sent to a lecturer'),
    );
  }

  // No reviewSummary in the payload (older API): from the status alone.
  switch (submission.status.toLowerCase()) {
    case 'revision_requested':
      return SubmissionRowMeta(
        bucket: SubmissionFilter.needsRevision,
        priorityRank: 0,
        statusLabel: tk('Revisions requested'),
        tone: SubmissionTone.amber,
        ctaLabel: tk('View feedback'),
        ctaEmphasized: true,
        actionSummary: tk('Lecturer requested revisions'),
      );
    case 'waiting_feedback':
      return SubmissionRowMeta(
        bucket: SubmissionFilter.waiting,
        priorityRank: 2,
        statusLabel: tk('Waiting for lecturer'),
        tone: SubmissionTone.amber,
        ctaLabel: tk('Track status'),
        ctaEmphasized: false,
        actionSummary: tk('Waiting for lecturer feedback'),
      );
    case 'under_review':
      return SubmissionRowMeta(
        bucket: SubmissionFilter.waiting,
        priorityRank: 2,
        statusLabel: tk('Under review'),
        tone: SubmissionTone.blue,
        ctaLabel: tk('View manuscript'),
        ctaEmphasized: false,
        actionSummary: tk('Waiting for lecturer feedback'),
      );
    case 'feedback_received':
      return SubmissionRowMeta(
        bucket: SubmissionFilter.completed,
        priorityRank: 3,
        statusLabel: tk('Feedback received'),
        tone: SubmissionTone.indigo,
        ctaLabel: tk('View response'),
        ctaEmphasized: false,
        actionSummary: tk('Lecturer feedback received'),
      );
    case 'ready_to_advance' || 'completed' || 'accepted':
      return SubmissionRowMeta(
        bucket: SubmissionFilter.completed,
        priorityRank: 4,
        statusLabel: tk('Internally approved'),
        tone: SubmissionTone.emerald,
        ctaLabel: tk('View outcome'),
        ctaEmphasized: false,
        actionSummary: tk('Internal review complete'),
      );
  }
  return SubmissionRowMeta(
    bucket: SubmissionFilter.unsent,
    priorityRank: 3,
    statusLabel: tk('Not sent'),
    tone: SubmissionTone.slate,
    ctaLabel: tk('Send for feedback'),
    ctaEmphasized: false,
    actionSummary: tk('Saved · Not yet sent for feedback'),
  );
}

/// Rows in the web order: by priority (action needed first) or newest first;
/// ties always newest first, then by id so the order never jumps.
List<SubmissionSummary> sortSubmissions(
  List<SubmissionSummary> rows, {
  required bool byPriority,
}) {
  final meta = {for (final r in rows) r.id: deriveSubmissionRowMeta(r)};
  int newest(SubmissionSummary a, SubmissionSummary b) {
    final at = a.updatedAt?.millisecondsSinceEpoch ?? 0;
    final bt = b.updatedAt?.millisecondsSinceEpoch ?? 0;
    return bt != at ? bt.compareTo(at) : a.id.compareTo(b.id);
  }

  return [...rows]..sort((a, b) {
    if (byPriority) {
      final pa = meta[a.id]!.priorityRank;
      final pb = meta[b.id]!.priorityRank;
      if (pa != pb) return pa.compareTo(pb);
    }
    return newest(a, b);
  });
}
