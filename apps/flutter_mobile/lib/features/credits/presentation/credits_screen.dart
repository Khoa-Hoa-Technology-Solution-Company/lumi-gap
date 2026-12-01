import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// "Credits & Usage" (web Settings → Credits): the balance, totals and the
/// ledger with the web filters. Topping up is a PayOS payment and opens the
/// web page; the usage chart and top-up orders stay there too.
class CreditsScreen extends ConsumerStatefulWidget {
  const CreditsScreen({super.key});

  @override
  ConsumerState<CreditsScreen> createState() => _CreditsScreenState();
}

class _CreditsScreenState extends ConsumerState<CreditsScreen> {
  CreditFilter _filter = CreditFilter.all;
  final List<CreditTransaction> _items = [];
  final Set<String> _ids = {};
  int _page = 0;
  bool _hasMore = true;
  bool _loading = false;
  Object? _error;

  /// Bumped on every reload: a page for an older filter is dropped.
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    unawaited(_load(reset: true));
  }

  Future<void> _load({bool reset = false}) async {
    if (reset) {
      _generation++;
      _items.clear();
      _ids.clear();
      _page = 0;
      _hasMore = true;
      _loading = false;
    }
    if (_loading || !_hasMore) return;
    final generation = _generation;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(creditsApiProvider)
          .transactions(_filter, _page + 1);
      if (!mounted || generation != _generation) return;
      setState(() {
        for (final t in page.items) {
          if (_ids.add(t.id)) _items.add(t);
        }
        _page = page.page;
        _hasMore = page.hasMore && page.items.isNotEmpty;
        _loading = false;
      });
    } on Object catch (e) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  Future<void> _refresh() async {
    ref.invalidate(creditSummaryProvider);
    await _load(reset: true);
  }

  void _setFilter(CreditFilter filter) {
    if (filter == _filter) return;
    setState(() => _filter = filter);
    unawaited(_load(reset: true));
  }

  bool _onScroll(ScrollNotification n) {
    if (n.metrics.extentAfter <= 600 &&
        _error == null &&
        !_loading &&
        _hasMore) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(_load());
      });
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final summary = ref.watch(creditSummaryProvider);
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );

    return Scaffold(
      appBar: AppBar(title: Text(context.t('Credits & Usage'))),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: NotificationListener<ScrollNotification>(
          onNotification: _onScroll,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
            children: [
              switch (summary) {
                AsyncValue(:final value?) => _SummaryCard(summary: value),
                AsyncValue(hasError: true) => LumiErrorState(
                  inline: true,
                  retrying: summary.isLoading,
                  onRetry: () => ref.invalidate(creditSummaryProvider),
                ),
                _ => const LumiSkeleton(rows: 1, height: 168),
              },
              const SizedBox(height: 12),
              Text(
                context.t(
                  'AI credits pay for platform AI operations and PDF downloads. They are separate from community reward points and verified academic contributions.',
                ),
                style: muted,
              ),
              const SizedBox(height: 24),
              LumiSectionHeader(title: context.t('Credit activity')),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final filter in CreditFilter.values)
                    ChoiceChip(
                      label: Text(context.t(creditFilterLabel(filter))),
                      selected: _filter == filter,
                      onSelected: (_) => _setFilter(filter),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              if (_items.isEmpty && _error != null)
                LumiErrorState(
                  message: context.t(
                    'Credit history could not be loaded. Please try again.',
                  ),
                  retrying: _loading,
                  onRetry: () => unawaited(_load(reset: true)),
                )
              else if (_items.isEmpty && !_hasMore)
                LumiEmptyState(
                  icon: Icons.toll_outlined,
                  title: context.t('No credit transactions yet'),
                  message: context.t(
                    'Charges, refunds, top-ups, and rewards will appear here.',
                  ),
                )
              else if (_items.isEmpty)
                const LumiSkeleton(rows: 4, height: 64)
              else ...[
                LumiCard(
                  padding: EdgeInsets.zero,
                  child: Column(
                    children: [
                      for (final (i, t) in _items.indexed) ...[
                        if (i > 0) Divider(height: 1, color: lumi.line),
                        _TransactionRow(transaction: t),
                      ],
                    ],
                  ),
                ),
                if (_error != null)
                  LumiErrorState(
                    inline: true,
                    message: context.t(failureMessageKey(_error!)),
                    onRetry: () => unawaited(_load()),
                  )
                else if (_loading)
                  const Padding(
                    padding: EdgeInsets.all(16),
                    child: Center(child: CircularProgressIndicator()),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _SummaryCard extends ConsumerWidget {
  const _SummaryCard({required this.summary});
  final CreditSummary summary;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    Widget metric(String label, int value) => Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            formatNumber(value),
            style: theme.textTheme.titleMedium?.copyWith(
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
          Text(context.t(label), style: muted),
        ],
      ),
    );
    return LumiCard(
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
                    color: lumi.foregroundSecondary,
                  ),
                ),
              ],
            ),
            style: theme.textTheme.headlineMedium?.copyWith(
              fontWeight: FontWeight.w700,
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
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: () =>
                  unawaited(openWebPage(context, ref, '/settings/credits')),
              icon: const Icon(Icons.open_in_new, size: 18),
              label: Text(context.t('Top up credits')),
            ),
          ),
        ],
      ),
    );
  }
}

class _TransactionRow extends StatelessWidget {
  const _TransactionRow({required this.transaction});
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
      'charge' => (Icons.north_east, lumi.error),
      'refund' => (Icons.undo, lumi.primary),
      _ => (Icons.south_west, lumi.success),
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

String _dateTime(DateTime time, AppLocale locale) {
  final local = time.toLocal();
  String two(int v) => v.toString().padLeft(2, '0');
  return '${formatShortDate(local, locale)} ${two(local.hour)}:${two(local.minute)}';
}
