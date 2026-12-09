import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/utils/relative_time.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

LumiChipTone mentorStatusTone(String status) => switch (status) {
  'DONE' => LumiChipTone.success,
  'BLOCKED' => LumiChipTone.error,
  'WAITING' => LumiChipTone.neutral,
  _ => LumiChipTone.primary,
};

/// One work item, worded as the web queue (mentor-work-queue.tsx).
class MentorWorkCard extends ConsumerWidget {
  const MentorWorkCard({required this.item, super.key});
  final MentorWorkItem item;

  void _open(BuildContext context, WidgetRef ref) {
    final route = mentorWorkAppRoute(item.href);
    if (route != null) {
      unawaited(context.push(route));
    } else {
      unawaited(openWebPage(context, ref, item.href));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final secondary = theme.textTheme.bodyMedium?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final locale = context.appLocale;
    final sentKey = item.kind == 'TASK'
        ? tk('Created {{date}}')
        : tk('Sent {{date}}');
    final meta = <String>[
      if (item.version != null)
        context.t('Version {{version}}', {'version': item.version}),
      if (item.sender.isNotEmpty)
        item.kind == 'MENTOR_QUESTION'
            ? context.t('Sent by {{name}}', {'name': item.sender})
            : context.t('Requested by: {{name}}', {'name': item.sender}),
      if (item.sentAt != null)
        context.t(sentKey, {'date': formatShortDate(item.sentAt!, locale)}),
    ];
    final opensInApp = mentorWorkAppRoute(item.href) != null;
    return LumiCard(
      onTap: () => _open(context, ref),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              LumiChip(
                label: context.t(item.kindLabel),
                tone: LumiChipTone.primary,
              ),
              LumiChip(
                label: context.t(mentorItemStatusLabel(item.status)),
                tone: mentorStatusTone(item.status),
              ),
              if (item.overdue)
                LumiChip(label: context.t('Overdue'), tone: LumiChipTone.error),
              if (item.blocked && item.status != 'BLOCKED')
                LumiChip(label: context.t('Blocked'), tone: LumiChipTone.error),
            ],
          ),
          const SizedBox(height: 8),
          Text(item.title, style: theme.textTheme.titleMedium),
          if (item.excerpt != null) ...[
            const SizedBox(height: 4),
            Text(
              item.excerpt!,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: secondary,
            ),
          ],
          const SizedBox(height: 8),
          Text(
            item.projectTitle,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.bodyMedium?.copyWith(
              fontWeight: FontWeight.w600,
            ),
          ),
          if (meta.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(meta.join(' · '), style: secondary),
          ],
          if (item.dueAt != null) ...[
            const SizedBox(height: 2),
            Text(
              item.overdue
                  ? context.t('Overdue {{days}}d', {
                      'days': DateTime.now()
                          .difference(item.dueAt!)
                          .inDays
                          .clamp(1, 9999),
                    })
                  : context.t('Due {{date}}', {
                      'date': formatShortDate(item.dueAt!, locale),
                    }),
              style: secondary?.copyWith(
                color: item.overdue ? lumi.error : null,
              ),
            ),
          ],
          if (item.blockedReason != null) ...[
            const SizedBox(height: 6),
            Text(
              context.t('Blocker: {{reason}}', {'reason': item.blockedReason}),
              style: secondary?.copyWith(color: lumi.error),
            ),
          ],
          if (item.accessIssue == 'MANUSCRIPT_NOT_SHARED') ...[
            const SizedBox(height: 6),
            Text(
              context.t(
                'This feedback task is assigned to you, but the team has not enabled access to this manuscript. You cannot read or review it yet.',
              ),
              style: secondary,
            ),
          ],
          if (item.readOnly) ...[
            const SizedBox(height: 6),
            Text(
              context.t(
                'Historical work in a closed project. No action is required.',
              ),
              style: secondary,
            ),
          ],
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerLeft,
            child: (item.needsAction ? FilledButton.icon : OutlinedButton.icon)(
              onPressed: () => _open(context, ref),
              // The arrow says the page opens on the web.
              icon: Icon(
                opensInApp
                    ? LucideIcons.chevronRight
                    : LucideIcons.arrowUpRight,
                size: 18,
              ),
              label: Text(context.t(item.actionLabel)),
            ),
          ),
        ],
      ),
    );
  }
}

class MentorProjectCard extends ConsumerWidget {
  const MentorProjectCard({
    required this.project,
    required this.onOpenWork,
    super.key,
  });
  final MentorProject project;
  final ValueChanged<String> onOpenWork;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final p = project;
    final secondary = theme.textTheme.bodyMedium?.copyWith(
      color: lumi.foregroundSecondary,
    );
    final id = Uri.encodeComponent(p.id);
    return LumiCard(
      onTap: () => onOpenWork(p.pendingCount > 0 ? 'ACTIONABLE' : 'ALL'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(p.title, style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(
            [
              context.t('Team led by {{name}} · {{count}} members', {
                'name': p.teamLead,
                'count': p.teamSize,
              }),
              if (p.researchField != null) p.researchField!,
            ].join(' · '),
            style: secondary,
          ),
          if (p.updatedAt != null) ...[
            const SizedBox(height: 2),
            Text(
              context.t('Updated {{date}}', {
                'date': formatShortDate(p.updatedAt!, context.appLocale),
              }),
              style: secondary,
            ),
          ],
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              if (p.pendingCount > 0)
                ActionChip(
                  label: Text(
                    context.plural(
                      p.pendingCount,
                      one: '1 item to handle',
                      other: '{{count}} items to handle',
                    ),
                  ),
                  onPressed: () => onOpenWork('ACTIONABLE'),
                ),
              if (p.overdueCount > 0)
                LumiChip(
                  label: context.t('{{count}} overdue', {
                    'count': p.overdueCount,
                  }),
                  tone: LumiChipTone.error,
                ),
              if (p.waitingCount > 0)
                ActionChip(
                  label: Text(
                    context.t('{{count}} waiting for the team', {
                      'count': p.waitingCount,
                    }),
                  ),
                  onPressed: () => onOpenWork('WAITING'),
                ),
              if (p.pendingCount == 0 && p.waitingCount == 0)
                LumiChip(label: context.t('No pending requests')),
            ],
          ),
          const SizedBox(height: 8),
          // Wraps: two labelled buttons do not fit a 320dp screen in a row.
          Wrap(
            spacing: 4,
            children: [
              TextButton.icon(
                onPressed: () =>
                    unawaited(context.push('/mentor-workspace/projects/$id')),
                icon: const Icon(LucideIcons.users, size: 18),
                label: Text(context.t('Open team')),
              ),
              if (p.canChat)
                TextButton.icon(
                  onPressed: () => unawaited(
                    context.push('/mentor-workspace/projects/$id/chat'),
                  ),
                  icon: const Icon(LucideIcons.messageCircle, size: 18),
                  label: Text(context.t('Team chat')),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class MentorInvitationCard extends StatelessWidget {
  const MentorInvitationCard({
    required this.invitation,
    required this.busy,
    required this.locked,
    required this.onAccept,
    required this.onDecline,
    super.key,
  });

  final MentorshipInvitation invitation;
  final bool busy;
  final bool locked;
  final VoidCallback onAccept;
  final VoidCallback onDecline;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final inv = invitation;
    final secondary = theme.textTheme.bodyMedium?.copyWith(
      color: context.lumi.foregroundSecondary,
    );
    final locale = context.appLocale;
    return LumiCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          LumiChip(label: context.t('Mentor'), tone: LumiChipTone.primary),
          const SizedBox(height: 8),
          Text(inv.projectTitle, style: theme.textTheme.titleMedium),
          const SizedBox(height: 2),
          Text(
            [
              context.t('Requested by: {{name}}', {'name': inv.requestedBy}),
              if (inv.createdAt != null)
                context.t('Sent {{date}}', {
                  'date': formatShortDate(inv.createdAt!, locale),
                }),
            ].join(' · '),
            style: secondary,
          ),
          if (inv.expiresAt != null)
            Text(
              '${context.t('Expires')} ${formatShortDate(inv.expiresAt!, locale)}',
              style: secondary,
            ),
          if (inv.message != null) ...[
            const SizedBox(height: 8),
            Text(
              context.t('Guidance requested'),
              style: theme.textTheme.labelLarge,
            ),
            Text(
              inv.message!,
              maxLines: 4,
              overflow: TextOverflow.ellipsis,
              style: secondary,
            ),
          ],
          if (inv.canAccept || inv.canDecline) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                if (inv.canDecline) ...[
                  Expanded(
                    child: OutlinedButton(
                      onPressed: locked ? null : onDecline,
                      child: Text(context.t('Decline')),
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
                if (inv.canAccept)
                  Expanded(
                    child: FilledButton(
                      onPressed: locked ? null : onAccept,
                      child: Text(
                        busy ? context.t('Updating…') : context.t('Accept'),
                      ),
                    ),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
