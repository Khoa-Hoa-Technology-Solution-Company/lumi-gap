import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/features/conferences/data/conferences_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// "28 Jan 2027" style date; a date without a time is that calendar day
/// wherever the phone is (web `formatConferenceDate`).
String? conferenceDate(String? value, AppLocale locale) {
  if (value == null || value.isEmpty) return null;
  final parsed = DateTime.tryParse(value);
  if (parsed == null) return null;
  final day = value.length == 10
      ? DateTime(parsed.year, parsed.month, parsed.day)
      : parsed;
  return formatShortDate(day, locale);
}

String? conferenceDateRange(String? start, String? end, AppLocale locale) {
  final from = conferenceDate(start, locale);
  final to = conferenceDate(end, locale);
  if (from != null && to != null && from != to) return '$from – $to';
  return from ?? to;
}

/// Deadline status as on the web `DeadlinePill`.
class ConferenceDeadlineChip extends StatelessWidget {
  const ConferenceDeadlineChip({required this.conference, super.key});
  final Conference conference;

  @override
  Widget build(BuildContext context) {
    final c = conference;
    final label = c.closed
        ? context.t('Closed')
        : c.daysUntilDeadline == 0
        ? context.t('Due today')
        : c.abstractIsNext
        ? context.plural(
            c.daysUntilDeadline,
            one: 'Abstract due in {{count}} day',
            other: 'Abstract due in {{count}} days',
          )
        : context.plural(
            c.daysUntilDeadline,
            one: '{{count}} day left',
            other: '{{count}} days left',
          );
    final tone = switch (c.deadlineState) {
      'CLOSED' => LumiChipTone.neutral,
      'CLOSING_SOON' => LumiChipTone.warning,
      _ => LumiChipTone.success,
    };
    return LumiChip(label: label, tone: tone);
  }
}

const _scopus = 'Scopus'; // i18n-ignore: index name, the same in every language

/// CORE rank, CCF rank and Scopus badges.
class ConferenceRankChips extends StatelessWidget {
  const ConferenceRankChips({required this.conference, super.key});
  final Conference conference;

  @override
  Widget build(BuildContext context) {
    final c = conference;
    final rank = LumiChip(
      label: context.t(conferenceRankLabel(c.coreRank)),
      tone: c.coreRank == null ? LumiChipTone.neutral : LumiChipTone.primary,
    );
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        if (c.rankSource == null)
          rank
        else
          Tooltip(
            message: context.t('Ranking source: {{source}}', {
              'source': c.rankSource,
            }),
            child: rank,
          ),
        if (c.ccfRank != null)
          LumiChip(label: context.t('CCF {{rank}}', {'rank': c.ccfRank})),
        if (c.scopusIndexed)
          const LumiChip(label: _scopus, tone: LumiChipTone.success),
      ],
    );
  }
}

class ConferenceCard extends ConsumerStatefulWidget {
  const ConferenceCard({required this.conference, super.key});
  final Conference conference;

  @override
  ConsumerState<ConferenceCard> createState() => _ConferenceCardState();
}

class _ConferenceCardState extends ConsumerState<ConferenceCard> {
  static const _topicPreview = 8;
  bool _allTopics = false;

  Future<void> _open(String url) async {
    final uri = Uri.tryParse(url);
    final messenger = ScaffoldMessenger.of(context);
    final failed = context.t('Could not open the link.');
    var opened = false;
    // Only web pages: never another scheme coming from the data.
    if (uri != null && (uri.scheme == 'https' || uri.scheme == 'http')) {
      try {
        opened = await ref.read(urlOpenerProvider)(uri);
      } on Object catch (_) {}
    }
    if (!opened) messenger.showSnackBar(SnackBar(content: Text(failed)));
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.conference;
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final locale = context.appLocale;
    final muted = theme.textTheme.bodySmall?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final topics = _allTopics
        ? c.topics
        : c.topics.take(_topicPreview).toList();
    final dates = [
      (tk('Abstract'), conferenceDate(c.abstractDeadline, locale)),
      (tk('Full paper'), conferenceDate(c.submissionDeadline, locale)),
      (tk('Notification'), conferenceDate(c.notificationDate, locale)),
      (
        tk('Conference'),
        conferenceDateRange(c.eventStartDate, c.eventEndDate, locale),
      ),
    ];

    return Opacity(
      opacity: c.closed ? 0.75 : 1,
      child: LumiCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text.rich(
              TextSpan(
                text: c.acronym,
                children: [
                  if (c.edition != null)
                    TextSpan(
                      text: ' ${c.edition}',
                      style: TextStyle(color: lumi.foregroundSecondary),
                    ),
                ],
              ),
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              c.name,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            ),
            const SizedBox(height: 8),
            // The deadline first: it decides whether the call is still worth
            // reading. A Wrap, so long labels move to the next line.
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                ConferenceDeadlineChip(conference: c),
                ConferenceRankChips(conference: c),
              ],
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 16,
              runSpacing: 8,
              children: [
                for (final (label, value) in dates)
                  SizedBox(
                    width: 132,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(context.t(label), style: muted),
                        Text(
                          value ?? '—',
                          style: theme.textTheme.bodyMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
            if (!c.datesConfirmed) ...[
              const SizedBox(height: 12),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    LucideIcons.triangleAlert,
                    size: 16,
                    color: lumi.warning,
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      context.t(
                        'Estimated dates. Check the official call for papers before planning your submission.',
                      ),
                      style: theme.textTheme.bodySmall,
                    ),
                  ),
                ],
              ),
            ],
            if (c.source == 'CCFDDL' && c.lastSyncedAt != null) ...[
              const SizedBox(height: 8),
              Text(
                context.t(
                  'Deadlines synced automatically from ccf-deadlines on {{date}}. Check the official call for papers.',
                  {
                    'date': conferenceDate(c.lastSyncedAt, locale) ?? '',
                  },
                ),
                style: muted,
              ),
            ],
            if (c.topics.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(context.t('Accepted topics'), style: muted),
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  for (final topic in topics) LumiChip(label: topic),
                  if (c.topics.length > _topicPreview)
                    TextButton(
                      onPressed: () => setState(() => _allTopics = !_allTopics),
                      child: Text(
                        _allTopics
                            ? context.t('Show less')
                            : context.t('+{{count}} more', {
                                'count': c.topics.length - _topicPreview,
                              }),
                      ),
                    ),
                ],
              ),
            ],
            if (c.paperTypes.isNotEmpty || c.pageLimit != null) ...[
              const SizedBox(height: 12),
              Text(context.t('Paper types'), style: muted),
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final type in c.paperTypes)
                    LumiChip(label: context.t(paperTypeLabels[type] ?? type)),
                ],
              ),
              if (c.pageLimit != null) ...[
                const SizedBox(height: 4),
                Text(c.pageLimit!, style: muted),
              ],
            ],
            if (c.indexing.isNotEmpty || c.publisher != null) ...[
              const SizedBox(height: 12),
              Text(context.t('Indexing and publisher'), style: muted),
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final index in c.indexing)
                    LumiChip(label: indexingLabels[index] ?? index),
                ],
              ),
              if (c.publisher != null) ...[
                const SizedBox(height: 4),
                Text(c.publisher!, style: muted),
              ],
            ],
            const SizedBox(height: 12),
            Divider(height: 1, color: lumi.line),
            const SizedBox(height: 8),
            Wrap(
              spacing: 12,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _IconText(
                  icon: LucideIcons.mapPin,
                  text: c.location.isEmpty
                      ? context.t('Location to be announced')
                      : c.location,
                ),
                _IconText(
                  icon: LucideIcons.globe,
                  text: context.t(formatLabels[c.format] ?? c.format),
                ),
                for (final area in c.researchAreas.take(3))
                  Text(area, style: muted),
              ],
            ),
            if (c.cfpUrl != null || c.websiteUrl != null)
              Wrap(
                spacing: 8,
                children: [
                  if (c.cfpUrl != null)
                    TextButton.icon(
                      onPressed: () => unawaited(_open(c.cfpUrl!)),
                      icon: const Icon(LucideIcons.arrowUpRight, size: 16),
                      label: Text(context.t('Call for papers')),
                    ),
                  if (c.websiteUrl != null)
                    TextButton.icon(
                      onPressed: () => unawaited(_open(c.websiteUrl!)),
                      icon: const Icon(LucideIcons.arrowUpRight, size: 16),
                      label: Text(context.t('Website')),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _IconText extends StatelessWidget {
  const _IconText({required this.icon, required this.text});
  final IconData icon;
  final String text;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 16, color: lumi.foregroundSecondary),
        const SizedBox(width: 4),
        Flexible(
          child: Text(
            text,
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: lumi.foregroundSecondary),
          ),
        ),
      ],
    );
  }
}
