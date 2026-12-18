import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_card.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/features/auth/data/onboarding_api.dart';
import 'package:flutter_mobile/features/profile/presentation/email_verification_banner.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Pieces of the onboarding steps (role cards, institution list, chips, tags).
/// [onboardingRoleQuestion] in the language on screen.
String onboardingRoleText(
  BuildContext context,
  AcademicRole? role,
  String key,
) => context.t(onboardingRoleQuestion(role, key));

/// Wording that depends on the role, as the web `roleQuestions`.
String onboardingRoleQuestion(AcademicRole? role, String key) {
  final student = {
    'details': tk('Your studies'),
    'institution': tk('Where are you studying?'),
    'search': tk('Search your school or university'),
    'institutionName': tk('School or university name'),
    'position': tk('Program / Major / Field of Study'),
    'focus': tk('Your learning interests'),
    'areas': tk('Fields you want to explore'),
  };
  final lecturer = {
    'details': tk('Your teaching role'),
    'institution': tk('Where do you teach?'),
    'search': tk('Search your teaching institution'),
    'institutionName': tk('Teaching institution name'),
    'position': tk('Teaching position or academic title'),
    'focus': tk('Your teaching and research'),
    'areas': tk('Teaching and research fields'),
  };
  final researcher = {
    'details': tk('Your research role'),
    'institution': tk('Which organization do you research with?'),
    'search': tk('Search your research organization'),
    'institutionName': tk('Research organization name'),
    'position': tk('Research position'),
    'focus': tk('Your research focus'),
    'areas': tk('Research Areas'),
  };
  final fallback = {
    'details': tk('Academic details'),
    'focus': tk('Research focus'),
    'areas': tk('Research Areas'),
  };
  final table = switch (role) {
    AcademicRole.student => student,
    AcademicRole.lecturer => lecturer,
    AcademicRole.researcher => researcher,
    null => fallback,
  };
  return table[key] ?? fallback[key] ?? key;
}

class OnboardingChoiceCard extends StatelessWidget {
  const OnboardingChoiceCard({
    required this.icon,
    required this.title,
    required this.description,
    required this.selected,
    required this.onTap,
    super.key,
  });

  final IconData icon;
  final String title;
  final String description;
  final bool selected;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    return Semantics(
      selected: selected,
      inMutuallyExclusiveGroup: true,
      button: true,
      child: Material(
        color: selected ? lumi.primarySoft : lumi.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(
            color: selected ? lumi.primary : lumi.line,
            width: selected ? 2 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Icon(
                  icon,
                  color: selected ? lumi.primary : lumi.foregroundSecondary,
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: theme.textTheme.titleMedium),
                      const SizedBox(height: 2),
                      Text(
                        description,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: lumi.foregroundSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
                Icon(
                  selected
                      ? LucideIcons.circleDot
                      : LucideIcons.circle,
                  color: selected ? lumi.primary : lumi.foregroundSecondary,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class OnboardingInstitutionResults extends StatelessWidget {
  const OnboardingInstitutionResults({
    required this.loading,
    required this.failed,
    required this.institutions,
    required this.onRetry,
    required this.onSelect,
    super.key,
  });

  final bool loading;
  final bool failed;
  final List<NamedOption> institutions;
  final VoidCallback onRetry;
  final ValueChanged<NamedOption> onSelect;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    Widget body;
    if (loading && institutions.isEmpty) {
      body = Padding(
        padding: const EdgeInsets.all(16),
        child: Text(context.t('Loading institution…')),
      );
    } else if (failed && institutions.isEmpty) {
      body = Padding(
        padding: const EdgeInsets.all(8),
        child: TextButton(onPressed: onRetry, child: Text(context.t('Retry'))),
      );
    } else if (institutions.isEmpty) {
      body = Padding(
        padding: const EdgeInsets.all(16),
        child: Text(
          context.t('Institution not found. You can add it below.'),
          style: TextStyle(color: lumi.foregroundSecondary),
        ),
      );
    } else {
      body = ListView.separated(
        shrinkWrap: true,
        itemCount: institutions.length,
        separatorBuilder: (_, _) => Divider(height: 1, color: lumi.line),
        itemBuilder: (context, index) {
          final item = institutions[index];
          return ListTile(
            dense: true,
            title: Text(item.name),
            onTap: () => onSelect(item),
          );
        },
      );
    }
    return LumiCard(
      padding: EdgeInsets.zero,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 240),
        child: body,
      ),
    );
  }
}

class OnboardingChips extends StatelessWidget {
  const OnboardingChips({
    required this.values,
    required this.display,
    required this.onRemove,
    super.key,
  });

  final List<String> values;
  final String Function(String) display;
  final ValueChanged<String>? onRemove;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final value in values)
          InputChip(
            label: Text(display(value)),
            onDeleted: onRemove == null ? null : () => onRemove!(value),
            deleteButtonTooltipMessage: context.t('Remove'),
          ),
      ],
    );
  }
}

/// Free-text tags with suggestions: trimmed, at most 80 characters each, no
/// duplicates, at most [max] (the backend cleans them the same way).
class OnboardingTagField extends StatefulWidget {
  const OnboardingTagField({
    required this.label,
    required this.description,
    required this.hint,
    required this.values,
    required this.max,
    required this.suggestions,
    required this.enabled,
    required this.onChanged,
    super.key,
  });

  final String label;
  final String description;
  final String hint;
  final List<String> values;
  final int max;
  final List<String> suggestions;
  final bool enabled;
  final ValueChanged<List<String>> onChanged;

  @override
  State<OnboardingTagField> createState() => _OnboardingTagFieldState();
}

class _OnboardingTagFieldState extends State<OnboardingTagField> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _add(String raw) {
    final next = addOnboardingTag(widget.values, raw, widget.max);
    if (!identical(next, widget.values)) widget.onChanged(next);
    _controller.clear();
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final full = widget.values.length >= widget.max;
    final query = _controller.text.trim().toLowerCase();
    final matches = query.length < 2
        ? const <String>[]
        : widget.suggestions
              .where(
                (s) =>
                    s.toLowerCase().contains(query) &&
                    !widget.values.contains(s),
              )
              .take(5)
              .toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                context.t(widget.label),
                style: theme.textTheme.titleSmall,
              ),
            ),
            Text(
              '${widget.values.length}/${widget.max}',
              style: theme.textTheme.labelMedium,
            ),
          ],
        ),
        Text(
          context.t(widget.description),
          style: theme.textTheme.bodySmall?.copyWith(
            color: lumi.foregroundSecondary,
          ),
        ),
        if (widget.values.isNotEmpty) ...[
          const SizedBox(height: 8),
          OnboardingChips(
            values: widget.values,
            display: (v) => v,
            onRemove: widget.enabled
                ? (v) => widget.onChanged(
                    widget.values.where((x) => x != v).toList(),
                  )
                : null,
          ),
        ],
        const SizedBox(height: 8),
        LumiTextField(
          label: context.t(widget.hint),
          controller: _controller,
          enabled: widget.enabled && !full,
          maxLength: onboardingTagMaxLength,
          textInputAction: TextInputAction.done,
          onChanged: (_) => setState(() {}),
          onFieldSubmitted: _add,
        ),
        for (final suggestion in matches)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(LucideIcons.plus, size: 18),
            title: Text(suggestion),
            onTap: () => _add(suggestion),
          ),
      ],
    );
  }
}

class OnboardingVerifyEmailStep extends StatelessWidget {
  const OnboardingVerifyEmailStep({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Semantics(
          header: true,
          child: Text(
            context.t('Verify your email'),
            style: theme.textTheme.headlineSmall,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          context.t(
            'Open the link we sent to your email, then tap "I have verified". You can set up your academic profile after that.',
          ),
          style: theme.textTheme.bodyMedium?.copyWith(
            color: context.lumi.foregroundSecondary,
          ),
        ),
        const SizedBox(height: 16),
        const EmailVerificationBanner(),
      ],
    );
  }
}

/// Back / Continue (or Complete onboarding) under the steps. The main button
/// takes the remaining width so long labels wrap instead of overflowing.
class OnboardingFooter extends StatelessWidget {
  const OnboardingFooter({
    required this.isFirst,
    required this.isLast,
    required this.saving,
    required this.canContinue,
    required this.onBack,
    required this.onNext,
    super.key,
  });

  final bool isFirst;
  final bool isLast;
  final bool saving;
  final bool canContinue;
  final VoidCallback onBack;
  final VoidCallback onNext;

  @override
  Widget build(BuildContext context) {
    final lumi = context.lumi;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: lumi.surface,
        border: Border(top: BorderSide(color: lumi.line)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
        child: Row(
          children: [
            TextButton.icon(
              onPressed: isFirst || saving ? null : onBack,
              icon: const Icon(LucideIcons.arrowLeft),
              label: Text(context.t('Back')),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: FilledButton(
                onPressed: saving || !canContinue ? null : onNext,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    if (saving) ...[
                      SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: lumi.foregroundSecondary,
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Flexible(
                      child: Text(
                        isLast
                            ? context.t('Complete onboarding')
                            : context.t('Continue'),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
