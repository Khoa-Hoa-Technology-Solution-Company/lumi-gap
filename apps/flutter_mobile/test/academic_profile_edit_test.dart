import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_mobile/features/academic_profiles/data/my_academic_profile_api.dart';
import 'package:flutter_mobile/features/academic_profiles/presentation/academic_profile_edit_screen.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/pump_screen.dart';

class _FakeApi extends MyAcademicProfileApi {
  _FakeApi(this.current) : super(Dio());

  MyAcademicBasics current;
  final saved = <Map<String, Object>>[];
  Exception? failWith;

  @override
  Future<MyAcademicBasics> basics() async => current;

  @override
  Future<MyAcademicBasics> save(MyAcademicBasics value) async {
    if (failWith != null) throw failWith!;
    saved.add(value.toPatch());
    return current = value;
  }
}

const _initial = MyAcademicBasics(
  biography: 'Software testing',
  visibility: ProfileVisibility.public,
  showInResearcherSearch: true,
  allowCollaborationRequests: false,
);

void main() {
  group('combineAcademicBio, as the web', () {
    test('headline above a different biography', () {
      expect(combineAcademicBio('Lecturer', 'Body', null), 'Lecturer\n\nBody');
    });
    test('no duplicate when the biography starts with the headline', () {
      expect(
        combineAcademicBio('Lecturer', 'Lecturer\nBody', null),
        'Lecturer\nBody',
      );
      expect(combineAcademicBio('Same', 'Same', null), 'Same');
    });
    test('legacy bio and empty parts', () {
      expect(combineAcademicBio(null, '', 'Old'), 'Old');
      expect(combineAcademicBio('Only', null, null), 'Only');
      expect(combineAcademicBio(null, null, null), '');
    });
  });

  test('biography limits are the backend ones', () {
    expect(academicBiographyError(''), isNull);
    expect(academicBiographyError(List.filled(500, 'w').join(' ')), isNull);
    expect(academicBiographyError(List.filled(501, 'w').join(' ')), isNotNull);
    expect(academicBiographyError('x' * 10001), isNotNull);
  });

  test('reads the profile and builds the web "Basic" patch', () {
    final b = MyAcademicBasics.fromJson({
      'headline': 'H',
      'biography': 'B',
      'profileVisibility': 'MEMBERS_ONLY',
      'discoverability': {
        'showInResearcherSearch': false,
        'allowCollaborationRequests': true,
      },
    });
    expect(b.biography, 'H\n\nB');
    expect(b.visibility, ProfileVisibility.membersOnly);
    expect(b.toPatch(), {
      'biography': 'H\n\nB',
      'headline': '',
      'profileVisibility': 'MEMBERS_ONLY',
      'discoverability': {
        'showInResearcherSearch': false,
        'allowCollaborationRequests': true,
      },
    });
    expect(profileVisibilityFrom('weird'), ProfileVisibility.public);
  });

  testWidgets('saves only after a change, with every field', (tester) async {
    final api = _FakeApi(_initial);
    await pumpScreen(
      tester,
      const AcademicProfileEditScreen(),
      overrides: [myAcademicProfileApiProvider.overrideWithValue(api)],
    );
    await tester.pumpAndSettle();
    final save = find.widgetWithText(FilledButton, 'Save');
    expect(tester.widget<FilledButton>(save).onPressed, isNull);

    await tester.enterText(find.byType(TextFormField).first, 'New biography');
    await tester.tap(find.text('Private'));
    await tester.tap(find.text('Allow collaboration requests'));
    await tester.pump();
    await tester.tap(save);
    await tester.pumpAndSettle();

    expect(api.saved, hasLength(1));
    expect(api.saved.single['biography'], 'New biography');
    expect(api.saved.single['profileVisibility'], 'PRIVATE');
    expect(
      (api.saved.single['discoverability']!
          as Map)['allowCollaborationRequests'],
      isTrue,
    );
  });

  testWidgets('a too long biography cannot be saved', (tester) async {
    final api = _FakeApi(_initial);
    await pumpScreen(
      tester,
      const AcademicProfileEditScreen(),
      overrides: [myAcademicProfileApiProvider.overrideWithValue(api)],
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byType(TextFormField).first,
      List.filled(501, 'w').join(' '),
    );
    await tester.pump();
    expect(find.text('Biography is too long.'), findsOneWidget);
    final save = find.widgetWithText(FilledButton, 'Save');
    expect(tester.widget<FilledButton>(save).onPressed, isNull);
    expect(api.saved, isEmpty);
  });

  testWidgets('a failed save keeps the form and says so', (tester) async {
    final api = _FakeApi(_initial)..failWith = Exception('offline');
    await pumpScreen(
      tester,
      const AcademicProfileEditScreen(),
      overrides: [myAcademicProfileApiProvider.overrideWithValue(api)],
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'Changed');
    await tester.pump();
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    expect(find.byType(SnackBar), findsOneWidget);
    expect(find.text('Changed'), findsOneWidget);
  });
}
