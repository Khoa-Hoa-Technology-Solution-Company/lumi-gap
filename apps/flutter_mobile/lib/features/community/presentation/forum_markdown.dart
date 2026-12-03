import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// A forum post or reply body, written in Markdown on the web (GitHub
/// flavour: bold, lists, tables, code, escapes such as `\[`). Links open
/// in the app when they are app pages, otherwise in the browser. Images
/// are not fetched from user content: their description is shown as a
/// link to them instead.
class ForumMarkdownText extends ConsumerWidget {
  const ForumMarkdownText(
    this.content, {
    this.style,
    this.selectable = true,
    super.key,
  });

  final String content;

  /// False where a long-press already opens the item's actions (a reply's
  /// sheet has "Copy"): selection would take the gesture.
  final bool selectable;

  /// The paragraph style (the post body is larger than a reply).
  final TextStyle? style;

  void _open(BuildContext context, WidgetRef ref, String? href) {
    final target = href?.trim() ?? '';
    if (target.isEmpty) return;
    unawaited(openWebHref(context, ref, target));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final body = (style ?? theme.textTheme.bodyMedium)?.copyWith(
      color: lumi.foreground,
      height: 1.5,
    );
    return MarkdownBody(
      data: content,
      selectable: selectable,
      softLineBreak: true,
      onTapLink: (_, href, _) => _open(context, ref, href),
      imageBuilder: (uri, _, alt) {
        final label = (alt ?? '').trim();
        return InkWell(
          onTap: uri.hasScheme ? () => _open(context, ref, uri.toString()) : null,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(LucideIcons.image, size: 16, color: lumi.primary),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label.isEmpty ? context.t('Image') : label,
                  style: body?.copyWith(color: lumi.primary),
                ),
              ),
            ],
          ),
        );
      },
      styleSheet: MarkdownStyleSheet.fromTheme(theme).copyWith(
        p: body,
        listBullet: body,
        a: body?.copyWith(
          color: lumi.primary,
          decoration: TextDecoration.underline,
        ),
        code: theme.textTheme.bodySmall?.copyWith(
          fontFamily: 'monospace',
          color: lumi.foreground,
          backgroundColor: lumi.line,
        ),
        blockquote: body?.copyWith(color: lumi.foregroundSecondary),
      ),
    );
  }
}
