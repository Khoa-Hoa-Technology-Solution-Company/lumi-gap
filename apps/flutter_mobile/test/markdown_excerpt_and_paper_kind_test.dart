import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/utils/markdown_excerpt.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_hero_app_bar.dart';
import 'package:flutter_mobile/features/papers/domain/paper_kind.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('markdownExcerpt', () {
    test('keeps the words and drops the syntax', () {
      const md = r'''
# Executive summary

**Federated learning** is _rising_ in [healthcare](https://example.org).

- First point with `code`
1. Numbered point
> A quote

| Topic | Papers |
| --- | ---: |
| FL | 12 |

```python
print("hidden")
```
Escaped \[1\] and snake_case_name stay.
''';
      expect(
        markdownExcerpt(md),
        'Executive summary Federated learning is rising in healthcare. '
        'First point with code Numbered point A quote Topic Papers FL 12 '
        'Escaped [1] and snake_case_name stay.',
      );
    });

    test('blank, null-like and image-only input', () {
      expect(markdownExcerpt(''), '');
      expect(markdownExcerpt('   \n  '), '');
      expect(markdownExcerpt('![Trend chart](https://x/y.png)'), 'Trend chart');
    });

    test('reads only the start of a long report', () {
      final long = 'word ' * 5000;
      expect(markdownExcerpt(long).length, lessThanOrEqualTo(4000));
    });
  });

  group('paperKindText', () {
    test('known kinds get their label keys', () {
      expect(paperKindText('book-chapter'), 'Book chapter');
      expect(paperKindText('article'), 'Article');
      expect(paperKindText(' Review '), 'Review paper');
      expect(paperKindText('proceedings'), 'Proceedings');
    });

    test('other catalogue codes are put in words, blank stays blank', () {
      expect(paperKindText('peer-review'), 'Peer review');
      expect(paperKindText('supplementary_materials'), 'Supplementary materials');
      expect(paperKindText('dissertation'), 'Dissertation');
      expect(paperKindText('  '), '');
    });
  });

  group('LumiHeroAppBar', () {
    Widget page() => const Scaffold(appBar: LumiHeroAppBar(title: 'Conferences'));

    testWidgets('a root tab has no back button', (tester) async {
      await tester.pumpWidget(MaterialApp(home: page()));
      expect(find.byType(BackButton), findsNothing);
    });

    testWidgets('a screen opened on top of another has one, and it goes back',
        (tester) async {
      final navigator = GlobalKey<NavigatorState>();
      await tester.pumpWidget(MaterialApp(
        navigatorKey: navigator,
        home: const Scaffold(body: Text('Profile')),
      ));
      unawaited(navigator.currentState!.push(MaterialPageRoute<void>(builder: (_) => page())));
      await tester.pumpAndSettle();
      expect(find.byType(BackButton), findsOneWidget);
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(find.text('Profile'), findsOneWidget);
    });
  });
}
