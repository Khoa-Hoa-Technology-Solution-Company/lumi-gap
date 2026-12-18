import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Shown for a link the app has no screen for (a web-only page such as a
/// project's allocation review): offers it on the web, or Home.
class WebOnlyPageScreen extends ConsumerWidget {
  const WebOnlyPageScreen({required this.location, super.key});

  /// The path that was opened (same as on the web).
  final String location;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final onWeb = webUrlFor(location) != null;
    return LumiPageScaffold(
      appBar: AppBar(title: Text(context.t('Open on the web'))),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: LumiEmptyState(
                icon: LucideIcons.arrowUpRight,
                title: context.t('This page is on the web'),
                message: context.t('The app does not have this page yet. You can open it in your browser.'),
                actionLabel: onWeb ? context.t('Open in browser') : null,
                onAction: onWeb ? () => unawaited(openWebPage(context, ref, location)) : null,
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(20),
              child: TextButton(
                onPressed: () => context.go('/'),
                child: Text(context.t('Go to Home')),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
