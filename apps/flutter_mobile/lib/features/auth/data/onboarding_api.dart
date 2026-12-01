import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Limits shared with the web and the backend schema
/// (`packages/shared-types/src/user.ts`, `UpdateAcademicProfileSchema`).
const int maxOnboardingResearchAreas = 3;
const int maxOnboardingResearchInterests = 5;
const int maxOnboardingResearchSkills = 5;
const int onboardingTagMaxLength = 80;
const int onboardingInstitutionMaxLength = 200;
const int onboardingProgramMaxLength = 160;
const int onboardingPositionMaxLength = 160;

/// The three academic roles, in the web order.
enum AcademicRole { student, lecturer, researcher }

extension AcademicRoleApi on AcademicRole {
  String get apiValue => name.toUpperCase();
}

/// Position titles offered for lecturers and researchers (web `positions`).
final Map<AcademicRole, List<String>> onboardingPositions = {
  AcademicRole.researcher: [
    tk('Research Assistant'),
    tk('Research Fellow'),
    tk('Research Engineer'),
    tk('Research Staff'),
    tk('Independent Researcher'),
  ],
  AcademicRole.lecturer: [
    tk('Lecturer'),
    tk('Senior Lecturer'),
    tk('Assistant Professor'),
    tk('Associate Professor'),
    tk('Professor'),
  ],
};

class NamedOption {
  const NamedOption({required this.id, required this.name});
  final String id;
  final String name;
}

class RecognizedInstitution extends NamedOption {
  const RecognizedInstitution({
    required super.id,
    required super.name,
    required this.domain,
  });
  final String domain;
}

/// `GET /auth/academic-onboarding/options`.
class OnboardingOptions {
  const OnboardingOptions({
    this.institutions = const [],
    this.programs = const [],
    this.researchAreas = const [],
    this.researchTopics = const [],
    this.recognizedInstitution,
  });

  factory OnboardingOptions.fromJson(Map<String, dynamic> json) {
    List<NamedOption> named(Object? list) => [
          if (list is List)
            for (final item in list)
              if (item is Map && item['id'] is String && item['name'] is String)
                NamedOption(id: item['id'] as String, name: item['name'] as String),
        ];
    List<String> strings(Object? list) => [
          if (list is List)
            for (final item in list)
              if (item is String && item.trim().isNotEmpty) item,
        ];
    final recognized = json['recognizedInstitution'];
    return OnboardingOptions(
      institutions: named(json['institutions']),
      programs: named(json['programs']),
      researchAreas: strings(json['researchAreas']),
      researchTopics: strings(json['researchTopics']),
      recognizedInstitution: recognized is Map &&
              recognized['id'] is String &&
              recognized['name'] is String
          ? RecognizedInstitution(
              id: recognized['id'] as String,
              name: recognized['name'] as String,
              domain: recognized['domain'] is String ? recognized['domain'] as String : '',
            )
          : null,
    );
  }

  final List<NamedOption> institutions;
  final List<NamedOption> programs;
  final List<String> researchAreas;
  final List<String> researchTopics;
  final RecognizedInstitution? recognizedInstitution;
}

/// Everything the onboarding form collects. Immutable; the screen keeps one.
class OnboardingDraft {
  const OnboardingDraft({
    this.role,
    this.institutionId = '',
    this.institutionName = '',
    this.customInstitution = false,
    this.programId = '',
    this.programName = '',
    this.positionTitle = '',
    this.researchAreas = const [],
    this.researchInterests = const [],
    this.skills = const [],
  });

  final AcademicRole? role;
  final String institutionId;
  final String institutionName;
  final bool customInstitution;
  final String programId;
  final String programName;
  final String positionTitle;
  final List<String> researchAreas;
  final List<String> researchInterests;
  final List<String> skills;

  bool get isStudent => role == AcademicRole.student;
  bool get isLecturer => role == AcademicRole.lecturer;

  /// Lecturers without another title are "Lecturer", as on the web.
  String get currentPosition {
    final title = positionTitle.trim();
    return isLecturer && title.isEmpty ? 'Lecturer' : title;
  }

  bool get institutionValid =>
      institutionName.trim().length >= 2 &&
      (institutionId.isNotEmpty || customInstitution);

  bool get detailsValid =>
      institutionValid &&
      (isStudent
          ? programId.isNotEmpty || programName.trim().length >= 2
          : currentPosition.length >= 2);

  bool get areasValid =>
      researchAreas.isNotEmpty &&
      researchAreas.length <= maxOnboardingResearchAreas;

  bool get focusValid =>
      areasValid &&
      researchInterests.length <= maxOnboardingResearchInterests &&
      skills.length <= maxOnboardingResearchSkills;

  OnboardingDraft copyWith({
    AcademicRole? role,
    String? institutionId,
    String? institutionName,
    bool? customInstitution,
    String? programId,
    String? programName,
    String? positionTitle,
    List<String>? researchAreas,
    List<String>? researchInterests,
    List<String>? skills,
  }) =>
      OnboardingDraft(
        role: role ?? this.role,
        institutionId: institutionId ?? this.institutionId,
        institutionName: institutionName ?? this.institutionName,
        customInstitution: customInstitution ?? this.customInstitution,
        programId: programId ?? this.programId,
        programName: programName ?? this.programName,
        positionTitle: positionTitle ?? this.positionTitle,
        researchAreas: researchAreas ?? this.researchAreas,
        researchInterests: researchInterests ?? this.researchInterests,
        skills: skills ?? this.skills,
      );

  /// Choosing another role clears what depends on it (web: program, title,
  /// fields and optional selections).
  OnboardingDraft withRole(AcademicRole next) => next == role
      ? this
      : OnboardingDraft(
          role: next,
          institutionId: institutionId,
          institutionName: institutionName,
          customInstitution: customInstitution,
          positionTitle: next == AcademicRole.lecturer ? 'Lecturer' : '',
        );

  /// The PATCH body, built like the web `finish()`.
  Map<String, Object> toPayload() {
    assert(role != null && detailsValid && focusValid, 'validate before saving');
    return {
      'academicRole': role!.apiValue,
      'institutionName': institutionName.trim(),
      if (institutionId.isNotEmpty) 'institutionId': institutionId,
      if (isStudent)
        if (programId.isNotEmpty) 'programId': programId else 'programName': programName.trim()
      else
        'positionTitle': currentPosition,
      'researchAreas': researchAreas,
      'researchInterests': researchInterests,
      'skills': skills,
    };
  }
}

/// Adds a free-text tag the way the backend cleans it: trimmed, at most
/// [onboardingTagMaxLength] characters, no case-insensitive duplicate, at
/// most [max] tags. Returns the list unchanged when the tag is not added.
List<String> addOnboardingTag(List<String> tags, String raw, int max) {
  final tag = raw.trim();
  if (tag.isEmpty || tag.length > onboardingTagMaxLength || tags.length >= max) {
    return tags;
  }
  final lower = tag.toLowerCase();
  if (tags.any((t) => t.toLowerCase() == lower)) return tags;
  return [...tags, tag];
}

final onboardingApiProvider = Provider<OnboardingApi>((ref) {
  return OnboardingApi(ref.watch(apiClientProvider));
});

class OnboardingApi {
  OnboardingApi(this._client);
  final ApiClient _client;

  Future<OnboardingOptions> options({String? query, String? institutionId}) async {
    final q = query?.trim() ?? '';
    final response = await _client.dio.get<Map<String, dynamic>>(
      ApiRoutes.authAcademicOnboardingOptions,
      queryParameters: {
        if (q.isNotEmpty) 'q': q.length > 200 ? q.substring(0, 200) : q,
        if (institutionId != null && institutionId.isNotEmpty)
          'institutionId': institutionId,
      },
    );
    final data = (response.data ?? {})['data'];
    return OnboardingOptions.fromJson(
      data is Map<String, dynamic> ? data : const <String, dynamic>{},
    );
  }

  /// PATCH /auth/me/academic-profile. Returns the updated user.
  Future<User> save(OnboardingDraft draft) async {
    final response = await _client.dio.patch<Map<String, dynamic>>(
      ApiRoutes.authAcademicProfile,
      data: draft.toPayload(),
    );
    final data = (response.data ?? {})['data'] as Map<String, dynamic>;
    return User.fromJson(data['user'] as Map<String, dynamic>);
  }
}
