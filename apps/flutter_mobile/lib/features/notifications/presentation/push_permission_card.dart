import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/features/notifications/data/push_messaging.dart';
import 'package:flutter_mobile/features/notifications/providers/push_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Offers push notifications where they make sense (on the Notifications
/// screen), never at start-up. Hidden once granted, or after "Not now".
/// A refusal in the system dialog is respected: the card then only says where
/// to turn them on, and "Not now" still hides it for good.
class PushPermissionCard extends ConsumerStatefulWidget {
  const PushPermissionCard({super.key});

  @override
  ConsumerState<PushPermissionCard> createState() => _PushPermissionCardState();
}

class _PushPermissionCardState extends ConsumerState<PushPermissionCard> {
  bool _asking = false;

  Future<void> _enable() async {
    if (_asking) return;
    setState(() => _asking = true);
    await ref.read(pushControllerProvider.notifier).requestPermission();
    if (mounted) setState(() => _asking = false);
  }

  @override
  Widget build(BuildContext context) {
    final push = ref.watch(pushControllerProvider);
    if (!push.shouldOffer) return const SizedBox.shrink();
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final denied = push.permission == PushPermission.denied;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: LumiCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(LucideIcons.bellRing, color: lumi.primary),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    context.t('Get notified on this phone'),
                    style: theme.textTheme.titleMedium,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              denied
                  ? context.t('Notifications are turned off for LumiGap. You can turn them on in your phone settings.')
                  : context.t('Replies, invitations and review requests reach you even when the app is closed.'),
              style: theme.textTheme.bodyMedium?.copyWith(color: lumi.foregroundSecondary),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (!denied)
                  FilledButton(
                    onPressed: _asking ? null : () => unawaited(_enable()),
                    child: Text(context.t('Turn on notifications')),
                  ),
                TextButton(
                  onPressed: _asking
                      ? null
                      : () => unawaited(ref.read(pushControllerProvider.notifier).dismissPrompt()),
                  child: Text(context.t('Not now')),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
