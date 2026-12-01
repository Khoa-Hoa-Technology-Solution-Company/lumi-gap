import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_list_row.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/community/presentation/forum_widgets.dart';
import 'package:flutter_mobile/features/personalization/data/for_you_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// One line under a post saying why it was picked (web `forYouReasonText`):
/// always text, and a zero part of the trending stats is left out.
String forYouReasonText(BuildContext context, ForYouPost item) {
  final topic = item.reasonTopic;
  switch (item.reasonKind) {
    case 'followed':
      return item.reasonSource == 'profile'
          ? context.t('Because {{topic}} is in your research interests', {
              'topic': topic,
            })
          : context.t('Because you follow {{topic}}', {'topic': topic});
    case 'joined':
      return context.t('Because you joined {{community}}', {
        'community': item.reasonCommunity ?? topic,
      });
    case 'inferred':
      return context.t('Because you often read about {{topic}}', {
        'topic': topic,
      });
    case 'new':
      return context.t('New in {{community}}', {'community': topic});
    case 'trending':
      final readers = context.plural(
        item.readers,
        one: '{{count}} reader',
        other: '{{count}} readers',
      );
      final replies = context.plural(
        item.replies,
        one: '{{count}} reply',
        other: '{{count}} replies',
      );
      if (item.readers > 0 && item.replies > 0) {
        return context.t(
          'Trending in {{community}} · {{readers}}, {{replies}} in the last 2 weeks',
          {'community': topic, 'readers': readers, 'replies': replies},
        );
      }
      if (item.readers > 0) {
        return context.t(
          'Trending in {{community}} · {{readers}} in the last 2 weeks',
          {'community': topic, 'readers': readers},
        );
      }
      if (item.replies > 0) {
        return context.t(
          'Trending in {{community}} · {{replies}} in the last 2 weeks',
          {'community': topic, 'replies': replies},
        );
      }
      return context.t('Trending in {{community}}', {'community': topic});
  }
  return context.t("Based on posts you've read");
}

/// The Community "For you" feed (web forum `?feed=for-you`): up to 20 unread
/// discussions with the reason for each, then papers. Search and filters do
/// not apply to it, as on the web.
class ForYouFeed extends ConsumerWidget {
  const ForYouFeed({
    required this.header,
    required this.onExploreCommunities,
    this.bottomPadding = 24,
    super.key,
  });

  final List<Widget> header;
  final VoidCallback onExploreCommunities;

  /// Room for a FAB over the end of the list.
  final double bottomPadding;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final query = ref.watch(forYouFeedProvider);
    final theme = Theme.of(context);
    final muted = theme.textTheme.bodyMedium?.copyWith(
      color: context.lumi.foregroundSecondary,
    );
    void manageInterests() =>
        unawaited(openWebPage(context, ref, '/settings/interests'));

    final Widget content = switch (query) {
      AsyncValue(:final value?) => _FeedContent(
        data: value,
        onManageInterests: manageInterests,
        onExploreCommunities: onExploreCommunities,
      ),
      AsyncValue(hasError: true) => LumiErrorState(
        message: context.t('Could not load discussions for you.'),
        retrying: query.isLoading,
        onRetry: () => ref.invalidate(forYouFeedProvider),
      ),
      _ => const LumiSkeleton(rows: 4, height: 88),
    };
    return RefreshIndicator(
      onRefresh: () => ref.refresh(forYouFeedProvider.future),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(20, 12, 20, bottomPadding),
        children: [
          ...header,
          Text(
            context.t(
              'Unread discussions picked from your interests and the communities you joined.',
            ),
            style: muted,
          ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: manageInterests,
              icon: const Icon(LucideIcons.arrowUpRight, size: 16),
              label: Text(context.t('Manage interests')),
            ),
          ),
          const SizedBox(height: 4),
          content,
        ],
      ),
    );
  }
}

class _FeedContent extends StatelessWidget {
  const _FeedContent({
    required this.data,
    required this.onManageInterests,
    required this.onExploreCommunities,
  });

  final ForYouFeedData data;
  final VoidCallback onManageInterests;
  final VoidCallback onExploreCommunities;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    if (!data.hasPosts && !data.hasPapers) {
      return LumiEmptyState(
        icon: LucideIcons.messagesSquare,
        title: context.t('No suggestions yet'),
        message: context.t(
          'Follow a topic, read a few discussions or join a community, and unread discussions will be picked for you here.',
        ),
        actionLabel: context.t('Explore communities'),
        onAction: onExploreCommunities,
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (data.hasPosts) ...[
          LumiSectionHeader(
            title: data.postsBasis == 'personal'
                ? context.t('Discussions for you')
                : context.t('Discussions to explore'),
          ),
          LumiRowGroup(
            children: [
              for (final item in data.posts)
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsetsDirectional.fromSTEB(
                        16,
                        12,
                        12,
                        0,
                      ),
                      child: Text(
                        forYouReasonText(context, item),
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: lumi.primary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    ForumPostRow(
                      post: item.post,
                      onTap: () => unawaited(
                        context.push(
                          '/forum/post/${Uri.encodeComponent(item.post.publicSlug ?? item.post.id)}',
                        ),
                      ),
                    ),
                  ],
                ),
            ],
          ),
        ],
        if (data.hasPapers) ...[
          if (data.hasPosts) const SizedBox(height: 24),
          LumiSectionHeader(
            title: data.papersBasis == 'personal'
                ? context.t('Papers for you')
                : context.t('Papers on topics people are discussing'),
          ),
          LumiRowGroup(
            children: [
              for (final paper in data.papers)
                LumiListRow(
                  icon: LucideIcons.newspaper,
                  title: paper.title,
                  subtitle: [
                    ?paper.year?.toString(),
                    context.plural(
                      paper.citations,
                      one: '{{count}} citation',
                      other: '{{count}} citations',
                    ),
                  ].join(' · '),
                  onTap: () => unawaited(
                    context.push('/paper/${Uri.encodeComponent(paper.id)}'),
                  ),
                ),
            ],
          ),
        ],
      ],
    );
  }
}
