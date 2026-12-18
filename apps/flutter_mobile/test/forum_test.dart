import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:flutter_mobile/features/community/presentation/forum_feed.dart';
import 'package:flutter_mobile/features/community/presentation/forum_markdown.dart';
import 'package:flutter_mobile/features/community/presentation/forum_post_screen.dart';
import 'package:flutter_mobile/features/community/presentation/forum_widgets.dart';
import 'package:flutter_mobile/features/community/presentation/new_post_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'auth_test_support.dart';
import 'support/community_fakes.dart';
import 'support/pump_screen.dart';

List<ForumPost> _posts(int from, int count) =>
    [for (var i = from; i < from + count; i++) samplePost('p$i')];

/// A feed that serves [pages] in order; ids may repeat across pages.
class _PagedForum extends FakeForumApi {
  _PagedForum(this.pages);
  final List<List<ForumPost>> pages;

  @override
  Future<ForumPage<ForumPost>> posts(ForumQuery q, int page) async {
    postCalls.add((q, page));
    return ForumPage(page <= pages.length ? pages[page - 1] : const [], page: page, totalPages: pages.length);
  }
}

/// A one-page feed whose single discussion is re-read as [fresh] (or fails
/// with [postError]) when the user comes back to the list.
class _ReturningForum extends FakeForumApi {
  _ReturningForum(List<ForumPost> feed) : super(feed: feed);
  ForumPost? fresh;
  Object? postError;
  final List<String> postReads = [];

  @override
  Future<ForumPost> post(String idOrSlug) async {
    postReads.add(idOrSlug);
    // ignore: only_throw_errors, the test injects whatever the API may throw
    if (postError != null) throw postError!;
    return fresh!;
  }
}

ForumPost _withReplies(String id, int replies) => ForumPost.fromJson({
      'id': id,
      'title': 'Thread $id',
      'replyCount': replies,
      'createdAt': '2026-11-10T08:00:00Z',
    });

class _Host extends StatefulWidget {
  const _Host();
  @override
  State<_Host> createState() => _HostState();
}

class _HostState extends State<_Host> {
  ForumQuery query = const ForumQuery();
  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(
          children: [
            TextButton(
              onPressed: () => setState(() => query = const ForumQuery(feed: ForumFeed.popular)),
              child: const Text('switch'),
            ),
            Expanded(child: ForumFeedList(query: query)),
          ],
        ),
      );
}

void main() {
  group('reactions', () {
    test('the ten web reactions, in order, with Love shown as 😍', () {
      expect(forumReactions.map((r) => r.$1), [
        'LIKE', 'INSIGHTFUL', 'CELEBRATE', 'CURIOUS', 'LOVE',
        'LAUGH', 'SURPRISED', 'SAD', 'AGREE', 'DISAGREE',
      ]);
      expect(forumReactions.firstWhere((r) => r.$1 == 'LOVE').$2, '😍');
    });

    test('only glyphs that Android 8.1 can draw (Unicode 8 or older)', () {
      // Checked on an Android 8.1 phone. 🥰 (U+1F970, Unicode 11) was drawn
      // as an empty box there; a new glyph must be checked the same way.
      expect(forumReactions.map((r) => r.$2), [
        '❤️', '💡', '🎉', '🤔', '😍', '😂', '😮', '😢', '👍', '👎',
      ]);
    });
  });

  group('rules of the backend schemas', () {
    test('tags: trimmed, spaces collapsed, no duplicates', () {
      expect(parseForumTags(' NLP , nlp,  deep   learning ,, '), ['NLP', 'deep learning']);
    });

    test('a new discussion needs a category, a 3–240 title and a body', () {
      final ok = newPostErrors(categoryId: 'c1', title: 'Why?', body: 'Because.', tags: 'a, b');
      expect([ok.category, ok.title, ok.body, ok.tags], everyElement(isNull));
      final bad = newPostErrors(categoryId: null, title: ' ab ', body: '   ', tags: 'a,b,c,d,e,f');
      expect(bad.category, isNotNull);
      expect(bad.title, isNotNull);
      expect(bad.body, isNotNull);
      expect(bad.tags, 'Use up to 5 tags');
      expect(newPostErrors(categoryId: 'c', title: 'x' * 241, body: 'b', tags: '').title, isNotNull);
      expect(newPostErrors(categoryId: 'c', title: 'abc', body: 'b', tags: 'x' * 81).tags, isNotNull);
    });

    test('a reply has 1 to 10000 characters', () {
      expect(replyError('  '), isNotNull);
      expect(replyError('ok'), isNull);
      expect(replyError('x' * 10001), isNotNull);
    });

    test('the feed query sends only what is set', () {
      expect(const ForumQuery().params(1), {'page': 1, 'pageSize': forumPageSize, 'feed': 'latest'});
      expect(
        const ForumQuery(feed: ForumFeed.following, categoryId: 'c1', search: '  llm ').params(2),
        {'page': 2, 'pageSize': forumPageSize, 'feed': 'following', 'category': 'c1', 'query': 'llm'},
      );
    });

    test('a feed row reads its author and category the way lists send them', () {
      final post = ForumPost.fromJson({
        'id': 'p1',
        'title': 'T',
        'authorId': {'id': 'u7', 'fullName': 'Lê Văn An'},
        'communityId': {'id': 'c1', 'name': 'Methods', 'slug': 'methods'},
        'createdAt': '2026-11-10T08:00:00Z',
      });
      expect(post.author.fullName, 'Lê Văn An');
      expect(post.category?.name, 'Methods');
      final reply = ForumReply.fromJson({'id': 'r1', 'authorId': {'id': 'u8', 'fullName': 'Hà'}});
      expect(reply.author.fullName, 'Hà');
    });

    test('reactions keep only known names and positive counts', () {
      final r = ReactionState.fromJson({
        'reactionCounts': {'LIKE': 2, 'SAD': 0, 'HACK': 5},
        'viewerReactions': ['LIKE', 'HACK'],
      });
      expect(r.counts, {'LIKE': 2});
      expect(r.mine, {'LIKE'});
    });
  });

  testWidgets('the feed pages without repeats, stops on a short page and restarts on a new query', (tester) async {
    final api = _PagedForum([_posts(0, forumPageSize), [..._posts(forumPageSize - 2, 2), ..._posts(forumPageSize, 3)]]);
    await pumpScreen(tester, const _Host(), overrides: [forumApiProvider.overrideWithValue(api)], size: const Size(412, 900));
    await tester.drag(find.byType(ListView), const Offset(0, -6000));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView), const Offset(0, -6000));
    await tester.pumpAndSettle();
    expect(api.postCalls.map((c) => c.$2), [1, 2], reason: 'page 2 was short: no page 3');
    final state = tester.state<ForumFeedListState>(find.byType(ForumFeedList));
    expect(state.mounted, isTrue);

    await tester.tap(find.text('switch'));
    await tester.pumpAndSettle();
    expect(api.postCalls.last, (const ForumQuery(feed: ForumFeed.popular), 1));
  });

  group('post and reply bodies are Markdown, as written on the web', () {
    testWidgets('bold and escapes render as text, not as their marks', (tester) async {
      await pumpScreen(
        tester,
        const Scaffold(body: ForumMarkdownText(r'\[TEST\] Mobile reply with **bold** text')),
      );
      expect(find.text('[TEST] Mobile reply with bold text', findRichText: true), findsOneWidget);
      expect(find.textContaining('**', findRichText: true), findsNothing);
      expect(find.textContaining(r'\[', findRichText: true), findsNothing);
    });

    testWidgets("a scheduled post's own illustration is shown from the API", (tester) async {
      const path = '/api/v1/community-post-images/0cf12247-3201-40b4-ad5f-7823d788b8e4';
      await pumpScreen(tester, const Scaffold(body: ForumMarkdownText('![Cover]($path)')));
      final image = tester.widget<Image>(find.byType(Image)).image as ResizeImage;
      expect((image.imageProvider as NetworkImage).url, 'https://api.lumigap.io.vn$path');
      // Nothing else counts as ours.
      for (final other in [
        'https://example.org$path',
        '//example.org$path',
        '$path/../../users',
        '/api/v1/community-post-images/1',
      ]) {
        expect(communityPostImageUrl(Uri.parse(other)), isNull, reason: other);
      }
    });

    testWidgets("an app link opens in the app; someone else's image is never fetched", (tester) async {
      await pumpScreen(
        tester,
        const Scaffold(
          body: ForumMarkdownText('See [the paper](/papers/w123) and ![chart](https://example.org/c.png)'),
        ),
      );
      expect(find.byType(Image), findsNothing);
      expect(find.text('chart'), findsOneWidget);
      await tester.tap(find.textContaining('the paper', findRichText: true));
      await tester.pumpAndSettle();
      expect(find.textContaining('route:/paper', findRichText: true), findsOneWidget);
    });
  });

  group('back from a discussion', () {
    Future<(_ReturningForum, GoRouter)> openAndReturn(
      WidgetTester tester,
      void Function(_ReturningForum api) arrange,
    ) async {
      final api = _ReturningForum([_withReplies('p1', 1), _withReplies('p2', 0)]);
      arrange(api);
      final router = await pumpScreen(
        tester,
        const Scaffold(body: ForumFeedList(query: ForumQuery())),
        overrides: [forumApiProvider.overrideWithValue(api)],
      );
      await tester.tap(find.text('Thread p1'));
      await tester.pumpAndSettle();
      router.pop();
      await tester.pumpAndSettle();
      return (api, router);
    }

    testWidgets('the row shows the new reply count, the page is not reloaded', (tester) async {
      final (api, _) = await openAndReturn(tester, (api) => api.fresh = _withReplies('p1', 2));
      expect(api.postReads, ['p1']);
      expect(api.postCalls, hasLength(1));
      expect(find.textContaining('2 replies'), findsOneWidget);
      expect(find.textContaining('1 reply'), findsNothing);
      expect(find.text('Thread p2'), findsOneWidget);
    });

    testWidgets('a discussion that is gone leaves the list', (tester) async {
      await openAndReturn(tester, (api) => api.postError = httpFailure(404));
      expect(find.text('Thread p1'), findsNothing);
      expect(find.text('Thread p2'), findsOneWidget);
    });

    testWidgets('any other failure keeps the row as it was', (tester) async {
      await openAndReturn(tester, (api) => api.postError = networkFailure());
      expect(find.text('Thread p1'), findsOneWidget);
      expect(find.textContaining('1 reply'), findsOneWidget);
    });
  });

  testWidgets('feed rows line up on the left whatever their title length', (tester) async {
    final short = ForumPost.fromJson({'id': 's', 'title': 'Short', 'createdAt': '2026-11-10T08:00:00Z'});
    await pumpScreen(
      tester,
      const Scaffold(body: ForumFeedList(query: ForumQuery())),
      overrides: [forumApiProvider.overrideWithValue(FakeForumApi(feed: [samplePost('p1'), short]))],
    );
    final longLeft = tester.getTopLeft(find.text(longTitle)).dx;
    expect(tester.getTopLeft(find.text('Short')).dx, longLeft);
  });

  testWidgets('an empty feed names a community only inside one', (tester) async {
    await pumpScreen(tester, const Scaffold(body: ForumFeedList(query: ForumQuery())), overrides: [forumApiProvider.overrideWithValue(FakeForumApi())]);
    expect(find.text('No discussions yet.'), findsOneWidget);
    expect(find.text('No discussions yet in this community.'), findsNothing);
    await pumpScreen(tester, const Scaffold(body: ForumFeedList(query: ForumQuery(researchCommunityId: 'rc1'))), overrides: [forumApiProvider.overrideWithValue(FakeForumApi())]);
    expect(find.text('No discussions yet in this community.'), findsOneWidget);
  });

  testWidgets('an empty Unanswered view does not claim there are no discussions', (tester) async {
    await pumpScreen(tester, const Scaffold(body: ForumFeedList(query: ForumQuery(feed: ForumFeed.unanswered))), overrides: [forumApiProvider.overrideWithValue(FakeForumApi())]);
    expect(find.text('No unanswered questions in this view.'), findsOneWidget);
    expect(find.text('Switch to Latest to see every discussion.'), findsOneWidget);
    expect(find.text('No discussions yet.'), findsNothing);
  });

  testWidgets('a row names the category and the research community, as the web does', (tester) async {
    ForumPost post(Map<String, Object?> places) => ForumPost.fromJson({
          'id': 'x',
          'title': 'Placed',
          'createdAt': '2026-11-10T08:00:00Z',
          'author': {'id': 'a', 'fullName': 'Author'},
          ...places,
        });
    const category = {'id': 'c1', 'name': 'Software Engineering', 'slug': 'se'};
    const community = {'id': 'r1', 'name': 'Testing QA', 'slug': 'qa'};
    Future<void> row(ForumPost p) => pumpScreen(tester, Scaffold(body: ForumPostRow(post: p, onTap: () {})));

    await row(post({'community': category, 'researchCommunity': community}));
    expect(find.text('Author · Software Engineering · Testing QA'), findsOneWidget);
    await row(post({'community': category}));
    expect(find.text('Author · Software Engineering'), findsOneWidget);
    await row(post({'researchCommunity': community}));
    expect(find.text('Author · Testing QA'), findsOneWidget);
    await row(post({'community': category, 'researchCommunity': {...community, 'name': 'Software Engineering'}}));
    expect(find.text('Author · Software Engineering'), findsOneWidget, reason: 'one name is not shown twice');
    await row(post({}));
    expect(find.text('Author'), findsOneWidget);
  });

  group('a discussion', () {
    Future<FakeForumApi> pump(WidgetTester tester, {String status = 'active'}) async {
      final api = FakeForumApi(feed: [samplePost('p1', status: status)], replyItems: [sampleReply('r1')]);
      await pumpScreen(tester, const ForumPostScreen(idOrSlug: 'post-p1'), overrides: [forumApiProvider.overrideWithValue(api)]);
      return api;
    }

    testWidgets('a reply is sent once, trimmed, and shown', (tester) async {
      final api = await pump(tester);
      api.replyGate = Completer<void>();
      await tester.enterText(find.byType(TextField), '  Thanks, very useful.  ');
      await tester.tap(find.byTooltip('Reply'));
      await tester.tap(find.byTooltip('Reply'), warnIfMissed: false);
      await tester.pump();
      api.replyGate!.complete();
      await tester.pumpAndSettle();
      expect(api.sentReplies, ['Thanks, very useful.']);
      expect(find.text('Response posted'), findsOneWidget);
    });

    testWidgets('a discussion locked meanwhile says the reply was not posted', (tester) async {
      final api = await pump(tester);
      api.replyError = httpFailure(409);
      await tester.enterText(find.byType(TextField), 'Late reply');
      await tester.tap(find.byTooltip('Reply'));
      await tester.pumpAndSettle();
      expect(find.text('This discussion is locked. Your reply was not posted'), findsOneWidget);
    });

    testWidgets('a locked discussion shows its replies but takes no new one', (tester) async {
      await pump(tester, status: 'locked');
      expect(find.textContaining('This discussion is locked.'), findsOneWidget);
      expect(find.byTooltip('Reply'), findsNothing);
      expect(find.textContaining('inter-annotator'), findsOneWidget);
    });

    testWidgets('locked or not repliable, as the detail flags say', (tester) async {
      final locked = ForumPost.fromJson({'id': 'p', 'status': 'active', 'isLocked': true, 'canReply': false});
      expect(locked.isLocked, isTrue);
      final readOnly = ForumPost.fromJson({'id': 'p', 'status': 'active', 'canReply': false});
      expect((readOnly.isLocked, readOnly.canReply), (false, false));
      expect(ForumPost.fromJson({'id': 'p'}).canReply, isTrue, reason: 'list rows leave it out');
    });

    testWidgets('a hidden discussion shows nothing of it', (tester) async {
      await pump(tester, status: 'hidden');
      expect(find.text('This post is unavailable.'), findsOneWidget);
      expect(find.text(longTitle), findsNothing);
    });

    testWidgets('a reaction shows the count the server sends back', (tester) async {
      await pump(tester);
      // The post's own "❤️ 3" (mine) is turned off: the fake answers 0.
      await tester.tap(find.text('❤️ 3'));
      await tester.pumpAndSettle();
      expect(find.text('❤️ 3'), findsNothing);
      await tester.tap(find.byTooltip('Add reaction').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('🤔 Curious'));
      await tester.pumpAndSettle();
      expect(find.text('🤔 9'), findsOneWidget);
    });
  });

  group('a new discussion', () {
    Future<FakeForumApi> pump(WidgetTester tester, {String? communityId, bool verified = true}) async {
      final api = FakeForumApi();
      await pumpScreen(
        tester,
        NewPostScreen(communityId: communityId, communityName: communityId == null ? null : 'NLP'),
        overrides: [forumApiProvider.overrideWithValue(api)],
        user: testUser(verifiedAt: verified ? DateTime.utc(2026) : null),
      );
      return api;
    }

    Finder field(String label) => find.descendant(
          of: find.ancestor(of: find.text(label), matching: find.byType(Column)).first,
          matching: find.byType(TextFormField),
        );

    testWidgets('errors show under the fields; nothing is sent', (tester) async {
      final api = await pump(tester);
      await tester.tap(find.text('Start discussion'));
      await tester.pumpAndSettle();
      expect(find.text('Use at least 3 characters.'), findsOneWidget);
      expect(find.text('Write the discussion first.'), findsOneWidget);
      expect(api.created, isEmpty);
    });

    testWidgets('sends trimmed fields, the only category, and the community', (tester) async {
      final api = await pump(tester, communityId: 'rc1');
      await tester.enterText(field('Title'), '  How to split data?  ');
      await tester.enterText(field('Body'), ' By site. ');
      await tester.enterText(field('Tags'), 'data, Data, splits');
      await tester.tap(find.text('Start discussion'));
      await tester.pumpAndSettle();
      expect(api.created.single, {
        'type': 'QUESTION',
        'categoryId': 'c1',
        'title': 'How to split data?',
        'content': 'By site.',
        'tags': ['data', 'splits'],
        'researchCommunityId': 'rc1',
      });
    });

    testWidgets('says that publishing joins the community only for a non-member', (tester) async {
      const notice = 'Publishing will also make you a member of this community.';
      final api = FakeForumApi();
      await pumpScreen(tester, const NewPostScreen(communityId: 'rc1', communityName: 'NLP', joinsCommunity: true), overrides: [forumApiProvider.overrideWithValue(api)], user: testUser(verifiedAt: DateTime.utc(2026)));
      expect(find.text(notice), findsOneWidget);
      await pumpScreen(tester, const NewPostScreen(communityId: 'rc1', communityName: 'NLP'), overrides: [forumApiProvider.overrideWithValue(api)], user: testUser(verifiedAt: DateTime.utc(2026)));
      expect(find.text(notice), findsNothing);
    });

    testWidgets('without an active category it says so and nothing can be published', (tester) async {
      final api = FakeForumApi(categoryList: const [ForumCategory(id: 'old', name: 'Old', active: false)]);
      await pumpScreen(tester, const NewPostScreen(), overrides: [forumApiProvider.overrideWithValue(api)], user: testUser(verifiedAt: DateTime.utc(2026)));
      expect(find.text('No active categories are available. Please try again later.'), findsOneWidget);
      expect(find.byType(DropdownButtonFormField<String>), findsNothing);
      final button = tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Start discussion'));
      expect(button.onPressed, isNull);
      expect(api.created, isEmpty);
    });

    testWidgets('posting in a community needs a verified email first', (tester) async {
      final api = await pump(tester, communityId: 'rc1', verified: false);
      expect(find.text('Verify your email to start discussions in communities'), findsOneWidget);
      final button = tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Start discussion'));
      expect(button.onPressed, isNull);
      expect(api.created, isEmpty);
    });

    testWidgets('the same text posted twice is refused with a clear message', (tester) async {
      final api = await pump(tester);
      api.createError = httpFailure(409);
      await tester.enterText(field('Title'), 'How to split data?');
      await tester.enterText(field('Body'), 'By site.');
      await tester.tap(find.text('Start discussion'));
      await tester.pumpAndSettle();
      expect(find.text('You already posted this discussion recently'), findsOneWidget);
    });
  });
}
