import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/json_read.dart';
import 'package:flutter_mobile/features/auth/providers/auth_controller.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';

/// Status tabs of the web work queue (mentor-work-queue.tsx `WORK_TABS`),
/// plus OVERDUE and BLOCKED, which the web opens from its header pills.
const mentorWorkStatuses = [
  'ACTIONABLE',
  'OVERDUE',
  'BLOCKED',
  'WAITING',
  'DONE',
  'ALL',
];

/// Shown only while something has that status (or it is selected).
const mentorPillStatuses = {'OVERDUE', 'BLOCKED'};

String mentorWorkStatusLabel(String status) => switch (status) {
  'ACTIONABLE' => tk('Needs action'),
  'OVERDUE' => tk('Overdue'),
  'BLOCKED' => tk('Needs prerequisites'),
  'WAITING' => tk('Waiting for team'),
  'DONE' => tk('Completed'),
  _ => tk('All'),
};

/// Status of one item (`mentorWorkspace.group.*`).
String mentorItemStatusLabel(String status) => switch (status) {
  'BLOCKED' => tk('Needs prerequisites'),
  'IN_PROGRESS' => tk('In progress'),
  'WAITING' => tk('Waiting for team'),
  'DONE' => tk('Completed'),
  _ => tk('Not started'),
};

/// Project filters and sorts of the web (mentor-workspace.tsx).
const mentorProjectFilters = ['ALL', 'ATTENTION', 'NO_PENDING'];
const mentorProjectSorts = ['attention', 'updated', 'name'];

String mentorProjectFilterLabel(String filter) => switch (filter) {
  'ATTENTION' => tk('Needs attention'),
  'NO_PENDING' => tk('No action needed from you'),
  _ => tk('All'),
};

String mentorProjectSortLabel(String sort) => switch (sort) {
  'updated' => tk('Recently updated'),
  'name' => tk('Team name A–Z'),
  _ => tk('Needs action first'),
};

/// One work item (shared-types `MentorWorkItem`).
class MentorWorkItem {
  const MentorWorkItem({
    required this.id,
    required this.kind,
    required this.title,
    required this.description,
    required this.projectId,
    required this.projectTitle,
    required this.sender,
    required this.status,
    required this.needsAction,
    required this.overdue,
    required this.blocked,
    required this.href,
    required this.action,
    this.blockedReason,
    this.dueAt,
    this.sentAt,
    this.version,
    this.roundNumber,
    this.accessIssue,
    this.readOnly = false,
    this.canContactTeam = false,
    this.guidanceType,
    this.requestStatus,
  });

  factory MentorWorkItem.fromJson(Json j) => MentorWorkItem(
    id: jStr(j['id']) ?? '',
    kind: jStr(j['kind']) ?? 'TASK',
    title: jStr(j['title']) ?? '',
    description: jStr(j['description']) ?? '',
    projectId: jStr(j['projectId']) ?? '',
    projectTitle: jStr(j['projectTitle']) ?? '',
    sender: jStr(j['sender']) ?? '',
    status: jStr(j['status']) ?? 'TODO',
    needsAction: jBool(j['needsAction']),
    overdue: jBool(j['overdue']),
    blocked: jBool(j['blocked']),
    blockedReason: jStr(j['blockedReason']),
    href: jStr(j['href']) ?? '',
    action: jStr(j['action']) ?? 'VIEW',
    dueAt: jDate(j['dueAt']),
    sentAt: jDate(j['sentAt']),
    version: j['version'] == null ? null : jInt(j['version']),
    roundNumber: j['roundNumber'] == null ? null : jInt(j['roundNumber']),
    accessIssue: jStr(j['accessIssue']),
    readOnly: jBool(j['readOnly']),
    canContactTeam: jBool(j['canContactTeam']),
    guidanceType: jStr(j['guidanceType']),
    requestStatus: jStr(jMap(j['reviewContext'])['requestStatus']),
  );

  final String id;
  final String kind;
  final String title;
  final String description;
  final String projectId;
  final String projectTitle;
  final String sender;
  final String status;
  final bool needsAction;
  final bool overdue;
  final bool blocked;
  final String? blockedReason;
  final String href;
  final String action;
  final DateTime? dueAt;
  final DateTime? sentAt;
  final int? version;
  final int? roundNumber;
  final String? accessIssue;
  final bool readOnly;
  final bool canContactTeam;
  final String? guidanceType;

  /// `reviewContext.requestStatus` of a review item.
  final String? requestStatus;

  /// As the web names the item (mentor-work-queue.tsx).
  String get kindLabel => switch (guidanceType) {
    'CHECK_IN' => tk('Progress update'),
    'SUGGESTION' => tk('Task proposal'),
    _ => switch (kind) {
      'MANUSCRIPT_REVIEW' => tk('Manuscript feedback'),
      'PROPOSAL_REVIEW' => tk('Proposal feedback'),
      'MENTOR_QUESTION' => tk('Question on a shared proposal'),
      _ => tk('Assigned task'),
    },
  };

  /// The short text under the title, as the web (`extractWorkExcerpt`):
  /// only for discussions and guidance, one line per point joined with
  /// " · ", without a first line that repeats the title.
  String? get excerpt {
    if (kind != 'MENTOR_QUESTION' && guidanceType == null) return null;
    final lines = [
      for (final l in description.split(RegExp(r'\r?\n+')))
        if (l.replaceAll(RegExp(r'\s+'), ' ').trim() case final line
            when line.isNotEmpty)
          line,
    ];
    if (lines.isNotEmpty &&
        lines.first.toLowerCase() == title.trim().toLowerCase()) {
      lines.removeAt(0);
    }
    return lines.isEmpty ? null : lines.join(' · ');
  }

  bool get isReview => kind == 'MANUSCRIPT_REVIEW' || kind == 'PROPOSAL_REVIEW';

  /// The button wording of the web (mentor-work-queue.tsx
  /// `resolveActionLabelKey`).
  String get actionLabel {
    if (isReview) {
      if (status == 'WAITING') return tk('Track revisions');
      if (status == 'DONE') return tk('View submitted feedback');
      if (requestStatus == 'REQUESTED') return tk('View request');
      if (status == 'IN_PROGRESS') return tk('Continue feedback');
      if (needsAction &&
          (requestStatus == 'RESUBMITTED' || (roundNumber ?? 1) > 1)) {
        return tk('Review revised manuscript');
      }
      if (needsAction) {
        return kind == 'PROPOSAL_REVIEW'
            ? tk('Review proposal')
            : tk('Start feedback');
      }
      return tk('View submitted feedback');
    }
    if (kind == 'MENTOR_QUESTION') {
      return needsAction ? tk('Reply') : tk('View discussion');
    }
    if (accessIssue != null && canContactTeam) return tk('Contact the team');
    if (accessIssue != null) return tk('View blocker');
    if (kind == 'TASK' && href.startsWith('/submissions/')) {
      return tk('Open manuscript');
    }
    return tk('View work');
  }
}

/// Where a work item opens in the app (`mentorWorkHref` in
/// mentor-workspace.service.ts): a review request on its screen, a guidance
/// thread (`/projects/:id?tab=chat&feedback=…`) on the thread screen, the
/// mentoring chat (`tab=chat` without a thread) on the chat screen and any
/// other project link on the guided-team screen. Null (web) for the rest.
String? mentorWorkAppRoute(String href) {
  final uri = Uri.tryParse(href.trim());
  if (uri == null || uri.hasScheme || uri.hasAuthority) return null;
  final segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();
  if (segments.length == 2 && segments[0] == 'review-requests') {
    return '/review-requests/${Uri.encodeComponent(segments[1])}';
  }
  if (segments.length == 2 && segments[0] == 'projects') {
    final base =
        '/mentor-workspace/projects/${Uri.encodeComponent(segments[1])}';
    final q = uri.queryParameters;
    final feedback = q['feedback']?.trim();
    if (q['tab'] == 'chat' && feedback != null && feedback.isNotEmpty) {
      return '$base/threads/${Uri.encodeComponent(feedback)}';
    }
    if (q['tab'] == 'chat') return '$base/chat';
    return base;
  }
  return null;
}

/// One guided project (shared-types `MentorProjectSummary`).
class MentorProject {
  const MentorProject({
    required this.id,
    required this.title,
    required this.teamLead,
    required this.teamSize,
    required this.pendingCount,
    required this.overdueCount,
    required this.waitingCount,
    required this.completedCount,
    required this.sharedCount,
    this.canChat = false,
    this.researchField,
    this.updatedAt,
  });

  factory MentorProject.fromJson(Json j) => MentorProject(
    id: jStr(j['id']) ?? '',
    title: jStr(j['title']) ?? '',
    researchField: jStr(j['researchField']),
    teamLead: jStr(j['teamLead']) ?? '',
    teamSize: jInt(j['teamSize']),
    pendingCount: jInt(j['pendingCount']),
    overdueCount: jInt(j['overdueCount']),
    waitingCount: jInt(j['waitingCount']),
    completedCount: jInt(j['completedCount']),
    sharedCount: jInt(j['sharedCount']),
    canChat: jBool(j['canChat']),
    updatedAt: jDate(j['updatedAt']),
  );

  final String id;
  final String title;
  final String? researchField;
  final String teamLead;
  final int teamSize;
  final int pendingCount;
  final int overdueCount;
  final int waitingCount;
  final int completedCount;
  final int sharedCount;

  /// The lecturer may message this team (`canChat` of the summary).
  final bool canChat;
  final DateTime? updatedAt;
}

class MentorPage {
  const MentorPage({
    required this.page,
    required this.totalPages,
    required this.total,
  });
  factory MentorPage.fromJson(Json j) => MentorPage(
    page: jInt(j['page'], 1),
    totalPages: jInt(j['totalPages']),
    total: jInt(j['total']),
  );
  final int page;
  final int totalPages;
  final int total;
  bool get hasPrevious => page > 1;
  bool get hasNext => page < totalPages;
}

class MentorWorkspaceSummary {
  const MentorWorkspaceSummary({
    required this.projects,
    required this.needsResponse,
    required this.overdue,
    required this.blocked,
    required this.manuscripts,
    required this.invitations,
    required this.waiting,
    required this.completed,
    required this.totalStudents,
  });
  factory MentorWorkspaceSummary.fromJson(Json j) => MentorWorkspaceSummary(
    projects: jInt(j['projects']),
    needsResponse: jInt(j['needsResponse']),
    overdue: jInt(j['overdue']),
    blocked: jInt(j['blocked']),
    manuscripts: jInt(j['manuscripts']),
    invitations: jInt(j['invitations']),
    waiting: jInt(j['waiting']),
    completed: jInt(j['completed']),
    totalStudents: jInt(j['totalStudents']),
  );
  final int projects;
  final int needsResponse;
  final int overdue;
  final int blocked;
  final int manuscripts;
  final int invitations;
  final int waiting;
  final int completed;
  final int totalStudents;
}

/// `GET /projects/academic-support/workspace`.
class MentorWorkspaceData {
  const MentorWorkspaceData({
    required this.items,
    required this.facets,
    required this.meta,
    required this.projects,
    required this.projectFacets,
    required this.projectMeta,
    required this.projectTitles,
    required this.summary,
  });

  factory MentorWorkspaceData.fromJson(Json j) => MentorWorkspaceData(
    items: jMaps(j['items']).map(MentorWorkItem.fromJson).toList(),
    facets: _counts(j['facets']),
    meta: MentorPage.fromJson(jMap(j['meta'])),
    projects: jMaps(j['projects']).map(MentorProject.fromJson).toList(),
    projectFacets: _counts(j['projectFacets']),
    projectMeta: MentorPage.fromJson(jMap(j['projectMeta'])),
    projectTitles: {
      for (final o in jMaps(j['projectOptions']))
        if (jStr(o['id']) != null) jStr(o['id'])!: jStr(o['title']) ?? '',
    },
    summary: MentorWorkspaceSummary.fromJson(jMap(j['summary'])),
  );

  final List<MentorWorkItem> items;
  final Map<String, int> facets;
  final MentorPage meta;
  final List<MentorProject> projects;
  final Map<String, int> projectFacets;
  final MentorPage projectMeta;

  /// Every guided project by id, for the project filter's name.
  final Map<String, String> projectTitles;
  final MentorWorkspaceSummary summary;

  static Map<String, int> _counts(Object? value) => {
    for (final e in jMap(value).entries) e.key: jInt(e.value),
  };
}

/// What one screen state asks for; records compare by value, so it keys the
/// provider family.
typedef MentorWorkspaceQuery = ({
  String status,
  String? projectId,
  int page,
  String projectFilter,
  String projectSort,
  int projectPage,
});

const MentorWorkspaceQuery mentorWorkspaceDefaultQuery = (
  status: 'ACTIONABLE',
  projectId: null,
  page: 1,
  projectFilter: 'ALL',
  projectSort: 'attention',
  projectPage: 1,
);

/// An invitation to mentor a project (shared-types `MentorshipRequest`),
/// with what accepting it must echo back.
class MentorshipInvitation {
  const MentorshipInvitation({
    required this.id,
    required this.projectId,
    required this.projectTitle,
    required this.requestedBy,
    required this.status,
    required this.canAccept,
    required this.canDecline,
    this.projectSummary,
    this.message,
    this.createdAt,
    this.expiresAt,
    this.accessVersion,
    this.previewToken,
    this.proposalVersion,
  });

  factory MentorshipInvitation.fromJson(Json j) {
    final project = jMap(j['project']);
    final actions = jMap(j['actions']);
    final policy = jMap(j['accessPolicy']);
    return MentorshipInvitation(
      id: jId(j),
      projectId: jStr(j['projectId']) ?? '',
      projectTitle:
          jStr(project['discoveryTitle']) ??
          jStr(project['title']) ??
          trNow('Untitled project'),
      projectSummary: jStr(project['summary']),
      requestedBy:
          jStr(jMap(j['requestedBy'])['fullName']) ??
          trNow('Unnamed researcher'),
      status: jStr(j['status']) ?? 'PENDING',
      message: jStr(j['message']),
      createdAt: jDate(j['createdAt']),
      expiresAt: jDate(j['expiresAt']),
      canAccept: jBool(actions['accept']),
      canDecline: jBool(actions['decline']),
      accessVersion: policy['version'] == null ? null : jInt(policy['version']),
      previewToken: jStr(j['previewToken']),
      proposalVersion: j['proposalVersion'] == null
          ? null
          : jInt(j['proposalVersion']),
    );
  }

  final String id;
  final String projectId;
  final String projectTitle;
  final String? projectSummary;
  final String requestedBy;
  final String status;
  final String? message;
  final DateTime? createdAt;
  final DateTime? expiresAt;
  final bool canAccept;
  final bool canDecline;
  final int? accessVersion;
  final String? previewToken;
  final int? proposalVersion;
}

/// Backend limit of a response note (`respondMentorshipSchema`).
const mentorshipNoteMax = 1000;

/// Body of an accept: the versions the lecturer just reviewed, so the
/// server refuses when the invitation changed since (web academic-support.tsx
/// `respond`).
Map<String, Object> mentorshipAcceptBody(
  MentorshipInvitation fresh,
  String note,
) => {
  if (note.trim().isNotEmpty) 'note': note.trim(),
  if (fresh.accessVersion != null)
    'expectedAccessVersion': fresh.accessVersion!,
  if (fresh.previewToken != null) 'expectedPreviewToken': fresh.previewToken!,
  if (fresh.proposalVersion != null)
    'expectedProposalVersion': fresh.proposalVersion!,
};

class MentorWorkspaceApi {
  MentorWorkspaceApi(this._dio);
  final Dio _dio;

  Future<MentorWorkspaceData> read(MentorWorkspaceQuery q) async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.mentorWorkspace,
      queryParameters: {
        'status': q.status,
        if (q.status == 'OVERDUE') 'sort': 'deadline',
        if (q.projectId != null) 'projectId': q.projectId,
        'page': q.page,
        'pageSize': 20,
        'projectFilter': q.projectFilter,
        'projectSort': q.projectSort,
        'projectPage': q.projectPage,
      },
    );
    return MentorWorkspaceData.fromJson(jMap(jMap(res.data)['data']));
  }

  /// Invitations waiting for this lecturer (web `view=incoming`).
  Future<List<MentorshipInvitation>> incoming() async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.academicSupportMine,
      queryParameters: {'view': 'incoming', 'pageSize': 30},
    );
    return jMaps(
      jMap(jMap(res.data)['data'])['requests'],
    ).map(MentorshipInvitation.fromJson).toList();
  }

  Future<MentorshipInvitation> invitation(String projectId, String id) async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.mentorship(projectId, id),
    );
    return MentorshipInvitation.fromJson(jMap(jMap(res.data)['data']));
  }

  Future<void> accept(MentorshipInvitation fresh, String note) =>
      _dio.post<void>(
        ApiRoutes.mentorshipAction(fresh.projectId, fresh.id, 'accept'),
        data: mentorshipAcceptBody(fresh, note),
      );

  Future<void> decline(MentorshipInvitation invitation, String note) =>
      _dio.post<void>(
        ApiRoutes.mentorshipAction(
          invitation.projectId,
          invitation.id,
          'decline',
        ),
        data: {if (note.trim().isNotEmpty) 'note': note.trim()},
      );
}

final mentorWorkspaceApiProvider = Provider<MentorWorkspaceApi>(
  (ref) => MentorWorkspaceApi(ref.watch(apiClientProvider).dio),
);

final FutureProviderFamily<MentorWorkspaceData, MentorWorkspaceQuery>
mentorWorkspaceProvider = FutureProvider.autoDispose
    .family<MentorWorkspaceData, MentorWorkspaceQuery>(
      (ref, q) => ref.watch(mentorWorkspaceApiProvider).read(q),
    );

final FutureProvider<List<MentorshipInvitation>> mentorInvitationsProvider =
    FutureProvider.autoDispose<List<MentorshipInvitation>>(
      (ref) => ref.watch(mentorWorkspaceApiProvider).incoming(),
    );

/// Same rule as the web `isLecturerWorkspaceEligible`: an active account
/// with a verified email, and the server's `lecturerWorkspaceEligible`
/// (verified lecturer with a mentoring or review capability).
bool lecturerWorkspaceEligibleFrom(Json user) {
  if (user.isEmpty) return false;
  if (jStr(user['accountStatus']) != 'ACTIVE' || user['isActive'] == false) {
    return false;
  }
  if (jStr(user['emailVerifiedAt']) == null) return false;
  final flag = user['lecturerWorkspaceEligible'];
  if (flag is bool) return flag;
  return jStr(user['academicRole']) == 'LECTURER' &&
      jStr(user['academicRoleVerificationStatus']) == 'VERIFIED' &&
      jStr(user['positionVerificationStatus']) == 'VERIFIED';
}

/// Whether the signed-in user sees the Lecturer Workspace; false on any
/// failure (the row is simply not shown).
final FutureProvider<bool> lecturerWorkspaceEligibleProvider =
    FutureProvider.autoDispose<bool>((ref) async {
      final userId = ref.watch(currentUserProvider.select((u) => u?.id));
      if (userId == null) return false;
      try {
        final res = await ref
            .watch(apiClientProvider)
            .dio
            .get<Map<String, dynamic>>(ApiRoutes.authMe);
        return lecturerWorkspaceEligibleFrom(
          jMap(jMap(jMap(res.data)['data'])['user']),
        );
      } on Object catch (_) {
        return false;
      }
    });
