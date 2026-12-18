import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_confirm_sheet.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Accept and decline of a mentoring invitation, as the web
/// (academic-support.tsx): accepting first re-reads the invitation, refuses
/// when it can no longer be accepted, and sends back the versions the
/// lecturer saw. Each returns true when the invitation changed. Lists are
/// refreshed after every attempt.
class MentorInvitationActions {
  MentorInvitationActions(BuildContext context)
    : _container = ProviderScope.containerOf(context, listen: false),
      _messenger = ScaffoldMessenger.of(context),
      _locale = context.appLocale;

  final ProviderContainer _container;
  final ScaffoldMessengerState _messenger;
  final AppLocale _locale;

  MentorWorkspaceApi get _api => _container.read(mentorWorkspaceApiProvider);

  void _say(String key) =>
      _messenger.showSnackBar(SnackBar(content: Text(translate(key, _locale))));

  void _refresh() {
    _container
      ..invalidate(mentorInvitationsProvider)
      ..invalidate(mentorWorkspaceProvider);
  }

  Future<bool> accept(
    BuildContext context,
    MentorshipInvitation invitation,
  ) async {
    final MentorshipInvitation fresh;
    try {
      fresh = await _api.invitation(invitation.projectId, invitation.id);
    } on Object catch (e) {
      _say(
        isConnectionFailure(e)
            ? failureMessageKey(e)
            : tk('Could not verify the current invitation. Your note is kept.'),
      );
      return false;
    }
    if (!fresh.canAccept) {
      _say(
        tk(
          'This invitation can no longer be accepted. It may have expired, been withdrawn or lost its available position.',
        ),
      );
      _refresh();
      return false;
    }
    if (!context.mounted) return false;
    final changed =
        fresh.previewToken != invitation.previewToken ||
        fresh.accessVersion != invitation.accessVersion;
    final note = await showLumiInputSheet(
      context,
      title: context.t('Accept mentorship'),
      message: [
        if (changed)
          context.t(
            'The invitation has changed. Review the updated introduction and permissions before confirming.',
          ),
        fresh.projectTitle,
        context.t('Project access starts after acceptance'),
        context.t(
          "Before acceptance, only this shared introduction, the sender's basic profile and explicitly attached files are available.",
        ),
        context.t(
          'After acceptance, you can view and comment only on resources the owner shares and permissions they grant. The paper library, LaTeX source and confidential data are not automatically opened.',
        ),
      ].join('\n\n'),
      field: LumiSheetField(
        label: context.t('Optional note'),
        maxLength: mentorshipNoteMax,
        minLines: 2,
        maxLines: 5,
      ),
      confirmText: context.t('Accept mentorship'),
      cancelText: context.t('Cancel'),
    );
    if (note == null) return false;
    try {
      await _api.accept(fresh, note);
      _say(tk('Mentorship accepted'));
      return true;
    } on Object catch (e) {
      _say(switch (failureStatus(e)) {
        409 => tk(
          'This invitation can no longer be accepted. It may have expired, been withdrawn or lost its available position.',
        ),
        null when isConnectionFailure(e) => failureMessageKey(e),
        _ => tk('This invitation could not be accepted'),
      });
      return false;
    } finally {
      _refresh();
    }
  }

  Future<bool> decline(
    BuildContext context,
    MentorshipInvitation invitation,
  ) async {
    final note = await showLumiInputSheet(
      context,
      title: context.t('Decline mentorship'),
      message: context.t(
        'Mentorship remains separate from formal academic review.',
      ),
      field: LumiSheetField(
        label: context.t('Optional note'),
        maxLength: mentorshipNoteMax,
        minLines: 2,
        maxLines: 5,
      ),
      confirmText: context.t('Decline mentorship'),
      cancelText: context.t('Cancel'),
      destructive: true,
    );
    if (note == null) return false;
    try {
      await _api.decline(invitation, note);
      _say(tk('Mentorship declined'));
      return true;
    } on Object catch (e) {
      _say(switch (failureStatus(e)) {
        409 => tk('This invitation can no longer be declined'),
        null when isConnectionFailure(e) => failureMessageKey(e),
        _ => tk('This invitation could not be declined'),
      });
      return false;
    } finally {
      _refresh();
    }
  }
}
