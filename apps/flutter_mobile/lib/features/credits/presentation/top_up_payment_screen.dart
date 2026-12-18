import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/theme/lumi_tints.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/features/credits/data/credits_api.dart';
import 'package:flutter_mobile/features/credits/data/qr_image.dart';
import 'package:flutter_mobile/features/credits/data/viet_qr.dart';
import 'package:flutter_mobile/features/credits/presentation/top_up_sheet.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:qr_flutter/qr_flutter.dart';

/// What to say when checking or cancelling an order failed.
String paymentFailureKey(Object error) =>
    isConnectionFailure(error) || failureStatus(error) == 429
    ? failureMessageKey(error)
    : tk('Unable to update the payment.');

/// Pays one PayOS order without leaving the app: its QR code to save or scan,
/// and the same transfer to copy into a banking app. The server is asked
/// about the order every few seconds and on every return to the app; only its
/// answer ends the wait. Leaving keeps the order pending (top-up history).
class TopUpPaymentScreen extends ConsumerStatefulWidget {
  const TopUpPaymentScreen({
    required this.order,
    required this.transfer,
    super.key,
  });
  final TopUpOrder order;
  final VietQr transfer;

  @override
  ConsumerState<TopUpPaymentScreen> createState() => _TopUpPaymentScreenState();
}

class _TopUpPaymentScreenState extends ConsumerState<TopUpPaymentScreen>
    with WidgetsBindingObserver {
  /// 12 checks a minute: the server allows 20 order actions, and cancelling
  /// must still get through.
  static const _checkEvery = Duration(seconds: 5);

  /// Longer than the server waits for PayOS (10 seconds), far shorter than
  /// the app's usual limit: a dead connection must not stop the next check.
  static const _checkLimit = Duration(seconds: 15);

  late String _status = widget.order.status;
  late bool _timeUp = !widget.order.isPayable;
  bool _foreground = true;
  bool _checking = false;
  bool _checkFailed = false;
  bool _cancelling = false;
  bool _saving = false;
  Timer? _nextCheck;

  bool get _pending => _status == 'pending';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scheduleCheck();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _nextCheck?.cancel();
    super.dispose();
  }

  /// Back from the banking app: check at once. No checks in the background.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _foreground = true;
      unawaited(_check(now: true));
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      _foreground = false;
      _nextCheck?.cancel();
    }
  }

  void _scheduleCheck() {
    _nextCheck?.cancel();
    if (!mounted || !_pending || !_foreground) return;
    _nextCheck = Timer(_checkEvery, () => unawaited(_check()));
  }

  /// [now] does not wait for a check already running: one left from before
  /// the app went to the background may never answer.
  Future<void> _check({bool now = false}) async {
    if ((_checking && !now) || !_pending) return;
    _checking = true;
    _nextCheck?.cancel();
    try {
      final order = await ref
          .read(creditsApiProvider)
          .syncOrder(widget.order.orderCode)
          .timeout(_checkLimit);
      if (mounted) _apply(order.status);
    } on Object catch (_) {
      if (mounted) setState(() => _checkFailed = true);
    } finally {
      _checking = false;
      _scheduleCheck();
    }
  }

  /// A check that started before a cancel may answer after it: a finished
  /// order never goes back to pending. A payment always counts.
  void _apply(String status) {
    final settled = !_pending && status != 'paid';
    setState(() {
      _checkFailed = false;
      if (!settled) _status = status;
    });
    if (!_pending) _nextCheck?.cancel();
  }

  Future<void> _cancel() async {
    if (_cancelling || !_pending) return;
    setState(() => _cancelling = true);
    try {
      final order = await ref
          .read(creditsApiProvider)
          .cancelOrder(widget.order.orderCode);
      if (mounted) _apply(order.status);
    } on Object catch (e) {
      if (mounted) _say(paymentFailureKey(e));
    } finally {
      if (mounted) setState(() => _cancelling = false);
    }
  }

  Future<void> _saveQr() async {
    if (_saving) return;
    setState(() => _saving = true);
    String message;
    try {
      final saved = await ref.read(qrImageSaverProvider)(
        widget.transfer.data,
        'lumigap-topup-${widget.order.orderCode}',
      );
      message = saved
          ? tk('QR code saved to your photos.')
          : tk(
              'Photo access is off, so the QR code was not saved. You can copy the transfer details instead.',
            );
    } on Object catch (_) {
      message = tk('The QR code could not be saved. Please try again.');
    }
    if (!mounted) return;
    setState(() => _saving = false);
    _say(message);
  }

  void _say(String key) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(context.t(key))));

  Future<void> _copy(String value) async {
    await Clipboard.setData(ClipboardData(text: value));
    if (mounted) _say(tk('Copied to clipboard'));
  }

  @override
  Widget build(BuildContext context) => LumiPageScaffold(
    appBar: AppBar(title: Text(context.t('Top up credits'))),
    body: SafeArea(
      top: false,
      child: _pending && !_timeUp ? _payment(context) : _outcome(context),
    ),
  );

  Widget _payment(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final transfer = widget.transfer;
    final bank = transfer.bankName;
    final muted = theme.textTheme.bodyMedium?.copyWith(
      color: lumi.foregroundSecondary,
    );
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
      children: [
        LumiCard(
          child: Column(
            children: [
              Text(
                formatVnd(widget.order.amountVnd),
                style: theme.textTheme.headlineMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
              Text(
                '${formatNumber(widget.order.credits)} ${context.t('credits')}',
                style: muted,
              ),
              const SizedBox(height: 12),
              Container(
                width: 232,
                height: 232,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: qrPaperColor,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: QrImageView(
                  data: transfer.data,
                  padding: EdgeInsets.zero,
                  errorCorrectionLevel: QrErrorCorrectLevel.M,
                  semanticsLabel: context.t('Payment QR code'),
                ),
              ),
              const SizedBox(height: 8),
              _Countdown(
                until: widget.order.expiresAt,
                onDone: () => setState(() => _timeUp = true),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: _saving ? null : () => unawaited(_saveQr()),
                  icon: const Icon(LucideIcons.download, size: 18),
                  label: Text(context.t('Save QR code')),
                ),
              ),
              const SizedBox(height: 12),
              Text(
                context.t(
                  'Paying on this phone? Save the code, then choose it from your photos in your banking app.',
                ),
                textAlign: TextAlign.center,
                style: muted,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        _Waiting(failed: _checkFailed),
        if (bank != null) ...[
          const SizedBox(height: 20),
          Text(
            context.t('Or transfer manually'),
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: 4),
          Text(
            context.t(
              'Keep the amount and the transfer note exactly as shown.',
            ),
            style: muted,
          ),
          const SizedBox(height: 8),
          LumiCard(
            padding: const EdgeInsets.fromLTRB(16, 4, 4, 4),
            child: Column(
              children: [
                _TransferRow(label: tk('Bank'), value: bank),
                _TransferRow(
                  label: tk('Account number'),
                  value: transfer.accountNumber,
                  onCopy: () => unawaited(_copy(transfer.accountNumber)),
                ),
                _TransferRow(
                  label: tk('Amount'),
                  value: formatVnd(transfer.amountVnd),
                  // Digits only: what a banking app's amount field takes.
                  onCopy: () => unawaited(_copy('${transfer.amountVnd}')),
                ),
                if (transfer.note case final note?)
                  _TransferRow(
                    label: tk('Transfer note'),
                    value: note,
                    onCopy: () => unawaited(_copy(note)),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 12),
        TextButton(
          onPressed: _cancelling ? null : () => unawaited(_cancel()),
          child: Text(context.t('Cancel payment')),
        ),
      ],
    );
  }

  Widget _outcome(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final lateTransfer = context.t(
      'If you already transferred the money, your credits are added once PayOS confirms it.',
    );
    final (icon, color, title, body) = switch (_status) {
      'paid' => (
        LucideIcons.circleCheck,
        lumi.success,
        tk('Top-up complete'),
        context.t('{{count}} credits were added to your balance.', {
          'count': formatNumber(widget.order.credits),
        }),
      ),
      'cancelled' => (
        LucideIcons.circleX,
        lumi.foregroundSecondary,
        tk('Payment cancelled'),
        lateTransfer,
      ),
      _ => (
        LucideIcons.clockAlert,
        lumi.foregroundSecondary,
        tk('This QR code has expired'),
        lateTransfer,
      ),
    };
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Icon(icon, size: 56, color: color),
            const SizedBox(height: 16),
            Semantics(
              liveRegion: true,
              child: Text(
                context.t(title),
                textAlign: TextAlign.center,
                style: theme.textTheme.headlineSmall,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              body,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyLarge?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            ),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () => Navigator.pop(context),
                child: Text(context.t('Back to credits')),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// That the app is watching for the payment, or cannot right now.
class _Waiting extends StatelessWidget {
  const _Waiting({required this.failed});
  final bool failed;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    return Semantics(
      liveRegion: true,
      child: Row(
        children: [
          Icon(
            failed ? LucideIcons.wifiOff : LucideIcons.clock,
            size: 18,
            color: lumi.foregroundSecondary,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              context.t(
                failed
                    ? 'The payment could not be checked. Trying again.'
                    : 'Waiting for your transfer. This page updates by itself.',
              ),
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ),
        ],
      ),
    );
  }
}

/// One transfer field, with a copy button when there is something to paste.
class _TransferRow extends StatelessWidget {
  const _TransferRow({required this.label, required this.value, this.onCopy});
  final String label;
  final String value;
  final VoidCallback? onCopy;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 56),
      child: Row(
        children: [
          Expanded(
            child: MergeSemantics(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.t(label),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: context.lumi.foregroundSecondary,
                    ),
                  ),
                  Text(value, style: theme.textTheme.titleSmall),
                ],
              ),
            ),
          ),
          if (onCopy != null)
            IconButton(
              onPressed: onCopy,
              tooltip: '${context.t('Copy')}: ${context.t(label)}',
              icon: const Icon(LucideIcons.copy, size: 18),
            ),
        ],
      ),
    );
  }
}

/// "Expires in 14:32", ticking on its own so the code is not redrawn.
class _Countdown extends StatefulWidget {
  const _Countdown({required this.until, required this.onDone});

  /// Null: not known, nothing to count.
  final DateTime? until;
  final VoidCallback onDone;

  @override
  State<_Countdown> createState() => _CountdownState();
}

class _CountdownState extends State<_Countdown> {
  Timer? _ticker;

  Duration get _left => widget.until!.difference(DateTime.now());

  @override
  void initState() {
    super.initState();
    if (widget.until == null) return;
    _ticker = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_left > Duration.zero) return setState(() {});
      timer.cancel();
      widget.onDone();
    });
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.until == null) return const SizedBox.shrink();
    final seconds = _left.isNegative ? 0 : _left.inSeconds;
    String two(int v) => v.toString().padLeft(2, '0');
    return Text(
      context.t('Expires in {{time}}', {
        'time': '${two(seconds ~/ 60)}:${two(seconds % 60)}',
      }),
      style: Theme.of(context).textTheme.titleSmall?.copyWith(
        fontFeatures: const [FontFeature.tabularFigures()],
      ),
    );
  }
}
