import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_avatar.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_linked_back.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_list_row.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/academic_profiles/data/public_profile_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// A member's public academic profile (web `/u/:handle`, `/academics/:userId`).
/// Read only; the owner edits theirs from Profile, and the forum activity
/// pages stay on the web.
class PublicProfileScreen extends ConsumerWidget {
  const PublicProfileScreen({
    this.userId,
    this.handle,
    this.preview = false,
    super.key,
  });

  final String? userId;
  final String? handle;

  /// The owner previewing their profile as a public visitor.
  final bool preview;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final who = (userId: userId, handle: handle, preview: preview);
    final query = ref.watch(publicProfileProvider(who));
    return LumiPageScaffold(
      appBar: AppBar(
        leading: linkedPageBack(context),
        title: Text(context.t('Academic profile')),
      ),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(publicProfileProvider(who)),
        child: switch (query) {
          AsyncValue(:final value?) => _ProfileBody(
            profile: value,
            preview: preview,
          ),
          AsyncValue(:final error?) => ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              LumiErrorState(
                // A private, missing or members-only profile answers 403/404.
                message: switch (failureStatus(error)) {
                  403 || 404 => context.t(
                    'This profile may be private or no longer available.',
                  ),
                  _ => context.t(failureMessageKey(error)),
                },
                retrying: query.isLoading,
                onRetry: () => ref.invalidate(publicProfileProvider(who)),
              ),
            ],
          ),
          _ => const LumiPageSkeleton(height: 120, leadHeight: 160),
        },
      ),
    );
  }
}

class _ProfileBody extends ConsumerWidget {
  const _ProfileBody({required this.profile, required this.preview});
  final PublicProfile profile;
  final bool preview;

  Future<void> _openUrl(BuildContext context, WidgetRef ref, String url) async {
    final uri = Uri.tryParse(url);
    final messenger = ScaffoldMessenger.of(context);
    final failed = context.t('Could not open the link.');
    var opened = false;
    if (uri != null && (uri.scheme == 'https' || uri.scheme == 'http')) {
      try {
        opened = await ref.read(urlOpenerProvider)(uri);
      } on Object catch (_) {}
    }
    if (!opened) messenger.showSnackBar(SnackBar(content: Text(failed)));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = profile;
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final muted = theme.textTheme.bodyMedium?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final place = [
      p.department,
      p.institutionName,
    ].whereType<String>().join(' · ');

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 32),
      children: [
        if (preview) ...[
          _PreviewBanner(notice: p.previewNotice),
          const SizedBox(height: 12),
        ],
        // B+: the person is the page's header, on the page itself (as the
        // paper title on Paper detail); the about text is the first card.
        Column(
          children: [
            LumiAvatar(name: p.displayName, size: 84),
            const SizedBox(height: 12),
            Semantics(
              header: true,
              child: Text.rich(
                TextSpan(
                  text: p.displayName,
                  children: [
                    if (p.verifiedScopes.isNotEmpty)
                      WidgetSpan(
                        alignment: PlaceholderAlignment.middle,
                        child: _VerifiedBadge(profile: p),
                      ),
                  ],
                ),
                textAlign: TextAlign.center,
                style: theme.textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.3,
                ),
              ),
            ),
            const SizedBox(height: 4),
            Text(
              [context.t(p.roleKey), ?p.roleDetail].join(' · '),
              textAlign: TextAlign.center,
              style: muted,
            ),
            if (p.titleKey case final title?)
              Text(context.t(title), textAlign: TextAlign.center, style: muted),
            if (place.isNotEmpty)
              Text(place, textAlign: TextAlign.center, style: muted),
            if (p.publicHandle != null)
              Text(
                '@${p.publicHandle}',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: context.lumi.primary,
                ),
              ),
            if (p.reviewOpen || p.mentoringOpen) ...[
              const SizedBox(height: 12),
              Wrap(
                alignment: WrapAlignment.center,
                spacing: 6,
                runSpacing: 6,
                children: [
                  if (p.reviewOpen)
                    LumiChip(
                      label: context.t('Open for peer review'),
                      tone: LumiChipTone.success,
                    ),
                  if (p.mentoringOpen)
                    LumiChip(
                      label: context.t('Accepting mentoring teams'),
                      tone: LumiChipTone.primary,
                    ),
                ],
              ),
            ],
          ],
        ),
        if (p.headline != null || p.biography != null) ...[
          const SizedBox(height: 20),
          LumiCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (p.headline != null)
                  Text(p.headline!, style: theme.textTheme.titleSmall),
                if (p.headline != null && p.biography != null)
                  const SizedBox(height: 8),
                if (p.biography != null) _Expandable(text: p.biography!),
              ],
            ),
          ),
        ],
        if (p.researchAreas.isNotEmpty ||
            p.skills.isNotEmpty ||
            p.methods.isNotEmpty) ...[
          const SizedBox(height: 24),
          LumiSectionHeader(title: context.t('Research & expertise')),
          LumiCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (label, values) in [
                  (tk('Research areas'), p.researchAreas),
                  (tk('Skills & expertise'), p.skills),
                  (tk('Research methods'), p.methods),
                ])
                  if (values.isNotEmpty) ...[
                    Text(context.t(label), style: theme.textTheme.titleSmall),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [for (final v in values) LumiChip(label: v)],
                    ),
                    const SizedBox(height: 12),
                  ],
              ],
            ),
          ),
        ],
        if (p.mentoringOpen && p.supportTopics.isNotEmpty) ...[
          const SizedBox(height: 24),
          LumiSectionHeader(
            title: context.t('Collaboration & mentoring preferences'),
          ),
          LumiCard(
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [for (final t in p.supportTopics) LumiChip(label: t)],
            ),
          ),
        ],
        const SizedBox(height: 24),
        LumiSectionHeader(title: context.t('Scholarly publications')),
        if (p.featuredWorks.isEmpty)
          Text(context.t('No scholarly publications listed yet.'), style: muted)
        else
          LumiRowGroup(
            children: [
              for (final w in p.featuredWorks)
                LumiListRow(
                  icon: LucideIcons.newspaper,
                  title: w.title,
                  subtitle: w.year?.toString(),
                  onTap: switch (w) {
                    FeaturedWork(:final paperId?) => () => unawaited(
                      context.push('/paper/${Uri.encodeComponent(paperId)}'),
                    ),
                    FeaturedWork(:final doi?) => () => unawaited(
                      _openUrl(context, ref, 'https://doi.org/$doi'),
                    ),
                    FeaturedWork(:final href?) => () => unawaited(
                      _openUrl(context, ref, href),
                    ),
                    _ => null,
                  },
                  showChevron:
                      w.paperId != null || w.doi != null || w.href != null,
                ),
            ],
          ),
        const SizedBox(height: 24),
        LumiSectionHeader(title: context.t('Research projects')),
        if (p.projects.isEmpty)
          Text(context.t('No visible research projects yet.'), style: muted)
        else
          LumiRowGroup(
            children: [
              for (final project in p.projects)
                LumiListRow(
                  icon: LucideIcons.folder,
                  title: project.title,
                  subtitle: context.t(
                    projectRoleLabels[project.role] ?? project.role,
                  ),
                  onTap: () => unawaited(
                    context.push(
                      '/project/${Uri.encodeComponent(project.projectId)}',
                    ),
                  ),
                ),
            ],
          ),
        if (p.links.isNotEmpty) ...[
          const SizedBox(height: 24),
          LumiSectionHeader(
            title: context.t('Academic identity & scholarly links'),
          ),
          LumiRowGroup(
            children: [
              for (final link in p.links)
                LumiListRow(
                  icon: LucideIcons.link,
                  title:
                      identityProviderLabels[link.provider] ??
                      link.label ??
                      link.provider,
                  subtitle: link.label,
                  value: link.verified ? context.t('Verified') : null,
                  onTap: () => unawaited(_openUrl(context, ref, link.url)),
                ),
            ],
          ),
        ],
        const SizedBox(height: 16),
        OutlinedButton.icon(
          onPressed: () =>
              unawaited(openWebPage(context, ref, '${p.webPath}/activity')),
          icon: const Icon(LucideIcons.arrowUpRight, size: 16),
          label: Text(context.t('Forum activity')),
        ),
      ],
    );
  }
}

/// What the owner is looking at (web `public-academic-profile.tsx`): the
/// public view, or why visitors see less.
class _PreviewBanner extends StatelessWidget {
  const _PreviewBanner({required this.notice});
  final String? notice;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    final restricted = notice == 'PRIVATE' || notice == 'MEMBERS_ONLY';
    final text = switch (notice) {
      'PRIVATE' => context.t(
        "Your profile is currently Private — public visitors will see 'Profile unavailable'. Previewing does not change your privacy setting.",
      ),
      'MEMBERS_ONLY' => context.t(
        'Your profile is visible to LumiGap members only — signed-out visitors cannot see it. Previewing does not change your privacy setting.',
      ),
      _ => context.t(
        'Previewing your profile as a public visitor. Private emails, documents, and private projects are hidden.',
      ),
    };
    return Semantics(
      liveRegion: true,
      child: LumiCard(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              restricted ? LucideIcons.lock : LucideIcons.eye,
              size: 20,
              color: restricted ? lumi.warning : lumi.primary,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(text, style: Theme.of(context).textTheme.bodyMedium),
            ),
          ],
        ),
      ),
    );
  }
}

/// The verification badge after the name (web `AcademicVerificationBadge`):
/// opens what exactly is verified, and what that does not certify.
class _VerifiedBadge extends StatelessWidget {
  const _VerifiedBadge({required this.profile});
  final PublicProfile profile;

  Future<void> _show(BuildContext context) => showModalBottomSheet<void>(
    // Over the bottom navigation bar, dimming it too.
    useRootNavigator: true,
    context: context,
    showDragHandle: true,
    builder: (context) {
      final theme = Theme.of(context);
      final lumi = context.lumi;
      final muted = theme.textTheme.bodySmall?.copyWith(
        color: lumi.foregroundSecondary,
      );
      return SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.t('Academic verification'),
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 4),
              Text(
                context.t(
                  'Only the academic information listed below has been verified.',
                ),
                style: muted,
              ),
              for (final (label, value) in profile.verifiedScopes) ...[
                const SizedBox(height: 16),
                Text(context.t(label), style: muted),
                const SizedBox(height: 2),
                Text(
                  // As the web: the position goes through translation (a
                  // missing one is the "Lecturer" key); the school does not.
                  label == tk('Lecturer position') ? context.t(value) : value,
                  style: theme.textTheme.bodyLarge,
                ),
              ],
              const SizedBox(height: 16),
              Divider(height: 1, color: lumi.line),
              const SizedBox(height: 12),
              Text(
                context.t(
                  'This verification does not certify research, mentoring or review competence.',
                ),
                style: muted,
              ),
            ],
          ),
        ),
      );
    },
  );

  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: context.t('View verified academic information'),
    onPressed: () => unawaited(_show(context)),
    icon: Icon(LucideIcons.badgeCheck, color: context.lumi.primary),
  );
}

/// Long biographies start folded (5 lines) with "Show more".
class _Expandable extends StatefulWidget {
  const _Expandable({required this.text});
  final String text;

  @override
  State<_Expandable> createState() => _ExpandableState();
}

class _ExpandableState extends State<_Expandable> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyMedium;
    return LayoutBuilder(
      builder: (context, constraints) {
        final painter = TextPainter(
          text: TextSpan(text: widget.text, style: style),
          maxLines: 5,
          textDirection: Directionality.of(context),
          textScaler: MediaQuery.textScalerOf(context),
        )..layout(maxWidth: constraints.maxWidth);
        final long = painter.didExceedMaxLines;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.text,
              style: style,
              maxLines: _open ? null : 5,
              overflow: _open ? null : TextOverflow.ellipsis,
            ),
            if (long)
              TextButton(
                onPressed: () => setState(() => _open = !_open),
                child: Text(
                  _open ? context.t('Show less') : context.t('Show more'),
                ),
              ),
          ],
        );
      },
    );
  }
}
