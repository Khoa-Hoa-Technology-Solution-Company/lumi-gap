import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/readable_text.dart';

/// The page under LumiAmbientGlow at ([x], [y]): every light composited, in
/// order, over the page colour, as the radial gradients paint them.
Color _pageAt(double x, double y, double width, Brightness brightness) {
  final lumi = brightness == Brightness.dark
      ? LumiColors.dark
      : LumiColors.light;
  var bg = lumi.background;
  for (final b in LumiAmbientGlow.blobs) {
    final cx = b.fromRight ? width - b.dx : b.dx;
    final d = math.sqrt(math.pow(x - cx, 2) + math.pow(y - b.dy, 2));
    final a = (b.peak(brightness) * (1 - d / b.radius)).clamp(0.0, 1.0);
    if (a > 0) bg = composite(b.color.withValues(alpha: a), bg);
  }
  return bg;
}

/// The lowest contrast of [fg] over the glow from [fromY] down, on a grid.
double _worst(Color fg, double width, Brightness brightness, double fromY) {
  var worst = double.infinity;
  for (var y = fromY; y <= 700; y += 2) {
    for (var x = 0.0; x <= width; x += 2) {
      worst = math.min(worst, contrastRatio(fg, _pageAt(x, y, width, brightness)));
    }
  }
  return worst;
}

void main() {
  // Text on the page itself (not on a card) sits over the glow, which the
  // screen matrix cannot see: it reads a gradient as no fill.
  for (final brightness in Brightness.values) {
    final lumi = brightness == Brightness.dark
        ? LumiColors.dark
        : LumiColors.light;
    for (final width in [320.0, 412.0]) {
      test('$brightness ${width}dp: muted text below the header keeps 4.5:1',
          () {
        // 88 dp: status bar plus the 64 dp app bar.
        expect(_worst(lumi.muted, width, brightness, 88),
            greaterThanOrEqualTo(4.5));
      });
      test('$brightness ${width}dp: secondary text keeps 4.5:1 everywhere',
          () {
        expect(_worst(lumi.foregroundSecondary, width, brightness, -40),
            greaterThanOrEqualTo(4.5));
      });
      test('$brightness ${width}dp: primary text below the header keeps 4.5:1',
          () {
        expect(_worst(lumi.primary, width, brightness, 88),
            greaterThanOrEqualTo(4.5));
      });
      test('$brightness ${width}dp: primary headings keep 3:1 everywhere', () {
        // Large text (the Home heading's second line) needs 3:1.
        expect(_worst(lumi.primary, width, brightness, -40),
            greaterThanOrEqualTo(3));
      });
    }
  }
}
