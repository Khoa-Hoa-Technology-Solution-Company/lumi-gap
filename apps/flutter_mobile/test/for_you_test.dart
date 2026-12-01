import 'package:flutter/material.dart';
import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:flutter_mobile/features/community/presentation/community_screen.dart';
import 'package:flutter_mobile/features/personalization/data/for_you_api.dart';
import 'package:flutter_mobile/features/personalization/presentation/for_you_feed.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/community_fakes.dart';
import 'support/pump_screen.dart';

Map<String, dynamic> _row(String id, Map<String, dynamic> reason) => {
  'id': id,
  'publicSlug': 'post-$id',
  'type': 'DISCUSSION',
  'title': 'Federated learning in hospitals $id',
  'content': 'Body',
  'author': {'id': 'u2', 'fullName': 'An'},
  'status': 'active',
  ...reason,
};

class _FakeForYou implements ForYouApi {
  _FakeForYou(this.data);
  final ForYouFeedData data;
  int calls = 0;

  @override
  Future<ForYouFeedData> feed() async {
    calls++;
    return data;
  }
}

void main() {
  group('ForYouFeedData.fromJson', () {
    test('reads posts with reasons, papers and the bases', () {
      final data = ForYouFeedData.fromJson({
        'postsBasis': 'personal',
        'papersBasis': 'trending',
        'posts': [
          _row('p1', {
            'reasonKind': 'trending',
            'reasonTopic': {'key': 'c', 'label': 'Methods'},
            'reasonStats': {'readers': 3, 'replies': 0},
          }),
          {'id': 'no-title'},
        ],
        'papers': [
          {
            'id': 'w1',
            'title': 'A paper',
            'publicationYear': 2024,
            'citationCount': 1,
          },
          {'title': 'No id'},
        ],
      });
      expect(data.posts.single.post.id, 'p1');
      expect(data.posts.single.reasonTopic, 'Methods');
      expect(data.posts.single.readers, 3);
      expect(data.papers.single.year, 2024);
      expect(data.hasPosts && data.hasPapers, isTrue);
    });

    test('a basis of "none" hides a section even with rows', () {
      final data = ForYouFeedData.fromJson({
        'postsBasis': 'none',
        'papersBasis': 'none',
        'posts': [_row('p1', {})],
        'papers': [
          {'id': 'w1', 'title': 'A paper'},
        ],
      });
      expect(data.hasPosts, isFalse);
      expect(data.hasPapers, isFalse);
      expect(ForYouFeedData.fromJson(const {}).postsBasis, 'none');
    });
  });

  group('reason text (web forYouReasonText)', () {
    Future<String> reason(
      WidgetTester tester,
      Map<String, dynamic> json,
    ) async {
      late String text;
      final item = ForYouPost.fromJson(_row('p1', json));
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) {
              text = forYouReasonText(context, item);
              return const SizedBox();
            },
          ),
        ),
      );
      return text;
    }

    testWidgets('each kind, and trending leaves out a zero part', (
      tester,
    ) async {
      final topic = {'key': 'fl', 'label': 'Federated learning'};
      expect(
        await reason(tester, {
          'reasonKind': 'followed',
          'reasonTopic': topic,
          'reasonSource': 'profile',
        }),
        'Because Federated learning is in your research interests',
      );
      expect(
        await reason(tester, {'reasonKind': 'followed', 'reasonTopic': topic}),
        'Because you follow Federated learning',
      );
      expect(
        await reason(tester, {
          'reasonKind': 'joined',
          'reasonTopic': topic,
          'reasonCommunity': {'id': 'c1', 'name': 'Privacy lab'},
        }),
        'Because you joined Privacy lab',
      );
      expect(
        await reason(tester, {
          'reasonKind': 'trending',
          'reasonTopic': {'key': 'c', 'label': 'Methods'},
          'reasonStats': {'readers': 1, 'replies': 4},
        }),
        'Trending in Methods · 1 reader, 4 replies in the last 2 weeks',
      );
      expect(
        await reason(tester, {
          'reasonKind': 'trending',
          'reasonTopic': {'key': 'c', 'label': 'Methods'},
          'reasonStats': {'readers': 0, 'replies': 1},
        }),
        'Trending in Methods · 1 reply in the last 2 weeks',
      );
      expect(
        await reason(tester, {'reasonKind': 'unknown', 'reasonTopic': topic}),
        "Based on posts you've read",
      );
    });
  });

  testWidgets(
    '"For you" sits after Latest and replaces the list with the feed',
    (tester) async {
      final forYou = _FakeForYou(
        ForYouFeedData.fromJson({
          'postsBasis': 'explore',
          'papersBasis': 'none',
          'posts': [
            _row('p9', {
              'reasonKind': 'new',
              'reasonTopic': {'key': 'c', 'label': 'Methods'},
            }),
          ],
        }),
      );
      final forum = FakeForumApi(feed: [samplePost('p1')]);
      await pumpScreen(
        tester,
        const CommunityScreen(),
        overrides: [
          forumApiProvider.overrideWithValue(forum),
          forYouApiProvider.overrideWithValue(forYou),
        ],
      );
      final chips = tester
          .widgetList<ChoiceChip>(find.byType(ChoiceChip))
          .map((c) => (c.label as Text).data)
          .toList();
      expect(chips.take(2), ['Latest', 'For you']);

      await tester.tap(find.widgetWithText(ChoiceChip, 'For you'));
      await tester.pumpAndSettle();
      expect(forYou.calls, 1);
      expect(find.text('Discussions to explore'), findsOneWidget);
      expect(find.text('New in Methods'), findsOneWidget);
      // Search applies to the forum list only, as on the web.
      expect(find.text('Search discussions'), findsNothing);

      await tester.tap(find.text('Federated learning in hospitals p9'));
      await tester.pumpAndSettle();
      expect(find.text('route:/forum/post/post-p9'), findsOneWidget);
    },
  );

  testWidgets('no suggestions: the empty state leads to the communities', (
    tester,
  ) async {
    await pumpScreen(
      tester,
      const CommunityScreen(),
      overrides: [
        forumApiProvider.overrideWithValue(FakeForumApi()),
        forYouApiProvider.overrideWithValue(
          _FakeForYou(const ForYouFeedData()),
        ),
      ],
    );
    await tester.tap(find.widgetWithText(ChoiceChip, 'For you'));
    await tester.pumpAndSettle();
    expect(find.text('No suggestions yet'), findsOneWidget);
    await tester.tap(find.text('Explore communities'));
    await tester.pumpAndSettle();
    // The communities view has no "New discussion" button.
    expect(find.text('New discussion'), findsNothing);
  });
}
