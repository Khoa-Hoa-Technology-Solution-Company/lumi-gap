import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_text_field.dart';
import 'package:flutter_mobile/features/academic_profiles/data/my_academic_profile_api.dart';
import 'package:flutter_mobile/features/academic_profiles/data/public_profile_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Edit one's own academic profile: the web editor's "Basic" tab
/// (biography, who can see the profile, discoverability). Other tabs
/// (affiliation, research focus, links, availability) stay on the web.
class AcademicProfileEditScreen extends ConsumerWidget {
  const AcademicProfileEditScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final basics = ref.watch(myAcademicBasicsProvider);
    return LumiPageScaffold(
      appBar: AppBar(title: Text(context.t('Edit academic profile'))),
      body: switch (basics) {
        AsyncData(:final value) => _Form(initial: value),
        AsyncError() => LumiErrorState(
          onRetry: () => ref.invalidate(myAcademicBasicsProvider),
        ),
        _ => const LumiPageSkeleton(),
      },
    );
  }
}

class _Form extends ConsumerStatefulWidget {
  const _Form({required this.initial});

  final MyAcademicBasics initial;

  @override
  ConsumerState<_Form> createState() => _FormState();
}

class _FormState extends ConsumerState<_Form> {
  late final _bio = TextEditingController(text: widget.initial.biography);
  late ProfileVisibility _visibility = widget.initial.visibility;
  late bool _search = widget.initial.showInResearcherSearch;
  late bool _collab = widget.initial.allowCollaborationRequests;
  bool _saving = false;

  @override
  void dispose() {
    _bio.dispose();
    super.dispose();
  }

  MyAcademicBasics get _value => MyAcademicBasics(
    biography: _bio.text,
    visibility: _visibility,
    showInResearcherSearch: _search,
    allowCollaborationRequests: _collab,
  );

  bool get _changed {
    final a = widget.initial;
    return _bio.text.trim() != a.biography.trim() ||
        _visibility != a.visibility ||
        _search != a.showInResearcherSearch ||
        _collab != a.allowCollaborationRequests;
  }

  void _say(String key, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(context.t(key)),
        backgroundColor: error ? context.lumi.error : null,
      ),
    );
  }

  Future<void> _save() async {
    if (_saving || !_changed) return;
    if (academicBiographyError(_bio.text) != null) {
      setState(() {});
      return;
    }
    setState(() => _saving = true);
    final navigator = Navigator.of(context);
    try {
      await ref.read(myAcademicProfileApiProvider).save(_value);
      if (!mounted) return;
      ref
        ..invalidate(myAcademicBasicsProvider)
        ..invalidate(publicProfileProvider);
      _say(tk('Profile saved.'));
      if (navigator.canPop()) navigator.pop();
    } on Object catch (e) {
      if (mounted) _say(failureMessageKey(e), error: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final muted = Theme.of(context).textTheme.bodySmall?.copyWith(
      color: context.lumi.foregroundSecondary,
    );
    final bioError = academicBiographyError(_bio.text);
    final words = academicBiographyWords(_bio.text);
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
            children: [
              LumiTextField(
                label: context.t('Academic Biography'),
                controller: _bio,
                enabled: !_saving,
                minLines: 5,
                maxLines: 12,
                keyboardType: TextInputType.multiline,
                textCapitalization: TextCapitalization.sentences,
                errorText: bioError == null ? null : context.t(bioError),
                helperText: context.t('{{count}} / {{max}} words', {
                  'count': '$words',
                  'max': '$academicBiographyMaxWords',
                }),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 24),
              LumiSectionHeader(title: context.t('Profile visibility')),
              const SizedBox(height: 8),
              RadioGroup<ProfileVisibility>(
                groupValue: _visibility,
                onChanged: (v) {
                  if (_saving || v == null) return;
                  setState(() => _visibility = v);
                },
                child: Column(
                  children: [
                    for (final v in ProfileVisibility.values)
                      RadioListTile<ProfileVisibility>(
                        value: v,
                        contentPadding: EdgeInsets.zero,
                        title: Text(context.t(_visibilityLabel(v))),
                      ),
                  ],
                ),
              ),
              Text(
                context.t(
                  'Visibility only determines who can view this profile.',
                ),
                style: muted,
              ),
              const SizedBox(height: 16),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _search,
                onChanged: _saving ? null : (v) => setState(() => _search = v),
                title: Text(context.t('Show in researcher search')),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: _collab,
                onChanged: _saving ? null : (v) => setState(() => _collab = v),
                title: Text(context.t('Allow collaboration requests')),
                subtitle: Text(
                  context.t(
                    'Let other members contact you about collaboration.',
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                context.t(
                  'Affiliation, research focus, links and availability are edited on the web.',
                ),
                style: muted,
              ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
            child: FilledButton(
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(48),
              ),
              onPressed: _saving || !_changed || bioError != null
                  ? null
                  : () => unawaited(_save()),
              child: Text(
                _saving ? context.t('Saving…') : context.t('Save'),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

String _visibilityLabel(ProfileVisibility v) => switch (v) {
  ProfileVisibility.public => tk('Public'),
  ProfileVisibility.membersOnly => tk('LumiGap members'),
  ProfileVisibility.private => tk('Private'),
};
