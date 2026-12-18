import 'package:flutter_mobile/features/trends/data/trends_api.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a comma inside a compared topic name does not split it', () {
    expect(
      joinTopicNames([' FinTech, Crowdfunding ', '', 'Graph Learning', '100%']),
      'FinTech%2C Crowdfunding,Graph Learning,100%25',
    );
  });
}
