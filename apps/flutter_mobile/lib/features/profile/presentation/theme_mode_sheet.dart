import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/theme/theme_provider.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

String themeModeLabel(ThemeMode mode) => switch (mode) {
      ThemeMode.system => tk('System default'),
      ThemeMode.light => tk('Light'),
      ThemeMode.dark => tk('Dark'),
    };

IconData themeModeIcon(ThemeMode mode) => switch (mode) {
      ThemeMode.system => LucideIcons.sunMoon,
      ThemeMode.light => LucideIcons.sun,
      ThemeMode.dark => LucideIcons.moon,
    };

/// Bottom sheet with the three theme choices; a choice applies immediately.
Future<void> showThemeModeSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    // Over the bottom navigation bar, dimming it too.
    useRootNavigator: true,
    context: context,
    builder: (_) => const ThemeModeSheet(),
  );
}

class ThemeModeSheet extends ConsumerWidget {
  const ThemeModeSheet({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mode = ref.watch(themeModeProvider);
    final theme = Theme.of(context);

    return SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Text(context.t('Appearance'), style: theme.textTheme.titleLarge),
          ),
          RadioGroup<ThemeMode>(
            groupValue: mode,
            onChanged: (value) {
              if (value != null) {
                unawaited(
                  ref.read(themeModeProvider.notifier).setMode(value),
                );
              }
            },
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final option in ThemeMode.values)
                  RadioListTile<ThemeMode>(
                    value: option,
                    minVerticalPadding: 16,
                    title: Text(
                      context.t(themeModeLabel(option)),
                      style: theme.textTheme.bodyLarge
                          ?.copyWith(color: context.lumi.foreground),
                    ),
                    secondary: Icon(themeModeIcon(option)),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}
