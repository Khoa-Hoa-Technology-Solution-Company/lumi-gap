import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_linked_back.dart';

/// The header of a root tab (B+ "Clarity, refined"): a large bold title on
/// the page itself, with an optional [bottom] (a search field, segmented
/// tabs) under it. The page's ambient glow shows through; status bar icons
/// contrast with the page. A screen opened on top of another (Conferences
/// from Profile) gets a back button; a root tab has none.
class LumiHeroAppBar extends StatelessWidget implements PreferredSizeWidget {
  const LumiHeroAppBar({
    required this.title,
    this.eyebrow,
    this.actions = const [],
    this.bottom,
    this.bottomHeight = 0,
    super.key,
  });

  final String title;

  /// The small line with a rule above the title (the web hero's).
  final String? eyebrow;
  final List<Widget> actions;

  /// Drawn under the title; [bottomHeight] is its height.
  final Widget? bottom;
  final double bottomHeight;

  static const double _toolbarHeight = 68;
  static const double _bottomGap = 12;

  double get _toolbar => eyebrow == null ? _toolbarHeight : _toolbarHeight + 22;

  @override
  Size get preferredSize => Size.fromHeight(
        _toolbar + (bottom == null ? 0 : bottomHeight + _bottomGap),
      );

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    final theme = Theme.of(context);
    final dark = theme.brightness == Brightness.dark;
    final canPop = ModalRoute.of(context)?.canPop ?? false;
    final leading = canPop ? const BackButton() : linkedPageBack(context);
    return AppBar(
      automaticallyImplyLeading: false,
      leading: leading,
      toolbarHeight: _toolbar,
      // Clear: the page (and its glow) is the header's background.
      backgroundColor: Colors.transparent,
      foregroundColor: lumi.foreground,
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: 0,
      systemOverlayStyle:
          dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
      titleSpacing: leading == null ? 20 : 4,
      title: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (eyebrow != null) ...[
            LumiEyebrow(eyebrow!),
            const SizedBox(height: 4),
          ],
          Semantics(
            header: true,
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.headlineMedium?.copyWith(
                color: lumi.foreground,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.6,
              ),
            ),
          ),
        ],
      ),
      actions: [...actions, if (actions.isNotEmpty) const SizedBox(width: 8)],
      bottom: bottom == null
          ? null
          : PreferredSize(
              preferredSize: Size.fromHeight(bottomHeight + _bottomGap),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, _bottomGap),
                child: SizedBox(height: bottomHeight, child: bottom),
              ),
            ),
    );
  }
}
