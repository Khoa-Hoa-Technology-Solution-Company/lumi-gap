import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/theme/lumi_tints.dart';
import 'package:flutter_mobile/core/utils/haptics.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_action_sheet.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/features/papers/data/papers_models.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// One search hit: title, authors, a line of facts and a save button. The
/// row opens the paper, where adding to a project and citing are.
class SearchResultCard extends StatelessWidget {
  const SearchResultCard({
    required this.paper,
    required this.saved,
    required this.savingBookmark,
    required this.onBookmarkTap,
    required this.onTap,
    super.key,
  });

  final Paper paper;

  /// Null while the reader's bookmarks are not loaded: the icon then makes
  /// no claim either way.
  final bool? saved;
  final bool savingBookmark;
  final VoidCallback onBookmarkTap;
  final VoidCallback onTap;

  /// Only the save button reaches into the right margin; text keeps 16.
  static const _textEnd = EdgeInsetsDirectional.only(end: 12);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final authors = paper.authors.map((a) => a.displayName).join(', ');
    // Some sources list every name of a conference: cut it short, or the
    // citation count ends up four lines down.
    final fullVenue = (paper.journalName?.trim() ?? '').characters;
    final venue = fullVenue.length > 60
        ? '${fullVenue.take(60).toString().trimRight()}…'
        : fullVenue.toString();
    // Only what the paper really has: a missing year or venue is left out.
    final meta = [
      if (paper.publicationYear > 0) '${paper.publicationYear}',
      if (venue.isNotEmpty) venue,
      context.plural(
        paper.citationCount,
        one: '{{count}} citation',
        other: '{{count}} citations',
      ),
    ].join(' · ');
    final isSaved = saved ?? false;

    // The app's card surface (LumiCard): radius 20, soft shadow in light
    // mode, hairline border in dark mode.
    const radius = BorderRadius.all(Radius.circular(LumiElevation.cardRadius));
    final brightness = theme.brightness;

    // Long-press: the same two actions as the row tap and the save button.
    Future<void> showActions() async {
      final action = await showLumiActionSheet<String>(
        context,
        title: paper.title,
        actions: [
          LumiSheetAction(
            value: 'open',
            label: context.t('Open'),
            icon: LucideIcons.arrowUpRight,
          ),
          if (saved != null)
            LumiSheetAction(
              value: 'bookmark',
              label: isSaved
                  ? context.t('Remove bookmark')
                  : context.t('Bookmark'),
              icon: isSaved
                  ? LucideIcons.bookmarkMinus
                  : LucideIcons.bookmark,
              enabled: !savingBookmark,
            ),
        ],
      );
      switch (action) {
        case 'open':
          onTap();
        case 'bookmark':
          onBookmarkTap();
      }
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: radius,
          boxShadow: LumiElevation.card(brightness),
        ),
        child: Material(
          color: lumi.surface,
          shape: RoundedRectangleBorder(
            borderRadius: radius,
            side: brightness == Brightness.dark
                ? BorderSide(color: lumi.line)
                : BorderSide.none,
          ),
          clipBehavior: Clip.antiAlias,
          child: Semantics(
            onLongPressHint: context.t('Show actions'),
            child: InkWell(
              borderRadius: radius,
              onTap: onTap,
              onLongPress: () {
                unawaited(Haptics.select());
                unawaited(showActions());
              },
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 4, 14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Text(
                                paper.title,
                                style: theme.textTheme.titleMedium,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            // Imported papers keep the stored default 0, which
                            // means "not measured": no chip rather than "0.00".
                            if (paper.dataQualityScore > 0) ...[
                              const SizedBox(width: 8),
                              Tooltip(
                                message: context.t('Data quality score'),
                                child: LumiChip(
                                  label: paper.dataQualityScore.toStringAsFixed(
                                    2,
                                  ),
                                  tone: LumiChipTone.primary,
                                  icon: LucideIcons.chartColumn,
                                ),
                              ),
                            ],
                            IconButton(
                              isSelected: isSaved,
                              icon: Icon(
                                isSaved
                                    ? LucideIcons.bookmarkCheck
                                    : LucideIcons.bookmark,
                                color: isSaved
                                    ? lumi.primary
                                    : lumi.foregroundSecondary,
                              ),
                              tooltip: isSaved
                                  ? context.t('Remove bookmark')
                                  : context.t('Save paper'),
                              onPressed: savingBookmark ? null : onBookmarkTap,
                            ),
                          ],
                        ),
                        if (authors.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Padding(
                            padding: _textEnd,
                            child: Text(
                              authors,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: lumi.foregroundSecondary,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 8,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Padding(
                              padding: _textEnd,
                              child: Text(
                                meta,
                                style: theme.textTheme.bodyMedium?.copyWith(
                                  color: lumi.foregroundSecondary,
                                ),
                              ),
                            ),
                            if (paper.openAccessUrl != null)
                              LumiChip(
                                label: context.t('Open access'),
                                tone: LumiChipTone.success,
                                icon: LucideIcons.lockOpen,
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
