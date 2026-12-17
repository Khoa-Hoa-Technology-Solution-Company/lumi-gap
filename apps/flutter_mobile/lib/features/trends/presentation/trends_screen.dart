import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_controls.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/trends/components/trends_ai_tab.dart';
import 'package:flutter_mobile/features/trends/components/trends_compare_tab.dart';
import 'package:flutter_mobile/features/trends/components/trends_emerging_tab.dart';
import 'package:flutter_mobile/features/trends/components/trends_field_chips.dart';
import 'package:flutter_mobile/features/trends/components/trends_forecast_tab.dart';
import 'package:flutter_mobile/features/trends/components/trends_scope_tab.dart';
import 'package:flutter_mobile/features/trends/components/trends_signals_tab.dart';
import 'package:flutter_mobile/features/trends/data/trend_personal_scope.dart';
import 'package:flutter_mobile/features/trends/data/trends_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

enum _TrendsTab { signals, forecast, compare, explain }

final int _defaultYearFrom = scopeDefaultYearFrom;
final int _defaultYearTo = scopeDefaultYearTo;
const int _defaultMinPapers = scopeDefaultMinPapers;

/// The scope Trends opens with. Home lists the first topics of this same
/// request, so both screens show the same papers, verdicts and order: those
/// of the reader's own research fields.
final TrendsOverviewParams trendsDefaultParams = TrendsOverviewParams(
  yearFrom: _defaultYearFrom,
  yearTo: _defaultYearTo,
  minPapers: _defaultMinPapers,
  sortBy: 'trend',
  limit: 30,
  mine: true,
);

/// How many parts of [p] differ from the default scope: the badge on the
/// Scope button.
int trendScopeActiveCount(TrendsOverviewParams p) {
  final f = p.scopeFilters;
  return [
    (p.yearFrom ?? _defaultYearFrom) != _defaultYearFrom ||
        (p.yearTo ?? _defaultYearTo) != _defaultYearTo,
    (p.minPapers ?? _defaultMinPapers) != _defaultMinPapers,
    f.paperKinds.isNotEmpty,
    f.openAccessStatuses.isNotEmpty,
    f.subfieldIds.isNotEmpty,
    p.sizeBands.isNotEmpty,
  ].where((changed) => changed).length;
}

class TrendsScreen extends ConsumerStatefulWidget {
  const TrendsScreen({super.key});

  @override
  ConsumerState<TrendsScreen> createState() => _TrendsScreenState();
}

class _TrendsScreenState extends ConsumerState<TrendsScreen> {
  _TrendsTab _tab = _TrendsTab.signals;

  int _yearFrom = _defaultYearFrom;
  int _yearTo = _defaultYearTo;
  int _minPapers = _defaultMinPapers;
  // Verdict order (rising first), the only ranking besides total papers.
  final String _sortBy = 'trend';
  TrendScopeFilters _scopeFilters = const TrendScopeFilters();
  List<String> _sizeBands = const [];

  // The reader's own fields come first; all of IT is one tap away.
  bool _mineChosen = true;
  String _field = '';

  // A subfield filter names part of all of IT, so it replaces "my fields".
  bool get _mine =>
      _mineChosen &&
      _scopeFilters.subfieldIds.isEmpty &&
      _scopeFilters.topicIds.isEmpty;

  // The forecast is only asked for once its tab has been opened, then kept
  // like the other tabs.
  bool _forecastOpened = false;

  String? _aiTabInitialTopic;

  TrendsOverviewParams get _params => TrendsOverviewParams(
    yearFrom: _yearFrom,
    yearTo: _yearTo,
    minPapers: _minPapers,
    sortBy: _sortBy,
    limit: 30,
    scopeFilters: _scopeFilters,
    sizeBands: _sizeBands,
    mine: _mine,
    field: _mine ? _field : '',
  );

  void _chooseFields({required bool mine, required String field}) =>
      setState(() {
        _mineChosen = mine;
        _field = field;
        if (mine) {
          final f = _scopeFilters;
          _scopeFilters = TrendScopeFilters(
            paperKinds: f.paperKinds,
            openAccessStatuses: f.openAccessStatuses,
          );
        }
      });

  void _openEmerging() => unawaited(
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) => LumiPageScaffold(
          appBar: AppBar(title: Text(context.t('Emerging keywords'))),
          body: TrendsEmergingTab(params: _params),
        ),
      ),
    ),
  );

  void _explain(String topic) => setState(() {
    _aiTabInitialTopic = topic;
    _tab = _TrendsTab.explain;
  });

  void _apply(TrendsOverviewParams p) => setState(() {
    _yearFrom = p.yearFrom ?? _defaultYearFrom;
    _yearTo = p.yearTo ?? _defaultYearTo;
    _minPapers = p.minPapers ?? _defaultMinPapers;
    _scopeFilters = p.scopeFilters;
    _sizeBands = p.sizeBands;
  });

  Future<void> _openScope(TrendsOverview? overview) async {
    if (overview == null) return;
    final picked = await showModalBottomSheet<TrendsOverviewParams>(
      // Over the bottom navigation bar, dimming it too.
      useRootNavigator: true,
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _ScopeSheet(overview: overview, params: _params),
    );
    if (picked != null && mounted) _apply(picked);
  }

  @override
  Widget build(BuildContext context) {
    final params = _params;
    final query = ref.watch(trendsOverviewProvider(params));
    final active = trendScopeActiveCount(params);
    final scope = ref.watch(trendPersonalScopeProvider).value;
    // The chosen field may leave the profile while this screen is open.
    ref.listen(trendPersonalScopeProvider, (_, next) {
      final fields = next.value?.fields;
      if (fields != null && _field.isNotEmpty && !fields.contains(_field)) {
        setState(() => _field = '');
      }
    });

    return LumiPageScaffold(
      appBar: AppBar(
        title: Text(context.t('Trends')),
        actions: [
          LumiFilterButton(
            activeCount: active,
            onPressed: () => _openScope(query.value),
          ),
          const SizedBox(width: 12),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
            child: LumiSegmentedTabs<_TrendsTab>(
              options: [
                (_TrendsTab.signals, context.t('Signals')),
                (_TrendsTab.forecast, context.t('Forecast')),
                (_TrendsTab.compare, context.t('Compare')),
                (_TrendsTab.explain, context.t('Explain')),
              ],
              selected: _tab,
              onChanged: (t) => setState(() {
                _tab = t;
                if (t == _TrendsTab.forecast) _forecastOpened = true;
              }),
            ),
          ),
          if (scope?.status == TrendPersonalStatus.matched)
            TrendsFieldChips(
              fields: scope!.fields,
              mine: _mine,
              field: _field,
              onChanged: _chooseFields,
            ),
          Expanded(
            // The forecast is its own request: it shows even when the
            // overview fails, and the other way round.
            child: IndexedStack(
              index: _tab == _TrendsTab.forecast ? 1 : 0,
              sizing: StackFit.expand,
              children: [
                _overviewTabs(query, params, scope),
                if (_forecastOpened)
                  TrendsForecastTab(
                    mine: _mine,
                    field: _mine ? _field : '',
                    onFieldChanged: (f) => _chooseFields(mine: true, field: f),
                    onExplainTopic: _explain,
                    onOpenEmerging: _openEmerging,
                  )
                else
                  const SizedBox.shrink(),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _overviewTabs(
    AsyncValue<TrendsOverview> query,
    TrendsOverviewParams params,
    TrendPersonalScope? scope,
  ) => query.when(
    // Each tab keeps its state (typed topics, a chosen chart) when another
    // one is shown.
    data: (overview) => IndexedStack(
      index: switch (_tab) {
        _TrendsTab.compare => 1,
        _TrendsTab.explain => 2,
        _ => 0,
      },
      children: [
        RefreshIndicator(
          onRefresh: () {
            ref.invalidate(trendPersonalScopeProvider);
            return ref.refresh(trendsOverviewProvider(params).future);
          },
          child: TrendsSignalsTab(
            overview: overview,
            params: params,
            onExplainTopic: _explain,
            note: TrendsScopeNote(scope: scope, mine: _mine),
          ),
        ),
        TrendsCompareTab(
          overview: overview,
          params: params,
          onExplainTopic: _explain,
        ),
        TrendsAiTab(
          overview: overview,
          params: params,
          initialTopic: _aiTabInitialTopic,
        ),
      ],
    ),
    // The shape of Signals: the strongest topic, then its rows.
    loading: () =>
        const LumiPageSkeleton(leadHeight: 240, rows: 5, height: 64),
    error: (error, _) => LumiErrorState(
      message: context.t(failureMessageKey(error)),
      retrying: query.isLoading,
      onRetry: () => ref.invalidate(trendsOverviewProvider(params)),
    ),
  );
}

/// The scope editor in a sheet. It edits a copy: nothing changes on the
/// screen until "Apply"; closing it another way keeps the old scope.
class _ScopeSheet extends StatefulWidget {
  const _ScopeSheet({required this.overview, required this.params});

  final TrendsOverview overview;
  final TrendsOverviewParams params;

  @override
  State<_ScopeSheet> createState() => _ScopeSheetState();
}

class _ScopeSheetState extends State<_ScopeSheet> {
  late TrendsOverviewParams _draft = widget.params;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.9,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 8, 0),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    context.t('Scope'),
                    style: theme.textTheme.titleLarge,
                  ),
                ),
                IconButton(
                  tooltip: context.t('Close'),
                  icon: const Icon(LucideIcons.x),
                  onPressed: () => Navigator.pop(context),
                ),
              ],
            ),
          ),
          Expanded(
            child: TrendsScopeTab(
              overview: widget.overview,
              params: _draft,
              onChanged: (p) => setState(() => _draft = p),
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () => Navigator.pop(context, _draft),
                  child: Text(context.t('Apply')),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
