import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';

/// A member's public academic profile (`GET /academic-profiles/:userId` or
/// `/by-handle/:handle`), the data of the web `AcademicProfileView`. The
/// server already removes what the viewer may not see (private fields,
/// private projects, emails).

List<String> _strings(Object? value) => [
  if (value is List)
    for (final item in value)
      if (item is String && item.trim().isNotEmpty) item.trim(),
];

String? _string(Object? value) =>
    value is String && value.trim().isNotEmpty ? value.trim() : null;

Map<String, dynamic> _map(Object? value) =>
    value is Map<String, dynamic> ? value : const <String, dynamic>{};

/// Same words in the same order, never twice (case-insensitive), as the web
/// merges expertise lists.
List<String> _distinct(Iterable<String> values) {
  final seen = <String>{};
  return [
    for (final v in values)
      if (seen.add(v.toLowerCase())) v,
  ];
}

/// Web `profileRedesign.portfolio.role.*`.
final Map<String, String> projectRoleLabels = {
  'OWNER': tk('Project owner'),
  'COLLABORATOR': tk('Research collaborator'),
  'MENTOR': tk('Mentor'),
};

final Map<String, String> identityProviderLabels = {
  'ORCID': 'ORCID',
  'GOOGLE_SCHOLAR': 'Google Scholar',
  'OPENALEX': 'OpenAlex',
  'SEMANTIC_SCHOLAR': 'Semantic Scholar',
  'GITHUB': 'GitHub',
  'SCOPUS': 'Scopus',
  'RESEARCHGATE': 'ResearchGate',
};

class ProfileLink {
  const ProfileLink({
    required this.provider,
    required this.url,
    this.label,
    this.verified = false,
  });
  final String provider;
  final String url;
  final String? label;
  final bool verified;
}

class FeaturedWork {
  const FeaturedWork({
    required this.title,
    this.year,
    this.paperId,
    this.projectId,
    this.doi,
    this.href,
  });
  final String title;
  final int? year;
  final String? paperId;
  final String? projectId;
  final String? doi;
  final String? href;
}

class PortfolioProject {
  const PortfolioProject({
    required this.projectId,
    required this.title,
    required this.role,
  });
  final String projectId;
  final String title;
  final String role;
}

class PublicProfile {
  const PublicProfile({
    required this.userId,
    required this.displayName,
    this.academicRole = 'RESEARCHER',
    this.publicHandle,
    this.academicTitle,
    this.positionTitle,
    this.institutionName,
    this.department,
    this.programName,
    this.headline,
    this.biography,
    this.researchAreas = const [],
    this.skills = const [],
    this.methods = const [],
    this.links = const [],
    this.featuredWorks = const [],
    this.projects = const [],
    this.reviewOpen = false,
    this.mentoringOpen = false,
    this.supportTopics = const [],
    this.affiliationVerified = false,
    this.positionVerified = false,
    this.previewNotice,
  });

  factory PublicProfile.fromJson(Map<String, dynamic> json) {
    final affiliation = _map(json['affiliation']);
    final portfolio = _map(json['portfolio']);
    final support = _map(json['supportAvailability']);
    final review = _map(json['reviewAvailability']);
    final statuses = _map(json['verificationStatuses']);
    // Web `resolveAcademicIdentity`: the role, else the profile type.
    final role = switch (_string(json['academicRole']) ??
        _string(json['academicType'])?.toUpperCase()) {
      'STUDENT' => 'STUDENT',
      'LECTURER' => 'LECTURER',
      _ => 'RESEARCHER',
    };
    return PublicProfile(
      userId: '${json['userId'] ?? ''}',
      displayName: _string(json['displayName']) ?? trNow('Unnamed researcher'),
      academicRole: role,
      publicHandle: _string(json['publicHandle']),
      academicTitle: _string(json['academicTitle']),
      // Web `profileIdentity`: the profile's position before the affiliation's.
      positionTitle:
          _string(json['positionTitle']) ??
          _string(affiliation['positionTitle']),
      institutionName:
          _string(affiliation['institutionName']) ??
          _string(json['institution']),
      department: _string(affiliation['department']),
      programName: _string(affiliation['programName']),
      headline: _string(json['headline']),
      biography: _string(json['biography']) ?? _string(json['bio']),
      researchAreas: _distinct([
        ..._strings(json['expertiseAreas']),
        ..._strings(json['researchInterests']),
      ]),
      skills: _distinct(_strings(json['skills'])),
      methods: _distinct(_strings(json['researchMethods'])),
      links: [
        if (json['academicIdentityLinks'] is List)
          for (final item in json['academicIdentityLinks'] as List)
            if (item is Map<String, dynamic> &&
                _string(item['profileUrl']) != null)
              ProfileLink(
                provider: '${item['provider'] ?? 'OTHER'}',
                url: _string(item['profileUrl'])!,
                label: _string(item['label']) ?? _string(item['identifier']),
                verified: item['verificationStatus'] == 'VERIFIED',
              ),
      ],
      featuredWorks: [
        if (json['featuredWorks'] is List)
          for (final item in json['featuredWorks'] as List)
            if (item is Map<String, dynamic> && _string(item['title']) != null)
              FeaturedWork(
                title: _string(item['title'])!,
                year: item['year'] is num
                    ? (item['year'] as num).toInt()
                    : null,
                paperId: _string(item['paperId']),
                projectId: _string(item['projectId']),
                doi: _string(item['doi']),
                href: _string(item['href']),
              ),
      ],
      projects: [
        if (portfolio['projects'] is List)
          for (final item in portfolio['projects'] as List)
            if (item is Map<String, dynamic> &&
                _string(item['projectId']) != null)
              PortfolioProject(
                projectId: _string(item['projectId'])!,
                title: _string(item['title']) ?? trNow('Untitled project'),
                role: _string(item['role']) ?? 'COLLABORATOR',
              ),
      ],
      reviewOpen: review['enabled'] == true,
      mentoringOpen: support['enabled'] == true,
      supportTopics: _strings(support['preferredTopics']),
      // Web `resolveAcademicIdentity`: only what is verified *and* current.
      affiliationVerified:
          _string(affiliation['institutionName']) != null &&
          affiliation['isCurrent'] == true &&
          affiliation['affiliationVerificationStatus'] == 'VERIFIED',
      positionVerified:
          role == 'LECTURER' &&
          json['academicRoleVerificationStatus'] == 'VERIFIED' &&
          statuses['position'] == 'VERIFIED',
      previewNotice: _string(json['previewNotice']),
    );
  }

  final String userId;
  final String displayName;

  /// STUDENT, LECTURER or RESEARCHER.
  final String academicRole;
  final String? publicHandle;
  final String? academicTitle;
  final String? positionTitle;
  final String? institutionName;
  final String? department;
  final String? programName;
  final String? headline;
  final String? biography;
  final List<String> researchAreas;
  final List<String> skills;
  final List<String> methods;
  final List<ProfileLink> links;
  final List<FeaturedWork> featuredWorks;
  final List<PortfolioProject> projects;
  final bool reviewOpen;
  final bool mentoringOpen;
  final List<String> supportTopics;

  /// The institution is a verified, current affiliation.
  final bool affiliationVerified;

  /// A lecturer whose position has been verified.
  final bool positionVerified;

  /// For the owner's preview: PRIVATE or MEMBERS_ONLY.
  final String? previewNotice;

  /// What the verification badge stands for (web verified scopes), as
  /// (label key, value) pairs; the position value is an i18n key.
  List<(String, String)> get verifiedScopes => [
    if (affiliationVerified && institutionName != null)
      (tk('Institutional affiliation'), institutionName!),
    if (positionVerified)
      (tk('Lecturer position'), positionTitle ?? tk('Lecturer')),
  ];

  bool get isStudent => academicRole == 'STUDENT';

  /// The role label (an i18n key) that starts the web header line.
  String get roleKey => switch (academicRole) {
    'STUDENT' => tk('Student'),
    'LECTURER' => tk('Lecturer'),
    _ => tk('Researcher'),
  };

  /// What follows the role, as the member typed it (never translated): the
  /// programme for a student, the position otherwise; left out when it only
  /// repeats the role (web `isSameRoleLabel`).
  String? get roleDetail {
    final detail = isStudent ? programName : positionTitle;
    return detail == null || _repeatsRole(detail) ? null : detail;
  }

  /// The academic title (an enum, so an i18n key) for staff, unless it
  /// repeats the role or says nothing ("Other").
  String? get titleKey {
    final title = academicTitle;
    if (isStudent || title == null || title == 'Other') return null;
    return _repeatsRole(title) ? null : title;
  }

  bool _repeatsRole(String value) {
    final clean = value.trim().toLowerCase();
    return switch (academicRole) {
      'LECTURER' => const ['giảng viên', 'lecturer'].contains(clean),
      'STUDENT' => const ['sinh viên', 'student'].contains(clean),
      _ => false,
    };
  }

  /// The web path of this profile (handle first, as the web canonicalises).
  String get webPath => publicHandle != null
      ? '/u/${Uri.encodeComponent(publicHandle!)}'
      : '/academics/${Uri.encodeComponent(userId)}';
}

/// Who to show: an id (from a member or author) or a public handle.
/// [preview]: the owner looking at their own profile as a public visitor
/// (web `?preview=public`).
typedef ProfileRef = ({String? userId, String? handle, bool preview});

final publicProfileApiProvider = Provider<PublicProfileApi>(
  (ref) => PublicProfileApi(ref.watch(apiClientProvider).dio),
);

final FutureProviderFamily<PublicProfile, ProfileRef> publicProfileProvider =
    FutureProvider.autoDispose.family<PublicProfile, ProfileRef>(
      (ref, who) => ref.watch(publicProfileApiProvider).get(who),
    );

class PublicProfileApi {
  const PublicProfileApi(this._dio);
  final Dio _dio;

  Future<PublicProfile> get(ProfileRef who) async {
    final path = who.handle != null && who.handle!.isNotEmpty
        ? '/academic-profiles/by-handle/${Uri.encodeComponent(who.handle!)}'
        : '/academic-profiles/${Uri.encodeComponent(who.userId ?? '')}';
    final res = await _dio.get<Map<String, dynamic>>(
      path,
      queryParameters: who.preview ? const {'preview': 'public'} : null,
    );
    return PublicProfile.fromJson(
      _map((res.data ?? const <String, dynamic>{})['data']),
    );
  }
}
