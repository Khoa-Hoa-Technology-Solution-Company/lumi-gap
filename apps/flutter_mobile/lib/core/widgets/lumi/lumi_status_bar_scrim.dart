import 'package:flutter/material.dart';

/// A band of [color] behind the status bar that appears once the page under
/// it is scrolled, for pages without an app bar whose content scrolls up to
/// the top edge (Home, Profile). Without it the clock and battery icons sit
/// on top of the scrolled text. At the top of the page it is invisible, so
/// the page's own header still reaches the edge.
class LumiStatusBarScrim extends StatefulWidget {
  const LumiStatusBarScrim({required this.color, required this.child, super.key});

  final Color color;
  final Widget child;

  @override
  State<LumiStatusBarScrim> createState() => _LumiStatusBarScrimState();
}

class _LumiStatusBarScrimState extends State<LumiStatusBarScrim> {
  bool _scrolled = false;

  bool _onScroll(ScrollNotification n) {
    // Only the page's own vertical list, not a carousel or a nested list.
    if (n.depth == 0 && n.metrics.axis == Axis.vertical) {
      final scrolled = n.metrics.pixels > 0;
      if (scrolled != _scrolled) setState(() => _scrolled = scrolled);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return Stack(
      children: [
        NotificationListener<ScrollNotification>(onNotification: _onScroll, child: widget.child),
        Positioned(
          top: 0,
          left: 0,
          right: 0,
          height: top,
          child: IgnorePointer(
            child: AnimatedOpacity(
              opacity: _scrolled ? 1 : 0,
              duration: const Duration(milliseconds: 150),
              curve: Curves.easeOut,
              child: ColoredBox(key: const ValueKey('status-bar-scrim'), color: widget.color),
            ),
          ),
        ),
      ],
    );
  }
}
