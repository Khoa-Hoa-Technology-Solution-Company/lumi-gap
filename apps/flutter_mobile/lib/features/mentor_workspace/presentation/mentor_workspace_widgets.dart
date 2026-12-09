import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/number_format.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

enum MentorView { work, projects, invitations }

MentorView mentorViewFrom(String? value) => switch (value) {
  'projects' || 'project' => MentorView.projects,
  'incoming' || 'invitations' => MentorView.invitations,
  _ => MentorView.work,
};

class MentorSummaryTiles extends StatelessWidget {
  const MentorSummaryTiles({
    required this.summary,
    required this.onOpen,
    super.key,
  });
  final MentorWorkspaceSummary summary;
  final void Function(MentorView view, String? status) onOpen;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    Widget tile(
      String label,
      int value,
      IconData icon,
      VoidCallback onTap, {
      bool alert = false,
    }) => Expanded(
      child: LumiCard(
        padding: const EdgeInsets.all(14),
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 20, color: alert ? lumi.error : lumi.primary),
            const SizedBox(height: 8),
            Text(
              formatNumber(value),
              style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                fontWeight: FontWeight.w700,
                color: alert ? lumi.error : null,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 2,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            ),
          ],
        ),
      ),
    );
    return Column(
      children: [
        Row(
          children: [
            tile(
              context.t('Needs action'),
              summary.needsResponse,
              LucideIcons.listTodo,
              () => onOpen(MentorView.work, 'ACTIONABLE'),
              alert: summary.overdue > 0,
            ),
            const SizedBox(width: 12),
            tile(
              context.t('Waiting on team'),
              summary.waiting,
              LucideIcons.hourglass,
              () => onOpen(MentorView.work, 'WAITING'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            tile(
              context.t('Mentored projects'),
              summary.projects,
              LucideIcons.users,
              () => onOpen(MentorView.projects, null),
            ),
            const SizedBox(width: 12),
            tile(
              context.t('Invitations & connections'),
              summary.invitations,
              LucideIcons.mail,
              () => onOpen(MentorView.invitations, null),
            ),
          ],
        ),
        if (summary.overdue > 0 || summary.blocked > 0) ...[
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (summary.overdue > 0)
                ActionChip(
                  avatar: Icon(LucideIcons.clock3, size: 16, color: lumi.error),
                  label: Text(
                    context.t('{{count}} overdue requests', {
                      'count': summary.overdue,
                    }),
                  ),
                  onPressed: () => onOpen(MentorView.work, 'OVERDUE'),
                ),
              if (summary.blocked > 0)
                ActionChip(
                  avatar: Icon(
                    LucideIcons.shieldAlert,
                    size: 16,
                    color: lumi.error,
                  ),
                  label: Text(
                    context.t('{{count}} blocked items to check', {
                      'count': summary.blocked,
                    }),
                  ),
                  onPressed: () => onOpen(MentorView.work, 'BLOCKED'),
                ),
            ],
          ),
        ],
      ],
    );
  }
}

class MentorChipRow extends StatelessWidget {
  const MentorChipRow({required this.children, super.key});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    // Scrolls sideways like the web tab bar: the labels with counts do not
    // fit a narrow screen side by side.
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final c in children) ...[c, const SizedBox(width: 8)],
        ],
      ),
    );
  }
}

class MentorPager extends StatelessWidget {
  const MentorPager({required this.page, required this.onPage, super.key});
  final MentorPage page;
  final ValueChanged<int> onPage;

  @override
  Widget build(BuildContext context) {
    if (page.totalPages <= 1) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Row(
        children: [
          OutlinedButton(
            onPressed: page.hasPrevious ? () => onPage(page.page - 1) : null,
            child: Text(context.t('Previous')),
          ),
          Expanded(
            child: Text(
              context.t('Page {{page}} / {{total}}', {
                'page': page.page,
                'total': page.totalPages,
              }),
              textAlign: TextAlign.center,
            ),
          ),
          OutlinedButton(
            onPressed: page.hasNext ? () => onPage(page.page + 1) : null,
            child: Text(context.t('Next')),
          ),
        ],
      ),
    );
  }
}
