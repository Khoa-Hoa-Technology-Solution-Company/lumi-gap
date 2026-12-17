import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/features/trends/components/forecast_explanation.dart';
import 'package:flutter_mobile/features/trends/components/forecast_topic_row.dart';
import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// One forecast topic: the signals that moved it most, the AI explanation,
/// and what to do with it.
///
/// The router is taken before the sheet opens: actions close the sheet
/// first, and its own context is gone by the time they navigate.
Future<void> showForecastTopicSheet(
  BuildContext context, {
  required String runId,
  required TrendForecastTopic topic,
}) {
  final router = GoRouter.maybeOf(context);
  return showModalBottomSheet<void>(
    // Over the bottom navigation bar, dimming it too.
    useRootNavigator: true,
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (sheetContext) {
      void closeThen(VoidCallback action) {
        Navigator.pop(sheetContext);
        action();
      }

      final q = Uri.encodeComponent(topic.topicName);
      return _ForecastTopicSheet(
        runId: runId,
        topic: topic,
        onSearch: () =>
            closeThen(() => unawaited(router?.push('/search?q=$q'))),
        onReport: () =>
            closeThen(() => unawaited(router?.push('/reports?topic=$q'))),
      );
    },
  );
}

/// The name and value of one model input: "Share change, first half: +44%".
String forecastSignalText(
  BuildContext context,
  TrendForecastTopic topic,
  String signal,
) {
  final value = topic.signals[signal];
  final (label, shown) = switch (signal) {
    'papersLastYear' => (
      tk('Papers last year'),
      formatNumber(value is num ? value : 0),
    ),
    'acceleration' => (
      tk('Acceleration'),
      context.t(switch (value) {
        'faster' => tk('faster'),
        'slower' => tk('slower'),
        _ => tk('unchanged'),
      }),
    ),
    _ => (
      switch (signal) {
        'firstHalfShareChangePct' => tk('Share change, first half'),
        'lastYearShareChangePct' => tk('Share change, last year'),
        'longTrendPctPerYear' => tk('Long-term trend per year'),
        'neighborShareChangePct' => tk('Neighbouring topics change'),
        _ => tk('Secondary attention change'),
      },
      formatForecastChange(value is num ? value.toDouble() : 0),
    ),
  };
  return '${context.t(label)}: $shown';
}

class _ForecastTopicSheet extends StatelessWidget {
  const _ForecastTopicSheet({
    required this.runId,
    required this.topic,
    required this.onSearch,
    required this.onReport,
  });

  final String runId;
  final TrendForecastTopic topic;
  final VoidCallback onSearch;
  final VoidCallback onReport;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final sub = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(topic.topicName, style: theme.textTheme.titleLarge),
          if (topic.subfieldName != null) ...[
            const SizedBox(height: 4),
            Text(topic.subfieldName!, style: sub),
          ],
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              ForecastOutlookPill(topic: topic),
              Text(
                context.t('Rank {{rank}} in all of IT', {'rank': topic.rank}),
                style: sub,
              ),
            ],
          ),
          if (topic.strongest.isNotEmpty) ...[
            const SizedBox(height: 16),
            Text(
              context.t('Strongest signals'),
              style: theme.textTheme.titleSmall,
            ),
            for (final s in topic.strongest)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Row(
                  children: [
                    Icon(
                      s.up ? LucideIcons.arrowUp : LucideIcons.arrowDown,
                      size: 18,
                      color: s.up ? lumi.success : lumi.error,
                      semanticLabel: context.t(
                        s.up
                            ? 'Raises the forecast probability'
                            : 'Lowers the forecast probability',
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        forecastSignalText(context, topic, s.signal),
                        style: theme.textTheme.bodyMedium,
                      ),
                    ),
                  ],
                ),
              ),
          ],
          const SizedBox(height: 16),
          Text(context.t('AI explanation'), style: theme.textTheme.titleSmall),
          const SizedBox(height: 6),
          ForecastExplanation(runId: runId, topic: topic),
          const SizedBox(height: 24),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: onSearch,
                  icon: const Icon(LucideIcons.search, size: 18),
                  label: Text(context.t('Search papers')),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: FilledButton.icon(
                  onPressed: onReport,
                  icon: const Icon(LucideIcons.fileText, size: 18),
                  label: Text(context.t('Generate report')),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
