import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:flutter_mobile/features/community/data/forum_citations.dart';
import 'package:flutter_mobile/features/community/presentation/forum_markdown.dart';
import 'package:flutter_mobile/features/community/presentation/forum_post_screen.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';

import 'support/community_fakes.dart';
import 'support/pump_screen.dart';

const _a = '0cf12247-3201-40b4-ad5f-7823d788b8e4';
const _b = '1cf12247-3201-40b4-ad5f-7823d788b8e4';
String _cite(String id) => ':cite[]{paperId="$id"}';

const _refA = ForumReference(paperId: _a, title: 'Paper A', authors: ['An', 'Bình'], year: 2024, venue: 'JMLR');
const _refB = ForumReference(paperId: _b, title: 'Paper B');

(List<Uri>, Override) _opener({bool works = true}) {
  final opened = <Uri>[];
  return (
    opened,
    urlOpenerProvider.overrideWithValue((uri) async {
      opened.add(uri);
      return works;
    }),
  );
}

ForumPost _post(Map<String, Object?> extra) => ForumPost.fromJson({
      'id': 'p1',
      'type': 'PAPER_DISCUSSION',
      'title': 'A discussion',
      'content': 'Body',
      'author': {'id': 'u2', 'fullName': 'Nguyễn An'},
      'createdAt': '2026-11-10T08:00:00Z',
      ...extra,
    });

Finder _text(String text) => find.textContaining(text, findRichText: true);

void main() {
  group('inline citations', () {
    testWidgets('are numbered by first use and open the paper', (tester) async {
      await pumpScreen(
        tester,
        Scaffold(
          body: ForumMarkdownText(
            'First ${_cite(_b)}, then ${_cite(_a)}, again ${_cite(_b)}.',
            references: const [_refA, _refB],
            selectable: false,
          ),
        ),
      );
      expect(find.text('First [1], then [2], again [1].', findRichText: true), findsOneWidget);
      await tester.tapOnText(find.textRange.ofSubstring('[2]'));
      await tester.pumpAndSettle();
      expect(find.text('route:/paper/$_a'), findsOneWidget);
    });

    testWidgets('a source that is gone keeps its number but is no link', (tester) async {
      await pumpScreen(tester, Scaffold(body: ForumMarkdownText('Gone ${_cite(_a)}')));
      expect(find.text('Gone [1]', findRichText: true), findsOneWidget);
      await tester.tap(_text('Gone'));
      await tester.pumpAndSettle();
      expect(_text('route:'), findsNothing);
    });

    testWidgets('code and escaped text stay as written', (tester) async {
      await pumpScreen(
        tester,
        Scaffold(body: ForumMarkdownText('`${_cite(_a)}` and \\${_cite(_b)}', references: const [_refA, _refB])),
      );
      expect(_text('[1]'), findsNothing);
      expect(_text(':cite'), findsWidgets);
    });

    test('the list shows cited sources with the numbers of the text', () {
      List<String> listed(String content, List<ForumReference> refs) =>
          [for (final (n, r) in numberedReferences(content, refs)) '$n ${r.title}'];
      expect(listed('${_cite(_b)} ${_cite(_a.toUpperCase())}', const [_refA, _refB]), ['1 Paper B', '2 Paper A']);
      // The first cited paper is gone: the second keeps its number.
      expect(listed('${_cite(_b)} ${_cite(_a)}', const [_refA]), ['2 Paper A']);
      // Attached without an inline citation: their own order.
      expect(listed('No citation', const [_refA, _refB]), ['1 Paper A', '2 Paper B']);
      expect(listed('`${_cite(_b)}`', const [_refA, _refB]), ['1 Paper A', '2 Paper B']);
      expect(listed(_cite(_a), const []), isEmpty);
    });
  });

  group('links in a body', () {
    Future<List<Uri>> tapLink(WidgetTester tester, String href, {bool works = true}) async {
      final (opened, override) = _opener(works: works);
      await pumpScreen(tester, Scaffold(body: ForumMarkdownText('[link]($href)', selectable: false)), overrides: [override]);
      await tester.tapOnText(find.textRange.ofSubstring('link'));
      await tester.pumpAndSettle();
      return opened;
    }

    testWidgets('another site opens in the browser', (tester) async {
      expect(await tapLink(tester, 'https://doi.org/10.1000/x?a=1#b'), [Uri.parse('https://doi.org/10.1000/x?a=1#b')]);
      // Looks like ours, is not.
      const fake = 'https://lumigap.io.vn.evil.example/papers/w1';
      expect(await tapLink(tester, fake), [Uri.parse(fake)]);
      expect(_text('route:'), findsNothing);
    });

    testWidgets('our own address opens the app screen, or the web page it lacks', (tester) async {
      expect(await tapLink(tester, 'https://lumigap.io.vn/papers/w1'), isEmpty);
      expect(find.text('route:/paper/w1'), findsOneWidget);
      expect(await tapLink(tester, 'https://lumigap.io.vn/research-gaps?gapId=g1'), [
        Uri.parse('https://lumigap.io.vn/research-gaps?gapId=g1'),
      ]);
    });

    testWidgets('other schemes are refused; a failure is said', (tester) async {
      for (final bad in ['javascript:alert(1)', 'intent://x#Intent;end', 'tel:113', 'file:///etc/hosts', '//evil.example/x']) {
        expect(await tapLink(tester, bad), isEmpty, reason: bad);
        expect(find.text('Could not open the link.'), findsOneWidget, reason: bad);
      }
      expect(await tapLink(tester, 'https://example.org/', works: false), hasLength(1));
      expect(find.text('Could not open the link.'), findsOneWidget);
    });
  });

  group('a source opens', () {
    test('its paper, then its DOI, then its address', () {
      expect(const ForumReference(paperId: _a, doi: '10.1/x').href, '/papers/$_a');
      expect(const ForumReference(doi: 'https://doi.org/10.1/x').href, 'https://doi.org/10.1/x');
      expect(const ForumReference(doi: '10.1/a#b?c', url: 'https://e.org').href, 'https://doi.org/10.1/a%23b%3Fc');
      expect(const ForumReference(url: 'https://e.org').href, 'https://e.org');
      expect(const ForumReference(title: 'T').href, isNull);
    });
  });

  group('the discussion screen', () {
    Future<List<Uri>> open(WidgetTester tester, ForumPost post, {List<ForumReply> replies = const []}) async {
      final (opened, override) = _opener();
      await pumpScreen(
        tester,
        const ForumPostScreen(idOrSlug: 'p1'),
        size: const Size(360, 2400),
        overrides: [forumApiProvider.overrideWithValue(FakeForumApi(feed: [post], replyItems: replies)), override],
      );
      return opened;
    }

    testWidgets('shows the linked paper, gap and project and opens each', (tester) async {
      final opened = await open(
        tester,
        _post({
          'linkedPaper': {'id': _a, 'title': longTitle, 'publicationYear': 2024, 'doi': '10.1/x'},
          'linkedResearchGap': {'id': 'g1', 'title': 'A gap'},
          'linkedProject': {'id': 'pr1', 'title': 'A project'},
        }),
      );
      expect(find.text('Linked Paper · 2024'), findsOneWidget);
      await tester.tap(find.text('A gap'));
      await tester.tap(find.text('A project'));
      await tester.pumpAndSettle();
      expect(opened.map((u) => '$u'), [
        'https://lumigap.io.vn/research-gaps?gapId=g1',
        'https://lumigap.io.vn/projects/pr1',
      ]);
      await tester.tap(find.text(longTitle));
      await tester.pumpAndSettle();
      expect(find.text('route:/paper/$_a'), findsOneWidget);
    });

    testWidgets('lists the sources of the post and of a reply', (tester) async {
      final opened = await open(
        tester,
        _post({
          'content': 'See ${_cite(_a)}',
          'references': [
            {'paperId': _a, 'title': 'Paper A', 'authors': ['An'], 'year': 2024, 'venue': 'JMLR'},
          ],
        }),
        replies: [
          ForumReply.fromJson({
            'id': 'r1',
            'author': {'id': 'u3', 'fullName': 'Khoa'},
            'content': 'Also this',
            'createdAt': '2026-11-11T08:00:00Z',
            'references': [
              {'paperId': null, 'doi': '10.1/y', 'title': 'Outside paper'},
            ],
          }),
        ],
      );
      expect(find.text('An · 2024 · JMLR'), findsOneWidget);
      await tester.tap(find.text('[1] Outside paper'));
      await tester.pumpAndSettle();
      expect(opened, [Uri.parse('https://doi.org/10.1/y')]);
      await tester.tap(find.text('[1] Paper A'));
      await tester.pumpAndSettle();
      expect(find.text('route:/paper/$_a'), findsOneWidget);
    });

    testWidgets('shows neither section when there is nothing to link', (tester) async {
      await open(tester, _post({'linkedPaper': null, 'linkedProject': {'id': 'x'}, 'references': null}));
      expect(find.text('Linked research context'), findsNothing);
      expect(find.text('References'), findsNothing);
    });
  });
}
