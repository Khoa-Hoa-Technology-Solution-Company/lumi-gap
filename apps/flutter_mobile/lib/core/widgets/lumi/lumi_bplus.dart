import 'dart:async';

import 'package:flutter/gestures.dart' show kTouchSlop;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/theme/app_colors.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/theme/lumi_tints.dart';

/// B+ "Clarity, refined" building blocks (spec tori-80-bplus-redesign): the
/// production web's soft glows, eyebrow line and glass, plus the motion
/// rules (press, first-load rise). All motion stops when the system asks for
/// reduced motion.

/// Ease-out used for everything a finger did not drag.
const Curve lumiEaseOut = Cubic(0.23, 1, 0.32, 1);

bool lumiReduceMotion(BuildContext context) =>
    MediaQuery.maybeDisableAnimationsOf(context) ?? false;

/// One soft light of [LumiAmbientGlow]: [color] at [peakLight] / [peakDark]
/// opacity at its centre, fading linearly to nothing at [radius]. The centre
/// is [dx] from the left edge (or the right one when [fromRight]) and [dy]
/// from the top.
class LumiGlowBlob {
  const LumiGlowBlob({
    required this.color,
    required this.dx,
    required this.dy,
    required this.radius,
    required this.peakLight,
    required this.peakDark,
    this.fromRight = false,
  });

  final Color color;
  final double dx;
  final double dy;
  final double radius;
  final double peakLight;
  final double peakDark;
  final bool fromRight;

  double peak(Brightness brightness) =>
      brightness == Brightness.dark ? peakDark : peakLight;
}

/// Soft blue / violet / mint light behind the top of a screen, as on the
/// web's sections. Decorative only: hidden from accessibility.
///
/// Text is often drawn straight on the page, so the lights are sized for
/// it (glow_contrast_test): below a 88 dp header `muted` text keeps 4.5:1
/// over any mix of them, and `foregroundSecondary` keeps it everywhere.
/// The blue and violet sit mostly above the screen, under the status bar
/// and title; the mint is faint.
class LumiAmbientGlow extends StatelessWidget {
  const LumiAmbientGlow({this.height = 560, super.key});

  final double height;

  static const List<LumiGlowBlob> blobs = [
    LumiGlowBlob(
      color: LumiGlow.blue,
      dx: 60,
      dy: -120,
      radius: 260,
      peakLight: 0.45,
      peakDark: 0.2,
    ),
    LumiGlowBlob(
      color: LumiGlow.violet,
      dx: 30,
      dy: -110,
      radius: 220,
      peakLight: 0.35,
      peakDark: 0.16,
      fromRight: true,
    ),
    LumiGlowBlob(
      color: LumiGlow.mint,
      dx: 250,
      dy: 360,
      radius: 170,
      peakLight: 0.25,
      peakDark: 0.08,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    return IgnorePointer(
      child: ExcludeSemantics(
        child: SizedBox(
          height: height,
          width: double.infinity,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              for (final b in blobs)
                Positioned(
                  left: b.fromRight ? null : b.dx - b.radius,
                  right: b.fromRight ? b.dx - b.radius : null,
                  top: b.dy - b.radius,
                  child: Container(
                    width: b.radius * 2,
                    height: b.radius * 2,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: RadialGradient(
                        colors: [
                          b.color.withValues(alpha: b.peak(brightness)),
                          b.color.withValues(alpha: 0),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A root screen on the page colour with the ambient glow behind its top:
/// [child] (a Scaffold) must have a transparent background.
class LumiGlowPage extends StatelessWidget {
  const LumiGlowPage({required this.child, super.key});

  final Widget child;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: context.lumi.background,
    child: Stack(
      children: [
        const Positioned(top: 0, left: 0, right: 0, child: LumiAmbientGlow()),
        Positioned.fill(child: child),
      ],
    ),
  );
}

/// A [Scaffold] on the B+ page: the page colour with the ambient glow behind
/// the top, the app bar and body drawn over it. Same parameters as the
/// Scaffold it replaces, so a screen swaps the name and nothing else.
class LumiPageScaffold extends StatelessWidget {
  const LumiPageScaffold({
    this.appBar,
    this.body,
    this.floatingActionButton,
    this.floatingActionButtonLocation,
    this.bottomNavigationBar,
    this.bottomSheet,
    this.resizeToAvoidBottomInset,
    this.extendBody = false,
    super.key,
  });

  final PreferredSizeWidget? appBar;
  final Widget? body;
  final Widget? floatingActionButton;
  final FloatingActionButtonLocation? floatingActionButtonLocation;
  final Widget? bottomNavigationBar;
  final Widget? bottomSheet;
  final bool? resizeToAvoidBottomInset;
  final bool extendBody;

  @override
  Widget build(BuildContext context) => LumiGlowPage(
    child: Scaffold(
      backgroundColor: Colors.transparent,
      appBar: appBar,
      body: body,
      floatingActionButton: floatingActionButton,
      floatingActionButtonLocation: floatingActionButtonLocation,
      bottomNavigationBar: bottomNavigationBar,
      bottomSheet: bottomSheet,
      resizeToAvoidBottomInset: resizeToAvoidBottomInset,
      extendBody: extendBody,
    ),
  );
}

/// The one highlighted card of a screen (B+): solid brand blue, white text,
/// a soft blue shadow. Use once per screen, for its main figure (your rank,
/// your balance). Text inside uses `tints.onHero` / `tints.onHeroSoft`.
class LumiFeatureCard extends StatelessWidget {
  const LumiFeatureCard({
    required this.child,
    this.padding = const EdgeInsets.all(20),
    super.key,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;

  static const BorderRadius radius = BorderRadius.all(Radius.circular(24));

  @override
  Widget build(BuildContext context) {
    final tints = context.tints;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: radius,
        boxShadow: dark
            ? null
            : [
                BoxShadow(
                  color: tints.hero.withValues(alpha: 0.32),
                  blurRadius: 32,
                  offset: const Offset(0, 14),
                  spreadRadius: -12,
                ),
              ],
      ),
      child: Material(
        color: tints.hero,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: IconTheme.merge(
          data: IconThemeData(color: tints.onHero),
          child: DefaultTextStyle.merge(
            style: TextStyle(color: tints.onHero),
            child: Padding(padding: padding, child: child),
          ),
        ),
      ),
    );
  }
}

/// "—— A little curiosity." The short rule and small line above a heading,
/// as the web hero has.
class LumiEyebrow extends StatelessWidget {
  const LumiEyebrow(this.text, {this.color, super.key});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? context.lumi.foregroundSecondary;
    return Row(
      children: [
        Container(width: 22, height: 1.5, color: c),
        const SizedBox(width: 8),
        Flexible(
          child: Text(
            text,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.labelLarge?.copyWith(
              color: c,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}

/// The glass surface of the web header, for the nav bar, the search field and
/// floating buttons only. Nearly opaque instead of a live backdrop blur: a
/// blur re-renders what is behind it on every scrolled frame, which drops
/// frames on mid-range Android phones.
class LumiGlass extends StatelessWidget {
  const LumiGlass({
    required this.child,
    this.borderRadius = const BorderRadius.all(Radius.circular(999)),
    this.shadow = true,
    super.key,
  });

  final Widget child;
  final BorderRadius borderRadius;
  final bool shadow;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: borderRadius,
        boxShadow: shadow
            ? [
                BoxShadow(
                  color: LumiGlow.shadow.withValues(alpha: dark ? 0.45 : 0.16),
                  blurRadius: 32,
                  offset: const Offset(0, 14),
                  spreadRadius: -14,
                ),
              ]
            : null,
      ),
      child: ClipRRect(
        borderRadius: borderRadius,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: lumi.surface.withValues(alpha: dark ? 0.97 : 0.95),
            borderRadius: borderRadius,
            border: Border.all(
              color: dark ? lumi.line : LumiGlow.glassEdge,
            ),
          ),
          child: child,
        ),
      ),
    );
  }
}

/// Gives a little under the finger: scale 0.97 on press, 120 ms. The child
/// keeps its own tap handling; this only listens.
class LumiPressable extends StatefulWidget {
  const LumiPressable({required this.child, super.key});

  final Widget child;

  @override
  State<LumiPressable> createState() => _LumiPressableState();
}

class _LumiPressableState extends State<LumiPressable> {
  bool _down = false;
  Offset? _start;

  void _set(bool down) {
    if (_down != down) setState(() => _down = down);
  }

  @override
  Widget build(BuildContext context) {
    if (lumiReduceMotion(context)) return widget.child;
    return Listener(
      onPointerDown: (e) {
        _start = e.position;
        _set(true);
      },
      // A drag that starts on the card is a scroll, not a press: let go
      // as soon as the finger moves past the touch slop.
      onPointerMove: (e) {
        final start = _start;
        if (start != null && (e.position - start).distance > kTouchSlop) {
          _set(false);
        }
      },
      onPointerUp: (_) => _set(false),
      onPointerCancel: (_) => _set(false),
      child: AnimatedScale(
        scale: _down ? 0.97 : 1,
        duration: const Duration(milliseconds: 120),
        curve: lumiEaseOut,
        child: widget.child,
      ),
    );
  }
}

/// First-load entrance: fades in while rising 8 px, 260 ms, each [index]
/// 40 ms after the previous, capped at 8 so a long list never waits. Runs
/// once per mount, never on rebuilds.
class LumiRise extends StatefulWidget {
  const LumiRise({required this.index, required this.child, super.key});

  final int index;
  final Widget child;

  @override
  State<LumiRise> createState() => _LumiRiseState();
}

class _LumiRiseState extends State<LumiRise>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 260),
  );
  Timer? _delay;

  @override
  void initState() {
    super.initState();
    final wait = Duration(milliseconds: 40 * widget.index.clamp(0, 7));
    _delay = Timer(wait, () {
      if (mounted) unawaited(_controller.forward());
    });
  }

  @override
  void dispose() {
    _delay?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (lumiReduceMotion(context)) return widget.child;
    final curved = CurvedAnimation(parent: _controller, curve: lumiEaseOut);
    return FadeTransition(
      opacity: curved,
      child: AnimatedBuilder(
        animation: curved,
        builder: (context, child) => Transform.translate(
          offset: Offset(0, 8 * (1 - curved.value)),
          child: child,
        ),
        child: widget.child,
      ),
    );
  }
}

/// Save / follow feedback: when [on] turns true the child pops
/// (1 → 1.28 → 1, 220 ms) with a light haptic on the same frame. Turning it
/// off is quiet.
class LumiPop extends StatefulWidget {
  const LumiPop({required this.on, required this.child, super.key});

  final bool on;
  final Widget child;

  @override
  State<LumiPop> createState() => _LumiPopState();
}

class _LumiPopState extends State<LumiPop> with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 220),
  );
  late final Animation<double> _scale = TweenSequence<double>([
    TweenSequenceItem(tween: Tween(begin: 1, end: 1.28), weight: 45),
    TweenSequenceItem(tween: Tween(begin: 1.28, end: 1), weight: 55),
  ]).animate(CurvedAnimation(parent: _controller, curve: lumiEaseOut));

  @override
  void didUpdateWidget(LumiPop oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.on && !oldWidget.on) {
      unawaited(HapticFeedback.lightImpact());
      if (!lumiReduceMotion(context)) unawaited(_controller.forward(from: 0));
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      ScaleTransition(scale: _scale, child: widget.child);
}
