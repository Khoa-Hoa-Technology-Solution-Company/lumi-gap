import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_chip.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_access_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// A guided team as the lecturer sees it: what the project is, who is in
/// the team, and the way to its work and its chat. The member project
/// screen is not used: a mentor is not a member.
class MentorProjectScreen extends ConsumerWidget {
  const MentorProjectScreen({required this.projectId, super.key});
  final String projectId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(mentorAccessProvider(projectId));
    final Widget body;
    if (!state.hasValue && state.hasError) {
      body = LumiErrorState(
        message: context.t(failureMessageKey(state.error!)),
        retrying: state.isLoading,
        onRetry: () => ref.invalidate(mentorAccessProvider(projectId)),
      );
    } else if (!state.hasValue) {
      body = const LumiPageSkeleton(height: 120);
    } else if (state.value == null) {
      body = LumiEmptyState(
        icon: LucideIcons.lock,
        title: context.t('No access'),
        message: context.t(
          'You no longer have mentoring access to this project.',
        ),
      );
    } else {
      body = _body(context, ref, state.requireValue!);
    }
    return LumiPageScaffold(
      appBar: AppBar(title: Text(context.t('Guided team'))),
      body: SafeArea(top: false, child: body),
    );
  }

  Widget _body(BuildContext context, WidgetRef ref, MentorAccess a) {
    final theme = Theme.of(context);
    final secondary = theme.textTheme.bodyMedium?.copyWith(
      color: context.lumi.foregroundSecondary,
    );
    final id = Uri.encodeComponent(a.projectId);
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(mentorAccessProvider(projectId));
        try {
          await ref.read(mentorAccessProvider(projectId).future);
        } on Object catch (_) {
          // Shown by the error state.
        }
      },
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
        children: [
          Text(a.title, style: theme.textTheme.titleLarge),
          if (a.researchField != null) ...[
            const SizedBox(height: 4),
            Text(a.researchField!, style: secondary),
          ],
          if (a.summary != null && a.summary!.trim().isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(a.summary!, style: theme.textTheme.bodyMedium),
          ],
          const SizedBox(height: 20),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: () => unawaited(
                    context.push('/mentor-workspace?status=ALL&projectId=$id'),
                  ),
                  icon: const Icon(LucideIcons.listChecks, size: 18),
                  label: Text(context.t('Team work')),
                ),
              ),
              if (a.permissions.contains('MENTOR_CHAT')) ...[
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => unawaited(
                      context.push('/mentor-workspace/projects/$id/chat'),
                    ),
                    icon: const Icon(LucideIcons.messageCircle, size: 18),
                    label: Text(context.t('Team chat')),
                  ),
                ),
              ],
            ],
          ),
          if (a.readOnly) ...[
            const SizedBox(height: 12),
            Text(
              context.t(
                'Mentorship ended. You can read the history but not write.',
              ),
              style: secondary,
            ),
          ],
          const SizedBox(height: 24),
          Text(
            context.plural(
              a.team.length,
              one: '1 member',
              other: '{{count}} members',
            ),
            style: theme.textTheme.titleSmall,
          ),
          const SizedBox(height: 8),
          LumiCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                for (final m in a.team)
                  ListTile(
                    leading: const Icon(LucideIcons.user),
                    title: Text(m.name),
                    trailing: m.isLead
                        ? LumiChip(
                            label: context.t('Team lead'),
                            tone: LumiChipTone.primary,
                          )
                        : null,
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
