import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/theme/lumi_tints.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_mobile/features/credits/presentation/top_up_sheet.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// The balance, the totals and the top-up button.
class CreditSummaryCard extends StatelessWidget {
  const CreditSummaryCard({
    required this.summary,
    required this.busy,
    required this.onTopUp,
    super.key,
  });
  final CreditSummary summary;
  final bool busy;
  final VoidCallback onTopUp;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tints = context.tints;
    // The balance is the screen's one highlight: the brand card (B+).
    final muted = theme.textTheme.bodySmall?.copyWith(color: tints.onHeroSoft);
    Widget metric(String label, int value) => Expanded(
      child: MergeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              formatNumber(value),
              style: theme.textTheme.titleMedium?.copyWith(
                color: tints.onHero,
                fontWeight: FontWeight.w700,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            Text(context.t(label), style: muted),
          ],
        ),
      ),
    );
    return LumiFeatureCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(context.t('Available balance'), style: muted),
          const SizedBox(height: 4),
          Text.rich(
            TextSpan(
              text: formatNumber(summary.balance),
              children: [
                TextSpan(
                  text: ' ${context.t('credits')}',
                  style: theme.textTheme.titleMedium?.copyWith(
                    color: tints.onHeroSoft,
                  ),
                ),
              ],
            ),
            style: theme.textTheme.displaySmall?.copyWith(
              color: tints.onHero,
              fontWeight: FontWeight.w800,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              metric(tk('Credits spent'), summary.spent),
              const SizedBox(width: 12),
              metric(tk('Purchased credits'), summary.purchased),
              const SizedBox(width: 12),
              metric(tk('Rewards & refunds'), summary.rewardsAndRefunds),
            ],
          ),
          const SizedBox(height: 18),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              // White on the brand card, the action in the brand colour.
              style: FilledButton.styleFrom(
                backgroundColor: tints.onHero,
                foregroundColor: tints.hero,
                disabledBackgroundColor: tints.onHeroSoft,
                disabledForegroundColor: tints.hero,
                shape: const StadiumBorder(),
              ),
              onPressed: busy ? null : onTopUp,
              icon: busy
                  ? SizedBox.square(
                      dimension: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: tints.hero,
                      ),
                    )
                  : const Icon(LucideIcons.plus, size: 18),
              label: Text(context.t('Top up credits')),
            ),
          ),
        ],
      ),
    );
  }
}

/// One ledger row.
class CreditTransactionRow extends StatelessWidget {
  const CreditTransactionRow({required this.transaction, super.key});
  final CreditTransaction transaction;

  @override
  Widget build(BuildContext context) {
    final t = transaction;
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final (icon, color) = switch (t.type) {
      'charge' => (LucideIcons.arrowUpRight, lumi.error),
      'refund' => (LucideIcons.undo2, lumi.primary),
      _ => (LucideIcons.arrowDownLeft, lumi.success),
    };
    final when = t.createdAt;
    final amountColor = t.isCharge ? lumi.error : lumi.success;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(icon, size: 18, color: color),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.t(creditActionLabels[t.action] ?? t.action),
                  style: theme.textTheme.bodyLarge,
                ),
                if (when != null)
                  Text(_dateTime(when, context.appLocale), style: muted),
                if (t.refunded) ...[
                  const SizedBox(height: 4),
                  LumiChip(label: context.t('Refunded')),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                // A real minus sign, as the web.
                '${t.isCharge ? '−' : '+'}${formatNumber(t.amount)}',
                style: theme.textTheme.titleSmall?.copyWith(
                  color: amountColor,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
              if (t.balanceAfter != null)
                Text(
                  '${context.t('Balance:')} ${formatNumber(t.balanceAfter!)}',
                  style: muted,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The top-up history. One action runs at a time ([busyOrder]).
class CreditTopUps extends StatelessWidget {
  const CreditTopUps({
    required this.orders,
    required this.error,
    required this.loading,
    required this.busyOrder,
    required this.onRetry,
    required this.onPay,
    required this.onAction,
    super.key,
  });

  /// Null until loaded.
  final List<TopUpOrder>? orders;
  final Object? error;
  final bool loading;
  final int? busyOrder;
  final VoidCallback onRetry;
  final ValueChanged<TopUpOrder> onPay;
  final void Function(TopUpOrder order, {required bool cancel}) onAction;

  @override
  Widget build(BuildContext context) {
    final orders = this.orders;
    if (orders == null) {
      if (error == null) return const LumiSkeleton(rows: 3, height: 64);
      return LumiErrorState(
        message: context.t(
          'Top-up history could not be loaded. Please try again.',
        ),
        retrying: loading,
        onRetry: onRetry,
      );
    }
    if (orders.isEmpty) {
      return LumiEmptyState(
        icon: LucideIcons.coins,
        title: context.t('No top-ups yet'),
        message: context.t('Your PayOS payment orders will appear here.'),
      );
    }
    return Column(
      children: [
        if (error case final error?)
          LumiErrorState(
            inline: true,
            message: context.t(failureMessageKey(error)),
            onRetry: onRetry,
          ),
        LumiCard(
          padding: EdgeInsets.zero,
          child: Column(
            children: [
              for (final (i, order) in orders.indexed) ...[
                if (i > 0) Divider(height: 1, color: context.lumi.line),
                _OrderRow(
                  order: order,
                  busy: busyOrder == order.orderCode,
                  enabled: busyOrder == null,
                  onPay: () => onPay(order),
                  onCheck: () => onAction(order, cancel: false),
                  onCancel: () => onAction(order, cancel: true),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// One PayOS order (web top-up history row): what was paid for, its status
/// and, while pending, its actions.
class _OrderRow extends StatelessWidget {
  const _OrderRow({
    required this.order,
    required this.busy,
    required this.enabled,
    required this.onPay,
    required this.onCheck,
    required this.onCancel,
  });
  final TopUpOrder order;
  final bool busy;

  /// False while any order's action runs.
  final bool enabled;
  final VoidCallback onPay;
  final VoidCallback onCheck;
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final (label, tone, icon) = switch (order.status) {
      'paid' => (tk('Paid'), LumiChipTone.success, LucideIcons.check),
      'cancelled' => (tk('Cancelled'), LumiChipTone.neutral, LucideIcons.x),
      'expired' => (
        tk('Expired'),
        LumiChipTone.neutral,
        LucideIcons.clockAlert,
      ),
      _ => (tk('Pending'), LumiChipTone.warning, LucideIcons.clock),
    };
    final when = order.createdAt;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.t('PayOS top-up'),
                      style: theme.textTheme.bodyLarge,
                    ),
                    Text('#${order.orderCode}', style: muted),
                    if (when != null)
                      Text(_dateTime(when, context.appLocale), style: muted),
                    const SizedBox(height: 6),
                    LumiChip(label: context.t(label), tone: tone, icon: icon),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    formatVnd(order.amountVnd),
                    style: theme.textTheme.titleSmall?.copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                  Text(
                    '${order.status == 'paid' ? '+' : ''}${formatNumber(order.credits)} ${context.t('credits')}',
                    // Green only once the credits were really added.
                    style: order.status == 'paid'
                        ? muted?.copyWith(color: lumi.success)
                        : muted,
                  ),
                ],
              ),
            ],
          ),
          if (order.isPending) ...[
            const SizedBox(height: 8),
            if (order.isPayable) ...[
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: enabled ? onPay : null,
                  child: Text(context.t('Continue payment')),
                ),
              ),
              const SizedBox(height: 8),
            ],
            Wrap(
              spacing: 8,
              children: [
                OutlinedButton(
                  onPressed: enabled ? onCheck : null,
                  child: busy
                      ? const SizedBox.square(
                          dimension: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Text(context.t('Check status')),
                ),
                TextButton(
                  onPressed: enabled ? onCancel : null,
                  child: Text(context.t('Cancel payment')),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

String _dateTime(DateTime time, AppLocale locale) {
  final local = time.toLocal();
  String two(int v) => v.toString().padLeft(2, '0');
  return '${formatShortDate(local, locale)} ${two(local.hour)}:${two(local.minute)}';
}
