import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_list_row.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_mobile/features/rankings/data/rankings_api.dart';
import 'package:flutter_mobile/features/rankings/domain/level_helper.dart';
import 'package:flutter_mobile/features/rankings/presentation/points_info_sheet.dart';
import 'package:flutter_mobile/features/rankings/presentation/ranking_widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// The signed-in user's own row in [list]: by public id when both sides
/// have ids, otherwise the row at [rank] with the user's [name].
RankingUser? ownRankingRow({
  required int rank,
  required String? name,
  required String? userId,
  required List<RankingUser> list,
}) {
  final byId =
      userId != null &&
      userId.isNotEmpty &&
      list.any((u) => (u.id ?? '').isNotEmpty);
  if (byId) {
    for (final u in list) {
      if (u.id == userId) return u;
    }
    return null;
  }
  for (final u in list) {
    if (u.rank == rank && u.name.trim() == (name ?? '').trim()) return u;
  }
  return null;
}

/// The points the rank is computed from (`users.points`), for the user at
/// [rank]. `/auth/rankings/me` ranks by those points but sends a separately
/// recomputed `stats.points`; showing that next to the rank contradicted
/// the list. The user's own row in the list wins (it is fresh); otherwise
/// the signed-in profile's points.
int rankPoints({
  required int rank,
  required String? name,
  required List<RankingUser> list,
  required int profilePoints,
  String? userId,
}) =>
    ownRankingRow(rank: rank, name: name, userId: userId, list: list)?.points ??
    profilePoints;

class RankingsScreen extends ConsumerWidget {
  const RankingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rankings = ref.watch(rankingsProvider);
    final me = ref.watch(myRankingProvider);
    final user = ref.watch(currentUserProvider);
    final rows = rankings.value?.rankings ?? const <RankingUser>[];
    final data = me.value;
    final myRow = data == null
        ? null
        : ownRankingRow(
            rank: data.rank,
            name: user?.fullName,
            userId: data.userId,
            list: rows,
          );
    final myPoints = data == null ? null : myRow?.points ?? user?.points ?? 0;

    final Widget mine;
    if (me.hasValue) {
      mine = data == null
          // Admins are not ranked.
          ? const SizedBox.shrink()
          : RankingHero(
              // The list's place when the user is in it: /rankings/me breaks
              // ties differently, and the card must agree with the list.
              rank: myRow?.rank ?? data.rank,
              points: myPoints!,
              data: data,
            );
    } else if (me.hasError) {
      mine = LumiErrorState(
        message: context.t(failureMessageKey(me.error!)),
        retrying: me.isLoading,
        onRetry: () => ref.invalidate(myRankingProvider),
        inline: true,
      );
    } else {
      mine = const LumiSkeleton(height: 200);
    }

    final List<Widget> list;
    if (rankings.hasValue) {
      final podium = rows.where((u) => u.rank <= 3).toList();
      final rest = rows.where((u) => u.rank > 3).toList();
      // Before anyone has earned a point every place is a tie at 0: an empty
      // board, not a podium (same rule as the web).
      list = rows.every((u) => u.points <= 0)
          ? [
              LumiEmptyState(
                icon: LucideIcons.trophy,
                title: context.t('No rankings yet'),
                message: context.t(
                  'Scores will appear after research activity.',
                ),
                compact: true,
              ),
            ]
          : [
              if (podium.isNotEmpty) ...[
                RankingPodium(top: podium, me: myRow),
                const SizedBox(height: 16),
              ],
              if (rest.isNotEmpty)
                LumiRowGroup(
                  children: [
                    for (final u in rest)
                      RankingRow(
                        user: u,
                        subtitle: rankingSubtitle(context, u),
                        isMe: myRow != null && identical(u, myRow),
                      ),
                  ],
                ),
            ];
    } else if (rankings.hasError) {
      list = [
        LumiErrorState(
          message: context.t(failureMessageKey(rankings.error!)),
          retrying: rankings.isLoading,
          onRetry: () => ref.invalidate(rankingsProvider),
          inline: true,
        ),
      ];
    } else {
      list = const [LumiSkeleton(rows: 5, height: 64)];
    }

    return LumiPageScaffold(
      appBar: AppBar(
        title: Text(context.t('Rankings')),
        actions: [
          IconButton(
            tooltip: context.t('How points are earned'),
            icon: const Icon(LucideIcons.info),
            onPressed: () => showPointsInfoSheet(
              context,
              currentLevel: myPoints == null
                  ? null
                  : LevelHelper.getLevel(myPoints),
            ),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref
            ..invalidate(rankingsProvider)
            ..invalidate(myRankingProvider);
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 28),
          children: [
            mine,
            const SizedBox(height: 28),
            LumiSectionHeader(title: context.t('Top ranked')),
            const SizedBox(height: 4),
            ...list,
          ],
        ),
      ),
    );
  }
}

/// "University · Role", leaving out whatever the profile does not have.
/// Null when neither is known, so no empty line or stray dash is shown.
String? rankingSubtitle(BuildContext context, RankingUser user) {
  final university = user.university?.trim() ?? '';
  final role = switch (user.role.trim().toLowerCase()) {
    'student' => context.t('Student'),
    'lecturer' => context.t('Lecturer'),
    'researcher' => context.t('Researcher'),
    _ => '',
  };
  final parts = [university, role].where((p) => p.isNotEmpty).toList();
  return parts.isEmpty ? null : parts.join(' · ');
}
