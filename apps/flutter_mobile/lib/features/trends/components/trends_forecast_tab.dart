import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/core/widgets/app_alert.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_list_row.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/trends/components/forecast_overview.dart';
import 'package:flutter_mobile/features/trends/components/forecast_topic_row.dart';
import 'package:flutter_mobile/features/trends/components/forecast_topic_sheet.dart';
import 'package:flutter_mobile/features/trends/components/trends_field_chips.dart';
import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';
import 'package:flutter_mobile/features/trends/data/trend_personal_scope.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Forecast: which topics may grow fastest. For the reader's own fields it
/// opens with the strongest topics of each field, so that a fast field such
/// as AI does not hide the others, and keeps what is about all of IT last.
class TrendsForecastTab extends ConsumerWidget {
  const TrendsForecastTab({
    required this.mine,
    required this.field,
    required this.onFieldChanged,
    required this.onExplainTopic,
    required this.onOpenEmerging,
    super.key,
  });

  final bool mine;

  /// The one field listed; empty = all of them.
  final String field;
  final ValueChanged<String> onFieldChanged;
  final ValueChanged<String> onExplainTopic;
  final VoidCallback onOpenEmerging;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = trendForecastProvider((
      lang: context.appLocale == AppLocale.vi ? 'vi' : 'en',
      mine: mine,
      field: field,
    ));
    final query = ref.watch(provider);
    final scope = ref.watch(trendPersonalScopeProvider).value;
    return query.when(
      loading: () =>
          const LumiPageSkeleton(leadHeight: 120, rows: 5, height: 88),
      error: (error, _) => LumiErrorState(
        message: context.t(failureMessageKey(error)),
        retrying: query.isLoading,
        onRetry: () => ref.invalidate(provider),
      ),
      data: (forecast) => RefreshIndicator(
        onRefresh: () {
          ref.invalidate(trendPersonalScopeProvider);
          return ref.refresh(provider.future);
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(0, 16, 0, 32),
          children: [
            TrendsScopeNote(scope: scope, mine: mine),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: forecast == null
                  ? LumiEmptyState(
                      icon: LucideIcons.chartLine,
                      message: context.t('No forecast has been run yet.'),
                      compact: true,
                    )
                  : _ForecastContent(
                      // Another list starts folded again.
                      key: ValueKey((mine, field)),
                      forecast: forecast,
                      onFieldChanged: onFieldChanged,
                      onExplainTopic: onExplainTopic,
                    ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
              child: LumiRowGroup(
                children: [
                  LumiListRow(
                    icon: LucideIcons.tags,
                    title: context.t('Emerging keywords'),
                    subtitle: context.t(
                      'New keywords growing fast in all of IT',
                    ),
                    onTap: onOpenEmerging,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ForecastContent extends StatefulWidget {
  const _ForecastContent({
    required this.forecast,
    required this.onFieldChanged,
    required this.onExplainTopic,
    super.key,
  });

  final TrendForecast forecast;
  final ValueChanged<String> onFieldChanged;
  final ValueChanged<String> onExplainTopic;

  @override
  State<_ForecastContent> createState() => _ForecastContentState();
}

class _ForecastContentState extends State<_ForecastContent> {
  static const _firstTopics = 10;
  bool _showAll = false;

  void _open(TrendForecastTopic topic) => unawaited(
    showForecastTopicSheet(
      context,
      topic: topic,
      onExplain: widget.onExplainTopic,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final f = widget.forecast;
    final ranked = f.ranked;
    final shown = _showAll ? ranked : ranked.take(_firstTopics).toList();
    final flagged = f.flaggedTopics;
    // One field on its own is the ranked list below: no need to repeat it.
    final highlights =
        f.mine &&
            f.highlights.length > 1 &&
            f.highlights.any((h) => h.topics.isNotEmpty)
        ? f.highlights
        : const <ForecastHighlight>[];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Notice(forecast: f),
        if (highlights.isNotEmpty) ...[
          const SizedBox(height: 16),
          LumiSectionHeader(
            title: context.t('Highlights in your fields'),
            caption: context.t(
              'Up to 3 topics per field with the best chance of fast growth. A topic shared by several fields is listed under one of them.',
            ),
          ),
          for (final h in highlights) ...[
            _HighlightCard(
              highlight: h,
              onOpen: _open,
              onOnlyField: () => widget.onFieldChanged(h.field),
            ),
            const SizedBox(height: 12),
          ],
        ],
        if (!f.mine) ...[
          const SizedBox(height: 16),
          ForecastOverview(forecast: f, collapsed: false),
        ],
        const SizedBox(height: 8),
        LumiSectionHeader(
          title: context.t('Forecast ranking'),
          caption: context.t(
            'Numbers are ranks in all of IT. Several topics can share the same probability.',
          ),
        ),
        if (ranked.isEmpty)
          LumiEmptyState(
            icon: LucideIcons.chartLine,
            message: f.mine
                ? context.t('The latest forecast has no topics in your fields.')
                : context.t('No forecast has been run yet.'),
            compact: true,
          )
        else ...[
          LumiRowGroup(
            children: [
              for (final t in shown)
                ForecastTopicRow(
                  topic: t,
                  showRank: true,
                  onTap: () => _open(t),
                ),
            ],
          ),
          if (ranked.length > _firstTopics)
            TextButton(
              onPressed: () => setState(() => _showAll = !_showAll),
              child: Text(
                _showAll
                    ? context.t('Show less')
                    : context.t('Show all {{count}} topics', {
                        'count': ranked.length,
                      }),
              ),
            ),
        ],
        const SizedBox(height: 16),
        _TrackRecord(forecast: f),
        if (flagged.isNotEmpty) ...[
          const SizedBox(height: 12),
          _Flagged(topics: flagged),
        ],
        if (f.mine) ...[
          const SizedBox(height: 12),
          ForecastOverview(forecast: f, collapsed: true),
        ],
      ],
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.forecast});

  final TrendForecast forecast;

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    final day = DateFormat.yMMMd(context.intlLocale);
    final cutoff = forecast.dataCutoff;
    final made = forecast.generatedAt;
    return AppAlert(
      tone: AppAlertTone.warning,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            context.t('Statistical forecast. Actual outcomes may differ.'),
            style: type.titleSmall,
          ),
          const SizedBox(height: 4),
          Text(forecast.question, style: type.bodySmall),
          const SizedBox(height: 4),
          Text(
            [
              if (cutoff != null)
                // A calendar day, not a moment: no time zone conversion.
                context.t('Data up to {{date}}', {
                  'date': day.format(cutoff),
                }),
              if (made != null)
                context.t('Generated on {{date}}', {
                  'date': day.format(made.toLocal()),
                }),
            ].join(' · '),
            style: type.bodySmall,
          ),
        ],
      ),
    );
  }
}

class _HighlightCard extends StatelessWidget {
  const _HighlightCard({
    required this.highlight,
    required this.onOpen,
    required this.onOnlyField,
  });

  final ForecastHighlight highlight;
  final ValueChanged<TrendForecastTopic> onOpen;
  final VoidCallback onOnlyField;

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    return LumiCard(
      padding: const EdgeInsets.only(top: 12, bottom: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Semantics(
              header: true,
              child: Text(
                highlight.field,
                style: type.titleMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
            ),
          ),
          if (highlight.topics.isEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: Text(
                context.t('The latest forecast has no topics in this field.'),
                style: type.bodyMedium?.copyWith(
                  color: context.lumi.foregroundSecondary,
                ),
              ),
            )
          else ...[
            for (final t in highlight.topics)
              ForecastTopicRow(topic: t, onTap: () => onOpen(t)),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: TextButton(
                  onPressed: onOnlyField,
                  child: Text(
                    context.t('View this field'),
                    semanticsLabel: context.t('View only {{field}}', {
                      'field': highlight.field,
                    }),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TrackRecord extends StatelessWidget {
  const _TrackRecord({required this.forecast});

  final TrendForecast forecast;

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    if (forecast.trackK == 0) return const SizedBox.shrink();
    return LumiCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(context.t('Model reliability'), style: type.titleMedium),
          const SizedBox(height: 6),
          Text(
            context.t(
              'In past years, {{p}}% of the top {{k}} topics the model selected grew fast, compared with {{b}}% for a random pick.',
              {
                'p': (forecast.precisionAtK * 100).round(),
                'k': forecast.trackK,
                'b': (forecast.baseRate * 100).round(),
              },
            ),
            style: type.bodyMedium,
          ),
        ],
      ),
    );
  }
}

/// Topics with a sudden jump: likely a re-classification, so not ranked.
class _Flagged extends StatelessWidget {
  const _Flagged({required this.topics});

  final List<TrendForecastTopic> topics;

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    final secondary = type.bodySmall?.copyWith(
      color: context.lumi.foregroundSecondary,
    );
    return LumiCard(
      padding: EdgeInsets.zero,
      child: ExpansionTile(
        shape: const Border(),
        title: Text(
          context.t('Unusual jump, needs checking'),
          style: type.titleMedium,
        ),
        subtitle: Text(
          context.t(
            'OpenAlex may have reassigned papers. These topics are excluded from the ranking.',
          ),
          style: secondary,
        ),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final t in topics)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(t.topicName, style: type.bodyMedium),
                  Text(
                    [
                      if (t.firstHalfChangePct case final change?)
                        context.t('First half {{change}}', {
                          'change': formatForecastChange(change),
                        }),
                      '${context.t('Papers last year')}: ${formatNumber(t.signalValue('papersLastYear') ?? 0)}',
                    ].join(' · '),
                    style: secondary,
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
