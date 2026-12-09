import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_mobile/core/errors/failure_message.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/theme/lumi_colors.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_action_sheet.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_bplus.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_controls.dart';
import 'package:flutter_mobile/core/widgets/lumi/lumi_states.dart';
import 'package:flutter_mobile/core/widgets/reload_after_web.dart';
import 'package:flutter_mobile/features/mentor_workspace/data/mentor_workspace_api.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_conversation_widgets.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_invitation_actions.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_workspace_cards.dart';
import 'package:flutter_mobile/features/mentor_workspace/presentation/mentor_workspace_widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

export 'mentor_workspace_widgets.dart' show MentorView, mentorViewFrom;

/// The web Lecturer Workspace (mentor-workspace.tsx) for a phone: the work
/// queue, the guided teams and the mentoring invitations. Progress reports,
/// discussions and the team chat open in the app; the review editor and
/// shared documents open on the web.
class MentorWorkspaceScreen extends ConsumerStatefulWidget {
  const MentorWorkspaceScreen({
    this.initialView = MentorView.work,
    this.initialStatus,
    this.initialProjectId,
    super.key,
  });

  final MentorView initialView;
  final String? initialStatus;
  final String? initialProjectId;

  @override
  ConsumerState<MentorWorkspaceScreen> createState() =>
      _MentorWorkspaceScreenState();
}

class _MentorWorkspaceScreenState extends ConsumerState<MentorWorkspaceScreen>
    with MentorLiveReload {
  /// New work, replies and invitations appear without pulling down.
  @override
  Duration get liveInterval => const Duration(seconds: 30);

  @override
  bool get liveBusy =>
      _busy != null || ref.read(mentorWorkspaceProvider(_q)).isLoading;

  @override
  void liveReload() => _reload();

  late MentorView _view = widget.initialView;
  late MentorWorkspaceQuery _q = (
    status: mentorWorkStatuses.contains(widget.initialStatus)
        ? widget.initialStatus!
        : 'ACTIONABLE',
    projectId: widget.initialProjectId,
    page: 1,
    projectFilter: 'ALL',
    projectSort: 'attention',
    projectPage: 1,
  );

  /// Last answer, shown while the next filter loads so the page does not
  /// blink empty.
  MentorWorkspaceData? _last;

  /// Invitation being accepted or declined: one at a time.
  String? _busy;

  void _setQuery(MentorWorkspaceQuery q) => setState(() => _q = q);

  void _openWork({required String status, String? projectId}) => setState(() {
    _view = MentorView.work;
    _q = (
      status: status,
      projectId: projectId,
      page: 1,
      projectFilter: _q.projectFilter,
      projectSort: _q.projectSort,
      projectPage: _q.projectPage,
    );
  });

  void _reload() {
    ref
      ..invalidate(mentorWorkspaceProvider)
      ..invalidate(mentorInvitationsProvider);
  }

  Future<void> _refresh() async {
    _reload();
    try {
      await Future.wait([
        ref.read(mentorWorkspaceProvider(_q).future),
        if (_view == MentorView.invitations)
          ref.read(mentorInvitationsProvider.future),
      ]);
    } on Object catch (_) {
      // Shown by the error state.
    }
  }

  Future<void> _respond(
    MentorshipInvitation invitation,
    Future<bool> Function(MentorInvitationActions) run,
  ) async {
    if (_busy != null) return;
    setState(() => _busy = invitation.id);
    await run(MentorInvitationActions(context));
    if (!mounted) return;
    setState(() => _busy = null);
  }

  @override
  Widget build(BuildContext context) {
    final ws = ref.watch(mentorWorkspaceProvider(_q));
    if (ws.hasValue) _last = ws.value;
    final data = ws.hasValue ? ws.value : _last;
    final Widget body;
    if (data == null && ws.hasError) {
      body = LumiErrorState(
        message: failureStatus(ws.error!) == 403
            ? context.t(
                'Could not load this workspace. Check your access and try again.',
              )
            : context.t(failureMessageKey(ws.error!)),
        retrying: ws.isLoading,
        onRetry: _reload,
      );
    } else if (data == null) {
      body = const LumiPageSkeleton(height: 110);
    } else {
      body = RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
          children: [
            Text(
              context.t(
                'Manage your guided teams and the work waiting for your feedback.',
              ),
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: context.lumi.foregroundSecondary,
              ),
            ),
            const SizedBox(height: 16),
            MentorSummaryTiles(
              summary: data.summary,
              onOpen: (view, status) => view == MentorView.work
                  ? _openWork(status: status ?? 'ACTIONABLE')
                  : setState(() => _view = view),
            ),
            const SizedBox(height: 20),
            LumiSegmentedTabs<MentorView>(
              options: [
                (MentorView.work, context.t('Work queue')),
                (MentorView.projects, context.t('Teams')),
                (MentorView.invitations, context.t('Invitations')),
              ],
              selected: _view,
              onChanged: (v) => setState(() => _view = v),
            ),
            const SizedBox(height: 12),
            if (ws.isLoading && !ws.hasValue)
              const Padding(
                padding: EdgeInsets.only(bottom: 8),
                child: LinearProgressIndicator(minHeight: 2),
              ),
            if (ws.hasError && !ws.hasValue)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: LumiErrorState(
                  inline: true,
                  message: context.t(failureMessageKey(ws.error!)),
                  onRetry: _reload,
                ),
              ),
            ...switch (_view) {
              MentorView.work => _workList(context, data),
              MentorView.projects => _projectList(context, data),
              MentorView.invitations => _invitationList(context),
            },
          ],
        ),
      );
    }
    return ReloadAfterWeb(
      // Back from feedback written on the web: show what changed.
      onReturn: _reload,
      child: LumiPageScaffold(
        appBar: AppBar(title: Text(context.t('Lecturer Workspace'))),
        body: SafeArea(child: body),
      ),
    );
  }

  List<Widget> _workList(BuildContext context, MentorWorkspaceData data) {
    final statuses = [
      for (final s in mentorWorkStatuses)
        // The web shows these as pills only when something has them.
        if (!mentorPillStatuses.contains(s) ||
            (data.facets[s] ?? 0) > 0 ||
            _q.status == s)
          s,
    ];
    final projectTitle = _q.projectId == null
        ? null
        : data.projectTitles[_q.projectId] ?? context.t('Selected team');
    return [
      MentorChipRow(
        children: [
          for (final s in statuses)
            ChoiceChip(
              label: Text(
                '${context.t(mentorWorkStatusLabel(s))} ${data.facets[s] ?? 0}',
              ),
              selected: _q.status == s,
              showCheckmark: false,
              onSelected: (_) => _setQuery((
                status: s,
                projectId: _q.projectId,
                page: 1,
                projectFilter: _q.projectFilter,
                projectSort: _q.projectSort,
                projectPage: _q.projectPage,
              )),
            ),
        ],
      ),
      if (projectTitle != null) ...[
        const SizedBox(height: 8),
        Align(
          alignment: Alignment.centerLeft,
          child: InputChip(
            avatar: const Icon(LucideIcons.users, size: 16),
            label: Text(projectTitle, overflow: TextOverflow.ellipsis),
            deleteButtonTooltipMessage: context.t('Remove project filter'),
            onDeleted: () => _setQuery((
              status: _q.status,
              projectId: null,
              page: 1,
              projectFilter: _q.projectFilter,
              projectSort: _q.projectSort,
              projectPage: _q.projectPage,
            )),
          ),
        ),
      ],
      const SizedBox(height: 12),
      if (data.items.isEmpty)
        LumiEmptyState(
          icon: LucideIcons.inbox,
          title: _q.status == 'ACTIONABLE'
              ? context.t('No requests waiting for you right now')
              : context.t('No work items'),
          message: context.t(
            'Only tasks and requests assigned to you appear here. Team tasks and notifications stay separate.',
          ),
        )
      else
        for (final item in data.items) ...[
          MentorWorkCard(item: item),
          const SizedBox(height: 8),
        ],
      MentorPager(
        page: data.meta,
        onPage: (p) => _setQuery((
          status: _q.status,
          projectId: _q.projectId,
          page: p,
          projectFilter: _q.projectFilter,
          projectSort: _q.projectSort,
          projectPage: _q.projectPage,
        )),
      ),
    ];
  }

  List<Widget> _projectList(BuildContext context, MentorWorkspaceData data) {
    void setProjects({String? filter, String? sort, int? page}) => _setQuery((
      status: _q.status,
      projectId: _q.projectId,
      page: _q.page,
      projectFilter: filter ?? _q.projectFilter,
      projectSort: sort ?? _q.projectSort,
      projectPage: page ?? 1,
    ));
    return [
      MentorChipRow(
        children: [
          for (final f in mentorProjectFilters)
            ChoiceChip(
              label: Text(
                '${context.t(mentorProjectFilterLabel(f))} ${data.projectFacets[f] ?? 0}',
              ),
              selected: _q.projectFilter == f,
              showCheckmark: false,
              onSelected: (_) => setProjects(filter: f),
            ),
        ],
      ),
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: () async {
            final sort = await showLumiActionSheet<String>(
              context,
              title: context.t('Sort teams'),
              actions: [
                for (final s in mentorProjectSorts)
                  LumiSheetAction(
                    value: s,
                    label: context.t(mentorProjectSortLabel(s)),
                    icon: s == _q.projectSort
                        ? LucideIcons.check
                        : LucideIcons.arrowUpDown,
                  ),
              ],
            );
            if (sort != null && sort != _q.projectSort) {
              setProjects(sort: sort);
            }
          },
          icon: const Icon(LucideIcons.arrowUpDown, size: 18),
          label: Text(context.t(mentorProjectSortLabel(_q.projectSort))),
        ),
      ),
      if (data.projects.isEmpty)
        LumiEmptyState(
          icon: LucideIcons.users,
          title: _q.projectFilter == 'ALL'
              ? context.t("You're not mentoring any research team yet.")
              : context.t('No matching teams found.'),
          message: context.t('Teams appear here after a mentorship is set up.'),
        )
      else
        for (final p in data.projects) ...[
          MentorProjectCard(
            project: p,
            onOpenWork: (status) => _openWork(status: status, projectId: p.id),
          ),
          const SizedBox(height: 8),
        ],
      MentorPager(
        page: data.projectMeta,
        onPage: (p) => setProjects(page: p),
      ),
    ];
  }

  List<Widget> _invitationList(BuildContext context) {
    final invitations = ref.watch(mentorInvitationsProvider);
    if (invitations.hasError && !invitations.hasValue) {
      return [
        LumiErrorState(
          inline: true,
          message: context.t(failureMessageKey(invitations.error!)),
          retrying: invitations.isLoading,
          onRetry: () => ref.invalidate(mentorInvitationsProvider),
        ),
      ];
    }
    if (!invitations.hasValue) {
      return const [LumiPageSkeleton(rows: 2, height: 120)];
    }
    final items = invitations.requireValue;
    if (items.isEmpty) {
      return [
        LumiEmptyState(
          icon: LucideIcons.mailOpen,
          title: context.t('No incoming mentorship invitations'),
          message: context.t(
            'Teams can invite you from your profile when you are accepting new teams.',
          ),
        ),
      ];
    }
    return [
      for (final inv in items) ...[
        MentorInvitationCard(
          invitation: inv,
          busy: _busy == inv.id,
          locked: _busy != null,
          onAccept: () =>
              unawaited(_respond(inv, (a) => a.accept(context, inv))),
          onDecline: () =>
              unawaited(_respond(inv, (a) => a.decline(context, inv))),
        ),
        const SizedBox(height: 8),
      ],
    ];
  }
}
