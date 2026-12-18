import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_list_row.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/community/data/forum_api.dart';
import 'package:flutter_mobile/features/community/data/forum_citations.dart';
import 'package:flutter_mobile/features/community/presentation/forum_markdown.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// What a discussion says: its text, the research it is about, its sources
/// and its tags.
class ForumPostBody extends StatelessWidget {
  const ForumPostBody({required this.post, super.key});
  final ForumPost post;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      ForumMarkdownText(
        post.content,
        references: post.references,
        style: Theme.of(context).textTheme.bodyLarge,
      ),
      ForumLinkedResearch(post: post),
      ForumReferenceList(content: post.content, references: post.references),
      if (post.tags.isNotEmpty) ...[
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 6,
          children: [for (final t in post.tags) LumiChip(label: '#$t')],
        ),
      ],
    ],
  );
}

/// The paper, research gap and project a discussion is about (web
/// forum-detail "Linked research context"). Nothing when it has none.
class ForumLinkedResearch extends ConsumerWidget {
  const ForumLinkedResearch({required this.post, super.key});
  final ForumPost post;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final paper = post.linkedPaper;
    final gap = post.linkedGap;
    final project = post.linkedProject;
    if (paper == null && gap == null && project == null) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          LumiSectionHeader(title: context.t('Linked research context')),
          LumiRowGroup(
            children: [
              if (paper != null)
                LumiListRow(
                  icon: LucideIcons.newspaper,
                  title: paper.title,
                  subtitle: [
                    context.t('Linked Paper'),
                    if (paper.year != null) '${paper.year}',
                  ].join(' · '),
                  onTap: () => unawaited(
                    openWebHref(context, ref, '/papers/${Uri.encodeComponent(paper.id)}'),
                  ),
                ),
              // The app has no page for someone else's gap or for a project's
              // public summary: both open on the web.
              if (gap != null)
                LumiListRow(
                  icon: LucideIcons.compass,
                  title: gap.title,
                  subtitle: context.t('Linked Candidate Research Gap'),
                  onTap: () => unawaited(
                    openWebPage(context, ref, '/research-gaps?gapId=${Uri.encodeQueryComponent(gap.id)}'),
                  ),
                ),
              if (project != null)
                LumiListRow(
                  icon: LucideIcons.folder,
                  title: project.title,
                  subtitle: context.t('Linked Project'),
                  onTap: () => unawaited(
                    openWebPage(context, ref, '/projects/${Uri.encodeComponent(project.id)}'),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// The numbered sources of a discussion or a reply. A row opens the paper in
/// the app, otherwise its DOI or address in the browser.
class ForumReferenceList extends ConsumerWidget {
  const ForumReferenceList({
    required this.content,
    required this.references,
    this.compact = false,
    super.key,
  });
  final String content;
  final List<ForumReference> references;

  /// A small label instead of a section header (under a reply).
  final bool compact;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sources = numberedReferences(content, references);
    if (sources.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (compact)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(context.t('References'), style: Theme.of(context).textTheme.titleSmall),
            )
          else
            LumiSectionHeader(title: context.t('References')),
          LumiRowGroup(
            children: [
              for (final (number, r) in sources)
                LumiListRow(
                  title: '[$number] ${r.title ?? r.doi ?? context.t('Academic Reference')}',
                  subtitle: r.details,
                  onTap: switch (r.href) {
                    final String href => () => unawaited(openContentLink(context, ref, href)),
                    null => null,
                  },
                ),
            ],
          ),
        ],
      ),
    );
  }
}
