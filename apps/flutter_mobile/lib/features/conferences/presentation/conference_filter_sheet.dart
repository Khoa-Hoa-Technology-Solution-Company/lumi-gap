import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/features/conferences/data/conferences_api.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Opens the filters of the web `ConferenceFilters` on a copy of [initial].
/// Null when closed without "Apply": nothing changes then.
Future<ConferenceFilters?> showConferenceFilterSheet(
  BuildContext context, {
  required ConferenceFilters initial,
  required List<String> areas,
  required List<String> countries,
}) => showModalBottomSheet<ConferenceFilters>(
  // Over the bottom navigation bar, dimming it too.
  useRootNavigator: true,
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (_) => _ConferenceFilterSheet(
    initial: initial,
    areas: areas,
    countries: countries,
  ),
);

final _deadlineWindows = <(int?, String)>[
  (null, tk('Any deadline')),
  (7, tk('Within 7 days')),
  (30, tk('Within 30 days')),
  (90, tk('Within 90 days')),
  (180, tk('Within 6 months')),
];

final _sorts = <(String, String)>[
  ('deadline', tk('Nearest deadline')),
  ('rank', tk('Highest ranking')),
  ('recent', tk('Recently updated')),
];

class _ConferenceFilterSheet extends StatefulWidget {
  const _ConferenceFilterSheet({
    required this.initial,
    required this.areas,
    required this.countries,
  });

  final ConferenceFilters initial;
  final List<String> areas;
  final List<String> countries;

  @override
  State<_ConferenceFilterSheet> createState() => _ConferenceFilterSheetState();
}

class _ConferenceFilterSheetState extends State<_ConferenceFilterSheet> {
  late ConferenceFilters _draft = widget.initial;

  /// Bumped by "Clear filters" so the dropdowns rebuild with the reset value.
  int _resets = 0;

  /// A value the catalogue no longer lists still shows (and can be cleared).
  List<String> _withCurrent(List<String> options, String current) =>
      current.isEmpty || options.contains(current)
      ? options
      : [current, ...options];

  Widget _dropdown<T>({
    required String label,
    required T value,
    required List<(T, String)> items,
    required ValueChanged<T> onChanged,
  }) => DropdownButtonFormField<T>(
    icon: const Icon(LucideIcons.chevronDown, size: 20),
    key: ValueKey('$label-$_resets'),
    initialValue: value,
    isExpanded: true,
    decoration: InputDecoration(labelText: label),
    items: [
      for (final (v, text) in items)
        DropdownMenuItem(
          value: v,
          child: Text(text, overflow: TextOverflow.ellipsis),
        ),
    ],
    onChanged: (v) => onChanged(v as T),
  );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final areas = _withCurrent(widget.areas, _draft.area);
    final countries = _withCurrent(widget.countries, _draft.country);
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.85,
      maxChildSize: 0.95,
      builder: (context, controller) => Column(
        children: [
          Expanded(
            child: ListView(
              controller: controller,
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        context.t('Conference filters'),
                        style: theme.textTheme.titleLarge,
                      ),
                    ),
                    TextButton(
                      onPressed: _draft.activeCount == 0
                          ? null
                          : () => setState(() {
                              _draft = _draft.cleared();
                              _resets++;
                            }),
                      child: Text(context.t('Clear filters')),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _dropdown<String>(
                  label: context.t('Sort by'),
                  value: _draft.sort,
                  items: [
                    for (final (v, label) in _sorts) (v, context.t(label)),
                  ],
                  onChanged: (v) =>
                      setState(() => _draft = _draft.copyWith(sort: v)),
                ),
                const SizedBox(height: 16),
                _dropdown<String>(
                  label: context.t('Research area'),
                  value: _draft.area,
                  items: [
                    ('', context.t('All research areas')),
                    for (final a in areas) (a, a),
                  ],
                  onChanged: (v) =>
                      setState(() => _draft = _draft.copyWith(area: v)),
                ),
                const SizedBox(height: 16),
                _dropdown<String>(
                  label: context.t('Country'),
                  value: _draft.country,
                  items: [
                    ('', context.t('All countries')),
                    for (final c in countries) (c, c),
                  ],
                  onChanged: (v) =>
                      setState(() => _draft = _draft.copyWith(country: v)),
                ),
                const SizedBox(height: 16),
                _dropdown<String>(
                  label: context.t('Paper type'),
                  value: _draft.paperType,
                  items: [
                    ('', context.t('All paper types')),
                    for (final type in conferencePaperTypes)
                      (type, context.t(paperTypeLabels[type]!)),
                  ],
                  onChanged: (v) =>
                      setState(() => _draft = _draft.copyWith(paperType: v)),
                ),
                const SizedBox(height: 16),
                _dropdown<int?>(
                  label: context.t('Deadline window'),
                  value: _draft.deadlineWithinDays,
                  items: [
                    for (final (v, label) in _deadlineWindows)
                      (v, context.t(label)),
                  ],
                  onChanged: (v) => setState(
                    () => _draft = _draft.copyWith(deadlineWithinDays: () => v),
                  ),
                ),
                const SizedBox(height: 20),
                Text(context.t('CORE rank'), style: theme.textTheme.titleSmall),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final rank in conferenceCoreRanks)
                      FilterChip(
                        label: Text(context.t(rankLabels[rank]!)),
                        selected: _draft.coreRank.contains(rank),
                        onSelected: (on) => setState(
                          () => _draft = _draft.copyWith(
                            coreRank: on
                                ? [..._draft.coreRank, rank]
                                : _draft.coreRank
                                      .where((r) => r != rank)
                                      .toList(),
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(context.t('Scopus-indexed only')),
                  value: _draft.scopusOnly,
                  onChanged: (v) =>
                      setState(() => _draft = _draft.copyWith(scopusOnly: v)),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(context.t('Include closed calls')),
                  value: _draft.includeClosed,
                  onChanged: (v) => setState(
                    () => _draft = _draft.copyWith(includeClosed: v),
                  ),
                ),
              ],
            ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              border: Border(top: BorderSide(color: lumi.line)),
            ),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () => Navigator.of(context).pop(_draft),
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
