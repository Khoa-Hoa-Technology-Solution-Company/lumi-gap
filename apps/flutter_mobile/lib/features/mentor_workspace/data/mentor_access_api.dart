import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/json_read.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';

/// What a lecturer reads and writes inside a guided project, through the
/// mentor access API (`/projects/:id/mentor-access`), the same calls the web
/// mentor view makes (mentor-access.api.ts).

/// Longest reply in a guidance thread (web textarea `maxLength={2000}`;
/// the resolve note is capped at 2000 by `mentorFeedbackStatusSchema`).
const mentorReplyMax = 2000;

/// Longest chat message (`mentorFeedbackSchema` body max 5000).
const mentorMessageMax = 5000;

/// Statuses after which a thread takes no more replies
/// (mentor-research-guidance.tsx `canReplyThread`).
const mentorClosedStatuses = {'RESOLVED', 'REJECTED', 'WITHDRAWN'};

String _base(String projectId) =>
    '/projects/${Uri.encodeComponent(projectId)}/mentor-access';

class MentorTeamMember {
  const MentorTeamMember({required this.name, required this.role});
  final String name;
  final String role;
  bool get isLead => role == 'OWNER';
}

/// The lecturer's own access to one project.
class MentorAccess {
  const MentorAccess({
    required this.projectId,
    required this.accessId,
    required this.title,
    required this.permissions,
    required this.effective,
    required this.readOnly,
    required this.team,
    this.summary,
    this.researchField,
  });

  /// Picks the viewer's own policy from `GET /projects/:id/mentor-access`.
  /// Null when the viewer has no effective access to the project.
  static MentorAccess? fromWorkspace(Json data) {
    final viewerId = jStr(data['viewerId']);
    final policies = jMaps(data['policies']);
    // Only the viewer's own policy: another lecturer's access is never
    // borrowed, even when the answer lists it.
    Json? mine;
    for (final p in policies) {
      final policy = jMap(p['policy']);
      if (!jBool(policy['effective'])) continue;
      if (viewerId == null || jStr(p['mentorId']) == viewerId) {
        mine = p;
        break;
      }
    }
    if (mine == null) return null;
    final policy = jMap(mine['policy']);
    final basics = jMap(data['basics']);
    return MentorAccess(
      projectId: jStr(data['projectId']) ?? '',
      accessId: jStr(policy['id']) ?? '',
      title: jStr(data['title']) ?? '',
      permissions: jStrings(policy['permissions']).toSet(),
      effective: true,
      readOnly: jBool(data['readOnly']),
      summary: jStr(basics['summary']),
      researchField: jStr(basics['researchField']),
      team: [
        for (final m in jMaps(basics['team']))
          MentorTeamMember(
            name: jStr(m['name']) ?? '',
            role: jStr(m['role']) ?? '',
          ),
      ],
    );
  }

  final String projectId;
  final String accessId;
  final String title;
  final Set<String> permissions;
  final bool effective;
  final bool readOnly;
  final String? summary;
  final String? researchField;
  final List<MentorTeamMember> team;

  /// `!readOnly && effective && permissions.includes("MENTOR_CHAT")`.
  bool get canWrite =>
      !readOnly && effective && permissions.contains('MENTOR_CHAT');
}

/// One message or guidance item (shared-types `MentorFeedback`).
class MentorFeedback {
  const MentorFeedback({
    required this.id,
    required this.kind,
    required this.body,
    required this.status,
    required this.version,
    required this.authorName,
    required this.fromMentor,
    required this.response,
    required this.replyCount,
    required this.awaitingResponse,
    required this.taskProposal,
    required this.resultReport,
    this.replyToId,
    this.shareId,
    this.guidanceType,
    this.guidanceTitle,
    this.responseRequested,
    this.handledByName,
    this.createdAt,
    this.handledAt,
  });

  factory MentorFeedback.fromJson(Json j) {
    final guidance = jMap(j['guidance']);
    final rr = guidance['responseRequested'];
    return MentorFeedback(
      id: jStr(j['id']) ?? '',
      replyToId: jStr(j['replyToId']),
      shareId: jStr(j['shareId']),
      kind: jStr(j['kind']) ?? 'MESSAGE',
      body: jStr(j['body']) ?? '',
      status: jStr(j['status']) ?? 'PENDING',
      version: jInt(j['version'], 1),
      authorName: jStr(j['authorName']) ?? '',
      fromMentor: jBool(j['mentor']),
      response: jStr(j['response']) ?? '',
      handledByName: jStr(j['handledByName']),
      replyCount: jInt(j['replyCount']),
      awaitingResponse: jBool(j['awaitingResponse']),
      guidanceType: guidance.isEmpty ? null : jStr(guidance['type']),
      guidanceTitle: jStr(guidance['title']),
      responseRequested: rr is bool ? rr : null,
      taskProposal: guidance['taskProposal'] is Map,
      resultReport: j['resultReport'] != null,
      createdAt: jDate(j['createdAt']),
      handledAt: jDate(j['handledAt']),
    );
  }

  final String id;
  final String? replyToId;
  final String? shareId;
  final String kind;
  final String body;
  final String status;
  final int version;
  final String authorName;
  final bool fromMentor;
  final String response;
  final String? handledByName;
  final int replyCount;
  final bool awaitingResponse;
  final String? guidanceType;
  final String? guidanceTitle;
  final bool? responseRequested;
  final bool taskProposal;
  final bool resultReport;
  final DateTime? createdAt;
  final DateTime? handledAt;

  bool get isCheckIn => guidanceType == 'CHECK_IN';

  /// The thread's title: the guidance title, else the start of the body.
  String get title {
    final t = guidanceTitle?.trim();
    if (t != null && t.isNotEmpty) return t;
    final b = body.trim();
    return b.length > 100 ? '${b.substring(0, 100)}…' : b;
  }

  /// The body without a first line that only repeats the title (progress
  /// reports start with their own title).
  String get displayBody {
    final lines = body.trim().split(RegExp(r'\r?\n'));
    final t = guidanceTitle?.trim().toLowerCase();
    if (t != null &&
        lines.isNotEmpty &&
        lines.first.trim().toLowerCase() == t) {
      return lines.skip(1).join('\n').trim();
    }
    return body.trim();
  }

  /// Status wording of the web guidance list (mentor-research-guidance.tsx
  /// `status`).
  String get statusLabel {
    if (status == 'ASSIGNED') return tk('Direct assignment');
    if (status == 'WITHDRAWN') return tk('Withdrawn');
    if (taskProposal) {
      return switch (status) {
        'PENDING' => tk('Awaiting acceptance'),
        'REJECTED' => tk('Declined'),
        _ => tk('Accepted'),
      };
    }
    if (isCheckIn) {
      if (status == 'RESOLVED') return tk('Resolved');
      if (awaitingResponse) return tk('Needs response');
      if (replyCount > 0) return tk('Responded');
      if (responseRequested == false) return tk('Informational');
    }
    return switch (status) {
      'REJECTED' => tk('Rejected'),
      'RESOLVED' => tk('Resolved'),
      'ACCEPTED' => tk('Accepted'),
      _ => awaitingResponse ? tk('Open') : tk('Thread'),
    };
  }
}

/// A thread root with its replies, oldest reply first.
class MentorThread {
  const MentorThread({required this.root, required this.replies});
  final MentorFeedback root;
  final List<MentorFeedback> replies;

  /// The web shows replies only for threads it can reply in; a thread on a
  /// shared paper also needs that paper's comment rights, which the app does
  /// not check, so it stays read-only here.
  bool canReply(MentorAccess access) =>
      access.canWrite &&
      root.shareId == null &&
      !root.taskProposal &&
      !mentorClosedStatuses.contains(root.status);

  /// "Acknowledge & complete": an open progress report the lecturer may close.
  bool canAcknowledge(MentorAccess access) =>
      canReply(access) && root.isCheckIn && root.status != 'REJECTED';
}

/// Orders messages oldest first, drops duplicates (by id) and result
/// reports, as the web thread does (`replies` / `mentor-message-thread`).
List<MentorFeedback> mentorChronological(Iterable<MentorFeedback> items) {
  final byId = <String, MentorFeedback>{};
  for (final i in items) {
    byId[i.id] = i;
  }
  final list = byId.values.toList()
    ..sort((a, b) {
      final at = a.createdAt?.millisecondsSinceEpoch ?? 0;
      final bt = b.createdAt?.millisecondsSinceEpoch ?? 0;
      return at != bt ? at.compareTo(bt) : a.id.compareTo(b.id);
    });
  return list;
}

class MentorMessagesPage {
  const MentorMessagesPage({required this.items, required this.hasNext});
  final List<MentorFeedback> items;
  final bool hasNext;
}

class MentorAccessApi {
  MentorAccessApi(this._dio);
  final Dio _dio;

  /// Pages of a thread fetched at most, so a broken `hasNext` cannot loop.
  static const maxThreadPages = 10;

  Future<MentorAccess?> access(String projectId) async {
    final res = await _dio.get<Map<String, dynamic>>(
      _base(projectId),
      queryParameters: {'page': 1},
    );
    return MentorAccess.fromWorkspace(jMap(jMap(res.data)['data']));
  }

  Future<({List<MentorFeedback> items, bool hasNext})> _feedback(
    MentorAccess a,
    Map<String, Object> query,
  ) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '${_base(a.projectId)}/${Uri.encodeComponent(a.accessId)}/feedback',
      queryParameters: query,
    );
    final data = jMap(jMap(res.data)['data']);
    return (
      items: jMaps(data['items']).map(MentorFeedback.fromJson).toList(),
      hasNext: jBool(data['hasNext']),
    );
  }

  /// The root and every reply. Null when the root is not in the answer
  /// (deleted, or not visible to this lecturer any more).
  Future<MentorThread?> thread(MentorAccess a, String rootId) async {
    final all = <MentorFeedback>[];
    for (var page = 1; page <= maxThreadPages; page++) {
      final p = await _feedback(a, {'page': page, 'threadId': rootId});
      all.addAll(p.items);
      if (!p.hasNext) break;
    }
    MentorFeedback? root;
    for (final i in all) {
      if (i.id == rootId) root = i;
    }
    if (root == null) return null;
    return MentorThread(
      root: root,
      replies: mentorChronological(
        all.where((i) => i.id != rootId && !i.resultReport),
      ),
    );
  }

  /// One page of the mentoring chat, newest page first (page 1 = latest).
  Future<MentorMessagesPage> messages(MentorAccess a, int page) async {
    final p = await _feedback(a, {'page': page, 'section': 'messages'});
    return MentorMessagesPage(items: p.items, hasNext: p.hasNext);
  }

  Future<void> _comment(MentorAccess a, Map<String, Object?> body) =>
      _dio.post<void>(
        '${_base(a.projectId)}/${Uri.encodeComponent(a.accessId)}/feedback',
        data: body,
      );

  /// A reply in a guidance thread (web `run("reply", ...)`).
  Future<void> reply(
    MentorAccess a,
    MentorFeedback root,
    String body,
    String clientKey,
  ) => _comment(a, {
    'shareId': null,
    'replyToId': root.id,
    'kind': 'MESSAGE',
    'body': body.trim(),
    'creditRoles': <String>[],
    'clientKey': clientKey,
  });

  /// A new chat message (web `mentor-message-thread` send).
  Future<void> sendMessage(MentorAccess a, String body, String clientKey) =>
      _comment(a, {
        'shareId': null,
        'replyToId': null,
        'kind': 'MESSAGE',
        'body': body.trim(),
        'creditRoles': <String>[],
        'clientKey': clientKey,
      });

  /// Marks the chat as read up to [messageId] (web `markChatRead`). The
  /// server only ever moves the mark forward, so a repeat is harmless.
  Future<void> markRead(MentorAccess a, String messageId) => _dio.put<void>(
    '${_base(a.projectId)}/${Uri.encodeComponent(a.accessId)}/chat-read',
    data: {'messageId': messageId},
  );

  /// "Acknowledge & complete" a progress report. The version check makes a
  /// stale screen fail with 409 instead of overwriting a newer state.
  /// Without a note, the default note is stored in the app language [locale]
  /// (the team reads it as written), as the web does.
  Future<void> acknowledge(
    MentorAccess a,
    MentorFeedback root,
    String note, {
    AppLocale locale = AppLocale.en,
  }) => _dio.put<void>(
    '${_base(a.projectId)}/${Uri.encodeComponent(a.accessId)}'
    '/feedback/${Uri.encodeComponent(root.id)}',
    data: {
      'expectedVersion': root.version,
      'status': 'RESOLVED',
      'response': note.trim().isEmpty
          ? translate(tk('Reviewed and acknowledged progress report.'), locale)
          : note.trim(),
    },
  );
}

final mentorAccessApiProvider = Provider<MentorAccessApi>(
  (ref) => MentorAccessApi(ref.watch(apiClientProvider).dio),
);

final FutureProviderFamily<MentorAccess?, String> mentorAccessProvider =
    FutureProvider.autoDispose.family<MentorAccess?, String>(
      (ref, projectId) => ref.watch(mentorAccessApiProvider).access(projectId),
    );

typedef MentorThreadKey = ({String projectId, String rootId});

/// Access and thread together, so the screen has one loading state.
final FutureProviderFamily<
  ({MentorAccess? access, MentorThread? thread}),
  MentorThreadKey
>
mentorThreadProvider = FutureProvider.autoDispose
    .family<({MentorAccess? access, MentorThread? thread}), MentorThreadKey>((
      ref,
      key,
    ) async {
      final access = await ref.watch(
        mentorAccessProvider(key.projectId).future,
      );
      if (access == null) return (access: null, thread: null);
      final thread = await ref
          .watch(mentorAccessApiProvider)
          .thread(access, key.rootId);
      return (access: access, thread: thread);
    });
