import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/core/widgets/reload_after_web.dart';
import 'package:flutter_mobile/features/submissions/data/submissions_api.dart';
import 'package:flutter_mobile/features/submissions/domain/submission_row_meta.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// "v3": the manuscript version, the same in every language.
String versionLabel(int n) => 'v$n'; // i18n-ignore: version number

final Map<SubmissionFilter, String> _filterLabels = {
  SubmissionFilter.all: tk('All'),
  SubmissionFilter.needsRevision: tk('Revisions requested'),
  SubmissionFilter.waiting: tk('Waiting for feedback'),
  SubmissionFilter.unsent: tk('Not sent'),
  SubmissionFilter.completed: tk('Completed'),
};

final Map<SubmissionFilter, String> _emptyMessages = {
  SubmissionFilter.all: tk(
    'Send your first manuscript to receive lecturer feedback and track improvements.',
  ),
  SubmissionFilter.needsRevision: tk(
    'No manuscripts currently need revisions from your team.',
  ),
  SubmissionFilter.waiting: tk(
    'No manuscripts are currently waiting for lecturer feedback.',
  ),
  SubmissionFilter.unsent: tk(
    'Saved manuscripts that have not been sent for feedback will appear here.',
  ),
  SubmissionFilter.completed: tk(
    'No manuscripts have completed internal review yet.',
  ),
};

/// Manuscripts & Feedback (web `/submissions`): what lecturers said about
/// each manuscript and what to do next. Reading a review and sending a new
/// version stay on the web (file upload and side-by-side revisions).
class SubmissionsScreen extends ConsumerStatefulWidget {
  const SubmissionsScreen({super.key});

  @override
  ConsumerState<SubmissionsScreen> createState() => _SubmissionsScreenState();
}

class _SubmissionsScreenState extends ConsumerState<SubmissionsScreen> {
  final _search = TextEditingController();
  SubmissionFilter _filter = SubmissionFilter.all;
  bool _byPriority = true;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// Web search: title, file name, type, reviewers and status, any case.
  bool _matches(SubmissionSummary s, SubmissionRowMeta meta, String q) {
    if (q.isEmpty) return true;
    final haystack = [
      s.title,
      s.latestFileName ?? '',
      context.t(submissionTypeLabel(s.submissionType)),
      ...?s.reviewSummary?.activeReviewerNames,
      context.t(meta.statusLabel),
    ].join(' ').toLowerCase();
    return haystack.contains(q);
  }

  @override
  Widget build(BuildContext context) {
    final query = ref.watch(submissionsProvider);
    return ReloadAfterWeb(
      // Back from the web page this screen opened: show what changed.
      onReturn: () => ref.invalidate(submissionsProvider),
      child: LumiPageScaffold(
      appBar: AppBar(title: Text(context.t('Manuscripts & Feedback'))),
      floatingActionButton: FloatingActionButton.extended(
        heroTag: 'fab-submissions-new',
        onPressed: () =>
            unawaited(openWebPage(context, ref, '/submissions/new')),
        icon: const Icon(LucideIcons.send),
        label: Text(context.t('Send manuscript for feedback')),
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(submissionsProvider),
        child: _body(context, query),
      ),
    ),
    );
  }

  Widget _body(
    BuildContext context,
    AsyncValue<List<SubmissionSummary>> query,
  ) {
    if (query.hasError && !query.hasValue) {
      return LumiErrorState(
        message: context.t('Unable to load manuscripts. Please try again.'),
        retrying: query.isLoading,
        onRetry: () => ref.invalidate(submissionsProvider),
      );
    }
    if (!query.hasValue) return const LumiPageSkeleton(height: 140);

    final all = query.requireValue;
    final q = _search.text.trim().toLowerCase();
    final searched = [
      for (final s in all)
        if (_matches(s, deriveSubmissionRowMeta(s), q)) s,
    ];
    final counts = {for (final f in SubmissionFilter.values) f: 0};
    counts[SubmissionFilter.all] = searched.length;
    for (final s in searched) {
      counts[deriveSubmissionRowMeta(s).bucket] =
          counts[deriveSubmissionRowMeta(s).bucket]! + 1;
    }
    // Counts are only true when the whole list came back (server cap 100).
    final showCounts = all.length < SubmissionsApi.serverCap;
    final visible = sortSubmissions(
      [
        for (final s in searched)
          if (_filter == SubmissionFilter.all ||
              deriveSubmissionRowMeta(s).bucket == _filter)
            s,
      ],
      byPriority: _byPriority,
    );

    return ListView.builder(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 96),
      itemCount: 3 + (visible.isEmpty ? 1 : visible.length),
      itemBuilder: (context, index) {
        if (index == 0) {
          return Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(
              context.t(
                'Track lecturer feedback and refine your research manuscript across revisions.',
              ),
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: context.lumi.foregroundSecondary,
              ),
            ),
          );
        }
        if (index == 1) return _searchRow(context);
        if (index == 2) return _filterRow(context, counts, showCounts);
        if (visible.isEmpty) {
          return LumiEmptyState(
            icon: LucideIcons.fileText,
            title: all.isEmpty ? context.t('No manuscripts yet') : null,
            message: q.isNotEmpty
                ? context.t('No matching manuscripts found.')
                : context.t(_emptyMessages[_filter]!),
            actionLabel: _filter != SubmissionFilter.all || q.isNotEmpty
                ? context.t('Show all manuscripts')
                : null,
            onAction: () => setState(() {
              _filter = SubmissionFilter.all;
              _search.clear();
            }),
            compact: true,
          );
        }
        final s = visible[index - 3];
        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: _SubmissionRow(key: ValueKey(s.id), submission: s),
        );
      },
    );
  }

  Widget _searchRow(BuildContext context) => Row(
    // The sort button lines up with the field, not with its label.
    crossAxisAlignment: CrossAxisAlignment.end,
    children: [
      Expanded(
        child: LumiTextField(
          label: context.t('Search manuscripts...'),
          controller: _search,
          prefixIcon: LucideIcons.search,
          textInputAction: TextInputAction.search,
          onChanged: (_) => setState(() {}),
        ),
      ),
      const SizedBox(width: 8),
      PopupMenuButton<bool>(
        tooltip: context.t('Sort manuscripts'),
        icon: const Icon(LucideIcons.arrowUpDown),
        initialValue: _byPriority,
        onSelected: (v) => setState(() => _byPriority = v),
        itemBuilder: (context) => [
          CheckedPopupMenuItem(
            value: true,
            checked: _byPriority,
            child: Text(context.t('Action needed first')),
          ),
          CheckedPopupMenuItem(
            value: false,
            checked: !_byPriority,
            child: Text(context.t('Recently updated')),
          ),
        ],
      ),
    ],
  );

  Widget _filterRow(
    BuildContext context,
    Map<SubmissionFilter, int> counts,
    bool showCounts,
  ) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 12),
    child: SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final f in SubmissionFilter.values) ...[
            ChoiceChip(
              label: Text(
                showCounts
                    ? '${context.t(_filterLabels[f]!)} (${counts[f]})'
                    : context.t(_filterLabels[f]!),
              ),
              selected: _filter == f,
              onSelected: (_) => setState(() => _filter = f),
            ),
            const SizedBox(width: 8),
          ],
        ],
      ),
    ),
  );
}

class _SubmissionRow extends ConsumerWidget {
  const _SubmissionRow({required this.submission, super.key});
  final SubmissionSummary submission;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = submission;
    final meta = deriveSubmissionRowMeta(s);
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final tone = switch (meta.tone) {
      SubmissionTone.amber => LumiChipTone.warning,
      SubmissionTone.blue || SubmissionTone.indigo => LumiChipTone.primary,
      SubmissionTone.emerald => LumiChipTone.success,
      SubmissionTone.slate => LumiChipTone.neutral,
    };
    void open() => unawaited(
      openWebPage(context, ref, '/submissions/${Uri.encodeComponent(s.id)}'),
    );
    final updated = s.updatedAt == null
        ? null
        : formatShortDate(s.updatedAt!, context.appLocale);
    return LumiCard(
      onTap: open,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            s.title,
            style: theme.textTheme.titleMedium,
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              LumiChip(label: context.t(meta.statusLabel), tone: tone),
              LumiChip(label: context.t(submissionTypeLabel(s.submissionType))),
              if (s.currentRevisionNumber > 0)
                LumiChip(label: versionLabel(s.currentRevisionNumber)),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            context.t(meta.actionSummary, meta.args),
            style: theme.textTheme.bodyMedium,
          ),
          if (updated != null) ...[
            const SizedBox(height: 4),
            Text(
              '${context.t('Updated')} $updated',
              style: theme.textTheme.bodySmall?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            ),
          ],
          const SizedBox(height: 8),
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: meta.ctaEmphasized
                ? FilledButton.icon(
                    onPressed: open,
                    icon: const Icon(LucideIcons.arrowUpRight, size: 16),
                    label: Text(context.t(meta.ctaLabel)),
                  )
                : TextButton.icon(
                    onPressed: open,
                    icon: const Icon(LucideIcons.arrowUpRight, size: 16),
                    label: Text(context.t(meta.ctaLabel)),
                  ),
          ),
        ],
      ),
    );
  }
}
