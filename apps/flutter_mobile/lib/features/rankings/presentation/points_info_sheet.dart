import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/features/rankings/domain/level_helper.dart';
import 'package:flutter_mobile/features/rankings/presentation/ranking_widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Points per rated paper (backend `RATING_POINTS`, points.service.ts).
const int ratingPoints = 5;

/// How points are earned and the level tiers, as the web's rankings sidebar,
/// in a sheet so the list stays first. The rules are the backend's
/// (`computeRankingPoints`): an approved PDF upload adds the paper's upload
/// reward, each rated paper adds [ratingPoints] once. [currentLevel] marks
/// the user's tier; null when the user is not ranked.
Future<void> showPointsInfoSheet(BuildContext context, {int? currentLevel}) {
  return showModalBottomSheet<void>(
    // Over the bottom navigation bar, dimming it too.
    useRootNavigator: true,
    context: context,
    showDragHandle: true,
    useSafeArea: true,
    isScrollControlled: true,
    builder: (context) {
      final theme = Theme.of(context);
      final lumi = context.lumi;
      final currentTier = currentLevel == null
          ? null
          : LevelHelper.tierOf(currentLevel);

      Widget rule(IconData icon, String title, String detail) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: MergeSemantics(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 40,
                height: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: lumi.primarySoft,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, size: 20, color: lumi.primary),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: theme.textTheme.titleSmall),
                    Text(
                      detail,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: lumi.foregroundSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );

      return ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
        children: [
          Semantics(
            header: true,
            child: Text(
              context.t('How points are earned'),
              style: theme.textTheme.titleLarge,
            ),
          ),
          const SizedBox(height: 8),
          rule(
            LucideIcons.fileUp,
            context.t('An approved PDF upload'),
            context.t("Adds the paper's upload reward."),
          ),
          rule(
            LucideIcons.star,
            context.t('Rating a paper'),
            context.t('Adds {{points}}, once per paper.', {
              'points': pointsLabel(context, ratingPoints),
            }),
          ),
          const SizedBox(height: 16),
          Semantics(
            header: true,
            child: Text(
              context.t('Level tiers'),
              style: theme.textTheme.titleMedium,
            ),
          ),
          const SizedBox(height: 4),
          for (final (name, level) in LevelHelper.tiers)
            MergeSemantics(
              child: Container(
                margin: const EdgeInsets.symmetric(vertical: 3),
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: name == currentTier ? lumi.primarySoft : null,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Row(
                  children: [
                    LevelAvatar(
                      points: LevelHelper.levelThresholds[level - 1],
                      size: 32,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        context.t(name),
                        style: theme.textTheme.titleSmall?.copyWith(
                          color: name == currentTier
                              ? lumi.primary
                              : lumi.foreground,
                        ),
                      ),
                    ),
                    Text(
                      context.t('From {{points}}', {
                        'points': pointsLabel(
                          context,
                          LevelHelper.levelThresholds[level - 1],
                        ),
                      }),
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: lumi.foregroundSecondary,
                        fontFeatures: const [FontFeature.tabularFigures()],
                      ),
                    ),
                    if (name == currentTier) ...[
                      const SizedBox(width: 8),
                      Text(
                        context.t('You'),
                        style: theme.textTheme.labelMedium?.copyWith(
                          color: lumi.primary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      );
    },
  );
}
