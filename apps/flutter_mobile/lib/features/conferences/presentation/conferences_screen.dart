import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_controls.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_hero_app_bar.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/features/conferences/data/conferences_api.dart';
import 'package:flutter_mobile/features/conferences/presentation/conference_card.dart';
import 'package:flutter_mobile/features/conferences/presentation/conference_filter_sheet.dart';
import 'package:flutter_mobile/features/conferences/presentation/conference_recommendations_view.dart';
import 'package:flutter_mobile/features/conferences/providers/conference_list_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

enum _View { calls, ai }

/// Conference Submissions (web `/conferences`): open calls with filters, and
/// AI advice on where to submit active projects.
class ConferencesScreen extends ConsumerStatefulWidget {
  const ConferencesScreen({super.key});

  @override
  ConsumerState<ConferencesScreen> createState() => _ConferencesScreenState();
}

class _ConferencesScreenState extends ConsumerState<ConferencesScreen> {
  _View _view = _View.calls;
  final _search = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  ConferenceFilters get _filters => ref.read(conferenceListProvider).filters;

  void _onSearch(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      ref
          .read(conferenceListProvider.notifier)
          .setFilters(_filters.copyWith(q: value));
    });
  }

  Future<void> _openFilters(ConferenceStats? stats) async {
    final next = await showConferenceFilterSheet(
      context,
      initial: _filters,
      areas: stats?.areas ?? const [],
      countries: stats?.countries ?? const [],
    );
    if (next != null && mounted) {
      ref.read(conferenceListProvider.notifier).setFilters(next);
    }
  }

  @override
  Widget build(BuildContext context) {
    return LumiPageScaffold(
      appBar: LumiHeroAppBar(
        title: context.t('Conference Submissions'),
        bottomHeight: 52,
        bottom: LumiSegmentedTabs<_View>(
          options: [
            (_View.calls, context.t('Open calls')),
            (_View.ai, context.t('AI recommendations')),
          ],
          selected: _view,
          onChanged: (v) => setState(() => _view = v),
        ),
      ),
      body: _view == _View.ai
          ? const ConferenceRecommendationsView()
          : _calls(context),
    );
  }

  Widget _calls(BuildContext context) {
    final state = ref.watch(conferenceListProvider);
    final stats = ref
        .watch(
          conferenceStatsProvider(state.filters.copyWith(sort: 'deadline')),
        )
        .value;
    final theme = Theme.of(context);
    final header = <Widget>[
      Row(
        // The filter button lines up with the field, not with its label.
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: LumiTextField(
              label: context.t('Search conferences'),
              hintText: context.t('Search by name, acronym or topic'),
              controller: _search,
              prefixIcon: LucideIcons.search,
              textInputAction: TextInputAction.search,
              onChanged: _onSearch,
            ),
          ),
          const SizedBox(width: 8),
          LumiFilterButton(
            activeCount: state.filters.activeCount,
            onPressed: () => unawaited(_openFilters(stats)),
          ),
        ],
      ),
      const SizedBox(height: 12),
      if (!state.loading && state.error == null)
        Text(
          context.t('{{count}} conferences', {'count': state.total}),
          style: theme.textTheme.titleMedium,
        ),
      const SizedBox(height: 8),
    ];

    final Widget content;
    if (state.loading) {
      content = const LumiSkeleton(rows: 3, height: 220);
    } else if (state.error != null) {
      content = LumiErrorState(
        message: context.t(failureMessageKey(state.error!)),
        onRetry: () =>
            unawaited(ref.read(conferenceListProvider.notifier).refresh()),
      );
    } else if (state.items.isEmpty) {
      content = LumiEmptyState(
        icon: LucideIcons.calendarX,
        message: context.t('No conference matches these filters.'),
        compact: true,
      );
    } else {
      content = const SizedBox.shrink();
    }

    return RefreshIndicator(
      onRefresh: () => ref.read(conferenceListProvider.notifier).refresh(),
      child: NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.extentAfter < 600) {
            unawaited(ref.read(conferenceListProvider.notifier).loadMore());
          }
          return false;
        },
        child: ListView.builder(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
          itemCount: header.length + 1 + state.items.length + 1,
          itemBuilder: (context, index) {
            if (index < header.length) return header[index];
            if (index == header.length) return content;
            final item = index - header.length - 1;
            if (item < state.items.length) {
              return Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: ConferenceCard(
                  key: ValueKey(state.items[item].id),
                  conference: state.items[item],
                ),
              );
            }
            if (state.loadingMore) {
              return const LumiSkeleton(rows: 1, height: 120);
            }
            if (state.moreError) {
              return LumiErrorState(
                inline: true,
                onRetry: () => unawaited(
                  ref.read(conferenceListProvider.notifier).loadMore(),
                ),
              );
            }
            return const SizedBox.shrink();
          },
        ),
      ),
    );
  }
}
