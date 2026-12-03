import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_status_bar_scrim.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
    'the band behind the status bar shows only while the page is scrolled',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: const MediaQueryData(padding: EdgeInsets.only(top: 40)),
            child: LumiStatusBarScrim(
              color: Colors.blue,
              child: ListView(
                children: [
                  // A horizontal carousel scrolling must not show the band.
                  SizedBox(
                    height: 100,
                    child: ListView(
                      key: const ValueKey('carousel'),
                      scrollDirection: Axis.horizontal,
                      children: [
                        for (var i = 0; i < 20; i++)
                          SizedBox(width: 120, child: Text('card $i')),
                      ],
                    ),
                  ),
                  for (var i = 0; i < 60; i++)
                    SizedBox(height: 60, child: Text('row $i')),
                ],
              ),
            ),
          ),
        ),
      );
      double opacity() => tester
          .widget<AnimatedOpacity>(
            find.ancestor(
              of: find.byKey(const ValueKey('status-bar-scrim')),
              matching: find.byType(AnimatedOpacity),
            ),
          )
          .opacity;
      expect(
        tester.getSize(find.byKey(const ValueKey('status-bar-scrim'))).height,
        40,
      );
      expect(opacity(), 0);

      await tester.drag(
        find.byKey(const ValueKey('carousel')),
        const Offset(-300, 0),
      );
      await tester.pumpAndSettle();
      expect(opacity(), 0);

      await tester.drag(find.text('row 3'), const Offset(0, -300));
      await tester.pumpAndSettle();
      expect(opacity(), 1);

      await tester.drag(find.byType(ListView).first, const Offset(0, 2000));
      await tester.pumpAndSettle();
      expect(opacity(), 0);
    },
  );
}
