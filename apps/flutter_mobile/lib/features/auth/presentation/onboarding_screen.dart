import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/app_alert.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/data/onboarding_api.dart';
import 'package:flutter_mobile/features/auth/presentation/onboarding/onboarding_details_step.dart';
import 'package:flutter_mobile/features/auth/presentation/onboarding/onboarding_focus_step.dart';
import 'package:flutter_mobile/features/auth/presentation/onboarding/onboarding_widgets.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Account setup before the app, as the web `/onboarding/academic-profile`:
/// first the account email is verified (the backend refuses onboarding
/// before), then members fill in their academic profile in three steps.
/// The router leaves this screen by itself once setup is complete.
class OnboardingScreen extends ConsumerWidget {
  const OnboardingScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserProvider);
    return LumiPageScaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: Text(context.t('Set up your account')),
        actions: [
          TextButton(
            onPressed: () =>
                unawaited(ref.read(authControllerProvider.notifier).logout()),
            style: TextButton.styleFrom(
              foregroundColor: Theme.of(context).appBarTheme.foregroundColor,
            ),
            child: Text(context.t('Sign out')),
          ),
        ],
      ),
      body: SafeArea(
        child: user == null
            ? const SizedBox.shrink()
            : requiresEmailVerification(user)
            ? const OnboardingVerifyEmailStep()
            : _AcademicProfileForm(key: ValueKey(user.id), user: user),
      ),
    );
  }
}

class _AcademicProfileForm extends ConsumerStatefulWidget {
  const _AcademicProfileForm({required this.user, super.key});
  final User user;

  @override
  ConsumerState<_AcademicProfileForm> createState() =>
      _AcademicProfileFormState();
}

class _AcademicProfileFormState extends ConsumerState<_AcademicProfileForm> {
  static const _stepCount = 3;

  late OnboardingDraft _draft;
  int _step = 1;
  bool _saving = false;
  String? _error;

  // Options: the latest request wins, so a slow answer for an old search
  // never replaces a newer one.
  OnboardingOptions? _options;
  bool _optionsLoading = false;
  bool _optionsFailed = false;
  int _optionsRequest = 0;
  Timer? _searchDebounce;
  bool _prefilled = false;

  final _institutionSearch = TextEditingController();
  final _institutionName = TextEditingController();
  final _programName = TextEditingController();
  final _positionTitle = TextEditingController();
  bool _otherPosition = false;
  bool _showLecturerTitle = false;

  @override
  void initState() {
    super.initState();
    final institution = widget.user.institution?.trim() ?? '';
    _draft = OnboardingDraft(institutionName: institution);
    _institutionSearch.text = institution;
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _institutionSearch.dispose();
    _institutionName.dispose();
    _programName.dispose();
    _positionTitle.dispose();
    super.dispose();
  }

  void _update(OnboardingDraft next) => setState(() {
    _draft = next;
    _error = null;
  });

  Future<void> _loadOptions() async {
    final request = ++_optionsRequest;
    setState(() {
      _optionsLoading = true;
      _optionsFailed = false;
    });
    try {
      final options = await ref
          .read(onboardingApiProvider)
          .options(
            query: _institutionSearch.text,
            institutionId: _draft.institutionId,
          );
      if (!mounted || request != _optionsRequest) return;
      setState(() {
        _options = options;
        _optionsLoading = false;
      });
      _prefillRecognized(options.recognizedInstitution);
    } on Object catch (_) {
      if (!mounted || request != _optionsRequest) return;
      setState(() {
        _optionsLoading = false;
        _optionsFailed = true;
      });
    }
  }

  /// Once, from a verified institutional email, unless the person already
  /// chose or typed something else (web behaviour).
  void _prefillRecognized(RecognizedInstitution? recognized) {
    if (_prefilled || recognized == null) return;
    final typed = _draft.institutionName.trim().toLowerCase();
    if (_draft.institutionId.isNotEmpty ||
        _draft.customInstitution ||
        (typed.isNotEmpty && typed != recognized.name.trim().toLowerCase())) {
      return;
    }
    _prefilled = true;
    _institutionSearch.text = recognized.name;
    _update(
      _draft.copyWith(
        institutionId: recognized.id,
        institutionName: recognized.name,
        customInstitution: false,
      ),
    );
    unawaited(_loadOptions());
  }

  /// Typing a new search drops the chosen institution and what depends on it
  /// (web: institution, custom name, program), never the role or fields.
  void _onInstitutionSearchChanged(String value) {
    _programName.clear();
    _update(
      _draft.copyWith(
        institutionId: '',
        institutionName: '',
        customInstitution: false,
        programId: '',
        programName: '',
      ),
    );
    _searchDebounce?.cancel();
    _searchDebounce = Timer(
      const Duration(milliseconds: 300),
      () => unawaited(_loadOptions()),
    );
  }

  void _goTo(int step) {
    setState(() {
      _step = step;
      _error = null;
    });
    if (step >= 2 && _options == null && !_optionsLoading) {
      unawaited(_loadOptions());
    }
  }

  void _next() {
    if (_step == 1 && _draft.role == null) {
      setState(() => _error = tk('Choose your academic role to continue.'));
      return;
    }
    if (_step == 2 && !_draft.institutionValid) {
      setState(() => _error = tk('Select an institution or enter its name.'));
      return;
    }
    if (_step == 2 && !_draft.detailsValid) {
      setState(
        () => _error = _draft.isStudent
            ? tk('Enter your program or major.')
            : tk('Enter your current position.'),
      );
      return;
    }
    _goTo(_step + 1);
  }

  Future<void> _finish() async {
    if (_saving) return;
    if (!_draft.areasValid) {
      setState(
        () => _error = tk('Choose between 1 and {{limit}} primary fields.'),
      );
      return;
    }
    if (!_draft.focusValid) {
      setState(
        () => _error = tk(
          'Keep at most {{limit}} selections in each optional section to continue.',
        ),
      );
      return;
    }
    if (_draft.role == null || !_draft.detailsValid) {
      setState(
        () => _error = tk(
          'Complete your academic identity, details and research areas.',
        ),
      );
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final user = await ref.read(onboardingApiProvider).save(_draft);
      if (!mounted) return;
      // The router leaves this screen once the saved user no longer needs setup.
      ref.read(authControllerProvider.notifier).applyUser(user);
      if (requiresAccountSetup(user)) setState(() => _saving = false);
    } on Object catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = failureStatus(e) == 403
            ? tk('Verify your email before completing onboarding.')
            : isConnectionFailure(e)
            ? tk(
                'Could not connect. Check your internet connection and try again.',
              )
            : tk(
                'Could not save your profile. Your progress has been kept; please try again.',
              );
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final lumi = context.lumi;
    final titles = [
      tk('Choose your role'),
      onboardingRoleQuestion(_draft.role, 'details'),
      onboardingRoleQuestion(_draft.role, 'focus'),
    ];
    final help = [
      tk('Choose the role that best describes you today.'),
      tk(
        'Tell us where you study or work. You can update these details later.',
      ),
      tk(
        'Start with your main fields, then add interests and skills if you wish.',
      ),
    ];
    final canContinue = switch (_step) {
      1 => _draft.role != null,
      2 => _draft.detailsValid,
      _ => _draft.focusValid,
    };

    return Column(
      children: [
        Expanded(
          child: ListView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
            children: [
              Text(
                context.t('Step {{step}} of {{count}}', {
                  'step': _step,
                  'count': _stepCount,
                }),
                style: theme.textTheme.labelLarge?.copyWith(
                  color: lumi.primary,
                ),
              ),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: _step / _stepCount,
                  minHeight: 6,
                  backgroundColor: lumi.surfaceMuted,
                  semanticsLabel: context.t('Onboarding progress'),
                ),
              ),
              const SizedBox(height: 16),
              Semantics(
                header: true,
                child: Text(
                  context.t(titles[_step - 1]),
                  style: theme.textTheme.headlineSmall,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                context.t(help[_step - 1]),
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: lumi.foregroundSecondary,
                ),
              ),
              const SizedBox(height: 20),
              AnimatedSwitcher(
                duration: MediaQuery.disableAnimationsOf(context)
                    ? Duration.zero
                    : const Duration(milliseconds: 200),
                child: KeyedSubtree(
                  key: ValueKey(_step),
                  child: switch (_step) {
                    1 => _roleStep(context),
                    2 => OnboardingDetailsStep(
                      draft: _draft,
                      options: _options,
                      loading: _optionsLoading,
                      failed: _optionsFailed,
                      saving: _saving,
                      institutionSearch: _institutionSearch,
                      institutionName: _institutionName,
                      programName: _programName,
                      positionTitle: _positionTitle,
                      otherPosition: _otherPosition,
                      showLecturerTitle: _showLecturerTitle,
                      onDraft: _update,
                      onSearchChanged: _onInstitutionSearchChanged,
                      onReload: () => unawaited(_loadOptions()),
                      onOtherPosition: (value) => _otherPosition = value,
                      onToggleLecturerTitle: () => setState(
                        () => _showLecturerTitle = !_showLecturerTitle,
                      ),
                    ),
                    _ => OnboardingFocusStep(
                      draft: _draft,
                      options: _options,
                      loading: _optionsLoading,
                      failed: _optionsFailed,
                      saving: _saving,
                      onDraft: _update,
                      onReload: () => unawaited(_loadOptions()),
                    ),
                  },
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 16),
                Semantics(
                  liveRegion: true,
                  child: AppAlert(
                    tone: AppAlertTone.error,
                    child: Text(
                      context.t(_error!, {
                        'limit': _error!.contains('selections')
                            ? maxOnboardingResearchInterests
                            : maxOnboardingResearchAreas,
                      }),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
        OnboardingFooter(
          isFirst: _step == 1,
          isLast: _step == _stepCount,
          saving: _saving,
          canContinue: canContinue,
          onBack: () => _goTo(_step - 1),
          onNext: _step == _stepCount ? () => unawaited(_finish()) : _next,
        ),
      ],
    );
  }

  // Step 1 ------------------------------------------------------------------

  Widget _roleStep(BuildContext context) {
    final roles = [
      (
        AcademicRole.student,
        LucideIcons.graduationCap,
        tk('Student'),
        tk('Enrolled in an educational program'),
      ),
      (
        AcademicRole.lecturer,
        LucideIcons.presentation,
        tk('Lecturer'),
        tk('Teaching or academic staff'),
      ),
      (
        AcademicRole.researcher,
        LucideIcons.microscope,
        tk('Researcher'),
        tk('Research is my professional position'),
      ),
    ];
    return Column(
      children: [
        for (final (role, icon, title, description) in roles) ...[
          OnboardingChoiceCard(
            icon: icon,
            title: context.t(title),
            description: context.t(description),
            selected: _draft.role == role,
            onTap: _saving
                ? null
                : () {
                    _otherPosition = false;
                    if (_draft.role != role) {
                      _showLecturerTitle = false;
                      _programName.clear();
                      _positionTitle.clear();
                    }
                    _update(_draft.withRole(role));
                  },
          ),
          const SizedBox(height: 12),
        ],
      ],
    );
  }
}
