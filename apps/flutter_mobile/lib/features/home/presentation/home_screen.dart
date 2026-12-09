import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_status_bar_scrim.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/bookmarks/presentation/bookmark_toggle.dart';
import 'package:flutter_mobile/features/home/data/home_api.dart';
import 'package:flutter_mobile/features/home/data/home_models.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_attention_list.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_community_list.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_continue_research.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_header.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_recommended_list.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_section_frame.dart';
import 'package:flutter_mobile/features/home/presentation/widgets/home_trend_list.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_home_card.dart';
import 'package:flutter_mobile/features/trends/data/trends_api.dart';
import 'package:flutter_mobile/features/trends/presentation/trends_screen.dart' show trendsDefaultParams;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  /// Pull to refresh: reload both requests independently and keep the
  /// spinner until both are done; say so if either failed.
  Future<void> _refresh() async {
    final trendsProvider = trendsOverviewProvider(trendsDefaultParams);
    ref
      ..invalidate(trendsProvider)
      ..invalidate(homeResearchProvider)
      // The Lecturer Workspace card; harmless when it is not shown.
      ..invalidate(mentorWorkspaceProvider);
    Future<bool> settle(Future<Object?> f) =>
        f.then((_) => true, onError: (Object _) => false);
    final results = await Future.wait([
      settle(ref.read(trendsProvider.future)),
      settle(ref.read(homeResearchProvider.future)),
    ]);
    if (!mounted || !results.contains(false)) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(context.t('Some sections could not be refreshed.'))),
    );
  }

  void _open(String href) => unawaited(openWebHref(context, ref, href));

  /// One section = header + skeleton / error / empty / content. A failed or
  /// `unavailable` section only affects itself.
  Widget _section<A, T>({
    required String title,
    required AsyncValue<A> async,
    required HomeSection<T> Function(A value) pick,
    required VoidCallback retry,
    required bool Function(T data) isEmpty,
    required String emptyText,
    required IconData emptyIcon,
    required Widget Function(T data) builder,
    String? emptyActionLabel,
    VoidCallback? onEmptyAction,
    String? Function(T data)? caption,
    VoidCallback? onAll,
    int skeletonRows = 2,
    double skeletonHeight = 72,
    _Show show = _Show.always,
    bool fullBleed = false,
  }) {
    const gutter = EdgeInsets.symmetric(horizontal: 20);
    final ready = async.hasValue && pick(async.requireValue).isReady;
    final filled =
        ready && !isEmpty(pick(async.requireValue).data as T);
    // Home shows what there is: an optional section with nothing in it takes
    // no room (and "To do" only appears when there is something to do).
    if (show == _Show.whenFilled && !filled) return const SizedBox.shrink();
    if (show == _Show.unlessEmpty && ready && !filled) {
      return const SizedBox.shrink();
    }

    final Widget body;
    String? captionText;
    if (async.hasValue) {
      final section = pick(async.requireValue);
      if (!section.isReady) {
        body = HomeSectionError(onRetry: retry, retrying: async.isLoading);
      } else if (isEmpty(section.data as T)) {
        body = HomeEmptyCard(
          text: emptyText,
          icon: emptyIcon,
          actionLabel: emptyActionLabel,
          onAction: onEmptyAction,
        );
      } else {
        captionText = caption?.call(section.data as T);
        body = builder(section.data as T);
      }
    } else if (async.hasError) {
      body = HomeSectionError(onRetry: retry, retrying: async.isLoading);
    } else {
      body = HomeSkeleton(rows: skeletonRows, height: skeletonHeight);
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: gutter,
            child: HomeSectionHeader(
              title: title,
              onAll: onAll,
              caption: captionText,
            ),
          ),
          // A side-scrolling row runs to the screen edges; its own padding
          // lines its first card up with the titles.
          if (fullBleed && filled)
            body
          else
            Padding(padding: gutter, child: body),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final user = ref.watch(currentUserProvider);
    // Trending topics come from the Trends request itself (not the library
    // counts of /home/overview), so Home and Trends never disagree.
    final trends = ref.watch(trendsOverviewProvider(trendsDefaultParams));
    final research = ref.watch(homeResearchProvider);

    void retryTrends() => ref.invalidate(trendsOverviewProvider(trendsDefaultParams));
    void retryResearch() => ref.invalidate(homeResearchProvider);

    final name = research.value?.userName ?? user?.fullName;

    void go(String path) => unawaited(context.push(path));

    final dark = theme.brightness == Brightness.dark;
    // Status bar icons that contrast with the page (B+: no coloured band).
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      // Behind the status bar once the page is scrolled.
      child: LumiStatusBarScrim(
      color: context.lumi.background,
      child: Scaffold(
      body: Stack(
        children: [
          // The web's soft glow behind the top of the page.
          const Positioned(top: 0, left: 0, right: 0, child: LumiAmbientGlow()),
          RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.only(bottom: 24),
          children: [
            HomeHeader(name: name, go: go),
            // Lecturers reach their workspace from the first screen.
            const MentorHomeCard(),
            _section<HomeResearchOverview, List<HomeAttentionItem>>(
              title: context.t('To do'),
              async: research,
              pick: (o) => o.attentionSection,
              retry: retryResearch,
              isEmpty: (d) => d.isEmpty,
              emptyText: context.t('You have nothing to handle.'),
              emptyIcon: LucideIcons.circleCheckBig,
              show: _Show.whenFilled,
              builder: (items) => HomeAttentionList(
                items: items.take(5).toList(),
                onOpen: _open,
              ),
            ),
            _section<TrendsOverview, List<HomeTrendTopic>>(
              title: context.t('Trending topics'),
              async: trends,
              pick: (o) => HomeSection.ready([
                for (final t in sortTopicsByTrend(o.topics).take(6))
                  HomeTrendTopic(
                    topic: t.topic,
                    yearlyBreakdown: t.yearlyBreakdown,
                    classification: t.classification,
                    totalPapers: t.totalPapers,
                  ),
              ]),
              retry: retryTrends,
              isEmpty: (d) => d.isEmpty,
              emptyText: context.t('No trend data yet.'),
              emptyIcon: LucideIcons.chartLine,
              show: _Show.unlessEmpty,
              fullBleed: true,
              skeletonHeight: 160,
              skeletonRows: 1,
              caption: (topics) => homeTrendsAllInsufficient(topics)
                  ? context.t('Not enough yearly data yet to tell whether these topics are rising or falling.')
                  : null,
              onAll: () => go('/trends'),
              builder: (topics) => HomeTrendingCards(
                topics: topics,
                onOpen: () => go('/trends'),
              ),
            ),
            _section<HomeResearchOverview, List<HomeResearchWorkspace>>(
              title: context.t('Continue your research'),
              async: research,
              pick: (o) => o.continueSection,
              retry: retryResearch,
              isEmpty: (d) => d.isEmpty,
              emptyText: context.t('No projects yet. Create or join a project to get started.'),
              emptyIcon: LucideIcons.folderOpen,
              emptyActionLabel: context.t('Go to projects'),
              onEmptyAction: () => context.go('/projects'),
              onAll: () => context.go('/projects'),
              builder: (items) => HomeContinueResearch(
                items: items.take(3).toList(),
                onOpen: _open,
              ),
            ),
            _section<HomeResearchOverview, List<HomeRecommendedPaper>>(
              title: context.t('Suggested papers'),
              async: research,
              pick: (o) => o.recommendations,
              retry: retryResearch,
              isEmpty: (d) => d.isEmpty,
              emptyText: context.t('No suggestions yet. Add topics you are interested in to get suggestions.'),
              emptyIcon: LucideIcons.bookOpen,
              skeletonHeight: 96,
              builder: (items) => HomeRecommendedList(
                items: items,
                onOpen: (p) => go('/paper/${p.id}'),
                onBookmark: (p) => unawaited(togglePaperBookmark(context, p.id)),
              ),
            ),
            // The newest papers are on Explore, with the other things
            // anyone can browse; Home stays about the user.
            _section<HomeResearchOverview, List<HomeCommunityTopic>>(
              title: context.t('Community activity'),
              async: research,
              pick: (o) => o.communityActivity,
              retry: retryResearch,
              isEmpty: (d) => d.isEmpty,
              emptyText: context.t('No community activity yet.'),
              emptyIcon: LucideIcons.messagesSquare,
              show: _Show.unlessEmpty,
              builder: (items) =>
                  HomeCommunityList(items: items, onOpen: _open),
            ),
          ],
        ),
      ),
        ],
      ),
      ),
      ),
    );
  }
}

/// When an optional Home section takes room.
enum _Show {
  /// Loading, error, empty and content alike.
  always,

  /// Not once it is known to be empty.
  unlessEmpty,

  /// Only with something in it (no skeleton, no error of its own).
  whenFilled,
}
