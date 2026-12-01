import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/conferences/data/conferences_api.dart';
import 'package:flutter_mobile/features/conferences/presentation/conference_card.dart';
import 'package:flutter_mobile/features/projects/data/projects_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// "Where should this research be submitted?" (web `ConferenceRecommendations`):
/// advice for one active project or all of them (the 5 most recent), asked on
/// demand only, never while browsing.
class ConferenceRecommendationsView extends ConsumerStatefulWidget {
  const ConferenceRecommendationsView({super.key});

  @override
  ConsumerState<ConferenceRecommendationsView> createState() =>
      _ConferenceRecommendationsViewState();
}

class _ConferenceRecommendationsViewState
    extends ConsumerState<ConferenceRecommendationsView> {
  static const _all = '__all__';
  String _projectId = _all;
  bool _running = false;
  String? _errorKey;
  List<ProjectConferenceRecommendations>? _results;

  Future<void> _run() async {
    if (_running) return;
    setState(() {
      _running = true;
      _errorKey = null;
    });
    try {
      final results = await ref
          .read(conferencesApiProvider)
          .recommend(
            projectId: _projectId == _all ? null : _projectId,
            locale: context.appLocale == AppLocale.vi ? 'vi' : 'en',
          );
      if (!mounted) return;
      setState(() {
        _running = false;
        _results = results;
      });
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _running = false;
        _errorKey = failureStatus(e) == 429
            ? tk('Too many requests. Please wait a few minutes and try again.')
            : tk('Could not get recommendations. Please try again.');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final projects = ref.watch(projectsProvider);
    final active =
        projects.value?.where((p) => p.isActive).toList() ??
        const <ProjectView>[];
    if (_projectId != _all && !active.any((p) => p.id == _projectId)) {
      _projectId = _all;
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
      children: [
        LumiCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.t('Where should this research be submitted?'),
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 6),
              Text(
                context.t(
                  "AI compares each active project's topic, keywords and research stage with the open calls for papers, then ranks the best fits by topic, ranking and deadline.",
                ),
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: lumi.foregroundSecondary,
                ),
              ),
              const SizedBox(height: 16),
              if (projects.isLoading && !projects.hasValue)
                const LumiSkeleton(rows: 1, height: 48)
              else if (projects.hasError && !projects.hasValue)
                LumiErrorState(
                  inline: true,
                  message: context.t(failureMessageKey(projects.error!)),
                  onRetry: () => ref.invalidate(projectsProvider),
                )
              else if (active.isEmpty) ...[
                Text(
                  context.t('You have no active project yet.'),
                  style: theme.textTheme.bodyMedium,
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: () => context.go('/projects'),
                  child: Text(context.t('Go to projects')),
                ),
              ] else ...[
                DropdownButtonFormField<String>(
                  icon: const Icon(LucideIcons.chevronDown, size: 20),
                  initialValue: _projectId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: context.t('Choose a project'),
                  ),
                  items: [
                    DropdownMenuItem(
                      value: _all,
                      child: Text(
                        context.t('All active projects ({{count}})', {
                          'count': active.length.clamp(0, 5),
                        }),
                      ),
                    ),
                    for (final p in active)
                      DropdownMenuItem(
                        value: p.id,
                        child: Text(p.title, overflow: TextOverflow.ellipsis),
                      ),
                  ],
                  onChanged: _running
                      ? null
                      : (v) => setState(() => _projectId = v ?? _all),
                ),
                if (active.length > 5 && _projectId == _all) ...[
                  const SizedBox(height: 6),
                  Text(
                    context.t(
                      'Only the 5 most recently updated projects are analyzed at once.',
                    ),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: lumi.foregroundSecondary,
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _running ? null : () => unawaited(_run()),
                    icon: _running
                        ? SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: lumi.foregroundSecondary,
                            ),
                          )
                        : const Icon(LucideIcons.calendarCheck),
                    label: Text(
                      _running
                          ? context.t('Analyzing...')
                          : context.t('Suggest conferences'),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        if (_errorKey != null) ...[
          const SizedBox(height: 16),
          LumiErrorState(
            inline: true,
            message: context.t(_errorKey!),
            onRetry: () => unawaited(_run()),
          ),
        ],
        if (_running)
          const Padding(
            padding: EdgeInsets.only(top: 16),
            child: LumiSkeleton(height: 160),
          )
        else if (_results != null) ...[
          const SizedBox(height: 16),
          if (_results!.isEmpty)
            Text(
              context.t('No active project to analyze.'),
              style: theme.textTheme.bodyMedium,
            )
          else
            for (final result in _results!) ...[
              _ProjectResult(result: result),
              const SizedBox(height: 16),
            ],
        ],
      ],
    );
  }
}

class _ProjectResult extends StatelessWidget {
  const _ProjectResult({required this.result});
  final ProjectConferenceRecommendations result;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    return LumiCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: InkWell(
                  onTap: result.projectId.isEmpty
                      ? null
                      : () => unawaited(
                          context.push('/project/${result.projectId}'),
                        ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      children: [
                        Icon(
                          LucideIcons.folder,
                          size: 18,
                          color: lumi.primary,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            result.projectTitle,
                            style: theme.textTheme.titleMedium,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              LumiChip(
                label: result.aiSource
                    ? context.t('AI analysis')
                    : context.t('Rule-based match'),
                tone: result.aiSource
                    ? LumiChipTone.primary
                    : LumiChipTone.neutral,
              ),
            ],
          ),
          if (result.keywords.isNotEmpty)
            Text(
              result.keywords.take(6).join(' · '),
              style: theme.textTheme.bodySmall?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            ),
          if (result.summary.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(result.summary, style: theme.textTheme.bodyMedium),
          ],
          if (result.fallbackReason != null) ...[
            const SizedBox(height: 8),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  LucideIcons.info,
                  size: 16,
                  color: lumi.foregroundSecondary,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    result.fallbackReason!,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: lumi.foregroundSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 12),
          if (result.recommendations.isEmpty)
            Text(
              context.t(
                'No suitable open conference was found for this project.',
              ),
              style: theme.textTheme.bodyMedium?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            )
          else
            for (final (index, item) in result.recommendations.indexed) ...[
              if (index > 0) Divider(height: 24, color: lumi.line),
              _RecommendationRow(item: item, rank: index + 1),
            ],
        ],
      ),
    );
  }
}

class _RecommendationRow extends StatelessWidget {
  const _RecommendationRow({required this.item, required this.rank});
  final ConferenceRecommendation item;
  final int rank;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final c = item.conference;
    final barColor = item.fitScore >= 75
        ? lumi.success
        : item.fitScore >= 50
        ? lumi.primary
        : lumi.warning;
    final readinessTone = switch (item.readiness) {
      'AT_RISK' => LumiChipTone.error,
      'TIGHT' => LumiChipTone.warning,
      _ => LumiChipTone.success,
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            CircleAvatar(
              radius: 14,
              backgroundColor: lumi.primarySoft,
              child: Text(
                '$rank',
                style: theme.textTheme.labelLarge?.copyWith(
                  color: lumi.primary,
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${c.acronym}${c.edition == null ? '' : ' ${c.edition}'}',
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    c.name,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: lumi.foregroundSecondary,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      ConferenceRankChips(conference: c),
                      ConferenceDeadlineChip(conference: c),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '${context.t('Paper deadline {{date}}', {'date': conferenceDate(c.submissionDeadline, context.appLocale) ?? ''})}'
                    '${c.datesConfirmed ? '' : ' · ${context.t('estimated')}'}',
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Semantics(
          label: context.t('Fit score {{score}} out of 100', {
            'score': item.fitScore,
          }),
          child: ExcludeSemantics(
            child: Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(999),
                    child: LinearProgressIndicator(
                      value: item.fitScore / 100,
                      minHeight: 8,
                      color: barColor,
                      backgroundColor: lumi.surfaceMuted,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Text('${item.fitScore}', style: theme.textTheme.labelLarge),
              ],
            ),
          ),
        ),
        for (final reason in item.reasons)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('•  '),
                Expanded(
                  child: Text(reason, style: theme.textTheme.bodyMedium),
                ),
              ],
            ),
          ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            if (item.suggestedPaperType != null)
              LumiChip(
                label: context.t('Suggested: {{type}}', {
                  'type': context.t(
                    paperTypeLabels[item.suggestedPaperType] ??
                        item.suggestedPaperType!,
                  ),
                }),
                tone: LumiChipTone.primary,
              ),
            LumiChip(
              label: context.t(
                readinessLabels[item.readiness] ?? item.readiness,
              ),
              tone: readinessTone,
            ),
            for (final topic in item.matchedTopics) LumiChip(label: topic),
          ],
        ),
        if (item.readinessNote.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            item.readinessNote,
            style: theme.textTheme.bodySmall?.copyWith(
              color: lumi.foregroundSecondary,
            ),
          ),
        ],
      ],
    );
  }
}
