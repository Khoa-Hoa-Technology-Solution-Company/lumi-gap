import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/app_alert.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/features/auth/data/onboarding_api.dart';
import 'package:flutter_mobile/features/projects/data/projects_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Limits of the backend `createProjectSchema`
/// (apps/backend/src/modules/projects/project.controller.ts). Keep equal.
const int projectTitleMaxLength = 100;
const int projectDescriptionMaxLength = 5000;

/// Null when valid; otherwise an English key for `context.t`.
String? validateProjectTitle(String? value) {
  final v = (value ?? '').trim();
  if (v.isEmpty) return tk('Please enter a project title');
  if (v.length > projectTitleMaxLength) {
    return tk('Project title must be at most 100 characters');
  }
  return null;
}

String? validateProjectDescription(String? value) {
  if ((value ?? '').trim().length > projectDescriptionMaxLength) {
    return tk('Description must be at most 5000 characters');
  }
  return null;
}

/// Limit of a research area in `createProjectSchema`.
const int projectResearchAreaMaxLength = 120;

/// The "Custom research field" choice of the research area picker.
const String projectCustomResearchArea = '__custom__';

/// The web create form's `DEFAULT_RESEARCH_FIELDS`, in its order.
final List<String> defaultProjectResearchAreas = [
  tk('Artificial Intelligence'),
  tk('Computer Science'),
  tk('Software Engineering'),
  tk('Data Science'),
  tk('Information Systems'),
  tk('Cybersecurity'),
  tk('Education'),
  tk('Business and Management'),
];

/// `normalizeResearchTerm` of the shared types: case and spacing never make
/// two areas different.
String normalizeResearchArea(String value) =>
    value.trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');

/// The defaults, then the platform's research areas, each area once.
List<String> projectResearchAreaOptions(List<String> platformAreas) {
  final seen = <String>{};
  return [
    for (final area in [...defaultProjectResearchAreas, ...platformAreas])
      if (area.trim().isNotEmpty &&
          area.trim().length <= projectResearchAreaMaxLength &&
          seen.add(normalizeResearchArea(area)))
        area.trim(),
  ];
}

/// The research area that will be sent: the picked one, or the typed one
/// for "Custom research field". Null when there is none.
String? resolveProjectResearchArea(String? selected, String custom) {
  if (selected == null || selected.isEmpty) return null;
  final value = selected == projectCustomResearchArea ? custom.trim() : selected.trim();
  return value.isEmpty ? null : value;
}

/// Null when valid; otherwise an English key for `context.t`.
String? validateProjectResearchArea(String? selected, String custom) {
  final value = resolveProjectResearchArea(selected, custom);
  if (value == null) {
    return selected == projectCustomResearchArea
        ? tk('Enter a research field.')
        : tk('Select a primary research area.');
  }
  if (value.length > projectResearchAreaMaxLength) {
    return tk('Research area must be at most 120 characters');
  }
  return null;
}

/// Research areas the platform offers (`GET /auth/academic-onboarding/options`).
/// A failure gives none: the defaults are always offered, so the form never
/// blocks on it.
final FutureProvider<List<String>> projectResearchAreasProvider =
    FutureProvider.autoDispose<List<String>>((ref) async {
  try {
    return (await ref.watch(onboardingApiProvider).options()).researchAreas;
  } on Object catch (_) {
    return const <String>[];
  }
});

/// Opens the "Create project" sheet. Returns the new project, or null when
/// the sheet was closed without creating one.
Future<ProjectView?> showCreateProjectSheet(BuildContext context) {
  return showModalBottomSheet<ProjectView>(
    context: context,
    isScrollControlled: true,
    // Above the tab bar: creating a project is a task of its own, and the
    // tabs must not be reachable while its request is in flight.
    useRootNavigator: true,
    useSafeArea: true,
    builder: (_) => const _CreateProjectSheet(),
  );
}

class _CreateProjectSheet extends ConsumerStatefulWidget {
  const _CreateProjectSheet();

  @override
  ConsumerState<_CreateProjectSheet> createState() =>
      _CreateProjectSheetState();
}

class _CreateProjectSheetState extends ConsumerState<_CreateProjectSheet> {
  final _formKey = GlobalKey<FormState>();
  final _title = TextEditingController();
  final _description = TextEditingController();
  final _customArea = TextEditingController();
  final _descriptionFocus = FocusNode();

  /// The picked research area, [projectCustomResearchArea], or null.
  String? _area;

  bool _submitted = false;
  bool _submitting = false;
  String? _failureKey;

  /// Idempotency key and the details it was first sent with. Sending the
  /// same details again (after a timeout, say) reuses the key, so the server
  /// answers with the project it already created instead of a second one.
  /// Changed details get a new key: the server rejects a key reused with
  /// different details.
  String? _requestKey;
  String? _requestSignature;

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    _customArea.dispose();
    _descriptionFocus.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    // Checked and set before any await: two taps in one frame create once.
    if (_submitting) return;
    setState(() {
      _submitted = true;
      _failureKey = null;
    });
    if (!_formKey.currentState!.validate()) return;

    final title = _title.text.trim();
    final description = _description.text.trim();
    // Valid here: the form's validator refused a missing area.
    final area = resolveProjectResearchArea(_area, _customArea.text)!;
    final signature = '$title\u0000$description\u0000$area';
    if (_requestSignature != signature) {
      _requestSignature = signature;
      _requestKey = newIdempotencyKey();
    }

    setState(() => _submitting = true);
    try {
      final project = await ref.read(projectsApiProvider).create(
            title,
            description.isEmpty ? null : description,
            researchField: area,
            idempotencyKey: _requestKey,
          );
      if (!mounted) return;
      // Only now, with the project really created, does the sheet close.
      Navigator.of(context).pop(project);
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _failureKey = failureMessageKey(e);
      });
    }
  }

  String? _translated(String? key) => key == null ? null : context.t(key);

  /// Required "Primary research area", as on the web: a list, or a field
  /// of one's own under "Custom research field".
  Widget _researchAreaField(BuildContext context, AutovalidateMode mode) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final platformAreas =
        ref.watch(projectResearchAreasProvider).value ?? const <String>[];
    final options = projectResearchAreaOptions(platformAreas);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text.rich(
          TextSpan(
            text: context.t('Primary research area'),
            children: [
              TextSpan(
                text: ' *',
                style: TextStyle(color: lumi.error),
                semanticsLabel: '',
              ),
            ],
          ),
          style: theme.textTheme.labelLarge?.copyWith(color: lumi.foreground),
        ),
        const SizedBox(height: 8),
        DropdownButtonFormField<String>(
          key: const ValueKey('project-research-area'),
          icon: const Icon(LucideIcons.chevronDown, size: 20),
          initialValue: _area,
          isExpanded: true,
          autovalidateMode: mode,
          decoration: InputDecoration(
            hintText: context.t('Select a primary research area'),
          ),
          validator: (_) => _area == projectCustomResearchArea
              ? null
              : _translated(validateProjectResearchArea(_area, '')),
          items: [
            for (final area in options)
              DropdownMenuItem(
                value: area,
                child: Text(context.t(area), overflow: TextOverflow.ellipsis),
              ),
            DropdownMenuItem(
              value: projectCustomResearchArea,
              child: Text(context.t('Custom research field')),
            ),
          ],
          onChanged: _submitting ? null : (v) => setState(() => _area = v),
        ),
        if (_area == projectCustomResearchArea) ...[
          const SizedBox(height: 12),
          LumiTextField(
            label: context.t('Enter research field'),
            isRequired: true,
            controller: _customArea,
            enabled: !_submitting,
            maxLength: projectResearchAreaMaxLength,
            textCapitalization: TextCapitalization.words,
            autovalidateMode: mode,
            validator: (v) => _translated(
              validateProjectResearchArea(projectCustomResearchArea, v ?? ''),
            ),
          ),
        ],
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final validateMode = _submitted
        ? AutovalidateMode.onUserInteraction
        : AutovalidateMode.disabled;

    return PopScope(
      // While the request is in flight the sheet stays: closing it would
      // drop the answer and leave the user unsure whether it was created.
      canPop: !_submitting,
      child: Padding(
        padding: EdgeInsets.only(
          left: 16,
          right: 16,
          bottom: MediaQuery.viewInsetsOf(context).bottom + 16,
        ),
        child: SingleChildScrollView(
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Semantics(
                  header: true,
                  child: Text(
                    context.t('Create project'),
                    style: theme.textTheme.titleLarge,
                  ),
                ),
                const SizedBox(height: 16),
                LumiTextField(
                  label: context.t('Project title'),
                  isRequired: true,
                  controller: _title,
                  enabled: !_submitting,
                  textCapitalization: TextCapitalization.sentences,
                  textInputAction: TextInputAction.next,
                  autovalidateMode: validateMode,
                  validator: (v) => _translated(validateProjectTitle(v)),
                  onFieldSubmitted: (_) => _descriptionFocus.requestFocus(),
                ),
                const SizedBox(height: 16),
                _researchAreaField(context, validateMode),
                const SizedBox(height: 16),
                LumiTextField(
                  label: context.t('Description'),
                  controller: _description,
                  focusNode: _descriptionFocus,
                  enabled: !_submitting,
                  minLines: 3,
                  maxLines: 5,
                  keyboardType: TextInputType.multiline,
                  textCapitalization: TextCapitalization.sentences,
                  autovalidateMode: validateMode,
                  validator: (v) => _translated(validateProjectDescription(v)),
                ),
                if (_failureKey != null) ...[
                  const SizedBox(height: 16),
                  AppAlert(
                    tone: AppAlertTone.error,
                    child: Text(context.t(_failureKey!)),
                  ),
                ],
                const SizedBox(height: 24),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: _submitting
                            ? null
                            : () => Navigator.of(context).pop(),
                        child: Text(context.t('Cancel')),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: FilledButton(
                        onPressed:
                            _submitting ? null : () => unawaited(_submit()),
                        child: _submitting
                            ? Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Flexible(child: Text(context.t('Creating…'))),
                                ],
                              )
                            : Text(context.t('Create')),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
