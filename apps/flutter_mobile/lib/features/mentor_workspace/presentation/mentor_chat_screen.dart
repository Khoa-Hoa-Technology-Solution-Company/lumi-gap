import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_access_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_conversation_widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

typedef MentorChatKey = ({String projectId, int pages});

/// The lecturer's access and the latest `pages` pages of the
/// mentoring chat, oldest message first.
final FutureProviderFamily<
  ({MentorAccess? access, List<MentorFeedback> items, bool hasMore}),
  MentorChatKey
>
mentorChatProvider = FutureProvider.autoDispose
    .family<
      ({MentorAccess? access, List<MentorFeedback> items, bool hasMore}),
      MentorChatKey
    >((ref, key) async {
      final access = await ref.watch(
        mentorAccessProvider(key.projectId).future,
      );
      if (access == null) {
        return (access: null, items: const <MentorFeedback>[], hasMore: false);
      }
      final api = ref.watch(mentorAccessApiProvider);
      final all = <MentorFeedback>[];
      var hasMore = false;
      for (var page = 1; page <= key.pages; page++) {
        final p = await api.messages(access, page);
        all.addAll(p.items);
        hasMore = p.hasNext;
        if (!hasMore) break;
      }
      return (
        access: access,
        items: mentorChronological(all),
        hasMore: hasMore,
      );
    });

/// Messages between the lecturer and a guided team (web
/// mentor-message-thread.tsx, "Mentoring conversation").
class MentorChatScreen extends ConsumerStatefulWidget {
  const MentorChatScreen({required this.projectId, this.title, super.key});
  final String projectId;
  final String? title;

  @override
  ConsumerState<MentorChatScreen> createState() => _MentorChatScreenState();
}

class _MentorChatScreenState extends ConsumerState<MentorChatScreen>
    with MentorLiveReload {
  final _text = TextEditingController();
  final _keys = MentorSendKeys();
  int _pages = 1;
  bool _busy = false;

  MentorChatKey get _key => (projectId: widget.projectId, pages: _pages);

  /// The web reloads the mentoring chat every 3 seconds.
  @override
  Duration get liveInterval => const Duration(seconds: 3);

  @override
  String get liveProjectId => widget.projectId;

  @override
  bool get liveShowsConversation => true;

  @override
  bool get liveBusy => ref.read(mentorChatProvider(_key)).isLoading;

  @override
  void liveReload() => ref.invalidate(mentorChatProvider(_key));

  /// Last message reported as read, so each one is sent once.
  String? _readUpTo;

  void _markRead(MentorAccess access, List<MentorFeedback> items) {
    // As the web: only with a live chat permission.
    if (items.isEmpty || !access.permissions.contains('MENTOR_CHAT')) return;
    final latest = items.last.id;
    if (latest == _readUpTo) return;
    _readUpTo = latest;
    unawaited(
      ref
          .read(mentorAccessApiProvider)
          .markRead(access, latest)
          // Only the team's unread counter depends on it.
          .catchError((Object _) {}),
    );
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _reload() {
    ref
      ..invalidate(mentorAccessProvider(widget.projectId))
      ..invalidate(mentorChatProvider);
  }

  Future<void> _send(MentorAccess access) async {
    final body = _text.text.trim();
    if (_busy || body.isEmpty || body.length > mentorMessageMax) return;
    final messenger = ScaffoldMessenger.of(context);
    final locale = context.appLocale;
    final key = _keys.keyFor('message:$body');
    setState(() => _busy = true);
    try {
      await ref.read(mentorAccessApiProvider).sendMessage(access, body, key);
      _keys.done();
      _text.clear();
    } on Object catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text(translate(mentorWriteFailureKey(e), locale))),
      );
    } finally {
      ref.invalidate(mentorChatProvider);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(mentorChatProvider(_key));
    final value = state.value;
    final Widget body;
    if (value == null && state.hasError) {
      body = LumiErrorState(
        message: context.t(failureMessageKey(state.error!)),
        retrying: state.isLoading,
        onRetry: _reload,
      );
    } else if (value == null) {
      body = const LumiPageSkeleton(height: 72);
    } else if (value.access == null) {
      body = LumiEmptyState(
        icon: LucideIcons.lock,
        title: context.t('No access'),
        message: context.t(
          'You no longer have mentoring access to this project.',
        ),
      );
    } else {
      _markRead(value.access!, value.items);
      body = _chat(context, value.access!, value.items, value.hasMore);
    }
    return LumiPageScaffold(
      appBar: AppBar(
        title: Text(context.t('Team chat')),
        bottom: widget.title == null && value?.access == null
            ? null
            : PreferredSize(
                preferredSize: const Size.fromHeight(24),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                  child: Text(
                    value?.access?.title ?? widget.title ?? '',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: context.lumi.foregroundSecondary,
                    ),
                  ),
                ),
              ),
      ),
      body: SafeArea(top: false, child: body),
    );
  }

  Widget _chat(
    BuildContext context,
    MentorAccess access,
    List<MentorFeedback> items,
    bool hasMore,
  ) {
    final newestFirst = items.reversed.toList();
    return Column(
      children: [
        Expanded(
          child: RefreshIndicator(
            onRefresh: () async {
              ref.invalidate(mentorChatProvider);
              try {
                await ref.read(mentorChatProvider(_key).future);
              } on Object catch (_) {
                // Shown by the error state.
              }
            },
            child: items.isEmpty
                ? ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    children: [
                      LumiEmptyState(
                        icon: LucideIcons.messagesSquare,
                        title: context.t('No messages yet'),
                        message: access.canWrite
                            ? context.t('Start the conversation with the team.')
                            : context.t(
                                'You can read this conversation but not write.',
                              ),
                      ),
                    ],
                  )
                // Newest at the bottom, next to the box.
                : ListView.builder(
                    reverse: true,
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                    itemCount: newestFirst.length + (hasMore ? 1 : 0),
                    itemBuilder: (context, i) {
                      if (i == newestFirst.length) {
                        return Center(
                          child: TextButton(
                            onPressed: () => setState(() => _pages++),
                            child: Text(context.t('Load older messages')),
                          ),
                        );
                      }
                      return MentorMessageBubble(item: newestFirst[i]);
                    },
                  ),
          ),
        ),
        if (access.canWrite)
          MentorComposer(
            controller: _text,
            max: mentorMessageMax,
            busy: _busy,
            hint: context.t('Message the team…'),
            onSend: () => unawaited(_send(access)),
          ),
      ],
    );
  }
}
