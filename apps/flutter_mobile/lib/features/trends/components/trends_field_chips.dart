import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/features/trends/data/trend_personal_scope.dart';
import 'package:go_router/go_router.dart';

/// One row of choices: all of the reader's fields, all of IT (second, so that
/// it never hides past the edge), then each field on its own. Shown only when the profile has IT topics.
class TrendsFieldChips extends StatelessWidget {
  const TrendsFieldChips({
    required this.fields,
    required this.mine,
    required this.field,
    required this.onChanged,
    super.key,
  });

  final List<String> fields;

  /// False while all of IT is listed.
  final bool mine;

  /// The one field listed; empty = all of them.
  final String field;
  final void Function({required bool mine, required String field}) onChanged;

  @override
  Widget build(BuildContext context) {
    Widget chip(
      String label, {
      required bool selected,
      required bool mine,
      String field = '',
    }) => Padding(
      padding: const EdgeInsetsDirectional.only(end: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: selected,
        showCheckmark: false,
        onSelected: (_) => onChanged(mine: mine, field: field),
      ),
    );
    return Semantics(
      container: true,
      label: context.t('Topics to show'),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(20, 8, 12, 0),
        child: Row(
          children: [
            chip(
              context.t('My fields'),
              selected: mine && field.isEmpty,
              mine: true,
            ),
            chip(context.t('All IT'), selected: !mine, mine: false),
            // With a single field, "My fields" already is that field.
            if (fields.length > 1)
              for (final f in fields)
                chip(f, selected: mine && field == f, mine: true, field: f),
          ],
        ),
      ),
    );
  }
}

/// What the list covers and why: the fields no topic matches, or the reason
/// all of IT is shown. Nothing when there is nothing to say.
class TrendsScopeNote extends StatelessWidget {
  const TrendsScopeNote({required this.scope, required this.mine, super.key});

  final TrendPersonalScope? scope;
  final bool mine;

  @override
  Widget build(BuildContext context) {
    final s = scope;
    if (s == null) return const SizedBox.shrink();
    final text = switch (s.status) {
      TrendPersonalStatus.matched when mine => [
        context.t(
          'Trend verdicts and forecasts are still measured across all of IT.',
        ),
        if (s.unmatched.isNotEmpty)
          context.t('Not linked to any Trends topic yet: {{fields}}.', {
            'fields': s.unmatched.join(', '),
          }),
      ].join(' '),
      TrendPersonalStatus.tooFew => context.t(
        'Trends covers IT only and has too few topics for your fields, so all IT topics are shown.',
      ),
      TrendPersonalStatus.noProfile => context.t(
        'Add research interests to see the trends closest to your work.',
      ),
      TrendPersonalStatus.unavailable => context.t(
        'Your fields could not be matched right now, so all IT topics are shown.',
      ),
      _ => null,
    };
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            text,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: context.lumi.foregroundSecondary,
            ),
          ),
          if (s.status == TrendPersonalStatus.noProfile ||
              s.status == TrendPersonalStatus.tooFew)
            TextButton(
              style: TextButton.styleFrom(padding: EdgeInsets.zero),
              onPressed: () => unawaited(context.push('/account')),
              child: Text(context.t('Edit interests')),
            ),
        ],
      ),
    );
  }
}
