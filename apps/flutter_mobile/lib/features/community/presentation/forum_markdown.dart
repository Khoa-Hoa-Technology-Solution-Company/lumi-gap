import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_mobile/core/config/app_config.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:flutter_mobile/features/community/data/forum_citations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

final RegExp _communityPostImage = RegExp(
  r'^/api/v1/community-post-images/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',
  caseSensitive: false,
);

/// Address of the illustration of a scheduled AI post, which LumiGap's own
/// API serves (web `COMMUNITY_POST_IMAGE`); null for any other image.
Uri? communityPostImageUrl(Uri uri) =>
    _communityPostImage.hasMatch(uri.toString())
    ? Uri.parse(AppConfig.apiBaseUrl).resolveUri(uri)
    : null;

/// A forum post or reply body, written in Markdown on the web (GitHub
/// flavour: bold, lists, tables, code, escapes such as `\[`). Links open
/// in the app when they are app pages, otherwise in the browser. Only
/// LumiGap's own post illustrations are shown; other images are not fetched
/// from user content: their description is shown as a link to them instead.
class ForumMarkdownText extends ConsumerWidget {
  const ForumMarkdownText(
    this.content, {
    this.references = const [],
    this.style,
    this.selectable = true,
    super.key,
  });

  final String content;

  /// The body's sources: an inline citation links to one of them.
  final List<ForumReference> references;

  /// False where a long-press already opens the item's actions (a reply's
  /// sheet has "Copy"): selection would take the gesture.
  final bool selectable;

  /// The paragraph style (the post body is larger than a reply).
  final TextStyle? style;

  void _open(BuildContext context, WidgetRef ref, String? href) {
    final target = href?.trim() ?? '';
    if (target.isEmpty) return;
    unawaited(openContentLink(context, ref, target));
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
      inlineSyntaxes: [ForumCitationSyntax(references)],
      onTapLink: (_, href, _) => _open(context, ref, href),
      imageBuilder: (uri, _, alt) {
        final label = (alt ?? '').trim();
        final own = communityPostImageUrl(uri);
        final target = own ?? uri;
        final link = InkWell(
          onTap: target.hasScheme
              ? () => _open(context, ref, target.toString())
              : null,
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
        if (own == null) return link;
        return _PostIllustration(
          url: own,
          label: label.isEmpty ? context.t('Image') : label,
          fallback: link,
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

/// The illustration across the body's width. Its place is kept while it
/// loads (they are generated at about 16:9); [fallback] when it cannot be.
class _PostIllustration extends StatelessWidget {
  const _PostIllustration({
    required this.url,
    required this.label,
    required this.fallback,
  });

  final Uri url;
  final String label;
  final Widget fallback;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: Image.network(
        url.toString(),
        width: double.infinity,
        fit: BoxFit.fitWidth,
        // Decoded at screen size: the originals are far larger.
        cacheWidth:
            (MediaQuery.sizeOf(context).width *
                    MediaQuery.devicePixelRatioOf(context))
                .round(),
        semanticLabel: label,
        frameBuilder: (_, child, frame, loadedAtOnce) =>
            frame != null || loadedAtOnce
            ? child
            : AspectRatio(
                aspectRatio: 16 / 9,
                child: ColoredBox(color: lumi.surfaceMuted),
              ),
        errorBuilder: (_, _, _) => fallback,
      ),
    );
  }
}
