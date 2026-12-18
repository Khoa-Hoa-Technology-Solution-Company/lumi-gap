import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_controls.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_mobile/features/credits/presentation/credits_widgets.dart';
import 'package:flutter_mobile/features/credits/presentation/top_up_payment_screen.dart';
import 'package:flutter_mobile/features/credits/presentation/top_up_sheet.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

enum _CreditsView { activity, topUps }

/// "Credits & Usage" (web Settings → Credits): the balance, totals, the
/// ledger with the web filters and the top-up history. Topping up creates a
/// PayOS order here and pays it on [TopUpPaymentScreen]; the PayOS page opens
/// in a tab only when the order has no usable QR code. Pending orders come
/// from the server, so one left behind (screen closed, app killed while in a
/// banking app) can be continued and is checked again when the screen opens.
/// The usage chart stays on the web.
class CreditsScreen extends ConsumerStatefulWidget {
  const CreditsScreen({super.key});

  @override
  ConsumerState<CreditsScreen> createState() => _CreditsScreenState();
}

class _CreditsScreenState extends ConsumerState<CreditsScreen>
    with WidgetsBindingObserver {
  /// Orders asked about in one check: each is a PayOS call, and the server
  /// allows 20 a minute.
  static const _maxChecked = 5;

  _CreditsView _view = _CreditsView.activity;

  /// The latest top-up orders; null until loaded.
  List<TopUpOrder>? _orders;
  Object? _ordersError;
  bool _ordersLoading = false;

  /// Bumped on every orders request: an older answer is dropped.
  int _ordersGeneration = 0;

  /// The payment screen is open and does its own checking.
  bool _paying = false;

  /// An order whose PayOS page was opened from here and is not finished yet.
  int? _pendingOrder;

  /// The order whose "Check status" or "Cancel payment" is running.
  int? _busyOrder;

  /// Creating an order (not idempotent on the server: one at a time).
  bool _creatingOrder = false;
  bool _checkingOrders = false;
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
    WidgetsBinding.instance.addObserver(this);
    unawaited(_load(reset: true));
    unawaited(_openOrders());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Back from the payment tab (or from anywhere else): check the order.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed &&
        !_paying &&
        _pendingCodes.isNotEmpty) {
      unawaited(_checkPendingOrders(quiet: _pendingOrder == null));
    }
  }

  /// The order opened from here first, then the others still pending.
  List<int> get _pendingCodes => {
    ?_pendingOrder,
    for (final order in _orders ?? const <TopUpOrder>[])
      if (order.isPending) order.orderCode,
  }.take(_maxChecked).toList();

  /// On opening: an order may have been paid while this screen was closed.
  Future<void> _openOrders() async {
    await _loadOrders();
    if (mounted && _pendingCodes.isNotEmpty) {
      await _checkPendingOrders(quiet: true);
    }
  }

  Future<void> _loadOrders() async {
    final generation = ++_ordersGeneration;
    setState(() {
      _ordersLoading = true;
      _ordersError = null;
    });
    try {
      final orders = await ref.read(creditsApiProvider).orders();
      if (!mounted || generation != _ordersGeneration) return;
      setState(() {
        _orders = orders;
        _ordersLoading = false;
      });
    } on Object catch (e) {
      if (!mounted || generation != _ordersGeneration) return;
      setState(() {
        _ordersError = e;
        _ordersLoading = false;
      });
    }
  }

  Future<void> _topUp() async {
    if (_creatingOrder) return;
    final amount = await showTopUpSheet(context);
    if (amount == null || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _creatingOrder = true);
    try {
      final order = await ref.read(creditsApiProvider).createTopUp(amount);
      if (mounted) await _pay(order);
    } on Object catch (e) {
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            failureStatus(e) == 503
                ? context.t(
                    'The payment gateway is unavailable. Please try again later.',
                  )
                : context.t(failureMessageKey(e)),
          ),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _creatingOrder = false);
        // Also after a failure: the server may have created the order.
        unawaited(_loadOrders());
      }
    }
  }

  /// Pays [order] in the app, or on the PayOS page when it has no usable code.
  Future<void> _pay(TopUpOrder order) async {
    if (_paying) return;
    final transfer = order.transfer;
    if (transfer == null) {
      final messenger = ScaffoldMessenger.of(context);
      final couldNotOpen = context.t('Could not open the payment page.');
      final url = Uri.tryParse(order.checkoutUrl ?? '');
      _pendingOrder = order.orderCode;
      if (url == null || !await ref.read(urlOpenerProvider)(url)) {
        messenger.showSnackBar(SnackBar(content: Text(couldNotOpen)));
      }
      return;
    }
    _paying = true;
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        builder: (_) => TopUpPaymentScreen(order: order, transfer: transfer),
      ),
    );
    _paying = false;
    if (!mounted) return;
    // The order just left is at the top there, paid or waiting (as the web).
    setState(() => _view = _CreditsView.topUps);
    await _refresh();
  }

  /// What became of the pending orders. The server asks PayOS and adds the
  /// credits itself, never this screen: a still pending order is checked
  /// again on the next return. [quiet] only reports a payment that went
  /// through (the user did not just come back from paying).
  Future<void> _checkPendingOrders({bool quiet = false}) async {
    if (_checkingOrders) return;
    _checkingOrders = true;
    final messenger = ScaffoldMessenger.of(context);
    final texts = (
      paid: context.t('Top-up complete. Your balance has been updated.'),
      waiting: context.t(
        'Waiting for PayOS to confirm the payment. Your balance updates as soon as it does.',
      ),
      notPaid: context.t('The payment was not completed.'),
      failed: context.t('Unable to update the payment.'),
    );
    final api = ref.read(creditsApiProvider);
    final opened = _pendingOrder;
    final statuses = <int, String>{};
    var failed = false;
    try {
      for (final code in _pendingCodes) {
        try {
          statuses[code] = (await api.syncOrder(code)).status;
        } on Object catch (_) {
          failed = true;
        }
        if (!mounted) return;
      }
      if (opened != null &&
          _pendingOrder == opened &&
          (statuses[opened] ?? 'pending') != 'pending') {
        _pendingOrder = null;
      }
      // Short of a payment, the order just opened speaks for the check; the
      // others only when there is none.
      final status =
          statuses[opened] ??
          (failed
              ? null
              : statuses.containsValue('pending')
              ? 'pending'
              : statuses.values.firstOrNull);
      final String? text;
      if (statuses.containsValue('paid')) {
        text = texts.paid;
      } else if (quiet) {
        text = null;
      } else {
        text = switch (status) {
          null => failed ? texts.failed : null,
          'pending' => texts.waiting,
          _ => texts.notPaid,
        };
      }
      if (text != null) messenger.showSnackBar(SnackBar(content: Text(text)));
    } finally {
      _checkingOrders = false;
    }
    // Whatever PayOS said, the webhook may have changed the balance.
    await _refresh();
  }

  /// "Check status" / "Cancel payment" on one order (web `runOrderAction`).
  Future<void> _runOrderAction(TopUpOrder order, {required bool cancel}) async {
    if (_busyOrder != null) return;
    final messenger = ScaffoldMessenger.of(context);
    final api = ref.read(creditsApiProvider);
    setState(() => _busyOrder = order.orderCode);
    String message;
    try {
      final result = cancel
          ? await api.cancelOrder(order.orderCode)
          : await api.syncOrder(order.orderCode);
      if (!result.isPending && _pendingOrder == order.orderCode) {
        _pendingOrder = null;
      }
      message = switch (result.status) {
        'paid' => tk('Payment confirmed. Credits added.'),
        'cancelled' => tk('Payment cancelled.'),
        'expired' => tk('This payment link has expired.'),
        _ => tk('Payment is still pending.'),
      };
    } on Object catch (e) {
      message = paymentFailureKey(e);
    }
    if (!mounted) return;
    setState(() => _busyOrder = null);
    messenger.showSnackBar(SnackBar(content: Text(context.t(message))));
    await _refresh();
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
    await Future.wait([_load(reset: true), _loadOrders()]);
  }

  Future<void> _pullToRefresh() => _pendingCodes.isNotEmpty && !_checkingOrders
      ? _checkPendingOrders()
      : _refresh();

  void _setFilter(CreditFilter filter) {
    if (filter == _filter) return;
    setState(() => _filter = filter);
    unawaited(_load(reset: true));
  }

  bool _onScroll(ScrollNotification n) {
    if (_view == _CreditsView.activity &&
        n.metrics.extentAfter <= 600 &&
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

    return LumiPageScaffold(
      appBar: AppBar(title: Text(context.t('Credits & Usage'))),
      body: RefreshIndicator(
        onRefresh: _pullToRefresh,
        child: NotificationListener<ScrollNotification>(
          onNotification: _onScroll,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
            children: [
              switch (summary) {
                AsyncValue(:final value?) => CreditSummaryCard(
                  summary: value,
                  busy: _creatingOrder,
                  onTopUp: () => unawaited(_topUp()),
                ),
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
              LumiSegmentedTabs<_CreditsView>(
                options: [
                  (_CreditsView.activity, context.t('Credit activity')),
                  (_CreditsView.topUps, context.t('Top-up history')),
                ],
                selected: _view,
                onChanged: (view) => setState(() => _view = view),
              ),
              const SizedBox(height: 16),
              if (_view == _CreditsView.activity)
                ..._activity(context)
              else
                _topUps(context),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _activity(BuildContext context) {
    final lumi = context.lumi;
    return [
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
        // Under a filter, "yet" would be wrong: other kinds may exist.
        LumiEmptyState(
          icon: LucideIcons.coins,
          title: context.t(
            _filter == CreditFilter.all
                ? 'No credit transactions yet'
                : 'No transactions in this view',
          ),
          message: context.t(
            _filter == CreditFilter.all
                ? 'Charges, refunds, top-ups, and rewards will appear here.'
                : 'Choose All activity to see every transaction.',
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
                CreditTransactionRow(transaction: t),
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
    ];
  }

  Widget _topUps(BuildContext context) => CreditTopUps(
    orders: _orders,
    error: _ordersError,
    loading: _ordersLoading,
    busyOrder: _busyOrder,
    onRetry: () => unawaited(_loadOrders()),
    onPay: (order) => unawaited(_pay(order)),
    onAction: (order, {required cancel}) =>
        unawaited(_runOrderAction(order, cancel: cancel)),
  );
}
