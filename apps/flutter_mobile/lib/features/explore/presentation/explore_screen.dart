import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_controls.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_hero_app_bar.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_list_row.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/core/widgets/paper_row.dart';
import 'package:flutter_mobile/features/bookmarks/presentation/bookmark_toggle.dart';
import 'package:flutter_mobile/features/home/data/home_api.dart';
import 'package:flutter_mobile/features/home/data/home_models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Explore: find and browse papers. The search box first, then the
/// keywords that are moving and the newest papers. Home holds what is
/// yours (to-dos, projects, suggestions) and the trending topics; the
/// analysis tools have their one entry in Home's shortcut row.
class ExploreScreen extends ConsumerWidget {
  const ExploreScreen({super.key});

  /// How many keywords and new papers the tab shows.
  static const int keywordLimit = 8;
  static const int newPapersLimit = 10;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final overview = ref.watch(homeOverviewProvider);
    void go(String path) => unawaited(context.push(path));

    final List<Widget> sections;
    if (overview.hasValue) {
      sections = _sections(context, overview.requireValue, go);
    } else if (overview.hasError) {
      sections = [
        LumiErrorState(
          inline: true,
          retrying: overview.isLoading,
          onRetry: () => ref.invalidate(homeOverviewProvider),
        ),
      ];
    } else {
      sections = const [LumiSkeleton(rows: 4, height: 64)];
    }

    return LumiGlowPage(
      child: Scaffold(
      backgroundColor: Colors.transparent,
      // Search right under the title, the first thing under the thumb.
      appBar: LumiHeroAppBar(
        eyebrow: context.t('Find the right papers'),
        title: context.t('Explore'),
        bottomHeight: 52,
        bottom: LumiSearchButton(
          hint: context.t('Search papers, keywords…'),
          onPressed: () => go('/search'),
        ),
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(homeOverviewProvider),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 24, 20, 24),
          children: [
            ...sections,
            // Tools beyond papers: always reachable, whatever the feed shows.
            const SizedBox(height: 24),
            LumiSectionHeader(title: context.t('Research tools')),
            LumiRowGroup(
              children: [
                LumiListRow(
                  icon: LucideIcons.messageSquareText,
                  iconInTile: true,
                  title: context.t('Manuscripts & Feedback'),
                  subtitle: context.t('Lecturer feedback on the manuscripts you sent'),
                  onTap: () => go('/submissions'),
                ),
                LumiListRow(
                  icon: LucideIcons.calendarDays,
                  iconInTile: true,
                  title: context.t('Conference Submissions'),
                  subtitle: context.t('Open calls for papers and where to submit'),
                  onTap: () => go('/conferences'),
                ),
              ],
            ),
          ],
        ),
      ),
      ),
    );
  }

  List<Widget> _sections(
    BuildContext context,
    HomeOverview data,
    void Function(String) go,
  ) {
    // Only keywords whose rise passed the test are "emerging" here; the
    // full list with its evidence is on Trends.
    final keywords = data.risingKeywords
        .where((k) => k.significant)
        .take(keywordLimit)
        .toList();
    final papers = data.recentPapers.take(newPapersLimit).toList();
    if (keywords.isEmpty && papers.isEmpty) {
      return [
        LumiEmptyState(
          icon: LucideIcons.telescope,
          message: context.t(
            'Nothing to explore yet. Search for a topic to start.',
          ),
          compact: true,
        ),
      ];
    }
    return [
      if (keywords.isNotEmpty) ...[
        LumiSectionHeader(title: context.t('Emerging keywords')),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            // B+: one tint. The strongest riser is filled, the rest are
            // white chips (the list is ordered by the API).
            for (final (i, k) in keywords.indexed)
              Builder(
                builder: (context) {
                  final lumi = context.lumi;
                  final first = i == 0;
                  return LumiPressable(
                    child: ActionChip(
                      label: Text(k.keyword),
                      backgroundColor: first ? lumi.primary : lumi.surface,
                      side: first ? BorderSide.none : BorderSide(color: lumi.line),
                      shape: const StadiumBorder(),
                      labelStyle: Theme.of(context)
                          .textTheme
                          .labelLarge
                          ?.copyWith(
                            color: first ? lumi.onPrimary : lumi.foreground,
                            fontWeight: FontWeight.w600,
                          ),
                      onPressed: () =>
                          go('/search?q=${Uri.encodeComponent(k.keyword)}'),
                    ),
                  );
                },
              ),
          ],
        ),
        const SizedBox(height: 28),
      ],
      if (papers.isNotEmpty) ...[
        LumiSectionHeader(title: context.t('New papers')),
        LumiRowGroup(
          children: [
            for (final (i, p) in papers.indexed)
              LumiRise(
                index: i,
                child: PaperRow(
                id: p.id,
                title: p.title,
                meta: [
                  if (p.authors.isNotEmpty) formatAuthors(p.authors),
                  if (p.venue != null && p.venue!.trim().isNotEmpty) p.venue!,
                  if (p.year != null) '${p.year}',
                ].join(' · '),
                onTap: () => go('/paper/${p.id}'),
                // Saved from the list, as on Home's suggestions.
                onBookmarkTap: () =>
                    unawaited(togglePaperBookmark(context, p.id)),
                ),
              ),
          ],
        ),
      ],
    ];
  }
}
