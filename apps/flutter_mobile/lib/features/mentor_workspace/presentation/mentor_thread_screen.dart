import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_access_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_conversation_widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

String mentorThreadKindLabel(MentorFeedback root) =>
    switch (root.guidanceType) {
      'CHECK_IN' => tk('Progress update'),
      'SUGGESTION' => tk('Task proposal'),
      _ => tk('Discussion'),
    };

/// One guidance thread for a lecturer (web mentor-research-guidance.tsx):
/// the progress report or proposal, its replies, a reply box, and for a
/// progress report "Acknowledge & complete".
class MentorThreadScreen extends ConsumerStatefulWidget {
  const MentorThreadScreen({
    required this.projectId,
    required this.rootId,
    super.key,
  });

  final String projectId;
  final String rootId;

  @override
  ConsumerState<MentorThreadScreen> createState() => _MentorThreadScreenState();
}

class _MentorThreadScreenState extends ConsumerState<MentorThreadScreen>
    with MentorLiveReload {
  final _text = TextEditingController();
  final _keys = MentorSendKeys();
  bool _busy = false;

  MentorThreadKey get _key =>
      (projectId: widget.projectId, rootId: widget.rootId);

  /// New replies and a status changed by the team appear by themselves.
  @override
  Duration get liveInterval => const Duration(seconds: 5);

  @override
  String get liveProjectId => widget.projectId;

  @override
  bool get liveShowsConversation => true;

  @override
  bool get liveBusy => ref.read(mentorThreadProvider(_key)).isLoading;

  @override
  void liveReload() => ref.invalidate(mentorThreadProvider(_key));

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _reload() {
    ref
      ..invalidate(mentorAccessProvider(widget.projectId))
      ..invalidate(mentorThreadProvider(_key))
      ..invalidate(mentorWorkspaceProvider);
  }

  Future<void> _write(
    Future<void> Function() call, {
    required String done,
  }) async {
    if (_busy) return;
    final messenger = ScaffoldMessenger.of(context);
    final locale = context.appLocale;
    setState(() => _busy = true);
    try {
      await call();
      _keys.done();
      _text.clear();
      messenger.showSnackBar(SnackBar(content: Text(translate(done, locale))));
    } on Object catch (e) {
      // The text stays in the box so nothing typed is lost.
      messenger.showSnackBar(
        SnackBar(content: Text(translate(mentorWriteFailureKey(e), locale))),
      );
    } finally {
      _reload();
      if (mounted) setState(() => _busy = false);
    }
  }

  void _reply(MentorAccess access, MentorFeedback root) {
    final body = _text.text.trim();
    if (body.isEmpty || body.length > mentorReplyMax) return;
    final key = _keys.keyFor('reply:${root.id}:$body');
    unawaited(
      _write(
        () => ref.read(mentorAccessApiProvider).reply(access, root, body, key),
        done: tk('Reply sent.'),
      ),
    );
  }

  void _acknowledge(MentorAccess access, MentorFeedback root) {
    final note = _text.text.trim();
    if (note.length > mentorReplyMax) return;
    final locale = context.appLocale;
    unawaited(
      _write(
        () => ref
            .read(mentorAccessApiProvider)
            .acknowledge(access, root, note, locale: locale),
        done: tk('Progress report marked as complete.'),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(mentorThreadProvider(_key));
    final value = state.value;
    final Widget body;
    if (value == null && state.hasError) {
      body = LumiErrorState(
        message: context.t(failureMessageKey(state.error!)),
        retrying: state.isLoading,
        onRetry: _reload,
      );
    } else if (value == null) {
      body = const LumiPageSkeleton(height: 140);
    } else if (value.access == null) {
      body = LumiEmptyState(
        icon: LucideIcons.lock,
        title: context.t('No access'),
        message: context.t(
          'You no longer have mentoring access to this project.',
        ),
      );
    } else if (value.thread == null) {
      body = LumiEmptyState(
        icon: LucideIcons.messageCircleOff,
        title: context.t('Discussion not found'),
        message: context.t(
          'This discussion was removed or is no longer visible to you.',
        ),
      );
    } else {
      body = _thread(context, value.access!, value.thread!);
    }
    return LumiPageScaffold(
      appBar: AppBar(title: Text(context.t('Discussion'))),
      body: SafeArea(top: false, child: body),
    );
  }

  Widget _thread(BuildContext context, MentorAccess access, MentorThread t) {
    final root = t.root;
    final canReply = t.canReply(access);
    final checkIn = root.isCheckIn;
    return Column(
      children: [
        Expanded(
          child: RefreshIndicator(
            onRefresh: () async {
              _reload();
              try {
                await ref.read(mentorThreadProvider(_key).future);
              } on Object catch (_) {
                // Shown by the error state.
              }
            },
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
              children: [
                _RootCard(root: root, projectTitle: access.title),
                const SizedBox(height: 16),
                Text(
                  t.replies.isEmpty
                      ? context.t('No replies yet')
                      : context.plural(
                          t.replies.length,
                          one: '1 reply',
                          other: '{{count}} replies',
                        ),
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                const SizedBox(height: 8),
                for (final r in t.replies) MentorMessageBubble(item: r),
                if (!canReply) ...[
                  const SizedBox(height: 8),
                  Text(
                    context.t(_closedReason(access, root)),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: context.lumi.foregroundSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        if (canReply)
          MentorComposer(
            controller: _text,
            max: mentorReplyMax,
            busy: _busy,
            hint: checkIn
                ? context.t(
                    'Feedback for the next period (optional when acknowledging)…',
                  )
                : context.t('Write a reply…'),
            onSend: () => _reply(access, root),
            secondary: t.canAcknowledge(access)
                ? SizedBox(
                    width: double.infinity,
                    child: FilledButton.tonalIcon(
                      onPressed: _busy
                          ? null
                          : () => _acknowledge(access, root),
                      icon: const Icon(LucideIcons.circleCheck, size: 18),
                      label: Text(context.t('Acknowledge & complete')),
                    ),
                  )
                : null,
          ),
      ],
    );
  }

  String _closedReason(MentorAccess access, MentorFeedback root) =>
      switch (root) {
        _ when !access.canWrite => tk(
          'You can read this discussion but not reply.',
        ),
        _ when root.taskProposal => tk(
          'The team answers task proposals. You can follow the result here.',
        ),
        _ when root.shareId != null => tk(
          'Replies on shared documents are written on the web.',
        ),
        _ => tk('This discussion is closed.'),
      };
}

class _RootCard extends StatelessWidget {
  const _RootCard({required this.root, required this.projectTitle});
  final MentorFeedback root;
  final String projectTitle;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final secondary = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final open =
        !mentorClosedStatuses.contains(root.status) &&
        root.status != 'ACCEPTED';
    return LumiCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              LumiChip(
                label: context.t(mentorThreadKindLabel(root)),
                tone: LumiChipTone.primary,
              ),
              LumiChip(
                label: context.t(root.statusLabel),
                tone: open ? LumiChipTone.warning : LumiChipTone.success,
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(root.title, style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(
            [
              projectTitle,
              if (root.authorName.isNotEmpty) root.authorName,
              if (root.createdAt != null)
                formatShortDate(root.createdAt!, context.appLocale),
            ].join(' · '),
            style: secondary,
          ),
          const SizedBox(height: 12),
          SelectableText(root.displayBody, style: theme.textTheme.bodyMedium),
          if (root.response.trim().isNotEmpty) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: lumi.surfaceMuted,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    [
                      context.t('Response'),
                      if (root.handledByName != null) root.handledByName!,
                      if (root.handledAt != null)
                        formatShortDate(root.handledAt!, context.appLocale),
                    ].join(' · '),
                    style: secondary,
                  ),
                  const SizedBox(height: 4),
                  SelectableText(
                    root.response,
                    style: theme.textTheme.bodyMedium,
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
