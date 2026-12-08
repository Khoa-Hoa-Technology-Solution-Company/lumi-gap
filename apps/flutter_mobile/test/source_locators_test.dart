import 'package:flutter_mobile/core/utils/source_locators.dart';
import 'package:flutter_test/flutter_test.dart';

const _id = '3f2a1b4c-0000-4000-8000-00000000000a';
const _other = '3f2a1b4c-0000-4000-8000-00000000000b';

/// Same cases as apps/web/src/utils/__tests__/source-locators.test.ts.
void main() {
  const cases = {
    'Small samples [1] (abstract, PDF page unavailable, chunk $_id).':
        'Small samples [1] (abstract).',
    'Shown in [2] (PDF page 5, chunk ID: `$_id`).':
        'Shown in [2] (PDF page 5).',
    'Both (chunks $_id, $_other) agree.': 'Both agree.',
    'Both (chunk $_id and chunk $_other; abstract) agree.':
        'Both (abstract) agree.',
    'Mẫu nhỏ (tóm tắt, trang PDF không có, chunk $_id và $_other).':
        'Mẫu nhỏ (tóm tắt).',
    'Tóm tắt [1] (đoạn nguồn $_id và đoạn $_other) báo cáo.':
        'Tóm tắt [1] báo cáo.',
  };
  for (final MapEntry(key: text, value: expected) in cases.entries) {
    test(expected, () => expect(withoutSourceLocators(text), expected));
  }

  test('other text is left exactly as it is', () {
    const text = '- [ ] A chunk of text ( , ) () and id $_id';
    expect(withoutSourceLocators(text), text);
  });
}
