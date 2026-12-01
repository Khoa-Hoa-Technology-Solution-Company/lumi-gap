import 'package:flutter_mobile/features/rankings/data/rankings_api.dart';
import 'package:flutter_mobile/features/rankings/domain/level_helper.dart';
import 'package:flutter_mobile/features/rankings/presentation/rankings_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('own row', () {
    const withIds = [
      RankingUser(
        rank: 1,
        name: 'A',
        role: '',
        points: 9,
        credits: 0,
        id: 'u1',
      ),
      RankingUser(
        rank: 2,
        name: 'Ho Dinh Anh',
        role: '',
        points: 0,
        credits: 9,
        id: 'u2',
      ),
      RankingUser(
        rank: 3,
        name: 'Ho Dinh Anh',
        role: '',
        points: 0,
        credits: 1,
        id: 'u3',
      ),
    ];

    test('found by id, even when /rankings/me ranks the tie differently', () {
      // /me said rank 2, but the list (ties broken by credits) has the
      // user third: the card must show the list's place.
      final row = ownRankingRow(
        rank: 2,
        name: 'Ho Dinh Anh',
        userId: 'u3',
        list: withIds,
      );
      expect(row?.rank, 3);
    });

    test('two people with the same name: the id decides', () {
      expect(
        ownRankingRow(
          rank: 2,
          name: 'Ho Dinh Anh',
          userId: 'u2',
          list: withIds,
        )?.id,
        'u2',
      );
    });

    test('not in the list: none, and the profile points are used', () {
      expect(
        ownRankingRow(rank: 40, name: 'Z', userId: 'u9', list: withIds),
        isNull,
      );
      expect(
        rankPoints(
          rank: 40,
          name: 'Z',
          userId: 'u9',
          list: withIds,
          profilePoints: 7,
        ),
        7,
      );
    });

    test('a list without ids falls back to rank and name', () {
      const noIds = [
        RankingUser(rank: 2, name: 'B', role: '', points: 4, credits: 0),
      ];
      expect(
        ownRankingRow(rank: 2, name: 'B', userId: 'u2', list: noIds)?.points,
        4,
      );
      expect(
        ownRankingRow(rank: 2, name: 'C', userId: null, list: noIds),
        isNull,
      );
    });

    test('an empty list has no own row', () {
      expect(
        ownRankingRow(rank: 1, name: 'A', userId: 'u1', list: const []),
        isNull,
      );
    });
  });

  group('levels', () {
    test('thresholds: 0, 24, 25, 2999, 3000', () {
      expect(LevelHelper.getLevel(0), 1);
      expect(LevelHelper.getLevel(24), 1);
      expect(LevelHelper.getLevel(25), 2);
      expect(LevelHelper.getLevel(2999), 9);
      expect(LevelHelper.getLevel(3000), 10);
    });

    test('next level points, none at the top', () {
      expect(LevelHelper.nextLevelPoints(1), 25);
      expect(LevelHelper.nextLevelPoints(9), 3000);
      expect(LevelHelper.nextLevelPoints(10), isNull);
    });

    test('tiers match the web: the highest tier at or below the level', () {
      expect(LevelHelper.tierOf(1), 'Novice');
      expect(LevelHelper.tierOf(2), 'Novice');
      expect(LevelHelper.tierOf(3), 'Scholar');
      expect(LevelHelper.tierOf(6), 'Advanced');
      expect(LevelHelper.tierOf(7), 'Expert');
      expect(LevelHelper.tierOf(10), 'Legendary');
    });

    test('progress stays within 0 and 1', () {
      expect(LevelHelper.getProgress(0, 1), 0);
      expect(LevelHelper.getProgress(50, 2), closeTo(0.5, 1e-9));
      expect(LevelHelper.getProgress(5000, 10), 1);
    });

    test('MyRanking reads ratings and the user id', () {
      final me = MyRanking.fromJson({
        'rank': 3,
        'user': {'id': 'u3'},
        'stats': {
          'points': 10,
          'uploadedPdfs': 1,
          'requestedPapers': 2,
          'ratingsGiven': 4,
        },
      });
      expect(me.userId, 'u3');
      expect(me.ratingsGiven, 4);
      expect(MyRanking.fromJson(const {'rank': 1}).ratingsGiven, 0);
    });
  });
}
