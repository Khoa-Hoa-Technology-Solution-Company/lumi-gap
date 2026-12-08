import 'package:freezed_annotation/freezed_annotation.dart';

part 'auth_models.freezed.dart';
part 'auth_models.g.dart';

/// `authProviders.password` of `/auth/me`, or null when absent. A user kept on
/// the phone (`User.toJson`) has it under its own [key].
Object? readHasPasswordLogin(Map<dynamic, dynamic> json, String key) {
  final providers = json['authProviders'];
  return providers is Map ? providers['password'] : json[key];
}

/// `onboarding.completed` of `/auth/me`, or null when absent; see
/// [readHasPasswordLogin] for [key].
Object? readOnboardingCompleted(Map<dynamic, dynamic> json, String key) {
  final onboarding = json['onboarding'];
  return onboarding is Map ? onboarding['completed'] : json[key];
}

enum UserRole { user, student, lecturer, researcher, reviewer, moderator, admin }

enum AcademicProfileType { student, researcher, lecturer }

@freezed
abstract class User with _$User {
  const factory User({
    required String id,
    required String email,
    required String fullName,
    required DateTime createdAt,
    @Default(UserRole.user) UserRole role,
    AcademicProfileType? academicProfileType,
    String? institution,
    List<String>? researchInterests,
    @Default(0) int points,
    // Null until the user verifies their email (GET /auth/me, ISO-8601).
    DateTime? emailVerifiedAt,
    // `authProviders.password`: false for an account that only signs in
    // with Google. Such an account sets a password without a current one.
    // True when the API does not say, as on the web.
    @JsonKey(readValue: readHasPasswordLogin) @Default(true) bool hasPasswordLogin,
    // `systemRole` of `/auth/me`: USER for members; ADMIN and other staff roles
    // are managed by admins and never asked to onboard. Null when absent.
    String? systemRole,
    // `onboarding.completed`: the academic profile (role, position, areas)
    // has been filled in. Null when the API does not say.
    @JsonKey(readValue: readOnboardingCompleted) bool? onboardingCompleted,
  }) = _User;

  factory User.fromJson(Map<String, dynamic> json) => _$UserFromJson(json);
}

/// Same rule as the web `requiresAcademicProfile`: only members (`USER`) must
/// complete academic onboarding before using the app.
bool requiresAcademicOnboarding(User? user) =>
    user != null && user.systemRole == 'USER' && user.onboardingCompleted != true;

/// Same rule as the web `resolvePostAuthPath`: everyone but admins verifies
/// the account email first (the backend also refuses onboarding before it).
bool requiresEmailVerification(User? user) =>
    user != null &&
    user.systemRole != null &&
    user.systemRole != 'ADMIN' &&
    user.emailVerifiedAt == null;

/// The account must be set up (email, then academic profile) before the app.
bool requiresAccountSetup(User? user) =>
    requiresEmailVerification(user) || requiresAcademicOnboarding(user);

@freezed
abstract class AuthTokens with _$AuthTokens {
  const factory AuthTokens({
    required String accessToken,
    required String refreshToken,
    int? expiresIn,
  }) = _AuthTokens;

  factory AuthTokens.fromJson(Map<String, dynamic> json) => _$AuthTokensFromJson(json);
}

@freezed
abstract class AuthResponse with _$AuthResponse {
  const factory AuthResponse({
    required User user,
    required AuthTokens tokens,
  }) = _AuthResponse;

  factory AuthResponse.fromJson(Map<String, dynamic> json) => _$AuthResponseFromJson(json);
}

@freezed
abstract class LoginRequest with _$LoginRequest {
  const factory LoginRequest({
    required String email,
    required String password,
  }) = _LoginRequest;

  factory LoginRequest.fromJson(Map<String, dynamic> json) => _$LoginRequestFromJson(json);
}

@freezed
abstract class RegisterRequest with _$RegisterRequest {
  const factory RegisterRequest({
    required String email,
    required String password,
    required String fullName,
    // Joins the project of the invitation link the account was created from.
    @JsonKey(includeIfNull: false) String? invitationToken,
  }) = _RegisterRequest;

  factory RegisterRequest.fromJson(Map<String, dynamic> json) => _$RegisterRequestFromJson(json);
}
