import 'package:flutter_mobile/core/router/app_router.dart';
import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/auth/data/auth_models.dart';
import 'package:flutter_mobile/features/auth/data/onboarding_api.dart';
import 'package:flutter_mobile/features/auth/presentation/auth_scaffold.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

User _user({String? role = 'USER', bool? onboarded = true, bool verified = true}) => User(
      id: 'u1',
      email: 'minh@fpt.edu.vn',
      fullName: 'Minh',
      createdAt: DateTime.utc(2026),
      systemRole: role,
      onboardingCompleted: onboarded,
      emailVerifiedAt: verified ? DateTime.utc(2026) : null,
    );

String? _go(AsyncValue<User?> auth, String location) => resolveAuthRedirect(auth, Uri.parse(location));

void main() {
  group('User from /auth/me', () {
    test('reads systemRole and onboarding.completed', () {
      final user = User.fromJson({
        'id': 'u1',
        'email': 'a@b.c',
        'fullName': 'A',
        'createdAt': '2026-01-01T00:00:00.000Z',
        'systemRole': 'USER',
        'onboarding': {'completed': false},
      });
      expect(user.systemRole, 'USER');
      expect(user.onboardingCompleted, isFalse);
      expect(requiresAcademicOnboarding(user), isTrue);
    });
  });

  group('account setup rules (web resolvePostAuthPath)', () {
    test('members must verify their email, then onboard', () {
      expect(requiresEmailVerification(_user(verified: false)), isTrue);
      expect(requiresAcademicOnboarding(_user(onboarded: false)), isTrue);
      expect(requiresAcademicOnboarding(_user(onboarded: null)), isTrue);
      expect(requiresAccountSetup(_user()), isFalse);
    });

    test('admins never onboard nor verify first', () {
      final admin = _user(role: 'ADMIN', onboarded: false, verified: false);
      expect(requiresAccountSetup(admin), isFalse);
    });

    test('other staff roles verify their email but do not onboard', () {
      final moderator = _user(role: 'MODERATOR', onboarded: false, verified: false);
      expect(requiresEmailVerification(moderator), isTrue);
      expect(requiresAcademicOnboarding(moderator), isFalse);
    });
  });

  group('resolveAuthRedirect', () {
    const signedOut = AsyncData<User?>(null);

    test('signed out: to sign in, keeping the page asked for', () {
      expect(_go(signedOut, '/paper/42?topic=ai'), '/login?from=%2Fpaper%2F42%3Ftopic%3Dai');
      expect(_go(signedOut, '/'), '/login');
      expect(_go(signedOut, '/login?from=/paper/42'), isNull);
      expect(_go(signedOut, '/register'), isNull);
    });

    test('checking the session: the start screen, page kept', () {
      expect(_go(const AsyncLoading(), '/projects'), '/splash?from=%2Fprojects');
      expect(_go(const AsyncLoading(), '/splash?from=/projects'), isNull);
      expect(_go(const AsyncLoading(), '/login'), isNull);
    });

    test('signed in but not set up: onboarding, from anywhere', () {
      final auth = AsyncData<User?>(_user(onboarded: false));
      expect(_go(auth, '/projects'), '/onboarding?from=%2Fprojects');
      expect(_go(auth, '/login?from=/invitations/abc'), '/onboarding?from=%2Finvitations%2Fabc');
      expect(_go(auth, '/onboarding'), isNull);
    });

    test('set up: leaves auth and setup screens for the page asked for', () {
      final auth = AsyncData<User?>(_user());
      expect(_go(auth, '/login?from=/paper/42'), '/paper/42');
      expect(_go(auth, '/onboarding?from=/projects'), '/projects');
      expect(_go(auth, '/splash'), '/');
      expect(_go(auth, '/paper/42'), isNull);
    });

    test('never returns to another host or an auth screen', () {
      final auth = AsyncData<User?>(_user());
      expect(_go(auth, '/login?from=https://evil.example'), '/');
      expect(_go(auth, '/login?from=//evil.example/x'), '/');
      expect(_go(auth, '/login?from=/login'), '/');
    });
  });

  group('invitationTokenFrom (web register page pattern)', () {
    test('only a well-formed invitation path', () {
      final token = 'A' * 32;
      expect(invitationTokenFrom('/invitations/$token'), token);
      expect(invitationTokenFrom('/invitations/short'), isNull);
      expect(invitationTokenFrom('/invitations/$token/extra'), isNull);
      expect(invitationTokenFrom('/projects/1'), isNull);
      expect(invitationTokenFrom(null), isNull);
    });
  });

  group('OnboardingDraft', () {
    const student = OnboardingDraft(
      role: AcademicRole.student,
      institutionId: 'inst-1',
      institutionName: 'FPT University',
      programName: 'Software Engineering',
      researchAreas: ['Computer Science'],
    );

    test('a student needs an institution and a program', () {
      expect(student.detailsValid, isTrue);
      expect(student.copyWith(programName: ' ').detailsValid, isFalse);
      expect(student.copyWith(institutionId: '').detailsValid, isFalse);
      expect(student.copyWith(institutionId: '', customInstitution: true).detailsValid, isTrue);
      expect(student.copyWith(institutionId: '', customInstitution: true, institutionName: 'X').detailsValid, isFalse);
    });

    test('a lecturer without another title is a Lecturer', () {
      final lecturer = student.withRole(AcademicRole.lecturer).copyWith(researchAreas: ['Education']);
      expect(lecturer.currentPosition, 'Lecturer');
      expect(lecturer.detailsValid, isTrue);
      expect(lecturer.toPayload()['positionTitle'], 'Lecturer');
    });

    test('a researcher must give a position', () {
      final researcher = student.withRole(AcademicRole.researcher);
      expect(researcher.detailsValid, isFalse);
      expect(researcher.copyWith(positionTitle: 'Research Fellow').detailsValid, isTrue);
    });

    test('changing role clears what depends on it, keeps the institution', () {
      final changed = student.withRole(AcademicRole.researcher);
      expect(changed.programName, isEmpty);
      expect(changed.researchAreas, isEmpty);
      expect(changed.institutionId, 'inst-1');
      expect(identical(student.withRole(AcademicRole.student), student), isTrue);
    });

    test('fields: 1 to 3; optional lists at most 5', () {
      expect(student.copyWith(researchAreas: []).areasValid, isFalse);
      expect(student.copyWith(researchAreas: ['a', 'b', 'c']).areasValid, isTrue);
      expect(student.copyWith(researchAreas: ['a', 'b', 'c', 'd']).areasValid, isFalse);
      expect(student.copyWith(skills: List.filled(6, 's')).focusValid, isFalse);
    });

    test('payload like the web: programId wins over a typed name', () {
      expect(student.toPayload(), {
        'academicRole': 'STUDENT',
        'institutionName': 'FPT University',
        'institutionId': 'inst-1',
        'programName': 'Software Engineering',
        'researchAreas': ['Computer Science'],
        'researchInterests': <String>[],
        'skills': <String>[],
      });
      final withProgram = student.copyWith(programId: 'prog-1');
      expect(withProgram.toPayload()['programId'], 'prog-1');
      expect(withProgram.toPayload().containsKey('programName'), isFalse);
    });
  });

  group('addOnboardingTag', () {
    test('trims, refuses empty, too long, duplicate and over the limit', () {
      expect(addOnboardingTag([], '  NLP ', 5), ['NLP']);
      expect(addOnboardingTag(['NLP'], 'nlp', 5), ['NLP']);
      expect(addOnboardingTag([], '   ', 5), isEmpty);
      expect(addOnboardingTag([], 'x' * 81, 5), isEmpty);
      expect(addOnboardingTag(['a', 'b'], 'c', 2), ['a', 'b']);
    });
  });

  group('links that open the app (App Links)', () {
    String? link(String url) => incomingWebLinkRoute(Uri.parse(url));

    test('web paths with another shape become app routes', () {
      expect(link('https://lumigap.io.vn/papers/p1'), '/paper/p1');
      expect(link('/forum/my-post/3'), '/forum/post/my-post');
      expect(link('/forum'), '/community');
    });

    test('app routes and same-shape paths are left alone', () {
      expect(link('/paper/p1'), isNull);
      expect(link('/forum/post/abc'), isNull);
      expect(link('/forum/new'), isNull);
      expect(link('/projects/42'), isNull);
      expect(link('/'), isNull);
    });

    test('a signed-out link goes through sign-in and comes back', () {
      const signedOut = AsyncData<User?>(null);
      expect(_go(signedOut, '/papers/p1'), '/paper/p1');
      expect(_go(signedOut, '/paper/p1'), '/login?from=%2Fpaper%2Fp1');
    });
  });
}
