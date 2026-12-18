import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Probability as a whole percent, kept inside 1-99 so the model never claims
/// certainty (same rule as the web).
String formatForecastProbability(double probability) =>
    '${(probability * 100).round().clamp(1, 99)}%';

String formatForecastChange(double pct) =>
    '${pct.round() > 0 ? '+' : ''}${pct.round()}%';

String forecastOutlookLabel(TrendForecastOutlook outlook) => switch (outlook) {
  TrendForecastOutlook.likely => tk('Likely'),
  TrendForecastOutlook.possible => tk('Possible'),
  TrendForecastOutlook.unlikely => tk('Unlikely'),
};

/// "Likely · 74%" with an icon, so the meaning never depends on colour.
class ForecastOutlookPill extends StatelessWidget {
  const ForecastOutlookPill({required this.topic, super.key});

  final TrendForecastTopic topic;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    final (color, icon) = switch (topic.outlook) {
      TrendForecastOutlook.likely => (lumi.success, LucideIcons.trendingUp),
      TrendForecastOutlook.possible => (lumi.warning, LucideIcons.moveUpRight),
      TrendForecastOutlook.unlikely => (lumi.muted, LucideIcons.moveRight),
    };
    return Container(
      padding: const EdgeInsets.fromLTRB(8, 3, 10, 3),
      decoration: BoxDecoration(
        color: Color.alphaBlend(color.withValues(alpha: 0.1), lumi.surface),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 16, color: color),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              '${context.t(forecastOutlookLabel(topic.outlook))} · ${formatForecastProbability(topic.probability)}',
              style: Theme.of(
                context,
              ).textTheme.labelMedium?.copyWith(color: lumi.foreground),
            ),
          ),
        ],
      ),
    );
  }
}

/// One forecast topic: name, outlook with its probability, and the change of
/// the first half of the year. With [showRank], its place in all of IT.
class ForecastTopicRow extends StatelessWidget {
  const ForecastTopicRow({
    required this.topic,
    required this.onTap,
    this.showRank = false,
    super.key,
  });

  final TrendForecastTopic topic;
  final VoidCallback onTap;
  final bool showRank;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final change = topic.firstHalfChangePct;
    final sub = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(16, 12, 12, 12),
        child: Row(
          children: [
            if (showRank) ...[
              Container(
                constraints: const BoxConstraints(minWidth: 32, minHeight: 28),
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                decoration: BoxDecoration(
                  color: lumi.surfaceMuted,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  '${topic.rank}',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.labelLarge?.copyWith(
                    color: lumi.foregroundSecondary,
                  ),
                ),
              ),
              const SizedBox(width: 12),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    topic.topicName,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium,
                  ),
                  if (showRank && topic.subfieldName != null)
                    Text(topic.subfieldName!, style: sub),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      ForecastOutlookPill(topic: topic),
                      if (change != null)
                        Text(
                          context.t('First half {{change}}', {
                            'change': formatForecastChange(change),
                          }),
                          style: sub,
                        ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(width: 4),
            Icon(LucideIcons.chevronRight, size: 20, color: lumi.muted),
          ],
        ),
      ),
    );
  }
}

/// A titled list of short paragraphs written by the AI; nothing when empty.
class ForecastTextList extends StatelessWidget {
  const ForecastTextList({required this.title, required this.items, super.key});

  final String title;
  final List<String> items;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) return const SizedBox.shrink();
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: theme.textTheme.titleSmall),
          for (final item in items)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('•  ', style: theme.textTheme.bodyMedium),
                  Expanded(
                    child: Text(item, style: theme.textTheme.bodyMedium),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
