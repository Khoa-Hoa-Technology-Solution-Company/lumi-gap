import 'package:dio/dio.dart';
import 'package:flutter_mobile/core/constants/api_routes.dart';
import 'package:flutter_mobile/core/i18n/i18n.dart';
import 'package:flutter_mobile/core/network/api_client.dart';
import 'package:flutter_mobile/core/utils/json_read.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Who can open a profile (backend `profileVisibility`).
enum ProfileVisibility { public, membersOnly, private }

ProfileVisibility profileVisibilityFrom(Object? value) => switch (value) {
  'MEMBERS_ONLY' => ProfileVisibility.membersOnly,
  'PRIVATE' => ProfileVisibility.private,
  _ => ProfileVisibility.public,
};

String profileVisibilityValue(ProfileVisibility v) => switch (v) {
  ProfileVisibility.public => 'PUBLIC',
  ProfileVisibility.membersOnly => 'MEMBERS_ONLY',
  ProfileVisibility.private => 'PRIVATE',
};

/// Limits of the backend `UpdateAcademicProfileDetailsSchema` (shared-types
/// `ACADEMIC_BIOGRAPHY_MAX_*`).
const academicBiographyMaxCharacters = 10000;
const academicBiographyMaxWords = 500;

int academicBiographyWords(String value) {
  final trimmed = value.trim();
  return trimmed.isEmpty ? 0 : trimmed.split(RegExp(r'\s+')).length;
}

/// Error key for a biography, or null when it can be saved.
String? academicBiographyError(String value) =>
    value.trim().length > academicBiographyMaxCharacters ||
        academicBiographyWords(value) > academicBiographyMaxWords
    ? tk('Biography is too long.')
    : null;

/// The web shows headline and biography as one text: a headline that is
/// not already the first line of the biography goes above it (web
/// `combineAcademicBio`).
String combineAcademicBio(String? headline, String? biography, String? bio) {
  final summary = headline?.trim() ?? '';
  final b = biography?.trim() ?? '';
  final body = b.isNotEmpty ? b : (bio?.trim() ?? '');
  if (summary.isEmpty || summary == body) return body.isEmpty ? summary : body;
  if (body.isEmpty) return summary;
  if (body.split(RegExp(r'\r?\n')).first.trim() == summary) return body;
  return '$summary\n\n$body';
}

/// The fields of the web profile editor's "Basic" tab that the phone edits.
class MyAcademicBasics {
  const MyAcademicBasics({
    required this.biography,
    required this.visibility,
    required this.showInResearcherSearch,
    required this.allowCollaborationRequests,
  });

  factory MyAcademicBasics.fromJson(Json json) {
    final discover = jMap(json['discoverability']);
    return MyAcademicBasics(
      biography: combineAcademicBio(
        jStr(json['headline']),
        jStr(json['biography']),
        jStr(json['bio']),
      ),
      visibility: profileVisibilityFrom(json['profileVisibility']),
      showInResearcherSearch: discover['showInResearcherSearch'] == true,
      allowCollaborationRequests:
          discover['allowCollaborationRequests'] == true,
    );
  }

  final String biography;
  final ProfileVisibility visibility;
  final bool showInResearcherSearch;
  final bool allowCollaborationRequests;

  /// The PATCH body, as the web "Basic" tab sends it: the combined text is
  /// the biography and the headline is cleared, so it is not shown twice.
  Map<String, Object> toPatch() => {
    'biography': biography.trim(),
    'headline': '',
    'profileVisibility': profileVisibilityValue(visibility),
    'discoverability': {
      'showInResearcherSearch': showInResearcherSearch,
      'allowCollaborationRequests': allowCollaborationRequests,
    },
  };
}

class MyAcademicProfileApi {
  MyAcademicProfileApi(this._dio);

  final Dio _dio;

  Future<MyAcademicBasics> basics() async {
    final res = await _dio.get<Map<String, dynamic>>(
      ApiRoutes.academicProfileMe,
    );
    return MyAcademicBasics.fromJson(jMap(jMap(res.data)['data']));
  }

  Future<MyAcademicBasics> save(MyAcademicBasics value) async {
    final res = await _dio.patch<Map<String, dynamic>>(
      ApiRoutes.academicProfileMe,
      data: value.toPatch(),
    );
    return MyAcademicBasics.fromJson(jMap(jMap(res.data)['data']));
  }
}

final myAcademicProfileApiProvider = Provider<MyAcademicProfileApi>(
  (ref) => MyAcademicProfileApi(ref.watch(apiClientProvider).dio),
);

final FutureProvider<MyAcademicBasics> myAcademicBasicsProvider =
    FutureProvider.autoDispose<MyAcademicBasics>(
      (ref) => ref.watch(myAcademicProfileApiProvider).basics(),
    );
