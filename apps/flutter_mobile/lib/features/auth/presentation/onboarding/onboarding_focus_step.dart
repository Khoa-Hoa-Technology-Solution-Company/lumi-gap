import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/features/auth/data/onboarding_api.dart';
import 'package:flutter_mobile/features/auth/presentation/onboarding/onboarding_widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Step 3: research fields (1 to 3, required) and optional interests/skills.
class OnboardingFocusStep extends StatefulWidget {
  const OnboardingFocusStep({
    required this.draft,
    required this.options,
    required this.loading,
    required this.failed,
    required this.saving,
    required this.onDraft,
    required this.onReload,
    super.key,
  });

  final OnboardingDraft draft;
  final OnboardingOptions? options;
  final bool loading;
  final bool failed;
  final bool saving;
  final ValueChanged<OnboardingDraft> onDraft;
  final VoidCallback onReload;

  @override
  State<OnboardingFocusStep> createState() => _OnboardingFocusStepState();
}

class _OnboardingFocusStepState extends State<OnboardingFocusStep> {
  final _areaSearch = TextEditingController();

  @override
  void dispose() {
    _areaSearch.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final role = widget.draft.role!;
    final all = widget.options?.researchAreas ?? const <String>[];
    final query = _areaSearch.text.trim().toLowerCase();
    final matches = query.isEmpty
        ? all
        : all
              .where(
                (a) =>
                    a.toLowerCase().contains(query) ||
                    context.t(a).toLowerCase().contains(query),
              )
              .toList();
    final full =
        widget.draft.researchAreas.length >= maxOnboardingResearchAreas;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                onboardingRoleText(context, role, 'areas'),
                style: theme.textTheme.titleMedium,
              ),
            ),
            Text(
              context.t('Required'),
              style: theme.textTheme.labelMedium?.copyWith(color: lumi.primary),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          context.t('Choose between 1 and {{limit}} primary fields.', {
            'limit': maxOnboardingResearchAreas,
          }),
          style: theme.textTheme.bodySmall?.copyWith(
            color: lumi.foregroundSecondary,
          ),
        ),
        if (widget.draft.researchAreas.isNotEmpty) ...[
          const SizedBox(height: 12),
          OnboardingChips(
            values: widget.draft.researchAreas,
            display: context.t,
            onRemove: widget.saving
                ? null
                : (area) => widget.onDraft(
                    widget.draft.copyWith(
                      researchAreas: widget.draft.researchAreas
                          .where((a) => a != area)
                          .toList(),
                    ),
                  ),
          ),
        ],
        const SizedBox(height: 12),
        LumiTextField(
          label: context.t('Search research areas'),
          controller: _areaSearch,
          enabled: !widget.saving,
          prefixIcon: LucideIcons.search,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 8),
        Semantics(
          liveRegion: true,
          child: Text(
            '${widget.draft.researchAreas.length}/$maxOnboardingResearchAreas ${context.t('fields selected')}'
            '${full ? ' · ${context.t('You have reached the field limit. Remove a field to choose another.')}' : ''}',
            style: theme.textTheme.bodySmall?.copyWith(
              color: lumi.foregroundSecondary,
            ),
          ),
        ),
        const SizedBox(height: 8),
        LumiCard(
          padding: EdgeInsets.zero,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 280),
            child: widget.loading && all.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(context.t('Loading research fields…')),
                  )
                : widget.failed && all.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(8),
                    child: TextButton(
                      onPressed: () => widget.onReload(),
                      child: Text(context.t('Retry')),
                    ),
                  )
                : matches.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(
                      context.t('No more matching fields. Try another search.'),
                    ),
                  )
                : ListView.builder(
                    shrinkWrap: true,
                    itemCount: matches.length,
                    itemBuilder: (context, index) {
                      final area = matches[index];
                      final selected = widget.draft.researchAreas.contains(
                        area,
                      );
                      return CheckboxListTile(
                        value: selected,
                        dense: true,
                        title: Text(context.t(area)),
                        onChanged: widget.saving || (!selected && full)
                            ? null
                            : (_) => widget.onDraft(
                                widget.draft.copyWith(
                                  researchAreas: selected
                                      ? widget.draft.researchAreas
                                            .where((a) => a != area)
                                            .toList()
                                      : [...widget.draft.researchAreas, area],
                                ),
                              ),
                      );
                    },
                  ),
          ),
        ),
        const SizedBox(height: 24),
        Text(
          context.t('Optional. You can add these in your profile later.'),
          style: theme.textTheme.bodySmall?.copyWith(
            color: lumi.foregroundSecondary,
          ),
        ),
        const SizedBox(height: 12),
        OnboardingTagField(
          label: tk('Research Interests'),
          description: tk('Choose up to 5 topics you want to explore.'),
          hint: tk('Search or add a topic'),
          values: widget.draft.researchInterests,
          max: maxOnboardingResearchInterests,
          suggestions: widget.options?.researchTopics ?? const [],
          enabled: !widget.saving,
          onChanged: (values) =>
              widget.onDraft(widget.draft.copyWith(researchInterests: values)),
        ),
        const SizedBox(height: 16),
        OnboardingTagField(
          label: tk('Research skills'),
          description: tk('Choose up to 5 skills you use.'),
          hint: tk('Search or add a skill'),
          values: widget.draft.skills,
          max: maxOnboardingResearchSkills,
          suggestions: const [],
          enabled: !widget.saving,
          onChanged: (values) =>
              widget.onDraft(widget.draft.copyWith(skills: values)),
        ),
      ],
    );
  }
}
