import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/features/trends/components/forecast_topic_row.dart';
import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';

/// The AI summary of the whole forecast and how the subfields compare. It is
/// about all of IT, so it folds away when the list holds the reader's fields.
class ForecastOverview extends StatelessWidget {
  const ForecastOverview({
    required this.forecast,
    required this.collapsed,
    super.key,
  });

  final TrendForecast forecast;
  final bool collapsed;

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    final body = _OverviewBody(forecast: forecast);
    if (!collapsed) {
      return LumiCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(context.t('Overall picture'), style: type.titleMedium),
            const SizedBox(height: 8),
            body,
          ],
        ),
      );
    }
    return LumiCard(
      padding: EdgeInsets.zero,
      child: ExpansionTile(
        shape: const Border(),
        title: Text(context.t('The whole IT field'), style: type.titleMedium),
        subtitle: Text(
          context.t(
            'AI summary and growth by subfield. Not specific to your fields.',
          ),
          style: type.bodySmall?.copyWith(
            color: context.lumi.foregroundSecondary,
          ),
        ),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        children: [body],
      ),
    );
  }
}

class _OverviewBody extends StatelessWidget {
  const _OverviewBody({required this.forecast});

  final TrendForecast forecast;

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    final lumi = context.lumi;
    final summary = forecast.summary;
    final secondary = type.bodySmall?.copyWith(color: lumi.foregroundSecondary);
    final names = {
      ...forecast.summaryTopicNames,
      for (final t in forecast.topics) t.topicId: t.topicName,
    };
    final subfields = [
      for (final f in forecast.subfields)
        if (!f.small) f,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (summary == null)
          Text(
            context.t('No AI synthesis for this forecast yet'),
            style: secondary,
          )
        else ...[
          Text(summary.headline, style: type.titleSmall),
          const SizedBox(height: 6),
          Text(summary.summary, style: type.bodyMedium),
          if (summary.themes.isNotEmpty) ...[
            const SizedBox(height: 16),
            Text(context.t('Main themes'), style: type.titleSmall),
            for (final item in summary.themes)
              Padding(
                padding: const EdgeInsets.only(top: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(item.title, style: type.titleSmall),
                    const SizedBox(height: 2),
                    Text(item.text, style: type.bodyMedium),
                    // An id the API gave no name for is left out: it says
                    // nothing to a reader.
                    if (item.topicIds.any(names.containsKey))
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(
                          [
                            for (final id in item.topicIds)
                              if (names.containsKey(id)) names[id],
                          ].join(' · '),
                          style: secondary,
                        ),
                      ),
                  ],
                ),
              ),
          ],
          ForecastTextList(
            title: context.t('Outlook by subfield'),
            items: [
              for (final o in summary.subfieldOutlook) '${o.name}: ${o.text}',
            ],
          ),
          ForecastTextList(
            title: context.t('Suggestions'),
            items: summary.suggestions,
          ),
          ForecastTextList(
            title: context.t('Cautions'),
            items: summary.cautions,
          ),
        ],
        if (subfields.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(context.t('By subfield'), style: type.titleSmall),
          const SizedBox(height: 2),
          Text(
            context.t(
              'Above ×1: more topics likely to grow fast than the IT average.',
            ),
            style: secondary,
          ),
          for (final f in subfields)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(f.name, style: type.bodyMedium),
                        Text(
                          context.t('{{likely}} of {{topics}} topics likely', {
                            'likely': f.likely,
                            'topics': f.topics,
                          }),
                          style: secondary,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),
                  Text(
                    '×${f.lift.toStringAsFixed(2)}',
                    style: type.titleSmall?.copyWith(
                      color: f.lift > 1
                          ? lumi.success
                          : lumi.foregroundSecondary,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ],
    );
  }
}
