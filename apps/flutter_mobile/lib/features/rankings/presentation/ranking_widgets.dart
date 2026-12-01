import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_chart.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/theme/lumi_tints.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/features/rankings/data/rankings_api.dart';
import 'package:flutter_mobile/features/rankings/domain/level_helper.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// "1,234 pts" / "1 pt".
String pointsLabel(BuildContext context, int points) => context.plural(
  points,
  one: '{{count}} pt',
  other: '{{count}} pts',
  args: {'count': formatNumber(points)},
);

/// The name shown for a ranked user: never a blank row.
String rankingName(BuildContext context, RankingUser user) =>
    user.name.trim().isEmpty ? context.t('Unnamed researcher') : user.name;

/// The level badge artwork the web shows next to a user (lv1–lv10.png).
class LevelAvatar extends StatelessWidget {
  const LevelAvatar({required this.points, this.size = 40, super.key});

  final int points;
  final double size;

  @override
  Widget build(BuildContext context) {
    final level = LevelHelper.getLevel(points);
    return SizedBox.square(
      dimension: size,
      child: Image.asset(
        LevelHelper.getLevelAsset(level),
        fit: BoxFit.contain,
        semanticLabel: context.t('Level {{level}}', {'level': '$level'}),
        errorBuilder: (context, _, _) => Icon(
          LucideIcons.award,
          size: size * 0.6,
          color: context.lumi.primary,
        ),
      ),
    );
  }
}

/// "Your rank": the screen's one highlighted card. Rank, level and its
/// progress, and what the points come from.
class RankingHero extends StatelessWidget {
  const RankingHero({
    required this.rank,
    required this.points,
    required this.data,
    super.key,
  });

  final int rank;
  final int points;
  final MyRanking data;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tints = context.tints;
    final level = LevelHelper.getLevel(points);
    final next = LevelHelper.nextLevelPoints(level);
    final progress = LevelHelper.getProgress(points, level);

    Widget stat(IconData icon, int value, String label) => Expanded(
      child: MergeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 18, color: tints.onHero),
            const SizedBox(height: 6),
            Text(
              formatNumber(value),
              style: theme.textTheme.titleLarge?.copyWith(
                color: tints.onHero,
                fontWeight: FontWeight.w800,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall?.copyWith(
                color: tints.onHeroSoft,
              ),
            ),
          ],
        ),
      ),
    );

    return LumiFeatureCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              DecoratedBox(
                decoration: BoxDecoration(
                  color: tints.heroTile,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(6),
                  child: LevelAvatar(points: points, size: 52),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: MergeSemantics(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        context.t('Your rank'),
                        style: theme.textTheme.labelLarge?.copyWith(
                          color: tints.onHeroSoft,
                        ),
                      ),
                      Text(
                        '#$rank',
                        style: theme.textTheme.displaySmall?.copyWith(
                          color: tints.onHero,
                          fontWeight: FontWeight.w800,
                          height: 1.05,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                      Text(
                        [
                          context.t('Level {{level}}', {'level': '$level'}),
                          context.t(LevelHelper.tierOf(level)),
                          pointsLabel(context, points),
                        ].join(' · '),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: tints.onHeroSoft,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Semantics(
            label: next == null
                ? context.t('Top level reached')
                : context.t('Next level at {{points}}', {
                    'points': pointsLabel(context, next),
                  }),
            value: '${(progress * 100).round()}%',
            child: ExcludeSemantics(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(999),
                    child: LinearProgressIndicator(
                      value: progress,
                      minHeight: 8,
                      color: tints.onHero,
                      backgroundColor: tints.heroTile,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    next == null
                        ? context.t('Top level reached')
                        : context.t('Next level at {{points}}', {
                            'points': pointsLabel(context, next),
                          }),
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: tints.onHeroSoft,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 16),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              stat(LucideIcons.fileUp, data.uploadedPdfs, context.t('PDFs')),
              const SizedBox(width: 12),
              stat(LucideIcons.star, data.ratingsGiven, context.t('ratings')),
              const SizedBox(width: 12),
              stat(
                LucideIcons.fileText,
                data.requestedPapers,
                context.t('requests'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The first three, as the web's podium: second, first, third, the first
/// raised. A place nobody holds yet says so instead of showing a blank card.
class RankingPodium extends StatelessWidget {
  const RankingPodium({required this.top, required this.me, super.key});

  /// The first three rows (fewer when fewer people are ranked).
  final List<RankingUser> top;

  /// The signed-in user's row, when it is in the list.
  final RankingUser? me;

  @override
  Widget build(BuildContext context) {
    RankingUser? at(int place) {
      for (final u in top) {
        if (u.rank == place) return u;
      }
      return null;
    }

    Widget slot(int place) {
      final user = at(place);
      return Expanded(
        child: user == null
            ? _EmptyPlace(place: place)
            : _PodiumPlace(
                user: user,
                isMe: me != null && identical(user, me),
              ),
      );
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        slot(2),
        const SizedBox(width: 10),
        slot(1),
        const SizedBox(width: 10),
        slot(3),
      ],
    );
  }
}

class _PodiumPlace extends StatelessWidget {
  const _PodiumPlace({required this.user, required this.isMe});

  final RankingUser user;
  final bool isMe;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final first = user.rank == 1;
    final medal = LumiMedal.forRank(user.rank) ?? lumi.primary;
    final onMedal = LumiMedal.onRank(user.rank) ?? lumi.onPrimary;
    final dark = theme.brightness == Brightness.dark;
    return MergeSemantics(
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          boxShadow: LumiElevation.card(theme.brightness),
        ),
        child: Material(
          color: isMe ? lumi.primarySoft : lumi.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: BorderSide(
              color: isMe ? lumi.primary : (dark ? lumi.line : medal),
              width: isMe || !dark ? 1.5 : 1,
            ),
          ),
          child: Padding(
            padding: EdgeInsets.fromLTRB(8, first ? 18 : 12, 8, 12),
            child: Column(
              children: [
                if (first) ...[
                  // Gold is 2.2:1 on white: the deeper medal tone in light.
                  Icon(
                    LucideIcons.crown,
                    size: 22,
                    color: dark ? LumiMedal.gold : LumiMedal.bronze,
                  ),
                  const SizedBox(height: 4),
                ],
                Container(
                  width: 32,
                  height: 32,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: medal,
                    shape: BoxShape.circle,
                  ),
                  child: Text(
                    '#${user.rank}',
                    style: theme.textTheme.labelMedium?.copyWith(
                      color: onMedal,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                LevelAvatar(points: user.points, size: first ? 64 : 52),
                const SizedBox(height: 8),
                Text(
                  rankingName(context, user),
                  maxLines: 2,
                  textAlign: TextAlign.center,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: isMe ? lumi.primary : lumi.foreground,
                  ),
                ),
                const SizedBox(height: 6),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    pointsLabel(context, user.points),
                    style: theme.textTheme.labelLarge?.copyWith(
                      color: lumi.foregroundSecondary,
                      fontWeight: FontWeight.w700,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _EmptyPlace extends StatelessWidget {
  const _EmptyPlace({required this.place});

  final int place;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    return Container(
      height: place == 1 ? 120 : 96,
      alignment: Alignment.center,
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: lumi.line, width: 1.5),
      ),
      child: Text(
        context.t('Rank #{{rank}} is empty', {'rank': '$place'}),
        textAlign: TextAlign.center,
        style: Theme.of(context).textTheme.bodySmall?.copyWith(
          color: lumi.foregroundSecondary,
        ),
      ),
    );
  }
}

/// One row of the list below the podium. The signed-in user's row is
/// tinted and says "You".
class RankingRow extends StatelessWidget {
  const RankingRow({
    required this.user,
    required this.subtitle,
    required this.isMe,
    super.key,
  });

  final RankingUser user;
  final String? subtitle;
  final bool isMe;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final row = Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(12, 12, 16, 12),
      child: Row(
        children: [
          SizedBox(
            width: 36,
            child: Text(
              '#${user.rank}',
              textAlign: TextAlign.center,
              style: theme.textTheme.labelLarge?.copyWith(
                color: lumi.foregroundSecondary,
                fontWeight: FontWeight.w700,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
          ),
          const SizedBox(width: 6),
          LevelAvatar(points: user.points),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(
                        rankingName(context, user),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.titleMedium?.copyWith(
                          color: isMe ? lumi.primary : lumi.foreground,
                        ),
                      ),
                    ),
                    if (isMe) ...[
                      const SizedBox(width: 6),
                      DecoratedBox(
                        decoration: BoxDecoration(
                          color: lumi.primary,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 1,
                          ),
                          child: Text(
                            context.t('You'),
                            style: theme.textTheme.labelMedium?.copyWith(
                              color: lumi.onPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                if (subtitle != null)
                  Text(
                    subtitle!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: lumi.foregroundSecondary,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Text(
            pointsLabel(context, user.points),
            style: theme.textTheme.titleSmall?.copyWith(
              color: isMe ? lumi.primary : lumi.foreground,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
    return MergeSemantics(
      child: isMe ? ColoredBox(color: lumi.primarySoft, child: row) : row,
    );
  }
}
