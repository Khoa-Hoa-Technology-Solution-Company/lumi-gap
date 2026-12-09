import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// The Lecturer Workspace on Home, for eligible lecturers only: what waits
/// for them, one tap from the first screen. Nothing at all for everyone
/// else, and nothing while eligibility is unknown, so Home never jumps for a
/// student.
class MentorHomeCard extends ConsumerWidget {
  const MentorHomeCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final eligible =
        ref.watch(lecturerWorkspaceEligibleProvider).value ?? false;
    if (!eligible) return const SizedBox.shrink();
    final summary = ref
        .watch(mentorWorkspaceProvider(mentorWorkspaceDefaultQuery))
        .value
        ?.summary;
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final needs = summary?.needsResponse ?? 0;
    final line = summary == null
        ? context.t(
            'Manage your guided teams and the work waiting for your feedback.',
          )
        : [
            context.t('{{count}} need your response', {'count': needs}),
            context.t('{{count}} waiting for the team', {
              'count': summary.waiting,
            }),
            if (summary.invitations > 0)
              context.t('{{count}} invitations', {
                'count': summary.invitations,
              }),
          ].join(' · ');
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 8),
      child: LumiCard(
        onTap: () => unawaited(context.push('/mentor-workspace')),
        child: Row(
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: BoxDecoration(
                color: lumi.primarySoft,
                borderRadius: BorderRadius.circular(14),
              ),
              child: Icon(LucideIcons.graduationCap, color: lumi.primary),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.t('Lecturer Workspace'),
                    style: theme.textTheme.titleMedium,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    line,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: needs > 0
                          ? lumi.primary
                          : lumi.foregroundSecondary,
                      fontWeight: needs > 0 ? FontWeight.w600 : null,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Icon(LucideIcons.chevronRight, color: lumi.foregroundSecondary),
          ],
        ),
      ),
    );
  }
}
