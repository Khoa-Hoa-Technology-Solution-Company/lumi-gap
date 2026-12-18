import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/features/trends/components/forecast_topic_row.dart';
import 'package:flutter_mobile/features/trends/data/trend_forecast.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// The AI explanation of a forecast topic. A run explains its top topics
/// only; for the others the reader asks for it here.
class ForecastExplanation extends ConsumerStatefulWidget {
  const ForecastExplanation({
    required this.runId,
    required this.topic,
    super.key,
  });

  final String runId;
  final TrendForecastTopic topic;

  @override
  ConsumerState<ForecastExplanation> createState() =>
      _ForecastExplanationState();
}

class _ForecastExplanationState extends ConsumerState<ForecastExplanation> {
  late TrendForecastExplanation? _explanation = widget.topic.explanation;
  bool _writing = false;
  String? _error;

  Future<void> _explain() async {
    setState(() {
      _writing = true;
      _error = null;
    });
    // Taken now: the sheet may be closed before the answer comes.
    final container = ProviderScope.containerOf(context, listen: false);
    try {
      final explanation = await ref.read(explainForecastTopicProvider)(
        runId: widget.runId,
        topicId: widget.topic.topicId,
        lang: context.appLocale == AppLocale.vi ? 'vi' : 'en',
      );
      // The list behind the sheet now has an explanation for this topic.
      container.invalidate(trendForecastProvider);
      if (mounted) setState(() => _explanation = explanation);
    } on Object catch (e) {
      if (mounted) setState(() => _error = failureMessageKey(e));
    } finally {
      if (mounted) setState(() => _writing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final type = Theme.of(context).textTheme;
    final lumi = context.lumi;
    final e = _explanation;
    if (e != null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(e.summary, style: type.bodyMedium),
          ForecastTextList(title: context.t('Reasons'), items: e.reasons),
          ForecastTextList(
            title: context.t('Possible drivers (unverified hypotheses)'),
            items: e.drivers,
          ),
          ForecastTextList(
            title: context.t('Suggestions'),
            items: e.suggestions,
          ),
          ForecastTextList(title: context.t('Cautions'), items: e.cautions),
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          liveRegion: true,
          child: Text(
            _error != null
                ? context.t(_error!)
                : context.t(
                    _writing
                        ? 'Writing the explanation. This can take about 10 seconds.'
                        : 'No AI explanation for this topic yet',
                  ),
            style: type.bodySmall?.copyWith(
              color: _error != null ? lumi.error : lumi.foregroundSecondary,
            ),
          ),
        ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: _writing ? null : _explain,
          icon: _writing
              ? const SizedBox.square(
                  dimension: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(LucideIcons.messageSquareText, size: 18),
          label: Text(context.t('Explain this forecast with AI')),
        ),
      ],
    );
  }
}
