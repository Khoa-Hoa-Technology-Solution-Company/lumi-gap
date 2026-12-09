import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/utils/uuid.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_access_api.dart';
import 'package:flutter_mobile/features/notifications/providers/live_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Keeps one `clientKey` per message content, as the web (`receipt`): a
/// retry of the same text after a lost answer is recognised by the server
/// and not posted twice; a different text gets a new key.
class MentorSendKeys {
  MentorSendKeys([String Function()? newKey])
    : _newKey = newKey ?? generateUuidV4;
  final String Function() _newKey;
  String? _signature;
  String _key = '';

  String keyFor(String signature) {
    if (_signature != signature) {
      _signature = signature;
      _key = _newKey();
    }
    return _key;
  }

  /// After a success, the same text later is a new message.
  void done() => _signature = null;
}

/// Live updates for a lecturer screen.
///
/// The server announces each new message, reply or report as a live
/// notification; the screen reloads the moment one for its project arrives.
/// A timer stays as the safety net: at [liveInterval] (the web's
/// `refetchInterval`) when the live connection is down, and only every
/// [liveFallback] while it is up. Only while the screen is open and the app
/// is in front, never two loads at once, and the last answer stays on screen
/// while the next one loads, so nothing blinks.
mixin MentorLiveReload<T extends ConsumerStatefulWidget> on ConsumerState<T> {
  static const liveFallback = Duration(seconds: 30);

  Timer? _liveTimer;
  Timer? _pendingTimer;
  AppLifecycleListener? _lifecycle;
  OpenConversations? _open;

  /// Timer ticks since the last load (counted, so it pauses with the app).
  var _idleTicks = 0;

  /// How often to reload when the live connection is down.
  Duration get liveInterval;

  /// True while a load is running; the tick is then skipped.
  bool get liveBusy;

  /// Starts the next load.
  void liveReload();

  /// The project this screen shows; null reacts to every lecturer event.
  String? get liveProjectId => null;

  /// The conversation itself is on screen: its messages need no banner.
  bool get liveShowsConversation => false;

  void _load() {
    if (!mounted) return;
    if (liveBusy) {
      // Never two loads at once, but do not lose the event either.
      _pendingTimer ??= Timer(const Duration(milliseconds: 600), () {
        _pendingTimer = null;
        _load();
      });
      return;
    }
    _idleTicks = 0;
    liveReload();
  }

  void _startLive() {
    _liveTimer?.cancel();
    _liveTimer = Timer.periodic(liveInterval, (_) {
      if (!mounted || liveBusy) return;
      _idleTicks++;
      final live = ref.read(liveNotificationsProvider).connected;
      if (live && liveInterval * _idleTicks < liveFallback) return;
      _load();
    });
  }

  void _onLifecycle(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      // Catch up at once, then keep the rhythm.
      _load();
      _startLive();
    } else {
      _liveTimer?.cancel();
      _liveTimer = null;
    }
  }

  void _onLive(LiveNotificationsState? previous, LiveNotificationsState next) {
    if (previous?.seq == next.seq) return;
    final event = next.event;
    // No event: the connection came back and something may have been missed.
    if (event == null) return _load();
    if (!event.isMentoring) return;
    final project = liveProjectId;
    if (project == null || event.targetId == null || event.targetId == project) {
      _load();
    }
  }

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(onStateChange: _onLifecycle);
    ref.listenManual(liveNotificationsProvider, _onLive);
    final project = liveProjectId;
    if (liveShowsConversation && project != null) {
      final open = ref.read(openConversationsProvider.notifier);
      _open = open;
      unawaited(Future.microtask(() => open.add(project)));
    }
    _startLive();
  }

  @override
  void dispose() {
    _liveTimer?.cancel();
    _pendingTimer?.cancel();
    _lifecycle?.dispose();
    final open = _open;
    final project = liveProjectId;
    if (open != null && project != null) {
      unawaited(Future.microtask(() => open.remove(project)));
    }
    super.dispose();
  }
}

/// The message key for a failed write: a 409 means the item changed (the
/// screen reloads), 403/404 that the access ended.
String mentorWriteFailureKey(Object error) => switch (failureStatus(error)) {
  409 => tk('This item changed in the meantime. The latest version is shown.'),
  403 || 404 => tk('You can no longer write in this project.'),
  _ => failureMessageKey(error),
};

/// One message: who, when, what. The lecturer's own messages sit right.
class MentorMessageBubble extends StatelessWidget {
  const MentorMessageBubble({required this.item, super.key});
  final MentorFeedback item;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final mine = item.fromMentor;
    final meta = [
      if (item.authorName.isNotEmpty) item.authorName,
      if (mine) context.t('Lecturer'),
      // "Just now", "5 minutes ago": a conversation needs the time, not only the day.
      if (item.createdAt != null)
        relativeTime(item.createdAt!, context.appLocale),
    ].join(' · ');
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.85,
        ),
        child: Container(
          margin: const EdgeInsets.only(bottom: 8),
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
          decoration: BoxDecoration(
            color: mine ? lumi.primarySoft : lumi.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: lumi.line),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                meta,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: lumi.foregroundSecondary,
                ),
              ),
              const SizedBox(height: 4),
              SelectableText(item.body, style: theme.textTheme.bodyMedium),
            ],
          ),
        ),
      ),
    );
  }
}

/// Text box with a send button, a length limit and a busy state.
class MentorComposer extends StatelessWidget {
  const MentorComposer({
    required this.controller,
    required this.max,
    required this.hint,
    required this.busy,
    required this.onSend,
    this.secondary,
    super.key,
  });

  final TextEditingController controller;
  final int max;
  final String hint;
  final bool busy;
  final VoidCallback onSend;

  /// An extra action under the box (progress report acknowledgement).
  final Widget? secondary;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    final theme = Theme.of(context);
    return SafeArea(
      top: false,
      child: Container(
        decoration: BoxDecoration(
          color: lumi.surface,
          border: Border(top: BorderSide(color: lumi.line)),
        ),
        padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
        child: ValueListenableBuilder<TextEditingValue>(
          valueListenable: controller,
          builder: (context, value, _) {
            final length = value.text.trim().length;
            final tooLong = length > max;
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: TextField(
                        controller: controller,
                        enabled: !busy,
                        minLines: 1,
                        maxLines: 5,
                        keyboardType: TextInputType.multiline,
                        textCapitalization: TextCapitalization.sentences,
                        decoration: InputDecoration(
                          hintText: hint,
                          floatingLabelBehavior: FloatingLabelBehavior.never,
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 12,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 4),
                    SizedBox.square(
                      dimension: 48,
                      child: busy
                          ? const Padding(
                              padding: EdgeInsets.all(12),
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : IconButton.filled(
                              tooltip: context.t('Send'),
                              onPressed: length > 0 && !tooLong ? onSend : null,
                              icon: const Icon(LucideIcons.send),
                            ),
                    ),
                  ],
                ),
                if (tooLong || length > max * 0.9)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      '$length/$max',
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: tooLong ? lumi.error : lumi.foregroundSecondary,
                      ),
                    ),
                  ),
                if (secondary != null) ...[
                  const SizedBox(height: 4),
                  secondary!,
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}
