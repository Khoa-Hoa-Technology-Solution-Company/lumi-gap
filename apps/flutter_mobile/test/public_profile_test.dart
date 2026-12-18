import 'package:flutter_mobile/core/utils/web_href.dart';
import 'package:flutter_mobile/features/academic_profiles/data/public_profile_api.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('PublicProfile.fromJson', () {
    test('merges expertise and interests without case-insensitive repeats', () {
      final p = PublicProfile.fromJson({
        'userId': 'u1',
        'displayName': ' An ',
        'expertiseAreas': ['Federated learning', ' ', 'Privacy'],
        'researchInterests': ['federated learning', 'Systems'],
      });
      expect(p.displayName, 'An');
      expect(p.researchAreas, ['Federated learning', 'Privacy', 'Systems']);
    });

    test('an empty payload still gives a readable profile', () {
      final p = PublicProfile.fromJson(const {});
      expect(p.userId, '');
      expect(p.displayName, isNotEmpty);
      expect(p.links, isEmpty);
      expect(p.featuredWorks, isEmpty);
      expect(p.projects, isEmpty);
      expect(p.reviewOpen, isFalse);
      expect(p.mentoringOpen, isFalse);
      expect(p.verifiedScopes, isEmpty);
      expect(p.roleDetail, isNull);
    });

    test(
      'drops links without a URL, works without a title and projects without an id',
      () {
        final p = PublicProfile.fromJson({
          'userId': 'u1',
          'academicIdentityLinks': [
            {'provider': 'ORCID', 'identifier': '0000'},
            {
              'provider': 'GITHUB',
              'profileUrl': 'https://github.com/an',
              'verificationStatus': 'PENDING',
            },
          ],
          'featuredWorks': [
            {'year': 2024},
            {'title': 'A study', 'year': 2024.0, 'doi': '10.1/x'},
          ],
          'portfolio': {
            'projects': [
              {'title': 'No id'},
              {'projectId': 'p1', 'title': 'Kept'},
            ],
          },
        });
        expect(p.links.single.provider, 'GITHUB');
        expect(p.links.single.verified, isFalse);
        expect(p.featuredWorks.single.year, 2024);
        expect(p.projects.single.projectId, 'p1');
        expect(p.projects.single.role, 'COLLABORATOR');
      },
    );

    test('availability needs enabled == true', () {
      final p = PublicProfile.fromJson({
        'userId': 'u1',
        'reviewAvailability': {'enabled': 'true'},
        'supportAvailability': {
          'enabled': true,
          'preferredTopics': ['ML'],
        },
      });
      expect(p.reviewOpen, isFalse);
      expect(p.mentoringOpen, isTrue);
      expect(p.supportTopics, ['ML']);
    });

    group('verified scopes (web resolveAcademicIdentity)', () {
      Map<String, dynamic> lecturer({
        bool current = true,
        String affiliation = 'VERIFIED',
        String role = 'VERIFIED',
        String position = 'VERIFIED',
      }) => {
        'userId': 'u1',
        'academicRole': 'LECTURER',
        'positionTitle': 'Senior lecturer',
        'academicRoleVerificationStatus': role,
        'verificationStatuses': {'position': position, 'email': 'VERIFIED'},
        'affiliation': {
          'institutionName': 'FPT University',
          'isCurrent': current,
          'affiliationVerificationStatus': affiliation,
        },
      };

      test('a verified, current affiliation and position', () {
        expect(PublicProfile.fromJson(lecturer()).verifiedScopes, [
          ('Institutional affiliation', 'FPT University'),
          ('Lecturer position', 'Senior lecturer'),
        ]);
      });

      test('a past or pending affiliation is not shown as verified', () {
        expect(
          PublicProfile.fromJson(lecturer(current: false)).affiliationVerified,
          isFalse,
        );
        expect(
          PublicProfile.fromJson(
            lecturer(affiliation: 'PENDING'),
          ).affiliationVerified,
          isFalse,
        );
      });

      test('the position needs both the role and the position verified', () {
        expect(
          PublicProfile.fromJson(lecturer(role: 'PENDING')).positionVerified,
          isFalse,
        );
        expect(
          PublicProfile.fromJson(
            lecturer(position: 'SELF_DECLARED'),
          ).positionVerified,
          isFalse,
        );
        final student = {...lecturer(), 'academicRole': 'STUDENT'};
        expect(PublicProfile.fromJson(student).positionVerified, isFalse);
      });

      test('a verified position without a title reads "Lecturer"', () {
        final json = lecturer()..remove('positionTitle');
        expect(
          PublicProfile.fromJson(json).verifiedScopes.last,
          ('Lecturer position', 'Lecturer'),
        );
      });
    });

    test('a lecturer: role, typed position and title, without repeats', () {
      final p = PublicProfile.fromJson({
        'userId': 'u1',
        'academicRole': 'LECTURER',
        'academicTitle': 'Senior Lecturer',
        'positionTitle': 'Head of department',
        'affiliation': {'positionTitle': 'Older position'},
      });
      expect(p.roleKey, 'Lecturer');
      expect(p.roleDetail, 'Head of department');
      expect(p.titleKey, 'Senior Lecturer');

      final same = PublicProfile.fromJson({
        'userId': 'u1',
        'academicRole': 'LECTURER',
        'academicTitle': 'Lecturer',
        'positionTitle': ' Giảng viên ',
      });
      expect(same.roleDetail, isNull);
      expect(same.titleKey, isNull);
      expect(
        PublicProfile.fromJson({'academicTitle': 'Other'}).titleKey,
        isNull,
      );
    });

    test('a student shows the programme, never a staff title', () {
      final p = PublicProfile.fromJson({
        'userId': 'u1',
        'academicType': 'student',
        'academicTitle': 'Professor',
        'positionTitle': 'Intern',
        'affiliation': {'programName': 'Software Engineering'},
      });
      expect(p.isStudent, isTrue);
      expect(p.roleKey, 'Student');
      expect(p.roleDetail, 'Software Engineering');
      expect(p.titleKey, isNull);
      expect(PublicProfile.fromJson(const {}).roleKey, 'Researcher');
    });

    test('web path prefers the public handle', () {
      expect(
        PublicProfile.fromJson({'userId': 'u 1'}).webPath,
        '/academics/u%201',
      );
      expect(
        PublicProfile.fromJson({'userId': 'u1', 'publicHandle': 'an'}).webPath,
        '/u/an',
      );
    });
  });

  test(
    'profile web links open in the app; summary and activity stay on the web',
    () {
      expect(mapWebHref('/academics/u1'), '/academics/u1');
      expect(mapWebHref('/u/an-nguyen'), '/u/an-nguyen');
      expect(mapWebHref('/academics/u1/activity'), isNull);
      expect(mapWebHref('/u/an/summary'), isNull);
      expect(mapWebHref('/u'), isNull);
    },
  );
}
