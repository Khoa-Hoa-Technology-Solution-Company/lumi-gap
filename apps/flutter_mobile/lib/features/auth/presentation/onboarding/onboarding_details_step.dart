import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/features/auth/data/onboarding_api.dart';
import 'package:flutter_mobile/features/auth/presentation/onboarding/onboarding_widgets.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Step 2: where the person studies or works, and their program or position.
/// The form owns the state (it survives going back and forth between steps);
/// this widget only shows it and reports changes.
class OnboardingDetailsStep extends StatelessWidget {
  const OnboardingDetailsStep({
    required this.draft,
    required this.options,
    required this.loading,
    required this.failed,
    required this.saving,
    required this.institutionSearch,
    required this.institutionName,
    required this.programName,
    required this.positionTitle,
    required this.otherPosition,
    required this.showLecturerTitle,
    required this.onDraft,
    required this.onSearchChanged,
    required this.onReload,
    required this.onOtherPosition,
    required this.onToggleLecturerTitle,
    super.key,
  });

  final OnboardingDraft draft;
  final OnboardingOptions? options;
  final bool loading;
  final bool failed;
  final bool saving;
  final TextEditingController institutionSearch;
  final TextEditingController institutionName;
  final TextEditingController programName;
  final TextEditingController positionTitle;
  final bool otherPosition;
  final bool showLecturerTitle;
  final ValueChanged<OnboardingDraft> onDraft;
  final ValueChanged<String> onSearchChanged;
  final VoidCallback onReload;
  final ValueChanged<bool> onOtherPosition;
  final VoidCallback onToggleLecturerTitle;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final role = draft.role!;
    final institutions = options?.institutions ?? const <NamedOption>[];
    final recognized = options?.recognizedInstitution;
    final programs = draft.institutionId.isEmpty
        ? const <NamedOption>[]
        : options?.programs ?? const <NamedOption>[];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        LumiTextField(
          label: onboardingRoleText(context, role, 'institution'),
          isRequired: true,
          controller: institutionSearch,
          enabled: !saving,
          maxLength: onboardingInstitutionMaxLength,
          hintText: onboardingRoleText(context, role, 'search'),
          prefixIcon: LucideIcons.search,
          textInputAction: TextInputAction.search,
          onChanged: onSearchChanged,
        ),
        if (draft.institutionId.isNotEmpty) ...[
          const SizedBox(height: 8),
          Row(
            children: [
              Icon(LucideIcons.circleCheck, size: 18, color: lumi.success),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  draft.institutionName,
                  style: theme.textTheme.bodyMedium,
                ),
              ),
            ],
          ),
          if (recognized != null && recognized.id == draft.institutionId) ...[
            const SizedBox(height: 4),
            Text(
              context.t(
                'Recognised from your @{{domain}} email. You can change it if this is not right.',
                {'domain': recognized.domain},
              ),
              style: theme.textTheme.bodySmall?.copyWith(
                color: lumi.foregroundSecondary,
              ),
            ),
          ],
        ] else if (!draft.customInstitution) ...[
          const SizedBox(height: 8),
          OnboardingInstitutionResults(
            loading: loading,
            failed: failed,
            institutions: institutions,
            onRetry: onReload,
            onSelect: (item) {
              institutionSearch.text = item.name;
              onDraft(
                draft.copyWith(
                  institutionId: item.id,
                  institutionName: item.name,
                  customInstitution: false,
                  programId: '',
                  programName: '',
                ),
              );
              onReload();
            },
          ),
        ],
        if (draft.institutionId.isEmpty) ...[
          const SizedBox(height: 4),
          if (!draft.customInstitution)
            TextButton(
              onPressed: saving
                  ? null
                  : () {
                      institutionName.text = institutionSearch.text.trim();
                      onDraft(
                        draft.copyWith(
                          customInstitution: true,
                          institutionName: institutionName.text,
                          programId: '',
                        ),
                      );
                    },
              child: Text(context.t('Other institution')),
            )
          else ...[
            const SizedBox(height: 8),
            LumiTextField(
              label: onboardingRoleText(context, role, 'institutionName'),
              isRequired: true,
              controller: institutionName,
              enabled: !saving,
              maxLength: onboardingInstitutionMaxLength,
              onChanged: (value) =>
                  onDraft(draft.copyWith(institutionName: value)),
            ),
          ],
        ],
        const SizedBox(height: 20),
        if (role == AcademicRole.student)
          ..._programFields(context, programs)
        else if (role == AcademicRole.lecturer)
          ..._lecturerTitleFields(context)
        else
          ..._positionFields(context, required: true),
      ],
    );
  }

  List<Widget> _programFields(
    BuildContext context,
    List<NamedOption> programs,
  ) {
    final theme = Theme.of(context);
    return [
      if (programs.isNotEmpty) ...[
        DropdownButtonFormField<String>(
          icon: const Icon(LucideIcons.chevronDown, size: 20),
          initialValue: draft.programId,
          isExpanded: true,
          decoration: InputDecoration(
            labelText: '${context.t('Program / Major / Field of Study')} *',
          ),
          items: [
            DropdownMenuItem(
              value: '',
              child: Text(context.t('Other program or major')),
            ),
            for (final program in programs)
              DropdownMenuItem(
                value: program.id,
                child: Text(
                  context.t(program.name),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: saving
              ? null
              : (id) {
                  final name =
                      programs.where((p) => p.id == id).firstOrNull?.name ?? '';
                  programName.text = name;
                  onDraft(
                    draft.copyWith(programId: id ?? '', programName: name),
                  );
                },
        ),
        const SizedBox(height: 12),
      ],
      if (draft.programId.isEmpty)
        LumiTextField(
          key: const ValueKey('program-name'),
          label: context.t('Program / Major / Field of Study'),
          isRequired: true,
          controller: programName,
          enabled: !saving,
          maxLength: onboardingProgramMaxLength,
          hintText: context.t('e.g. Software Engineering'),
          onChanged: (value) => onDraft(draft.copyWith(programName: value)),
        ),
      const SizedBox(height: 8),
      Text(
        context.t(
          'No student ID, documents or administrator approval are required.',
        ),
        style: theme.textTheme.bodySmall?.copyWith(
          color: context.lumi.foregroundSecondary,
        ),
      ),
    ];
  }

  List<Widget> _lecturerTitleFields(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    return [
      ListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(context.t('Add an academic title (optional)')),
        subtitle: Text(
          context.t(
            'Your Lecturer role is already selected. Add a more specific title only if it applies.',
          ),
        ),
        trailing: Icon(
          showLecturerTitle ? LucideIcons.chevronUp : LucideIcons.chevronDown,
        ),
        onTap: saving
            ? null
            : () {
                if (showLecturerTitle && draft.currentPosition.length < 2) {
                  onOtherPosition(false);
                  onDraft(draft.copyWith(positionTitle: 'Lecturer'));
                }
                onToggleLecturerTitle();
              },
      ),
      if (showLecturerTitle)
        ..._positionFields(context, required: false)
      else if (draft.currentPosition != 'Lecturer')
        Text(
          context.t(draft.currentPosition),
          style: theme.textTheme.bodyMedium,
        ),
      const SizedBox(height: 8),
      Text(
        context.t(
          'These details are self-declared. Position verification is available after onboarding.',
        ),
        style: theme.textTheme.bodySmall?.copyWith(
          color: lumi.foregroundSecondary,
        ),
      ),
    ];
  }

  List<Widget> _positionFields(BuildContext context, {required bool required}) {
    final role = draft.role!;
    final isLecturer = role == AcademicRole.lecturer;
    final options = (onboardingPositions[role] ?? const <String>[])
        .where((p) => !isLecturer || p != 'Lecturer')
        .toList();
    final title = draft.positionTitle;
    final custom =
        otherPosition ||
        (title.isNotEmpty && !options.contains(title) && title != 'Lecturer');
    final selected = custom
        ? '__other'
        : isLecturer
        ? (title.isEmpty ? 'Lecturer' : title)
        : title;
    final label = isLecturer
        ? tk('Additional academic title')
        : onboardingRoleQuestion(role, 'position');
    return [
      DropdownButtonFormField<String>(
        icon: const Icon(LucideIcons.chevronDown, size: 20),
        initialValue: selected,
        isExpanded: true,
        decoration: InputDecoration(
          labelText: '${context.t(label)}${required ? ' *' : ''}',
        ),
        items: [
          DropdownMenuItem(
            value: isLecturer ? 'Lecturer' : '',
            child: Text(
              isLecturer
                  ? context.t('No additional title')
                  : context.t('Select current position'),
            ),
          ),
          for (final position in options)
            DropdownMenuItem(value: position, child: Text(context.t(position))),
          DropdownMenuItem(value: '__other', child: Text(context.t('Other'))),
        ],
        onChanged: saving
            ? null
            : (value) {
                onOtherPosition(value == '__other');
                final next = value == '__other' ? '' : value ?? '';
                positionTitle.text = next;
                onDraft(draft.copyWith(positionTitle: next));
              },
      ),
      if (custom) ...[
        const SizedBox(height: 12),
        LumiTextField(
          key: const ValueKey('custom-position'),
          label: context.t(label),
          isRequired: required,
          controller: positionTitle,
          enabled: !saving,
          maxLength: onboardingPositionMaxLength,
          onChanged: (value) => onDraft(draft.copyWith(positionTitle: value)),
        ),
      ],
    ];
  }
}
