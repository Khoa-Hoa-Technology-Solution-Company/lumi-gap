// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'auth_models.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_User _$UserFromJson(Map<String, dynamic> json) => _User(
  id: json['id'] as String,
  email: json['email'] as String,
  fullName: json['fullName'] as String,
  createdAt: DateTime.parse(json['createdAt'] as String),
  role: $enumDecodeNullable(_$UserRoleEnumMap, json['role']) ?? UserRole.user,
  academicProfileType: $enumDecodeNullable(
    _$AcademicProfileTypeEnumMap,
    json['academicProfileType'],
  ),
  institution: json['institution'] as String?,
  researchInterests: (json['researchInterests'] as List<dynamic>?)
      ?.map((e) => e as String)
      .toList(),
  points: (json['points'] as num?)?.toInt() ?? 0,
  emailVerifiedAt: json['emailVerifiedAt'] == null
      ? null
      : DateTime.parse(json['emailVerifiedAt'] as String),
  hasPasswordLogin:
      readHasPasswordLogin(json, 'hasPasswordLogin') as bool? ?? true,
  systemRole: json['systemRole'] as String?,
  onboardingCompleted:
      readOnboardingCompleted(json, 'onboardingCompleted') as bool?,
);

Map<String, dynamic> _$UserToJson(_User instance) => <String, dynamic>{
  'id': instance.id,
  'email': instance.email,
  'fullName': instance.fullName,
  'createdAt': instance.createdAt.toIso8601String(),
  'role': _$UserRoleEnumMap[instance.role]!,
  'academicProfileType':
      _$AcademicProfileTypeEnumMap[instance.academicProfileType],
  'institution': instance.institution,
  'researchInterests': instance.researchInterests,
  'points': instance.points,
  'emailVerifiedAt': instance.emailVerifiedAt?.toIso8601String(),
  'hasPasswordLogin': instance.hasPasswordLogin,
  'systemRole': instance.systemRole,
  'onboardingCompleted': instance.onboardingCompleted,
};

const _$UserRoleEnumMap = {
  UserRole.user: 'user',
  UserRole.student: 'student',
  UserRole.lecturer: 'lecturer',
  UserRole.researcher: 'researcher',
  UserRole.reviewer: 'reviewer',
  UserRole.moderator: 'moderator',
  UserRole.admin: 'admin',
};

const _$AcademicProfileTypeEnumMap = {
  AcademicProfileType.student: 'student',
  AcademicProfileType.researcher: 'researcher',
  AcademicProfileType.lecturer: 'lecturer',
};

_AuthTokens _$AuthTokensFromJson(Map<String, dynamic> json) => _AuthTokens(
  accessToken: json['accessToken'] as String,
  refreshToken: json['refreshToken'] as String,
  expiresIn: (json['expiresIn'] as num?)?.toInt(),
);

Map<String, dynamic> _$AuthTokensToJson(_AuthTokens instance) =>
    <String, dynamic>{
      'accessToken': instance.accessToken,
      'refreshToken': instance.refreshToken,
      'expiresIn': instance.expiresIn,
    };

_AuthResponse _$AuthResponseFromJson(Map<String, dynamic> json) =>
    _AuthResponse(
      user: User.fromJson(json['user'] as Map<String, dynamic>),
      tokens: AuthTokens.fromJson(json['tokens'] as Map<String, dynamic>),
    );

Map<String, dynamic> _$AuthResponseToJson(_AuthResponse instance) =>
    <String, dynamic>{'user': instance.user, 'tokens': instance.tokens};

_LoginRequest _$LoginRequestFromJson(Map<String, dynamic> json) =>
    _LoginRequest(
      email: json['email'] as String,
      password: json['password'] as String,
    );

Map<String, dynamic> _$LoginRequestToJson(_LoginRequest instance) =>
    <String, dynamic>{'email': instance.email, 'password': instance.password};

_RegisterRequest _$RegisterRequestFromJson(Map<String, dynamic> json) =>
    _RegisterRequest(
      email: json['email'] as String,
      password: json['password'] as String,
      fullName: json['fullName'] as String,
      invitationToken: json['invitationToken'] as String?,
    );

Map<String, dynamic> _$RegisterRequestToJson(_RegisterRequest instance) =>
    <String, dynamic>{
      'email': instance.email,
      'password': instance.password,
      'fullName': instance.fullName,
      'invitationToken': ?instance.invitationToken,
    };
