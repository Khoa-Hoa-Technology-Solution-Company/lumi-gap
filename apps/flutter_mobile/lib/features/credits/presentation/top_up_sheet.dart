import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// "Top up with PayOS" (web top-up dialog): the four amounts, what each buys,
/// and that credits cannot be cashed out. The chosen amount in VND, or null
/// when dismissed.
Future<int?> showTopUpSheet(BuildContext context) => showModalBottomSheet<int>(
  // Over the bottom navigation bar, dimming it too.
  useRootNavigator: true,
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  builder: (_) => const _TopUpSheet(),
);

/// "20.000 ₫": the Vietnamese grouping the web uses for VND.
String formatVnd(int amount) =>
    '${formatNumber(amount).replaceAll(',', '.')} ₫';

class _TopUpSheet extends StatefulWidget {
  const _TopUpSheet();

  @override
  State<_TopUpSheet> createState() => _TopUpSheetState();
}

class _TopUpSheetState extends State<_TopUpSheet> {
  /// The web's default choice.
  int _amount = 20000;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              context.t('Top up with PayOS'),
              style: theme.textTheme.titleLarge,
            ),
            const SizedBox(height: 4),
            Text(
              context.t('100 VND = 1 credit. Minimum top-up is 10,000 VND.'),
              style: muted,
            ),
            const SizedBox(height: 16),
            RadioGroup<int>(
              groupValue: _amount,
              onChanged: (v) {
                if (v != null) setState(() => _amount = v);
              },
              child: Column(
                children: [
                  for (final amount in topUpAmountsVnd)
                    RadioListTile<int>(
                      value: amount,
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        formatVnd(amount),
                        style: const TextStyle(
                          fontFeatures: [FontFeature.tabularFigures()],
                        ),
                      ),
                      subtitle: Text(
                        '${formatNumber(amount ~/ creditPriceVnd)} ${context.t('credits')}',
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 8),
            Text(
              context.t(
                'LumiGap credits are used for platform features and cannot be withdrawn or converted back to cash.',
              ),
              style: muted,
            ),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: () => Navigator.pop(context, _amount),
              icon: const Icon(LucideIcons.lock, size: 18),
              label: Text(context.t('Continue to secure payment')),
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: Text(context.t('Cancel')),
            ),
          ],
        ),
      ),
    );
  }
}
