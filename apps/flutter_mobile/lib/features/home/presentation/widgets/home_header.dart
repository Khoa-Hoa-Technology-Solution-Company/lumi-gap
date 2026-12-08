import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_brand_logo.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_controls.dart';
import 'package:flutter_mobile/core/widgets/notification_bell.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// The web's "Try searching:" examples (research-composer.tsx `suggestions`),
/// the first two that fit a phone row.
const homeSearchSuggestions = [
  'Large Language Models', // i18n-ignore: research topic, searched as typed
  'Object Detection', // i18n-ignore: research topic, searched as typed
];

/// The four entry points under the search box (B+: one tint, Lucide).
final List<(IconData, String, String)> homeShortcuts = [
  // A chart, not an arrow: the arrows mean a verdict (rising, declining).
  (LucideIcons.chartLine, tk('Trends'), '/trends'),
  (LucideIcons.lightbulb, tk('Gaps'), '/gaps'),
  (LucideIcons.fileText, tk('Reports'), '/reports'),
  (LucideIcons.trophy, tk('Rankings'), '/rankings'),
];

/// The top of Home in B+ "Clarity, refined": the logo and bell, the web's
/// eyebrow and two-tone heading, glass search with the web's suggestions,
/// and the shortcuts. The highlighted topic stays the trending section's own
/// featured card, which only appears for a rising lead topic.
class HomeHeader extends StatelessWidget {
  const HomeHeader({
    required this.name,
    required this.go,
    super.key,
  });

  final String? name;
  final void Function(String path) go;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        MediaQuery.paddingOf(context).top + 12,
        20,
        24,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Row(
            children: [
              LumiBrandLogo(height: 30),
              Spacer(),
              NotificationBell(onHero: true),
            ],
          ),
          const SizedBox(height: 20),
          LumiEyebrow(context.t('A little curiosity. A new possibility.')),
          const SizedBox(height: 6),
          // Two lines, the second in the brand colour, as the web hero.
          Semantics(
            header: true,
            child: DefaultTextStyle.merge(
              style: theme.textTheme.headlineMedium?.copyWith(
                fontWeight: FontWeight.w800,
                letterSpacing: -0.6,
                height: 1.12,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name == null
                        ? context.t('Hello')
                        : context.t('Hello, {{name}}', {'name': name}),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  Text(
                    context.t('What will you discover?'),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: lumi.primary),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 18),
          LumiSearchButton(
            hint: context.t('Search papers, keywords…'),
            onPressed: () => go('/search'),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                context.t('Try'),
                style: theme.textTheme.labelLarge?.copyWith(
                  color: lumi.foregroundSecondary,
                ),
              ),
              for (final q in homeSearchSuggestions)
                LumiPressable(
                  child: ActionChip(
                    label: Text(q),
                    onPressed: () => go(
                      Uri(
                        path: '/search',
                        queryParameters: {'q': q},
                      ).toString(),
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 20),
          // Equal heights, whichever label takes two lines.
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, (icon, label, path))
                    in homeShortcuts.indexed) ...[
                  if (i > 0) const SizedBox(width: 10),
                  Expanded(
                    child: LumiPressable(
                      child: LumiShortcutTile(
                        icon: icon,
                        label: context.t(label),
                        onPressed: () => go(path),
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
