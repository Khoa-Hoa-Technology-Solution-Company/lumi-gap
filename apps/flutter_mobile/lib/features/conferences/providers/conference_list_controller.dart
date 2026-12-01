import 'dart:async';

import 'package:flutter_mobile/features/conferences/data/conferences_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

class ConferenceListState {
  const ConferenceListState({
    this.filters = const ConferenceFilters(),
    this.items = const [],
    this.page = 0,
    this.totalPages = 1,
    this.total = 0,
    this.loading = true,
    this.loadingMore = false,
    this.error,
    this.moreError = false,
  });

  final ConferenceFilters filters;
  final List<Conference> items;

  /// Last page loaded (0: none yet).
  final int page;
  final int totalPages;
  final int total;

  /// First page in flight (the list shows a skeleton).
  final bool loading;
  final bool loadingMore;

  /// The first page failed (the list shows the error state).
  final Object? error;

  /// A later page failed (a retry row at the end; loaded items stay).
  final bool moreError;

  bool get hasMore => page < totalPages;

  ConferenceListState copyWith({
    ConferenceFilters? filters,
    List<Conference>? items,
    int? page,
    int? totalPages,
    int? total,
    bool? loading,
    bool? loadingMore,
    Object? Function()? error,
    bool? moreError,
  }) => ConferenceListState(
    filters: filters ?? this.filters,
    items: items ?? this.items,
    page: page ?? this.page,
    totalPages: totalPages ?? this.totalPages,
    total: total ?? this.total,
    loading: loading ?? this.loading,
    loadingMore: loadingMore ?? this.loadingMore,
    error: error != null ? error() : this.error,
    moreError: moreError ?? this.moreError,
  );
}

final NotifierProvider<ConferenceListController, ConferenceListState>
conferenceListProvider =
    NotifierProvider.autoDispose<ConferenceListController, ConferenceListState>(
      ConferenceListController.new,
    );

/// Open calls, page by page as the list scrolls (the web pages with buttons;
/// same query and order). A new filter set restarts at page 1 and any answer
/// for an older set is ignored, so a slow response never mixes two lists.
class ConferenceListController extends Notifier<ConferenceListState> {
  int _generation = 0;

  @override
  ConferenceListState build() {
    unawaited(_loadFirst(const ConferenceFilters()));
    return const ConferenceListState();
  }

  void setFilters(ConferenceFilters filters) {
    if (filters == state.filters && state.error == null) return;
    unawaited(_loadFirst(filters));
  }

  Future<void> refresh() => _loadFirst(state.filters);

  Future<void> _loadFirst(ConferenceFilters filters) async {
    final generation = ++_generation;
    state = ConferenceListState(filters: filters);
    try {
      final page = await ref
          .read(conferencesApiProvider)
          .list(filters, page: 1);
      if (generation != _generation) return;
      state = state.copyWith(
        items: page.items,
        page: 1,
        totalPages: page.totalPages,
        total: page.total,
        loading: false,
      );
    } on Object catch (e) {
      if (generation != _generation) return;
      state = state.copyWith(loading: false, error: () => e);
    }
  }

  /// Next page, once at a time; ignored while loading or at the end.
  Future<void> loadMore() async {
    if (state.loading ||
        state.loadingMore ||
        !state.hasMore ||
        state.error != null) {
      return;
    }
    final generation = _generation;
    final next = state.page + 1;
    state = state.copyWith(loadingMore: true, moreError: false);
    try {
      final page = await ref
          .read(conferencesApiProvider)
          .list(state.filters, page: next);
      if (generation != _generation) return;
      // A conference may move between pages while scrolling (a deadline
      // passes): never show it twice.
      final seen = state.items.map((c) => c.id).toSet();
      state = state.copyWith(
        items: [...state.items, ...page.items.where((c) => seen.add(c.id))],
        page: next,
        totalPages: page.totalPages,
        total: page.total,
        loadingMore: false,
      );
    } on Object catch (_) {
      if (generation != _generation) return;
      state = state.copyWith(loadingMore: false, moreError: true);
    }
  }
}
